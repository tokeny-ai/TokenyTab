// Dynamic tool routing: keeps the per-turn tool loadout compact (typically ~30–45 tools instead of
// 74–150+) so we stay well below provider tool-count caps (e.g. OpenAI's 128-tool limit), save
// thousands of schema tokens per turn, and improve tool-selection accuracy on mid-tier / local models.
//
// Strategy:
// 1. Always load core workbench tools + lightweight browser entry tools (navigate / use_tab / snapshot)
//    + find_site_tools + save_site_tool.
// 2. Pre-recall top-K matching enabled site_* tools for the current prompt (plus @-mentioned and
//    recently used / explicitly discovered ones), capped to keep schema count tight.
// 3. Progressively unlock full browser interaction tools once a page session starts (or the prompt
//    asks for page interaction/forms/screenshots), and photopea_* tools when images or editing are involved.
import type { AgentMessage, AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";
import { obj, opt, str } from "./schema";
import { agentToolName } from "../sitetools/store";
import type { SiteTool } from "../sitetools/types";

/** Max site_* schemas exposed to the model simultaneously (well below provider 128-tool limits). */
const MAX_ACTIVE_SITE_TOOLS = 14;
/** Max site_* tools pre-recalled automatically from the latest user prompt. */
const MAX_PRERECALL_SITE_TOOLS = 8;
/** Max site_* tools activated by a single find_site_tools call. */
const MAX_FIND_RESULTS = 8;

const BROWSER_INTENT = /打开网页|访问|浏览|点击|填表|填写|表单|截图|截屏|滚动|下拉|输入|按键|提交|登录|下单|预约|抢票|操作页面|页面上|网站上|browser_/i;
const PHOTOPEA_INTENT = /photopea|修图|p图|\bps\b|画布|海报|封面|图层|裁剪|加字|滤镜|调色|水印|图片编辑|做张图|改图/i;

/** Bidirectional synonym groups so natural Chinese/English queries match site tools reliably. */
const SYNONYM_GROUPS: string[][] = [
	["多模型", "会诊", "圆桌", "对比模型", "对比回答", "各家ai", "网页对话", "ask web chat"],
	["chatgpt", "gpt"],
	["deepseek", "深度求索"],
	["kimi", "月之暗面"],
	["qwen", "千问", "通义", "通义千问"],
	["doubao", "豆包"],
	["perplexity", "pplx"],
	["天气", "气温", "下雨", "穿衣", "空气质量", "台风", "weather", "forecast"],
	["视频", "up主", "番剧", "弹幕", "b站", "bilibili", "youtube", "油管", "抖音"],
	["笔记", "攻略", "测评", "种草", "小红书", "xiaohongshu", "xhs"],
	["问答", "讨论", "知乎", "zhihu", "reddit", "v2ex", "quora"],
	["购物", "商品", "价格", "比价", "多少钱", "买", "京东", "淘宝", "天猫", "拼多多", "亚马逊", "amazon", "什么值得买", "smzdm", "优惠"],
	["图片", "抠图", "去背景", "透明背景", "压缩", "缩放", "转格式", "打码", "马赛克", "头像", "壁纸", "iloveimg", "unsplash", "pexels", "image"],
	["图表", "画图", "柱状图", "折线图", "饼图", "流程图", "思维导图", "架构图", "mermaid", "chart", "二维码", "qrcode"],
	["生图", "画一张", "画一幅", "画个", "绘画", "插画", "文生图", "生成图片", "ai绘画", "ai画图", "出图", "即梦", "jimeng", "通义万相", "万相", "wanx", "seedream", "pollinations", "generate image"],
	["生成视频", "生视频", "文生视频", "视频生成", "ai视频", "做个视频", "做一段视频", "seedance", "generate video"],
	["代码", "开源", "仓库", "项目", "star", "github", "npm", "pypi", "包", "文档", "mdn", "stackoverflow"],
	["论文", "文献", "学术", "arxiv", "scholar", "研究"],
	["电影", "剧集", "影评", "评分", "书评", "图书", "豆瓣", "douban", "imdb", "tmdb"],
	["音乐", "歌曲", "歌词", "歌手", "网易云", "qq音乐", "spotify"],
	["高铁", "火车", "车票", "余票", "机票", "航班", "酒店", "旅游", "景点", "12306", "携程", "去哪儿", "飞猪"],
	["地图", "路线", "导航", "附近", "距离", "高德", "百度地图", "google maps"],
	["翻译", "词典", "英文", "中文", "日语", "translate", "deepl", "dict"],
	["新闻", "热搜", "热点", "头条", "资讯", "微博", "weibo", "hacker news", "hn", "36kr", "虎嗅", "少数派"],
	["股票", "股价", "基金", "汇率", "财报", "大盘", "市值", "a股", "美股", "港股", "雪球", "东方财富", "finance"],
	["快递", "物流", "单号", "菜鸟", "顺丰"],
	["百科", "定义", "是谁", "简介", "维基", "wikipedia", "百度百科"],
	["搜索", "查一下", "搜一下", "找一下", "search", "bing", "google", "duckduckgo", "百度"],
];

/** Compact, low-token directory of enabled site tools placed in the system prompt. */
export function siteToolsDirectory(siteTools: SiteTool[]): string {
	if (siteTools.length === 0) return "";
	const byCat = new Map<string, string[]>();
	for (const t of siteTools) {
		const cat = t.category || "其他";
		const list = byCat.get(cat) ?? [];
		const label = `${t.site}(${t.action})`;
		if (!list.includes(label)) list.push(label);
		byCat.set(cat, list);
	}
	const lines: string[] = [];
	for (const [cat, items] of byCat) {
		const shown = items.length > 14 ? `${items.slice(0, 14).join("、")} 等${items.length}项` : items.join("、");
		lines.push(`- ${cat}：${shown}`);
	}
	return `已启用网站工具目录（共 ${siteTools.length} 个；系统会根据你的问题自动预加载相关工具，如果需要的 site_* 不在当前工具列表里，先调用 find_site_tools 搜索激活即可）：\n${lines.join("\n")}`;
}

/** Extract meaningful search tokens (words + Chinese bigrams/terms + expanded synonyms). */
function tokenizeQuery(raw: string): string[] {
	const text = raw.toLowerCase();
	const tokens = new Set<string>();
	// ASCII words / domains / ids
	for (const m of text.matchAll(/[a-z0-9][a-z0-9._-]{1,}/g)) tokens.add(m[0]);
	// Chinese character runs: whole run + 2-char bigrams for substring matching
	for (const m of text.matchAll(/[\u4e00-\u9fff]{2,}/g)) {
		const run = m[0];
		if (run.length <= 6) tokens.add(run);
		for (let i = 0; i <= run.length - 2; i++) tokens.add(run.slice(i, i + 2));
	}
	// Expand matched synonym groups
	for (const group of SYNONYM_GROUPS) {
		if (group.some((kw) => text.includes(kw))) {
			for (const kw of group) tokens.add(kw);
		}
	}
	return [...tokens];
}

function scoreTool(tool: SiteTool, rawQuery: string, tokens: string[]): number {
	const q = rawQuery.toLowerCase();
	const site = tool.site.toLowerCase();
	const action = tool.action.toLowerCase();
	const cat = (tool.category ?? "").toLowerCase();
	const domain = tool.domain.toLowerCase();
	const desc = tool.description.toLowerCase();
	const example = (tool.example ?? "").toLowerCase();
	const name = agentToolName(tool).toLowerCase();

	let score = 0;
	// Direct site / tool name hit is the strongest signal.
	if (q.includes(name)) score += 100;
	if (site.length >= 2 && q.includes(site)) score += 45;
	if (domain && q.includes(domain.replace(/^www\./, ""))) score += 40;
	if (action.length >= 2 && q.includes(action)) score += 22;

	const hay = `${site} ${action} ${cat} ${domain} ${desc} ${example}`;
	for (const tok of tokens) {
		if (tok.length < 2) continue;
		if (site.includes(tok)) score += 12;
		else if (action.includes(tok) || cat.includes(tok)) score += 8;
		else if (domain.includes(tok)) score += 7;
		else if (hay.includes(tok)) score += 3;
	}
	return score;
}

export function rankSiteTools(siteTools: SiteTool[], query: string, limit: number): SiteTool[] {
	const trimmed = query.trim();
	if (!trimmed) return [];
	const tokens = tokenizeQuery(trimmed);
	return siteTools
		.map((tool) => ({ tool, score: scoreTool(tool, trimmed, tokens) }))
		.filter((x) => x.score >= 6)
		.sort((a, b) => b.score - a.score || (b.tool.defaultOn ? 1 : 0) - (a.tool.defaultOn ? 1 : 0))
		.slice(0, limit)
		.map((x) => x.tool);
}

function extractTextFromMessage(m: AgentMessage): string {
	if (m.role !== "user") return "";
	if (typeof m.content === "string") return m.content;
	return m.content
		.filter((b): b is { type: "text"; text: string } => b.type === "text")
		.map((b) => b.text)
		.join("\n");
}

function messageHasImage(m: AgentMessage): boolean {
	if (m.role === "user" && Array.isArray(m.content)) return m.content.some((b) => b.type === "image");
	if (m.role === "toolResult") return m.content.some((b) => b.type === "image");
	return false;
}

export interface ToolRouterInput {
	core: AgentTool<any, any>[];
	browserEntry: AgentTool<any, any>[];
	browserFull: AgentTool<any, any>[];
	photopea: AgentTool<any, any>[];
	saveSiteTool: AgentTool<any, any>;
	siteTools: SiteTool[];
	makeSiteTool: (tool: SiteTool) => AgentTool<any, any>;
}

export interface ToolRouter {
	/** Compute the active tool list for the current transcript state. */
	selectTools(messages: AgentMessage[]): AgentTool<any, any>[];
	/** Unlock full browser_* interaction tools (called when a browser session opens). */
	markBrowserActive(): void;
	/** Unlock photopea_* tools (called when image editing starts). */
	markPhotopeaActive(): void;
	/** True when any newly activated tools should be synced before the next turn. */
	consumeDirty(): boolean;
}

export function createToolRouter(input: ToolRouterInput): ToolRouter {
	const siteToolCache = new Map<string, AgentTool<any, any>>();
	const getSiteAgentTool = (tool: SiteTool): AgentTool<any, any> => {
		let cached = siteToolCache.get(tool.id);
		if (!cached) {
			cached = input.makeSiteTool(tool);
			siteToolCache.set(tool.id, cached);
		}
		return cached;
	};

	const byAgentName = new Map<string, SiteTool>();
	for (const t of input.siteTools) byAgentName.set(agentToolName(t), t);

	/** Recently activated site tool ids (via find_site_tools), newest at the end. */
	const discoveredIds: string[] = [];
	let browserActive = false;
	let photopeaActive = false;
	let dirty = false;

	const findTool: AgentTool<any, any> = {
		name: "find_site_tools",
		label: "查找网站工具",
		description:
			"按关键词、网站名或用途搜索已启用的网站工具（site_*）并立即加载到你的可用工具列表中。当系统目录里有相关网站工具、但当前工具列表里还没有对应的 site_* 时调用；传 query='all' 可列出全部分类。",
		parameters: obj({
			query: str({ description: "搜索关键词，如「天气」「京东 比价」「B站 视频」「图片 抠图」「all」" }),
			category: opt(str({ description: "可选：按分类筛选，如「购物」「影音」「开发」" })),
		}),
		execute: async (_id, p: { query: string; category?: string }): Promise<AgentToolResult<Record<string, unknown>>> => {
			const pool = p.category
				? input.siteTools.filter((t) => (t.category ?? "").toLowerCase().includes(p.category!.toLowerCase()))
				: input.siteTools;
			if (!pool.length) {
				return { content: [{ type: "text", text: `没有找到分类「${p.category}」下的已启用网站工具。` }], details: {} };
			}
			const q = p.query.trim();
			if (!q || q.toLowerCase() === "all" || q === "全部") {
				return {
					content: [
						{
							type: "text",
							text: `${siteToolsDirectory(pool)}\n\n请用具体关键词（如网站名或动作）再次调用 find_site_tools 激活所需工具。`,
						},
					],
					details: {},
				};
			}
			const matched = rankSiteTools(pool, q, MAX_FIND_RESULTS);
			if (matched.length === 0) {
				return {
					content: [
						{
							type: "text",
							text: `没有找到匹配「${q}」的已启用网站工具。你可以换关键词重试，或改用 browser_navigate / fetch_url 直接访问网页。\n\n${siteToolsDirectory(input.siteTools)}`,
						},
					],
					details: {},
				};
			}
			for (const tool of matched) {
				const idx = discoveredIds.indexOf(tool.id);
				if (idx >= 0) discoveredIds.splice(idx, 1);
				discoveredIds.push(tool.id);
			}
			while (discoveredIds.length > MAX_ACTIVE_SITE_TOOLS) discoveredIds.shift();
			dirty = true;
			const lines = matched.map((t) => {
				const params = t.params.length
					? t.params.map((pr) => `${pr.name}${pr.required ? "*" : ""}(${pr.description})`).join("，")
					: "无参数";
				return `- ${agentToolName(t)}「${t.site} · ${t.action}」：${t.description}｜参数：${params}`;
			});
			return {
				content: [{ type: "text", text: `已激活以下 ${matched.length} 个网站工具，下一步可直接调用：\n${lines.join("\n")}` }],
				details: {},
			};
		},
	};

	const selectTools = (messages: AgentMessage[]): AgentTool<any, any>[] => {
		const latestUserMsg = [...messages].reverse().find((m) => m.role === "user");
		const latestUserText = latestUserMsg ? extractTextFromMessage(latestUserMsg) : "";

		// Inspect transcript history for previously called tools and images.
		const usedSiteTools: SiteTool[] = [];
		const usedSet = new Set<string>();
		let hasImages = false;
		for (const m of messages) {
			if (!hasImages && messageHasImage(m)) hasImages = true;
			if (m.role === "assistant") {
				for (const b of m.content) {
					if (b.type !== "toolCall") continue;
					if (b.name.startsWith("browser_") || b.name === "get_form_profile") browserActive = true;
					if (b.name.startsWith("photopea_")) photopeaActive = true;
					const st = byAgentName.get(b.name);
					if (st && !usedSet.has(st.id)) {
						usedSet.add(st.id);
						usedSiteTools.push(st);
					}
				}
			}
		}

		if (BROWSER_INTENT.test(latestUserText)) browserActive = true;
		if (hasImages || PHOTOPEA_INTENT.test(latestUserText)) photopeaActive = true;

		// Build prioritized active site tools (deduped, bounded by MAX_ACTIVE_SITE_TOOLS).
		const picked: SiteTool[] = [];
		const pickedIds = new Set<string>();
		const addSite = (t: SiteTool | undefined) => {
			if (!t || pickedIds.has(t.id) || picked.length >= MAX_ACTIVE_SITE_TOOLS) return;
			pickedIds.add(t.id);
			picked.push(t);
		};

		// 1. Explicitly @-referenced or named site_* tools in the latest user prompt (<引用> or text).
		for (const m of latestUserText.matchAll(/\bsite_[a-zA-Z0-9_-]+\b/g)) {
			addSite(byAgentName.get(m[0]));
		}

		// 2. Tools explicitly activated by find_site_tools (most recent first).
		for (let i = discoveredIds.length - 1; i >= 0; i--) {
			addSite(input.siteTools.find((t) => t.id === discoveredIds[i]));
		}

		// 3. Top-K intent-matched site tools for the latest user message.
		if (latestUserText) {
			for (const t of rankSiteTools(input.siteTools, latestUserText, MAX_PRERECALL_SITE_TOOLS)) {
				addSite(t);
			}
		}

		// 4. Site tools already used earlier in this conversation (for natural follow-ups).
		for (let i = usedSiteTools.length - 1; i >= 0; i--) {
			addSite(usedSiteTools[i]);
		}

		// 5. If the user has very few enabled site tools (<= 10), just include all of them with zero overhead.
		if (input.siteTools.length <= 10) {
			for (const t of input.siteTools) addSite(t);
		}

		return [
			...input.core,
			...(input.siteTools.length > 0 ? [findTool] : []),
			input.saveSiteTool,
			...input.browserEntry,
			...(browserActive ? input.browserFull : []),
			...(photopeaActive ? input.photopea : []),
			...picked.map(getSiteAgentTool),
		];
	};

	return {
		selectTools,
		markBrowserActive() {
			if (!browserActive) {
				browserActive = true;
				dirty = true;
			}
		},
		markPhotopeaActive() {
			if (!photopeaActive) {
				photopeaActive = true;
				dirty = true;
			}
		},
		consumeDirty() {
			const was = dirty;
			dirty = false;
			return was;
		},
	};
}
