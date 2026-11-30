import { type CSSProperties, type ReactNode, type SyntheticEvent, useEffect, useMemo, useState } from "react";
import { findBrandIcon } from "../../shared/brandIcons";
import { parseColor } from "../../shared/cardColor";
import { faviconUrl, hostname } from "../../shared/nav";

const FAVICON_SIZE = 64;
const SIG_SIZE = 16;
const SAMPLE_SIZE = 32;
const HD_STORE_KEY = "tt-hd-icons-v1";
const HD_STORE_MAX = 240;

type RGB = [number, number, number];
type IconKind = "glyph" | "full-cover" | "full-pad";

interface IconPalette {
	/** Dominant sampled or fallback accent hex (also drives `--c` for soft/glass icon fill). */
	accent: string;
	lightBg: string;
	darkBg: string;
	/** How the icon sits inside the tile: transparent logo, full-bleed square, or rounded colored badge. */
	kind: IconKind;
	/** True when the favicon has a baked-in opaque white square background (blended cleanly in light mode). */
	whiteBox?: boolean;
}

/** Session caches so modals, grid tiles and navigation bars share resolved HD URLs and palettes instantly. */
const resolvedIconCache = new Map<string, string>();
const resolvedPaletteCache = new Map<string, IconPalette>();
const hdProbedHosts = new Set<string>();
const failedHosts = new Set<string>();

/** Hydrate persisted HD icon URLs (e.g. icon.horse 256px / apple-touch-icon) so reopening a tab is instant HD. */
(function hydrateHdCache() {
	try {
		const raw = localStorage.getItem(HD_STORE_KEY);
		if (!raw) return;
		const parsed = JSON.parse(raw) as Record<string, string>;
		for (const [host, url] of Object.entries(parsed)) {
			if (typeof url === "string" && /^https?:\/\//i.test(url)) {
				resolvedIconCache.set(host, url);
				hdProbedHosts.add(host);
			}
		}
	} catch {
		/* ignore storage errors */
	}
})();

function persistHdIcon(host: string, url: string): void {
	try {
		const raw = localStorage.getItem(HD_STORE_KEY);
		const map: Record<string, string> = raw ? (JSON.parse(raw) as Record<string, string>) : {};
		map[host] = url;
		const keys = Object.keys(map);
		if (keys.length > HD_STORE_MAX) {
			for (const k of keys.slice(0, keys.length - HD_STORE_MAX)) delete map[k];
		}
		localStorage.setItem(HD_STORE_KEY, JSON.stringify(map));
	} catch {
		/* ignore storage errors */
	}
}

const mixRgb = (a: RGB, b: RGB, t: number): RGB => [
	Math.round(a[0] + (b[0] - a[0]) * t),
	Math.round(a[1] + (b[1] - a[1]) * t),
	Math.round(a[2] + (b[2] - a[2]) * t),
];
const toHex = ([r, g, b]: RGB) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
const rgbDist = (a: RGB, b: RGB) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function rgbToHsl([r, g, b]: RGB): [number, number, number] {
	const rn = r / 255;
	const gn = g / 255;
	const bn = b / 255;
	const max = Math.max(rn, gn, bn);
	const min = Math.min(rn, gn, bn);
	const l = (max + min) / 2;
	if (max === min) return [0, 0, l];
	const d = max - min;
	const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
	let h = 0;
	if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
	else if (max === gn) h = ((bn - rn) / d + 2) / 6;
	else h = ((rn - gn) / d + 4) / 6;
	return [h * 360, s, l];
}

function relLum([r, g, b]: RGB): number {
	return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function isPublicHost(host: string): boolean {
	if (!host || !host.includes(".")) return false;
	if (host === "localhost" || host.endsWith(".local")) return false;
	if (/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) return false;
	return true;
}

/** Modern, clean, flat-porcelain tint for a transparent logo (no 2012 candy gradient or heavy border ring). */
function glyphPalette(dom: RGB, iconLum = 0.45, whiteBox = false): IconPalette {
	// Light mode: crisp, airy porcelain with a refined 9–12% whisper of the icon's hue.
	const lightSurface = mixRgb(dom, [255, 255, 255], whiteBox ? 0.92 : 0.89);
	// Dark mode: sleek muted jewel slate for vivid icons; bright neutral surface if the logo itself is dark.
	const darkNeedsLift = iconLum < 0.22 && !whiteBox;
	const darkSurface = darkNeedsLift ? mixRgb(dom, [238, 241, 248], 0.82) : mixRgb(dom, [28, 31, 42], 0.78);
	return {
		accent: toHex(dom),
		lightBg: toHex(lightSurface),
		darkBg: toHex(darkSurface),
		kind: "glyph",
		whiteBox,
	};
}

/**
 * Sample pixels from a loaded image or bitmap to classify it:
 * 1. Full-bleed square or rounded-square app icon (e.g. 小红书, Tokeny, 百度统计, 豆瓣, 即刻, 抖音):
 *    matches the tile background seamlessly to the icon's own color so there is ZERO double-box.
 * 2. Transparent-background logo (e.g. 哔哩哔哩, DeepSeek, GitHub, 日志):
 *    picks a crisp, modern, lightly hue-tinted porcelain surface with guaranteed legibility.
 */
function sampleFaviconPalette(img: CanvasImageSource): IconPalette | undefined {
	try {
		const canvas = document.createElement("canvas");
		canvas.width = canvas.height = SAMPLE_SIZE;
		const ctx = canvas.getContext("2d", { willReadFrequently: true });
		if (!ctx) return undefined;
		ctx.drawImage(img, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
		const { data } = ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);

		const N = SAMPLE_SIZE;
		const px = (x: number, y: number): [number, number, number, number] => {
			const i = (y * N + x) * 4;
			return [data[i], data[i + 1], data[i + 2], data[i + 3]];
		};

		// Sample the 4 corners and 8 perimeter midpoints (inset by 2px so anti-aliased squircle edges are sampled cleanly).
		const corners = [px(1, 1), px(N - 2, 1), px(1, N - 2), px(N - 2, N - 2)];
		const edges = [
			px(Math.floor(N * 0.5), 2),
			px(Math.floor(N * 0.5), N - 3),
			px(2, Math.floor(N * 0.5)),
			px(N - 3, Math.floor(N * 0.5)),
			px(Math.floor(N * 0.3), 2),
			px(Math.floor(N * 0.7), 2),
			px(Math.floor(N * 0.3), N - 3),
			px(Math.floor(N * 0.7), N - 3),
		];

		let borderTotal = 0;
		let borderWhite = 0;
		let innerTotal = 0;
		let innerOpaque = 0;

		const BINS = 18;
		const binW = new Float64Array(BINS);
		const binR = new Float64Array(BINS);
		const binG = new Float64Array(BINS);
		const binB = new Float64Array(BINS);

		let visibleCount = 0;
		let lumSum = 0;
		let nonWhiteCount = 0;
		let nonWhiteLumSum = 0;

		for (let y = 0; y < N; y++) {
			for (let x = 0; x < N; x++) {
				const [r, g, b, a] = px(x, y);
				const nearWhite = a >= 200 && r >= 236 && g >= 236 && b >= 236;
				if (x === 0 || y === 0 || x === N - 1 || y === N - 1) {
					borderTotal++;
					if (nearWhite) borderWhite++;
				}
				if (x >= 4 && x < N - 4 && y >= 4 && y < N - 4) {
					innerTotal++;
					if (a >= 180) innerOpaque++;
				}
				if (a < 110) continue;
				const rgb: RGB = [r, g, b];
				const lum = relLum(rgb);
				visibleCount++;
				lumSum += lum;
				if (!nearWhite) {
					nonWhiteCount++;
					nonWhiteLumSum += lum;
				}
				const [h, s, l] = rgbToHsl(rgb);
				if (s >= 0.18 && l >= 0.1 && l <= 0.92) {
					const bin = Math.floor((((h % 360) + 360) % 360) / (360 / BINS)) % BINS;
					const weight = (a / 255) * s ** 1.35 * (1 - Math.abs(l - 0.5) * 0.65);
					binW[bin] += weight;
					binR[bin] += r * weight;
					binG[bin] += g * weight;
					binB[bin] += b * weight;
				}
			}
		}

		if (visibleCount === 0) return undefined;
		const cornerWhite = corners.filter(([r, g, b, a]) => a >= 200 && r >= 236 && g >= 236 && b >= 236).length;
		const cornerOpaque = corners.filter(([, , , a]) => a >= 220).length;
		const whiteBox = cornerWhite >= 3 && borderWhite / borderTotal > 0.65;
		const iconLum = nonWhiteCount > 0 ? nonWhiteLumSum / nonWhiteCount : lumSum / visibleCount;

		// Check whether the favicon is already a full-bleed app icon (colored or dark square / rounded badge).
		const opaqueEdges = edges.filter(([, , , a]) => a >= 210);
		if (!whiteBox && opaqueEdges.length >= 6 && innerOpaque / innerTotal > 0.85) {
			const edgeAvg: RGB = [
				Math.round(opaqueEdges.reduce((s, c) => s + c[0], 0) / opaqueEdges.length),
				Math.round(opaqueEdges.reduce((s, c) => s + c[1], 0) / opaqueEdges.length),
				Math.round(opaqueEdges.reduce((s, c) => s + c[2], 0) / opaqueEdges.length),
			];
			const uniform = opaqueEdges.filter((c) => rgbDist([c[0], c[1], c[2]], edgeAvg) < 42).length >= opaqueEdges.length - 1;
			const [, edgeSat, edgeLight] = rgbToHsl(edgeAvg);
			const isColoredOrDarkBadge = edgeSat >= 0.22 || edgeLight <= 0.24;
			if (uniform && isColoredOrDarkBadge) {
				const bgHex = toHex(edgeAvg);
				return {
					accent: bgHex,
					lightBg: bgHex,
					darkBg: bgHex,
					// Full opaque square fills 100% edge-to-edge; pre-rounded badge fills 88% seamlessly into its matched tile.
					kind: cornerOpaque === 4 ? "full-cover" : "full-pad",
				};
			}
		}

		// Pick the strongest hue cluster for transparent logos.
		let bestBin = -1;
		let bestScore = 0;
		let totalChromW = 0;
		for (let i = 0; i < BINS; i++) totalChromW += binW[i];
		for (let i = 0; i < BINS; i++) {
			const prev = (i + BINS - 1) % BINS;
			const next = (i + 1) % BINS;
			const score = binW[i] + (binW[prev] + binW[next]) * 0.45;
			if (score > bestScore) {
				bestScore = score;
				bestBin = i;
			}
		}

		if (bestBin >= 0 && totalChromW > visibleCount * 0.018 && binW[bestBin] > 0) {
			const prev = (bestBin + BINS - 1) % BINS;
			const next = (bestBin + 1) % BINS;
			const w = binW[bestBin] + binW[prev] * 0.35 + binW[next] * 0.35;
			const dom: RGB = [
				Math.round((binR[bestBin] + binR[prev] * 0.35 + binR[next] * 0.35) / w),
				Math.round((binG[bestBin] + binG[prev] * 0.35 + binG[next] * 0.35) / w),
				Math.round((binB[bestBin] + binB[prev] * 0.35 + binB[next] * 0.35) / w),
			];
			return glyphPalette(dom, iconLum, whiteBox);
		}

		// Monochrome logo (GitHub, V2EX, Notion, white logos): clean modern neutral porcelain/slate.
		if (iconLum > 0.78 && !whiteBox) {
			return { accent: "#4a5268", lightBg: "#252936", darkBg: "#262a38", kind: "glyph" };
		}
		if (iconLum <= 0.35 && !whiteBox) {
			return { accent: "#5a6378", lightBg: "#f6f7fa", darkBg: "#e6eaf2", kind: "glyph" };
		}
		return { accent: "#6b7388", lightBg: "#f6f7fa", darkBg: "#252936", kind: "glyph", whiteBox };
	} catch {
		return undefined;
	}
}

function fallbackPalette(color: string): IconPalette | undefined {
	const rgb = parseColor(color);
	return rgb ? glyphPalette(rgb) : undefined;
}

const inflightSample = new Map<string, Promise<IconPalette | undefined>>();

/** Fetch a cross-origin favicon as a blob and sample its pixels via ImageBitmap when direct canvas read is tainted. */
function sampleRemoteFavicon(host: string, url: string): Promise<IconPalette | undefined> {
	const existing = inflightSample.get(host);
	if (existing) return existing;
	const p = (async () => {
		try {
			const res = await fetch(url);
			if (!res.ok) return undefined;
			const blob = await res.blob();
			const bmp = await createImageBitmap(blob);
			try {
				const sampled = sampleFaviconPalette(bmp);
				if (sampled) resolvedPaletteCache.set(host, sampled);
				return sampled;
			} finally {
				bmp.close();
			}
		} catch {
			return undefined;
		} finally {
			inflightSample.delete(host);
		}
	})();
	inflightSample.set(host, p);
	return p;
}

const inflightHd = new Map<string, Promise<string | undefined>>();

/** Load a candidate URL off-DOM and verify it is a genuine high-resolution square-ish icon (>= 64px). */
function probeImage(url: string, minPx: number): Promise<string | undefined> {
	return new Promise((resolve) => {
		const img = new Image();
		img.referrerPolicy = "no-referrer";
		const timer = setTimeout(() => {
			img.onload = img.onerror = null;
			resolve(undefined);
		}, 4500);
		img.onload = () => {
			clearTimeout(timer);
			const w = img.naturalWidth;
			const h = img.naturalHeight;
			const ratio = h > 0 ? w / h : 0;
			resolve(w >= minPx && h >= minPx && ratio >= 0.7 && ratio <= 1.4 ? url : undefined);
		};
		img.onerror = () => {
			clearTimeout(timer);
			resolve(undefined);
		};
		img.src = url;
	});
}

/**
 * Chrome's local `/_favicon/` often upscales blurry 16px/32px tab icons. Probe true HD sources (icon.horse 128–256px,
 * site apple-touch-icon.png, Google faviconV2 128px) quietly in the background and upgrade once a >=64px crisp icon responds.
 */
function upgradeToHdIcon(host: string, origin: string): Promise<string | undefined> {
	if (hdProbedHosts.has(host)) return Promise.resolve(undefined);
	const existing = inflightHd.get(host);
	if (existing) return existing;
	const urls: [string, number][] = [];
	if (isPublicHost(host)) urls.push([`https://icon.horse/icon/${encodeURIComponent(host)}`, 64]);
	if (origin) urls.push([`${origin}/apple-touch-icon.png`, 64]);
	if (isPublicHost(host)) {
		urls.push([
			`https://t0.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=${encodeURIComponent(`https://${host}`)}&size=128`,
			64,
		]);
	}
	const p = (async () => {
		try {
			for (const [u, minPx] of urls) {
				const ok = await probeImage(u, minPx);
				if (ok) {
					hdProbedHosts.add(host);
					resolvedIconCache.set(host, ok);
					persistHdIcon(host, ok);
					return ok;
				}
			}
			hdProbedHosts.add(host);
			return undefined;
		} finally {
			inflightHd.delete(host);
		}
	})();
	inflightHd.set(host, p);
	return p;
}

export function signature(img: HTMLImageElement): string {
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = SIG_SIZE;
	const ctx = canvas.getContext("2d");
	if (!ctx) return "";
	ctx.drawImage(img, 0, 0, SIG_SIZE, SIG_SIZE);
	return canvas.toDataURL();
}

let defaultSignature: Promise<string> | undefined;

/** Chrome's favicon cache answers unknown pages with a generic globe; fingerprint it once to detect "no favicon". */
export function genericFaviconSignature(): Promise<string> {
	if (defaultSignature) return defaultSignature;
	const { promise, resolve } = Promise.withResolvers<string>();
	const img = new Image();
	img.onload = () => resolve(signature(img));
	img.onerror = () => resolve("");
	img.src = faviconUrl("https://no-favicon.invalid/", FAVICON_SIZE);
	defaultSignature = promise;
	return promise;
}

function pageOrigin(pageUrl: string): string {
	try {
		const u = new URL(pageUrl);
		return /^https?:$/i.test(u.protocol) ? u.origin : "";
	} catch {
		return "";
	}
}

/**
 * Ordered favicon sources (for domains not covered by the built-in vector brand icon pack):
 * 0. Chrome local cache (/_favicon/): instant (0ms) for visited sites; upgraded to HD in background.
 * 1. icon.horse: parses <link rel="apple-touch-icon"> & web manifests (returns crisp 96–256px PNGs).
 * 2. Site's own /apple-touch-icon.png: direct 180px Retina icon.
 * 3. Site's own /favicon.ico: direct fallback.
 * 4. Google faviconV2 (128px): final HD fallback.
 */
function iconCandidates(pageUrl: string): string[] {
	const list: string[] = [faviconUrl(pageUrl, FAVICON_SIZE)];
	const origin = pageOrigin(pageUrl);
	const host = hostname(pageUrl);
	if (isPublicHost(host)) list.push(`https://icon.horse/icon/${encodeURIComponent(host)}`);
	if (origin) list.push(`${origin}/apple-touch-icon.png`);
	if (origin) list.push(`${origin}/favicon.ico`);
	if (isPublicHost(host)) {
		list.push(
			`https://t0.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=${encodeURIComponent(`https://${host}`)}&size=128`,
		);
	}
	return list;
}

/**
 * `.site-icon`:
 * 0. If the user uploaded or scraped a custom `icon`, render it directly (with automatic pixel palette sampling).
 * 1. For 60+ popular Chinese & global sites, renders a built-in crisp vector SVG on a curated modern brand tile (0ms, Retina-sharp).
 * 2. For all other sites, renders Chrome's local favicon immediately, silently upgrades to a 128–256px HD icon (icon.horse /
 *    apple-touch-icon / faviconV2, persisted in localStorage), and samples its pixels for seamless full-bleed or clean tint styling.
 */
export function SiteIcon({ url, icon, color, letter, children }: { url: string; icon?: string; color: string; letter: string; children?: ReactNode }) {
	const host = hostname(url);
	const customSrc = icon?.trim() || undefined;
	const customKey = customSrc ? `custom:${customSrc.length}:${customSrc.slice(0, 64)}:${customSrc.slice(-32)}` : "";
	const [customBroken, setCustomBroken] = useState(false);
	const [customReady, setCustomReady] = useState(false);
	const [customPalette, setCustomPalette] = useState<IconPalette | undefined>(() => (customKey ? resolvedPaletteCache.get(customKey) : undefined));

	useEffect(() => {
		setCustomBroken(false);
		setCustomReady(false);
		setCustomPalette(customKey ? resolvedPaletteCache.get(customKey) : undefined);
	}, [customKey]);

	const useCustom = !!customSrc && !customBroken;
	const brand = useMemo(() => (useCustom ? undefined : findBrandIcon(host)), [useCustom, host]);
	const origin = useMemo(() => pageOrigin(url), [url]);
	const candidates = useMemo(() => iconCandidates(url), [url]);
	const cached = resolvedIconCache.get(host);

	const [tier, setTier] = useState(() => (cached ? -1 : failedHosts.has(host) ? candidates.length : 0));
	const [hdSrc, setHdSrc] = useState<string | undefined>(() => cached);
	const [ready, setReady] = useState(() => !!cached);
	const [palette, setPalette] = useState<IconPalette | undefined>(() => resolvedPaletteCache.get(host));

	useEffect(() => {
		if (useCustom || brand) return;
		const hit = resolvedIconCache.get(host);
		setHdSrc(hit);
		setPalette(resolvedPaletteCache.get(host));
		if (hit) {
			setTier(-1);
			setReady(true);
		} else if (failedHosts.has(host)) {
			setTier(candidates.length);
			setReady(false);
		} else {
			setTier(0);
			setReady(false);
		}
	}, [useCustom, brand, host, candidates.length]);

	// User-uploaded or scraped custom icon: highest priority, with automatic full-bleed / tinted palette matching.
	if (useCustom && customSrc) {
		const activeCustomPalette = customReady ? (customPalette ?? fallbackPalette(color)) : undefined;
		const customVars: Record<string, string> =
			customReady && activeCustomPalette
				? {
						"--c": activeCustomPalette.accent,
						"--icon-bg": activeCustomPalette.lightBg,
						"--icon-bg-dark": activeCustomPalette.darkBg,
					}
				: { "--c": color, background: color };
		const customKindClass =
			customReady && activeCustomPalette
				? activeCustomPalette.kind === "full-cover"
					? " full-cover"
					: activeCustomPalette.kind === "full-pad"
						? " full-pad"
						: ""
				: "";
		return (
			<span
				className={`site-icon${customReady ? " fav" : ""}${customKindClass}${customReady && activeCustomPalette?.whiteBox ? " white-box" : ""}`}
				style={customVars as CSSProperties}
			>
				{!customReady && letter}
				<img
					key={customSrc}
					src={customSrc}
					alt=""
					referrerPolicy="no-referrer"
					draggable={false}
					className={customReady ? undefined : "loading"}
					onLoad={(e) => {
						const img = e.currentTarget;
						const sampled = sampleFaviconPalette(img);
						if (sampled) {
							resolvedPaletteCache.set(customKey, sampled);
							setCustomPalette(sampled);
						} else if (/^https?:/i.test(customSrc)) {
							void sampleRemoteFavicon(customKey, customSrc).then((remote) => {
								if (remote) setCustomPalette(remote);
							});
						}
						setCustomReady(true);
					}}
					onError={() => setCustomBroken(true)}
				/>
				{children}
			</span>
		);
	}

	// Built-in crisp vector SVG brand icon: infinite sharpness, 0ms load, adapts cleanly to 彩色 / 浅色 / 单色 / 玻璃.
	if (brand) {
		const brandVars: Record<string, string> = { "--c": brand.color, background: brand.color };
		return (
			<span className="site-icon brand-svg" style={brandVars as CSSProperties}>
				<svg viewBox="0 0 24 24" aria-hidden>
					<path d={brand.d} fill="currentColor" />
				</svg>
				{children}
			</span>
		);
	}

	const src = tier === -1 ? hdSrc : tier < candidates.length ? candidates[tier] : undefined;

	const advance = () => {
		if (tier === -1) {
			resolvedIconCache.delete(host);
			resolvedPaletteCache.delete(host);
			setHdSrc(undefined);
			setPalette(undefined);
			setReady(false);
			setTier(0);
			return;
		}
		const next = tier + 1;
		setReady(false);
		setTier(next);
		if (next >= candidates.length) failedHosts.add(host);
	};

	const commitLoaded = (img: HTMLImageElement, fromCacheTier: boolean) => {
		if (src) resolvedIconCache.set(host, src);
		const direct = sampleFaviconPalette(img);
		if (direct) {
			resolvedPaletteCache.set(host, direct);
			setPalette(direct);
		} else {
			const existing = resolvedPaletteCache.get(host) ?? fallbackPalette(color);
			if (existing) setPalette(existing);
			if (src && /^https?:/i.test(src)) {
				void sampleRemoteFavicon(host, src).then((remote) => {
					if (remote) setPalette(remote);
				});
			}
		}
		setReady(true);

		// Tier 0 (/_favicon/) is often a blurry upscaled 16/32px icon: silently upgrade to a true >=64px HD icon.
		if (fromCacheTier && !hdProbedHosts.has(host)) {
			void upgradeToHdIcon(host, origin).then((hdUrl) => {
				if (!hdUrl) return;
				resolvedPaletteCache.delete(host);
				setHdSrc(hdUrl);
				setTier(-1);
				void sampleRemoteFavicon(host, hdUrl).then((remote) => {
					if (remote) setPalette(remote);
				});
			});
		}
	};

	const onLoad = (e: SyntheticEvent<HTMLImageElement>) => {
		const img = e.currentTarget;
		const w = img.naturalWidth;
		const h = img.naturalHeight;
		if (!w || !h) return advance();

		// Tier 0 is same-origin Chrome cache: detect and skip Chrome's generic grey globe.
		if (tier === 0) {
			const sig = signature(img);
			void genericFaviconSignature().then((generic) => {
				if (generic && sig === generic) {
					advance();
				} else {
					commitLoaded(img, true);
				}
			});
			return;
		}

		// Remote tiers: reject tiny 1×1 pixels and Google S2's 16×16 generic globe.
		const minSize = tier === candidates.length - 1 ? 24 : 16;
		if (w < minSize || h < minSize) return advance();

		commitLoaded(img, false);
	};

	const activePalette = ready ? (palette ?? fallbackPalette(color)) : undefined;
	const styleVars: Record<string, string> =
		ready && activePalette
			? {
					"--c": activePalette.accent,
					"--icon-bg": activePalette.lightBg,
					"--icon-bg-dark": activePalette.darkBg,
				}
			: { "--c": color, background: color };
	const style = styleVars as CSSProperties;
	const kindClass = ready && activePalette ? (activePalette.kind === "full-cover" ? " full-cover" : activePalette.kind === "full-pad" ? " full-pad" : "") : "";

	return (
		<span className={`site-icon${ready ? " fav" : ""}${kindClass}${ready && activePalette?.whiteBox ? " white-box" : ""}`} style={style}>
			{!ready && letter}
			{src && (
				<img
					key={src}
					src={src}
					alt=""
					loading="lazy"
					referrerPolicy="no-referrer"
					draggable={false}
					className={ready ? undefined : "loading"}
					onLoad={onLoad}
					onError={advance}
				/>
			)}
			{children}
		</span>
	);
}
