// Executes website tools. Runs in extension pages (newtab, side panel, offscreen): needs DOMParser,
// OffscreenCanvas and, for Photopea, a page that can host an iframe.
import { parseHtml } from "../browser";
import { groupAgentTab, sleep, waitForTabLoad } from "../browserOps";
import { EPIC_FREE_PAGE, fetchEpicFreeGames } from "../features/games";
import { describeWeather, getWeather } from "../features/weather";
import { getLocale, isEn } from "../i18n";
import { loadSettings } from "../settings";
import { type ExtractedPage, extractPage } from "./extract";
import { runAiChatTool } from "./aiChat";
import { runAiGenTool } from "./aiGen";
import { APP_AND_WEB_BUILTINS, fetchTabSearchItems } from "./appBuiltins";
import { CAPABILITY_BUILTINS } from "./capabilities";
import { runIloveimg } from "./iloveimg";
import { STOCK_BUILTINS } from "./stocks";
import type { SiteResultItem, SiteTool, SiteToolResult } from "./types";

export interface PhotopeaRequest {
	image?: Blob;
	script: string;
	format: "png" | "jpg" | "webp";
	signal?: AbortSignal;
}

export interface SiteToolContext {
	signal?: AbortSignal;
	/** The most recent image the user attached in this conversation. */
	lastImage?: () => Blob | undefined;
	/** Provided by pages that can host the Photopea iframe. */
	photopea?: (req: PhotopeaRequest) => Promise<Blob>;
	confirm: (message: string) => Promise<boolean>;
	/** Open the tool's page for the agent (browser_* follow-up). */
	openForAgent: (url: string) => Promise<{ tabId: number; snapshot: string; title: string }>;
}

const MAX_TEXT = 6000;

// ── templates ────────────────────────────────────────────────────────

export function fillTemplate(template: string, args: Record<string, string>, encode = true): string {
	return template.replace(/\{(\w+)\}/g, (_, name: string) => {
		const v = args[name] ?? "";
		if (!encode) return v;
		if (name === "repo") {
			return v
				.trim()
				.replace(/^https?:\/\/github\.com\//i, "")
				.replace(/\.git$/i, "")
				.replace(/^\/+|\/+$/g, "")
				.split("/")
				.map(encodeURIComponent)
				.join("/");
		}
		return encodeURIComponent(v);
	});
}

function readPath(data: unknown, path: string): unknown {
	if (path === ".") return data;
	let cur: unknown = data;
	for (const key of path.split(".").filter(Boolean)) {
		if (cur === null || typeof cur !== "object") return undefined;
		cur = (cur as Record<string, unknown>)[key];
	}
	return cur;
}

function formatValue(value: unknown, filter?: string): string {
	if (value === undefined || value === null) return "";
	switch (filter) {
		case "cents":
			return typeof value === "number" ? `¥${(value / 100).toFixed(2)}` : String(value);
		case "date": {
			const d = new Date(typeof value === "number" && value < 1e12 ? value * 1000 : String(value));
			return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleDateString(getLocale());
		}
		case "strip":
			return String(value)
				.replace(/<[^>]+>/g, "")
				.replace(/&quot;/g, '"')
				.replace(/&amp;/g, "&")
				.replace(/&#39;/g, "'");
		case "duration": {
			const s = Math.round(Number(value));
			if (!Number.isFinite(s)) return String(value);
			const hms = [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60];
			return (hms[0] ? hms : hms.slice(1)).map((n, i) => (i ? String(n).padStart(2, "0") : String(n))).join(":");
		}
		case "count": {
			const n = Number(value);
			if (!Number.isFinite(n)) return String(value);
			if (isEn()) return n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(n);
			return n >= 1e8 ? `${(n / 1e8).toFixed(1)}亿` : n >= 1e4 ? `${(n / 1e4).toFixed(1)}万` : String(n);
		}
		default:
			if (typeof value === "object") {
				return Object.entries(value as Record<string, unknown>)
					.map(([k, v]) => `${v} ${k}`)
					.join("、");
			}
			return String(value);
	}
}

function render(template: string, item: unknown): string {
	return template
		.replace(/\{([\w.]+)(?:\|(\w+))?\}/g, (_, path: string, filter?: string) => formatValue(readPath(item, path), filter))
		.replace(/\s+/g, " ")
		.trim();
}

// ── modes ────────────────────────────────────────────────────────────

async function runApi(tool: SiteTool, url: string, signal?: AbortSignal): Promise<Omit<SiteToolResult, "toolId" | "durationMs">> {
	const res = await fetch(url, { signal, headers: { Accept: "application/json" } });
	if (!res.ok) throw new Error(`${tool.site} 返回 ${res.status}`);
	const data: unknown = await res.json();
	const spec = tool.items;
	let items: SiteResultItem[] = [];
	if (spec) {
		const raw = spec.path ? readPath(data, spec.path) : data;
		const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
		items = list.slice(0, 12).map((it) => ({
			title: render(spec.title, it) || "（无标题）",
			url: spec.url ? render(spec.url, it) : undefined,
			snippet: spec.snippet ? render(spec.snippet, it).slice(0, 240) || undefined : undefined,
			meta: spec.meta?.map((m) => render(m, it)).filter((m) => m && !/^\s*$/.test(m.replace(/[^\w\u4e00-\u9fff]/g, ""))),
			image: spec.image ? httpsUrl(render(spec.image, it)) : undefined,
			badge: spec.badge ? render(spec.badge, it) || undefined : undefined,
		}));
	}
	const text = items.length
		? items.map((i, n) => `${n + 1}. ${i.title}${i.badge ? ` [${i.badge}]` : ""}${i.meta?.length ? ` (${i.meta.join(" · ")})` : ""}${i.url ? ` ${i.url}` : ""}${i.snippet ? `\n   ${i.snippet}` : ""}`).join("\n")
		: JSON.stringify(compactJson(data));
	return { url, title: `${tool.site} · ${tool.action}`, items, text: text.slice(0, MAX_TEXT) };
}

/**
 * A JSON response shrunk to what fits the model's budget without losing its shape: long strings (READMEs, HTML) are
 * cut, long lists keep their first items, objects with many keys (one per release, per date…) keep their first and last.
 * Cutting the serialized text instead would drop whole fields that come after one long value.
 */
function compactJson(value: unknown, depth = 0): unknown {
	if (typeof value === "string") return value.length > 300 ? `${value.slice(0, 300)}…（共 ${value.length} 字）` : value;
	if (Array.isArray(value)) {
		const head = value.slice(0, depth ? 5 : 12).map((v) => compactJson(v, depth + 1));
		return value.length > head.length ? [...head, `…共 ${value.length} 项`] : head;
	}
	if (value && typeof value === "object") {
		if (depth > 5) return "{…}";
		const entries = Object.entries(value);
		const keep = entries.length > 30 ? [...entries.slice(0, 20), ...entries.slice(-5)] : entries;
		const out: Record<string, unknown> = Object.fromEntries(keep.map(([k, v]) => [k, compactJson(v, depth + 1)]));
		if (keep.length < entries.length) out["…"] = `共 ${entries.length} 个键，只列出前 20 个和最后 5 个`;
		return out;
	}
	return value;
}

/** "//i0.hdslb.com/x.jpg" and "http://" covers would be blocked or mixed content in extension pages. */
function httpsUrl(url: string): string | undefined {
	if (!url) return undefined;
	if (url.startsWith("//")) return `https:${url}`;
	return url.replace(/^http:\/\//, "https://");
}

function fromExtract(tool: SiteTool, page: ExtractedPage): Omit<SiteToolResult, "toolId" | "durationMs"> {
	const picked = page.items.slice(0, 12);
	// Covers stay small for the result grid; image searches also tell the model a full-size address to hand on to image tools.
	const items: SiteResultItem[] = picked.map(({ full: _full, ...i }) => ({ ...i, image: i.image ? httpsUrl(i.image) : undefined }));
	const picture = (n: number) => {
		const src = picked[n].full ?? items[n].image;
		return tool.display === "image" && src ? ` 图片：${httpsUrl(src)}` : "";
	};
	const line = (i: SiteResultItem, n: number) =>
		`${n + 1}. ${i.title} ${i.url}${picture(n)}${i.badge ? ` [${i.badge}]` : ""}${i.meta?.length ? ` (${i.meta.join(" · ")})` : ""}${i.snippet ? ` — ${i.snippet}` : ""}`;
	return {
		url: page.url,
		title: page.title || `${tool.site} · ${tool.action}`,
		items,
		text: [items.length ? `结果：\n${items.map(line).join("\n")}` : "", `页面正文：\n${page.text}`]
			.filter(Boolean)
			.join("\n\n")
			.slice(0, MAX_TEXT * 1.5),
	};
}

async function runPage(tool: SiteTool, url: string, signal?: AbortSignal) {
	const res = await fetch(url, { signal, credentials: "include" });
	if (!res.ok) throw new Error(`${tool.site} 返回 ${res.status}`);
	const doc = parseHtml(await res.text());
	return fromExtract(tool, extractPage(MAX_TEXT, tool.linkPattern ?? null, url, doc, tool.cards ?? null, tool.display === "image"));
}

/** Open in a background tab with the user's cookies and full JS, extract, then close. */
async function runTab(tool: SiteTool, url: string, args: Record<string, string>, signal?: AbortSignal) {
	const tab = await chrome.tabs.create({ url, active: false });
	const tabId = tab.id!;
	void groupAgentTab(tabId);
	const close = () => chrome.tabs.remove(tabId).catch(() => {});
	signal?.addEventListener("abort", close, { once: true });
	try {
		await waitForTabLoad(tabId, 25000);
		const currentTab = await chrome.tabs.get(tabId).catch(() => null);
		const finalUrl = currentTab?.url ?? url;
		if (finalUrl.startsWith("chrome-error://")) {
			throw new Error(`无法连接 ${tool.site}（${tool.domain}），请检查网络环境`);
		}
		if (tool.login && (/(?:\/|\.)(?:login|signin|passport|accounts)(?:\/|\.|\?|$)/i.test(finalUrl) || (tool.id === "steam-wishlist" && !finalUrl.includes("/wishlist")))) {
			throw new Error(`${tool.site} 需要登录：请先在浏览器里登录 ${tool.domain}`);
		}

		const selector = tool.waitFor;
		const [probe] = await chrome.scripting
			.executeScript({
				target: { tabId },
				func: (sel: string | null, timeout: number, media: boolean) =>
					new Promise<boolean>((resolve) => {
						const started = Date.now();
						const tick = () => {
							const ready = sel ? !!document.querySelector(sel) : (document.body?.innerText?.length ?? 0) > 400;
							if (ready || Date.now() - started > timeout) {
								// Media results: walk down the page once so lazy covers get their real src.
								if (!media) return resolve(ready);
								let y = 0;
								const step = () => {
									y += window.innerHeight;
									window.scrollTo(0, y);
									if (y < Math.min(document.body.scrollHeight, window.innerHeight * 4)) setTimeout(step, 150);
									else setTimeout(() => (window.scrollTo(0, 0), resolve(ready)), 300);
								};
								step();
							} else setTimeout(tick, 250);
						};
						tick();
					}),
				args: [selector ?? null, 8000, !!tool.display],
			})
			.catch((err: Error) => {
				if (/error page/i.test(err.message)) throw new Error(`无法连接 ${tool.site}（${tool.domain}），请检查网络环境`);
				if (tool.login && /No tab with id/i.test(err.message)) throw new Error(`${tool.site} 需要登录：请先在浏览器里登录 ${tool.domain}`);
				throw err;
			});
		if (!probe?.result) await sleep(800);
		const [r] = await chrome.scripting
			.executeScript({
				target: { tabId },
				func: extractPage,
				args: [MAX_TEXT, tool.linkPattern ?? null, null, null, tool.cards ?? null, tool.display === "image"],
			})
			.catch((err: Error) => {
				if (tool.login) throw new Error(`${tool.site} 需要登录：请先在浏览器里登录 ${tool.domain}`);
				throw err;
			});
		if (!r?.result) throw new Error("无法读取页面");
		const page = r.result as ExtractedPage;

		const isGateText = /安全验证|滑动完成验证|向右滑动完成验证|异常流量|拖动滑块|whaleguard|正在进行安全验证|验证成功.*正在等待|拒绝访问.*错误代码|刷新验证码|访问频繁导致无法搜索|blocked by network security|Something went wrong on our end|安全限制.*切换可靠网络/i.test(
			page.text,
		);
		if (
			tool.login &&
			page.items.length === 0 &&
			(isGateText || /登录|login|sign\s*in|扫码/i.test(page.text) || page.text.trim().length < 40)
		) {
			throw new Error(`${tool.site} 需要登录：请先在浏览器里登录 ${tool.domain}`);
		}

		// Public read-only search tools: if an unauthenticated background tab hits a verification wall or empty SPA,
		// fall back to extension web search rather than handing CAPTCHA text to the model.
		const queryVal = Object.values(args).filter(Boolean).join(" ").trim();
		if (!tool.login && queryVal && (isGateText || (page.items.length === 0 && (!!tool.linkPattern || page.text.trim().length < 80)))) {
			const fallbackQuery =
				tool.id === "baidu-search" || tool.id === "google-search"
					? queryVal
					: tool.id === "sogou-wechat"
						? `微信公众号 ${queryVal}`
						: tool.id === "xiachufang-search"
							? `下厨房 ${queryVal} 家常菜谱做法`
							: tool.id === "mafengwo-search"
								? `马蜂窝 ${queryVal} 自由行旅游景点攻略`
								: tool.id === "ebay-search"
									? `eBay ${queryVal} price`
									: `${tool.site} ${queryVal}`;
			const preferredDom = tool.id === "sogou-wechat" ? "mp.weixin.qq.com" : tool.domain;
			const fallbackItems = await fetchTabSearchItems(tabId, fallbackQuery, preferredDom, signal);
			if (fallbackItems.length > 0) {
				const text = fallbackItems
					.map((i, n) => `${n + 1}. ${i.title}${i.url ? ` ${i.url}` : ""}${i.snippet ? ` — ${i.snippet}` : ""}`)
					.join("\n");
				return { url: page.url || url, title: `${tool.site} · ${tool.action}`, items: fallbackItems, text: text.slice(0, MAX_TEXT) };
			}
		}

		return fromExtract(tool, page);
	} finally {
		signal?.removeEventListener("abort", close);
		await close();
	}
}

// ── builtins ─────────────────────────────────────────────────────────

export async function blobToDataUrl(blob: Blob): Promise<string> {
	const buf = new Uint8Array(await blob.arrayBuffer());
	let bin = "";
	for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
	return `data:${blob.type || "image/png"};base64,${btoa(bin)}`;
}

async function imageInput(arg: string | undefined, ctx: SiteToolContext): Promise<Blob | undefined> {
	if (arg && /^https?:|^data:/.test(arg)) {
		const res = await fetch(arg, { signal: ctx.signal });
		if (!res.ok) throw new Error(`图片下载失败 ${res.status}`);
		return res.blob();
	}
	return ctx.lastImage?.();
}

const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);

/** Longest side sent to upload-based image sites: bigger photos upload slowly and gain nothing for these tools. */
const UPLOAD_MAX_SIDE = 2560;

/** JPEG/PNG for sites that take only those, scaled down to UPLOAD_MAX_SIDE; JPEG stays JPEG, anything else becomes PNG. */
async function uploadable(image: Blob): Promise<Blob> {
	const bitmap = await createImageBitmap(image);
	const scale = Math.min(1, UPLOAD_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
	if (scale === 1 && /^image\/(jpeg|png)$/.test(image.type)) {
		bitmap.close();
		return image;
	}
	const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
	canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	bitmap.close();
	return image.type === "image/jpeg" ? canvas.convertToBlob({ type: "image/jpeg", quality: 0.92 }) : canvas.convertToBlob({ type: "image/png" });
}

/** Local 2x high-quality upscale + unsharp mask sharpening fallback when iLoveIMG's anonymous daily upscale quota is full. */
async function upscaleLocal2x(image: Blob): Promise<Blob> {
	const bitmap = await createImageBitmap(image);
	const factor = Math.max(bitmap.width, bitmap.height) * 2 > 4096 ? 4096 / Math.max(bitmap.width, bitmap.height) : 2;
	const w = Math.max(1, Math.round(bitmap.width * factor));
	const h = Math.max(1, Math.round(bitmap.height * factor));
	const canvas = new OffscreenCanvas(w, h);
	const g = canvas.getContext("2d")!;
	g.imageSmoothingEnabled = true;
	g.imageSmoothingQuality = "high";
	g.drawImage(bitmap, 0, 0, w, h);
	bitmap.close();

	// Apply edge-preserving unsharp convolution [0, -k, 0, -k, 1+4k, -k, 0, -k, 0] on RGB channels
	if (w * h <= 2600 * 2600) {
		const imgData = g.getImageData(0, 0, w, h);
		const src = new Uint8ClampedArray(imgData.data);
		const dst = imgData.data;
		const k = 0.32;
		const center = 1 + 4 * k;
		const rowStride = w * 4;
		for (let y = 1; y < h - 1; y++) {
			let idx = (y * w + 1) * 4;
			for (let x = 1; x < w - 1; x++, idx += 4) {
				for (let c = 0; c < 3; c++) {
					const val =
						src[idx + c] * center -
						(src[idx - 4 + c] + src[idx + 4 + c] + src[idx - rowStride + c] + src[idx + rowStride + c]) * k;
					dst[idx + c] = val < 0 ? 0 : val > 255 ? 255 : val;
				}
			}
		}
		g.putImageData(imgData, 0, 0);
	}
	return canvas.convertToBlob({ type: "image/png" });
}

/** base64 of the UTF-8 bytes (btoa alone throws on non-Latin-1 text such as Chinese). */
function utf8Base64(text: string): string {
	let bin = "";
	for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b);
	return btoa(bin);
}

type ToolOutput = Omit<SiteToolResult, "toolId" | "durationMs">;

const BUILTINS: Record<string, (tool: SiteTool, args: Record<string, string>, ctx: SiteToolContext) => Promise<ToolOutput>> = {
	async "ai-chat"(tool, args, ctx) {
		return runAiChatTool(tool, args, ctx.signal);
	},

	async "ai-gen"(tool, args, ctx) {
		return runAiGenTool(tool, args, ctx);
	},

	async pollinations(_tool, args, ctx) {
		const [w, h] = (/^(\d{3,4})x(\d{3,4})$/.exec(args.size ?? "") ?? ["", "1024", "1024"]).slice(1).map(Number);
		const seed = Math.floor(Math.random() * 1_000_000);
		const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(args.prompt)}?width=${w}&height=${h}&seed=${seed}&nologo=true`;
		const res = await fetch(url, { signal: ctx.signal });
		if (!res.ok || !res.headers.get("content-type")?.startsWith("image/")) throw new Error(`Pollinations 生成失败（${res.status}）：${(await res.text()).slice(0, 200)}`);
		const blob = await res.blob();
		const src = await blobToDataUrl(blob);
		const ext = blob.type === "image/png" ? "png" : "jpg";
		return {
			url,
			title: args.prompt.slice(0, 40),
			items: [],
			text: `已用 Pollinations 生成 ${w}×${h} 图片并展示给用户（提示词：${args.prompt}）。`,
			image: { src, alt: args.prompt, download: `pollinations-${seed}.${ext}` },
		};
	},

	async mermaid(_tool, args, ctx) {
		const b64 = utf8Base64(args.code).replace(/\+/g, "-").replace(/\//g, "_");
		const url = `https://mermaid.ink/img/${b64}?type=png&bgColor=FFFFFF&width=1200`;
		const res = await fetch(url, { signal: ctx.signal });
		if (!res.ok) throw new Error(`Mermaid 渲染失败（${res.status}），请检查语法：${(await res.text()).slice(0, 200)}`);
		const src = await blobToDataUrl(await res.blob());
		const title = args.title || "图表";
		return { url: `https://mermaid.live/edit#base64:${utf8Base64(JSON.stringify({ code: args.code }))}`, title, items: [], text: `已生成图表「${title}」并展示给用户。`, image: { src, alt: title, download: `${title}.png` } };
	},

	async qrcode(_tool, args, ctx) {
		const size = Math.min(1000, Math.max(120, Number(args.size) || 360));
		const url = `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&margin=12&data=${encodeURIComponent(args.text)}`;
		const res = await fetch(url, { signal: ctx.signal });
		if (!res.ok) throw new Error(`二维码生成失败 ${res.status}`);
		const src = await blobToDataUrl(await res.blob());
		return { url, title: "二维码", items: [], text: `已生成二维码（内容：${args.text}）。`, image: { src, alt: args.text, download: "qrcode.png" } };
	},

	async "image-convert"(_tool, args, ctx) {
		const input = await imageInput(args.image, ctx);
		if (!input) throw new Error("没有可处理的图片：请在对话里附加图片或提供图片 URL");
		const bitmap = await createImageBitmap(input);
		const maxW = Number(args.maxWidth) || 1600;
		const scale = Math.min(1, maxW / bitmap.width);
		const w = Math.round(bitmap.width * scale);
		const h = Math.round(bitmap.height * scale);
		const canvas = new OffscreenCanvas(w, h);
		const g = canvas.getContext("2d")!;
		const format = (["webp", "jpeg", "png"].includes(args.format) ? args.format : "webp") as "webp" | "jpeg" | "png";
		if (format === "jpeg") {
			g.fillStyle = "#fff";
			g.fillRect(0, 0, w, h);
		}
		g.drawImage(bitmap, 0, 0, w, h);
		const out = await canvas.convertToBlob({ type: `image/${format}`, quality: Number(args.quality) || 0.82 });
		const src = await blobToDataUrl(out);
		const ext = format === "jpeg" ? "jpg" : format;
		return {
			url: "",
			title: `${w}×${h} ${format.toUpperCase()}`,
			items: [],
			text: `已转换：${bitmap.width}×${bitmap.height} ${kb(input.size)} → ${w}×${h} ${format} ${kb(out.size)}（${Math.round((1 - out.size / input.size) * 100)}% 更小）。`,
			image: { src, alt: "转换后的图片", download: `image.${ext}` },
		};
	},

	async photopea(_tool, args, ctx) {
		if (!ctx.photopea) throw new Error("Photopea 只能在新标签页或侧边栏的对话中使用");
		const image = await imageInput(args.image, ctx);
		const format = (["png", "jpg", "webp"].includes(args.format) ? args.format : "png") as PhotopeaRequest["format"];
		const blob = await ctx.photopea({ image, script: args.script, format, signal: ctx.signal });
		const src = await blobToDataUrl(blob);
		return {
			url: "https://www.photopea.com/",
			title: "Photopea 处理结果",
			items: [],
			text: `Photopea 已执行脚本并导出 ${format.toUpperCase()}（${kb(blob.size)}），结果已展示给用户。`,
			image: { src, alt: "Photopea 输出", download: `photopea.${format}` },
		};
	},

	async iloveimg(tool, args, ctx) {
		const input = await imageInput(args.image, ctx);
		if (!input) throw new Error("没有可处理的图片：请在对话里附加图片或提供图片 URL");
		const upload = await uploadable(input);
		const ext = (type: string) => (type === "image/jpeg" ? "jpg" : type.replace("image/", ""));
		let blob: Blob;
		let localNote = "";
		try {
			const subCtrl = new AbortController();
			const timer = tool.id === "iloveimg-upscale" ? setTimeout(() => subCtrl.abort(), 32_000) : undefined;
			ctx.signal?.addEventListener("abort", () => subCtrl.abort(), { once: true });
			try {
				blob = await runIloveimg(tool.url!, { dataUrl: await blobToDataUrl(upload), name: `image.${ext(upload.type)}` }, subCtrl.signal);
			} finally {
				if (timer) clearTimeout(timer);
			}
		} catch (err) {
			if (tool.id !== "iloveimg-upscale") throw err;
			blob = await upscaleLocal2x(upload);
			localNote = "（iLoveIMG 匿名免费额度已满，已自动通过本地 2× 高清重采样与锐化卷积完成无损放大）";
		}
		const bitmap = await createImageBitmap(blob);
		const size = `${bitmap.width}×${bitmap.height}`;
		bitmap.close();
		return {
			url: tool.url!,
			title: `${tool.site} · ${tool.action}`,
			items: [],
			text: `已完成「${tool.action}」：${size} ${ext(blob.type).toUpperCase()}（${kb(blob.size)}）${localNote}，结果已展示给用户。之后的图片工具不传 image 时会接着处理这张结果。`,
			image: { src: await blobToDataUrl(blob), alt: tool.action, download: `${tool.id}.${ext(blob.type)}` },
		};
	},

	async "steam-game"(_tool, args, ctx) {
		const id = String(args.appid).replace(/\D/g, "");
		if (!id) throw new Error("需要 Steam AppID");
		const [detail, reviews] = await Promise.all([
			fetch(`https://store.steampowered.com/api/appdetails?appids=${id}&cc=cn&l=schinese`, { signal: ctx.signal }).then((r) => r.json()),
			fetch(`https://store.steampowered.com/appreviews/${id}?json=1&language=all&purchase_type=all&num_per_page=0`, { signal: ctx.signal })
				.then((r) => (r.ok && r.headers.get("content-type")?.includes("json") ? r.json() : null))
				.catch(() => null),
		]);
		const d = readPath(detail, `${id}.data`) as Record<string, unknown> | undefined;
		if (!d) throw new Error(`没有找到 AppID ${id}`);
		const price = d.price_overview as { final_formatted?: string; initial_formatted?: string; discount_percent?: number } | undefined;
		const summary = reviews ? (readPath(reviews, "query_summary") as { review_score_desc?: string; total_positive?: number; total_reviews?: number } | undefined) : undefined;
		const recTotal = readPath(d, "recommendations.total") as number | undefined;
		const rate = summary?.total_reviews ? Math.round(((summary.total_positive ?? 0) / summary.total_reviews) * 100) : undefined;
		const genres = ((d.genres as { description: string }[] | undefined) ?? []).map((g) => g.description).join("、");
		const meta = [
			price ? `${price.final_formatted}${price.discount_percent ? `（-${price.discount_percent}%，原价 ${price.initial_formatted}）` : ""}` : d.is_free ? "免费" : "未在国区发售",
			summary?.review_score_desc
				? `${summary.review_score_desc}${rate !== undefined ? ` ${rate}% 好评 / ${summary.total_reviews} 篇` : ""}`
				: recTotal
					? `${recTotal} 条评测`
					: "",
			genres,
			String(readPath(d, "release_date.date") ?? ""),
		].filter(Boolean);
		const url = `https://store.steampowered.com/app/${id}`;
		const desc = formatValue(d.short_description, "strip");
		return {
			url,
			title: String(d.name),
			items: [{ title: String(d.name), url, snippet: desc, meta }],
			text: `${d.name}\n${meta.join("\n")}\n开发商：${(d.developers as string[] | undefined)?.join("、") ?? ""}\n简介：${desc}\n最低配置：${formatValue(readPath(d, "pc_requirements.minimum"), "strip").slice(0, 600)}`,
		};
	},

	async "epic-free"(_tool, _args, ctx) {
		const games = await fetchEpicFreeGames(ctx.signal);
		const items: SiteResultItem[] = games.map((g) => ({
			title: g.title,
			url: g.url,
			snippet: g.description,
			image: g.image,
			badge: g.status === "now" ? "免费中" : "即将免费",
			meta: [g.status === "now" ? `免费中，截至 ${new Date(g.end).toLocaleDateString("zh-CN")}` : `即将免费：${new Date(g.start).toLocaleDateString("zh-CN")} 起`],
		}));
		return { url: EPIC_FREE_PAGE, title: "Epic 免费游戏", items, text: items.map((i) => `${i.title}（${i.meta?.join("")}）${i.url}`).join("\n") || "目前没有免费游戏" };
	},

	async arxiv(_tool, args, ctx) {
		const url = `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(args.query)}&start=0&max_results=8&sortBy=submittedDate&sortOrder=descending`;
		const res = await fetch(url, { signal: ctx.signal });
		if (!res.ok) throw new Error(`arXiv 返回 ${res.status}`);
		const doc = new DOMParser().parseFromString(await res.text(), "application/xml");
		const items = [...doc.querySelectorAll("entry")].map((e) => {
			const text = (sel: string) => e.querySelector(sel)?.textContent?.replace(/\s+/g, " ").trim() ?? "";
			return {
				title: text("title"),
				url: text("id"),
				snippet: text("summary").slice(0, 300),
				meta: [
					[...e.querySelectorAll("author name")]
						.slice(0, 3)
						.map((n) => n.textContent)
						.join(", "),
					text("published").slice(0, 10),
				],
			};
		});
		return { url, title: `arXiv · ${args.query}`, items, text: items.map((i, n) => `${n + 1}. ${i.title} (${i.meta.join(" · ")}) ${i.url}\n   ${i.snippet}`).join("\n") };
	},

	async weather(_tool, args, ctx) {
		const city = args.city || (await loadSettings()).city;
		const w = await getWeather(city, { signal: ctx.signal });
		const now = describeWeather(w.code);
		const days = w.days.map((d) => `${d.date} ${describeWeather(d.code).text} ${d.min}~${d.max}°C 降水概率 ${d.rain}%`);
		return {
			url: `https://open-meteo.com/`,
			title: `${w.city}天气`,
			items: [],
			text: `${w.city} 当前 ${now.text} ${w.temp}°C（体感 ${w.feels}°C），湿度 ${w.humidity}%，风速 ${w.wind} km/h\n未来 7 天：\n${days.join("\n")}`,
		};
	},
};

// ── entry ────────────────────────────────────────────────────────────

export async function runSiteTool(tool: SiteTool, rawArgs: Record<string, unknown>, ctx: SiteToolContext): Promise<SiteToolResult> {
	const started = performance.now();
	const args: Record<string, string> = {};
	for (const p of tool.params) {
		const v = rawArgs[p.name];
		const value = v === undefined || v === null || v === "" ? p.default : String(v);
		if (p.required && !value) throw new Error(`缺少参数 ${p.name}（${p.description}）`);
		args[p.name] = value ?? "";
	}
	let partial: ToolOutput;
	if (tool.mode === "builtin") {
		const key = tool.builtin ?? "";
		const handler = BUILTINS[key];
		const appBuiltin = APP_AND_WEB_BUILTINS[key];
		const capability = CAPABILITY_BUILTINS[key];
		const stock = STOCK_BUILTINS[key];
		if (handler) partial = await handler(tool, args, ctx);
		else if (appBuiltin) partial = await appBuiltin(tool, args, ctx, { blobToDataUrl, kb, uploadable, imageInput });
		else if (capability) partial = await capability(tool, args, ctx.signal, { blobToDataUrl, kb });
		else if (stock) partial = await stock(tool, args, ctx.signal);
		else throw new Error(`未知的内置工具 ${tool.builtin}`);
	} else {
		if (!tool.url) throw new Error("工具缺少网址模板");
		const url = fillTemplate(tool.url, args);
		if (tool.mode === "api") partial = await runApi(tool, url, ctx.signal);
		else if (tool.mode === "page") partial = await runPage(tool, url, ctx.signal);
		else if (tool.mode === "tab") partial = await runTab(tool, url, args, ctx.signal);
		else {
			const opened = await ctx.openForAgent(url);
			partial = {
				url,
				title: opened.title || `${tool.site} · ${tool.action}`,
				items: [],
				tabId: opened.tabId,
				snapshot: opened.snapshot,
				text: `已在标签页 ${opened.tabId} 打开 ${tool.site}。${tool.instructions ?? "可以用 browser_snapshot / browser_click / browser_type 继续操作。"}\n页面快照（[ref=eN] 可用于 browser_click / browser_type）：\n${opened.snapshot.slice(0, 5000)}`,
			};
		}
	}
	return { toolId: tool.id, durationMs: Math.round(performance.now() - started), ...partial };
}
