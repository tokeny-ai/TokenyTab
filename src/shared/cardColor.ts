// Card colours: a background the user picks for a board card becomes the whole token set its contents read (text,
// secondary text, borders, inner fills, accent and status colours, surface material). Every component inside keeps
// using var(--fg), var(--surface-2)… and stays legible on any colour without knowing about it.

type RGB = [number, number, number];

/** Presets offered in the card menu; anything else comes from the colour picker. */
export const CARD_COLORS: { name: string; hex: string }[] = [
	{ name: "暖瓷", hex: "#faf5eb" },
	{ name: "樱粉", hex: "#fde8ee" },
	{ name: "蜜杏", hex: "#fdf0d5" },
	{ name: "青瓷", hex: "#dff4ea" },
	{ name: "冰蓝", hex: "#e1efff" },
	{ name: "雾紫", hex: "#ece7ff" },
	{ name: "珊瑚", hex: "#e86452" },
	{ name: "琥珀", hex: "#e5a31a" },
	{ name: "松绿", hex: "#147d5e" },
	{ name: "深海", hex: "#2155b8" },
	{ name: "星紫", hex: "#5a3ed1" },
	{ name: "玄墨", hex: "#181a24" },
];

/** Theme colours a card re-derives for its background (read from the page, so the user's accent carries over). */
const ADAPTED = ["accent", "green", "red", "blue", "orange", "yellow", "teal"] as const;

export function parseColor(text: string): RGB | undefined {
	const s = text.trim();
	const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s)?.[1];
	if (hex) {
		const full = hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex;
		return [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16)) as RGB;
	}
	const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(s);
	return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : undefined;
}

const channel = (c: number) => {
	const v = c / 255;
	return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

/** WCAG relative luminance, 0 (black) – 1 (white). */
export function luminance([r, g, b]: RGB): number {
	return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG contrast ratio, 1 – 21. */
export function contrast(a: RGB, b: RGB): number {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
}

/** `t` of the way from `a` to `b`. */
const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as RGB;
const hex = (c: RGB) => `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
const alpha = (c: RGB, a: number) => `rgb(${c.join(" ")} / ${Math.round(a * 1000) / 10}%)`;

/** Move `color` toward `ink` until it reads on `bg` at `min` contrast (status colours, accent, muted text). */
function legible(color: RGB, ink: RGB, bg: RGB, min: number): RGB {
	let c = color;
	for (let t = 0.1; contrast(c, bg) < min && t <= 1; t += 0.1) c = mix(color, ink, t);
	return c;
}

/** True when the background needs light text. */
export function isDarkColor(bg: string): boolean {
	const c = parseColor(bg);
	return !!c && contrast(c, [255, 255, 255]) > contrast(c, [16, 17, 22]);
}

/**
 * CSS custom properties for a card on `bg`, adapting `theme` (current values of --accent, --green… on the page).
 * Text is tinted toward the background's hue so it belongs to the card; inner fills are the background stepped toward
 * the text colour, so wells, rows and chips read on light and dark colours alike. `dark` forces light text (a sky
 * that reads better with white text than the contrast maths alone would pick).
 */
export function cardPalette(
	bg: string,
	theme: Partial<Record<(typeof ADAPTED)[number], string>> = {},
	dark = isDarkColor(bg),
): Record<string, string> | undefined {
	const base = parseColor(bg);
	if (!base) return undefined;
	const ink = dark ? mix([255, 255, 255], base, 0.06) : mix([18, 19, 24], base, 0.14);
	const vars: Record<string, string> = {
		colorScheme: dark ? "dark" : "light",
		"--surface": hex(base),
		"--surface-2": hex(mix(base, ink, dark ? 0.09 : 0.055)),
		"--surface-3": hex(mix(base, ink, dark ? 0.16 : 0.1)),
		"--fg": hex(ink),
		"--fg-2": hex(legible(mix(ink, base, 0.22), ink, base, 6)),
		"--muted": hex(legible(mix(ink, base, 0.45), ink, base, 3.6)),
		"--border": alpha(ink, dark ? 0.16 : 0.12),
		"--border-2": alpha(ink, dark ? 0.26 : 0.2),
		"--on-fg": hex(base),
		// surface material (material.css): hairlines, sheen and glass fills follow the colour (no white border rim)
		"--mat-line": alpha(ink, dark ? 0.14 : 0.08),
		"--mat-line-strong": alpha(ink, dark ? 0.22 : 0.14),
		"--mat-hl": "transparent",
		"--mat-sheen": `linear-gradient(155deg, rgb(255 255 255 / ${dark ? 9 : 26}%) 0%, rgb(255 255 255 / 0%) 52%, rgb(0 0 0 / ${dark ? 12 : 3}%) 100%)`,
		"--glass-tint": alpha(base, dark ? 0.8 : 0.84),
		"--glass-thick": alpha(base, 0.92),
		"--glass-line": "transparent",
		// the page's glass sheen is a strong white wash meant for near-white cards; on a colour it greys the card out
		"--glass-sheen": `linear-gradient(135deg, rgb(255 255 255 / ${dark ? 11 : 28}%) 0%, rgb(255 255 255 / 0%) 54%, rgb(0 0 0 / ${dark ? 12 : 3}%) 100%)`,
		"--glass-bevel": "0 0 0 0 transparent",
	};
	for (const name of ADAPTED) {
		const value = theme[name] && parseColor(theme[name]);
		if (!value) continue;
		// Large text and icons need 3:1; status words sit on the card itself.
		const c = legible(value, ink, base, name === "yellow" ? 2.4 : 3);
		vars[`--${name}`] = hex(c);
		if (name === "accent") {
			vars["--accent-soft"] = hex(mix(base, c, dark ? 0.22 : 0.14));
			vars["--accent-line"] = hex(mix(base, c, 0.45));
		}
	}
	return vars;
}

/** The page's current theme colours, for `cardPalette`. */
export function pageTheme(): Partial<Record<(typeof ADAPTED)[number], string>> {
	const style = getComputedStyle(document.documentElement);
	return Object.fromEntries(ADAPTED.map((name) => [name, style.getPropertyValue(`--${name}`)]));
}
