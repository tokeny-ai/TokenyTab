// Custom site icon upload (resized to crisp <=192px local data URL) and live website icon scraper
// (parses page HTML <link> icons, web app manifest icons, root paths, and HD favicon services).
import { hostname, normalizeUrl } from "./nav";

export interface DiscoveredIcon {
	url: string;
	width: number;
	height: number;
	isSvg: boolean;
	source: "page" | "manifest" | "root" | "service";
	label: string;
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

async function fetchTextWithTimeout(url: string, signal?: AbortSignal): Promise<{ text: string; finalUrl: string } | undefined> {
	const ctrl = new AbortController();
	const onAbort = () => ctrl.abort();
	signal?.addEventListener("abort", onAbort, { once: true });
	const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
	try {
		const res = await fetch(url, { signal: ctrl.signal, redirect: "follow" });
		if (!res.ok) return undefined;
		const text = await res.text();
		return { text: text.slice(0, 300_000), finalUrl: res.url || url };
	} catch {
		return undefined;
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener("abort", onAbort);
	}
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
 * Scrape candidate high-res icons from a target website:
 * 1. Parses the page's HTML <link rel="apple-touch-icon" | "icon" | "mask-icon" | "manifest"> & tile meta.
 * 2. Follows Web App Manifest icons when declared.
 * 3. Includes standard root paths (/apple-touch-icon.png, /favicon.svg, /favicon.ico) and HD icon services.
 * Probes all candidates concurrently and returns verified square-ish icons sorted sharpest-first.
 */
export async function discoverSiteIcons(rawUrl: string, signal?: AbortSignal): Promise<DiscoveredIcon[]> {
	const normalized = normalizeUrl(rawUrl);
	if (!normalized) return [];

	const u = new URL(normalized);
	const origin = u.origin;
	const host = hostname(normalized);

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

	// 1. Fetch & parse the website's own HTML
	const page = await fetchTextWithTimeout(normalized, signal);
	if (page && !signal?.aborted) {
		const doc = new DOMParser().parseFromString(page.text, "text/html");
		const baseHref = doc.querySelector("base[href]")?.getAttribute("href");
		const baseUrl = resolveRelative(baseHref, page.finalUrl) ?? page.finalUrl;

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

		// Web App Manifest icons (often 192px / 512px PNGs)
		const manifestHref = doc.querySelector('link[rel="manifest"]')?.getAttribute("href");
		const manifestUrl = resolveRelative(manifestHref, baseUrl);
		if (manifestUrl && !signal?.aborted) {
			const mf = await fetchTextWithTimeout(manifestUrl, signal);
			if (mf) {
				try {
					const parsed = JSON.parse(mf.text) as { icons?: { src?: string; sizes?: string; type?: string }[] };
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

	if (signal?.aborted) return [];

	// Probe up to 14 best candidates concurrently
	const sortedRaw = raw.sort((a, b) => (b.hintSvg ? 1000 : b.hintSize) - (a.hintSvg ? 1000 : a.hintSize)).slice(0, 14);
	const probed = await Promise.all(sortedRaw.map((c) => probeCandidate(c.url, c.source, c.label, c.hintSvg)));
	if (signal?.aborted) return [];

	const sourceRank: Record<DiscoveredIcon["source"], number> = { page: 4, manifest: 3, root: 2, service: 1 };
	return probed
		.filter((x): x is DiscoveredIcon => !!x)
		.sort((a, b) => {
			const sa = a.isSvg ? 512 : Math.max(a.width, a.height);
			const sb = b.isSvg ? 512 : Math.max(b.width, b.height);
			if (sb !== sa) return sb - sa;
			return sourceRank[b.source] - sourceRank[a.source];
		})
		.slice(0, 8);
}
