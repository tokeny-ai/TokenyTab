import { type Api, createModels, createProvider, type Model, type MutableModels, type Provider } from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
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
import type { CustomEndpoint, Settings } from "../settings";
import { browserOAuthAuth, createChromeCredentialStore, isOAuthProvider } from "./oauth";

export const CUSTOM_PROVIDER = "custom";

/** Providers offered in settings. Each import pulls only that provider's catalog; SDKs load lazily. */
const PROVIDER_FACTORIES: Array<() => Provider<Api>> = [
	anthropicProvider,
	openaiProvider,
	openaiCodexProvider,
	githubCopilotProvider,
	googleProvider,
	deepseekProvider,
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

function customModel(c: CustomEndpoint): Model<"openai-completions"> {
	const vision = c.vision !== false;
	const reasoning = !!c.reasoning;
	return {
		id: c.modelId,
		name: `${c.modelId} ${bi("(自定义)", "(Custom)")}`,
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
let latestSettings: Settings | undefined;

/** The shared pi-ai Models collection, wired to our chrome.storage OAuth credential store and custom endpoint. */
export function getModels(settings: Settings): MutableModels {
	latestSettings = settings;
	if (!models) {
		models = createModels({ credentials: createChromeCredentialStore(() => latestSettings) });
		for (const factory of PROVIDER_FACTORIES) models.setProvider(patchBrowserOAuth(factory()));
	}
	const key = `${getLocale()}:${JSON.stringify(settings.custom)}`;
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
	if (provider === CUSTOM_PROVIDER) return !!settings.custom.modelId && !!settings.custom.baseUrl;
	return hasOAuthCredential(settings, provider) || !!apiKeyFor(settings, provider);
}

/** Providers the user can switch to: those with an API key or OAuth session, plus the custom endpoint once configured. */
export function configuredProviders(settings: Settings): { id: string; name: string }[] {
	return listProviders(settings).filter((p) => hasProviderCredentials(settings, p.id));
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
	if (provider && hasProviderCredentials(settings, provider)) {
		const all = listModels(settings, provider);
		const wanted = provider === CUSTOM_PROVIDER ? settings.custom.modelId : settings.fastModelId;
		const match = all.find((m) => m.id === wanted) ?? all[0];
		if (match) return match;
	}
	return resolveModel(settings);
}

export function apiKeyFor(settings: Settings, provider: string): string | undefined {
	if (provider === CUSTOM_PROVIDER) return settings.custom.apiKey || undefined;
	return settings.apiKeys[provider] || undefined;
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
		throw new AiNotConfiguredError("尚未配置模型凭据：打开「设置 → 模型」，选择渠道并登录账号或填写 API Key。");
	}
}
