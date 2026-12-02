import type { AssistantMessage } from "@earendil-works/pi-ai";
import { loadSettings, type Settings } from "../settings";
import { apiKeyOverrideFor, assertConfigured, getModels, hasOAuthCredential, isCustomProvider, listModels, resolveFastModel, resolveModel } from "./models";
import { completeWithRetry } from "./retry";

export interface CompleteRequest {
	system: string;
	prompt: string;
	signal?: AbortSignal;
	maxTokens?: number;
	/** "fast" routes to the optional lightweight model configured in Settings (falls back to default model). */
	tier?: "default" | "fast";
}

export function assistantText(message: AssistantMessage): string {
	return message.content
		.filter((b) => b.type === "text")
		.map((b) => b.text)
		.join("")
		.trim();
}

/** One-shot completion through pi-ai with the user's configured model (with transient-error retry). */
export async function completeText(req: CompleteRequest): Promise<string> {
	const settings = await loadSettings();
	assertConfigured(settings);
	const models = getModels(settings);
	const model = req.tier === "fast" ? resolveFastModel(settings) : resolveModel(settings);
	const reply = await completeWithRetry(
		() =>
			models.completeSimple(
				model,
				{ systemPrompt: req.system, messages: [{ role: "user", content: req.prompt, timestamp: Date.now() }] },
				{ apiKey: apiKeyOverrideFor(settings, model.provider), signal: req.signal, maxTokens: req.maxTokens, sessionId: crypto.randomUUID() },
			),
		req.signal,
	);
	if (reply.stopReason === "error" || reply.stopReason === "aborted") {
		throw new Error(reply.errorMessage ?? `模型调用失败（${reply.stopReason}）`);
	}
	return assistantText(reply);
}

/** Settings → 测试: one short reply from a specific provider/model with the given (unsaved) settings. */
export async function pingModel(settings: Settings, provider: string, modelId: string, signal?: AbortSignal): Promise<string> {
	const models = getModels(settings);
	const available = listModels(settings, provider);
	const model = available.find((m) => m.id === modelId) ?? available[0];
	if (!model) throw new Error("这个渠道还没有可用的模型");
	const reply = await models.completeSimple(
		model,
		{ systemPrompt: "简短回答。", messages: [{ role: "user", content: "用一句话打个招呼，并说出你是什么模型。", timestamp: Date.now() }] },
		{
			apiKey: hasOAuthCredential(settings, provider) ? undefined : (apiKeyOverrideFor(settings, provider) ?? (isCustomProvider(provider) ? "local" : undefined)),
			signal,
			maxTokens: Math.min(1024, model.maxTokens || 1024),
			sessionId: crypto.randomUUID(),
		},
	);
	if (reply.stopReason === "error" || reply.stopReason === "aborted") throw new Error(reply.errorMessage ?? `模型调用失败（${reply.stopReason}）`);
	const text = assistantText(reply);
	if (text) return text;
	const hasThinking = reply.content.some((b) => b.type === "thinking" && b.thinking.trim().length > 0);
	if (hasThinking) return "连接成功（模型仅返回了思考过程，未输出正文）";
	throw new Error("模型返回了空回复，请检查模型 ID 或服务端配置。");
}

/** Pull the first JSON object/array out of a model reply (tolerates ```json fences and prose). */
export function parseJsonReply<T>(text: string): T {
	const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
	const body = fenced ? fenced[1] : text;
	const start = body.search(/[[{]/);
	if (start < 0) throw new Error(`模型没有返回 JSON：${text.slice(0, 200)}`);
	const open = body[start];
	const close = open === "{" ? "}" : "]";
	const end = body.lastIndexOf(close);
	if (end <= start) throw new Error(`模型返回的 JSON 不完整：${text.slice(0, 200)}`);
	return JSON.parse(body.slice(start, end + 1)) as T;
}

/** Completion that must return JSON matching the shape described in the prompt. */
export async function completeJSON<T>(req: CompleteRequest): Promise<T> {
	const text = await completeText({
		...req,
		system: `${req.system}\n\n只输出 JSON，不要输出任何解释或 Markdown 代码块以外的文字。`,
	});
	return parseJsonReply<T>(text);
}
