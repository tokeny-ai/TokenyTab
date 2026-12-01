// Display metadata for model providers (settings → 模型): Chinese names, where to get an API key,
// and an icon. Providers without a bundled icon fall back to the site's favicon / a letter tile.
import { CUSTOM_PROVIDER } from "./models";

export interface ProviderMeta {
	name: string;
	/** Short line under the name in the channel header. */
	description: string;
	/** Console page where the user creates an API key. */
	keyUrl?: string;
	/** Site domain, for the favicon fallback. */
	domain: string;
	/** Bundled icon under public/providers. */
	icon?: string;
	/** Suggested default model: a current, general-purpose one (catalogs are alphabetical, so the first is often not). */
	model?: string;
	color: string;
}

const META: Record<string, ProviderMeta> = {
	deepseek: { name: "DeepSeek", description: "深度求索，性价比高的中文大模型", keyUrl: "https://platform.deepseek.com/api_keys", domain: "deepseek.com", icon: "providers/deepseek.svg", model: "deepseek-flash", color: "#4d6bfe" },
	"moonshotai-cn": { name: "Kimi（开放平台）", description: "Moonshot AI 中国站 API，长上下文", keyUrl: "https://platform.moonshot.cn/console/api-keys", domain: "moonshot.cn", icon: "providers/moonshot.svg", model: "kimi-k3.1-pro", color: "#111111" },
	"kimi-coding": { name: "Kimi Code", description: "Kimi 会员 / Code 订阅，支持一键 OAuth 登录", keyUrl: "https://www.kimi.com/coding", domain: "kimi.com", icon: "providers/moonshot.svg", model: "k3.1-pro", color: "#111111" },
	zai: { name: "智谱 GLM", description: "智谱 AI 开放平台", keyUrl: "https://open.bigmodel.cn/usercenter/apikeys", domain: "bigmodel.cn", icon: "providers/zhipu.svg", model: "glm-5.3", color: "#3859ff" },
	"minimax-cn": { name: "MiniMax", description: "MiniMax 中国站", keyUrl: "https://platform.minimaxi.com/user-center/basic-information/interface-key", domain: "minimaxi.com", icon: "providers/minimax.svg", model: "MiniMax-M3", color: "#f23f5d" },
	"github-copilot": { name: "GitHub Copilot", description: "Copilot 订阅一键登录（含 Claude / GPT / Gemini）", domain: "github.com", model: "claude-sonnet-5.5", color: "#24292f" },
	"openai-codex": { name: "OpenAI Codex", description: "ChatGPT Plus / Pro 订阅一键登录", domain: "openai.com", model: "gpt-6-luna", color: "#10a37f" },
	anthropic: { name: "Anthropic Claude", description: "Claude 系列模型", keyUrl: "https://console.anthropic.com/settings/keys", domain: "anthropic.com", model: "claude-sonnet-5-5", color: "#d97757" },
	openai: { name: "OpenAI", description: "GPT 系列 API 模型", keyUrl: "https://platform.openai.com/api-keys", domain: "openai.com", model: "gpt-5.4-mini", color: "#10a37f" },
	google: { name: "Google Gemini", description: "Gemini 系列模型", keyUrl: "https://aistudio.google.com/apikey", domain: "aistudio.google.com", model: "gemini-flash-latest", color: "#4285f4" },
	moonshotai: { name: "Moonshot AI（国际）", description: "Moonshot AI 国际站", keyUrl: "https://platform.moonshot.ai/console/api-keys", domain: "moonshot.ai", icon: "providers/moonshot.svg", model: "kimi-k3.1-pro", color: "#111111" },
	"opencode-go": { name: "OpenCode Go", description: "OpenCode 订阅制多模型聚合渠道（含免费模型）", keyUrl: "https://opencode.ai/auth", domain: "opencode.ai", model: "claude-haiku-5-5", color: "#111111" },
	opencode: { name: "OpenCode Zen", description: "OpenCode 按量多模型聚合渠道（Claude / GPT / Gemini 等）", keyUrl: "https://opencode.ai/auth", domain: "opencode.ai", model: "claude-sonnet-5-5", color: "#18181b" },
	openrouter: { name: "OpenRouter", description: "一个账号调用多家模型，支持一键 OAuth 登录", keyUrl: "https://openrouter.ai/keys", domain: "openrouter.ai", model: "~anthropic/claude-sonnet-latest", color: "#6467f2" },
	xai: { name: "xAI Grok", description: "Grok 系列模型，支持 SuperGrok 一键登录", keyUrl: "https://console.x.ai", domain: "x.ai", model: "grok-4.7", color: "#111111" },
	mistral: { name: "Mistral", description: "Mistral 系列模型", keyUrl: "https://console.mistral.ai/api-keys", domain: "mistral.ai", model: "mistral-large-latest", color: "#fa520f" },
	groq: { name: "Groq", description: "高速推理的开源模型", keyUrl: "https://console.groq.com/keys", domain: "groq.com", model: "openai/gpt-oss-120b", color: "#f55036" },
	[CUSTOM_PROVIDER]: { name: "自定义（OpenAI 兼容）", description: "Ollama、LM Studio、vLLM 或中转服务", domain: "", color: "#6a5cf6" },
};

/** Settings order: Chinese providers & one-click OAuth subscriptions first, then international APIs, custom last. */
export const PROVIDER_ORDER = [
	"deepseek",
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

export function providerMeta(id: string, fallbackName = id): ProviderMeta {
	return META[id] ?? { name: fallbackName, description: "", domain: "", color: "#8a8b93" };
}
