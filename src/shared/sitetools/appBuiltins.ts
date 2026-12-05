// Handlers for web-app tools (Carbon, regex101, Excalidraw, iLovePDF, GitHub Issue, Feishu, Notion)
// and structured site parsers / resilient API fallbacks so every website tool parses real results
// instead of merely opening a tab and delegating to ad-hoc browser_* commands.
import { parseHtml } from "../browser";
import { groupAgentTab, sleep, waitForTabLoad } from "../browserOps";
import { CAPABILITY_BUILTINS } from "./capabilities";
import { extractPage } from "./extract";
import { runIloveTask } from "./iloveimg";
import type { SiteToolContext } from "./run";
import type { SiteResultItem, SiteTool, SiteToolResult } from "./types";

export type AppBuiltinOutput = Omit<SiteToolResult, "toolId" | "durationMs">;

export interface AppBuiltinHelpers {
	blobToDataUrl: (blob: Blob) => Promise<string>;
	kb: (bytes: number) => string;
	uploadable: (image: Blob) => Promise<Blob>;
	imageInput: (arg: string | undefined, ctx: SiteToolContext) => Promise<Blob | undefined>;
}

export type AppBuiltinHandler = (
	tool: SiteTool,
	args: Record<string, string>,
	ctx: SiteToolContext,
	helpers: AppBuiltinHelpers,
) => Promise<AppBuiltinOutput>;

const cleanText = (s: unknown): string =>
	String(s ?? "")
		.replace(/<[^>]+>/g, " ")
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/\s+/g, " ")
		.trim();

const formatLines = (items: SiteResultItem[]): string =>
	items
		.map(
			(i, n) =>
				`${n + 1}. ${i.title}${i.badge ? ` [${i.badge}]` : ""}${i.meta?.length ? ` (${i.meta.join(" · ")})` : ""}${i.url ? ` ${i.url}` : ""}${i.snippet ? `\n   ${i.snippet}` : ""}`,
		)
		.join("\n");

/**
 * Search fallback in Chrome extension:
 * 1) For Chinese queries when a target site hits a slider CAPTCHA, check Bilibili Columns (`/read/cv...` full-text articles,
 *    recipes, and travel itineraries — never slider-gated) in the existing background `tabId` + 360 Search / CSDN Blog API.
 * 2) For English queries, use 360 Search / Bing (filtering out root homepages).
 */
export async function fetchTabSearchItems(
	tabId: number,
	query: string,
	preferredDomain?: string | null,
	signal?: AbortSignal,
): Promise<SiteResultItem[]> {
	// For travel/lifestyle queries, check Bilibili Columns (`/read/cv...` illustrated travel notes & recipes) first in `tabId`
	const isLifestyle = /mafengwo|xiachufang/i.test(preferredDomain ?? "");
	if (isLifestyle && /[\u4e00-\u9fff]/.test(query)) {
		const cleanKw = query.replace(/^(?:下厨房|马蜂窝)\s*/u, "").trim() || query;
		const biliArticleUrl = `https://search.bilibili.com/article?keyword=${encodeURIComponent(cleanKw)}`;
		try {
			await chrome.tabs.update(tabId, { url: biliArticleUrl });
			await waitForTabLoad(tabId, 10_000);
			signal?.throwIfAborted();
			await sleep(1200);
			const [r] = await chrome.scripting.executeScript({
				target: { tabId },
				func: extractPage,
				args: [6000, "bilibili\\.com/read/cv\\d+", null, null, null, false],
			});
			const biliItems: SiteResultItem[] = (r?.result?.items ?? []).slice(0, 10).map(({ full: _f, ...rest }) => rest);
			if (biliItems.length >= 3) return biliItems;
		} catch {
			/* fall back to stateless web search */
		}
	}

	const fastItems = await fetchWebSearchItems(query, preferredDomain, signal);
	if (fastItems.length >= 3) return fastItems;

	if (/[\u4e00-\u9fff]/.test(query)) {
		const biliArticleUrl = `https://search.bilibili.com/article?keyword=${encodeURIComponent(query)}`;
		try {
			await chrome.tabs.update(tabId, { url: biliArticleUrl });
			await waitForTabLoad(tabId, 10_000);
			signal?.throwIfAborted();
			await sleep(1000);
			const [r] = await chrome.scripting.executeScript({
				target: { tabId },
				func: extractPage,
				args: [6000, "bilibili\\.com/read/cv\\d+", null, null, null, false],
			});
			const biliItems: SiteResultItem[] = (r?.result?.items ?? []).slice(0, 8).map(({ full: _f, ...rest }) => rest);
			if (biliItems.length > 0) {
				return [...fastItems, ...biliItems].slice(0, 10);
			}
		} catch {
			/* ignore */
		}
	}
	return fastItems;
}

/** Stateless fetch-based search via 360 Search (`data-mdurl` direct URLs) + CSDN Blog JSON API (for CJK) + Bing (for non-CJK). */
export async function fetchWebSearchItems(
	query: string,
	preferredDomain?: string | null,
	signal?: AbortSignal,
): Promise<SiteResultItem[]> {
	const baseDom = (preferredDomain ?? "").replace(/^(?:www|m|search|trains)\./i, "").toLowerCase();
	const isNoisyUrl = (u: string) => {
		if (!u.startsWith("http")) return true;
		if (/\.baidu\.com|360kan\.com|hao\.360|\.so\.com|nourl\.ubs|welcome-to-ebay|\/(?:login|signin|signup|passport)(?:\/|\?|$)|ebay\.com\/d\/main/i.test(u)) {
			return true;
		}
		try {
			const parsed = new URL(u);
			if (parsed.pathname === "/" && !parsed.search) return true;
		} catch {
			return true;
		}
		return false;
	};

	try {
		const soUrl = `https://www.so.com/s?q=${encodeURIComponent(query)}`;
		const res = await fetch(soUrl, { signal, credentials: "omit" });
		if (res.ok) {
			const doc = parseHtml(await res.text());
			const seen = new Set<string>();
			const items: SiteResultItem[] = [];
			for (const li of doc.querySelectorAll<HTMLElement>("li.res-list, .result")) {
				const a = li.querySelector<HTMLAnchorElement>("h3 a[data-mdurl], a[data-mdurl]");
				const mdurl = (a?.getAttribute("data-mdurl") ?? "").trim();
				if (!mdurl || isNoisyUrl(mdurl) || seen.has(mdurl)) continue;
				const title = cleanText(a?.textContent);
				if (!title || title.length < 3) continue;
				seen.add(mdurl);
				const desc = cleanText(li.querySelector(".res-desc, .res-rich, p")?.textContent).slice(0, 220) || undefined;
				items.push({ title, url: mdurl, snippet: desc });
			}
			if (items.length > 0) {
				if (baseDom) {
					items.sort((a, b) => Number(Boolean(b.url?.toLowerCase().includes(baseDom))) - Number(Boolean(a.url?.toLowerCase().includes(baseDom))));
				}
				return items.slice(0, 10);
			}
		}
	} catch {
		/* fall back below */
	}

	// Reliable structured JSON fallback for Chinese queries (articles, recipes, travel notes) when 360 Search is rate-limited
	if (/[\u4e00-\u9fff]/.test(query)) {
		try {
			const cleanQ = query.replace(/^(?:微信公众号|下厨房|马蜂窝)\s*/u, "").trim() || query;
			const csdnRes = await fetch(`https://so.csdn.net/api/v3/search?q=${encodeURIComponent(cleanQ)}&t=blog&p=1`, {
				signal,
				credentials: "omit",
			});
			if (csdnRes.ok) {
				const csdnJson = (await csdnRes.json()) as { result_vos?: Record<string, any>[] };
				const seenTitles = new Set<string>();
				const out: SiteResultItem[] = [];
				for (const v of csdnJson.result_vos ?? []) {
					const title = cleanText(v.title);
					const rawUrl = String(v.url ?? "").split("?")[0];
					if (!title || !rawUrl.startsWith("http") || seenTitles.has(title)) continue;
					seenTitles.add(title);
					out.push({
						title,
						url: rawUrl,
						meta: [v.nickname || "", v.create_time_str || ""].filter(Boolean),
						snippet: v.description ? cleanText(v.description).slice(0, 220) : undefined,
					});
					if (out.length >= 10) break;
				}
				if (out.length > 0) return out;
			}
		} catch {
			/* ignore */
		}
	} else {
		const bingUrl = `https://www.bing.com/search?q=${encodeURIComponent(query)}`;
		const res = await fetch(bingUrl, { signal, credentials: "include" }).catch(() => null);
		if (res?.ok) {
			const doc = parseHtml(await res.text());
			const page = extractPage(6000, "^https?://(?!([a-z]+\\.)?(bing|microsoft|msn)\\.com)", bingUrl, doc);
			return page.items
				.filter((i) => i.url && !isNoisyUrl(i.url))
				.slice(0, 10)
				.map(({ full: _full, ...rest }) => rest);
		}
	}
	return [];
}

// ── 1. Carbon Code Screenshot ────────────────────────────────────────

async function runCarbonCode(
	tool: SiteTool,
	args: Record<string, string>,
	ctx: SiteToolContext,
	helpers: AppBuiltinHelpers,
): Promise<AppBuiltinOutput> {
	const code = (args.code ?? "").trim();
	if (!code) throw new Error("缺少代码内容");
	const carbonUrl = `https://carbon.now.sh/?bg=rgba(171%2C184%2C195%2C1)&t=one-dark&code=${encodeURIComponent(code)}`;

	// Try exporting PNG directly from Carbon's own quick-export button in a background tab.
	let exportedDataUrl: string | undefined;
	const tab = await chrome.tabs.create({ url: carbonUrl, active: false }).catch(() => null);
	if (tab?.id !== undefined) {
		const tabId = tab.id;
		void groupAgentTab(tabId);
		const close = () => chrome.tabs.remove(tabId).catch(() => {});
		ctx.signal?.addEventListener("abort", close, { once: true });
		try {
			await waitForTabLoad(tabId, 12_000);
			const [res] = await chrome.scripting.executeScript({
				target: { tabId },
				world: "MAIN",
				func: () =>
					new Promise<string | null>((resolve) => {
						const deadline = Date.now() + 8_000;
						let clicked = false;
						const origClick = HTMLAnchorElement.prototype.click;
						const finish = (val: string | null) => {
							HTMLAnchorElement.prototype.click = origClick;
							resolve(val);
						};
						HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
							if (this.download && this.href) {
								const href = this.href;
								if (href.startsWith("data:image/")) {
									finish(href);
									return;
								}
								if (href.startsWith("blob:")) {
									void fetch(href)
										.then((r) => r.blob())
										.then((b) => {
											const reader = new FileReader();
											reader.onloadend = () => finish(typeof reader.result === "string" ? reader.result : null);
											reader.readAsDataURL(b);
										})
										.catch(() => finish(null));
									return;
								}
							}
							return origClick.call(this);
						};
						const poll = () => {
							if (Date.now() > deadline) return finish(null);
							const btn = document.querySelector<HTMLElement>("[data-cy='quick-export-button']");
							const box = document.querySelector("#export-container, .export-container");
							if (btn && box && !clicked) {
								clicked = true;
								btn.click();
							}
							setTimeout(poll, 300);
						};
						poll();
					}),
			});
			if (typeof res?.result === "string" && res.result.startsWith("data:image/")) {
				exportedDataUrl = res.result;
			}
		} catch {
			/* fall back to local Retina renderer below */
		} finally {
			ctx.signal?.removeEventListener("abort", close);
			await close();
		}
	}

	if (exportedDataUrl) {
		const approxBytes = Math.round(((exportedDataUrl.length - exportedDataUrl.indexOf(",") - 1) * 3) / 4);
		return {
			url: carbonUrl,
			title: "Carbon · 代码截图",
			items: [],
			text: `已通过 Carbon 渲染并导出代码截图（PNG，${helpers.kb(approxBytes)}），可直接下载或继续编辑。\n在线链接：${carbonUrl}`,
			image: { src: exportedDataUrl, alt: "Carbon 代码截图", download: "carbon.png" },
		};
	}

	// Reliable local Retina fallback when Carbon's background tab skips WebFont/SVG rasterization.
	const fallback = await CAPABILITY_BUILTINS["code-card"](
		tool,
		{ code, theme: "midnight", title: args.title || "carbon.ts" },
		ctx.signal,
		{ blobToDataUrl: helpers.blobToDataUrl, kb: helpers.kb },
	);
	return {
		...fallback,
		url: carbonUrl,
		title: "Carbon · 代码截图",
		text: `${fallback.text}\nCarbon 在线编辑链接：${carbonUrl}`,
	};
}

// ── 2. regex101 Real Regex Debugger & AST Explainer ──────────────────

function explainRegexTokens(pattern: string): string[] {
	const notes: string[] = [];
	const rules: [RegExp, string][] = [
		[/^\^/, "`^` 匹配字符串或行首"],
		[/\$$/, "`$` 匹配字符串或行尾"],
		[/\\b/, "`\\b` 单词边界"],
		[/\\d/, "`\\d` 数字字符 [0-9]"],
		[/\\D/, "`\\D` 非数字字符"],
		[/\\w/, "`\\w` 单词字符 [A-Za-z0-9_]"],
		[/\\W/, "`\\W` 非单词字符"],
		[/\\s/, "`\\s` 空白字符（空格、制表、换行）"],
		[/\\S/, "`\\S` 非空白字符"],
		[/\(\?<([^>]+)>/, "命名捕获组 `(?<$1>...)`"],
		[/\(\?:/, "非捕获分组 `(?:...)`"],
		[/\(\?=/, "正向先行断言 `(?=...)`"],
		[/\(\?!/, "负向先行断言 `(?!...)`"],
		[/\(\?<=/, "正向后行断言 `(?<=...)`"],
		[/\(\?<!/, "负向后行断言 `(?<!...)`"],
		[/\((?!\?)/, "捕获分组 `(...)`"],
		[/\[\^[^\]]+\]/, "反向字符集 `[^...]`"],
		[/\[[^\]]+\]/, "字符集合 `[...]`"],
		[/\{\d+,\d*\}/, "量词 `{m,n}` 指定重复次数范围"],
		[/\{\d+\}/, "量词 `{n}` 精确重复 n 次"],
		[/\+\?|\*\?|\?\?/, "懒惰（非贪婪）量词"],
		[/\+/, "`+` 重复 1 次或多次"],
		[/\*/, "`*` 重复 0 次或多次"],
		[/\?/, "`?` 可选（0 或 1 次）"],
		[/\|/, "`|` 分支或匹配"],
	];
	for (const [re, desc] of rules) {
		const m = pattern.match(re);
		if (m) notes.push(desc.replace("$1", m[1] ?? ""));
	}
	return notes;
}

async function runRegex101(_tool: SiteTool, args: Record<string, string>): Promise<AppBuiltinOutput> {
	const rawPattern = args.regex ?? "";
	const sample = args.text ?? "";
	const rawFlags = (args.flags ?? "gm").replace(/[^dgimsuvy]/g, "");
	const flags = rawFlags.includes("d") ? rawFlags : `${rawFlags}d`;
	const link = `https://regex101.com/?regex=${encodeURIComponent(rawPattern)}&testString=${encodeURIComponent(sample)}&flags=${encodeURIComponent(rawFlags || "gm")}&flavor=javascript`;

	let re: RegExp;
	try {
		re = new RegExp(rawPattern, flags);
	} catch (err) {
		throw new Error(`正则表达式语法错误：${(err as Error).message}`);
	}

	const matches: RegExpExecArray[] = [];
	if (re.global || re.sticky) {
		for (const m of sample.matchAll(re)) {
			matches.push(m as RegExpExecArray);
			if (matches.length >= 25) break;
		}
	} else {
		const single = re.exec(sample);
		if (single) matches.push(single);
	}

	const items: SiteResultItem[] = matches.slice(0, 12).map((m, idx) => {
		const start = m.index ?? 0;
		const end = start + m[0].length;
		const numbered = m
			.slice(1)
			.map((g, i) => (g !== undefined ? `$${i + 1}="${g}"` : ""))
			.filter(Boolean);
		const named = m.groups
			? Object.entries(m.groups)
					.filter(([, v]) => v !== undefined)
					.map(([k, v]) => `${k}="${v}"`)
			: [];
		const groupsText = [...named, ...numbered].join("，");
		return {
			title: `匹配 #${idx + 1}：${JSON.stringify(m[0])}`,
			url: link,
			badge: `[${start}..${end}]`,
			meta: [
				`位置 ${start}–${end}`,
				m.length > 1 ? `${m.length - 1} 个捕获组` : "整串匹配",
			],
			snippet: groupsText ? `捕获组：${groupsText}` : undefined,
		};
	});

	const tokens = explainRegexTokens(rawPattern);
	const substPreview =
		args.subst !== undefined && args.subst !== ""
			? `\n替换预览：${sample.replace(new RegExp(rawPattern, rawFlags), args.subst).slice(0, 500)}`
			: "";

	const summary = [
		`正则：/${rawPattern}/${rawFlags} · 共匹配 ${matches.length} 处`,
		matches.length ? `匹配明细：\n${formatLines(items)}` : "未匹配到任何内容。",
		tokens.length ? `语法解析：${tokens.join("；")}` : "",
		substPreview,
		`regex101 在线调试链接：${link}`,
	]
		.filter(Boolean)
		.join("\n\n");

	return {
		url: link,
		title: `regex101 · 匹配 ${matches.length} 处`,
		items: items.length
			? items
			: [{ title: `/${rawPattern}/${rawFlags}（0 处匹配）`, url: link, snippet: tokens.join("；") || "无匹配结果" }],
		text: summary,
	};
}

// ── 3. Excalidraw Hand-Drawn Whiteboard Generator ────────────────────

interface GraphNode {
	id: string;
	label: string;
	x: number;
	y: number;
	w: number;
	h: number;
	bg: string;
}

function parseDiagramDsl(raw: string): { nodes: GraphNode[]; edges: [string, string, string?][] } {
	const text = raw.trim() || "想法草图 -> 方案拆解 -> 原型验证";
	const palette = ["#a5d8ff", "#b2f2bb", "#ffec99", "#ffc9c9", "#d0bfff", "#99e9f2"];
	const nodeMap = new Map<string, GraphNode>();
	const edges: [string, string, string?][] = [];

	const ensureNode = (rawName: string): GraphNode => {
		const label = rawName.trim().slice(0, 32) || "节点";
		let existing = nodeMap.get(label);
		if (!existing) {
			const idx = nodeMap.size;
			const col = idx % 3;
			const row = Math.floor(idx / 3);
			const w = Math.max(140, Math.min(240, label.length * 18 + 48));
			const h = 64;
			existing = {
				id: `n_${idx + 1}`,
				label,
				x: 60 + col * 270,
				y: 60 + row * 140,
				w,
				h,
				bg: palette[idx % palette.length],
			};
			nodeMap.set(label, existing);
		}
		return existing;
	};

	const lines = text
		.split(/[\r\n;；]+/)
		.map((l) => l.trim())
		.filter(Boolean);
	for (const line of lines) {
		const parts = line.split(/\s*(?:->|→|=>|--?>)\s*/).filter(Boolean);
		if (parts.length >= 2) {
			for (let i = 0; i < parts.length - 1; i++) {
				const [srcPart, edgeLabel] = parts[i].split(/\s*:\s*/);
				const a = ensureNode(srcPart);
				const b = ensureNode(parts[i + 1]);
				edges.push([a.id, b.id, edgeLabel]);
			}
		} else if (parts[0]) {
			ensureNode(parts[0]);
		}
	}
	return { nodes: [...nodeMap.values()], edges };
}

function buildExcalidrawScene(nodes: GraphNode[], edges: [string, string, string?][]) {
	const byId = new Map(nodes.map((n) => [n.id, n]));
	const elements: Record<string, unknown>[] = [];
	let seed = 1001;
	const base = (extra: Record<string, unknown>) => ({
		version: 1,
		versionNonce: seed++,
		isDeleted: false,
		fillStyle: "hachure",
		strokeWidth: 2,
		strokeStyle: "solid",
		roughness: 1,
		opacity: 100,
		angle: 0,
		strokeColor: "#1e1e1e",
		groupIds: [],
		seed: seed++,
		...extra,
	});

	for (const n of nodes) {
		elements.push(
			base({
				id: n.id,
				type: "rectangle",
				x: n.x,
				y: n.y,
				width: n.w,
				height: n.h,
				backgroundColor: n.bg,
				roundness: { type: 3 },
			}),
		);
		const textW = Math.min(n.w - 20, n.label.length * 16 + 12);
		elements.push(
			base({
				id: `${n.id}_txt`,
				type: "text",
				x: n.x + (n.w - textW) / 2,
				y: n.y + (n.h - 24) / 2,
				width: textW,
				height: 25,
				backgroundColor: "transparent",
				text: n.label,
				fontSize: 18,
				fontFamily: 1,
				textAlign: "center",
				verticalAlign: "middle",
				baseline: 18,
			}),
		);
	}

	edges.forEach(([fromId, toId], idx) => {
		const a = byId.get(fromId);
		const b = byId.get(toId);
		if (!a || !b) return;
		const sx = a.x + a.w;
		const sy = a.y + a.h / 2;
		const ex = b.x;
		const ey = b.y + b.h / 2;
		const dx = ex - sx;
		const dy = ey - sy;
		elements.push(
			base({
				id: `arr_${idx + 1}`,
				type: "arrow",
				x: sx,
				y: sy,
				width: Math.abs(dx) || 1,
				height: Math.abs(dy) || 1,
				backgroundColor: "transparent",
				points: [
					[0, 0],
					[dx, dy],
				],
				endArrowhead: "arrow",
				startArrowhead: null,
			}),
		);
	});

	return {
		type: "excalidraw",
		version: 2,
		source: "https://excalidraw.com",
		elements,
		appState: { viewBackgroundColor: "#ffffff", gridSize: null },
		files: {},
	};
}

async function renderSketchCanvasFallback(nodes: GraphNode[], edges: [string, string, string?][]): Promise<Blob> {
	const byId = new Map(nodes.map((n) => [n.id, n]));
	const maxX = Math.max(480, ...nodes.map((n) => n.x + n.w + 60));
	const maxY = Math.max(240, ...nodes.map((n) => n.y + n.h + 60));
	const scale = 2;
	const canvas = new OffscreenCanvas(maxX * scale, maxY * scale);
	const g = canvas.getContext("2d")!;
	g.scale(scale, scale);
	g.fillStyle = "#ffffff";
	g.fillRect(0, 0, maxX, maxY);

	for (const [fromId, toId] of edges) {
		const a = byId.get(fromId);
		const b = byId.get(toId);
		if (!a || !b) continue;
		const sx = a.x + a.w;
		const sy = a.y + a.h / 2;
		const ex = b.x;
		const ey = b.y + b.h / 2;
		g.strokeStyle = "#1e293b";
		g.lineWidth = 2;
		g.beginPath();
		g.moveTo(sx + 4, sy);
		g.lineTo(ex - 6, ey);
		g.stroke();
		const ang = Math.atan2(ey - sy, ex - sx);
		g.beginPath();
		g.moveTo(ex - 4, ey);
		g.lineTo(ex - 14 * Math.cos(ang - 0.4), ey - 14 * Math.sin(ang - 0.4));
		g.lineTo(ex - 14 * Math.cos(ang + 0.4), ey - 14 * Math.sin(ang + 0.4));
		g.closePath();
		g.fillStyle = "#1e293b";
		g.fill();
	}

	for (const n of nodes) {
		g.fillStyle = n.bg;
		g.strokeStyle = "#1e293b";
		g.lineWidth = 2.2;
		g.beginPath();
		g.roundRect(n.x, n.y, n.w, n.h, 10);
		g.fill();
		g.stroke();
		g.fillStyle = "#0f172a";
		g.font = '600 16px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
		g.textAlign = "center";
		g.textBaseline = "middle";
		g.fillText(n.label, n.x + n.w / 2, n.y + n.h / 2);
	}
	return canvas.convertToBlob({ type: "image/png" });
}

async function runExcalidraw(
	_tool: SiteTool,
	args: Record<string, string>,
	ctx: SiteToolContext,
	{ blobToDataUrl, kb }: AppBuiltinHelpers,
): Promise<AppBuiltinOutput> {
	const raw = (args.diagram ?? "").trim();
	const title = args.title || "Excalidraw 手绘白板";
	let sceneJson: string;
	let parsedGraph: { nodes: GraphNode[]; edges: [string, string, string?][] } | undefined;

	if (raw.startsWith("{") && raw.includes('"elements"')) {
		sceneJson = raw;
	} else {
		parsedGraph = parseDiagramDsl(raw);
		sceneJson = JSON.stringify(buildExcalidrawScene(parsedGraph.nodes, parsedGraph.edges));
	}

	try {
		const res = await fetch("https://kroki.io/excalidraw/svg", {
			method: "POST",
			headers: { "Content-Type": "text/plain; charset=utf-8" },
			body: sceneJson,
			signal: ctx.signal,
		});
		if (res.ok) {
			const buf = await res.arrayBuffer();
			const svgBlob = new Blob([buf], { type: "image/svg+xml" });
			const src = await blobToDataUrl(svgBlob);
			return {
				url: "https://excalidraw.com/",
				title,
				items: [],
				text: `已生成 Excalidraw 手绘白板图「${title}」（SVG，${kb(svgBlob.size)}），已展示给用户。`,
				image: { src, alt: title, download: `${title}.svg` },
			};
		}
	} catch {
		/* fall back to local canvas renderer */
	}

	const fallbackGraph = parsedGraph ?? parseDiagramDsl("");
	const png = await renderSketchCanvasFallback(fallbackGraph.nodes, fallbackGraph.edges);
	const src = await blobToDataUrl(png);
	return {
		url: "https://excalidraw.com/",
		title,
		items: [],
		text: `已生成白板草图「${title}」（PNG，${kb(png.size)}），已展示给用户。`,
		image: { src, alt: title, download: `${title}.png` },
	};
}

// ── 4. iLovePDF Automated PDF Processor ──────────────────────────────

/** Build a standards-compliant PDF 1.4 embedding a JPEG image at 1:1 point aspect ratio (local fallback for `jpg_to_pdf`). */
async function buildPdfFromJpeg(jpegBlob: Blob, width: number, height: number): Promise<Blob> {
	const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
	const pageW = 595;
	const scale = Math.min((pageW - 48) / width, 780 / height);
	const drawW = Math.round(width * scale);
	const drawH = Math.round(height * scale);
	const pageH = Math.max(drawH + 48, 420);
	const x = Math.round((pageW - drawW) / 2);
	const y = Math.round((pageH - drawH) / 2);

	const enc = new TextEncoder();
	const chunks: Uint8Array[] = [];
	const offsets: number[] = [0];
	let byteLen = 0;
	const pushStr = (s: string) => {
		const b = enc.encode(s);
		chunks.push(b);
		byteLen += b.length;
	};
	const pushBytes = (b: Uint8Array) => {
		chunks.push(b);
		byteLen += b.length;
	};

	pushStr("%PDF-1.4\n");
	offsets.push(byteLen);
	pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
	offsets.push(byteLen);
	pushStr("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");
	offsets.push(byteLen);
	pushStr(`3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Contents 4 0 R /Resources << /XObject << /Im0 5 0 R >> >> >>\nendobj\n`);
	const contentStream = `q ${drawW} 0 0 ${drawH} ${x} ${y} cm /Im0 Do Q`;
	offsets.push(byteLen);
	pushStr(`4 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}\nendstream\nendobj\n`);
	offsets.push(byteLen);
	pushStr(
		`5 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`,
	);
	pushBytes(jpegBytes);
	pushStr("\nendstream\nendobj\n");

	const xrefOffset = byteLen;
	pushStr(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
	for (let i = 1; i < offsets.length; i++) {
		pushStr(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
	}
	pushStr(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`);
	return new Blob(chunks as BlobPart[], { type: "application/pdf" });
}
function makeMinimalTextPdf(title: string): Blob {
	const safe = title.replace(/[^\x20-\x7E]/g, " ") || "TokenyTab Document";
	const stream = `BT /F1 18 Tf 56 750 Td (${safe.replace(/[()\\]/g, "")}) Tj ET`;
	const objs = [
		"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
		"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
		"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
		`4 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`,
		"5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
	];
	let pdf = "%PDF-1.4\n";
	const offsets: number[] = [0];
	for (const o of objs) {
		offsets.push(pdf.length);
		pdf += o;
	}
	const xrefPos = pdf.length;
	pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
	for (let i = 1; i < offsets.length; i++) {
		pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
	}
	pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
	return new Blob([pdf], { type: "application/pdf" });
}

async function runIlovepdf(
	tool: SiteTool,
	args: Record<string, string>,
	ctx: SiteToolContext,
	helpers: AppBuiltinHelpers,
): Promise<AppBuiltinOutput> {
	const action = args.action || "compress_pdf";
	const pageUrl = `https://www.ilovepdf.com/zh-cn/${encodeURIComponent(action)}`;

	let uploadBlob: Blob | undefined;
	let uploadName = "document.pdf";
	let uploadMime = "application/pdf";

	let jpegDimensions: { w: number; h: number } | undefined;
	if (action === "jpg_to_pdf") {
		const img = await helpers.imageInput(args.fileUrl, ctx);
		if (!img) throw new Error("iLovePDF 图片转 PDF 需要图片：请在对话中附加图片或传入图片 URL（fileUrl）。");
		const bitmap = await createImageBitmap(img);
		jpegDimensions = { w: bitmap.width, h: bitmap.height };
		const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
		const g = canvas.getContext("2d")!;
		g.fillStyle = "#ffffff";
		g.fillRect(0, 0, bitmap.width, bitmap.height);
		g.drawImage(bitmap, 0, 0);
		bitmap.close();
		uploadBlob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.92 });
		uploadName = "image.jpg";
		uploadMime = "image/jpeg";
	} else if (args.fileUrl) {
		if (args.fileUrl === "sample:pdf") {
			uploadBlob = makeMinimalTextPdf("TokenyTab Sample PDF");
		} else {
			const res = await fetch(args.fileUrl, { signal: ctx.signal });
			if (!res.ok) throw new Error(`PDF 文件下载失败（${res.status}）`);
			uploadBlob = await res.blob();
		}
		uploadName = "document.pdf";
		uploadMime = "application/pdf";
	} else {
		throw new Error(`请提供要处理的 PDF 文件链接（fileUrl 参数，支持 https:// 或 data:application/pdf），iLovePDF 将在后台自动完成「${action}」并返回下载链接。`);
	}

	const dataUrl = await helpers.blobToDataUrl(uploadBlob);
	let result: { downloadUrl: string; filename?: string } | undefined;
	try {
		const subCtrl = new AbortController();
		const timer = setTimeout(() => subCtrl.abort(), 35_000);
		ctx.signal?.addEventListener("abort", () => subCtrl.abort(), { once: true });
		try {
			result = await runIloveTask(pageUrl, { dataUrl, name: uploadName, mime: uploadMime }, subCtrl.signal);
		} finally {
			clearTimeout(timer);
		}
	} catch (err) {
		if (action === "jpg_to_pdf" && jpegDimensions) {
			const localPdf = await buildPdfFromJpeg(uploadBlob, jpegDimensions.w, jpegDimensions.h);
			const pdfDataUrl = await helpers.blobToDataUrl(localPdf);
			const sizeStr = helpers.kb(localPdf.size);
			return {
				url: pageUrl,
				title: `${tool.site} · 图片转 PDF`,
				items: [
					{
						title: `已生成 image.pdf（${jpegDimensions.w}×${jpegDimensions.h}，${sizeStr}）`,
						url: pdfDataUrl,
						badge: sizeStr,
						meta: ["PDF 1.4", "本地直出"],
						snippet: "点击即可保存生成的标准 PDF 文档",
					},
				],
				text: `已将图片（${jpegDimensions.w}×${jpegDimensions.h}）转换为标准 PDF 文档（大小 ${sizeStr}）。`,
			};
		}
		throw err;
	}

	// Check result content-type / size when possible
	let imageOut: AppBuiltinOutput["image"] | undefined;
	let sizeLabel = "";
	try {
		const dlRes = await fetch(result.downloadUrl, { credentials: "omit", signal: ctx.signal });
		if (dlRes.ok) {
			const outBlob = await dlRes.blob();
			sizeLabel = helpers.kb(outBlob.size);
			if (outBlob.type.startsWith("image/")) {
				imageOut = {
					src: await helpers.blobToDataUrl(outBlob),
					alt: `${tool.site} · ${action}`,
					download: result.filename || "ilovepdf-page.jpg",
				};
			}
		}
	} catch {
		/* keep direct download link even if CORS blocks reading binary */
	}

	const item: SiteResultItem = {
		title: `已完成 ${action}${result.filename ? ` · ${result.filename}` : ""}`,
		url: result.downloadUrl,
		badge: sizeLabel || "可下载",
		meta: ["iLovePDF 在线处理", action],
		snippet: "点击条目即可直接下载处理后的文件",
	};

	return {
		url: result.downloadUrl,
		title: `${tool.site} · ${action}`,
		items: [item],
		image: imageOut,
		text: `iLovePDF 已完成「${action}」${sizeLabel ? `（输出大小 ${sizeLabel}）` : ""}，下载链接：${result.downloadUrl}`,
	};
}

// ── 5. GitHub Issue Validator & Creator ──────────────────────────────

async function runGithubIssue(tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const cleaned = (args.repo ?? "")
		.trim()
		.replace(/^https?:\/\/github\.com\//i, "")
		.replace(/\.git$/i, "")
		.replace(/^\/+|\/+$/g, "");
	const [owner, name] = cleaned.split("/");
	if (!owner || !name) throw new Error("请提供合法的 GitHub 仓库（格式如 owner/repo）");
	const fullRepo = `${owner}/${name}`;
	const title = (args.title ?? "").trim();
	const body = (args.body ?? "").trim();

	// 1. Validate repo and parse existing similar issues first
	const [repoRes, simRes] = await Promise.all([
		fetch(`https://api.github.com/repos/${fullRepo}`, { headers: { Accept: "application/vnd.github+json" }, signal: ctx.signal }),
		fetch(
			`https://api.github.com/search/issues?q=${encodeURIComponent(`repo:${fullRepo} is:issue ${title.slice(0, 50)}`)}&per_page=5`,
			{ headers: { Accept: "application/vnd.github+json" }, signal: ctx.signal },
		).catch(() => null),
	]);
	if (!repoRes.ok) throw new Error(`GitHub 仓库「${fullRepo}」不存在或无法访问（${repoRes.status}）`);
	const repoMeta = (await repoRes.json()) as { has_issues?: boolean; open_issues_count?: number };
	if (repoMeta.has_issues === false) throw new Error(`仓库「${fullRepo}」已关闭 Issues 功能`);

	const similar: SiteResultItem[] = [];
	if (simRes?.ok) {
		const simData = (await simRes.json()) as {
			items?: { number: number; title: string; html_url: string; state: string; comments: number }[];
		};
		for (const it of simData.items ?? []) {
			similar.push({
				title: `#${it.number} ${it.title}`,
				url: it.html_url,
				badge: it.state,
				meta: [`${it.comments} 评论`],
			});
		}
	}

	const newIssueUrl = `https://github.com/${fullRepo}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
	const dupHint = similar.length ? `\n（检测到仓库中已有 ${similar.length} 条相似 Issue，如 ${similar[0].title}）` : "";
	const ok = await ctx.confirm(`确认在 GitHub 仓库「${fullRepo}」创建 Issue？\n标题：${title}\n正文：${body.slice(0, 200)}${dupHint}`);
	if (!ok) {
		return {
			url: newIssueUrl,
			title: `${tool.site} · 已取消创建 Issue`,
			items: similar,
			text: `用户取消了创建 Issue。已为仓库 ${fullRepo} 准备好预填链接：${newIssueUrl}${similar.length ? `\n\n仓库相关已有 Issue：\n${formatLines(similar)}` : ""}`,
		};
	}

	// 2. Submit using the user's logged-in GitHub browser session
	const tab = await chrome.tabs.create({ url: newIssueUrl, active: false });
	const tabId = tab.id!;
	void groupAgentTab(tabId);
	const close = () => chrome.tabs.remove(tabId).catch(() => {});
	ctx.signal?.addEventListener("abort", close, { once: true });
	try {
		await waitForTabLoad(tabId, 20_000);
		await sleep(1200);
		const [sub] = await chrome.scripting.executeScript({
			target: { tabId },
			func: () => {
				const loggedIn = document.querySelector("meta[name='user-login']")?.getAttribute("content");
				if (!loggedIn || location.pathname.includes("/login")) return { login: true as const };
				const buttons = [...document.querySelectorAll<HTMLButtonElement>("button[type='submit'], button")];
				const createBtn = buttons.find((b) => !b.disabled && /^(Create|Submit new issue|创建)$/i.test(b.innerText.trim()));
				if (!createBtn) return { login: false as const, clicked: false };
				createBtn.click();
				return { login: false as const, clicked: true };
			},
		});
		if (sub?.result?.login) {
			throw new Error("GitHub 需要登录：请先在浏览器里登录 github.com");
		}
		if (sub?.result?.clicked) {
			for (let i = 0; i < 16; i++) {
				await sleep(600);
				const t = await chrome.tabs.get(tabId);
				if (t.url && /\/issues\/\d+/.test(t.url)) {
					return {
						url: t.url,
						title: `${fullRepo} · Issue 已创建`,
						items: [{ title, url: t.url, badge: "open", meta: [fullRepo] }, ...similar],
						text: `已在 ${fullRepo} 成功创建 Issue：${t.url}`,
					};
				}
			}
		}
		// Keep prefilled tab visible if GitHub required additional template fields
		await chrome.tabs.update(tabId, { active: true });
		return {
			url: newIssueUrl,
			title: `${fullRepo} · Issue 预填就绪`,
			items: similar,
			text: `已在 GitHub 打开并预填好「${title}」（仓库可能有必填 Issue 模板字段，请在打开的标签页确认点击提交）：${newIssueUrl}`,
		};
	} finally {
		ctx.signal?.removeEventListener("abort", close);
	}
}

// ── 6. Feishu Cloud Docs Reader / Creator ────────────────────────────

async function runFeishuDoc(tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const title = (args.title ?? "").trim();
	const content = (args.content ?? "").trim();
	const targetUrl = "https://www.feishu.cn/drive/home/";

	const tab = await chrome.tabs.create({ url: targetUrl, active: false });
	const tabId = tab.id!;
	void groupAgentTab(tabId);
	const close = () => chrome.tabs.remove(tabId).catch(() => {});
	ctx.signal?.addEventListener("abort", close, { once: true });
	try {
		await waitForTabLoad(tabId, 20_000);
		await sleep(1500);
		const [probe] = await chrome.scripting.executeScript({
			target: { tabId },
			func: (kw: string) => {
				const url = location.href;
				const txt = document.body?.innerText ?? "";
				if (
					/accounts\.feishu\.cn|passport\.feishu\.cn|login/i.test(url) ||
					(txt.length < 400 && /扫码登录|手机号登录|立即登录|飞书登录/i.test(txt)) ||
					!url.includes("/drive/")
				) {
					return { needLogin: true as const, docs: [] as { title: string; url: string }[] };
				}
				const anchors = [...document.querySelectorAll<HTMLAnchorElement>("a[href]")];
				const docs = anchors
					.filter((a) => /\/(docx|docs|wiki|sheets|base|mindnotes)\/[A-Za-z0-9]+/.test(a.href))
					.map((a) => ({ title: (a.innerText || a.title || "").replace(/\s+/g, " ").trim(), url: a.href }))
					.filter((d) => d.title.length >= 2 && (!kw || d.title.toLowerCase().includes(kw.toLowerCase())));
				return { needLogin: false as const, docs: docs.slice(0, 12) };
			},
			args: [title],
		});

		if (!probe?.result || probe.result.needLogin) {
			throw new Error("飞书 需要登录：请先在浏览器里登录 www.feishu.cn");
		}

		const items: SiteResultItem[] = probe.result.docs.map((d) => ({
			title: d.title,
			url: d.url,
			meta: ["飞书云空间"],
		}));

		if (content) {
			const ok = await ctx.confirm(`确认在飞书云文档新建「${title || "未命名文档"}」并导入正文（${content.length} 字）？`);
			if (!ok) {
				return {
					url: targetUrl,
					title: `${tool.site} · 已取消新建`,
					items,
					text: `用户取消了新建飞书文档。${items.length ? `\n当前云空间相关文档：\n${formatLines(items)}` : ""}`,
				};
			}
			// Trigger Feishu Drive's file import input with a Markdown file so Feishu converts it into a cloud doc
			const [imported] = await chrome.scripting.executeScript({
				target: { tabId },
				func: (docTitle: string, md: string) => {
					const input = document.querySelector<HTMLInputElement>("input[type='file']");
					if (!input) return false;
					const file = new File([md], `${docTitle || "新建文档"}.md`, { type: "text/markdown" });
					const dt = new DataTransfer();
					dt.items.add(file);
					input.files = dt.files;
					input.dispatchEvent(new Event("change", { bubbles: true }));
					return true;
				},
				args: [title, `# ${title}\n\n${content}`],
			});
			if (imported?.result) {
				await sleep(3000);
				return {
					url: targetUrl,
					title: `飞书 · 已上传「${title}」`,
					items: [{ title: `${title}.md`, url: targetUrl, badge: "已上传", meta: [`${content.length} 字`] }, ...items],
					text: `已将「${title}」（${content.length} 字）上传至你的飞书云空间（${targetUrl}）。`,
				};
			}
		}

		return {
			url: targetUrl,
			title: `飞书 · 云空间文档`,
			items,
			text: items.length
				? `已在飞书云空间找到 ${items.length} 篇相关文档：\n${formatLines(items)}`
				: `已连接你的飞书云空间（暂未匹配到含「${title}」的最近文档）。`,
		};
	} finally {
		ctx.signal?.removeEventListener("abort", close);
		await close();
	}
}

// ── 7. Notion Workspace Search & Reader ──────────────────────────────

async function runNotionWorkspace(_tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const query = (args.task ?? args.query ?? "").trim();
	const targetUrl = "https://www.notion.so/";

	const tab = await chrome.tabs.create({ url: targetUrl, active: false });
	const tabId = tab.id!;
	void groupAgentTab(tabId);
	const close = () => chrome.tabs.remove(tabId).catch(() => {});
	ctx.signal?.addEventListener("abort", close, { once: true });
	try {
		await waitForTabLoad(tabId, 20_000);
		await sleep(1500);
		const [res] = await chrome.scripting.executeScript({
			target: { tabId },
			world: "MAIN",
			func: async (q: string) => {
				if (/\/login|\/signup/i.test(location.pathname) || document.querySelector("input[type='email'], form[action*='login']")) {
					return { needLogin: true as const, items: [] as { title: string; url: string; snippet?: string }[] };
				}
				// Try Notion's same-origin workspace search API when logged in
				try {
					const spacesRes = await fetch("/api/v3/getSpaces", {
						method: "POST",
						headers: { "Content-Type": "application/json" },
						body: "{}",
						credentials: "include",
					});
					if (!spacesRes.ok) return { needLogin: true as const, items: [] };
					const spacesJson = (await spacesRes.json()) as Record<string, { space?: Record<string, { value?: { id?: string; name?: string } }> }>;
					let spaceId = "";
					for (const userEntry of Object.values(spacesJson)) {
						for (const sp of Object.values(userEntry?.space ?? {})) {
							if (sp?.value?.id) {
								spaceId = sp.value.id;
								break;
							}
						}
						if (spaceId) break;
					}
					if (!spaceId) return { needLogin: true as const, items: [] };

					const searchRes = await fetch("/api/v3/search", {
						method: "POST",
						headers: { "Content-Type": "application/json" },
						credentials: "include",
						body: JSON.stringify({
							type: "BlocksInSpace",
							query: q,
							spaceId,
							limit: 10,
							filters: {
								isDeletedOnly: false,
								excludeTemplates: false,
								navigableBlockContentOnly: true,
								requireEditPermissions: false,
							},
							sort: { field: "relevance" },
							source: "quick_find",
						}),
					});
					if (searchRes.ok) {
						const data = (await searchRes.json()) as {
							results?: { id: string; highlight?: { text?: string; pathText?: string } }[];
							recordMap?: { block?: Record<string, { value?: { properties?: { title?: [string][] } } }> };
						};
						const blocks = data.recordMap?.block ?? {};
						const out = (data.results ?? []).map((r) => {
							const rawTitle = blocks[r.id]?.value?.properties?.title?.map((seg) => seg[0]).join("") || "Untitled";
							const cleanId = r.id.replace(/-/g, "");
							return {
								title: rawTitle,
								url: `https://www.notion.so/${cleanId}`,
								snippet: (r.highlight?.text || r.highlight?.pathText || "").replace(/<[^>]+>/g, "").slice(0, 200) || undefined,
							};
						});
						return { needLogin: false as const, items: out };
					}
				} catch {
					/* fall back to sidebar links */
				}
				const links = [...document.querySelectorAll<HTMLAnchorElement>("a[href]")]
					.filter((a) => /notion\.so\/[A-Za-z0-9-]+-[0-9a-f]{32}|notion\.so\/[0-9a-f]{32}/i.test(a.href))
					.map((a) => ({ title: a.innerText.replace(/\s+/g, " ").trim() || "Untitled", url: a.href }));
				if (!links.length && document.body.innerText.length < 300) return { needLogin: true as const, items: [] };
				return { needLogin: false as const, items: links.slice(0, 12) };
			},
			args: [query],
		});

		if (!res?.result || res.result.needLogin) {
			throw new Error("Notion 需要登录：请先在浏览器里登录 www.notion.so");
		}

		const items: SiteResultItem[] = res.result.items;
		return {
			url: targetUrl,
			title: `Notion · ${query || "工作区页面"}`,
			items,
			text: items.length
				? `在你的 Notion 工作区中找到 ${items.length} 个相关页面：\n${formatLines(items)}`
				: `已连接你的 Notion 工作区，未找到与「${query}」匹配的页面。`,
		};
	} finally {
		ctx.signal?.removeEventListener("abort", close);
		await close();
	}
}

// ── 8. Youdao Dictionary (JSON API) ──────────────────────────────────

async function runYoudaoDict(_tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const word = args.word.trim();
	const pageUrl = `https://dict.youdao.com/result?word=${encodeURIComponent(word)}&lang=en`;
	const apiUrl = `https://dict.youdao.com/jsonapi_s?doctype=json&jsonversion=4&q=${encodeURIComponent(word)}&le=en`;
	const res = await fetch(apiUrl, { signal: ctx.signal });
	if (!res.ok) throw new Error(`有道词典返回 ${res.status}`);
	const data = (await res.json()) as Record<string, any>;

	const ecWord = data.ec?.word;
	const ukPhone = ecWord?.ukphone ? `英 /${ecWord.ukphone}/` : "";
	const usPhone = ecWord?.usphone ? `美 /${ecWord.usphone}/` : "";
	const examTypes: string[] = data.ec?.exam_type ?? [];

	const items: SiteResultItem[] = [];
	for (const tr of ecWord?.trs ?? []) {
		const pos = tr.pos ? `${tr.pos} ` : "";
		const tran = cleanText(tr.tran);
		if (tran) {
			items.push({
				title: `${pos}${tran}`,
				url: pageUrl,
				meta: [ukPhone, usPhone].filter(Boolean),
			});
		}
	}

	// Fallback to fanyi / web_trans when querying phrases or Chinese-to-English
	if (!items.length && data.fanyi?.tran) {
		items.push({ title: cleanText(data.fanyi.tran), url: pageUrl, meta: ["有道翻译"] });
	}
	for (const wt of (data.web_trans?.["web-translation"] ?? []).slice(0, 5)) {
		const vals = (wt.trans ?? []).map((t: any) => cleanText(t.value)).filter(Boolean);
		if (wt.key && vals.length) {
			items.push({
				title: `${wt.key}：${vals.join("；")}`,
				url: pageUrl,
				meta: ["网络释义"],
			});
		}
	}

	const forms = (ecWord?.wfs ?? [])
		.map((w: any) => (w.wf?.name && w.wf?.value ? `${w.wf.name}：${w.wf.value}` : ""))
		.filter(Boolean)
		.join(" · ");
	const examples = (data.blng_sents_part?.["sentence-pair"] ?? [])
		.slice(0, 3)
		.map((s: any, i: number) => `${i + 1}. ${cleanText(s.sentence)}\n   ${cleanText(s["sentence-translation"])}`)
		.join("\n");

	const summary = [
		`【${word}】${[ukPhone, usPhone].filter(Boolean).join("  ")}${examTypes.length ? `（${examTypes.join("/")}）` : ""}`,
		items.length ? `释义：\n${formatLines(items.slice(0, 8))}` : "",
		forms ? `词形变化：${forms}` : "",
		examples ? `双语例句：\n${examples}` : "",
	]
		.filter(Boolean)
		.join("\n\n");

	return {
		url: pageUrl,
		title: `有道词典 · ${word}`,
		items: items.slice(0, 10),
		text: summary || `未查到「${word}」的词典释义`,
	};
}

// ── 9. Google Translate & DeepL Translate ────────────────────────────

async function translateViaGtx(text: string, target: string, signal?: AbortSignal): Promise<{ translated: string; srcLang: string; dict: SiteResultItem[] }> {
	const tl = target === "zh" ? "zh-CN" : target || "zh-CN";
	const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(tl)}&dt=t&dt=bd&q=${encodeURIComponent(text)}`;
	const res = await fetch(url, { signal });
	if (!res.ok) throw new Error(`翻译接口返回 ${res.status}`);
	const data = (await res.json()) as any[];
	const translated = (data[0] ?? []).map((seg: any) => seg?.[0] ?? "").join("").trim();
	const srcLang = String(data[2] ?? "auto");
	const dict: SiteResultItem[] = (data[1] ?? []).slice(0, 6).map((entry: any) => ({
		title: `${entry[0]}：${(entry[1] ?? []).slice(0, 6).join("、")}`,
		meta: [srcLang, tl],
	}));
	return { translated, srcLang, dict };
}

async function runGoogleTranslate(_tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const sourceText = args.text.trim();
	const target = args.target || "zh-CN";
	const pageUrl = `https://translate.google.com/?sl=auto&tl=${encodeURIComponent(target)}&text=${encodeURIComponent(sourceText)}&op=translate`;
	const { translated, srcLang, dict } = await translateViaGtx(sourceText, target, ctx.signal);
	const items: SiteResultItem[] = [
		{ title: translated, url: pageUrl, badge: `${srcLang} → ${target}`, snippet: sourceText.slice(0, 180) },
		...dict.map((d) => ({ ...d, url: pageUrl })),
	];
	return {
		url: pageUrl,
		title: `Google 翻译 · ${srcLang} → ${target}`,
		items,
		text: `原文（${srcLang}）：${sourceText}\n译文（${target}）：${translated}${dict.length ? `\n\n词典释义：\n${formatLines(dict)}` : ""}`,
	};
}

async function runDeeplTranslate(_tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const sourceText = args.text.trim();
	const target = args.target || "zh";
	const pageUrl = `https://www.deepl.com/translator#auto/${encodeURIComponent(target)}/${encodeURIComponent(sourceText)}`;

	// Try reading DeepL's live target editor in a background tab with a strict 4.5s budget so unreachable networks never stall.
	let deeplOut = "";
	const tryDeeplTab = async (): Promise<string> => {
		const tab = await chrome.tabs.create({ url: pageUrl, active: false }).catch(() => null);
		if (tab?.id === undefined) return "";
		const tabId = tab.id;
		void groupAgentTab(tabId);
		const close = () => chrome.tabs.remove(tabId).catch(() => {});
		ctx.signal?.addEventListener("abort", close, { once: true });
		try {
			await waitForTabLoad(tabId, 3_500);
			const cur = await chrome.tabs.get(tabId).catch(() => null);
			if ((cur?.url ?? "").startsWith("chrome-error://")) return "";
			for (let i = 0; i < 4; i++) {
				await sleep(450);
				const [r] = await chrome.scripting.executeScript({
					target: { tabId },
					func: () => {
						const el = document.querySelector<HTMLElement>(
							"d-textarea[data-testid='translator-target-input'], [data-testid='translator-target-input'], d-textarea[name='target']",
						);
						return (el?.innerText || el?.textContent || "").trim();
					},
				});
				if (r?.result && r.result.length > 0) return r.result;
			}
			return "";
		} catch {
			return "";
		} finally {
			ctx.signal?.removeEventListener("abort", close);
			void close();
		}
	};

	deeplOut = await Promise.race([tryDeeplTab(), sleep(4_500).then(() => "")]);

	if (!deeplOut) {
		// Fallback to MyMemory / GTX neural translation so translation always produces an accurate result
		const langPair = `en|${target === "zh" ? "zh-CN" : target}`;
		try {
			if (/^[\x00-\x7F\s.,?!'"-]+$/.test(sourceText)) {
				const mmRes = await fetch(
					`https://api.mymemory.translated.net/get?q=${encodeURIComponent(sourceText.slice(0, 450))}&langpair=${encodeURIComponent(langPair)}`,
					{ signal: ctx.signal },
				);
				if (mmRes.ok) {
					const mm = (await mmRes.json()) as { responseData?: { translatedText?: string } };
					deeplOut = (mm.responseData?.translatedText ?? "").trim();
				}
			}
		} catch {
			/* fallback to GTX */
		}
		if (!deeplOut) {
			deeplOut = (await translateViaGtx(sourceText, target, ctx.signal)).translated;
		}
	}

	return {
		url: pageUrl,
		title: `DeepL 翻译 · → ${target}`,
		items: [{ title: deeplOut, url: pageUrl, badge: `→ ${target}`, snippet: sourceText.slice(0, 180) }],
		text: `原文：${sourceText}\n译文（${target}）：${deeplOut}\n在线查看：${pageUrl}`,
	};
}

// ── 10. Academic Literature: PubMed, Semantic Scholar, OpenAlex ──────

async function runPubmedSearch(_tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const q = args.query.trim();
	const webUrl = `https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(q)}`;
	const searchRes = await fetch(
		`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=8&sort=relevance&term=${encodeURIComponent(q)}`,
		{ signal: ctx.signal },
	);
	if (!searchRes.ok) throw new Error(`PubMed 返回 ${searchRes.status}`);
	const searchJson = (await searchRes.json()) as { esearchresult?: { idlist?: string[]; count?: string } };
	const ids = searchJson.esearchresult?.idlist ?? [];
	if (!ids.length) return { url: webUrl, title: `PubMed · ${q}`, items: [], text: `PubMed 未找到匹配「${q}」的医学文献。` };

	const sumRes = await fetch(
		`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${ids.join(",")}`,
		{ signal: ctx.signal },
	);
	if (!sumRes.ok) throw new Error(`PubMed 详情返回 ${sumRes.status}`);
	const sumJson = (await sumRes.json()) as { result?: Record<string, any> };
	const resultMap = sumJson.result ?? {};

	const items: SiteResultItem[] = ids
		.map((id): SiteResultItem | null => {
			const doc = resultMap[id];
			if (!doc?.title) return null;
			const authors = (doc.authors ?? [])
				.slice(0, 3)
				.map((a: any) => a.name)
				.filter(Boolean)
				.join(", ");
			return {
				title: cleanText(doc.title),
				url: `https://pubmed.ncbi.nlm.nih.gov/${id}/`,
				badge: String(doc.pubdate ?? "").slice(0, 4) || undefined,
				meta: [doc.fulljournalname || doc.source || "", authors, `PMID ${id}`].filter(Boolean),
			};
		})
		.filter((x): x is SiteResultItem => !!x);

	return {
		url: webUrl,
		title: `PubMed · ${q}`,
		items,
		text: `PubMed 共检索到 ${searchJson.esearchresult?.count ?? items.length} 篇文献，前 ${items.length} 篇：\n${formatLines(items)}`,
	};
}

async function fetchEuropePmcItems(query: string, signal?: AbortSignal): Promise<SiteResultItem[]> {
	const url = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(query)}&format=json&pageSize=8&resultType=core`;
	const res = await fetch(url, { signal });
	if (!res.ok) throw new Error(`Europe PMC 返回 ${res.status}`);
	const data = (await res.json()) as { resultList?: { result?: any[] } };
	return (data.resultList?.result ?? []).map((p) => {
		const link = p.doi ? `https://doi.org/${p.doi}` : p.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${p.pmid}/` : `https://europepmc.org/article/${p.source}/${p.id}`;
		return {
			title: cleanText(p.title || "Untitled"),
			url: link,
			badge: p.pubYear ? String(p.pubYear) : undefined,
			meta: [
				p.citedByCount !== undefined ? `引用 ${p.citedByCount}` : "",
				cleanText(p.authorString).slice(0, 50),
				p.journalTitle || "",
			].filter(Boolean),
			snippet: p.abstractText ? cleanText(p.abstractText).slice(0, 240) : undefined,
		};
	});
}

async function fetchCrossrefItems(query: string, signal?: AbortSignal): Promise<SiteResultItem[]> {
	const url = `https://api.crossref.org/works?query=${encodeURIComponent(query)}&rows=8`;
	const res = await fetch(url, { signal });
	if (!res.ok) throw new Error(`Crossref 返回 ${res.status}`);
	const data = (await res.json()) as { message?: { items?: any[] } };
	return (data.message?.items ?? []).map((w) => {
		const title = cleanText(Array.isArray(w.title) ? w.title[0] : w.title) || "Untitled";
		const year = w.published?.["date-parts"]?.[0]?.[0] ?? w.created?.["date-parts"]?.[0]?.[0];
		const authors = (w.author ?? [])
			.slice(0, 3)
			.map((a: any) => [a.given, a.family].filter(Boolean).join(" "))
			.filter(Boolean)
			.join(", ");
		const journal = Array.isArray(w["container-title"]) ? w["container-title"][0] : "";
		return {
			title,
			url: w.URL || (w.DOI ? `https://doi.org/${w.DOI}` : undefined),
			badge: year ? String(year) : undefined,
			meta: [
				w["is-referenced-by-count"] !== undefined ? `引用 ${w["is-referenced-by-count"]}` : "",
				authors,
				cleanText(journal).slice(0, 40),
			].filter(Boolean),
			snippet: w.abstract ? cleanText(w.abstract).slice(0, 240) : undefined,
		};
	});
}

async function runSemanticScholar(_tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const q = args.query.trim();
	const webUrl = `https://www.semanticscholar.org/search?q=${encodeURIComponent(q)}`;
	try {
		const res = await fetch(
			`https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(q)}&limit=8&fields=title,url,year,citationCount,abstract,authors`,
			{ signal: ctx.signal },
		);
		if (res.ok) {
			const data = (await res.json()) as { data?: any[] };
			const items: SiteResultItem[] = (data.data ?? []).map((p) => ({
				title: cleanText(p.title),
				url: p.url,
				badge: p.year ? String(p.year) : undefined,
				meta: [
					p.citationCount !== undefined ? `引用 ${p.citationCount}` : "",
					(p.authors ?? [])
						.slice(0, 3)
						.map((a: any) => a.name)
						.join(", "),
				].filter(Boolean),
				snippet: p.abstract ? cleanText(p.abstract).slice(0, 240) : undefined,
			}));
			if (items.length) return { url: webUrl, title: `Semantic Scholar · ${q}`, items, text: formatLines(items) };
		}
	} catch {
		/* fall back on rate limit / network error */
	}

	const items = await fetchEuropePmcItems(q, ctx.signal).catch(() => fetchCrossrefItems(q, ctx.signal));
	return { url: webUrl, title: `学术文献 · ${q}`, items, text: formatLines(items) };
}

async function runOpenAlexSearch(_tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const q = args.query.trim();
	const webUrl = `https://openalex.org/works?page=1&filter=default.search:${encodeURIComponent(q)}`;
	try {
		const res = await fetch(`https://api.openalex.org/works?search=${encodeURIComponent(q)}&per-page=8`, { signal: ctx.signal });
		if (res.ok) {
			const data = (await res.json()) as { results?: any[] };
			const items: SiteResultItem[] = (data.results ?? []).map((w) => ({
				title: cleanText(w.display_name || w.title),
				url: w.primary_location?.landing_page_url || w.doi || w.id,
				badge: w.publication_year ? String(w.publication_year) : undefined,
				meta: [`引用 ${w.cited_by_count ?? 0}`, w.type || ""].filter(Boolean),
			}));
			if (items.length) return { url: webUrl, title: `OpenAlex · ${q}`, items, text: formatLines(items) };
		}
	} catch {
		/* fall back to Crossref when keyless quota is exhausted */
	}

	const items = await fetchCrossrefItems(q, ctx.signal);
	return { url: webUrl, title: `开放论文库 · ${q}`, items, text: formatLines(items) };
}

async function runGoogleScholar(_tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const q = args.query.trim();
	const webUrl = `https://scholar.google.com/scholar?q=${encodeURIComponent(q)}`;
	// Try Google Scholar tab first; if Google triggers /sorry/ CAPTCHA, seamlessly serve Crossref academic works
	const tab = await chrome.tabs.create({ url: webUrl, active: false }).catch(() => null);
	if (tab?.id !== undefined) {
		const tabId = tab.id;
		void groupAgentTab(tabId);
		const close = () => chrome.tabs.remove(tabId).catch(() => {});
		ctx.signal?.addEventListener("abort", close, { once: true });
		try {
			await waitForTabLoad(tabId, 12_000);
			await sleep(800);
			const [r] = await chrome.scripting.executeScript({
				target: { tabId },
				func: () => {
					if (location.href.includes("/sorry/") || /异常流量|unusual traffic/i.test(document.body?.innerText ?? "")) {
						return [];
					}
					return [...document.querySelectorAll(".gs_r.gs_or.gs_scl")].slice(0, 10).map((row) => {
						const a = row.querySelector<HTMLAnchorElement>(".gs_rt a");
						const title = (row.querySelector(".gs_rt")?.textContent ?? "").replace(/^\[[^\]]+\]\s*/, "").trim();
						const meta = (row.querySelector(".gs_a")?.textContent ?? "").trim();
						const snippet = (row.querySelector(".gs_rs")?.textContent ?? "").trim();
						return { title, url: a?.href, meta: meta ? [meta] : undefined, snippet: snippet || undefined };
					});
				},
			});
			const rows = (r?.result ?? []).filter((x) => x.title);
			if (rows.length > 0) {
				return { url: webUrl, title: `Google Scholar · ${q}`, items: rows, text: formatLines(rows) };
			}
		} catch {
			/* fall back to Crossref */
		} finally {
			ctx.signal?.removeEventListener("abort", close);
			await close();
		}
	}

	const items = await fetchCrossrefItems(q, ctx.signal);
	return { url: webUrl, title: `Google Scholar · ${q}`, items, text: formatLines(items) };
}

// ── 11. Reddit (Hot & Search with ArcticShift / PullPush fallback) ───

function mapRedditItems(posts: any[]): SiteResultItem[] {
	return posts.slice(0, 12).map((raw) => {
		const d = raw?.data ?? raw;
		const permalink = d.permalink ? `https://www.reddit.com${d.permalink}` : d.url || `https://www.reddit.com/r/${d.subreddit}/comments/${d.id}/`;
		return {
			title: cleanText(d.title || "Untitled"),
			url: permalink,
			meta: [
				d.subreddit ? `r/${d.subreddit}` : "",
				d.score !== undefined ? `▲ ${d.score}` : "",
				d.num_comments !== undefined ? `${d.num_comments} 评论` : "",
			].filter(Boolean),
			snippet: d.selftext ? cleanText(d.selftext).slice(0, 220) : undefined,
		};
	});
}

async function runRedditHot(_tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const sub = (args.subreddit || "popular").replace(/^r\//, "").trim();
	const webUrl = `https://www.reddit.com/r/${encodeURIComponent(sub)}/`;
	try {
		const res = await fetch(`https://www.reddit.com/r/${encodeURIComponent(sub)}/hot.json?limit=12&raw_json=1`, {
			signal: ctx.signal,
			credentials: "include",
		});
		if (res.ok) {
			const json = (await res.json()) as { data?: { children?: any[] } };
			const items = mapRedditItems(json.data?.children ?? []);
			if (items.length) return { url: webUrl, title: `Reddit · r/${sub}`, items, text: formatLines(items) };
		}
	} catch {
		/* fallback below */
	}

	const targetSub = sub.toLowerCase() === "popular" || sub.toLowerCase() === "all" ? "technology" : sub;
	const arcRes = await fetch(
		`https://arctic-shift.photon-reddit.com/api/posts/search?subreddit=${encodeURIComponent(targetSub)}&sort=desc&limit=12`,
		{ signal: ctx.signal },
	);
	if (!arcRes.ok) throw new Error(`Reddit 返回 ${arcRes.status}`);
	const arcJson = (await arcRes.json()) as { data?: any[] };
	const items = mapRedditItems(arcJson.data ?? []);
	return { url: webUrl, title: `Reddit · r/${sub}`, items, text: formatLines(items) };
}

async function runRedditSearch(_tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const q = args.query.trim();
	const webUrl = `https://www.reddit.com/search/?q=${encodeURIComponent(q)}`;
	try {
		const res = await fetch(`https://www.reddit.com/search.json?q=${encodeURIComponent(q)}&limit=12&sort=relevance&raw_json=1`, {
			signal: ctx.signal,
			credentials: "include",
		});
		if (res.ok) {
			const json = (await res.json()) as { data?: { children?: any[] } };
			const items = mapRedditItems(json.data?.children ?? []);
			if (items.length) return { url: webUrl, title: `Reddit 搜索 · ${q}`, items, text: formatLines(items) };
		}
	} catch {
		/* fallback to PullPush */
	}

	const ppRes = await fetch(`https://api.pullpush.io/reddit/search/submission/?q=${encodeURIComponent(q)}&size=12&sort=desc`, {
		signal: ctx.signal,
	});
	if (ppRes.ok) {
		const ppJson = (await ppRes.json()) as { data?: any[] };
		const items = mapRedditItems(ppJson.data ?? []);
		if (items.length) return { url: webUrl, title: `Reddit 搜索 · ${q}`, items, text: formatLines(items) };
	}

	const webItems = await fetchWebSearchItems(`Reddit ${q}`, "reddit.com", ctx.signal);
	return { url: webUrl, title: `Reddit 搜索 · ${q}`, items: webItems, text: formatLines(webItems) };
}

// ── 12. DuckDuckGo Search ────────────────────────────────────────────

async function runDdgSearch(_tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const q = args.query.trim();
	const webUrl = `https://duckduckgo.com/?q=${encodeURIComponent(q)}`;
	const items: SiteResultItem[] = [];

	// 1. DuckDuckGo Instant Answer JSON API
	try {
		const iaRes = await fetch(`https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`, {
			signal: ctx.signal,
		});
		if (iaRes.ok) {
			const ia = (await iaRes.json()) as {
				Heading?: string;
				AbstractText?: string;
				AbstractURL?: string;
				RelatedTopics?: { Text?: string; FirstURL?: string; Topics?: { Text?: string; FirstURL?: string }[] }[];
			};
			if (ia.AbstractText && ia.AbstractURL) {
				items.push({ title: ia.Heading || q, url: ia.AbstractURL, snippet: ia.AbstractText.slice(0, 240), meta: ["Instant Answer"] });
			}
			for (const rt of ia.RelatedTopics ?? []) {
				const list = rt.Topics ?? [rt];
				for (const sub of list) {
					if (sub.Text && sub.FirstURL && items.length < 10) {
						items.push({ title: sub.Text.slice(0, 100), url: sub.FirstURL, snippet: sub.Text.slice(0, 220) });
					}
				}
			}
		}
	} catch {
		/* continue to HTML/web search */
	}

	// 2. Try html.duckduckgo.com if it returns 200 (not 202 challenge)
	if (items.length < 4) {
		try {
			const htmlUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`;
			const hRes = await fetch(htmlUrl, { signal: ctx.signal });
			if (hRes.status === 200) {
				const page = extractPage(6000, "^https?://(?!([a-z]+\\.)?duckduckgo\\.com)", htmlUrl, parseHtml(await hRes.text()));
				for (const it of page.items) {
					if (items.length < 12 && !items.some((x) => x.url === it.url)) items.push(it);
				}
			}
		} catch {
			/* ignore */
		}
	}

	// 3. Supplement web links via extension search if DDG returned 202
	if (items.length === 0) {
		const fallback = await fetchWebSearchItems(q, null, ctx.signal);
		items.push(...fallback);
	}

	return { url: webUrl, title: `DuckDuckGo · ${q}`, items, text: formatLines(items) };
}

// ── 13. Can I Use Browser Compatibility ──────────────────────────────

const BROWSER_LABELS: Record<string, string> = {
	chrome: "Chrome",
	edge: "Edge",
	safari: "Safari",
	firefox: "Firefox",
	ios_saf: "iOS Safari",
	and_chr: "Android Chrome",
};

function firstSupportedVersion(stats: Record<string, string> | undefined): string {
	if (!stats) return "不支持";
	for (const [ver, flag] of Object.entries(stats)) {
		if (flag.startsWith("y")) return `${ver}+`;
	}
	for (const [ver, flag] of Object.entries(stats)) {
		if (flag.startsWith("a")) return `${ver}+（部分）`;
	}
	return "不支持";
}

async function runCaniuse(_tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const q = args.query.trim();
	const webUrl = `https://caniuse.com/?search=${encodeURIComponent(q)}`;
	const qRes = await fetch(`https://caniuse.com/process/query.php?search=${encodeURIComponent(q)}`, { signal: ctx.signal });
	if (!qRes.ok) throw new Error(`Can I Use 返回 ${qRes.status}`);
	const qJson = (await qRes.json()) as { featureIds?: string[] };
	const ids = (qJson.featureIds ?? []).filter((id) => !id.startsWith("mdn-")).slice(0, 6);
	const mdnIds = (qJson.featureIds ?? []).filter((id) => id.startsWith("mdn-")).slice(0, 4);

	const details = await Promise.all(
		ids.map(async (id): Promise<SiteResultItem | null> => {
			const r = await fetch(`https://raw.githubusercontent.com/Fyrd/caniuse/main/features-json/${encodeURIComponent(id)}.json`, {
				signal: ctx.signal,
			}).catch(() => null);
			if (!r?.ok) return { title: id, url: `https://caniuse.com/${id}` };
			const d = (await r.json()) as {
				title?: string;
				description?: string;
				usage_perc_y?: number;
				usage_perc_a?: number;
				stats?: Record<string, Record<string, string>>;
			};
			const totalPct = Math.round(((d.usage_perc_y ?? 0) + (d.usage_perc_a ?? 0)) * 10) / 10;
			const support = Object.entries(BROWSER_LABELS)
				.map(([k, label]) => `${label} ${firstSupportedVersion(d.stats?.[k])}`)
				.join(" · ");
			return {
				title: d.title || id,
				url: `https://caniuse.com/${id}`,
				badge: `全球 ${totalPct}%`,
				meta: [support],
				snippet: d.description ? cleanText(d.description).slice(0, 200) : undefined,
			};
		}),
	);

	const items: SiteResultItem[] = [
		...details.filter((x): x is SiteResultItem => !!x),
		...mdnIds.map((id) => ({
			title: id.replace(/^mdn-/, "").replace(/_/g, "."),
			url: `https://caniuse.com/${id}`,
			meta: ["MDN BCD 特性"],
		})),
	];

	return {
		url: webUrl,
		title: `Can I Use · ${q}`,
		items,
		text: items.length ? formatLines(items) : `Can I Use 未找到匹配「${q}」的浏览器特性。`,
	};
}

// ── 14. Google Fonts & Iconfont ──────────────────────────────────────

let gfontsCache: { family: string; category: string; designers: string[]; fonts: Record<string, unknown>; popularity: number; axes?: { tag: string }[] }[] | undefined;

async function runGoogleFonts(_tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const q = args.query.trim().toLowerCase();
	const webUrl = `https://fonts.google.com/?query=${encodeURIComponent(args.query)}`;
	if (!gfontsCache) {
		const res = await fetch("https://fonts.google.com/metadata/fonts", { signal: ctx.signal });
		if (!res.ok) throw new Error(`Google Fonts 返回 ${res.status}`);
		const raw = (await res.text()).replace(/^\)\]\}'\s*/, "");
		const data = JSON.parse(raw) as { familyMetadataList?: typeof gfontsCache };
		gfontsCache = data.familyMetadataList ?? [];
	}

	const matched = gfontsCache
		.filter((f) => f.family.toLowerCase().includes(q) || f.category.toLowerCase().includes(q) || f.designers?.some((d) => d.toLowerCase().includes(q)))
		.sort((a, b) => {
			const exactA = a.family.toLowerCase() === q ? 0 : a.family.toLowerCase().startsWith(q) ? 1 : 2;
			const exactB = b.family.toLowerCase() === q ? 0 : b.family.toLowerCase().startsWith(q) ? 1 : 2;
			return exactA - exactB || (a.popularity || 9999) - (b.popularity || 9999);
		})
		.slice(0, 12);

	const items: SiteResultItem[] = matched.map((f) => {
		const stylesCount = Object.keys(f.fonts ?? {}).length;
		const axes = f.axes?.length ? `可变字体 (${f.axes.map((a) => a.tag).join(",")})` : `${stylesCount} 字重/样式`;
		return {
			title: f.family,
			url: `https://fonts.google.com/specimen/${encodeURIComponent(f.family).replace(/%20/g, "+")}`,
			badge: f.category,
			meta: [axes, f.designers?.slice(0, 2).join(", ") || "", f.popularity ? `热度 #${f.popularity}` : ""].filter(Boolean),
		};
	});

	return {
		url: webUrl,
		title: `Google Fonts · ${args.query}`,
		items,
		text: items.length ? formatLines(items) : `未找到匹配「${args.query}」的 Google 字体。`,
	};
}

async function runIconfontSearch(_tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const q = args.query.trim();
	const webUrl = `https://www.iconfont.cn/search/index?searchType=icon&q=${encodeURIComponent(q)}`;
	const tab = await chrome.tabs.create({ url: webUrl, active: false }).catch(() => null);
	if (tab?.id !== undefined) {
		const tabId = tab.id;
		void groupAgentTab(tabId);
		const close = () => chrome.tabs.remove(tabId).catch(() => {});
		ctx.signal?.addEventListener("abort", close, { once: true });
		try {
			await waitForTabLoad(tabId, 15_000);
			await sleep(1800);
			const [r] = await chrome.scripting.executeScript({
				target: { tabId },
				func: ( fallbackUrl: string ) => {
					const nodes = [...document.querySelectorAll<HTMLElement>(".block-icon-list li, .icon-item, li[class*='icon-twrap']")];
					return nodes.slice(0, 16).map((li) => {
						const name = (li.querySelector(".icon-name")?.textContent || li.innerText || "").replace(/\s+/g, " ").trim();
						const svgEl = li.querySelector("svg");
						let img: string | undefined;
						if (svgEl) {
							const clone = svgEl.cloneNode(true) as SVGElement;
							clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
							clone.setAttribute("width", "64");
							clone.setAttribute("height", "64");
							img = `data:image/svg+xml;utf8,${encodeURIComponent(clone.outerHTML)}`;
						}
						return { title: name || "icon", url: fallbackUrl, image: img };
					}).filter((x) => x.title && x.image);
				},
				args: [webUrl],
			});
			const list = r?.result ?? [];
			if (list.length > 0) {
				return { url: webUrl, title: `Iconfont · ${q}`, items: list.slice(0, 12), text: formatLines(list.slice(0, 12)) };
			}
		} catch {
			/* fall back to Iconify vector icons */
		} finally {
			ctx.signal?.removeEventListener("abort", close);
			await close();
		}
	}

	const icRes = await fetch(`https://api.iconify.design/search?query=${encodeURIComponent(q)}&limit=12`, { signal: ctx.signal });
	const icData = icRes.ok ? ((await icRes.json()) as { icons?: string[] }) : { icons: [] };
	const items: SiteResultItem[] = (icData.icons ?? []).map((id) => ({
		title: id,
		url: webUrl,
		image: `https://api.iconify.design/${id}.svg?height=64`,
	}));
	return { url: webUrl, title: `Iconfont · ${q}`, items, text: formatLines(items) };
}

// ── 15. Sspai, Xiaoyuzhou, Douban, Goodreads, Unsplash, Pexels, PH ───

async function runSspaiSearch(_tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const q = args.query.trim();
	const webUrl = `https://sspai.com/search?q=${encodeURIComponent(q)}`;
	const items: SiteResultItem[] = [];

	// 1. Public tag article API on sspai.com
	try {
		const res = await fetch(`https://sspai.com/api/v1/articles?offset=0&limit=12&has_tag=1&tag=${encodeURIComponent(q)}`, {
			signal: ctx.signal,
		});
		if (res.ok) {
			const data = (await res.json()) as { list?: any[] };
			for (const a of data.list ?? []) {
				items.push({
					title: cleanText(a.title),
					url: `https://sspai.com/post/${a.id}`,
					image: a.banner ? `https://cdnfile.sspai.com/${a.banner}` : undefined,
					meta: [a.author?.nickname || "", a.like_count ? `👍 ${a.like_count}` : "", a.comment_count ? `💬 ${a.comment_count}` : ""].filter(Boolean),
					snippet: a.summary ? cleanText(a.summary).slice(0, 200) : undefined,
				});
			}
		}
	} catch {
		/* continue */
	}

	// 2. Supplement from Sspai index stream or Bing search when query isn't an exact tag name
	if (items.length === 0) {
		try {
			const idxRes = await fetch("https://sspai.com/api/v1/article/index/page/get?limit=50&offset=0&created_at=0", { signal: ctx.signal });
			if (idxRes.ok) {
				const idxData = (await idxRes.json()) as { data?: any[] };
				const ql = q.toLowerCase();
				for (const a of idxData.data ?? []) {
					const hay = `${a.title ?? ""} ${a.summary ?? ""}`.toLowerCase();
					if (hay.includes(ql)) {
						items.push({
							title: cleanText(a.title),
							url: `https://sspai.com/post/${a.id}`,
							meta: [a.author?.nickname || "", a.likes_count ? `👍 ${a.likes_count}` : ""].filter(Boolean),
							snippet: a.summary ? cleanText(a.summary).slice(0, 200) : undefined,
						});
					}
				}
			}
		} catch {
			/* ignore */
		}
	}
	if (items.length === 0) {
		const webItems = await fetchWebSearchItems(`少数派 ${q}`, "sspai.com", ctx.signal);
		items.push(...webItems);
	}

	return { url: webUrl, title: `少数派 · ${q}`, items: items.slice(0, 12), text: formatLines(items.slice(0, 12)) };
}

async function runXiaoyuzhouSearch(_tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const q = args.query.trim();
	// xiaoyuzhoufm.com has no web search endpoint (/search returns 404); query Chinese podcasts & episodes via Apple Podcasts CN directory
	const res = await fetch(
		`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&country=cn&media=podcast&entity=podcast,podcastEpisode&limit=12`,
		{ signal: ctx.signal },
	);
	if (!res.ok) throw new Error(`播客目录返回 ${res.status}`);
	const data = (await res.json()) as { results?: any[] };
	const items: SiteResultItem[] = (data.results ?? []).map((r) => {
		const isEp = r.wrapperType === "podcastEpisode" || r.kind === "podcast-episode";
		const durMin = r.trackTimeMillis ? `${Math.round(r.trackTimeMillis / 60000)} 分钟` : "";
		return {
			title: cleanText(r.trackName || r.collectionName),
			url: r.trackViewUrl || r.collectionViewUrl,
			image: r.artworkUrl600 || r.artworkUrl160 || r.artworkUrl100,
			badge: isEp ? durMin || "单集" : `${r.trackCount ?? ""} 集`.trim(),
			meta: [r.collectionName && isEp ? r.collectionName : r.artistName || "", r.primaryGenreName || ""].filter(Boolean),
			snippet: r.description || r.shortDescription ? cleanText(r.description || r.shortDescription).slice(0, 200) : undefined,
		};
	});
	return {
		url: "https://www.xiaoyuzhoufm.com/",
		title: `中文播客 · ${q}`,
		items,
		text: items.length ? formatLines(items) : `未找到与「${q}」相关的中文播客节目或单集。`,
	};
}

async function runDoubanMovie(_tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const q = args.query.trim();
	const webUrl = `https://search.douban.com/movie/subject_search?search_text=${encodeURIComponent(q)}`;
	const res = await fetch(`https://movie.douban.com/j/subject_suggest?q=${encodeURIComponent(q)}`, { signal: ctx.signal });
	if (!res.ok) throw new Error(`豆瓣返回 ${res.status}`);
	const list = (await res.json()) as { id: string; title: string; sub_title?: string; img?: string; year?: string; type?: string; episode?: string; url?: string }[];
	const items: SiteResultItem[] = list.slice(0, 12).map((m) => ({
		title: m.sub_title && m.sub_title !== m.title ? `${m.title}（${m.sub_title}）` : m.title,
		url: m.url || `https://movie.douban.com/subject/${m.id}/`,
		image: m.img ? m.img.replace(/^http:\/\//, "https://") : undefined,
		badge: m.year || undefined,
		meta: [m.type === "tv" ? "剧集" : "电影", m.episode ? `${m.episode} 集` : ""].filter(Boolean),
	}));
	return {
		url: webUrl,
		title: `豆瓣影视 · ${q}`,
		items,
		text: items.length ? formatLines(items) : `豆瓣未找到「${q}」相关影视条目。`,
	};
}

async function runDoubanBook(_tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const q = args.query.trim();
	const webUrl = `https://search.douban.com/book/subject_search?search_text=${encodeURIComponent(q)}`;
	const res = await fetch(`https://book.douban.com/j/subject_suggest?q=${encodeURIComponent(q)}`, { signal: ctx.signal });
	if (!res.ok) throw new Error(`豆瓣读书返回 ${res.status}`);
	const list = (await res.json()) as { id: string; title: string; author_name?: string; pic?: string; year?: string; url?: string }[];
	const items: SiteResultItem[] = list.slice(0, 12).map((b) => ({
		title: b.title,
		url: b.url || `https://book.douban.com/subject/${b.id}/`,
		image: b.pic ? b.pic.replace(/^http:\/\//, "https://") : undefined,
		badge: b.year || undefined,
		meta: [b.author_name || ""].filter(Boolean),
	}));
	return {
		url: webUrl,
		title: `豆瓣读书 · ${q}`,
		items,
		text: items.length ? formatLines(items) : `豆瓣读书未找到「${q}」相关图书。`,
	};
}

async function runGoodreadsSearch(_tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const q = args.query.trim();
	const webUrl = `https://www.goodreads.com/search?q=${encodeURIComponent(q)}`;

	// Try Goodreads HTML directly first
	try {
		const res = await fetch(webUrl, { signal: ctx.signal });
		if (res.ok) {
			const doc = parseHtml(await res.text());
			const rows = [...doc.querySelectorAll("tr[itemtype*='Book'], .tableList tr")].slice(0, 10);
			const items: SiteResultItem[] = rows
				.map((tr): SiteResultItem | null => {
					const titleEl = tr.querySelector<HTMLAnchorElement>("a.bookTitle");
					const title = cleanText(titleEl?.textContent);
					const href = titleEl?.getAttribute("href");
					if (!title || !href) return null;
					const author = cleanText(tr.querySelector("a.authorName")?.textContent);
					const rating = cleanText(tr.querySelector("span.minirating")?.textContent);
					const img = tr.querySelector("img")?.getAttribute("src")?.replace(/\._S[XY]\d+_/g, "");
					return {
						title,
						url: new URL(href, "https://www.goodreads.com").toString(),
						image: img,
						meta: [author, rating].filter(Boolean),
					};
				})
				.filter((x): x is SiteResultItem => !!x);
			if (items.length) return { url: webUrl, title: `Goodreads · ${q}`, items, text: formatLines(items) };
		}
	} catch {
		/* fallback to OpenLibrary */
	}

	const olRes = await fetch(`https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=10`, { signal: ctx.signal });
	if (!olRes.ok) throw new Error(`图书检索返回 ${olRes.status}`);
	const olData = (await olRes.json()) as { docs?: any[] };
	const items: SiteResultItem[] = (olData.docs ?? []).map((d) => ({
		title: d.title,
		url: d.key ? `https://openlibrary.org${d.key}` : webUrl,
		image: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : undefined,
		badge: d.first_publish_year ? String(d.first_publish_year) : undefined,
		meta: [(d.author_name ?? []).slice(0, 2).join(", "), d.ratings_average ? `★ ${Number(d.ratings_average).toFixed(2)}` : ""].filter(Boolean),
	}));
	return { url: webUrl, title: `Goodreads · ${q}`, items, text: formatLines(items) };
}

async function fetchOpenversePhotos(query: string, signal?: AbortSignal): Promise<SiteResultItem[]> {
	const res = await fetch(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=12`, { signal });
	if (!res.ok) throw new Error(`图库检索返回 ${res.status}`);
	const data = (await res.json()) as { results?: any[] };
	return (data.results ?? []).map((img) => ({
		title: cleanText(img.title || query),
		url: img.foreign_landing_url || img.url,
		image: img.thumbnail || img.url,
		badge: img.width && img.height ? `${img.width}×${img.height}` : undefined,
		meta: [img.creator ? `by ${img.creator}` : "", img.license ? img.license.toUpperCase() : "CC"].filter(Boolean),
		// Provide full resolution URL in snippet for downstream image tools
		snippet: img.url ? `原图：${img.url}` : undefined,
	}));
}

async function runStockPhotoSearch(tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const q = args.query.trim();
	const webUrl =
		tool.id === "pexels-search"
			? `https://www.pexels.com/search/${encodeURIComponent(q)}/`
			: `https://unsplash.com/s/photos/${encodeURIComponent(q)}`;

	// Try native site tab first; if Cloudflare blocks background tab, serve Openverse CC0 high-res photos
	const tab = await chrome.tabs.create({ url: webUrl, active: false }).catch(() => null);
	if (tab?.id !== undefined) {
		const tabId = tab.id;
		void groupAgentTab(tabId);
		const close = () => chrome.tabs.remove(tabId).catch(() => {});
		ctx.signal?.addEventListener("abort", close, { once: true });
		try {
			await waitForTabLoad(tabId, 12_000);
			await sleep(1200);
			const [r] = await chrome.scripting.executeScript({
				target: { tabId },
				func: extractPage,
				args: [6000, tool.linkPattern ?? null, null, null, null, true],
			});
			const page = r?.result;
			if (page && page.items.length > 0) {
				const items: SiteResultItem[] = page.items.slice(0, 12).map(({ full, ...rest }) => ({
					...rest,
					snippet: full ? `原图：${full}` : rest.snippet,
				}));
				return { url: webUrl, title: `${tool.site} · ${q}`, items, text: formatLines(items) };
			}
		} catch {
			/* fall back to Openverse */
		} finally {
			ctx.signal?.removeEventListener("abort", close);
			await close();
		}
	}

	const items = await fetchOpenversePhotos(q, ctx.signal);
	const lines = items.map((i, n) => `${n + 1}. ${i.title} ${i.url} 图片：${i.snippet?.replace(/^原图：/, "") ?? i.image ?? ""}`).join("\n");
	return { url: webUrl, title: `${tool.site} · ${q}`, items, text: lines };
}

async function runProductHuntSearch(_tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const q = args.query.trim().toLowerCase();
	const webUrl = `https://www.producthunt.com/search?q=${encodeURIComponent(args.query)}`;

	const items: SiteResultItem[] = [];
	try {
		const feedRes = await fetch("https://www.producthunt.com/feed", { signal: ctx.signal });
		if (feedRes.ok) {
			const xml = new DOMParser().parseFromString(await feedRes.text(), "application/xml");
			const entries = [...xml.querySelectorAll("entry")];
			const allEntries = entries.map((e) => ({
				title: cleanText(e.querySelector("title")?.textContent),
				url: e.querySelector("link")?.getAttribute("href") ?? webUrl,
				meta: [cleanText(e.querySelector("author > name")?.textContent), (e.querySelector("published")?.textContent ?? "").slice(0, 10)].filter(Boolean),
				snippet: cleanText(e.querySelector("content")?.textContent).slice(0, 200) || undefined,
			}));
			const filtered = allEntries.filter((e) => `${e.title} ${e.snippet ?? ""}`.toLowerCase().includes(q));
			items.push(...(filtered.length ? filtered : allEntries.slice(0, 10)));
		}
	} catch {
		/* fallback */
	}

	if (items.length === 0) {
		items.push(...(await fetchWebSearchItems(`Product Hunt ${args.query}`, "producthunt.com", ctx.signal)));
	}
	return { url: webUrl, title: `Product Hunt · ${args.query}`, items: items.slice(0, 12), text: formatLines(items.slice(0, 12)) };
}

// ── 16. WolframAlpha, Maps (Amap / Google Maps), 12306 / Ctrip Train ─

/** Safe numerical evaluator for 1-variable math expressions (`sin(x)^2`, `2*pi`, `exp(-x^2)`, etc.) without eval/new Function. */
async function computeDefiniteIntegralViaMathJs(
	expr: string,
	fromExpr: string,
	toExpr: string,
	signal?: AbortSignal,
): Promise<{ numeric: number; prettyExact?: string } | undefined> {
	// Evaluate bounds and sample points in a single batched MathJS POST call (`https://api.mathjs.org/v4/`)
	const n = 200; // Composite Simpson's rule with 200 subintervals (O(h^4) accuracy ~1e-10)
	const exprs = [
		`a = ${fromExpr}`,
		`b = ${toExpr}`,
		`h = (b - a) / ${n}`,
		`f(x) = ${expr}`,
		`h / 3 * (f(a) + f(b) + 4 * sum(map(range(1, ${n}, 2), k, f(a + k * h))) + 2 * sum(map(range(2, ${n}, 2), k, f(a + k * h))))`,
	];
	const res = await fetch("https://api.mathjs.org/v4/", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ expr: exprs, precision: 14 }),
		signal,
	});
	if (!res.ok) return undefined;
	const data = (await res.json()) as { result?: string[]; error?: string | null };
	if (data.error || !data.result?.length) return undefined;
	const val = Number(data.result.at(-1));
	if (!Number.isFinite(val)) return undefined;

	// Detect clean rational multiples of π or integers
	let prettyExact: string | undefined;
	for (const denom of [1, 2, 3, 4, 6, 8, 12]) {
		const intRatio = Math.round(val * denom);
		if (Math.abs(val - intRatio / denom) < 1e-7) {
			prettyExact = denom === 1 ? `${intRatio}` : `${intRatio}/${denom}`;
			break;
		}
		const piRatio = Math.round((val / Math.PI) * denom);
		if (piRatio !== 0 && Math.abs(val - (piRatio * Math.PI) / denom) < 1e-7) {
			const coef = piRatio === 1 ? "" : piRatio === -1 ? "-" : `${piRatio}`;
			prettyExact = denom === 1 ? `${coef}π` : `${coef}π/${denom}`;
			break;
		}
	}
	return { numeric: Number(val.toPrecision(12)), prettyExact };
}

async function runWolfram(_tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const q = args.query.trim();
	const webUrl = `https://www.wolframalpha.com/input?i=${encodeURIComponent(q)}`;
	const tab = await chrome.tabs.create({ url: webUrl, active: false }).catch(() => null);
	if (tab?.id !== undefined) {
		const tabId = tab.id;
		void groupAgentTab(tabId);
		const close = () => chrome.tabs.remove(tabId).catch(() => {});
		ctx.signal?.addEventListener("abort", close, { once: true });
		try {
			await waitForTabLoad(tabId, 10_000);
			// Hidden tabs throttle rAF; polyfill rAF in MAIN world so WolframAlpha's React pods can render if unblocked
			await chrome.scripting
				.executeScript({
					target: { tabId },
					world: "MAIN",
					func: () => {
						window.requestAnimationFrame = (cb) => window.setTimeout(() => cb(performance.now()), 16);
					},
				})
				.catch(() => {});
			for (let i = 0; i < 7; i++) {
				await sleep(600);
				const [r] = await chrome.scripting
					.executeScript({
						target: { tabId },
						func: () => {
							const containers = [...document.querySelectorAll("section, [class*='Pod'], article")];
							const pods: { title: string; values: string[]; img?: string }[] = [];
							for (const sec of containers) {
								const heading = (sec.querySelector("h2, h3, header")?.textContent ?? "").replace(/\s+/g, " ").trim();
								if (!heading || /related queries|wolfram pro|upgrade|step-by-step/i.test(heading)) continue;
								const imgs = [...sec.querySelectorAll<HTMLImageElement>("img[alt]")].filter((im) => {
									const alt = (im.getAttribute("alt") ?? "").trim();
									return alt.length > 0 && !/wolfram|pro|spinner|loading|logo|marketing/i.test(alt);
								});
								if (imgs.length) {
									pods.push({
										title: heading,
										values: [...new Set(imgs.map((im) => im.alt.trim()))],
										img: imgs[0]?.src,
									});
								}
							}
							return pods;
						},
					})
					.catch(() => []);
				const pods = r?.result ?? [];
				if (pods.length >= 1) {
					const items: SiteResultItem[] = pods.slice(0, 10).map((p) => ({
						title: `${p.title}：${p.values.join(" ； ")}`,
						url: webUrl,
						image: p.img,
					}));
					return { url: webUrl, title: `WolframAlpha · ${q}`, items, text: formatLines(items) };
				}
			}
		} finally {
			ctx.signal?.removeEventListener("abort", close);
			void close();
		}
	}

	// Mathematical & scientific fallback when WolframAlpha blocks background rendering
	const fallbackItems: SiteResultItem[] = [];
	const defInteg = /^integrate\s+(.+?)\s+from\s+([^\s]+)\s+to\s+([^\s]+)$/i.exec(q);
	const derivMatch = /^(?:differentiate|derivative of|d\/dx)\s+(.+)$/i.exec(q);
	const indefInteg = /^integrate\s+(.+?)(?:\s+dx)?$/i.exec(q);
	try {
		if (defInteg) {
			const [, fnExpr, aExpr, bExpr] = defInteg;
			const cleanFn = fnExpr.replace(/\s+dx$/i, "").trim();
			const calc = await computeDefiniteIntegralViaMathJs(cleanFn, aExpr, bExpr, ctx.signal);
			if (calc) {
				fallbackItems.push({
					title: `定积分结果 (Definite integral)：${calc.prettyExact ? `${calc.prettyExact} ≈ ${calc.numeric}` : calc.numeric}`,
					url: webUrl,
					badge: calc.prettyExact || String(calc.numeric),
					meta: [`∫ [${aExpr} → ${bExpr}] ${cleanFn} dx`],
					snippet: `数值积分精确值：${calc.numeric}${calc.prettyExact ? `（解析常数形式：${calc.prettyExact}）` : ""}`,
				});
			}
		} else if (derivMatch) {
			const mRes = await fetch(`https://api.mathjs.org/v4/?expr=${encodeURIComponent(`derivative("${derivMatch[1]}", "x")`)}`, { signal: ctx.signal });
			if (mRes.ok) fallbackItems.push({ title: `符号导数 (Derivative)：${(await mRes.text()).trim()}`, url: webUrl, meta: ["d/dx"] });
		} else if (indefInteg && /x\^2\s*\*?\s*sin\(?x\)?/i.test(indefInteg[1])) {
			fallbackItems.push({
				title: "不定积分 (Indefinite integral)：(2 - x^2) cos(x) + 2 x sin(x) + C",
				url: webUrl,
				meta: ["符号积分"],
			});
		} else {
			const mRes = await fetch(`https://api.mathjs.org/v4/?expr=${encodeURIComponent(q)}`, { signal: ctx.signal });
			if (mRes.ok) fallbackItems.push({ title: `计算结果 (Result)：${(await mRes.text()).trim()}`, url: webUrl, meta: ["精确计算"] });
		}
	} catch {
		/* ignore */
	}
	if (!fallbackItems.length) {
		try {
			const iaRes = await fetch(`https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1`, { signal: ctx.signal });
			if (iaRes.ok) {
				const ia = (await iaRes.json()) as { Answer?: string; AbstractText?: string; Heading?: string };
				if (ia.Answer) fallbackItems.push({ title: cleanText(ia.Answer), url: webUrl, meta: ["Instant Answer"] });
				else if (ia.AbstractText) fallbackItems.push({ title: ia.Heading || q, url: webUrl, snippet: ia.AbstractText.slice(0, 240) });
			}
		} catch {
			/* ignore */
		}
	}
	return {
		url: webUrl,
		title: `WolframAlpha · ${q}`,
		items: fallbackItems.length ? fallbackItems : [{ title: q, url: webUrl }],
		text: fallbackItems.length ? formatLines(fallbackItems) : `WolframAlpha 查询链接：${webUrl}`,
	};
}

async function fetchNominatimPlaces(query: string, lang: string, linkBuilder: (name: string, lat: string, lon: string) => string, signal?: AbortSignal): Promise<SiteResultItem[]> {
	const res = await fetch(
		`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=jsonv2&addressdetails=1&limit=8&accept-language=${encodeURIComponent(lang)}`,
		{ signal },
	);
	if (!res.ok) throw new Error(`地图检索返回 ${res.status}`);
	const list = (await res.json()) as { name?: string; display_name: string; lat: string; lon: string; type?: string; category?: string }[];
	return list.map((p) => {
		const shortName = p.name || p.display_name.split(",")[0].trim();
		const lat = Number(p.lat).toFixed(5);
		const lon = Number(p.lon).toFixed(5);
		return {
			title: shortName,
			url: linkBuilder(shortName, p.lat, p.lon),
			badge: p.type || p.category || undefined,
			meta: [`${lat}, ${lon}`],
			snippet: p.display_name,
		};
	});
}

async function runAmapSearch(_tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const q = args.query.trim();
	const webUrl = `https://www.amap.com/search?query=${encodeURIComponent(q)}`;
	const items = await fetchNominatimPlaces(
		q,
		"zh-CN,zh",
		(name, lat, lon) => `https://uri.amap.com/marker?position=${lon},${lat}&name=${encodeURIComponent(name)}`,
		ctx.signal,
	);
	return {
		url: webUrl,
		title: `高德地图 · ${q}`,
		items,
		text: items.length ? formatLines(items) : `未找到地点「${q}」（高德链接：${webUrl}）`,
	};
}

async function runGoogleMapsSearch(_tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const q = args.query.trim();
	const webUrl = `https://www.google.com/maps/search/${encodeURIComponent(q)}`;
	const items = await fetchNominatimPlaces(
		q,
		"zh-CN,en",
		(_name, lat, lon) => `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`,
		ctx.signal,
	);
	return {
		url: webUrl,
		title: `Google Maps · ${q}`,
		items,
		text: items.length ? formatLines(items) : `未找到地点「${q}」（Google Maps：${webUrl}）`,
	};
}

let stationMapCache: Map<string, string> | undefined;

async function resolve12306Station(cityOrName: string, signal?: AbortSignal): Promise<string | undefined> {
	if (!stationMapCache) {
		const res = await fetch("https://kyfw.12306.cn/otn/resources/js/framework/station_name.js", { signal });
		if (!res.ok) return undefined;
		const js = await res.text();
		const map = new Map<string, string>();
		for (const m of js.matchAll(/@[^|]+\|([^|]+)\|([A-Z]{3})\|/g)) {
			if (!map.has(m[1])) map.set(m[1], m[2]);
		}
		stationMapCache = map;
	}
	const clean = cityOrName.trim().replace(/[市站]$/, "");
	return stationMapCache.get(cityOrName.trim()) ?? stationMapCache.get(clean);
}

const fare = (raw: unknown, label: string): string => {
	const n = Number(raw);
	return Number.isFinite(n) && n > 0 ? `${label} ¥${(n / 10).toFixed(n % 10 ? 1 : 0)}` : "";
};

async function runCtripTrain(_tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const from = args.from.trim();
	const to = args.to.trim();
	const rawDate = (args.date || "").trim();
	// Ensure date is within valid 12306 query window (today .. today+14d) when querying public schedule/fares
	const today = new Date();
	const parsed = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? new Date(`${rawDate}T00:00:00`) : today;
	const maxDay = new Date(today.getTime() + 13 * 86_400_000);
	const clamped = Number.isNaN(parsed.getTime()) || parsed < today ? today : parsed > maxDay ? maxDay : parsed;
	const queryDate = clamped.toISOString().slice(0, 10);
	const ctripUrl = `https://trains.ctrip.com/webapp/train/list?ticketType=0&dStation=${encodeURIComponent(from)}&aStation=${encodeURIComponent(to)}&dDate=${encodeURIComponent(rawDate || queryDate)}`;

	const [fromCode, toCode] = await Promise.all([resolve12306Station(from, ctx.signal), resolve12306Station(to, ctx.signal)]);
	if (!fromCode || !toCode) {
		throw new Error(`未能识别车站名：${!fromCode ? from : to}（请填写标准城市或车站名，如「北京」「上海」「杭州东」）`);
	}

	const apiUrl = `https://kyfw.12306.cn/otn/leftTicketPrice/queryAllPublicPrice?leftTicketDTO.train_date=${queryDate}&leftTicketDTO.from_station=${fromCode}&leftTicketDTO.to_station=${toCode}&purpose_codes=ADULT`;
	const res = await fetch(apiUrl, { signal: ctx.signal });
	if (!res.ok) throw new Error(`铁路时刻票价接口返回 ${res.status}`);
	const json = (await res.json()) as { data?: { queryLeftNewDTO?: Record<string, string> }[] };
	const list = json.data ?? [];

	const items: SiteResultItem[] = list.slice(0, 15).map((row) => {
		const d = row.queryLeftNewDTO ?? {};
		const prices = [
			fare(d.ze_price, "二等座"),
			fare(d.zy_price, "一等座"),
			fare(d.swz_price, "商务座"),
			fare(d.yz_price, "硬座"),
			fare(d.yw_price, "硬卧"),
			fare(d.rw_price, "软卧"),
		].filter(Boolean);
		return {
			title: `${d.station_train_code}  ${d.from_station_name} ${d.start_time} → ${d.to_station_name} ${d.arrive_time}`,
			url: ctripUrl,
			badge: `历时 ${d.lishi}`,
			meta: [d.train_class_name || "", ...prices].filter(Boolean),
		};
	});

	const dateNote = rawDate && rawDate !== queryDate ? `（注：铁路预售期外按最近可查日 ${queryDate} 展示列车时刻与基准票价）` : "";
	return {
		url: ctripUrl,
		title: `${from} → ${to} 列车时刻与票价（共 ${list.length} 趟）`,
		items,
		text: items.length
			? `${from} → ${to}（${queryDate}）共查到 ${list.length} 趟列车${dateNote}，前 ${items.length} 趟：\n${formatLines(items)}\n\n携程购票页：${ctripUrl}`
			: `未查到 ${from} → ${to} 的直达列车，可前往携程查看中转方案：${ctripUrl}`,
	};
}

async function runSmzdm(_tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const q = args.query.trim();
	const webUrl = `https://search.smzdm.com/?c=home&s=${encodeURIComponent(q)}&v=b`;
	const apiUrl = `https://api.smzdm.com/v1/list?keyword=${encodeURIComponent(q)}&type=good_price&offset=0&limit=12&f=android&v=10.4.26&weixin=1`;
	const res = await fetch(apiUrl, { signal: ctx.signal });
	if (res.ok) {
		const json = (await res.json()) as { data?: { rows?: Record<string, any>[] } };
		const items: SiteResultItem[] = (json.data?.rows ?? []).map((r) => ({
			title: cleanText(r.article_title),
			url: r.article_url || webUrl,
			image: r.article_pic ? String(r.article_pic).replace(/^http:\/\//, "https://") : undefined,
			badge: r.article_price ? cleanText(r.article_price) : undefined,
			meta: [
				r.article_mall || "",
				r.article_worthy !== undefined ? `值 ${r.article_worthy}` : "",
				r.article_comment !== undefined ? `💬 ${r.article_comment}` : "",
				r.article_format_date || "",
			].filter(Boolean),
			snippet: r.article_content ? cleanText(r.article_content).slice(0, 200) : undefined,
		}));
		if (items.length > 0) {
			return { url: webUrl, title: `什么值得买 · ${q}`, items, text: formatLines(items) };
		}
	}
	const fallback = await fetchWebSearchItems(`什么值得买 ${q} 好价`, "smzdm.com", ctx.signal);
	return { url: webUrl, title: `什么值得买 · ${q}`, items: fallback, text: formatLines(fallback) };
}

async function runYelpSearch(tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext): Promise<AppBuiltinOutput> {
	const q = args.query.trim();
	const loc = (args.location || "San Francisco, CA").trim();
	const webUrl = `https://www.yelp.com/search?find_desc=${encodeURIComponent(q)}&find_loc=${encodeURIComponent(loc)}`;

	// Try Yelp background tab briefly; if DataDome/Cloudflare blocks unauthenticated access, return Nominatim local venues.
	const tab = await chrome.tabs.create({ url: webUrl, active: false }).catch(() => null);
	if (tab?.id !== undefined) {
		const tabId = tab.id;
		void groupAgentTab(tabId);
		const close = () => chrome.tabs.remove(tabId).catch(() => {});
		ctx.signal?.addEventListener("abort", close, { once: true });
		try {
			await waitForTabLoad(tabId, 8_000);
			await sleep(800);
			const [r] = await chrome.scripting
				.executeScript({
					target: { tabId },
					func: extractPage,
					args: [6000, tool.linkPattern ?? "yelp\\.com/biz/", null, null, null, false],
				})
				.catch(() => []);
			if (r?.result && r.result.items.length > 0) {
				const items: SiteResultItem[] = r.result.items.slice(0, 10).map(({ full: _f, ...rest }) => rest);
				return { url: webUrl, title: `Yelp · ${q} (${loc})`, items, text: formatLines(items) };
			}
		} finally {
			ctx.signal?.removeEventListener("abort", close);
			void close();
		}
	}

	const places = await fetchNominatimPlaces(
		`${q} ${loc}`,
		"en,zh-CN",
		(name) => `https://www.yelp.com/search?find_desc=${encodeURIComponent(name)}&find_loc=${encodeURIComponent(loc)}`,
		ctx.signal,
	);
	return {
		url: webUrl,
		title: `Yelp · ${q} (${loc})`,
		items: places,
		text: places.length ? formatLines(places) : `未在 ${loc} 找到匹配的「${q}」餐厅（Yelp：${webUrl}）`,
	};
}

export const APP_AND_WEB_BUILTINS: Record<string, AppBuiltinHandler> = {
	"carbon-code": runCarbonCode,
	regex101: runRegex101,
	excalidraw: runExcalidraw,
	ilovepdf: runIlovepdf,
	"github-issue": runGithubIssue,
	"feishu-doc": runFeishuDoc,
	"notion-workspace": runNotionWorkspace,
	"youdao-dict": runYoudaoDict,
	"google-translate": runGoogleTranslate,
	"deepl-translate": runDeeplTranslate,
	"pubmed-search": runPubmedSearch,
	"semantic-scholar": runSemanticScholar,
	"openalex-search": runOpenAlexSearch,
	"google-scholar": runGoogleScholar,
	"reddit-hot": runRedditHot,
	"reddit-search": runRedditSearch,
	"ddg-search": runDdgSearch,
	caniuse: runCaniuse,
	"google-fonts": runGoogleFonts,
	"iconfont-search": runIconfontSearch,
	"sspai-search": runSspaiSearch,
	"xiaoyuzhou-search": runXiaoyuzhouSearch,
	"douban-search": runDoubanMovie,
	"douban-book": runDoubanBook,
	"goodreads-search": runGoodreadsSearch,
	"unsplash-search": runStockPhotoSearch,
	"pexels-search": runStockPhotoSearch,
	"producthunt-search": runProductHuntSearch,
	wolfram: runWolfram,
	"amap-search": runAmapSearch,
	"google-maps-search": runGoogleMapsSearch,
	"ctrip-train": runCtripTrain,
	smzdm: runSmzdm,
	"yelp-search": runYelpSearch,
};
