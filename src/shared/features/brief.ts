import { completeJSON } from "../ai/complete";
import { assertConfigured, hasProviderCredentials } from "../ai/models";
import { get, put } from "../db";
import { isEn } from "../i18n";
import { loadSettings, today } from "../settings";
import type { Brief, BriefItem } from "../types";

export interface FeedItem {
	title: string;
	url: string;
	source: string;
	date?: number;
	summary?: string;
}

/** Fetch and parse an RSS 2.0 or Atom feed (needs DOMParser: pages / offscreen document only). */
export async function fetchFeed(url: string, signal?: AbortSignal): Promise<FeedItem[]> {
	const res = await fetch(url, { signal });
	if (!res.ok) throw new Error(`订阅源请求失败 ${res.status}: ${url}`);
	const doc = new DOMParser().parseFromString(await res.text(), "text/xml");
	const source = doc.querySelector("channel > title, feed > title")?.textContent?.trim() || new URL(url).hostname;
	const text = (el: Element, sel: string) => el.querySelector(sel)?.textContent?.trim() ?? "";
	return [...doc.querySelectorAll("item, entry")].map((el) => {
		const link = el.querySelector("link[href]")?.getAttribute("href") ?? text(el, "link");
		const dateText = text(el, "pubDate") || text(el, "published") || text(el, "updated");
		const date = dateText ? Date.parse(dateText) : undefined;
		const summary = (text(el, "description") || text(el, "summary")).replace(/<[^>]+>/g, "").slice(0, 300);
		return { title: text(el, "title"), url: link, source, date: Number.isNaN(date) ? undefined : date, summary };
	});
}

/** Today's brief: recent feed items ranked against the user's interests. Cached per day unless forced. */
export async function buildBrief(options: { force?: boolean; signal?: AbortSignal } = {}): Promise<Brief | undefined> {
	const id = today();
	if (!options.force) {
		const existing = await get("briefs", id);
		if (existing) return existing;
	}
	const settings = await loadSettings();
	if (settings.feeds.length === 0) return undefined;
	if (!options.force && !hasProviderCredentials(settings, settings.provider)) return undefined;
	assertConfigured(settings);
	const since = Date.now() - 36 * 3600_000;
	const items: FeedItem[] = [];
	await Promise.all(
		settings.feeds.map(async (feed) => {
			try {
				const all = await fetchFeed(feed, options.signal);
				items.push(...all.filter((i) => !i.date || i.date >= since).slice(0, 25));
			} catch (err) {
				console.warn("[brief]", feed, err);
			}
		}),
	);
	if (items.length === 0) return undefined;
	const en = isEn();
	const r = await completeJSON<{ overview: string; picks: { index: number; reason: string }[] }>({
		signal: options.signal,
		tier: "fast",
		system: en
			? `You are the user's personal news editor. Interests: ${settings.interests}. Pick the 5 most worthwhile stories and explain why each matters.`
			: `你是用户的私人编辑。用户关注：${settings.interests}。从候选资讯中挑出最值得读的 5 条，并说明对用户的价值。`,
		prompt: en
			? `Candidates:\n${items.map((i, n) => `${n}\t[${i.source}] ${i.title}\t${i.summary ?? ""}`).join("\n")}\n\nReturn JSON: {"overview":"One-sentence daily summary","picks":[{"index":0,"reason":"Concise reason (<=20 words)"}]}`
			: `候选：\n${items.map((i, n) => `${n}\t[${i.source}] ${i.title}\t${i.summary ?? ""}`).join("\n")}\n\n返回 {"overview":"一句话总览今天的动态","picks":[{"index":0,"reason":"≤40字推荐理由"}]}`,
	});
	const picked: BriefItem[] = (r.picks ?? [])
		.filter((p) => items[p.index])
		.slice(0, 5)
		.map((p) => ({ title: items[p.index].title, url: items[p.index].url, source: items[p.index].source, reason: p.reason }));
	const brief: Brief = { id, createdAt: Date.now(), overview: r.overview ?? "", items: picked };
	await put("briefs", brief);
	return brief;
}
