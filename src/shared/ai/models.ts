import { type Api, createModels, createProvider, type Model, type MutableModels } from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { anthropicProvider } from "@earendil-works/pi-ai/providers/anthropic";
import { deepseekProvider } from "@earendil-works/pi-ai/providers/deepseek";
import { googleProvider } from "@earendil-works/pi-ai/providers/google";
import { groqProvider } from "@earendil-works/pi-ai/providers/groq";
import { minimaxCnProvider } from "@earendil-works/pi-ai/providers/minimax-cn";
import { mistralProvider } from "@earendil-works/pi-ai/providers/mistral";
import { moonshotaiProvider } from "@earendil-works/pi-ai/providers/moonshotai";
import { moonshotaiCnProvider } from "@earendil-works/pi-ai/providers/moonshotai-cn";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import { opencodeProvider } from "@earendil-works/pi-ai/providers/opencode";
import { opencodeGoProvider } from "@earendil-works/pi-ai/providers/opencode-go";
import { openrouterProvider } from "@earendil-works/pi-ai/providers/openrouter";
import { xaiProvider } from "@earendil-works/pi-ai/providers/xai";
import { zaiProvider } from "@earendil-works/pi-ai/providers/zai";
import type { CustomEndpoint, Settings } from "../settings";

export const CUSTOM_PROVIDER = "custom";

/** Providers offered in settings. Each import pulls only that provider's catalog; SDKs load lazily. */
const PROVIDER_FACTORIES = [
	anthropicProvider,
	openaiProvider,
	googleProvider,
	deepseekProvider,
	moonshotaiCnProvider,
	moonshotaiProvider,
	zaiProvider,
	minimaxCnProvider,
	opencodeGoProvider,
	opencodeProvider,
	openrouterProvider,
	xaiProvider,
	mistralProvider,
	groqProvider,
];

function customModel(c: CustomEndpoint): Model<"openai-completions"> {
	const vision = c.vision !== false;
	const reasoning = !!c.reasoning;
	return {
		id: c.modelId,
		name: `${c.modelId} (自定义)`,
		api: "openai-completions",
		provider: CUSTOM_PROVIDER,
		baseUrl: c.baseUrl,
		reasoning,
		input: vision ? ["text", "image"] : ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: c.contextWindow,
		maxTokens: 8192,
		// Ollama / vLLM / LM Studio / relay servers.
		compat: { supportsDeveloperRole: false, supportsReasoningEffort: reasoning, supportsStore: false },
	};
}

let models: MutableModels | undefined;
let customKey = "";

/** The shared pi-ai Models collection, with the OpenAI-compatible endpoint rebuilt from settings. */
export function getModels(settings: Settings): MutableModels {
	if (!models) {
		models = createModels();
		for (const factory of PROVIDER_FACTORIES) models.setProvider(factory());
	}
	const key = JSON.stringify(settings.custom);
	if (key !== customKey) {
		customKey = key;
		models.setProvider(
			createProvider({
				id: CUSTOM_PROVIDER,
				name: "OpenAI 兼容端点（Ollama / LM Studio / vLLM / 中转）",
				baseUrl: settings.custom.baseUrl,
				// The openai-completions API refuses requests without a key, so keyless local servers
				// (Ollama, LM Studio) get a placeholder bearer token they ignore.
				auth: { apiKey: { name: "Custom endpoint", resolve: async () => ({ auth: { apiKey: settings.custom.apiKey || "local" } }) } },
				models: settings.custom.modelId ? [customModel(settings.custom)] : [],
				api: openAICompletionsApi(),
			}),
		);
	}
	return models;
}

export function listProviders(settings: Settings): { id: string; name: string }[] {
	return getModels(settings)
		.getProviders()
		.map((p) => ({ id: p.id, name: p.name ?? p.id }));
}

export function listModels(settings: Settings, provider: string): readonly Model<Api>[] {
	return getModels(settings).getModels(provider);
}

/** Providers the user can switch to: those with an API key, plus the custom endpoint once it names a model. */
export function configuredProviders(settings: Settings): { id: string; name: string }[] {
	return listProviders(settings).filter((p) => (p.id === CUSTOM_PROVIDER ? !!settings.custom.modelId : !!apiKeyFor(settings, p.id)));
}

/** The model id shown in the composer for the current settings. */
export function currentModelId(settings: Settings): string {
	return settings.provider === CUSTOM_PROVIDER ? settings.custom.modelId : settings.modelId;
}

export class AiNotConfiguredError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "AiNotConfiguredError";
	}
}

/** Resolve the configured chat model; falls back to the provider's first model when the id is stale. */
export function resolveModel(settings: Settings): Model<Api> {
	const all = listModels(settings, settings.provider);
	const model = all.find((m) => m.id === settings.modelId) ?? all[0];
	if (!model) throw new AiNotConfiguredError(`找不到模型：${settings.provider}/${settings.modelId}，请在「模型」中选择默认模型。`);
	return model;
}

/**
 * Resolve the optional lightweight fast model for background utility tasks (titles, brief ranking,
 * tab grouping, history search, context compaction). Cleanly falls back to the default chat model.
 */
export function resolveFastModel(settings: Settings): Model<Api> {
	const provider = settings.fastProvider?.trim();
	if (provider) {
		const hasCreds = provider === CUSTOM_PROVIDER ? !!settings.custom.modelId && !!settings.custom.baseUrl : !!apiKeyFor(settings, provider);
		if (hasCreds) {
			const all = listModels(settings, provider);
			const wanted = provider === CUSTOM_PROVIDER ? settings.custom.modelId : settings.fastModelId;
			const match = all.find((m) => m.id === wanted) ?? all[0];
			if (match) return match;
		}
	}
	return resolveModel(settings);
}

export function apiKeyFor(settings: Settings, provider: string): string | undefined {
	if (provider === CUSTOM_PROVIDER) return settings.custom.apiKey || undefined;
	return settings.apiKeys[provider] || undefined;
}

export function assertConfigured(settings: Settings): void {
	if (settings.provider !== CUSTOM_PROVIDER && !apiKeyFor(settings, settings.provider)) {
		throw new AiNotConfiguredError("尚未配置 API Key：打开「设置 → 模型」，选择渠道并填写 API Key。");
	}
}
