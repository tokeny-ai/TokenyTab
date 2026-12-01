import { getAll, kvGet, kvSet, put, remove } from "../db";
import { bi, getLocale, type Locale } from "../i18n";
import { BUILTIN_TOOLS } from "./catalog";
import { isToolDefaultOn } from "./i18n";
import type { SiteTool } from "./types";

const ENABLED_KEY = "site-tools-enabled";
/** Catalog ids that existed when the user's choices were last saved; newer default-on tools start enabled. */
const SEEN_KEY = "site-tools-seen";

export async function listSiteTools(): Promise<SiteTool[]> {
	const custom = (await getAll("siteTools")).sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
	return [...BUILTIN_TOOLS, ...custom];
}

export async function loadEnabledTools(locale: Locale = getLocale()): Promise<Set<string>> {
	const [stored, seen] = await Promise.all([kvGet<string[]>(ENABLED_KEY), kvGet<string[]>(SEEN_KEY)]);
	const defaults = BUILTIN_TOOLS.filter((t) => isToolDefaultOn(t, locale)).map((t) => t.id);
	if (!stored) return new Set(defaults);
	// Choices saved before SEEN_KEY existed: treat every catalog tool as seen, keeping them as the user left them.
	const known = new Set(seen ?? BUILTIN_TOOLS.map((t) => t.id));
	return new Set([...stored, ...defaults.filter((id) => !known.has(id))]);
}

/** Reset enabled built-in tools to the recommended set for the given locale (preserves custom tools). */
export async function resetToolsToLocale(locale: Locale): Promise<void> {
	const custom = await getAll("siteTools");
	const defaults = BUILTIN_TOOLS.filter((t) => isToolDefaultOn(t, locale)).map((t) => t.id);
	await kvSet(ENABLED_KEY, [...defaults, ...custom.map((t) => t.id)]);
	await kvSet(SEEN_KEY, BUILTIN_TOOLS.map((t) => t.id));
}

export async function setToolEnabled(id: string, enabled: boolean): Promise<void> {
	const set = await loadEnabledTools();
	if (enabled) set.add(id);
	else set.delete(id);
	await kvSet(ENABLED_KEY, [...set]);
	await kvSet(SEEN_KEY, BUILTIN_TOOLS.map((t) => t.id));
}

export async function enabledTools(): Promise<SiteTool[]> {
	const [all, on] = await Promise.all([listSiteTools(), loadEnabledTools()]);
	return all.filter((t) => on.has(t.id));
}

export async function saveCustomTool(tool: SiteTool, enable = true): Promise<void> {
	await put("siteTools", { ...tool, custom: true, createdAt: tool.createdAt ?? Date.now() });
	if (enable) await setToolEnabled(tool.id, true);
}

export async function deleteCustomTool(id: string): Promise<void> {
	await remove("siteTools", id);
	await setToolEnabled(id, false);
}

const hostOf = (url: string) => {
	try {
		return new URL(url).hostname.replace(/^www\./, "");
	} catch {
		return "";
	}
};

/** Enabled tools that belong to a site (for the ⚡ badge on navigation icons). */
export function toolsForUrl(tools: SiteTool[], url: string): SiteTool[] {
	const host = hostOf(url);
	if (!host) return [];
	return tools.filter((t) => {
		const d = t.domain.replace(/^www\./, "");
		return host === d || host.endsWith(`.${d}`) || d.endsWith(`.${host}`);
	});
}

/** Agent tool names must match ^[a-zA-Z0-9_-]{1,64}$. */
export function agentToolName(tool: SiteTool): string {
	return `site_${tool.id.replace(/[^a-zA-Z0-9_-]/g, "_")}`.slice(0, 64);
}

/** Title segments that describe the page, not the site ("mcp - 搜索" names neither). */
const GENERIC_TITLE = /^(搜索|搜索结果|search|search results|results|首页|home)$/i;

/** Site name for a page: a catalog tool's site for the domain, else a title segment, else the host's main label. */
function siteNameOf(host: string, title: string, query: string | null): string {
	const known = toolsForUrl(BUILTIN_TOOLS, `https://${host}/`)[0];
	if (known) return known.site;
	const parts = title.split(/\s[-_|·—–]\s|[|·—–]/).map((s) => s.trim());
	// Only a multi-part title ("问题 - 知乎") carries a site name; a single part is the page's own title.
	const named = parts.length > 1 ? parts.filter((s) => s && !GENERIC_TITLE.test(s) && !(query && s.includes(query))) : [];
	if (named.length) return named.at(-1)!;
	const labels = host.replace(/^www\./, "").split(".");
	return labels.length > 1 ? labels.at(-2)! : labels[0];
}

/**
 * Turn the page the user is on into a tool draft: the query parameter whose value looks like the
 * search term becomes {query}; otherwise the page is read as-is.
 */
export function draftFromPage(url: string, title: string): SiteTool {
	const u = new URL(url);
	const host = u.hostname;
	const searchKeys = ["q", "query", "keyword", "kw", "wd", "word", "search", "s", "text", "term", "search_text", "k"];
	const key = searchKeys.find((k) => u.searchParams.has(k)) ?? [...u.searchParams.keys()].find((k) => /search|query|key|word/i.test(k));
	const site = siteNameOf(host, title, key ? u.searchParams.get(key) : null);
	let template = url;
	const params: SiteTool["params"] = [];
	if (key) {
		u.searchParams.set(key, "__TT_QUERY__");
		template = u.toString().replace("__TT_QUERY__", "{query}");
		params.push({ name: "query", description: bi("搜索关键词", "Search query"), required: true });
	}
	return {
		id: `custom-${host.replace(/[^a-z0-9]/gi, "-")}-${Date.now().toString(36)}`,
		site: site.slice(0, 20),
		action: key ? bi("搜索", "Search") : bi("读取页面", "Read page"),
		category: "我创建的",
		icon: site.slice(0, 1).toUpperCase(),
		color: "#6a5cf6",
		domain: host,
		description: key ? bi(`在 ${site} 搜索，返回结果标题、链接和摘要。`, `Search ${site} and return titles, links, and snippets.`) : bi(`读取 ${site} 这个页面的内容。`, `Read content from this ${site} page.`),
		example: key ? bi(`在 ${site} 搜索…`, `Search ${site} for…`) : bi(`看看 ${site} 现在有什么`, `Check what's on ${site}`),
		mode: "tab",
		kind: "read",
		url: template,
		params,
		custom: true,
	};
}
