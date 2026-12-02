import { bi, defaultCityForLocale, getLocale, type LanguagePref, type Locale, setActiveLanguage } from "./i18n";
import type { SearchEngineId } from "./search";
import type { FocusState } from "./types";

export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high";

export type CustomApiProtocol = "openai-completions" | "anthropic-messages" | "openai-responses";

export interface CustomModelSpec {
	id: string;
	name?: string;
	contextWindow?: number;
	vision?: boolean;
	reasoning?: boolean;
}

export interface CustomEndpoint {
	/** OpenAI-compatible base URL, e.g. http://localhost:11434/v1 for Ollama. */
	baseUrl: string;
	modelId: string;
	apiKey: string;
	contextWindow: number;
	/** Whether the custom model accepts image inputs (screenshots, attachments, Photopea previews). */
	vision?: boolean;
	/** Whether the custom model supports reasoning / thinking effort. */
	reasoning?: boolean;
}

export interface CustomChannel extends CustomEndpoint {
	/** Provider id: "custom" or "custom:<id>". */
	id: string;
	/** User-defined display name for this channel. */
	name: string;
	/** Wire protocol; defaults to "openai-completions". */
	api?: CustomApiProtocol;
	/** Optional additional models hosted on the same endpoint. */
	models?: CustomModelSpec[];
}

export interface OAuthCredential {
	type: "oauth";
	access: string;
	refresh: string;
	/** Expiry epoch ms; Number.MAX_SAFE_INTEGER for non-expiring credentials. */
	expires: number;
	[key: string]: unknown;
}

export interface Settings {
	/** pi-ai provider id, or a custom channel id ("custom" / "custom:<id>"). */
	provider: string;
	modelId: string;
	/** Active direct Web Chat target in the composer ("" = use API provider/model; e.g. "chatgpt" = forward directly & stream live). */
	webChatTarget: string;
	/** Optional lightweight/fast model for background tasks (titles, brief, tab clustering, compaction). Empty = follow default model. */
	fastProvider: string;
	fastModelId: string;
	apiKeys: Record<string, string>;
	/** OAuth credentials keyed by provider id (auto-refreshed by pi-ai's CredentialStore). */
	oauth: Record<string, OAuthCredential>;
	/** User-defined display names keyed by provider id (built-in or custom channels). */
	channelNames: Record<string, string>;
	/** Optional Base URL overrides keyed by built-in provider id. */
	providerBaseUrls: Record<string, string>;
	/** User-added custom models / inference endpoint IDs keyed by built-in provider id. */
	extraModels: Record<string, CustomModelSpec[]>;
	/** Multiple user-created custom endpoints. */
	customChannels: CustomChannel[];
	/** Legacy single custom endpoint kept synced with the primary custom channel for backward compatibility. */
	custom: CustomEndpoint;
	thinkingLevel: ThinkingLevel;
	userName: string;
	/** Free-text interests that drive brief ranking and suggestions. */
	interests: string;
	feeds: string[];
	/** Local hour at which the daily brief is generated. */
	briefHour: number;
	/** Hostnames that trigger a reminder during focus sessions. */
	distractions: string[];
	/** City for the weather widget and the weather tool. */
	city: string;
	/** Free-text personal details for filling web forms (name, email, phone, address…); only the get_form_profile tool reads it. */
	formProfile: string;
	/** UI & AI language preference: "auto" follows browser UI language. */
	language: LanguagePref;
	/** Search engine for the composer's 搜索 mode and Shift+Enter (see shared/search.ts). */
	searchEngine: SearchEngineId;
	/** Template with %s for the query; used when searchEngine is "custom". */
	customSearchUrl: string;
}

const LEGACY_DEFAULT_CUSTOM: CustomEndpoint = {
	baseUrl: "http://localhost:11434/v1",
	modelId: "qwen3:8b",
	apiKey: "",
	contextWindow: 32768,
	vision: true,
	reasoning: false,
};

export function createCustomChannel(partial?: Partial<CustomChannel>, index = 1, locale: Locale = getLocale()): CustomChannel {
	const id = partial?.id?.trim() || `custom:${crypto.randomUUID().slice(0, 8)}`;
	const defaultName =
		id === "custom"
			? bi("自定义（OpenAI 兼容）", "Custom (OpenAI-Compatible)", locale)
			: bi(`自定义渠道 ${index}`, `Custom Channel ${index}`, locale);
	return {
		id,
		name: partial?.name ?? defaultName,
		api: partial?.api ?? "openai-completions",
		baseUrl: partial?.baseUrl ?? "",
		modelId: partial?.modelId ?? "",
		apiKey: partial?.apiKey ?? "",
		contextWindow: Number.isFinite(partial?.contextWindow) && (partial?.contextWindow ?? 0) >= 1024 ? Number(partial?.contextWindow) : 128000,
		vision: partial?.vision !== false,
		reasoning: !!partial?.reasoning,
		models: Array.isArray(partial?.models) ? partial.models.filter((m) => m && typeof m.id === "string" && m.id.trim().length > 0) : [],
	};
}

export function defaultSettingsFor(locale: Locale = getLocale()): Settings {
	const en = locale === "en";
	const starterCustom = createCustomChannel({ id: "custom" }, 1, locale);
	return {
		language: "auto",
		provider: en ? "openrouter" : "deepseek",
		modelId: en ? "~anthropic/claude-sonnet-latest" : "deepseek-flash",
		webChatTarget: "",
		fastProvider: "",
		fastModelId: "",
		apiKeys: {},
		oauth: {},
		channelNames: {},
		providerBaseUrls: {},
		extraModels: {},
		customChannels: [starterCustom],
		custom: { baseUrl: "", modelId: "", apiKey: "", contextWindow: 128000, vision: true, reasoning: false },
		thinkingLevel: "off",
		userName: "",
		interests: en ? "AI, Software Engineering, Product Design" : "AI、软件工程、产品设计",
		feeds: en
			? ["https://hnrss.org/frontpage", "https://www.theverge.com/rss/index.xml", "https://techcrunch.com/feed/"]
			: ["https://hnrss.org/frontpage", "https://www.ruanyifeng.com/blog/atom.xml"],
		briefHour: 8,
		distractions: en
			? ["x.com", "twitter.com", "reddit.com", "youtube.com", "instagram.com", "tiktok.com", "twitch.tv"]
			: ["weibo.com", "bilibili.com", "douyin.com", "youtube.com", "x.com", "twitter.com", "reddit.com"],
		city: defaultCityForLocale(locale),
		formProfile: "",
		searchEngine: "google",
		customSearchUrl: "",
	};
}

export const DEFAULT_SETTINGS: Settings = defaultSettingsFor();

export interface SettingsRequest {
	target: "background";
	type: "get-settings";
}

function normalizeCustomChannels(stored: Partial<Settings>, locale: Locale): CustomChannel[] {
	if (Array.isArray(stored.customChannels)) {
		return stored.customChannels.map((c, idx) => createCustomChannel(c, idx + 1, locale));
	}
	const sc = stored.custom;
	const legacyCustomized =
		stored.provider === "custom" ||
		stored.fastProvider === "custom" ||
		!!sc?.apiKey ||
		(!!sc &&
			((sc.baseUrl !== undefined && sc.baseUrl !== LEGACY_DEFAULT_CUSTOM.baseUrl) ||
				(sc.modelId !== undefined && sc.modelId !== LEGACY_DEFAULT_CUSTOM.modelId) ||
				(sc.contextWindow !== undefined && sc.contextWindow !== LEGACY_DEFAULT_CUSTOM.contextWindow) ||
				(sc.reasoning !== undefined && sc.reasoning !== LEGACY_DEFAULT_CUSTOM.reasoning) ||
				(sc.vision !== undefined && sc.vision !== LEGACY_DEFAULT_CUSTOM.vision)));
	if (legacyCustomized) {
		return [
			createCustomChannel(
				{
					id: "custom",
					name: stored.channelNames?.custom?.trim() || undefined,
					...LEGACY_DEFAULT_CUSTOM,
					...sc,
				},
				1,
				locale,
			),
		];
	}
	return [createCustomChannel({ id: "custom" }, 1, locale)];
}

export function normalizeSettings(stored: Partial<Settings>, locale: Locale = getLocale()): Settings {
	const defaults = defaultSettingsFor(locale);
	const customChannels = normalizeCustomChannels(stored, locale);
	const primaryCustom = customChannels[0] ?? createCustomChannel({ id: "custom" }, 1, locale);
	return {
		...defaults,
		...stored,
		apiKeys: { ...defaults.apiKeys, ...stored.apiKeys },
		oauth: { ...defaults.oauth, ...stored.oauth },
		channelNames: { ...defaults.channelNames, ...stored.channelNames },
		providerBaseUrls: { ...defaults.providerBaseUrls, ...stored.providerBaseUrls },
		extraModels: { ...defaults.extraModels, ...stored.extraModels },
		customChannels,
		custom: {
			baseUrl: primaryCustom.baseUrl,
			modelId: primaryCustom.modelId,
			apiKey: primaryCustom.apiKey,
			contextWindow: primaryCustom.contextWindow,
			vision: primaryCustom.vision,
			reasoning: primaryCustom.reasoning,
		},
	};
}

export async function loadSettings(): Promise<Settings> {
	// Offscreen documents only get chrome.runtime; they ask the service worker instead.
	if (!chrome.storage) return chrome.runtime.sendMessage<SettingsRequest, Settings>({ target: "background", type: "get-settings" });
	const { settings } = await chrome.storage.local.get("settings");
	const stored = (settings ?? {}) as Partial<Settings>;
	const resolvedLocale = setActiveLanguage(stored.language);
	return normalizeSettings(stored, resolvedLocale);
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
	const current = await loadSettings();
	const merged: Partial<Settings> = { ...current, ...patch };
	// Legacy callers patching `custom` without `customChannels` update the "custom" channel in place.
	if (patch.custom && !patch.customChannels) {
		const idx = current.customChannels.findIndex((c) => c.id === "custom");
		merged.customChannels =
			idx >= 0
				? current.customChannels.map((c, i) => (i === idx ? { ...c, ...patch.custom } : c))
				: [createCustomChannel({ id: "custom", ...patch.custom }), ...current.customChannels];
	}
	const resolvedLocale = patch.language !== undefined ? setActiveLanguage(patch.language) : getLocale();
	const next = normalizeSettings(merged, resolvedLocale);
	await chrome.storage.local.set({ settings: next });
	return next;
}

export function onSettingsChange(fn: (s: Settings) => void): () => void {
	const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
		if (area === "local" && changes.settings) void loadSettings().then(fn);
	};
	chrome.storage.onChanged.addListener(listener);
	return () => chrome.storage.onChanged.removeListener(listener);
}

/** Set on first install: the new tab shows the setup guide (browser permissions, a model) until it is finished or closed. */
const ONBOARDING_KEY = "onboarding";

export async function startOnboarding(): Promise<void> {
	await chrome.storage.local.set({ [ONBOARDING_KEY]: true });
}

export async function finishOnboarding(): Promise<void> {
	await chrome.storage.local.remove(ONBOARDING_KEY);
}

/** Calls `fn` with whether the setup guide is pending now and whenever that changes (finished in another tab). */
export function watchOnboarding(fn: (pending: boolean) => void): () => void {
	void chrome.storage.local.get(ONBOARDING_KEY).then((v) => fn(v[ONBOARDING_KEY] === true));
	const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
		if (area === "local" && changes[ONBOARDING_KEY]) fn(changes[ONBOARDING_KEY].newValue === true);
	};
	chrome.storage.onChanged.addListener(listener);
	return () => chrome.storage.onChanged.removeListener(listener);
}

const IDLE_FOCUS: FocusState = { active: false, goal: "", startedAt: 0, endsAt: 0, interruptions: 0, visits: {} };

export async function loadFocus(): Promise<FocusState> {
	const { focus } = await chrome.storage.local.get("focus");
	return (focus as FocusState | undefined) ?? IDLE_FOCUS;
}

export async function saveFocus(focus: FocusState): Promise<void> {
	await chrome.storage.local.set({ focus });
}

export function onFocusChange(fn: (f: FocusState) => void): () => void {
	const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
		if (area === "local" && changes.focus) fn((changes.focus.newValue as FocusState | undefined) ?? IDLE_FOCUS);
	};
	chrome.storage.onChanged.addListener(listener);
	return () => chrome.storage.onChanged.removeListener(listener);
}

export const today = (d = new Date()): string =>
	`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
