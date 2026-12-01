// Default search engine for the composer's 搜索 mode, Shift+Enter and the 「用 … 搜索」 menu entry.
import { bi, getLocale, type Locale } from "./i18n";
import type { Settings } from "./settings";

/** `url` is a template: %s is replaced by the encoded query. */
export const SEARCH_ENGINES = [
	{ id: "google", name: "Google", nameEn: "Google", url: "https://www.google.com/search?q=%s" },
	{ id: "bing", name: "必应", nameEn: "Bing", url: "https://www.bing.com/search?q=%s" },
	{ id: "duckduckgo", name: "DuckDuckGo", nameEn: "DuckDuckGo", url: "https://duckduckgo.com/?q=%s" },
	{ id: "perplexity", name: "Perplexity", nameEn: "Perplexity", url: "https://www.perplexity.ai/search?q=%s" },
	{ id: "baidu", name: "百度", nameEn: "Baidu", url: "https://www.baidu.com/s?wd=%s" },
	{ id: "sogou", name: "搜狗", nameEn: "Sogou", url: "https://www.sogou.com/web?query=%s" },
] as const;

export type SearchEngineId = (typeof SEARCH_ENGINES)[number]["id"] | "custom";

export function searchEngineLabel(id: (typeof SEARCH_ENGINES)[number]["id"], locale: Locale = getLocale()): string {
	const item = SEARCH_ENGINES.find((e) => e.id === id);
	return item ? bi(item.name, item.nameEn, locale) : id;
}

/** A usable custom template: an http(s) URL with a %s placeholder. */
export function isSearchTemplate(template: string): boolean {
	const t = template.trim();
	if (!t.includes("%s")) return false;
	try {
		return /^https?:$/.test(new URL(t.replaceAll("%s", "q")).protocol);
	} catch {
		return false;
	}
}

type SearchPrefs = Pick<Settings, "searchEngine" | "customSearchUrl">;

/** The engine in use. A custom template that is not usable yet falls back to Google. */
export function searchEngine(prefs: SearchPrefs, locale: Locale = getLocale()): { name: string; url: string } {
	if (prefs.searchEngine === "custom" && isSearchTemplate(prefs.customSearchUrl)) {
		const url = prefs.customSearchUrl.trim();
		return { name: new URL(url.replaceAll("%s", "q")).hostname.replace(/^www\./, ""), url };
	}
	const hit = SEARCH_ENGINES.find((e) => e.id === prefs.searchEngine) ?? SEARCH_ENGINES[0];
	return { name: bi(hit.name, hit.nameEn, locale), url: hit.url };
}

export const searchUrl = (query: string, prefs: SearchPrefs): string => searchEngine(prefs).url.replaceAll("%s", encodeURIComponent(query.trim()));
