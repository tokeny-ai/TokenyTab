// Lightweight zero-flash i18n core for TokenyTab (zh-CN + en).
// Persists resolved locale in localStorage for instant first paint and syncs with settings.language.

export type LanguagePref = "auto" | "zh-CN" | "en";
export type Locale = "zh-CN" | "en";

const LANG_BOOT_KEY = "tokenytab-lang";
const PREF_BOOT_KEY = "tokenytab-lang-pref";

export function detectSystemLocale(): Locale {
	try {
		const ui = typeof chrome !== "undefined" && chrome.i18n?.getUILanguage ? chrome.i18n.getUILanguage() : "";
		const nav = typeof navigator !== "undefined" ? navigator.language || navigator.languages?.[0] || "" : "";
		const raw = (ui || nav || "en").toLowerCase();
		return raw.startsWith("zh") ? "zh-CN" : "en";
	} catch {
		return "en";
	}
}

export function resolveLocale(pref: LanguagePref | undefined): Locale {
	if (pref === "zh-CN" || pref === "en") return pref;
	return detectSystemLocale();
}

function readBootLocale(): Locale {
	try {
		const pref = typeof localStorage !== "undefined" ? (localStorage.getItem(PREF_BOOT_KEY) as LanguagePref | null) : null;
		if (pref === "zh-CN" || pref === "en") return pref;
		if (pref === "auto") return detectSystemLocale();
		const cached = typeof localStorage !== "undefined" ? localStorage.getItem(LANG_BOOT_KEY) : null;
		if (cached === "zh-CN" || cached === "en") return cached;
	} catch {
		/* service worker or restricted context */
	}
	return detectSystemLocale();
}

let currentLocale: Locale = readBootLocale();
const listeners = new Set<(locale: Locale) => void>();

export function getLocale(): Locale {
	return currentLocale;
}

export function isEn(locale: Locale = currentLocale): boolean {
	return locale === "en";
}

export function setActiveLanguage(pref: LanguagePref | undefined): Locale {
	const nextPref: LanguagePref = pref === "zh-CN" || pref === "en" ? pref : "auto";
	const next = resolveLocale(nextPref);
	try {
		if (typeof localStorage !== "undefined") {
			localStorage.setItem(PREF_BOOT_KEY, nextPref);
			localStorage.setItem(LANG_BOOT_KEY, next);
		}
		if (typeof document !== "undefined") {
			document.documentElement.lang = next;
		}
	} catch {
		/* ignore */
	}
	if (next !== currentLocale) {
		currentLocale = next;
		for (const fn of listeners) fn(next);
	}
	return next;
}

export function onLocaleChange(fn: (locale: Locale) => void): () => void {
	listeners.add(fn);
	return () => listeners.delete(fn);
}

/** Inline bilingual selector: picks `en` when active locale is English, `zh` otherwise. */
export function bi<T = string>(zh: T, en: T, locale: Locale = currentLocale): T {
	return locale === "en" ? en : zh;
}

/** Simple `{key}` interpolation helper. */
export function fmt(template: string, vars: Record<string, string | number>): string {
	return template.replace(/\{(\w+)\}/g, (_m, k: string) => (vars[k] !== undefined ? String(vars[k]) : ""));
}

const TZ_DEFAULT_CITY: Record<string, { zh: string; en: string }> = {
	"Asia/Shanghai": { zh: "北京", en: "Shanghai" },
	"Asia/Chongqing": { zh: "重庆", en: "Chongqing" },
	"Asia/Hong_Kong": { zh: "香港", en: "Hong Kong" },
	"Asia/Taipei": { zh: "台北", en: "Taipei" },
	"Asia/Tokyo": { zh: "东京", en: "Tokyo" },
	"Asia/Seoul": { zh: "首尔", en: "Seoul" },
	"Asia/Singapore": { zh: "新加坡", en: "Singapore" },
	"Asia/Bangkok": { zh: "曼谷", en: "Bangkok" },
	"Asia/Dubai": { zh: "迪拜", en: "Dubai" },
	"Asia/Kolkata": { zh: "新德里", en: "New Delhi" },
	"Europe/London": { zh: "伦敦", en: "London" },
	"Europe/Paris": { zh: "巴黎", en: "Paris" },
	"Europe/Berlin": { zh: "柏林", en: "Berlin" },
	"Europe/Amsterdam": { zh: "阿姆斯特丹", en: "Amsterdam" },
	"Europe/Zurich": { zh: "苏黎世", en: "Zurich" },
	"Europe/Madrid": { zh: "马德里", en: "Madrid" },
	"Europe/Rome": { zh: "罗马", en: "Rome" },
	"Europe/Stockholm": { zh: "斯德哥尔摩", en: "Stockholm" },
	"America/New_York": { zh: "纽约", en: "New York" },
	"America/Chicago": { zh: "芝加哥", en: "Chicago" },
	"America/Denver": { zh: "丹佛", en: "Denver" },
	"America/Los_Angeles": { zh: "旧金山", en: "San Francisco" },
	"America/Toronto": { zh: "多伦多", en: "Toronto" },
	"America/Vancouver": { zh: "温哥华", en: "Vancouver" },
	"America/Sao_Paulo": { zh: "圣保罗", en: "Sao Paulo" },
	"Australia/Sydney": { zh: "悉尼", en: "Sydney" },
	"Australia/Melbourne": { zh: "墨尔本", en: "Melbourne" },
	"Pacific/Auckland": { zh: "奥克兰", en: "Auckland" },
};

/** Best-guess home city from browser timezone for first-run weather without asking for GPS. */
export function defaultCityForLocale(locale: Locale = currentLocale): string {
	try {
		const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
		const hit = tz ? TZ_DEFAULT_CITY[tz] : undefined;
		if (hit) return locale === "en" ? hit.en : hit.zh;
		if (locale === "en" && tz && tz.includes("/")) {
			return tz.split("/").at(-1)?.replaceAll("_", " ") || "San Francisco";
		}
	} catch {
		/* ignore */
	}
	return locale === "en" ? "San Francisco" : "北京";
}
