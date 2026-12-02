import { type Api, createModels, createProvider, type Model, type MutableModels, type OpenAICompletionsCompat, type Provider } from "@earendil-works/pi-ai";
import { anthropicMessagesApi } from "@earendil-works/pi-ai/api/anthropic-messages.lazy";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { openAIResponsesApi } from "@earendil-works/pi-ai/api/openai-responses.lazy";
import { anthropicProvider } from "@earendil-works/pi-ai/providers/anthropic";
import { deepseekProvider } from "@earendil-works/pi-ai/providers/deepseek";
import { githubCopilotProvider } from "@earendil-works/pi-ai/providers/github-copilot";
import { googleProvider } from "@earendil-works/pi-ai/providers/google";
import { groqProvider } from "@earendil-works/pi-ai/providers/groq";
import { kimiCodingProvider } from "@earendil-works/pi-ai/providers/kimi-coding";
import { minimaxCnProvider } from "@earendil-works/pi-ai/providers/minimax-cn";
import { mistralProvider } from "@earendil-works/pi-ai/providers/mistral";
import { moonshotaiProvider } from "@earendil-works/pi-ai/providers/moonshotai";
import { moonshotaiCnProvider } from "@earendil-works/pi-ai/providers/moonshotai-cn";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import { openaiCodexProvider } from "@earendil-works/pi-ai/providers/openai-codex";
import { opencodeProvider } from "@earendil-works/pi-ai/providers/opencode";
import { opencodeGoProvider } from "@earendil-works/pi-ai/providers/opencode-go";
import { openrouterProvider } from "@earendil-works/pi-ai/providers/openrouter";
import { xaiProvider } from "@earendil-works/pi-ai/providers/xai";
import { zaiProvider } from "@earendil-works/pi-ai/providers/zai";
import { bi, getLocale } from "../i18n";
import type { CustomApiProtocol, CustomChannel, CustomModelSpec, Settings } from "../settings";
import { BAILIAN_PROVIDER, bailianProvider, SILICONFLOW_PROVIDER, siliconflowProvider, VOLCENGINE_PROVIDER, volcengineProvider } from "./cnProviders";
import { browserOAuthAuth, createChromeCredentialStore, isOAuthProvider } from "./oauth";
import { providerDisplayName, providerOrderFor } from "./providerMeta";

export const CUSTOM_PROVIDER = "custom";

export function isCustomProvider(id: string): boolean {
	return id === CUSTOM_PROVIDER || id.startsWith("custom:");
}

export function getCustomChannel(settings: Settings, id: string): CustomChannel | undefined {
	return settings.customChannels?.find((c) => c.id === id);
}

/** Providers offered in settings. Each import pulls only that provider's catalog; SDKs load lazily. */
const PROVIDER_FACTORIES: Array<() => Provider<Api>> = [
	anthropicProvider,
	openaiProvider,
	openaiCodexProvider,
	githubCopilotProvider,
	googleProvider,
	deepseekProvider,
	bailianProvider,
	volcengineProvider,
	siliconflowProvider,
	moonshotaiCnProvider,
	kimiCodingProvider,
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

function patchBrowserOAuth(provider: Provider<Api>): Provider<Api> {
	if (!isOAuthProvider(provider.id)) return provider;
	return {
		...provider,
		auth: {
			...provider.auth,
			oauth: browserOAuthAuth(provider.id),
		},
	};
}

const ZERO_COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

/** Deduplicated list of model specs configured on a custom channel (primary `modelId` first, then `models`). */
export function listCustomChannelModelSpecs(c: CustomChannel): CustomModelSpec[] {
	const out: CustomModelSpec[] = [];
	const seen = new Set<string>();
	const primary = c.modelId?.trim();
	if (primary) {
		seen.add(primary);
		out.push({
			id: primary,
			contextWindow: c.contextWindow,
			vision: c.vision !== false,
			reasoning: !!c.reasoning,
		});
	}
	for (const item of c.models ?? []) {
		const id = item?.id?.trim();
		if (!id || seen.has(id)) continue;
		seen.add(id);
		out.push({
			id,
			name: item.name?.trim() || undefined,
			contextWindow: item.contextWindow ?? c.contextWindow,
			vision: item.vision ?? c.vision !== false,
			reasoning: item.reasoning ?? !!c.reasoning,
		});
	}
	return out;
}

function buildCustomModel(channel: CustomChannel, spec: CustomModelSpec): Model<Api> {
	const api: CustomApiProtocol = channel.api ?? "openai-completions";
	const vision = spec.vision !== false;
	const reasoning = !!spec.reasoning;
	const contextWindow = spec.contextWindow && spec.contextWindow >= 1024 ? spec.contextWindow : channel.contextWindow || 128000;
	const displayName = spec.name?.trim() || spec.id;

	if (api === "anthropic-messages") {
		const m: Model<"anthropic-messages"> = {
			id: spec.id,
			name: displayName,
			api: "anthropic-messages",
			provider: channel.id,
			baseUrl: channel.baseUrl,
			reasoning,
			input: vision ? ["text", "image"] : ["text"],
			cost: ZERO_COST,
			contextWindow,
			maxTokens: 16384,
			compat: { supportsLongCacheRetention: false },
		};
		return m;
	}
	if (api === "openai-responses") {
		const m: Model<"openai-responses"> = {
			id: spec.id,
			name: displayName,
			api: "openai-responses",
			provider: channel.id,
			baseUrl: channel.baseUrl,
			reasoning,
			input: vision ? ["text", "image"] : ["text"],
			cost: ZERO_COST,
			contextWindow,
			maxTokens: 16384,
			compat: { supportsDeveloperRole: false, promptCacheKeyMode: "disabled", supportsLongCacheRetention: false },
		};
		return m;
	}
	const m: Model<"openai-completions"> = {
		id: spec.id,
		name: displayName,
		api: "openai-completions",
		provider: channel.id,
		baseUrl: channel.baseUrl,
		reasoning,
		input: vision ? ["text", "image"] : ["text"],
		cost: ZERO_COST,
		contextWindow,
		maxTokens: 16384,
		// Ollama / vLLM / LM Studio / OneAPI / NewAPI relay servers.
		compat: {
			supportsDeveloperRole: false,
			supportsReasoningEffort: reasoning,
			supportsStore: false,
			maxTokensField: "max_tokens",
			promptCacheKeyMode: "disabled",
			supportsLongCacheRetention: false,
		},
	};
	return m;
}

function buildExtraBuiltinModel(providerId: string, base: Provider<Api>, effectiveBaseUrl: string, spec: CustomModelSpec): Model<Api> {
	const sample = base.getModels()[0];
	const api = sample?.api ?? "openai-completions";
	const vision = spec.vision !== false;
	const reasoning = !!spec.reasoning;
	const contextWindow = spec.contextWindow && spec.contextWindow >= 1024 ? spec.contextWindow : (sample?.contextWindow ?? 128000);
	const maxTokens = sample?.maxTokens ?? 16384;
	const name = spec.name?.trim() ? `${spec.name.trim()} (${spec.id})` : spec.id;

	if (api === "openai-completions") {
		const compat: OpenAICompletionsCompat = {
			supportsStore: false,
			supportsDeveloperRole: false,
			supportsReasoningEffort: false,
			maxTokensField: "max_tokens",
			promptCacheKeyMode: "disabled",
			supportsLongCacheRetention: false,
			...(reasoning && providerId === VOLCENGINE_PROVIDER ? { thinkingFormat: "deepseek" as const } : {}),
			...(reasoning && (providerId === BAILIAN_PROVIDER || providerId === SILICONFLOW_PROVIDER) ? { thinkingFormat: "qwen" as const } : {}),
		};
		const m: Model<"openai-completions"> = {
			id: spec.id,
			name,
			api: "openai-completions",
			provider: providerId,
			baseUrl: effectiveBaseUrl,
			reasoning,
			input: vision ? ["text", "image"] : ["text"],
			cost: ZERO_COST,
			contextWindow,
			maxTokens,
			compat,
		};
		return m;
	}

	return {
		...(sample ?? {}),
		id: spec.id,
		name,
		api,
		provider: providerId,
		baseUrl: effectiveBaseUrl,
		reasoning,
		input: vision ? ["text", "image"] : ["text"],
		cost: ZERO_COST,
		contextWindow,
		maxTokens,
	} as Model<Api>;
}

function wrapBuiltinProvider(base: Provider<Api>, baseUrlOverride: string | undefined, extras: CustomModelSpec[]): Provider<Api> {
	const cleanUrl = baseUrlOverride?.trim() || undefined;
	const validExtras = extras.filter((m) => m && typeof m.id === "string" && m.id.trim().length > 0);
	if (!cleanUrl && validExtras.length === 0) return base;

	const effectiveBaseUrl = cleanUrl ?? base.baseUrl ?? "";
	const extraModels = validExtras.map((spec) => buildExtraBuiltinModel(base.id, base, effectiveBaseUrl, { ...spec, id: spec.id.trim() }));
	const extraIds = new Set(extraModels.map((m) => m.id));
	const baseModels = base
		.getModels()
		.filter((m) => !extraIds.has(m.id))
		.map((m) => (cleanUrl ? { ...m, baseUrl: cleanUrl } : m));
	const merged = [...extraModels, ...baseModels];

	return {
		...base,
		baseUrl: effectiveBaseUrl,
		getModels: () => merged,
		getAllModels: () => merged,
	};
}

let models: MutableModels | undefined;
const baseBuiltins = new Map<string, Provider<Api>>();
const registeredCustomIds = new Set<string>();
let builtinOverlayKey = "";
let customKey = "";
let latestSettings: Settings | undefined;

function ensureInitialized(): MutableModels {
	if (!models) {
		models = createModels({ credentials: createChromeCredentialStore(() => latestSettings) });
		for (const factory of PROVIDER_FACTORIES) {
			const built = patchBrowserOAuth(factory());
			baseBuiltins.set(built.id, built);
			models.setProvider(built);
		}
	}
	return models;
}

/** Default upstream Base URL for a built-in provider, used as placeholder in Settings. */
export function defaultProviderBaseUrl(providerId: string): string | undefined {
	ensureInitialized();
	return baseBuiltins.get(providerId)?.baseUrl;
}

/** The shared pi-ai Models collection, wired to our chrome.storage OAuth credential store and custom channels. */
export function getModels(settings: Settings): MutableModels {
	latestSettings = settings;
	const collection = ensureInitialized();

	const nextBuiltinKey = JSON.stringify([settings.providerBaseUrls ?? {}, settings.extraModels ?? {}]);
	if (nextBuiltinKey !== builtinOverlayKey) {
		builtinOverlayKey = nextBuiltinKey;
		for (const [id, base] of baseBuiltins) {
			const overrideUrl = settings.providerBaseUrls?.[id];
			const extras = settings.extraModels?.[id] ?? [];
			collection.setProvider(wrapBuiltinProvider(base, overrideUrl, extras));
		}
	}

	const channels = settings.customChannels ?? [];
	const nextCustomKey = `${getLocale()}:${JSON.stringify(channels)}`;
	if (nextCustomKey !== customKey) {
		customKey = nextCustomKey;
		const nextIds = new Set(channels.map((c) => c.id));
		for (const oldId of registeredCustomIds) {
			if (!nextIds.has(oldId)) {
				collection.deleteProvider(oldId);
				registeredCustomIds.delete(oldId);
			}
		}
		for (const ch of channels) {
			const api = ch.api ?? "openai-completions";
			const specs = ch.baseUrl?.trim() ? listCustomChannelModelSpecs(ch) : [];
			const apiImpl =
				api === "anthropic-messages"
					? anthropicMessagesApi()
					: api === "openai-responses"
						? openAIResponsesApi()
						: openAICompletionsApi();
			collection.setProvider(
				createProvider({
					id: ch.id,
					name: ch.name?.trim() || bi("自定义渠道", "Custom Channel"),
					baseUrl: ch.baseUrl?.trim() || "",
					// Keyless local servers (Ollama, LM Studio) get a placeholder token they ignore.
					auth: {
						apiKey: {
							name: ch.name?.trim() || "Custom endpoint",
							resolve: async ({ credential }) => ({ auth: { apiKey: credential?.key || ch.apiKey?.trim() || "local" } }),
						},
					},
					models: specs.map((spec) => buildCustomModel(ch, spec)),
					api: apiImpl,
				}),
			);
			registeredCustomIds.add(ch.id);
		}
	}

	return collection;
}

export function listProviders(settings: Settings): { id: string; name: string }[] {
	const locale = getLocale();
	const order = providerOrderFor(locale);
	const customOrder = new Map((settings.customChannels ?? []).map((c, idx) => [c.id, idx]));
	const rank = (id: string) => {
		if (isCustomProvider(id)) return order.length + (customOrder.get(id) ?? 999);
		const i = order.indexOf(id);
		return i < 0 ? order.length - 1 : i;
	};
	return getModels(settings)
		.getProviders()
		.map((p) => ({ id: p.id, name: providerDisplayName(settings, p.id, p.name ?? p.id, locale) }))
		.toSorted((a, b) => rank(a.id) - rank(b.id));
}

export function listModels(settings: Settings, provider: string): readonly Model<Api>[] {
	const all = getModels(settings).getModels(provider);
	if (provider === "github-copilot") {
		const ids = settings.oauth?.["github-copilot"]?.availableModelIds;
		if (Array.isArray(ids) && ids.length > 0) {
			const allow = new Set(ids.filter((x): x is string => typeof x === "string"));
			const filtered = all.filter((m) => allow.has(m.id));
			if (filtered.length > 0) return filtered;
		}
	}
	return all;
}

export function hasOAuthCredential(settings: Settings, provider: string): boolean {
	const cred = settings.oauth?.[provider];
	return cred?.type === "oauth" && !!cred.access;
}

export function hasProviderCredentials(settings: Settings, provider: string): boolean {
	if (isCustomProvider(provider)) {
		const ch = getCustomChannel(settings, provider);
		return !!ch && !!ch.baseUrl.trim() && listCustomChannelModelSpecs(ch).length > 0;
	}
	return hasOAuthCredential(settings, provider) || !!apiKeyFor(settings, provider);
}

/** Providers the user can switch to: those with an API key or OAuth session, plus configured custom channels. */
export function configuredProviders(settings: Settings): { id: string; name: string }[] {
	return listProviders(settings).filter((p) => hasProviderCredentials(settings, p.id));
}

/** The model id shown in the composer for the current settings. */
export function currentModelId(settings: Settings): string {
	const all = listModels(settings, settings.provider);
	if (settings.modelId && all.some((m) => m.id === settings.modelId)) return settings.modelId;
	if (isCustomProvider(settings.provider)) return all[0]?.id ?? getCustomChannel(settings, settings.provider)?.modelId ?? "";
	return all[0]?.id ?? settings.modelId;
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
	if (!model) {
		throw new AiNotConfiguredError(
			bi(
				`找不到模型：${settings.provider}/${settings.modelId}，请在「模型」中选择默认模型。`,
				`Model not found: ${settings.provider}/${settings.modelId}. Please pick a default model in Settings → Models.`,
			),
		);
	}
	return model;
}

/**
 * Resolve the optional lightweight fast model for background utility tasks (titles, brief ranking,
 * tab grouping, history search, context compaction). Cleanly falls back to the default chat model.
 */
export function resolveFastModel(settings: Settings): Model<Api> {
	const provider = settings.fastProvider?.trim();
	if (provider && hasProviderCredentials(settings, provider)) {
		const all = listModels(settings, provider);
		const match = all.find((m) => m.id === settings.fastModelId) ?? all[0];
		if (match) return match;
	}
	return resolveModel(settings);
}

export function apiKeyFor(settings: Settings, provider: string): string | undefined {
	if (isCustomProvider(provider)) return getCustomChannel(settings, provider)?.apiKey?.trim() || undefined;
	return settings.apiKeys[provider]?.trim() || undefined;
}

/**
 * Value to pass as `options.apiKey` to pi-ai. Returns `undefined` when an OAuth credential is active
 * so pi-ai's CredentialStore resolves OAuth, auto-refreshes expiring tokens, and applies per-account
 * headers/baseUrl (GitHub Copilot, Kimi Code, OpenAI Codex, xAI).
 */
export function apiKeyOverrideFor(settings: Settings, provider: string): string | undefined {
	if (hasOAuthCredential(settings, provider)) return undefined;
	return apiKeyFor(settings, provider);
}

export function assertConfigured(settings: Settings): void {
	if (!hasProviderCredentials(settings, settings.provider)) {
		throw new AiNotConfiguredError(
			bi(
				"尚未配置模型凭据：打开「设置 → 模型」，选择渠道并登录账号或填写 API Key。",
				"No model credentials configured: open Settings → Models to sign in or enter an API key.",
			),
		);
	}
}

const NON_CHAT_MODEL_RE =
	/(?:^|[-_/])(embedding|embed|rerank|reranker|bge|whisper|tts|speech|audio|cosyvoice|paraformer|flux|stable-diffusion|sdxl|wanx|cogview|dall-e|imagen|moderation|omni-moderation)(?:$|[-_/.0-9])/i;

function inferModelCapabilities(id: string): { vision: boolean; reasoning: boolean } {
	const s = id.toLowerCase();
	const vision = /(?:^|[-_/])(vl|vision|qvq|pixtral|llava)(?:$|[-_/.0-9])|gpt-4o|gpt-4\.1|gpt-5|claude-3|claude-sonnet|claude-opus|claude-haiku|gemini|kimi-k2\.5|qwen3\.5|seed-1-[68]|seed-2/i.test(s);
	const reasoning = /(?:^|[-_/])(r1|qwq|qvq|o1|o3|o4|thinking|reasoner)(?:$|[-_/.0-9])|qwen3|deepseek-v3\.2|glm-4\.[67]|glm-5|kimi-k2\.5|seed-1-[68]|seed-2|claude-sonnet|claude-opus|gemini-2\.5|gemini-3/i.test(s);
	return { vision, reasoning };
}

/**
 * Query `/models` from an OpenAI-compatible or Anthropic-compatible endpoint to discover available chat models.
 */
export async function fetchEndpointModels(options: {
	baseUrl: string;
	apiKey?: string;
	api?: CustomApiProtocol;
	providerId?: string;
	signal?: AbortSignal;
}): Promise<CustomModelSpec[]> {
	const rawBase = options.baseUrl.trim().replace(/\/+$/, "");
	if (!rawBase) throw new Error(bi("请先填写 Base URL", "Please enter a Base URL first"));

	const isAnthropic = options.api === "anthropic-messages";
	const urls =
		options.providerId === SILICONFLOW_PROVIDER
			? [`${rawBase}/models?type=text&sub_type=chat`, `${rawBase}/models`]
			: isAnthropic && !rawBase.endsWith("/v1")
				? [`${rawBase}/v1/models`, `${rawBase}/models`]
				: [`${rawBase}/models`, ...(rawBase.endsWith("/v1") ? [] : [`${rawBase}/v1/models`])];

	const headers: Record<string, string> = { Accept: "application/json" };
	const key = options.apiKey?.trim();
	if (key) {
		headers.Authorization = `Bearer ${key}`;
		if (isAnthropic) {
			headers["x-api-key"] = key;
			headers["anthropic-version"] = "2023-06-01";
		}
	}

	let lastError = bi("未获取到模型列表", "No models returned");
	for (const url of urls) {
		try {
			const res = await fetch(url, {
				headers,
				signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
			});
			if (!res.ok) {
				const text = await res.text().catch(() => "");
				lastError = `HTTP ${res.status}${text ? `: ${text.slice(0, 120)}` : ""}`;
				continue;
			}
			const json = (await res.json()) as { data?: unknown[]; models?: unknown[] };
			const rawList = Array.isArray(json.data) ? json.data : Array.isArray(json.models) ? json.models : [];
			const out: CustomModelSpec[] = [];
			const seen = new Set<string>();
			for (const entry of rawList) {
				if (!entry || typeof entry !== "object") continue;
				const obj = entry as Record<string, unknown>;
				const id = (typeof obj.id === "string" ? obj.id : typeof obj.name === "string" ? obj.name : "").trim();
				if (!id || seen.has(id) || NON_CHAT_MODEL_RE.test(id)) continue;
				seen.add(id);
				const displayName = typeof obj.display_name === "string" && obj.display_name.trim() ? obj.display_name.trim() : undefined;
				const ctxLen =
					typeof obj.context_length === "number" && obj.context_length >= 1024
						? obj.context_length
						: typeof obj.max_model_len === "number" && obj.max_model_len >= 1024
							? obj.max_model_len
							: undefined;
				const inferred = inferModelCapabilities(id);
				out.push({
					id,
					...(displayName && displayName !== id ? { name: displayName } : {}),
					...(ctxLen ? { contextWindow: ctxLen } : {}),
					vision: inferred.vision,
					reasoning: inferred.reasoning,
				});
			}
			if (out.length > 0) return out;
			lastError = bi("接口返回的模型列表为空", "Endpoint returned an empty model list");
		} catch (err) {
			if (options.signal?.aborted) throw err;
			lastError = err instanceof Error ? err.message : String(err);
		}
	}
	throw new Error(bi(`获取模型列表失败（${lastError}）`, `Failed to fetch models (${lastError})`));
}
