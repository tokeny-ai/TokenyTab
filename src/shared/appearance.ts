// Visual preferences: theme, accent, wallpaper, layout width, card and icon styles, charts.
// Stored in chrome.storage.local so every open new tab and the side panel update together.
import { liveScene, sceneById } from "./features/weatherScene";
import { isEn } from "./i18n";

export type ThemeMode = "light" | "dark" | "auto";
export type CardStyle = "solid" | "glass" | "outline";
export type IconShape = "squircle" | "circle" | "square";
export type IconFill = "color" | "soft" | "mono" | "glass";
export type ChartStyle = "line" | "area" | "bar" | "none";

export interface Appearance {
	theme: ThemeMode;
	accent: string;
	fontSize: 13 | 14 | 15;
	/** Content width in px; 0 = full width. */
	width: number;
	composerWidth: number;
	widgetCols: 3 | 4 | 5 | 6;
	navCols: number;
	/** "auto" fits as many rows as the first page allows. */
	navRows: "auto" | 1 | 2 | 3;
	wallpaper: string;
	/** "auto" follows the user's city weather; otherwise locks 实时天气 wallpaper to a specific scene id. */
	weatherScene: string;
	/** Rotate through the built-in image wallpapers daily. */
	dailyWallpaper: boolean;
	wallpaperBlur: number;
	wallpaperDim: number;
	cardStyle: CardStyle;
	/** Frosted glass card opacity (15–90, %) and backdrop blur (0–48, px) when `cardStyle === "glass"`. */
	glassOpacity: number;
	glassBlur: number;
	radius: number;
	iconShape: IconShape;
	iconFill: IconFill;
	iconSize: 38 | 46 | 56;
	showLabels: boolean;
	chart: ChartStyle;
	/** cn: red up / green down; intl: green up / red down. */
	upDown: "cn" | "intl";
	showGreeting: boolean;
	/** 导航 page sections (定制首页 → 首页显示). */
	showNav: boolean;
	showPinned: boolean;
	/** 简洁模式: toggled by clicking the greeting, hiding nav/cards and lifting the composer. */
	minimal: boolean;
	reduceMotion: boolean;
	/** Shrink the whole new tab on small windows (laptops) so it never feels cramped; larger windows stay at 100%. */
	autoScale: boolean;
}

export const DEFAULT_APPEARANCE: Appearance = {
	theme: "auto",
	accent: "#5b55f0",
	fontSize: 14,
	width: 1280,
	composerWidth: 880,
	widgetCols: 4,
	navCols: 10,
	navRows: "auto",
	wallpaper: "lake",
	weatherScene: "auto",
	dailyWallpaper: false,
	wallpaperBlur: 0,
	wallpaperDim: 0,
	cardStyle: "glass",
	glassOpacity: 15,
	glassBlur: 24,
	radius: 20,
	iconShape: "squircle",
	iconFill: "color",
	iconSize: 46,
	showLabels: true,
	chart: "area",
	upDown: isEn() ? "intl" : "cn",
	showGreeting: true,
	showNav: true,
	showPinned: true,
	minimal: false,
	reduceMotion: false,
	autoScale: true,
};

export const ACCENTS = [
	{ value: "#5b55f0", name: "靛紫", nameEn: "Indigo" },
	{ value: "#2f7bf0", name: "天蓝", nameEn: "Blue" },
	{ value: "#0f9a94", name: "青绿", nameEn: "Teal" },
	{ value: "#1f9d63", name: "翠绿", nameEn: "Green" },
	{ value: "#e8761b", name: "橙", nameEn: "Orange" },
	{ value: "#db4b8c", name: "玫红", nameEn: "Rose" },
	{ value: "#3a3b44", name: "石墨", nameEn: "Graphite" },
];

const svgUrl = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg).replaceAll("'", "%27")}")`;
const hills = (sky: string[], sun: string, l1: string, l2: string, l3: string) =>
	svgUrl(
		`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1600 1000' preserveAspectRatio='xMidYMid slice'><defs><linearGradient id='s' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='${sky[0]}'/><stop offset='.6' stop-color='${sky[1]}'/><stop offset='1' stop-color='${sky[2]}'/></linearGradient></defs><rect width='1600' height='1000' fill='url(#s)'/><circle cx='1180' cy='330' r='86' fill='${sun}'/><path d='M0 640 L220 520 L420 610 L640 470 L860 600 L1080 500 L1320 620 L1600 520 V1000 H0Z' fill='${l1}'/><path d='M0 760 L260 650 L520 740 L760 630 L1020 760 L1280 660 L1600 760 V1000 H0Z' fill='${l2}'/><path d='M0 870 L300 790 L620 880 L940 800 L1260 890 L1600 820 V1000 H0Z' fill='${l3}'/></svg>`,
	);
const waves = (bg: string, a: string, b: string, c: string) =>
	svgUrl(
		`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1600 1000' preserveAspectRatio='xMidYMid slice'><rect width='1600' height='1000' fill='${bg}'/><path d='M0 620 C300 520 520 720 820 620 S1300 520 1600 600 V1000 H0Z' fill='${a}'/><path d='M0 740 C320 660 600 820 900 740 S1360 660 1600 730 V1000 H0Z' fill='${b}'/><path d='M0 860 C340 800 640 920 960 860 S1400 800 1600 850 V1000 H0Z' fill='${c}'/></svg>`,
	);

export interface Wallpaper {
	id: string;
	name: string;
	nameEn?: string;
	dark: boolean;
	/** CSS background value; may reference var(--accent). */
	css: string;
	/** Part of the daily rotation. */
	image?: boolean;
	/** 实时天气: the sky of the current weather in the user's city (`css` / `dark` come from the live scene). */
	live?: boolean;
}

export const WALLPAPERS: Wallpaper[] = [
	{
		id: "glow",
		name: "柔光",
		nameEn: "Soft Glow",
		dark: false,
		// Ambient light: accent from the top, faint warm and cool pools in the lower corners.
		css: "radial-gradient(1100px 520px at 50% -180px, color-mix(in srgb, var(--accent) 20%, transparent), transparent 70%), radial-gradient(900px 560px at 105% 105%, color-mix(in srgb, var(--accent) 9%, transparent), transparent 70%), radial-gradient(800px 520px at -5% 95%, color-mix(in srgb, #ff7ab8 7%, transparent), transparent 70%)",
	},
	{ id: "none", name: "纯色", nameEn: "Solid", dark: false, css: "none" },
	{
		id: "dawn",
		name: "晨曦",
		nameEn: "Dawn",
		dark: false,
		image: true,
		css: "radial-gradient(at 15% 15%, #ffd2bd 0, transparent 50%), radial-gradient(at 85% 10%, #cfe0ff 0, transparent 50%), radial-gradient(at 55% 95%, #ffe3f1 0, transparent 60%), linear-gradient(#fbf6f2, #f6f3fb)",
	},
	{
		id: "aurora",
		name: "极光",
		nameEn: "Aurora",
		dark: false,
		image: true,
		css: "radial-gradient(at 12% 18%, #b5f0dc 0, transparent 45%), radial-gradient(at 88% 15%, #c9c2ff 0, transparent 50%), radial-gradient(at 60% 90%, #9fd6ff 0, transparent 55%), linear-gradient(#eef7f6, #eef2fb)",
	},
	{ id: "hills", name: "山峦", nameEn: "Hills", dark: false, image: true, css: hills(["#ffd9c0", "#f4e6f2", "#dfe7ff"], "#fff4e8", "#cfd2f3", "#aeb5e6", "#8f97d6") },
	{ id: "sea", name: "海湾", nameEn: "Bay", dark: false, image: true, css: waves("#e8f3fb", "#bfe0f3", "#93c9e8", "#6aaed8") },
	{
		id: "dusk",
		name: "暮色",
		nameEn: "Dusk",
		dark: true,
		image: true,
		css: "radial-gradient(at 18% 12%, #4a3a9a 0, transparent 50%), radial-gradient(at 85% 85%, #0f5a66 0, transparent 55%), radial-gradient(at 70% 20%, #7a2f6a 0, transparent 45%), linear-gradient(#0f1022, #0b0d18)",
	},
	{ id: "night", name: "夜山", nameEn: "Midnight", dark: true, image: true, css: hills(["#1b1f4a", "#2b2350", "#3a2c55"], "#f5e7c8", "#2c2f63", "#22244d", "#171936") },
	// AI-generated photos (gpt-image), shipped in public/wallpapers.
	{ id: "inkwash", name: "水墨", nameEn: "Ink Wash", dark: false, image: true, css: 'url("/wallpapers/inkwash.webp")' },
	{ id: "lake", name: "晨湖", nameEn: "Morning Lake", dark: false, image: true, css: 'url("/wallpapers/lake.webp")' },
	{ id: "starry", name: "星河", nameEn: "Starry Sky", dark: true, image: true, css: 'url("/wallpapers/starry.webp")' },
	{ id: "silk", name: "流光", nameEn: "Silk Glow", dark: true, image: true, css: 'url("/wallpapers/silk.webp")' },
	// Follows the weather: the sky gradient here, rain / snow / clouds / stars moving over it (ui/components/WeatherScene).
	{ id: "weather", name: "实时天气", nameEn: "Live Weather", dark: false, live: true, css: "none" },
];

export async function loadAppearance(): Promise<Appearance> {
	const { appearance } = await chrome.storage.local.get("appearance");
	return { ...DEFAULT_APPEARANCE, ...((appearance ?? {}) as Partial<Appearance>) };
}

export async function saveAppearance(patch: Partial<Appearance>): Promise<Appearance> {
	const next = { ...(await loadAppearance()), ...patch };
	await chrome.storage.local.set({ appearance: next });
	writeBootAppearanceCache(next);
	return next;
}

export function onAppearanceChange(fn: (a: Appearance) => void): () => void {
	const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
		if (area === "local" && changes.appearance) fn({ ...DEFAULT_APPEARANCE, ...(changes.appearance.newValue as Partial<Appearance>) });
	};
	chrome.storage.onChanged.addListener(listener);
	return () => chrome.storage.onChanged.removeListener(listener);
}

const BOOT_APPEARANCE_KEY = "tokenytab-boot-appearance";
const BOOT_CUSTOM_WP_KEY = "tokenytab-boot-custom-wp";
const BOOT_CUSTOM_WP_SIG_KEY = "tokenytab-boot-custom-wp-sig";

export interface BootAppearanceCache {
	appearance: Appearance;
	wp: { id: string; dark: boolean; css: string; toned: boolean };
	customLuma?: number;
}

/** Synchronously read the last applied appearance cached for pre-paint bootstrap (newtab & sidepanel). */
export function readCachedAppearance(): { appearance: Appearance; customLuma?: number } | undefined {
	if (typeof localStorage === "undefined") return undefined;
	try {
		const raw = localStorage.getItem(BOOT_APPEARANCE_KEY);
		if (!raw) return undefined;
		const parsed = JSON.parse(raw) as Partial<BootAppearanceCache> | null;
		if (!parsed?.appearance || typeof parsed.appearance !== "object") return undefined;
		return {
			appearance: { ...DEFAULT_APPEARANCE, ...parsed.appearance },
			customLuma: typeof parsed.customLuma === "number" ? parsed.customLuma : undefined,
		};
	} catch {
		return undefined;
	}
}

/** Synchronously read the cached fast-paint data URL preview of the user's custom uploaded wallpaper. */
export function readCachedCustomWallpaper(): string | undefined {
	if (typeof localStorage === "undefined") return undefined;
	try {
		return localStorage.getItem(BOOT_CUSTOM_WP_KEY) || undefined;
	} catch {
		return undefined;
	}
}

export function clearCachedCustomWallpaper(): void {
	if (typeof localStorage === "undefined") return;
	try {
		localStorage.removeItem(BOOT_CUSTOM_WP_KEY);
		localStorage.removeItem(BOOT_CUSTOM_WP_SIG_KEY);
	} catch {
		/* storage unavailable */
	}
}

/** Cache a compact JPEG preview of an uploaded custom wallpaper in localStorage for zero-flash first paint. */
export async function cacheCustomWallpaperPreview(blob: Blob): Promise<string | undefined> {
	if (typeof localStorage === "undefined") return undefined;
	const sig = `${blob.size}:${blob.type}`;
	try {
		const existing = localStorage.getItem(BOOT_CUSTOM_WP_KEY);
		if (existing && localStorage.getItem(BOOT_CUSTOM_WP_SIG_KEY) === sig) return existing;
	} catch {
		return undefined;
	}
	try {
		const bitmap = await createImageBitmap(blob);
		const maxDim = 1280;
		const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
		const w = Math.max(1, Math.round(bitmap.width * scale));
		const h = Math.max(1, Math.round(bitmap.height * scale));
		const canvas = new OffscreenCanvas(w, h);
		const ctx = canvas.getContext("2d");
		if (!ctx) {
			bitmap.close();
			return undefined;
		}
		ctx.drawImage(bitmap, 0, 0, w, h);
		bitmap.close();
		const encoded = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.82 });
		const dataUrl = await new Promise<string>((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => resolve(String(reader.result || ""));
			reader.onerror = () => reject(reader.error ?? new Error("read failed"));
			reader.readAsDataURL(encoded);
		});
		if (dataUrl && dataUrl.length < 700_000) {
			localStorage.setItem(BOOT_CUSTOM_WP_KEY, dataUrl);
			localStorage.setItem(BOOT_CUSTOM_WP_SIG_KEY, sig);
			return dataUrl;
		}
	} catch {
		/* ignore quota or decode failure */
	}
	return undefined;
}

/** Persist the resolved appearance snapshot to localStorage so public/boot-theme.js paints it on frame 0. */
export function writeBootAppearanceCache(a: Appearance, customLuma?: number): void {
	if (typeof localStorage === "undefined") return;
	try {
		const existingLuma = customLuma ?? readCachedAppearance()?.customLuma;
		const isCustom = a.wallpaper === "custom" && !a.dailyWallpaper;
		const wp = isCustom
			? { id: "custom", dark: (existingLuma ?? 1) < 0.5, css: "", toned: existingLuma !== undefined }
			: (() => {
					const r = resolveWallpaper(a);
					return { id: r.id, dark: r.dark, css: r.css, toned: r.toned };
				})();
		const payload: BootAppearanceCache = {
			appearance: a,
			wp,
			...(existingLuma !== undefined ? { customLuma: existingLuma } : {}),
		};
		localStorage.setItem(BOOT_APPEARANCE_KEY, JSON.stringify(payload));
	} catch {
		/* storage unavailable */
	}
}

/**
 * `customLuma` (0–1) is the measured brightness of the uploaded image. Built-in images carry their tone; the 柔光 /
 * 纯色 backgrounds have none (they are drawn from the theme's own colours).
 */
export function resolveWallpaper(a: Appearance, customUrl?: string, customLuma?: number): Wallpaper & { toned: boolean } {
	if (a.dailyWallpaper) {
		const images = WALLPAPERS.filter((w) => w.image);
		const day = Math.floor(Date.now() / 86400_000);
		return { ...images[day % images.length], toned: true };
	}
	if (a.wallpaper === "custom") {
		if (customUrl) return { id: "custom", name: "自定义", dark: (customLuma ?? 1) < 0.5, css: `url("${customUrl}")`, toned: customLuma !== undefined };
		return { id: "none", name: "自定义", dark: (customLuma ?? 1) < 0.5, css: "none", toned: customLuma !== undefined };
	}
	const wp = WALLPAPERS.find((w) => w.id === a.wallpaper) ?? WALLPAPERS[0];
	return { ...wp, ...wallpaperLook(wp, a.weatherScene), toned: !!wp.image || !!wp.live };
}

export const WEATHER_SCENE_OPTIONS: { id: string; name: string; nameEn: string }[] = [
	{ id: "auto", name: "跟随实时", nameEn: "Live" },
	{ id: "clear-day", name: "晴日", nameEn: "Sunny" },
	{ id: "clear-night", name: "星空夜", nameEn: "Starry" },
	{ id: "partly-day", name: "多云", nameEn: "Cloudy" },
	{ id: "fog-day", name: "雾霭", nameEn: "Fog" },
	{ id: "drizzle-day", name: "细雨", nameEn: "Drizzle" },
	{ id: "rain-day", name: "雨天", nameEn: "Rain" },
	{ id: "rain-night", name: "雨夜", nameEn: "Rainy Night" },
	{ id: "storm", name: "雷暴", nameEn: "Storm" },
	{ id: "snow-day", name: "雪日", nameEn: "Snow" },
	{ id: "snow-night", name: "雪夜", nameEn: "Snowy Night" },
];

/** What a wallpaper shows now: its own css and tone, or the live/pinned weather sky for 实时天气. */
export function wallpaperLook(wp: Wallpaper, weatherScene = "auto"): { css: string; dark: boolean } {
	if (!wp.live) return { css: wp.css, dark: wp.dark };
	const scene = weatherScene && weatherScene !== "auto" ? sceneById(weatherScene) : liveScene();
	return { css: scene.page.sky, dark: scene.page.dark };
}

/** 自动: a toned wallpaper decides (dark image → dark theme); otherwise the system setting does. */
export function isDark(a: Appearance, wp: { dark: boolean; toned: boolean } = resolveWallpaper(a)): boolean {
	if (a.theme !== "auto") return a.theme === "dark";
	return wp.toned ? wp.dark : matchMedia("(prefers-color-scheme: dark)").matches;
}

/** Average brightness of an image (0 dark – 1 light); the top two thirds, where the greeting sits, count double. */
export async function measureLuma(blob: Blob): Promise<number> {
	const size = 24;
	const bitmap = await createImageBitmap(blob, { resizeWidth: size, resizeHeight: size, resizeQuality: "low" });
	const canvas = new OffscreenCanvas(size, size);
	const ctx = canvas.getContext("2d");
	if (!ctx) return 1;
	ctx.drawImage(bitmap, 0, 0);
	bitmap.close();
	const data = ctx.getImageData(0, 0, size, size).data;
	let sum = 0;
	let weight = 0;
	for (let i = 0; i < data.length; i += 4) {
		const w = i / 4 < size * size * (2 / 3) ? 2 : 1;
		sum += ((0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255) * w;
		weight += w;
	}
	return sum / weight;
}

/** Smallest window the layout is designed for at 100%; below it 自动缩放 shrinks the UI until this much fits. */
const DESIGN_W = 1440;
const DESIGN_H = 820;
/** Never shrink below this: text stays readable on the smallest laptop windows. */
const MIN_SCALE = 0.78;

/** The UI zoom for the current window: 1 on regular and large screens, <1 only on small ones. */
export function uiScaleFor(a: Appearance, width = innerWidth, height = innerHeight): number {
	if (!a.autoScale) return 1;
	const s = Math.min(1, width / DESIGN_W, height / DESIGN_H);
	return Math.round(Math.max(MIN_SCALE, s) * 100) / 100;
}

/**
 * The zoom applied to the page. Element boxes (getBoundingClientRect) and pointer coordinates are in viewport px;
 * CSS lengths, offset* and scroll values are in CSS px — divide viewport px by this to convert.
 */
export function uiZoom(): number {
	return Number.parseFloat(document.documentElement.style.zoom) || 1;
}

export function applyUiScale(scale: number): void {
	const root = document.documentElement;
	root.style.zoom = scale === 1 ? "" : String(scale);
	// Viewport units are zoomed too; CSS divides them by --zoom to keep "full window" sizes full.
	root.style.setProperty("--zoom", String(scale));
}

/** Corner radius of a site icon of `size` px in the chosen shape. */
export function iconRadius(shape: IconShape, size: number): string {
	return shape === "circle" ? "50%" : `${Math.round(size * (shape === "square" ? 0.16 : 0.3))}px`;
}

/** Apply appearance to the document root as data attributes and CSS custom properties. */
export function applyAppearance(a: Appearance, customWallpaperUrl?: string, customLuma?: number): void {
	const root = document.documentElement;
	const wp = resolveWallpaper(a, customWallpaperUrl, customLuma);
	root.dataset.theme = isDark(a, wp) ? "dark" : "light";
	root.dataset.card = a.cardStyle;
	root.dataset.iconFill = a.iconFill;
	root.dataset.labels = a.showLabels ? "on" : "off";
	root.dataset.updown = a.upDown;
	root.dataset.wp = wp.id === "glow" || wp.id === "none" ? "off" : "on";
	root.dataset.motion = a.reduceMotion ? "reduced" : "full";
	const s = root.style;
	s.setProperty("--accent", a.accent);
	s.setProperty("--w", a.width ? `${a.width}px` : "calc(100vw / var(--zoom, 1) - 96px)");
	s.setProperty("--composer-w", `${a.composerWidth}px`);
	s.setProperty("--wcols", String(a.widgetCols));
	s.setProperty("--nav-cols", String(a.navCols));
	s.setProperty("--rc", `${a.radius}px`);
	s.setProperty("--icon", `${a.iconSize}px`);
	s.setProperty("--icon-r", iconRadius(a.iconShape, a.iconSize));
	s.setProperty("--wallpaper", wp.css);
	s.setProperty("--wp-blur", `${a.wallpaperBlur}px`);
	s.setProperty("--wp-dim", String(a.wallpaperDim / 100));
	s.setProperty("--glass-alpha", `${a.glassOpacity}%`);
	s.setProperty("--glass-blur", `${a.glassBlur}px`);
	s.fontSize = `${a.fontSize}px`;
	writeBootAppearanceCache(a, customLuma);
}
