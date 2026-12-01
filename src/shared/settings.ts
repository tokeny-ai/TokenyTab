import { defaultCityForLocale, getLocale, type LanguagePref, setActiveLanguage } from "./i18n";
import type { SearchEngineId } from "./search";
import type { FocusState } from "./types";

export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high";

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

export interface OAuthCredential {
	type: "oauth";
	access: string;
	refresh: string;
	/** Expiry epoch ms; Number.MAX_SAFE_INTEGER for non-expiring credentials. */
	expires: number;
	[key: string]: unknown;
}

export interface Settings {
	/** pi-ai provider id, or "custom" for the OpenAI-compatible endpoint. */
	provider: string;
	modelId: string;
	/** Optional lightweight/fast model for background tasks (titles, brief, tab clustering, compaction). Empty = follow default model. */
	fastProvider: string;
	fastModelId: string;
	apiKeys: Record<string, string>;
	/** OAuth credentials keyed by provider id (auto-refreshed by pi-ai's CredentialStore). */
	oauth: Record<string, OAuthCredential>;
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

export function defaultSettingsFor(locale = getLocale()): Settings {
	const en = locale === "en";
	return {
		language: "auto",
		provider: en ? "openrouter" : "deepseek",
		modelId: en ? "~anthropic/claude-sonnet-latest" : "deepseek-flash",
		fastProvider: "",
		fastModelId: "",
		apiKeys: {},
		oauth: {},
		custom: { baseUrl: "http://localhost:11434/v1", modelId: "qwen3:8b", apiKey: "", contextWindow: 32768, vision: true, reasoning: false },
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

export async function loadSettings(): Promise<Settings> {
	// Offscreen documents only get chrome.runtime; they ask the service worker instead.
	if (!chrome.storage) return chrome.runtime.sendMessage<SettingsRequest, Settings>({ target: "background", type: "get-settings" });
	const { settings } = await chrome.storage.local.get("settings");
	const stored = (settings ?? {}) as Partial<Settings>;
	const resolvedLocale = setActiveLanguage(stored.language);
	const defaults = defaultSettingsFor(resolvedLocale);
	return {
		...defaults,
		...stored,
		apiKeys: { ...defaults.apiKeys, ...stored.apiKeys },
		oauth: { ...defaults.oauth, ...stored.oauth },
		custom: { ...defaults.custom, ...stored.custom },
	};
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
	const current = await loadSettings();
	const next = { ...current, ...patch };
	if (patch.language !== undefined) setActiveLanguage(patch.language);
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
