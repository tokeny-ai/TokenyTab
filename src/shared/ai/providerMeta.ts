// Display metadata for model providers (settings → 模型): Chinese & English names, where to get an API key,
// and an icon. Providers without a bundled icon fall back to the site's favicon / a letter tile.
import { bi, getLocale, type Locale } from "../i18n";
import type { Settings } from "../settings";
import { BAILIAN_PROVIDER, SILICONFLOW_PROVIDER, VOLCENGINE_PROVIDER } from "./cnProviders";

export const CUSTOM_PROVIDER = "custom";

export function isCustomProvider(id: string | undefined): boolean {
	return id === CUSTOM_PROVIDER || (typeof id === "string" && id.startsWith("custom:"));
}

export interface ProviderMeta {
	name: string;
	nameEn?: string;
	/** Short line under the name in the channel header. */
	description: string;
	descriptionEn?: string;
	/** Console page where the user creates an API key. */
	keyUrl?: string;
	/** Site domain, for the favicon fallback. */
	domain: string;
	/** Bundled icon under public/providers. */
	icon?: string;
	/** Suggested default model: a current, general-purpose one (catalogs are alphabetical, so the first is often not). */
	model?: string;
	color: string;
	/** Hint shown under the optional Base URL override input. */
	baseUrlHint?: string;
	baseUrlHintEn?: string;
	/** Placeholder for adding custom model IDs / inference endpoint IDs on this channel. */
	extraModelPlaceholder?: string;
	extraModelPlaceholderEn?: string;
}

const CUSTOM_PALETTE = ["#6a5cf6", "#0ea5e9", "#10b981", "#f59e0b", "#ec4899", "#6366f1"];

function customColorFor(id: string): string {
	if (id === CUSTOM_PROVIDER) return CUSTOM_PALETTE[0];
	let hash = 0;
	for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
	return CUSTOM_PALETTE[Math.abs(hash) % CUSTOM_PALETTE.length];
}

const META: Record<string, ProviderMeta> = {
	deepseek: { name: "DeepSeek", description: "深度求索，性价比高的中文大模型", descriptionEn: "High-value frontier reasoning & coding models", keyUrl: "https://platform.deepseek.com/api_keys", domain: "deepseek.com", icon: "providers/deepseek.svg", model: "deepseek-flash", color: "#4d6bfe" },
	[BAILIAN_PROVIDER]: {
		name: "阿里云百炼",
		nameEn: "Alibaba Cloud Bailian",
		description: "通义千问 Qwen 全系列与百炼模型广场",
		descriptionEn: "Alibaba Cloud Model Studio (DashScope) Qwen & hosted models",
		keyUrl: "https://bailian.console.aliyun.com/?tab=model#/api-key",
		domain: "aliyun.com",
		icon: "providers/bailian.svg",
		model: "qwen-plus",
		color: "#615ced",
		baseUrlHint: "默认华北2（北京）；新加坡站填 https://dashscope-intl.aliyuncs.com/compatible-mode/v1，也支持专属业务空间域名",
		baseUrlHintEn: "Defaults to Beijing; use https://dashscope-intl.aliyuncs.com/compatible-mode/v1 for Singapore / Global",
		extraModelPlaceholder: "例如：qwen-max-latest 或微调模型 ID",
		extraModelPlaceholderEn: "e.g. qwen-max-latest or fine-tuned model ID",
	},
	[VOLCENGINE_PROVIDER]: {
		name: "火山方舟",
		nameEn: "Volcengine Ark",
		description: "字节跳动豆包 Doubao / Seed 系列与方舟推理接入点",
		descriptionEn: "ByteDance Doubao / Seed models & Ark inference endpoints",
		keyUrl: "https://console.volcengine.com/ark/region:ark+cn-beijing/apiKey",
		domain: "volcengine.com",
		icon: "providers/volcengine.svg",
		model: "doubao-seed-2-0-pro-260215",
		color: "#1664ff",
		baseUrlHint: "默认华北2（北京）https://ark.cn-beijing.volces.com/api/v3",
		baseUrlHintEn: "Defaults to https://ark.cn-beijing.volces.com/api/v3",
		extraModelPlaceholder: "推理接入点 ep-2026xxxx-xxxx 或模型 ID",
		extraModelPlaceholderEn: "Endpoint ID ep-2026xxxx-xxxx or model ID",
	},
	[SILICONFLOW_PROVIDER]: {
		name: "硅基流动",
		nameEn: "SiliconFlow",
		description: "SiliconFlow 高速开源大模型聚合云（含免费模型）",
		descriptionEn: "Fast open-weight model cloud (includes free tier)",
		keyUrl: "https://cloud.siliconflow.cn/account/ak",
		domain: "siliconflow.cn",
		icon: "providers/siliconflow.svg",
		model: "deepseek-ai/DeepSeek-V3.2",
		color: "#6e56cf",
		baseUrlHint: "默认国内站 https://api.siliconflow.cn/v1；国际站可填 https://api.siliconflow.com/v1",
		baseUrlHintEn: "Defaults to https://api.siliconflow.cn/v1; use https://api.siliconflow.com/v1 for global",
		extraModelPlaceholder: "例如：Pro/deepseek-ai/DeepSeek-V3.2 或 Qwen/Qwen3-14B",
		extraModelPlaceholderEn: "e.g. Pro/deepseek-ai/DeepSeek-V3.2 or Qwen/Qwen3-14B",
	},
	"moonshotai-cn": { name: "Kimi（开放平台）", nameEn: "Kimi (China API)", description: "Moonshot AI 中国站 API，长上下文", descriptionEn: "Moonshot AI China API with long context", keyUrl: "https://platform.moonshot.cn/console/api-keys", domain: "moonshot.cn", icon: "providers/moonshot.svg", model: "kimi-k3.1-pro", color: "#111111" },
	"kimi-coding": { name: "Kimi Code", description: "Kimi 会员 / Code 订阅，支持一键 OAuth 登录", descriptionEn: "Kimi Code subscription with one-click OAuth", keyUrl: "https://www.kimi.com/coding", domain: "kimi.com", icon: "providers/moonshot.svg", model: "k3.1-pro", color: "#111111" },
	zai: { name: "智谱 GLM", nameEn: "Zhipu GLM", description: "智谱 AI 开放平台", descriptionEn: "Zhipu AI GLM open platform", keyUrl: "https://open.bigmodel.cn/usercenter/apikeys", domain: "bigmodel.cn", icon: "providers/zhipu.svg", model: "glm-5.3", color: "#3859ff" },
	"minimax-cn": { name: "MiniMax", nameEn: "MiniMax (China)", description: "MiniMax 中国站", descriptionEn: "MiniMax China API", keyUrl: "https://platform.minimaxi.com/user-center/basic-information/interface-key", domain: "minimaxi.com", icon: "providers/minimax.svg", model: "MiniMax-M3", color: "#f23f5d" },
	"github-copilot": { name: "GitHub Copilot", description: "Copilot 订阅一键登录（含 Claude / GPT / Gemini）", descriptionEn: "One-click login with Copilot subscription (Claude / GPT / Gemini)", domain: "github.com", model: "claude-sonnet-5.5", color: "#24292f" },
	"openai-codex": { name: "OpenAI Codex", description: "ChatGPT Plus / Pro 订阅一键登录", descriptionEn: "One-click login with ChatGPT Plus / Pro", domain: "openai.com", model: "gpt-6-luna", color: "#10a37f" },
	anthropic: { name: "Anthropic Claude", description: "Claude 系列模型", descriptionEn: "Claude flagship models via API key", keyUrl: "https://console.anthropic.com/settings/keys", domain: "anthropic.com", model: "claude-sonnet-5-5", color: "#d97757" },
	openai: { name: "OpenAI", description: "GPT 系列 API 模型", descriptionEn: "GPT series models via API key", keyUrl: "https://platform.openai.com/api-keys", domain: "openai.com", model: "gpt-5.4-mini", color: "#10a37f" },
	google: { name: "Google Gemini", description: "Gemini 系列模型", descriptionEn: "Gemini models via Google AI Studio", keyUrl: "https://aistudio.google.com/apikey", domain: "aistudio.google.com", model: "gemini-flash-latest", color: "#4285f4" },
	moonshotai: { name: "Moonshot AI（国际）", nameEn: "Moonshot AI (Global)", description: "Moonshot AI 国际站", descriptionEn: "Moonshot AI international API", keyUrl: "https://platform.moonshot.ai/console/api-keys", domain: "moonshot.ai", icon: "providers/moonshot.svg", model: "kimi-k3.1-pro", color: "#111111" },
	"opencode-go": { name: "OpenCode Go", description: "OpenCode 订阅制多模型聚合渠道（含免费模型）", descriptionEn: "Multi-model subscription gateway (includes free tier)", keyUrl: "https://opencode.ai/auth", domain: "opencode.ai", model: "claude-haiku-5-5", color: "#111111" },
	opencode: { name: "OpenCode Zen", description: "OpenCode 按量多模型聚合渠道（Claude / GPT / Gemini 等）", descriptionEn: "Pay-as-you-go gateway (Claude / GPT / Gemini)", keyUrl: "https://opencode.ai/auth", domain: "opencode.ai", model: "claude-sonnet-5-5", color: "#18181b" },
	openrouter: { name: "OpenRouter", description: "一个账号调用多家模型，支持一键 OAuth 登录", descriptionEn: "Access 200+ models with one account & one-click OAuth", keyUrl: "https://openrouter.ai/keys", domain: "openrouter.ai", model: "~anthropic/claude-sonnet-latest", color: "#6467f2" },
	xai: { name: "xAI Grok", description: "Grok 系列模型，支持 SuperGrok 一键登录", descriptionEn: "Grok models with API key or SuperGrok login", keyUrl: "https://console.x.ai", domain: "x.ai", model: "grok-4.7", color: "#111111" },
	mistral: { name: "Mistral", description: "Mistral 系列模型", descriptionEn: "Mistral AI models", keyUrl: "https://console.mistral.ai/api-keys", domain: "mistral.ai", model: "mistral-large-latest", color: "#fa520f" },
	groq: { name: "Groq", description: "高速推理的开源模型", descriptionEn: "Ultra-fast inference for open models", keyUrl: "https://console.groq.com/keys", domain: "groq.com", model: "openai/gpt-oss-120b", color: "#f55036" },
	[CUSTOM_PROVIDER]: { name: "自定义（OpenAI 兼容）", nameEn: "Custom (OpenAI-Compatible)", description: "Ollama、LM Studio、vLLM 或任意中转服务", descriptionEn: "Ollama, LM Studio, vLLM, or any compatible proxy", domain: "", color: "#6a5cf6" },
};

/** Settings order for zh-CN: Chinese providers & one-click OAuth subscriptions first. */
export const PROVIDER_ORDER = [
	"deepseek",
	BAILIAN_PROVIDER,
	VOLCENGINE_PROVIDER,
	SILICONFLOW_PROVIDER,
	"moonshotai-cn",
	"kimi-coding",
	"zai",
	"minimax-cn",
	"github-copilot",
	"openai-codex",
	"openrouter",
	"opencode-go",
	"opencode",
	"anthropic",
	"openai",
	"google",
	"xai",
	"moonshotai",
	"mistral",
	"groq",
	CUSTOM_PROVIDER,
];

/** Settings order for en: global OAuth & frontier APIs first, China-specific APIs at the bottom. */
export const PROVIDER_ORDER_EN = [
	"openrouter",
	"github-copilot",
	"openai-codex",
	"anthropic",
	"openai",
	"google",
	"xai",
	"opencode-go",
	"opencode",
	"mistral",
	"groq",
	"deepseek",
	SILICONFLOW_PROVIDER,
	BAILIAN_PROVIDER,
	VOLCENGINE_PROVIDER,
	"moonshotai",
	"kimi-coding",
	"zai",
	"moonshotai-cn",
	"minimax-cn",
	CUSTOM_PROVIDER,
];

export function providerOrderFor(locale: Locale = getLocale()): string[] {
	return locale === "en" ? PROVIDER_ORDER_EN : PROVIDER_ORDER;
}

export function providerMeta(id: string, fallbackName = id, locale: Locale = getLocale()): ProviderMeta {
	const m = META[id];
	if (m) {
		if (locale === "en") {
			return {
				...m,
				name: m.nameEn ?? m.name,
				description: m.descriptionEn ?? m.description,
				baseUrlHint: m.baseUrlHintEn ?? m.baseUrlHint,
				extraModelPlaceholder: m.extraModelPlaceholderEn ?? m.extraModelPlaceholder,
			};
		}
		return m;
	}
	if (isCustomProvider(id)) {
		return {
			name: fallbackName === id ? bi("自定义渠道", "Custom Channel", locale) : fallbackName,
			description: bi("Ollama、LM Studio、vLLM 或任意兼容中转服务", "Ollama, LM Studio, vLLM, or any compatible proxy", locale),
			domain: "",
			color: customColorFor(id),
		};
	}
	return { name: fallbackName, description: "", domain: "", color: "#8a8b93" };
}

/** Effective channel title shown across Settings, ModelPicker and Onboarding, respecting user custom names. */
export function providerDisplayName(settings: Settings, id: string, fallbackName?: string, locale: Locale = getLocale()): string {
	if (isCustomProvider(id)) {
		const ch = settings.customChannels?.find((c) => c.id === id);
		const named = ch?.name?.trim() || settings.channelNames?.[id]?.trim();
		if (named) return named;
		return providerMeta(id, fallbackName, locale).name;
	}
	const alias = settings.channelNames?.[id]?.trim();
	if (alias) return alias;
	return providerMeta(id, fallbackName, locale).name;
}
