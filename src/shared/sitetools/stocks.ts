// Stock tools for 同花顺 / 东方财富 / 雪球: quotes, investor discussion and the user's own watchlist.
// Public market data is fetched straight from the sites' quote servers. Anything tied to the login (watchlists,
// 雪球, 同花顺圈子 posts) runs inside a background tab on the site itself, so the site's own cookies, Referer
// checks and anti-bot challenges apply exactly as when the user browses there.
import { groupAgentTab, waitForTabLoad } from "../browserOps";
import type { SiteResultItem, SiteTool, SiteToolResult } from "./types";

type Output = Omit<SiteToolResult, "toolId" | "durationMs">;
type Raw = Record<string, unknown>;
type PageResult<T> = ({ ok: true } & T) | { ok: false; login?: boolean; message?: string };

const MAX_TEXT = 8000;
const MAX_QUERIES = 10;
const MAX_WATCHLIST = 80;
/** Public key the 东方财富 search box sends with every suggest request. */
const EM_SUGGEST_TOKEN = "D43BF722C8E33BDC906FB84D85E326E8";
/** appkey the 东方财富 自选股 page sends to myfavor.eastmoney.com. */
const EM_FAVOR_APPKEY = "e9166c7e9cdfad3aa3fd7d93b757e9b1";

// ── formatting ───────────────────────────────────────────────────────

interface Quote {
	name: string;
	code: string;
	url?: string;
	price?: number;
	change?: number;
	pct?: number;
	open?: number;
	high?: number;
	low?: number;
	prevClose?: number;
	amount?: number;
	turnover?: number;
	pe?: number;
	pb?: number;
	marketCap?: number;
	time?: string;
	/** Watchlist group the stock is in. */
	group?: string;
}

function num(v: unknown): number | undefined {
	const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN;
	return Number.isFinite(n) ? n : undefined;
}

/** Ratios the sites report as 0 when they do not apply (an index's P/E). */
function ratio(v: unknown): number | undefined {
	const n = num(v);
	return n ? n : undefined;
}

const price = (n: number) => String(Math.round(n * 1000) / 1000);
const signed = (n: number, digits = 2) => `${n > 0 ? "+" : ""}${n.toFixed(digits)}`;
const big = (n: number) => (Math.abs(n) >= 1e8 ? `${(n / 1e8).toFixed(2)}亿` : Math.abs(n) >= 1e4 ? `${(n / 1e4).toFixed(2)}万` : n.toFixed(0));

function stamp(ms: number | undefined): string | undefined {
	if (!ms) return undefined;
	return new Date(ms).toLocaleString("zh-CN", { hour12: false, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function quoteItem(q: Quote): SiteResultItem {
	const head = [q.price !== undefined ? price(q.price) : "暂无报价", q.pct !== undefined ? `${signed(q.pct)}%` : ""].filter(Boolean).join(" ");
	const meta = [
		q.group,
		q.change !== undefined ? `涨跌 ${signed(q.change, q.change !== 0 && Math.abs(q.change) < 1 ? 3 : 2)}` : "",
		q.open !== undefined ? `今开 ${price(q.open)}` : "",
		q.high !== undefined ? `最高 ${price(q.high)}` : "",
		q.low !== undefined ? `最低 ${price(q.low)}` : "",
		q.prevClose !== undefined ? `昨收 ${price(q.prevClose)}` : "",
		q.amount !== undefined ? `成交额 ${big(q.amount)}` : "",
		q.turnover !== undefined ? `换手 ${q.turnover.toFixed(2)}%` : "",
		q.pe !== undefined ? `市盈率 ${q.pe.toFixed(2)}` : "",
		q.pb !== undefined ? `市净率 ${q.pb.toFixed(2)}` : "",
		q.marketCap !== undefined ? `总市值 ${big(q.marketCap)}` : "",
		q.time ?? "",
	].filter((m): m is string => !!m);
	return { title: `${q.name}（${q.code}） ${head}`, url: q.url, meta };
}

function listText(items: SiteResultItem[]): string {
	return items
		.map((i, n) => `${n + 1}. ${i.title}${i.meta?.length ? ` | ${i.meta.join(" · ")}` : ""}${i.snippet ? `\n   ${i.snippet}` : ""}${i.url ? `\n   ${i.url}` : ""}`)
		.join("\n");
}

function quoteOutput(tool: SiteTool, url: string, quotes: Quote[], missing: string[], empty = "没有可显示的行情"): Output {
	if (!quotes.length && missing.length) throw new Error(`${tool.site}没有找到：${missing.join("、")}`);
	const items = quotes.map(quoteItem);
	const text = [
		items.length ? listText(items) : empty,
		missing.length ? `未找到：${missing.join("、")}` : "",
		`行情来自${tool.site}，可能有延迟，仅供参考，不构成投资建议。`,
	]
		.filter(Boolean)
		.join("\n\n");
	return { url, title: `${tool.site} · ${tool.action}`, items, text: text.slice(0, MAX_TEXT) };
}

function postsOutput(tool: SiteTool, url: string, title: string, items: SiteResultItem[]): Output {
	const text = items.length ? `${title}\n${listText(items)}` : `${title}：暂时没有帖子`;
	return { url, title: `${tool.site} · ${title}`, items, text: text.slice(0, MAX_TEXT) };
}

function stripHtml(html: string): string {
	return html
		.replace(/<br\s*\/?>/gi, " ")
		.replace(/<[^>]+>/g, "")
		.replace(/&nbsp;/g, " ")
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&amp;/g, "&")
		.replace(/\s+/g, " ")
		.trim();
}

function splitQueries(query: string): string[] {
	return [...new Set(query.split(/[,，、;；\s]+/).map((s) => s.trim()).filter(Boolean))].slice(0, MAX_QUERIES);
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
	const res = await fetch(url, { signal });
	if (!res.ok) throw new Error(`${new URL(url).host} 返回 ${res.status}`);
	const data: T = await res.json();
	return data;
}

// ── security lookup (东方财富 suggest, shared by 东方财富 and 同花顺) ────────

type Kind = "stock" | "fund" | "index" | "hk" | "us";

interface Security {
	code: string;
	name: string;
	/** 东方财富 market number: 0 深/京, 1 沪, 116 港股, 100 港股指数, 105-107 美股. */
	market: number;
	kind: Kind;
}

interface EmSuggest {
	Code: string;
	Name: string;
	MktNum: string;
	Classify: string;
}

function kindOf(d: EmSuggest): Kind | undefined {
	const market = Number(d.MktNum);
	if (d.Classify === "UsStock") return market >= 105 && market <= 107 ? "us" : undefined;
	if (d.Classify === "HK") return "hk";
	if (market !== 0 && market !== 1) return undefined;
	if (d.Classify === "Index") return "index";
	if (d.Classify === "Fund") return "fund";
	if (d.Classify === "AStock" || d.Classify === "BStock" || d.Classify === "NEEQ") return "stock";
	return undefined;
}

async function resolveSecurity(query: string, signal?: AbortSignal): Promise<Security | undefined> {
	const url = `https://searchapi.eastmoney.com/api/suggest/get?input=${encodeURIComponent(query)}&type=14&token=${EM_SUGGEST_TOKEN}&count=8`;
	const data = await getJson<{ QuotationCodeTable?: { Data?: EmSuggest[] | null } }>(url, signal);
	for (const d of data.QuotationCodeTable?.Data ?? []) {
		const kind = kindOf(d);
		if (kind) return { code: d.Code, name: d.Name, market: Number(d.MktNum), kind };
	}
	return undefined;
}

async function resolveAll(query: string, signal?: AbortSignal): Promise<{ found: Security[]; missing: string[] }> {
	const queries = splitQueries(query);
	const resolved = await Promise.all(queries.map((q) => resolveSecurity(q, signal)));
	return {
		found: resolved.filter((s): s is Security => !!s),
		missing: queries.filter((_, i) => !resolved[i]),
	};
}

async function resolveOne(tool: SiteTool, query: string, signal?: AbortSignal): Promise<Security> {
	const s = await resolveSecurity(query.trim(), signal);
	if (!s) throw new Error(`${tool.site}没有找到「${query}」对应的股票、基金或指数`);
	return s;
}

// ── background tab on the site ──────────────────────────────────────

/** Run `func` in the page world of a background tab opened at `url` (a light page on the site), then close it. */
async function inSiteTab<A extends unknown[], R>(url: string, func: (...args: A) => Promise<R>, args: A, signal?: AbortSignal): Promise<R> {
	const tab = await chrome.tabs.create({ url, active: false });
	const tabId = tab.id!;
	void groupAgentTab(tabId);
	const close = () => chrome.tabs.remove(tabId).catch(() => {});
	signal?.addEventListener("abort", close, { once: true });
	try {
		await waitForTabLoad(tabId, 15000);
		signal?.throwIfAborted();
		const [res] = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func, args });
		if (!res || res.result === undefined) throw new Error("无法读取页面");
		return res.result;
	} finally {
		signal?.removeEventListener("abort", close);
		await close();
	}
}

// ── 东方财富 ─────────────────────────────────────────────────────────

const EM_FIELDS = "f2,f3,f4,f6,f8,f9,f12,f13,f14,f15,f16,f17,f18,f20,f23,f124";

function fromEm(r: Raw): Quote {
	const code = String(r.f12);
	const secid = `${r.f13}.${code}`;
	const time = num(r.f124);
	return {
		name: String(r.f14 ?? code),
		code,
		url: `https://quote.eastmoney.com/unify/r/${secid}`,
		price: num(r.f2),
		pct: num(r.f3),
		change: num(r.f4),
		amount: num(r.f6),
		turnover: ratio(r.f8),
		pe: ratio(r.f9),
		high: num(r.f15),
		low: num(r.f16),
		open: num(r.f17),
		prevClose: num(r.f18),
		marketCap: ratio(r.f20),
		pb: ratio(r.f23),
		time: stamp(time ? time * 1000 : undefined),
	};
}

/** Quotes keyed by secid ("1.600519"). */
async function emQuotes(secids: string[], signal?: AbortSignal): Promise<Map<string, Quote>> {
	const out = new Map<string, Quote>();
	if (!secids.length) return out;
	const url = `https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&invt=2&pn=1&np=1&pz=${secids.length}&fields=${EM_FIELDS}&secids=${secids.join(",")}`;
	const data = await getJson<{ data?: { diff?: Raw[] } | null }>(url, signal);
	for (const r of data.data?.diff ?? []) out.set(`${r.f13}.${r.f12}`, fromEm(r));
	return out;
}

const secidOf = (s: Security) => `${s.market}.${s.code}`;

function gubaCode(s: Security): string {
	if (s.kind === "index") return `${s.market === 1 ? "zssh" : "zssz"}${s.code}`;
	if (s.kind === "hk") return `hk${s.code}`.toLowerCase();
	if (s.kind === "us") return `us${s.code}`.toLowerCase();
	return s.code;
}

/** Runs in a www.eastmoney.com tab: the watchlist API answers JSONP only, checks the Referer and reads the login cookies. */
async function emWatchlistInPage(appkey: string): Promise<PageResult<{ groups: { name: string; securities: string[] }[] }>> {
	// The JSONP callback is a global the response script calls by name.
	const globals = window as unknown as Record<string, unknown>;
	const jsonp = (url: string) => {
		const { promise, resolve } = Promise.withResolvers<Record<string, any> | null>();
		const cb = `tokeny_${Math.random().toString(36).slice(2)}`;
		const script = document.createElement("script");
		const done = (v: Record<string, any> | null) => {
			clearTimeout(timer);
			delete globals[cb];
			script.remove();
			resolve(v);
		};
		const timer = setTimeout(() => done(null), 10000);
		globals[cb] = done;
		script.onerror = () => done(null);
		script.src = `${url}&cb=${cb}`;
		document.documentElement.appendChild(script);
		return promise;
	};
	const base = `https://myfavor.eastmoney.com/v4/webouter/`;
	const first = await jsonp(`${base}ggdefstkindexinfos?appkey=${appkey}`);
	if (!first) return { ok: false, message: "自选股接口无响应" };
	if (first.state !== 0) return { ok: false, login: true, message: String(first.message ?? "") };
	const groups: { name: string; securities: string[] }[] = [];
	const groupInfos: { gid: string; gname: string }[] = first.data?.ginfolist ?? [];
	for (const g of groupInfos) {
		const list = await jsonp(`${base}gstkinfos?appkey=${appkey}&g=${encodeURIComponent(g.gid)}`);
		const stocks: { security: string }[] = list?.data?.stkinfolist ?? [];
		groups.push({ name: g.gname, securities: stocks.map((s) => s.security) });
	}
	return { ok: true, groups };
}

// ── 同花顺 ───────────────────────────────────────────────────────────

/** 同花顺 code without its quote-server prefix: 600519, 1A0001 (上证指数), 1B0300 (沪深300), HK0700, AAPL. */
function thsCode(s: Security): string {
	if (s.kind === "us") return s.code;
	// 同花顺 drops one leading zero (00700 → HK0700, 01698 → HK1698); 80700 keeps all five digits.
	if (s.kind === "hk") return /^\d+$/.test(s.code) ? `HK${s.code.startsWith("0") ? s.code.slice(1) : s.code}` : s.code;
	if (s.kind === "index" && s.market === 1) return /^00000[1-3]$/.test(s.code) ? `1A${s.code.slice(2)}` : `1B${s.code.slice(2)}`;
	return s.code;
}

function fromThs(items: Raw): Quote {
	const code = String(items["5"] ?? "");
	return {
		name: String(items.name ?? code),
		code,
		url: `https://stockpage.10jqka.com.cn/${code}/`,
		price: num(items["10"]),
		change: num(items["264648"]),
		pct: num(items["199112"]),
		open: num(items["7"]),
		high: num(items["8"]),
		low: num(items["9"]),
		prevClose: num(items["6"]),
		amount: num(items["19"]),
		turnover: ratio(items["1968584"]),
		pe: ratio(items["2034120"]),
		pb: ratio(items["1149395"]),
		marketCap: ratio(items["3475914"]),
		time: typeof items.time === "string" ? items.time : undefined,
	};
}

/** One snapshot from 同花顺's quote server; `path` is "v6/realhead/hs_600519" or "v2/realhead/17_600519". */
async function thsSnapshot(path: string, signal?: AbortSignal): Promise<Quote | undefined> {
	// The quote server answers 502 now and then for a symbol it serves fine a moment later.
	let res = await fetch(`https://d.10jqka.com.cn/${path}/last.js`, { signal });
	if (res.status >= 500) res = await fetch(`https://d.10jqka.com.cn/${path}/last.js`, { signal });
	if (!res.ok) return undefined;
	const text = await res.text();
	const start = text.indexOf("(");
	const end = text.lastIndexOf(")");
	if (start < 0 || end <= start) return undefined;
	try {
		const body: { items?: Raw } = JSON.parse(text.slice(start + 1, end));
		const items = body.items;
		return items?.name && items["10"] !== undefined ? fromThs(items) : undefined;
	} catch {
		return undefined;
	}
}

interface ThsPost {
	pid: string;
	url: string;
	title: string;
	label: string;
	content: string;
	time: string;
	views: string;
}

/** Runs in a t.10jqka.com.cn tab: finds the stock's 圈子 id, then reads its 全部 and 帖子 lists (login required). */
async function thsPostsInPage(code: string): Promise<PageResult<{ name: string; posts: ThsPost[] }>> {
	const page = await fetch(`/guba/${encodeURIComponent(code)}/`, { credentials: "include" });
	const html = page.ok ? await page.text() : "";
	const fid = /data-fid="(\d+)"/.exec(html)?.[1];
	if (!fid) return { ok: false, message: `同花顺圈子没有 ${code} 的讨论区` };
	const name = /<title>([^(<（]+)/.exec(html)?.[1]?.trim() ?? code;
	const posts = new Map<string, ThsPost>();
	for (const type of ["0", "1"]) {
		const res = await fetch("/newcircle/post/getPostList/", {
			method: "POST",
			credentials: "include",
			headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8", "X-Requested-With": "XMLHttpRequest" },
			body: new URLSearchParams({ type, fid, first: "1" }),
		});
		const json: { errorCode?: number; errorMsg?: string; result?: { html?: string } } = await res.json();
		if (json.errorCode !== 0) return { ok: false, login: /登录/.test(json.errorMsg ?? ""), message: json.errorMsg };
		const doc = new DOMParser().parseFromString(json.result?.html ?? "", "text/html");
		for (const li of doc.querySelectorAll("li.post-single")) {
			const link = li.querySelector<HTMLAnchorElement>("a.single-main");
			const pid = link?.getAttribute("data-pid");
			if (!link || !pid) continue;
			const titleEl = li.querySelector(".post-title");
			const title = [...(titleEl?.childNodes ?? [])]
				.filter((n) => n.nodeType === Node.TEXT_NODE)
				.map((n) => n.textContent)
				.join("")
				.replace(/\s+/g, " ")
				.trim();
			posts.set(pid, {
				pid,
				url: link.getAttribute("href") ?? "",
				title,
				label: titleEl?.querySelector("span")?.textContent?.trim() ?? "",
				content: li.querySelector(".post-content")?.textContent?.replace(/\s+/g, " ").trim() ?? "",
				time: li.querySelector(".post-time")?.textContent?.trim() ?? "",
				views: li.querySelector(".scan-count")?.textContent?.trim() ?? "",
			});
		}
	}
	// Post ids grow over time, so the largest ids are the newest posts across both lists.
	return { ok: true, name, posts: [...posts.values()].sort((a, b) => Number(b.pid) - Number(a.pid)) };
}

/** Runs in a t.10jqka.com.cn tab: the logged-in user's 自选股 codes with their quote-server market ids. */
async function thsWatchlistInPage(): Promise<PageResult<{ list: { code: string; market: string }[] }>> {
	const res = await fetch("/newcircle/group/getSelfStockWithMarket/", { credentials: "include" });
	const json: { errorCode?: number; errorMsg?: string; result?: { code: string; marketid: string }[] } = await res.json();
	if (json.errorCode !== 0 || !Array.isArray(json.result)) return { ok: false, login: true, message: json.errorMsg };
	return { ok: true, list: json.result.map((r) => ({ code: r.code, market: r.marketid })) };
}

// ── 雪球 ─────────────────────────────────────────────────────────────

function fromXq(q: Raw): Quote {
	const symbol = String(q.symbol);
	return {
		name: String(q.name ?? symbol),
		code: symbol,
		url: `https://xueqiu.com/S/${symbol}`,
		price: num(q.current),
		change: num(q.chg),
		pct: num(q.percent),
		open: num(q.open),
		high: num(q.high),
		low: num(q.low),
		prevClose: num(q.last_close),
		amount: num(q.amount),
		turnover: ratio(q.turnover_rate),
		pe: ratio(q.pe_ttm),
		pb: ratio(q.pb),
		marketCap: ratio(q.market_capital),
		time: stamp(num(q.timestamp)),
	};
}

/** Runs in a xueqiu.com tab: resolves each query with 雪球's own search, then batch-quotes the symbols. */
async function xqQuotesInPage(queries: string[]): Promise<PageResult<{ symbols: (string | null)[]; quotes: Record<string, unknown>[] }>> {
	const get = async (url: string): Promise<Record<string, any>> => (await fetch(url, { credentials: "include" })).json();
	try {
		const symbols = await Promise.all(
			queries.map(async (q) => {
				const s = await get(`/query/v1/suggest_stock.json?q=${encodeURIComponent(q)}&count=3`);
				return (s?.data?.[0]?.code as string | undefined) ?? null;
			}),
		);
		const found = symbols.filter((s): s is string => !!s);
		if (!found.length) return { ok: true, symbols, quotes: [] };
		const batch = await get(`https://stock.xueqiu.com/v5/stock/batch/quote.json?symbol=${encodeURIComponent(found.join(","))}&extend=detail`);
		if (!batch?.data) return { ok: false, login: true, message: String(batch?.error_description ?? "") };
		const items: { quote?: Record<string, unknown> | null }[] = batch.data.items ?? [];
		return { ok: true, symbols, quotes: items.map((i) => i.quote).filter((q): q is Record<string, unknown> => !!q) };
	} catch (err) {
		return { ok: false, login: true, message: String(err) };
	}
}

interface XqStatus {
	title: string;
	text: string;
	user: string;
	likes: number;
	replies: number;
	retweets: number;
	created: number;
	target: string;
}

/** Runs in a xueqiu.com tab: one stock's discussion, sorted by time ("time") or popularity ("alpha"). */
async function xqCommentsInPage(query: string, sort: string): Promise<PageResult<{ symbol: string; name: string; list: XqStatus[] }>> {
	const get = async (url: string): Promise<Record<string, any>> => (await fetch(url, { credentials: "include" })).json();
	try {
		const s = await get(`/query/v1/suggest_stock.json?q=${encodeURIComponent(query)}&count=3`);
		const hit: { code?: string; query?: string } | undefined = s?.data?.[0];
		if (!hit?.code) return { ok: false, message: `雪球没有找到「${query}」` };
		const r = await get(`/query/v1/symbol/search/status.json?count=20&comment=0&symbol=${encodeURIComponent(hit.code)}&hl=0&source=all&sort=${sort}&page=1&q=&type=11`);
		if (!Array.isArray(r?.list)) return { ok: false, login: true, message: String(r?.error_description ?? "") };
		const list = r.list.map((x: Record<string, any>) => ({
			title: String(x.title ?? ""),
			text: String(x.text ?? x.description ?? ""),
			user: String(x.user?.screen_name ?? ""),
			likes: Number(x.like_count ?? 0),
			replies: Number(x.reply_count ?? 0),
			retweets: Number(x.retweet_count ?? 0),
			created: Number(x.created_at ?? 0),
			target: String(x.target ?? ""),
		}));
		return { ok: true, symbol: hit.code, name: hit.query ?? hit.code, list };
	} catch (err) {
		return { ok: false, login: true, message: String(err) };
	}
}

/** Runs in a xueqiu.com tab: the logged-in user's 自选 (全部) with quotes. */
async function xqWatchlistInPage(limit: number): Promise<PageResult<{ total: number; stocks: { symbol: string; name: string }[]; quotes: Record<string, unknown>[] }>> {
	const get = async (url: string): Promise<Record<string, any>> => (await fetch(url, { credentials: "include" })).json();
	try {
		const l = await get("https://stock.xueqiu.com/v5/stock/portfolio/stock/list.json?size=1000&category=1&pid=-1");
		const stocks: { symbol: string; name: string }[] | undefined = l?.data?.stocks;
		if (!Array.isArray(stocks)) return { ok: false, login: true, message: String(l?.error_description ?? "") };
		const shown = stocks.slice(0, limit).map((s) => ({ symbol: s.symbol, name: s.name }));
		if (!shown.length) return { ok: true, total: 0, stocks: [], quotes: [] };
		const batch = await get(`https://stock.xueqiu.com/v5/stock/batch/quote.json?symbol=${encodeURIComponent(shown.map((s) => s.symbol).join(","))}`);
		const items: { quote?: Record<string, unknown> | null }[] = batch?.data?.items ?? [];
		return { ok: true, total: stocks.length, stocks: shown, quotes: items.map((i) => i.quote).filter((q): q is Record<string, unknown> => !!q) };
	} catch (err) {
		return { ok: false, login: true, message: String(err) };
	}
}

function unwrap<T>(tool: SiteTool, res: PageResult<T>): T {
	if (res.ok) return res;
	if (res.login) throw new Error(`${tool.site} 需要登录：请先在浏览器里登录 ${tool.domain}${res.message ? `（${res.message}）` : ""}`);
	throw new Error(res.message || `${tool.site} 读取失败`);
}

// ── handlers ─────────────────────────────────────────────────────────

type StockHandler = (tool: SiteTool, args: Record<string, string>, signal?: AbortSignal) => Promise<Output>;

export const STOCK_BUILTINS: Record<string, StockHandler> = {
	async "ths-quote"(tool, args, signal) {
		const { found, missing } = await resolveAll(args.query, signal);
		// 同花顺's HK snapshots are unreliable (stale prices hours old, frequent 502s), so HK quotes come from 东方财富.
		const hk = found.filter((s) => s.kind === "hk");
		const [quotes, hkQuotes] = await Promise.all([
			Promise.all(found.map((s) => (s.kind === "hk" ? undefined : thsSnapshot(`v6/realhead/${s.kind === "us" ? "usa" : "hs"}_${thsCode(s)}`, signal)))),
			emQuotes(hk.map(secidOf), signal),
		]);
		const rows = found.map((s, i) => (s.kind === "hk" ? hkQuotes.get(secidOf(s)) : quotes[i]));
		const ok = rows.filter((q): q is Quote => !!q);
		const noData = found.filter((_, i) => !rows[i]).map((s) => `${s.name}（暂无行情）`);
		const out = quoteOutput(tool, "https://www.10jqka.com.cn/", ok, [...missing, ...noData]);
		if (hkQuotes.size) out.text += "\n港股行情来自东方财富（同花顺港股数据不稳定）。";
		return out;
	},

	async "ths-comments"(tool, args, signal) {
		const s = await resolveOne(tool, args.query, signal);
		const code = thsCode(s);
		const res = unwrap(tool, await inSiteTab("https://t.10jqka.com.cn/robots.txt", thsPostsInPage, [code], signal));
		const items = res.posts.slice(0, 20).map((p) => ({
			title: `${p.label ? `【${p.label}】` : ""}${p.title || p.content.slice(0, 40)}`,
			url: p.url,
			snippet: p.content.slice(0, 200) || undefined,
			meta: [p.time, p.views ? `${p.views} 浏览` : ""].filter(Boolean),
		}));
		return postsOutput(tool, `https://t.10jqka.com.cn/guba/${code}/`, `${res.name}（${code}）圈子讨论`, items);
	},

	async "ths-watchlist"(tool, _args, signal) {
		const { list } = unwrap(tool, await inSiteTab("https://t.10jqka.com.cn/robots.txt", thsWatchlistInPage, [], signal));
		const shown = list.slice(0, MAX_WATCHLIST);
		// HK0700 → 东方财富 116.00700; see ths-quote for why HK quotes come from 东方财富.
		const hkSecid = (code: string) => (/^HK\d+$/.test(code) ? `116.${code.slice(2).padStart(5, "0")}` : undefined);
		const [quotes, hkQuotes] = await Promise.all([
			Promise.all(shown.map((s) => (hkSecid(s.code) ? undefined : thsSnapshot(`v2/realhead/${s.market}_${s.code}`, signal)))),
			emQuotes(shown.map((s) => hkSecid(s.code)).filter((id): id is string => !!id), signal),
		]);
		const rows = shown.map((s, i) => {
			const id = hkSecid(s.code);
			return (id ? hkQuotes.get(id) : quotes[i]) ?? { name: s.code, code: s.code, url: `https://stockpage.10jqka.com.cn/${s.code}/` };
		});
		const out = quoteOutput(tool, "https://t.10jqka.com.cn/", rows, [], "同花顺自选股为空");
		if (hkQuotes.size) out.text += "\n港股行情来自东方财富（同花顺港股数据不稳定）。";
		if (list.length > shown.length) out.text = `共 ${list.length} 只，显示前 ${shown.length} 只。\n${out.text}`;
		return out;
	},

	async "eastmoney-quote"(tool, args, signal) {
		const { found, missing } = await resolveAll(args.query, signal);
		const quotes = await emQuotes(found.map(secidOf), signal);
		const ok = found.map((s) => quotes.get(secidOf(s))).filter((q): q is Quote => !!q);
		const noData = found.filter((s) => !quotes.has(secidOf(s))).map((s) => `${s.name}（东方财富暂无行情）`);
		return quoteOutput(tool, "https://quote.eastmoney.com/", ok, [...missing, ...noData]);
	},

	async "eastmoney-guba"(tool, args, signal) {
		const s = await resolveOne(tool, args.query, signal);
		const code = gubaCode(s);
		const data = await getJson<{ re?: Raw[] | null; bar_name?: string }>(
			`https://gbapi.eastmoney.com/webarticlelist/api/Article/Articlelist?code=${encodeURIComponent(code)}&sorttype=1&ps=20&from=CommonBaPost&deviceid=tokenytab&version=200&product=Guba&plat=Web`,
			signal,
		);
		const items = (data.re ?? []).map((p) => ({
			title: `${p.post_top_status ? "【置顶】" : ""}${String(p.post_title ?? "").trim()}`,
			url: `https://guba.eastmoney.com/news,${p.stockbar_code ?? code},${p.post_id}.html`,
			meta: [
				String(p.user_nickname ?? ""),
				String(p.post_publish_time ?? "").slice(5, 16),
				`${num(p.post_click_count) ?? 0} 阅读`,
				`${num(p.post_comment_count) ?? 0} 评论`,
			].filter(Boolean),
		}));
		return postsOutput(tool, `https://guba.eastmoney.com/list,${code}.html`, `${data.bar_name || s.name}吧（${s.code}）讨论`, items);
	},

	async "eastmoney-watchlist"(tool, _args, signal) {
		const { groups } = unwrap(tool, await inSiteTab("https://www.eastmoney.com/robots.txt", emWatchlistInPage, [EM_FAVOR_APPKEY], signal));
		// "1$603288$16576600447259": market, code, internal id.
		const entries = groups.flatMap((g) => g.securities.map((sec) => ({ group: g.name, secid: sec.split("$").slice(0, 2).join(".") })));
		const shown = entries.slice(0, MAX_WATCHLIST);
		const quotes = await emQuotes([...new Set(shown.map((e) => e.secid))], signal);
		const rows = shown.map((e) => {
			const q = quotes.get(e.secid);
			const code = e.secid.split(".")[1] ?? e.secid;
			return { ...(q ?? { name: code, code, url: `https://quote.eastmoney.com/unify/r/${e.secid}` }), group: groups.length > 1 ? e.group : undefined };
		});
		const out = quoteOutput(tool, "https://quote.eastmoney.com/zixuan/", rows, [], "东方财富自选股为空");
		if (entries.length > shown.length) out.text = `共 ${entries.length} 条，显示前 ${shown.length} 条。\n${out.text}`;
		return out;
	},

	async "xueqiu-quote"(tool, args, signal) {
		const queries = splitQueries(args.query);
		const res = unwrap(tool, await inSiteTab("https://xueqiu.com/robots.txt", xqQuotesInPage, [queries], signal));
		const quotes = res.quotes.map(fromXq);
		const missing = queries.filter((_, i) => !res.symbols[i]);
		return quoteOutput(tool, "https://xueqiu.com/", quotes, missing);
	},

	async "xueqiu-comments"(tool, args, signal) {
		const sort = args.sort === "热门" ? "alpha" : "time";
		const res = unwrap(tool, await inSiteTab("https://xueqiu.com/robots.txt", xqCommentsInPage, [args.query.trim(), sort], signal));
		const items = res.list.map((x) => {
			const body = stripHtml(x.text);
			const title = stripHtml(x.title);
			return {
				title: title || body.slice(0, 60) || "（无文字）",
				url: x.target ? `https://xueqiu.com${x.target}` : undefined,
				snippet: (title ? body : body.slice(60)).slice(0, 240) || undefined,
				meta: [x.user, stamp(x.created) ?? "", `${x.likes} 赞`, `${x.replies} 评论`, x.retweets ? `${x.retweets} 转发` : ""].filter(Boolean),
			};
		});
		return postsOutput(tool, `https://xueqiu.com/S/${res.symbol}`, `${res.name}（${res.symbol}）${sort === "alpha" ? "热门" : "最新"}讨论`, items);
	},

	async "xueqiu-watchlist"(tool, _args, signal) {
		const res = unwrap(tool, await inSiteTab("https://xueqiu.com/robots.txt", xqWatchlistInPage, [MAX_WATCHLIST], signal));
		const bySymbol = new Map(res.quotes.map((q) => [String(q.symbol), fromXq(q)]));
		const rows = res.stocks.map((s) => bySymbol.get(s.symbol) ?? { name: s.name, code: s.symbol, url: `https://xueqiu.com/S/${s.symbol}` });
		const out = quoteOutput(tool, "https://xueqiu.com/", rows, [], "雪球自选为空");
		if (res.total > res.stocks.length) out.text = `共 ${res.total} 只，显示前 ${res.stocks.length} 只。\n${out.text}`;
		return out;
	},
};
