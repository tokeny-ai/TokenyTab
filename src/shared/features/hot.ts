// Trending / 热榜: public, login-free JSON lists (extension pages fetch them directly via <all_urls>).
import { kvGet, kvSet } from "../db";
import { bi, getLocale, isEn, type Locale } from "../i18n";

export type HotSource = "bilibili" | "zhihu" | "baidu" | "douyin" | "hn" | "reddit" | "github" | "lobsters";

export interface HotItem {
	title: string;
	url: string;
	/** Display heat, e.g. "1096万" or "678 pts". */
	heat?: string;
	note?: string;
}

export interface HotList {
	source: HotSource;
	at: number;
	items: HotItem[];
}

export interface HotSourceMeta {
	id: HotSource;
	label: string;
	labelEn: string;
	name: string;
	nameEn: string;
	home: string;
	global?: boolean;
}

export const HOT_SOURCES: HotSourceMeta[] = [
	{ id: "bilibili", label: "B站", labelEn: "Bilibili", name: "B站热门", nameEn: "Bilibili Popular", home: "https://www.bilibili.com/v/popular/all" },
	{ id: "zhihu", label: "知乎", labelEn: "Zhihu", name: "知乎热榜", nameEn: "Zhihu Hot", home: "https://www.zhihu.com/hot" },
	{ id: "baidu", label: "百度", labelEn: "Baidu", name: "百度热搜", nameEn: "Baidu Trending", home: "https://top.baidu.com/board?tab=realtime" },
	{ id: "douyin", label: "抖音", labelEn: "Douyin", name: "抖音热榜", nameEn: "Douyin Hot", home: "https://www.douyin.com/hot" },
	{ id: "hn", label: "HN", labelEn: "HN", name: "Hacker News", nameEn: "Hacker News", home: "https://news.ycombinator.com/", global: true },
	{ id: "reddit", label: "Reddit", labelEn: "Reddit", name: "Reddit 热门", nameEn: "Reddit Popular", home: "https://www.reddit.com/r/popular/", global: true },
	{ id: "github", label: "GitHub", labelEn: "GitHub", name: "GitHub 热门", nameEn: "GitHub Trending", home: "https://github.com/trending", global: true },
	{ id: "lobsters", label: "Lobsters", labelEn: "Lobsters", name: "Lobsters", nameEn: "Lobsters", home: "https://lobste.rs/", global: true },
];

export function hotSourcesForLocale(locale: Locale = getLocale()): HotSourceMeta[] {
	if (locale === "en") return HOT_SOURCES.filter((s) => s.global);
	return HOT_SOURCES;
}

export function defaultHotSource(locale: Locale = getLocale()): HotSource {
	return locale === "en" ? "hn" : "bilibili";
}

export function hotSourceLabel(source: HotSource | HotSourceMeta, locale: Locale = getLocale()): string {
	const meta = typeof source === "string" ? HOT_SOURCES.find((s) => s.id === source) : source;
	return meta ? bi(meta.label, meta.labelEn, locale) : String(source);
}

export function hotSourceName(source: HotSource | HotSourceMeta, locale: Locale = getLocale()): string {
	const meta = typeof source === "string" ? HOT_SOURCES.find((s) => s.id === source) : source;
	return meta ? bi(meta.name, meta.nameEn, locale) : String(source);
}

const TTL = 15 * 60_000;
const LIMIT = 30;

/** Compact large numbers: zh → 781万 / 1.2亿; en → 7.8M / 12K. */
export function compactNumber(n: number, locale: Locale = getLocale()): string {
	if (locale === "en") {
		if (n >= 1e9) return `${(n / 1e9).toFixed(1).replace(/\.0$/, "")}B`;
		if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
		if (n >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, "")}K`;
		return String(n);
	}
	if (n >= 1e8) return `${(n / 1e8).toFixed(1).replace(/\.0$/, "")}亿`;
	if (n >= 1e4) return `${n >= 1e6 ? Math.round(n / 1e4) : (n / 1e4).toFixed(1).replace(/\.0$/, "")}万`;
	return String(n);
}

async function json<T>(url: string, signal?: AbortSignal, headers?: Record<string, string>): Promise<T> {
	const res = await fetch(url, { signal, headers });
	if (!res.ok) throw new Error(bi(`请求失败 ${res.status}`, `Request failed (${res.status})`));
	return res.json() as Promise<T>;
}

const LOADERS: Record<HotSource, (signal?: AbortSignal) => Promise<HotItem[]>> = {
	async bilibili(signal) {
		const d = await json<{ code: number; message: string; data?: { list: { title: string; bvid: string; owner?: { name: string }; stat: { view: number } }[] } }>(
			`https://api.bilibili.com/x/web-interface/popular?ps=${LIMIT}`,
			signal,
		);
		if (d.code !== 0 || !d.data) throw new Error(`B站返回：${d.message}`);
		return d.data.list.map((v) => ({ title: v.title, url: `https://www.bilibili.com/video/${v.bvid}`, heat: `${compactNumber(v.stat.view)}播放`, note: v.owner?.name }));
	},
	async zhihu(signal) {
		const d = await json<{ data: { detail_text?: string; target: { title: string; url: string; excerpt?: string } }[] }>(
			`https://api.zhihu.com/topstory/hot-list?limit=${LIMIT}`,
			signal,
		);
		return d.data.map((x) => {
			// target.id exceeds Number precision; the question id is read from the URL string instead.
			const id = x.target.url.match(/questions\/(\d+)/)?.[1];
			return {
				title: x.target.title,
				url: id ? `https://www.zhihu.com/question/${id}` : "https://www.zhihu.com/hot",
				heat: x.detail_text?.replace(/\s*万热度$/, "万").replace(/\s*热度$/, ""),
				note: x.target.excerpt,
			};
		});
	},
	async baidu(signal) {
		const d = await json<{ success: boolean; data?: { cards: { content: { query: string; url?: string; rawUrl?: string; hotScore?: string; desc?: string }[] }[] } }>(
			"https://top.baidu.com/api/board?platform=pc&tab=realtime",
			signal,
		);
		const list = d.data?.cards[0]?.content;
		if (!d.success || !list) throw new Error("百度热搜返回格式变化");
		return list.slice(0, LIMIT).map((x) => ({
			title: x.query,
			url: x.rawUrl || x.url || `https://www.baidu.com/s?wd=${encodeURIComponent(x.query)}`,
			heat: x.hotScore ? compactNumber(Number(x.hotScore)) : undefined,
			note: x.desc,
		}));
	},
	async douyin(signal) {
		const d = await json<{ status_code: number; word_list?: { word: string; hot_value: number }[] }>("https://www.iesdouyin.com/web/api/v2/hotsearch/billboard/word/", signal);
		if (d.status_code !== 0 || !d.word_list) throw new Error("抖音热榜返回格式变化");
		return d.word_list.slice(0, LIMIT).map((x) => ({ title: x.word, url: `https://www.douyin.com/search/${encodeURIComponent(x.word)}`, heat: compactNumber(x.hot_value) }));
	},
	async hn(signal) {
		const d = await json<{ hits: { objectID: string; title: string; url?: string; points: number; num_comments: number }[] }>(
			`https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=${LIMIT}`,
			signal,
		);
		const en = isEn();
		return d.hits
			.sort((a, b) => b.points - a.points)
			.map((x) => ({
				title: x.title,
				url: x.url || `https://news.ycombinator.com/item?id=${x.objectID}`,
				heat: en ? `${x.points} pts` : `${x.points} 分`,
				note: en ? `${x.num_comments} comments` : `${x.num_comments} 评论`,
			}));
	},
	async reddit(signal) {
		const d = await json<{ data?: { children?: { data: { title: string; permalink: string; subreddit_name_prefixed?: string; score: number; num_comments: number } }[] } }>(
			`https://www.reddit.com/r/popular/hot.json?limit=${LIMIT}`,
			signal,
		);
		const en = isEn();
		return (d.data?.children ?? []).map(({ data: x }) => ({
			title: x.title,
			url: `https://www.reddit.com${x.permalink}`,
			heat: `${compactNumber(x.score)} ↑`,
			note: `${x.subreddit_name_prefixed ?? ""}${en ? ` · ${x.num_comments} comments` : ` · ${x.num_comments} 评论`}`,
		}));
	},
	async github(signal) {
		const since = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10);
		const d = await json<{ items?: { full_name: string; html_url: string; description?: string; stargazers_count: number; language?: string }[] }>(
			`https://api.github.com/search/repositories?q=created:>${since}&sort=stars&order=desc&per_page=${LIMIT}`,
			signal,
			{ Accept: "application/vnd.github+json" },
		);
		return (d.items ?? []).map((r) => ({
			title: r.full_name,
			url: r.html_url,
			heat: `★ ${compactNumber(r.stargazers_count)}`,
			note: [r.language, r.description].filter(Boolean).join(" · "),
		}));
	},
	async lobsters(signal) {
		const d = await json<{ title: string; url: string; comments_url: string; score: number; comment_count: number; tags?: string[] }[]>(
			"https://lobste.rs/hottest.json",
			signal,
		);
		const en = isEn();
		return d.slice(0, LIMIT).map((x) => ({
			title: x.title,
			url: x.url || x.comments_url,
			heat: en ? `${x.score} pts` : `${x.score} 分`,
			note: [...(x.tags?.slice(0, 2) ?? []), en ? `${x.comment_count} comments` : `${x.comment_count} 评论`].join(" · "),
		}));
	},
};

/** One source's list, cached in kv for 15 minutes. */
export async function getHotList(source: HotSource, options: { force?: boolean; signal?: AbortSignal } = {}): Promise<HotList> {
	const key = `hot:${source}`;
	if (!options.force) {
		const cached = await kvGet<HotList>(key);
		if (cached && Date.now() - cached.at < TTL) return cached;
	}
	const list: HotList = { source, at: Date.now(), items: await LOADERS[source](options.signal) };
	await kvSet(key, list);
	return list;
}
