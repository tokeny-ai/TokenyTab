// Site navigation: user-defined groups of sites plus a live "most visited" group from Chrome.
import { kvGet, kvSet, newId } from "./db";
import { bi, getLocale, type Locale } from "./i18n";

export interface NavSite {
	id: string;
	title: string;
	url: string;
	/** Optional user-uploaded or scraped icon (data: URL or https: URL); overrides automatic favicon/brand icon. */
	icon?: string;
}

export interface NavGroup {
	id: string;
	name: string;
	sites: NavSite[];
}

export const TOP_SITES_GROUP = "top";
export const TOP_SITES_NAME = "最常访问";
export const topSitesName = (locale: Locale = getLocale()): string => bi("最常访问", "Most Visited", locale);

const TOP_SITES_PERMISSION: chrome.permissions.Permissions = { permissions: ["topSites"] };

/** "topSites" is optional: ask for it the first time the user opens the most-visited group. */
export function hasTopSitesAccess(): Promise<boolean> {
	return chrome.permissions.contains(TOP_SITES_PERMISSION);
}

/** Must be called from a user gesture (click). */
export function requestTopSitesAccess(): Promise<boolean> {
	return chrome.permissions.request(TOP_SITES_PERMISSION);
}

const site = (title: string, url: string): NavSite => ({ id: newId(), title, url });

const DEFAULT_GROUPS_ZH = (): NavGroup[] => [
	{
		id: newId(),
		name: "常用",
		sites: [
			site("知乎", "https://www.zhihu.com/"),
			site("哔哩哔哩", "https://www.bilibili.com/"),
			site("GitHub", "https://github.com/"),
			site("小红书", "https://www.xiaohongshu.com/"),
			site("DeepSeek", "https://chat.deepseek.com/"),
			site("微博", "https://weibo.com/"),
			site("豆瓣", "https://www.douban.com/"),
			site("掘金", "https://juejin.cn/"),
			site("语雀", "https://www.yuque.com/"),
			site("京东", "https://www.jd.com/"),
			site("淘宝", "https://www.taobao.com/"),
			site("Steam", "https://store.steampowered.com/"),
			site("Photopea", "https://www.photopea.com/"),
			site("Tokeny", "https://tokeny-ai.com/"),
		],
	},
	{
		id: newId(),
		name: "工作",
		sites: [
			site("飞书", "https://www.feishu.cn/"),
			site("腾讯文档", "https://docs.qq.com/"),
			site("Notion", "https://www.notion.so/"),
			site("Figma", "https://www.figma.com/"),
			site("GitHub", "https://github.com/"),
			site("Stack Overflow", "https://stackoverflow.com/"),
		],
	},
	{
		id: newId(),
		name: "学习",
		sites: [
			site("arXiv", "https://arxiv.org/"),
			site("维基百科", "https://zh.wikipedia.org/"),
			site("Hacker News", "https://news.ycombinator.com/"),
			site("少数派", "https://sspai.com/"),
			site("MDN", "https://developer.mozilla.org/"),
		],
	},
];

const DEFAULT_GROUPS_EN = (): NavGroup[] => [
	{
		id: newId(),
		name: "Quick",
		sites: [
			site("Google", "https://www.google.com/"),
			site("YouTube", "https://www.youtube.com/"),
			site("GitHub", "https://github.com/"),
			site("X", "https://x.com/"),
			site("Reddit", "https://www.reddit.com/"),
			site("ChatGPT", "https://chatgpt.com/"),
			site("Claude", "https://claude.ai/"),
			site("Gmail", "https://mail.google.com/"),
			site("Notion", "https://www.notion.so/"),
			site("Figma", "https://www.figma.com/"),
			site("Amazon", "https://www.amazon.com/"),
			site("Spotify", "https://open.spotify.com/"),
			site("Steam", "https://store.steampowered.com/"),
			site("Photopea", "https://www.photopea.com/"),
			site("Tokeny", "https://tokeny-ai.com/"),
		],
	},
	{
		id: newId(),
		name: "Work",
		sites: [
			site("Gmail", "https://mail.google.com/"),
			site("Google Drive", "https://drive.google.com/"),
			site("Notion", "https://www.notion.so/"),
			site("Linear", "https://linear.app/"),
			site("Figma", "https://www.figma.com/"),
			site("Slack", "https://app.slack.com/"),
			site("GitHub", "https://github.com/"),
			site("Stack Overflow", "https://stackoverflow.com/"),
		],
	},
	{
		id: newId(),
		name: "Learn",
		sites: [
			site("Hacker News", "https://news.ycombinator.com/"),
			site("Wikipedia", "https://en.wikipedia.org/"),
			site("arXiv", "https://arxiv.org/"),
			site("MDN", "https://developer.mozilla.org/"),
			site("Perplexity", "https://www.perplexity.ai/"),
			site("Product Hunt", "https://www.producthunt.com/"),
		],
	},
];

export function defaultGroupsFor(locale: Locale = getLocale()): NavGroup[] {
	return locale === "en" ? DEFAULT_GROUPS_EN() : DEFAULT_GROUPS_ZH();
}

export async function loadNav(): Promise<NavGroup[]> {
	const stored = await kvGet<NavGroup[]>("nav-groups");
	if (stored) return stored;
	const groups = defaultGroupsFor(getLocale());
	await kvSet("nav-groups", groups);
	return groups;
}

export async function resetNavToLocale(locale: Locale = getLocale()): Promise<NavGroup[]> {
	const groups = defaultGroupsFor(locale);
	await kvSet("nav-groups", groups);
	return groups;
}

export async function saveNav(groups: NavGroup[]): Promise<void> {
	await kvSet("nav-groups", groups);
}

export async function topSites(limit = 20): Promise<NavSite[]> {
	const sites = await chrome.topSites.get();
	return sites.slice(0, limit).map((s) => ({ id: `top-${s.url}`, title: s.title || hostname(s.url), url: s.url }));
}

export function hostname(url: string): string {
	try {
		return new URL(url).hostname.replace(/^www\./, "");
	} catch {
		return url;
	}
}

/** Chrome's favicon cache for any page (needs the "favicon" permission). */
export function faviconUrl(pageUrl: string, size = 64): string {
	const u = new URL(chrome.runtime.getURL("/_favicon/"));
	u.searchParams.set("pageUrl", pageUrl);
	u.searchParams.set("size", String(size));
	return u.toString();
}

/** Accept "zhihu.com", "https://…"; returns a normalized https URL or undefined. */
export function normalizeUrl(input: string): string | undefined {
	const t = input.trim();
	if (!t) return undefined;
	try {
		return new URL(/^[a-z]+:\/\//i.test(t) ? t : `https://${t}`).toString();
	} catch {
		return undefined;
	}
}

const TILE_COLORS = ["#5b55f0", "#1772f6", "#0f9a94", "#2e963d", "#e6862d", "#e6162d", "#fb7299", "#8c5cf6", "#24292f", "#00a3c4"];

/** Stable tile colour for a site without a brand colour (hash of its hostname). */
export function siteColor(url: string): string {
	let h = 0;
	for (const ch of hostname(url)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
	return TILE_COLORS[h % TILE_COLORS.length];
}

/** Letter shown on the tile when the favicon is missing: first CJK character or first latin letter. */
export function siteLetter(title: string, url: string): string {
	const ch = [...(title.trim() || hostname(url))][0] ?? "?";
	return ch.toUpperCase();
}
