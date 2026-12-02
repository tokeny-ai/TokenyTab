// Built-in Chinese cloud & open-model aggregation channels not bundled in upstream pi-ai:
//   - 阿里云百炼 (DashScope / Alibaba Cloud Model Studio OpenAI-compatible endpoint)
//   - 火山方舟 (Volcengine Ark OpenAI-compatible v3 endpoint)
//   - 硅基流动 (SiliconFlow OpenAI-compatible endpoint)
import { createProvider, type Model, type OpenAICompletionsCompat, type Provider, type ThinkingLevelMap } from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";

export const BAILIAN_PROVIDER = "bailian";
export const VOLCENGINE_PROVIDER = "volcengine";
export const SILICONFLOW_PROVIDER = "siliconflow";

export const DEFAULT_CN_BASE_URLS: Record<string, string> = {
	[BAILIAN_PROVIDER]: "https://dashscope.aliyuncs.com/compatible-mode/v1",
	[VOLCENGINE_PROVIDER]: "https://ark.cn-beijing.volces.com/api/v3",
	[SILICONFLOW_PROVIDER]: "https://api.siliconflow.cn/v1",
};

interface PresetModelSpec {
	id: string;
	name: string;
	contextWindow: number;
	maxTokens: number;
	vision?: boolean;
	reasoning?: boolean;
	/** "hybrid" = toggled by thinkingLevel; "always" = reasoning-only model (do not send disable flag). */
	thinkingMode?: "hybrid" | "always";
}

const ZERO_COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

const BASE_COMPAT: OpenAICompletionsCompat = {
	supportsStore: false,
	supportsDeveloperRole: false,
	supportsReasoningEffort: false,
	maxTokensField: "max_tokens",
	promptCacheKeyMode: "disabled",
	supportsLongCacheRetention: false,
};

function buildModel(
	provider: string,
	baseUrl: string,
	spec: PresetModelSpec,
	hybridThinkingFormat: OpenAICompletionsCompat["thinkingFormat"],
): Model<"openai-completions"> {
	const reasoning = !!spec.reasoning;
	const alwaysThinking = reasoning && spec.thinkingMode === "always";
	const thinkingLevelMap: ThinkingLevelMap | undefined = alwaysThinking ? { off: null } : undefined;
	const compat: OpenAICompletionsCompat =
		reasoning && !alwaysThinking
			? { ...BASE_COMPAT, thinkingFormat: hybridThinkingFormat }
			: BASE_COMPAT;
	return {
		id: spec.id,
		name: spec.name,
		api: "openai-completions",
		provider,
		baseUrl,
		reasoning,
		...(thinkingLevelMap ? { thinkingLevelMap } : {}),
		input: spec.vision ? ["text", "image"] : ["text"],
		cost: ZERO_COST,
		contextWindow: spec.contextWindow,
		maxTokens: spec.maxTokens,
		compat,
	};
}

function apiKeyOnlyAuth(label: string) {
	return {
		apiKey: {
			name: label,
			resolve: async ({ credential }: { credential?: { key?: string } }) =>
				credential?.key ? { auth: { apiKey: credential.key } } : undefined,
		},
	};
}

const BAILIAN_PRESETS: PresetModelSpec[] = [
	{ id: "qwen-plus", name: "Qwen Plus", contextWindow: 1_000_000, maxTokens: 32_768, reasoning: true, thinkingMode: "hybrid" },
	{ id: "qwen-max", name: "Qwen Max", contextWindow: 262_144, maxTokens: 32_768, reasoning: true, thinkingMode: "hybrid" },
	{ id: "qwen-flash", name: "Qwen Flash", contextWindow: 1_000_000, maxTokens: 32_768, reasoning: true, thinkingMode: "hybrid" },
	{ id: "qwen-turbo", name: "Qwen Turbo", contextWindow: 1_000_000, maxTokens: 16_384, reasoning: true, thinkingMode: "hybrid" },
	{ id: "qwen3.5-plus", name: "Qwen3.5 Plus (Multimodal)", contextWindow: 1_000_000, maxTokens: 65_536, vision: true, reasoning: true, thinkingMode: "hybrid" },
	{ id: "qwen3-max", name: "Qwen3 Max", contextWindow: 262_144, maxTokens: 65_536, reasoning: true, thinkingMode: "hybrid" },
	{ id: "qwen3-coder-plus", name: "Qwen3 Coder Plus", contextWindow: 1_000_000, maxTokens: 65_536 },
	{ id: "qwen3-vl-plus", name: "Qwen3 VL Plus", contextWindow: 262_144, maxTokens: 32_768, vision: true, reasoning: true, thinkingMode: "hybrid" },
	{ id: "qwen-vl-max", name: "Qwen VL Max", contextWindow: 131_072, maxTokens: 8_192, vision: true },
	{ id: "qwq-plus", name: "QwQ Plus", contextWindow: 131_072, maxTokens: 16_384, reasoning: true, thinkingMode: "always" },
	{ id: "qvq-max", name: "QVQ Max", contextWindow: 131_072, maxTokens: 16_384, vision: true, reasoning: true, thinkingMode: "always" },
	{ id: "deepseek-v3.2", name: "DeepSeek V3.2", contextWindow: 131_072, maxTokens: 16_384, reasoning: true, thinkingMode: "hybrid" },
	{ id: "deepseek-r1", name: "DeepSeek R1", contextWindow: 131_072, maxTokens: 16_384, reasoning: true, thinkingMode: "always" },
	{ id: "kimi-k2.5", name: "Kimi K2.5", contextWindow: 262_144, maxTokens: 32_768, vision: true, reasoning: true, thinkingMode: "hybrid" },
	{ id: "glm-5", name: "GLM-5", contextWindow: 202_752, maxTokens: 16_384, reasoning: true, thinkingMode: "hybrid" },
];

const VOLCENGINE_PRESETS: PresetModelSpec[] = [
	{ id: "doubao-seed-2-0-pro-260215", name: "Doubao Seed 2.0 Pro", contextWindow: 262_144, maxTokens: 32_768, vision: true, reasoning: true, thinkingMode: "hybrid" },
	{ id: "doubao-seed-2-0-lite-260215", name: "Doubao Seed 2.0 Lite", contextWindow: 262_144, maxTokens: 32_768, vision: true, reasoning: true, thinkingMode: "hybrid" },
	{ id: "doubao-seed-2-0-mini-260215", name: "Doubao Seed 2.0 Mini", contextWindow: 262_144, maxTokens: 32_768, vision: true, reasoning: true, thinkingMode: "hybrid" },
	{ id: "doubao-seed-2-0-code-preview-260215", name: "Doubao Seed 2.0 Code", contextWindow: 262_144, maxTokens: 32_768, vision: true, reasoning: true, thinkingMode: "hybrid" },
	{ id: "doubao-seed-1-8-251228", name: "Doubao Seed 1.8", contextWindow: 262_144, maxTokens: 32_768, vision: true, reasoning: true, thinkingMode: "hybrid" },
	{ id: "doubao-seed-1-6-251015", name: "Doubao Seed 1.6", contextWindow: 262_144, maxTokens: 32_768, vision: true, reasoning: true, thinkingMode: "hybrid" },
	{ id: "doubao-seed-1-6-flash-250828", name: "Doubao Seed 1.6 Flash", contextWindow: 262_144, maxTokens: 32_768, vision: true, reasoning: true, thinkingMode: "hybrid" },
	{ id: "doubao-1-5-pro-32k-250115", name: "Doubao 1.5 Pro 32K", contextWindow: 32_768, maxTokens: 12_288 },
	{ id: "doubao-1-5-vision-pro-32k-250115", name: "Doubao 1.5 Vision Pro 32K", contextWindow: 32_768, maxTokens: 12_288, vision: true },
	{ id: "deepseek-v3-250324", name: "DeepSeek V3", contextWindow: 131_072, maxTokens: 16_384 },
	{ id: "deepseek-r1-250528", name: "DeepSeek R1", contextWindow: 131_072, maxTokens: 16_384, reasoning: true, thinkingMode: "always" },
];

const SILICONFLOW_PRESETS: PresetModelSpec[] = [
	{ id: "deepseek-ai/DeepSeek-V3.2", name: "DeepSeek V3.2", contextWindow: 163_840, maxTokens: 16_384, reasoning: true, thinkingMode: "hybrid" },
	{ id: "Pro/deepseek-ai/DeepSeek-V3.2", name: "DeepSeek V3.2 Pro", contextWindow: 163_840, maxTokens: 16_384, reasoning: true, thinkingMode: "hybrid" },
	{ id: "deepseek-ai/DeepSeek-R1", name: "DeepSeek R1", contextWindow: 163_840, maxTokens: 16_384, reasoning: true, thinkingMode: "always" },
	{ id: "Pro/deepseek-ai/DeepSeek-R1", name: "DeepSeek R1 Pro", contextWindow: 163_840, maxTokens: 16_384, reasoning: true, thinkingMode: "always" },
	{ id: "deepseek-ai/DeepSeek-V3", name: "DeepSeek V3", contextWindow: 65_536, maxTokens: 8_192 },
	{ id: "Qwen/Qwen3-235B-A22B", name: "Qwen3 235B A22B", contextWindow: 131_072, maxTokens: 16_384, reasoning: true, thinkingMode: "hybrid" },
	{ id: "Qwen/Qwen3-Coder-480B-A35B-Instruct", name: "Qwen3 Coder 480B", contextWindow: 262_144, maxTokens: 32_768 },
	{ id: "Qwen/Qwen3-32B", name: "Qwen3 32B", contextWindow: 131_072, maxTokens: 16_384, reasoning: true, thinkingMode: "hybrid" },
	{ id: "Qwen/Qwen3-VL-235B-A22B-Instruct", name: "Qwen3 VL 235B", contextWindow: 131_072, maxTokens: 16_384, vision: true },
	{ id: "Qwen/Qwen2.5-VL-72B-Instruct", name: "Qwen2.5 VL 72B", contextWindow: 32_768, maxTokens: 8_192, vision: true },
	{ id: "Qwen/QwQ-32B", name: "QwQ 32B", contextWindow: 131_072, maxTokens: 16_384, reasoning: true, thinkingMode: "always" },
	{ id: "zai-org/GLM-4.6", name: "GLM-4.6", contextWindow: 196_608, maxTokens: 16_384, reasoning: true, thinkingMode: "hybrid" },
	{ id: "moonshotai/Kimi-K2-Instruct", name: "Kimi K2 Instruct", contextWindow: 131_072, maxTokens: 16_384 },
	{ id: "Qwen/Qwen3-8B", name: "Qwen3 8B (Free)", contextWindow: 131_072, maxTokens: 8_192, reasoning: true, thinkingMode: "hybrid" },
	{ id: "THUDM/GLM-4-9B-0414", name: "GLM-4 9B (Free)", contextWindow: 32_768, maxTokens: 4_096 },
];

export function bailianProvider(): Provider<"openai-completions"> {
	const baseUrl = DEFAULT_CN_BASE_URLS[BAILIAN_PROVIDER];
	return createProvider({
		id: BAILIAN_PROVIDER,
		name: "阿里云百炼",
		baseUrl,
		auth: apiKeyOnlyAuth("Alibaba Cloud Bailian API Key"),
		models: BAILIAN_PRESETS.map((m) => buildModel(BAILIAN_PROVIDER, baseUrl, m, "qwen")),
		api: openAICompletionsApi(),
	});
}

export function volcengineProvider(): Provider<"openai-completions"> {
	const baseUrl = DEFAULT_CN_BASE_URLS[VOLCENGINE_PROVIDER];
	return createProvider({
		id: VOLCENGINE_PROVIDER,
		name: "火山方舟",
		baseUrl,
		auth: apiKeyOnlyAuth("Volcengine Ark API Key"),
		models: VOLCENGINE_PRESETS.map((m) => buildModel(VOLCENGINE_PROVIDER, baseUrl, m, "deepseek")),
		api: openAICompletionsApi(),
	});
}

export function siliconflowProvider(): Provider<"openai-completions"> {
	const baseUrl = DEFAULT_CN_BASE_URLS[SILICONFLOW_PROVIDER];
	return createProvider({
		id: SILICONFLOW_PROVIDER,
		name: "硅基流动",
		baseUrl,
		auth: apiKeyOnlyAuth("SiliconFlow API Key"),
		models: SILICONFLOW_PRESETS.map((m) => buildModel(SILICONFLOW_PROVIDER, baseUrl, m, "qwen")),
		api: openAICompletionsApi(),
	});
}
