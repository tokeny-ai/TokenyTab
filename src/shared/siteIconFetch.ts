// Custom site icon upload (resized to crisp <=192px local data URL) and live website metadata scraper
// (extracts clean site/page title + parses HTML <link> icons, web app manifest, root paths, and HD favicon services).
import { hostname, normalizeUrl } from "./nav";

export interface DiscoveredIcon {
	url: string;
	width: number;
	height: number;
	isSvg: boolean;
	source: "page" | "manifest" | "root" | "service";
	label: string;
}

export interface DiscoveredSiteMeta {
	title?: string;
	icons: DiscoveredIcon[];
}

const MAX_ICON_PX = 192;
const MAX_SVG_BYTES = 64 * 1024;
const FETCH_TIMEOUT_MS = 5000;
const PROBE_TIMEOUT_MS = 4500;

function isPublicHost(host: string): boolean {
	if (!host || !host.includes(".")) return false;
	if (host === "localhost" || host.endsWith(".local")) return false;
	if (/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) return false;
	return true;
}

function blobToDataUrl(blob: Blob): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result || ""));
		reader.onerror = () => reject(reader.error ?? new Error("读取图片失败"));
		reader.readAsDataURL(blob);
	});
}

/** Convert an image Blob/File into a compact, Retina-crisp data URL (<= 192×192 PNG, or raw SVG). */
export async function compressIconBlob(blob: Blob): Promise<string> {
	if (blob.type === "image/svg+xml" && blob.size <= MAX_SVG_BYTES) {
		return blobToDataUrl(blob);
	}
	try {
		const bmp = await createImageBitmap(blob);
		try {
			const maxDim = Math.max(bmp.width, bmp.height);
			const scale = maxDim > MAX_ICON_PX ? MAX_ICON_PX / maxDim : 1;
			const w = Math.max(1, Math.round(bmp.width * scale));
			const h = Math.max(1, Math.round(bmp.height * scale));
			const canvas = document.createElement("canvas");
			canvas.width = w;
			canvas.height = h;
			const ctx = canvas.getContext("2d");
			if (!ctx) return blobToDataUrl(blob);
			ctx.drawImage(bmp, 0, 0, w, h);
			const png = canvas.toDataURL("image/png");
			// If PNG is unusually large (e.g. photographic image), use high-quality WebP instead.
			if (png.length > 90_000) {
				const webp = canvas.toDataURL("image/webp", 0.9);
				if (webp.startsWith("data:image/webp") && webp.length < png.length) return webp;
			}
			return png;
		} finally {
			bmp.close();
		}
	} catch {
		// Fallback for .ico or exotic formats that createImageBitmap may not decode directly:
		// draw via HTMLImageElement or keep raw data URL if small.
		const rawUrl = await blobToDataUrl(blob);
		if (rawUrl.length <= 140_000) return rawUrl;
		throw new Error("不支持该图片格式或文件过大，请换用 PNG / SVG / JPG / WebP 图标");
	}
}

/** Read a user-selected local icon file into a compact data URL ready for storage. */
export async function readUploadedIcon(file: File): Promise<string> {
	if (file.size > 5 * 1024 * 1024) throw new Error("图片文件超过 5MB，请选择更小的图标文件");
	if (file.type && !file.type.startsWith("image/") && !/\.(ico|svg|png|jpe?g|webp|gif)$/i.test(file.name)) {
		throw new Error("请选择图片文件（PNG / SVG / JPG / WebP / ICO）");
	}
	return compressIconBlob(file);
}

/** Fetch a remote icon URL and inline it as a local data URL so it loads offline in 0ms; falls back to the URL. */
export async function inlineIconAsDataUrl(url: string): Promise<string> {
	if (url.startsWith("data:")) return url;
	try {
		const ctrl = new AbortController();
		const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
		try {
			const res = await fetch(url, { signal: ctrl.signal, credentials: "omit" });
			if (!res.ok) return url;
			const blob = await res.blob();
			if (!blob.size || blob.size > 2 * 1024 * 1024) return url;
			return await compressIconBlob(blob);
		} finally {
			clearTimeout(timer);
		}
	} catch {
		return url;
	}
}

function resolveRelative(href: string | null | undefined, base: string): string | undefined {
	if (!href) return undefined;
	const trimmed = href.trim();
	if (!trimmed || trimmed.startsWith("javascript:")) return undefined;
	if (trimmed.startsWith("data:image/")) return trimmed;
	try {
		const u = new URL(trimmed, base);
		return /^https?:$/i.test(u.protocol) ? u.toString() : undefined;
	} catch {
		return undefined;
	}
}

function parseMaxSize(sizesAttr: string | null | undefined): number {
	if (!sizesAttr) return 0;
	if (/any/i.test(sizesAttr)) return 512;
	let best = 0;
	for (const m of sizesAttr.matchAll(/(\d+)\s*[xX×]\s*(\d+)/g)) {
		best = Math.max(best, Number(m[1]), Number(m[2]));
	}
	return best;
}

function detectHtmlCharset(contentType: string | null, headBytes: Uint8Array): string {
	const headerMatch = contentType?.match(/charset\s*=\s*["']?([A-Za-z0-9_-]+)/i);
	if (headerMatch?.[1]) return headerMatch[1].toLowerCase();
	const asciiHead = new TextDecoder("latin1").decode(headBytes);
	const metaMatch =
		asciiHead.match(/<meta[^>]+charset\s*=\s*["']?\s*([A-Za-z0-9_-]+)/i) ??
		asciiHead.match(/<meta[^>]+content\s*=\s*["'][^"']*charset=([A-Za-z0-9_-]+)/i);
	return metaMatch?.[1]?.toLowerCase() || "utf-8";
}

function decodeHtmlBytes(bytes: Uint8Array, contentType: string | null): string {
	const charset = detectHtmlCharset(contentType, bytes.subarray(0, 4096));
	try {
		return new TextDecoder(charset).decode(bytes);
	} catch {
		return new TextDecoder("utf-8").decode(bytes);
	}
}

async function fetchTextWithTimeout(url: string, signal?: AbortSignal): Promise<{ text: string; finalUrl: string } | undefined> {
	const ctrl = new AbortController();
	const onAbort = () => ctrl.abort();
	signal?.addEventListener("abort", onAbort, { once: true });
	const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
	try {
		const res = await fetch(url, { signal: ctrl.signal, redirect: "follow" });
		if (!res.ok) return undefined;
		const buf = await res.arrayBuffer();
		const slice = new Uint8Array(buf, 0, Math.min(buf.byteLength, 300_000));
		const text = decodeHtmlBytes(slice, res.headers.get("content-type"));
		return { text, finalUrl: res.url || url };
	} catch {
		return undefined;
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener("abort", onAbort);
	}
}

const JUNK_TITLE_RE =
	/^(just a moment|attention required|access denied|permission denied|security check|verify you are human|one moment|redirecting|loading|untitled|index of \/|welcome to nginx|400\b|401\b|403\b|404\b|500\b|502\b|503\b|error\b|cloudflare|安全验证|人机验证|访问验证|滑动验证|验证码|页面不存在|找不到页面|正在跳转|加载中|请稍候)/i;

const GENERIC_SUBPAGE_HEAD_RE = /^(docs|documentation|overview|home|index|dashboard|console|login|sign in|portal|文档|首页|概览|控制台|管理后台|工作台|登录)$/i;

function stripNotificationBadge(raw: string): string {
	return raw
		.replace(/^\s*(?:\(\d+\+?\)|（\d+\+?[^）]{0,6}）|\[\d+\+?\])\s*/, "")
		.replace(/\s+/g, " ")
		.trim();
}

function isUsableTitle(s: string | undefined | null): s is string {
	if (!s) return false;
	const cleaned = stripNotificationBadge(s);
	if (!cleaned || cleaned.length > 120) return false;
	if (cleaned.includes("\uFFFD")) return false;
	if (/^https?:\/\//i.test(cleaned)) return false;
	if (JUNK_TITLE_RE.test(cleaned)) return false;
	return true;
}

function domainStem(host: string): string {
	const parts = host.toLowerCase().split(".").filter(Boolean);
	if (parts.length <= 1) return parts[0] ?? "";
	const multiTld = parts.length >= 3 && /^(com|net|org|gov|edu|ac|co)$/.test(parts[parts.length - 2]);
	const stem = parts[parts.length - (multiTld ? 3 : 2)] ?? parts[0];
	return stem.replace(/[^a-z0-9\u4e00-\u9fa5]/g, "");
}

/** Turn a raw HTML `<title>` or meta name into a concise, human-friendly navigation tile label. */
export function cleanSiteTitle(raw: string, targetUrl: string): string {
	let s = stripNotificationBadge(raw);
	if (!s) return "";
	let isRoot = true;
	try {
		const u = new URL(targetUrl);
		isRoot = (u.pathname === "/" || u.pathname === "") && !u.search;
	} catch {
		/* ignore */
	}
	const host = hostname(targetUrl);
	const stem = domainStem(host);

	// Split on standard title separators: " - ", " | ", " — ", " – ", " · ", " _ ", " :: "
	const parts = s
		.split(/\s+(?:[-–—|_·•]|::)\s+|\s*[:：]\s+(?=.{4,})/)
		.map((p) => p.trim())
		.filter((p) => p.length >= 2 && !JUNK_TITLE_RE.test(p));

	if (parts.length >= 2) {
		if (isRoot) {
			// On a root homepage, prefer the segment matching the brand/domain stem (e.g. "Where the world builds software · GitHub" -> "GitHub"),
			// otherwise the concise primary brand segment (e.g. "知乎 - 有问题，就会有答案" -> "知乎").
			const brandMatch = stem.length >= 2
				? parts.find((p) => p.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]/g, "") === stem)
				: undefined;
			if (brandMatch && brandMatch.length <= 24) {
				s = brandMatch;
			} else if (parts[0].length <= 20) {
				s = parts[0];
			} else {
				const shortest = [...parts].sort((a, b) => a.length - b.length)[0];
				s = shortest.length <= 20 ? shortest : parts[0];
			}
		} else {
			// On a specific subpage (e.g. "tokeny-ai/TokenyTab · GitHub" or "useState – React"), keep the page subject unless it is too generic.
			s = GENERIC_SUBPAGE_HEAD_RE.test(parts[0]) && parts.length >= 2 ? `${parts[1]} ${parts[0]}` : parts[0];
		}
	}

	// Trim trailing kaomoji/slogan clutter on homepages like "哔哩哔哩 (゜-゜)つロ 干杯~-bilibili"
	if (isRoot) {
		const cjkLead = s.match(/^([\u4e00-\u9fa5A-Za-z0-9]{2,12})\s*[(（【]/);
		if (cjkLead?.[1] && s.length > 14) s = cjkLead[1];
	}

	return s.length > 32 ? `${s.slice(0, 31).trimEnd()}…` : s;
}

function samePageKey(url: string): string {
	try {
		const u = new URL(url);
		return `${u.hostname.replace(/^www\./, "").toLowerCase()}${u.pathname.replace(/\/+$/, "")}${u.search}`;
	} catch {
		return url.trim().toLowerCase();
	}
}

async function findOpenTabTitle(normalizedUrl: string): Promise<string | undefined> {
	try {
		if (typeof chrome === "undefined" || !chrome.tabs?.query) return undefined;
		const key = samePageKey(normalizedUrl);
		const tabs = await chrome.tabs.query({});
		for (const tab of tabs) {
			if (!tab.url || !tab.title) continue;
			if (samePageKey(tab.url) === key && isUsableTitle(tab.title)) {
				const cleaned = cleanSiteTitle(tab.title, normalizedUrl);
				if (cleaned) return cleaned;
			}
		}
	} catch {
		/* ignore tabs query errors */
	}
	return undefined;
}

function extractTitleFromDoc(
	doc: Document,
	targetUrl: string,
	manifestMeta?: { name?: string; short_name?: string },
): string | undefined {
	let isRoot = true;
	try {
		const u = new URL(targetUrl);
		isRoot = (u.pathname === "/" || u.pathname === "") && !u.search;
	} catch {
		/* ignore */
	}

	const metaContent = (selector: string) => doc.querySelector(selector)?.getAttribute("content")?.trim();
	const appTitle = metaContent('meta[name="apple-mobile-web-app-title"]') || metaContent('meta[name="application-name"]');
	const ogSiteName = metaContent('meta[property="og:site_name"]');
	const ogTitle = metaContent('meta[property="og:title"]') || metaContent('meta[name="twitter:title"]');
	const docTitle = doc.querySelector("title")?.textContent?.trim();
	const h1Title = doc.querySelector("h1")?.textContent?.trim();

	const orderedCandidates = isRoot
		? [
				manifestMeta?.short_name,
				appTitle,
				ogSiteName,
				manifestMeta?.name,
				docTitle,
				ogTitle,
				h1Title && h1Title.length <= 24 ? h1Title : undefined,
			]
		: [
				ogTitle,
				docTitle,
				h1Title && h1Title.length <= 32 ? h1Title : undefined,
				appTitle,
				ogSiteName,
				manifestMeta?.short_name,
			];

	const hostNoTld = hostname(targetUrl).toLowerCase();
	for (const raw of orderedCandidates) {
		if (!isUsableTitle(raw)) continue;
		const cleaned = cleanSiteTitle(raw, targetUrl);
		if (!cleaned || cleaned.toLowerCase() === hostNoTld) continue;
		return cleaned;
	}
	// Accept a title matching hostname if nothing more descriptive was found
	for (const raw of orderedCandidates) {
		if (!isUsableTitle(raw)) continue;
		const cleaned = cleanSiteTitle(raw, targetUrl);
		if (cleaned) return cleaned;
	}
	return undefined;
}

function probeCandidate(
	url: string,
	source: DiscoveredIcon["source"],
	label: string,
	hintSvg: boolean,
): Promise<DiscoveredIcon | undefined> {
	return new Promise((resolve) => {
		const img = new Image();
		img.referrerPolicy = "no-referrer";
		const timer = setTimeout(() => {
			img.onload = img.onerror = null;
			resolve(undefined);
		}, PROBE_TIMEOUT_MS);
		img.onload = () => {
			clearTimeout(timer);
			const w = img.naturalWidth;
			const h = img.naturalHeight;
			const isSvg = hintSvg || /\.svg(\?|$)/i.test(url) || url.startsWith("data:image/svg");
			if (!isSvg && (w < 16 || h < 16)) return resolve(undefined);
			// Reject wide banners (e.g. 1200×630 og:image) — only keep square-ish icon ratios.
			const ratio = h > 0 ? w / h : 1;
			if (w > 0 && h > 0 && (ratio < 0.65 || ratio > 1.5)) return resolve(undefined);
			resolve({ url, width: w, height: h, isSvg, source, label });
		};
		img.onerror = () => {
			clearTimeout(timer);
			resolve(undefined);
		};
		img.src = url;
	});
}

/**
 * Scrape site title and candidate high-res icons from a target website:
 * 1. Checks open browser tabs for an instant JS-rendered title match (handles SPAs & logged-in pages).
 * 2. Parses the page's HTML `<title>`, OpenGraph/application meta tags, and `<link>` icons (charset-aware).
 * 3. Follows Web App Manifest `short_name` / `name` and icons when declared.
 * 4. Includes standard root paths (`/apple-touch-icon.png`, `/favicon.svg`, `/favicon.ico`) and HD icon services.
 * Fires `onTitle` as soon as a clean title is resolved (before image probing finishes) for snappy UI auto-fill.
 */
export async function discoverSiteMeta(
	rawUrl: string,
	signal?: AbortSignal,
	onTitle?: (title: string) => void,
): Promise<DiscoveredSiteMeta> {
	const normalized = normalizeUrl(rawUrl);
	if (!normalized) return { icons: [] };

	const u = new URL(normalized);
	const origin = u.origin;
	const host = hostname(normalized);

	let discoveredTitle: string | undefined;
	const emitTitle = (candidate: string | undefined) => {
		if (!candidate || signal?.aborted) return;
		discoveredTitle = candidate;
		onTitle?.(candidate);
	};

	const tabTitlePromise = findOpenTabTitle(normalized);

	interface RawCandidate {
		url: string;
		source: DiscoveredIcon["source"];
		label: string;
		hintSize: number;
		hintSvg: boolean;
	}
	const raw: RawCandidate[] = [];
	const seen = new Set<string>();
	const add = (url: string | undefined, source: DiscoveredIcon["source"], label: string, hintSize = 0, hintSvg = false) => {
		if (!url || seen.has(url)) return;
		seen.add(url);
		raw.push({ url, source, label, hintSize, hintSvg: hintSvg || /\.svg(\?|$)/i.test(url) });
	};

	const tabTitle = await tabTitlePromise;
	if (tabTitle) emitTitle(tabTitle);

	// 1. Fetch & parse the website's own HTML
	const page = await fetchTextWithTimeout(normalized, signal);
	if (page && !signal?.aborted) {
		const doc = new DOMParser().parseFromString(page.text, "text/html");
		const baseHref = doc.querySelector("base[href]")?.getAttribute("href");
		const baseUrl = resolveRelative(baseHref, page.finalUrl) ?? page.finalUrl;

		// Emit preliminary HTML title right away if no open-tab title matched yet
		if (!discoveredTitle) {
			const htmlTitle = extractTitleFromDoc(doc, page.finalUrl);
			if (htmlTitle) emitTitle(htmlTitle);
		}

		// <link> icons
		for (const link of doc.querySelectorAll("link[rel][href]")) {
			const rel = (link.getAttribute("rel") || "").toLowerCase();
			const href = link.getAttribute("href");
			const type = (link.getAttribute("type") || "").toLowerCase();
			const sizes = parseMaxSize(link.getAttribute("sizes"));
			if (rel.includes("apple-touch-icon")) {
				add(resolveRelative(href, baseUrl), "page", "网站高清图标", Math.max(sizes, 180), type.includes("svg"));
			} else if (/\bicon\b/.test(rel) || rel.includes("shortcut")) {
				add(resolveRelative(href, baseUrl), "page", "网站图标", sizes, type.includes("svg"));
			} else if (rel.includes("mask-icon")) {
				add(resolveRelative(href, baseUrl), "page", "网站矢量图标", 256, true);
			}
		}

		// Tile / square meta icon
		const msTile = doc.querySelector('meta[name="msapplication-TileImage"]')?.getAttribute("content");
		add(resolveRelative(msTile, baseUrl), "page", "磁贴图标", 144, false);

		// Web App Manifest name + icons (often 192px / 512px PNGs)
		const manifestHref = doc.querySelector('link[rel="manifest"]')?.getAttribute("href");
		const manifestUrl = resolveRelative(manifestHref, baseUrl);
		if (manifestUrl && !signal?.aborted) {
			const mf = await fetchTextWithTimeout(manifestUrl, signal);
			if (mf) {
				try {
					const parsed = JSON.parse(mf.text) as {
						name?: string;
						short_name?: string;
						icons?: { src?: string; sizes?: string; type?: string }[];
					};
					if (!tabTitle) {
						const refinedTitle = extractTitleFromDoc(doc, page.finalUrl, parsed);
						if (refinedTitle && refinedTitle !== discoveredTitle) emitTitle(refinedTitle);
					}
					for (const ic of (parsed.icons ?? []).slice(0, 8)) {
						add(
							resolveRelative(ic.src, mf.finalUrl),
							"manifest",
							"应用清单图标",
							parseMaxSize(ic.sizes),
							(ic.type ?? "").includes("svg"),
						);
					}
				} catch {
					/* invalid manifest JSON */
				}
			}
		}
	}

	// 2. Standard root paths & HD fallback services
	add(`${origin}/apple-touch-icon.png`, "root", "站点 Touch 图标", 180, false);
	add(`${origin}/favicon.svg`, "root", "站点矢量图标", 256, true);
	add(`${origin}/favicon.png`, "root", "站点图标", 64, false);
	add(`${origin}/favicon.ico`, "root", "站点 Favicon", 32, false);
	if (isPublicHost(host)) {
		add(`https://icon.horse/icon/${encodeURIComponent(host)}`, "service", "高清图标源", 128, false);
		add(
			`https://t0.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=${encodeURIComponent(`https://${host}`)}&size=128`,
			"service",
			"Google 图标源",
			128,
			false,
		);
	}

	if (signal?.aborted) return { title: discoveredTitle, icons: [] };

	// Probe up to 14 best candidates concurrently
	const sortedRaw = raw.sort((a, b) => (b.hintSvg ? 1000 : b.hintSize) - (a.hintSvg ? 1000 : a.hintSize)).slice(0, 14);
	const probed = await Promise.all(sortedRaw.map((c) => probeCandidate(c.url, c.source, c.label, c.hintSvg)));
	if (signal?.aborted) return { title: discoveredTitle, icons: [] };

	const sourceRank: Record<DiscoveredIcon["source"], number> = { page: 4, manifest: 3, root: 2, service: 1 };
	const icons = probed
		.filter((x): x is DiscoveredIcon => !!x)
		.sort((a, b) => {
			const sa = a.isSvg ? 512 : Math.max(a.width, a.height);
			const sb = b.isSvg ? 512 : Math.max(b.width, b.height);
			if (sb !== sa) return sb - sa;
			return sourceRank[b.source] - sourceRank[a.source];
		})
		.slice(0, 8);
	return { title: discoveredTitle, icons };
}

export async function discoverSiteIcons(rawUrl: string, signal?: AbortSignal): Promise<DiscoveredIcon[]> {
	const res = await discoverSiteMeta(rawUrl, signal);
	return res.icons;
}
