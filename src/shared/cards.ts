// Cards are the shared vocabulary of the workbench: the home board, command results, tool results and
// AI output all render through the same CardSpec. Live cards read local data on render; snapshot
// cards carry their data.
import { getAll, newId, put, putMany, remove, seedOnce } from "./db";
import type { FileFormat } from "./features/files";
import { HOT_SOURCES, hotSourceName, type HotSource } from "./features/hot";
import type { LocalHit } from "./features/localfiles";
import type { TabClusterPlan } from "./features/workspace";
import { bi, getLocale, isEn, type Locale } from "./i18n";
import type { GenMedia, MediaLayout, SiteResultItem } from "./sitetools/types";
import type { BoardItem } from "./types";

export interface CardTab {
	id: number;
	title: string;
	url: string;
	favIconUrl?: string;
}

export type CardSpec =
	// Live: bound to local data
	| { kind: "resume" }
	| { kind: "tasks"; scope?: "today" | "open" | "all"; ids?: string[] }
	| { kind: "brief" }
	| { kind: "review" }
	| { kind: "focus" }
	| { kind: "weather" }
	| { kind: "widget"; id: string }
	| { kind: "tabs"; tabIds?: number[]; title?: string }
	| { kind: "workspaces"; ids?: string[] }
	| { kind: "notes"; ids?: string[]; query?: string; title?: string }
	// Live: 娱乐 / 功能 cards; their state lives in kv (shared/features/planner.ts) or network caches
	| { kind: "hot"; source?: HotSource }
	| { kind: "daily-image" }
	| { kind: "games" }
	| { kind: "poem" }
	| { kind: "moyu" }
	| { kind: "memo" }
	/** 网站: the shared list, or (`list`) a 网站格子 of its own on 常用卡片, mixed in with the cards. */
	| { kind: "sites"; list?: string }
	| { kind: "calendar" }
	| { kind: "countdown-days" }
	| { kind: "world-clock" }
	| { kind: "habits" }
	| { kind: "calculator" }
	| { kind: "unit-convert" }
	| { kind: "rmb-upper" }
	| { kind: "incense" }
	// Snapshots: produced by tools / AI
	| { kind: "web"; toolId: string; title: string; url: string; items: SiteResultItem[]; excerpt?: string; durationMs?: number; layout?: MediaLayout }
	| { kind: "image"; src: string; title?: string; download?: string }
	/** Pictures / clips an AI generation tool made on the user's web account (豆包, 即梦, 通义万相). */
	| { kind: "gen"; site: string; prompt: string; url: string; media: GenMedia[] }
	/** A website tool the AI saved from its own work (save_site_tool): the live tool, read from the store by id. */
	| { kind: "site-tool"; id: string }
	| { kind: "tab-plan"; plan: TabClusterPlan; tabs: CardTab[] }
	| { kind: "history"; query: string; results: { url: string; title: string; lastVisitTime: number; reason?: string }[] }
	| { kind: "pages"; pages: { tabId?: number; title: string; url: string; chars: number }[] }
	| { kind: "local-files"; query: string; hits: LocalHit[] }
	/** A plain-text file the AI generated; `savedTo` is "folder/name" when it was saved into the local folder. */
	| { kind: "file"; name: string; format: FileFormat; content: string; savedTo?: string }
	| { kind: "links"; title?: string; items: { title: string; url: string; note?: string }[] }
	| { kind: "table"; title?: string; columns: string[]; rows: string[][] }
	| { kind: "stats"; title?: string; items: { label: string; value: string; note?: string }[] }
	| { kind: "checklist"; title?: string; items: string[] }
	| { kind: "choices"; question?: string; options: string[] }
	| { kind: "markdown"; title?: string; text: string }
	| { kind: "media"; title?: string; layout?: MediaLayout; items: SiteResultItem[] }
	| {
			kind: "entity";
			title: string;
			subtitle?: string;
			image?: string;
			url?: string;
			rating?: number;
			ratingMax?: number;
			tags?: string[];
			facts?: { label: string; value: string }[];
			summary?: string;
	  }
	| { kind: "chart"; title?: string; type?: "bar" | "line" | "pie"; labels: string[]; series: { name: string; values: number[] }[]; unit?: string }
	| { kind: "timeline"; title?: string; items: { time: string; title: string; note?: string }[] }
	| { kind: "proscons"; title?: string; pros: string[]; cons: string[]; verdict?: string };

export type CardKind = CardSpec["kind"];

/** Shapes the model may pass to show_card (prompt-side twin of CardSpec). */
export const SHOW_CARD_DOC = `card 是以下之一（JSON）：
展示数据：
- {"kind":"table","title":"...","columns":["列1","列2"],"rows":[["a","b"]]}  对比、清单类结构化信息
- {"kind":"stats","title":"...","items":[{"label":"...","value":"...","note":"可选"}]}  关键数字
- {"kind":"links","title":"...","items":[{"title":"...","url":"https://...","note":"可选"}]}  推荐阅读、资源
- {"kind":"checklist","title":"...","items":["步骤1","步骤2"]}  行动步骤（用户可一键加入任务）
- {"kind":"choices","question":"...","options":["选项A","选项B"]}  需要用户做选择时（点击即回复）
- {"kind":"markdown","title":"...","text":"..."}  需要单独成卡的长内容
- {"kind":"media","title":"...","layout":"video|banner|note|product|poster|image","items":[{"title":"...","url":"https://...","image":"封面图地址","badge":"时长/价格/评分","meta":["作者","播放量"]}]}  视频、笔记、商品、影视、图片等带封面的内容，宫格展示；image 只能用工具结果里出现过的真实图片地址，没有图就省略
- {"kind":"entity","title":"...","subtitle":"...","image":"...","url":"...","rating":8.6,"ratingMax":10,"tags":["..."],"facts":[{"label":"导演","value":"..."}],"summary":"一两句介绍"}  单个对象的详情：一部电影、一款游戏、一件商品、一个地点或人物
- {"kind":"chart","title":"...","type":"bar|line|pie","labels":["1月","2月"],"series":[{"name":"销量","values":[3,5]}],"unit":"可选单位"}  趋势、排名、占比
- {"kind":"timeline","title":"...","items":[{"time":"2024-03","title":"...","note":"可选"}]}  时间线、行程、历史进程
- {"kind":"proscons","title":"...","pros":["优点"],"cons":["缺点"],"verdict":"结论"}  值不值得、方案利弊
实时卡片（展示用户本地数据的最新状态）：
- {"kind":"tasks","scope":"today|open|all"}  {"kind":"brief"}  {"kind":"resume"}  {"kind":"review"}  {"kind":"focus"}  {"kind":"weather"}
- {"kind":"workspaces"}  {"kind":"tabs"}  {"kind":"notes","query":"可选"}
- {"kind":"hot","source":"bilibili|zhihu|baidu|douyin|hn|reddit|github|lobsters"} 热榜  {"kind":"daily-image"} 必应每日一图  {"kind":"games"} Epic 喜加一  {"kind":"poem"} 今日诗词 / Quote
- {"kind":"moyu"} 摸鱼日历（下班/周末/假期/发薪倒计时）  {"kind":"calendar"} 日历（农历、节假日与调休）  {"kind":"memo"} 便签  {"kind":"sites"} 用户收藏的一组网站链接
- {"kind":"countdown-days"} 倒数日  {"kind":"world-clock"} 世界时钟  {"kind":"habits"} 习惯打卡
- {"kind":"calculator"} 计算器  {"kind":"unit-convert"} 单位换算（长度/重量/温度/数据/面积/速度）  {"kind":"rmb-upper"} 金额大写  {"kind":"incense"} 上香`;

const SHOW_CARD_KINDS: Record<string, true> = {
	table: true,
	stats: true,
	links: true,
	checklist: true,
	choices: true,
	markdown: true,
	media: true,
	entity: true,
	chart: true,
	timeline: true,
	proscons: true,
	tasks: true,
	brief: true,
	resume: true,
	review: true,
	focus: true,
	weather: true,
	workspaces: true,
	tabs: true,
	notes: true,
	hot: true,
	"daily-image": true,
	games: true,
	poem: true,
	moyu: true,
	memo: true,
	sites: true,
	calendar: true,
	"countdown-days": true,
	"world-clock": true,
	habits: true,
	calculator: true,
	"unit-convert": true,
	"rmb-upper": true,
	incense: true,
};

/** Validate a model-supplied card; throws a message the model can act on. */
export function parseShowCard(value: unknown): CardSpec {
	const card = value as { kind?: unknown } | null;
	if (!card || typeof card !== "object" || typeof card.kind !== "string" || !SHOW_CARD_KINDS[card.kind]) {
		throw new Error(`card.kind 无效。${SHOW_CARD_DOC}`);
	}
	const c = card as Record<string, unknown>;
	const arrays: Partial<Record<string, string[]>> = {
		table: ["rows", "columns"],
		stats: ["items"],
		links: ["items"],
		checklist: ["items"],
		choices: ["options"],
		media: ["items"],
		chart: ["labels", "series"],
		timeline: ["items"],
		proscons: ["pros", "cons"],
	};
	for (const field of arrays[card.kind] ?? []) if (!Array.isArray(c[field])) throw new Error(`${card.kind} 卡片缺少数组字段 ${field}`);
	if (card.kind === "markdown" && typeof c.text !== "string") throw new Error("markdown 卡片缺少 text");
	if (card.kind === "entity") {
		if (typeof c.title !== "string") throw new Error("entity 卡片缺少 title");
		c.rating = c.rating === undefined || c.rating === null ? undefined : Number.parseFloat(String(c.rating)) || undefined;
		c.tags = Array.isArray(c.tags) ? c.tags.map(String) : undefined;
		c.facts = Array.isArray(c.facts) ? (c.facts as Record<string, unknown>[]).map((f) => ({ label: String(f?.label ?? ""), value: String(f?.value ?? "") })) : undefined;
		c.image = httpImage(c.image);
	}
	if (card.kind === "media") {
		c.items = (c.items as Record<string, unknown>[]).map((i) => ({
			title: String(i?.title ?? ""),
			url: typeof i?.url === "string" ? i.url : undefined,
			image: httpImage(i?.image),
			badge: i?.badge === undefined || i?.badge === null || i?.badge === "" ? undefined : String(i.badge),
			meta: Array.isArray(i?.meta) ? i.meta.map(String) : typeof i?.meta === "string" ? [i.meta] : undefined,
			snippet: typeof i?.snippet === "string" ? i.snippet : undefined,
		}));
	}
	if (card.kind === "timeline") {
		c.items = (c.items as Record<string, unknown>[]).map((i) => ({ time: String(i?.time ?? ""), title: String(i?.title ?? ""), note: i?.note ? String(i.note) : undefined }));
	}
	if (card.kind === "proscons") {
		c.pros = (c.pros as unknown[]).map(String);
		c.cons = (c.cons as unknown[]).map(String);
	}
	if (card.kind === "chart") {
		const series = c.series as { name?: unknown; values?: unknown }[];
		if (!series.every((s) => Array.isArray(s?.values))) throw new Error("chart 的每个 series 需要 values 数组");
		// Models sometimes send "12.5" or "12%": keep the number, drop the unit.
		c.series = series.map((s) => ({ name: String(s.name ?? ""), values: (s.values as unknown[]).map((v) => Number.parseFloat(String(v)) || 0) }));
	}
	if (card.kind === "chart") c.labels = (c.labels as unknown[]).map(String);
	if (card.kind === "hot" && !HOT_SOURCES.some((s) => s.id === c.source)) c.source = undefined;
	return card as CardSpec;
}

/** Only real http(s) image URLs (protocol-relative ones are upgraded); anything else is dropped. */
function httpImage(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const url = value.startsWith("//") ? `https:${value}` : value;
	return /^https?:\/\//.test(url) ? url : undefined;
}

export const CARD_TITLES: Partial<Record<CardKind, string>> = {
	resume: "工作现场",
	tasks: "今日任务",
	brief: "每日简报",
	review: "每日回顾",
	focus: "专注",
	weather: "天气",
	workspaces: "工作区",
	tabs: "标签页",
	notes: "最近收藏",
	hot: "热榜",
	"daily-image": "每日一图",
	games: "喜加一",
	poem: "今日诗词",
	moyu: "摸鱼日历",
	memo: "便签",
	sites: "网站",
	calendar: "日历",
	"countdown-days": "倒数日",
	"world-clock": "世界时钟",
	habits: "习惯打卡",
	calculator: "计算器",
	"unit-convert": "单位换算",
	"rmb-upper": "金额大写",
	incense: "上香",
	"site-tool": "网站工具",
};

export const CARD_TITLES_EN: Partial<Record<CardKind, string>> = {
	resume: "Workspace",
	tasks: "Tasks",
	brief: "Daily Brief",
	review: "Daily Review",
	focus: "Focus Timer",
	weather: "Weather",
	workspaces: "Workspaces",
	tabs: "Open Tabs",
	notes: "Saved Notes",
	hot: "Trending",
	"daily-image": "Daily Photo",
	games: "Free Games",
	poem: "Daily Quote",
	moyu: "Workday Countdown",
	memo: "Sticky Note",
	sites: "Sites",
	calendar: "Calendar",
	"countdown-days": "Countdowns",
	"world-clock": "World Clock",
	habits: "Habits",
	calculator: "Calculator",
	"unit-convert": "Unit Converter",
	"rmb-upper": "CNY Uppercase",
	incense: "Lucky Shrine",
	"site-tool": "Site Tool",
};

export function cardTitle(kind: CardKind, locale: Locale = getLocale()): string {
	return (locale === "en" ? CARD_TITLES_EN[kind] : CARD_TITLES[kind]) ?? CARD_TITLES[kind] ?? kind;
}

/** One-line description used for the model's context and for quoting a card into the composer. */
export function describeCard(card: CardSpec): string {
	switch (card.kind) {
		case "tasks":
			return bi(
				`任务列表（${card.ids ? `${card.ids.length} 个指定任务` : (card.scope ?? "today")}）`,
				`Tasks (${card.ids ? `${card.ids.length} selected` : (card.scope ?? "today")})`,
			);
		case "widget":
			return bi(`小组件 ${card.id}`, `Widget ${card.id}`);
		case "tabs":
			return bi(`标签页列表${card.tabIds ? `（${card.tabIds.join(",")}）` : ""}`, `Open tabs${card.tabIds ? ` (${card.tabIds.join(",")})` : ""}`);
		case "notes":
			return bi(
				`知识库笔记${card.query ? `：${card.query}` : ""}${card.ids ? `（${card.ids.length} 条）` : ""}`,
				`Notes${card.query ? `: ${card.query}` : ""}${card.ids ? ` (${card.ids.length})` : ""}`,
			);
		case "web":
			return `${card.title}: ${card.items
				.slice(0, 8)
				.map((i) => `${i.title}${i.url ? ` ${i.url}` : ""}`)
				.join("; ")}`;
		case "image":
			return bi(`图片：${card.title ?? ""}`, `Image: ${card.title ?? ""}`);
		case "gen":
			return bi(
				`${card.site} 生成的${card.media.length} 个${card.media[0]?.type === "video" ? "视频" : "图片"}（${card.prompt}）：${card.media.map((m) => m.src).join(" ")}`,
				`${card.media.length} ${card.media[0]?.type === "video" ? "video(s)" : "image(s)"} generated by ${card.site} (${card.prompt}): ${card.media.map((m) => m.src).join(" ")}`,
			);
		case "tab-plan":
			return bi(
				`标签分组方案：${card.plan.groups.map((g) => `${g.name}(${g.tabIds.length})`).join("、")}；建议关闭 ${card.plan.close.length} 个`,
				`Tab plan: ${card.plan.groups.map((g) => `${g.name}(${g.tabIds.length})`).join(", ")}; suggest closing ${card.plan.close.length}`,
			);
		case "history":
			return bi(
				`浏览记录搜索「${card.query}」：${card.results.map((r) => r.title).join("；")}`,
				`History search "${card.query}": ${card.results.map((r) => r.title).join("; ")}`,
			);
		case "pages":
			return bi(`已读取页面：${card.pages.map((p) => p.title).join("；")}`, `Read pages: ${card.pages.map((p) => p.title).join("; ")}`);
		case "local-files":
			return bi(
				`本地文件夹搜索「${card.query}」：${card.hits.map((h) => h.path).join("；")}`,
				`Local files "${card.query}": ${card.hits.map((h) => h.path).join("; ")}`,
			);
		case "file":
			return bi(
				`文件「${card.name}」${card.savedTo ? `（已保存到 ${card.savedTo}）` : ""}：\n${card.content.slice(0, 2000)}`,
				`File "${card.name}"${card.savedTo ? ` (saved to ${card.savedTo})` : ""}:\n${card.content.slice(0, 2000)}`,
			);
		case "links":
			return `${card.title ?? bi("链接", "Links")}: ${card.items.map((i) => `${i.title} ${i.url}`).join("; ")}`;
		case "table":
			return `${card.title ?? bi("表格", "Table")}: ${[card.columns.join(" | "), ...card.rows.map((r) => r.join(" | "))].join("\n")}`;
		case "stats":
			return `${card.title ?? bi("数据", "Stats")}: ${card.items.map((i) => `${i.label}=${i.value}`).join(", ")}`;
		case "checklist":
			return `${card.title ?? bi("清单", "Checklist")}: ${card.items.join("; ")}`;
		case "choices":
			return `${bi("选项", "Choices")}: ${card.question ?? ""} ${card.options.join(" / ")}`;
		case "markdown":
			return `${card.title ?? bi("内容", "Note")}: ${card.text.slice(0, 500)}`;
		case "media":
			return `${card.title ?? bi("内容", "Media")}: ${card.items
				.slice(0, 10)
				.map((i) => `${i.title}${i.url ? ` ${i.url}` : ""}`)
				.join("; ")}`;
		case "entity":
			return `${card.title}${card.subtitle ? ` (${card.subtitle})` : ""}${card.rating !== undefined ? ` ${bi("评分", "Rating")} ${card.rating}` : ""}: ${(card.facts ?? []).map((f) => `${f.label} ${f.value}`).join(", ")} ${card.summary ?? ""}`;
		case "chart":
			return `${card.title ?? bi("图表", "Chart")}: ${card.series.map((s) => `${s.name} ${card.labels.map((l, i) => `${l}=${s.values[i]}`).join(",")}`).join("; ")}`;
		case "timeline":
			return `${card.title ?? bi("时间线", "Timeline")}: ${card.items.map((i) => `${i.time} ${i.title}`).join("; ")}`;
		case "proscons":
			return `${card.title ?? bi("利弊", "Pros & Cons")}: ${bi("优点", "Pros")} ${card.pros.join(", ")}; ${bi("缺点", "Cons")} ${card.cons.join(", ")}${card.verdict ? `; ${bi("结论", "Verdict")} ${card.verdict}` : ""}`;
		case "hot":
			return card.source ? hotSourceName(card.source) : cardTitle("hot");
		default:
			return cardTitle(card.kind);
	}
}

// ── Home board ──────────────────────────────────────────────────────

/** Default grid span for a card kind (columns × rows). */
export function defaultSpan(card: CardSpec): { cw: number; ch: number } {
	if (card.kind === "sites" && card.list) return { cw: 1, ch: 1 };
	switch (card.kind) {
		case "resume":
		case "brief":
		case "table":
		case "web":
		case "media":
		case "gen":
		case "entity":
		case "chart":
		case "proscons":
		case "hot":
		case "calendar":
		case "games":
		case "habits":
		case "sites":
		case "calculator":
		case "unit-convert":
		case "rmb-upper":
		case "incense":
			return { cw: 2, ch: 1 };
		default:
			return { cw: 1, ch: 1 };
	}
}

const DEFAULT_BOARD_ZH: { card: CardSpec; pinned: boolean }[] = [
	{ card: { kind: "resume" }, pinned: true },
	{ card: { kind: "tasks", scope: "today" }, pinned: true },
	{ card: { kind: "weather" }, pinned: true },
	{ card: { kind: "brief" }, pinned: false },
	{ card: { kind: "focus" }, pinned: false },
	{ card: { kind: "review" }, pinned: false },
	{ card: { kind: "notes" }, pinned: false },
	{ card: { kind: "hot" }, pinned: false },
	{ card: { kind: "calendar" }, pinned: false },
	{ card: { kind: "moyu" }, pinned: false },
	{ card: { kind: "memo" }, pinned: false },
	{ card: { kind: "daily-image" }, pinned: false },
];

const DEFAULT_BOARD_EN: { card: CardSpec; pinned: boolean }[] = [
	{ card: { kind: "resume" }, pinned: true },
	{ card: { kind: "tasks", scope: "today" }, pinned: true },
	{ card: { kind: "weather" }, pinned: true },
	{ card: { kind: "brief" }, pinned: false },
	{ card: { kind: "focus" }, pinned: false },
	{ card: { kind: "hot", source: "hn" }, pinned: false },
	{ card: { kind: "world-clock" }, pinned: false },
	{ card: { kind: "unit-convert" }, pinned: false },
	{ card: { kind: "calendar" }, pinned: false },
	{ card: { kind: "memo" }, pinned: false },
	{ card: { kind: "daily-image" }, pinned: false },
	{ card: { kind: "notes" }, pinned: false },
];

function defaultBoardFor(locale: Locale = getLocale()) {
	return locale === "en" ? DEFAULT_BOARD_EN : DEFAULT_BOARD_ZH;
}

/** Defaults added after the first release: boards seeded earlier receive them once, appended at the end. */
const ADDED_DEFAULTS_V2: CardKind[] = ["hot", "calendar", "moyu", "memo", "daily-image"];

/** One seed per context; seedOnce's transaction guards against other extension pages seeding concurrently. */
let seeding: Promise<void> | undefined;

/** Board items in order; each default set is seeded once so users can freely remove everything. */
export async function listBoard(): Promise<BoardItem[]> {
	seeding ??= (async () => {
		const boardDef = defaultBoardFor();
		await seedOnce("board-seeded", "board", () =>
			boardDef.map(({ card, pinned }, order) => ({ id: newId(), card, pinned, order, createdAt: Date.now(), ...defaultSpan(card) })),
		);
		// Fresh boards already hold these from the seed above, so only older boards gain anything here.
		await seedOnce("board-seeded-2", "board", (existing) => {
			if (isEn()) return [];
			let order = Math.max(-1, ...existing.map((i) => i.order));
			return DEFAULT_BOARD_ZH.filter(({ card }) => ADDED_DEFAULTS_V2.includes(card.kind) && !existing.some((i) => i.card.kind === card.kind)).map(({ card, pinned }) => ({
				id: newId(),
				card,
				pinned,
				order: ++order,
				createdAt: Date.now(),
				...defaultSpan(card),
			}));
		});
	})().catch((err: unknown) => {
		seeding = undefined;
		throw err;
	});
	await seeding;
	return (await getAll("board")).sort((a, b) => a.order - b.order);
}

export async function addToBoard(card: CardSpec, options: { pinned?: boolean; cw?: number; ch?: number } = {}): Promise<BoardItem> {
	const items = await getAll("board");
	const def = defaultSpan(card);
	const item: BoardItem = {
		id: newId(),
		card,
		pinned: options.pinned ?? false,
		order: Math.max(-1, ...items.map((p) => p.order)) + 1,
		createdAt: Date.now(),
		cw: options.cw ?? def.cw,
		ch: options.ch ?? def.ch,
	};
	await put("board", item);
	return item;
}

/** Persist a full board arrangement (order, pinned flag, spans) in one notification. */
export async function saveBoard(items: BoardItem[]): Promise<void> {
	await putMany(
		"board",
		items.map((item, order) => ({ ...item, order })),
	);
}

export async function removeFromBoard(id: string): Promise<void> {
	await remove("board", id);
}

/** Delete a generated widget and every board tile showing it. */
export async function deleteWidget(id: string): Promise<void> {
	const items = await getAll("board");
	for (const item of items) if (item.card.kind === "widget" && item.card.id === id) await remove("board", item.id);
	await remove("widgets", id);
}

/** 重置布局: default spans, order, pinned flags and 常用卡片 positions; cards the user added keep their relative order after the defaults. */
export async function resetBoardLayout(): Promise<void> {
	const boardDef = defaultBoardFor();
	const items = (await listBoard()).map((item) => {
		const slot = boardDef.findIndex((d) => d.card.kind === item.card.kind);
		return { item, slot, rank: slot < 0 ? boardDef.length + item.order : slot };
	});
	items.sort((a, b) => a.rank - b.rank);
	await saveBoard(items.map(({ item, slot }) => ({ ...item, ...defaultSpan(item.card), x: undefined, y: undefined, pinned: slot < 0 ? item.pinned : boardDef[slot].pinned })));
}
