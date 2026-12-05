// Declarative Generative Desktop Card DSL (TokenyTab v3):
// CSP-safe, theme-native, size-aware component tree + 7 data sources + persistent state + safe actions + layout auditor.
// Designed so LLMs (including fast models like DeepSeek) can reliably compose Apple-Widget-grade
// interactive desktop cards that adapt seamlessly across 1×1, 2×1, 1×2, 2×2, 3×2 and fullscreen zoom.

import { bi } from "./i18n";

export type CardSizeTier = "xs" | "wide" | "tall" | "lg" | "zoom";

export type CardTone = "violet" | "green" | "red" | "orange" | "yellow" | "blue" | "indigo" | "teal" | "pink" | "slate";

export type CardBackdropPreset = "accent" | "aurora" | "sunset" | "ocean" | "midnight" | "forest" | "amber" | "rose" | "slate";

export type CardBackdropMode = "auto" | "vivid" | "surface";

export interface CardBackdrop {
	preset?: CardBackdropPreset;
	/**
	 * Theme adaptation mode:
	 * - "auto" (default): automatically adapts light/dark polarity and glass/solid/outline material to the user's current theme.
	 * - "vivid": richer scenic gradient that still prevents blinding glare in dark mode and respects card glass/tint.
	 * - "surface": pure native card surface with no backdrop wash.
	 */
	mode?: CardBackdropMode;
	from?: string;
	to?: string;
	angle?: number;
	dark?: boolean;
}

export type CardSource =
	| {
			id: string;
			kind: "json";
			url: string;
			refreshMinutes?: number;
			/** Map of history series key -> JSONPath for automatic 30-point sparkline recording (`series.<id>.<key>`). */
			track?: Record<string, string>;
	  }
	| { id: string; kind: "weather"; city?: string; refreshMinutes?: number }
	| { id: string; kind: "siteTool"; toolId: string; args?: Record<string, unknown>; refreshMinutes?: number }
	| { id: string; kind: "feed"; url: string; limit?: number; refreshMinutes?: number }
	| { id: string; kind: "clock"; timezones?: string[]; payday?: number; offWorkHour?: number }
	| { id: string; kind: "ai"; prompt: string; refreshHours?: number; format?: "text" | "json" }
	| { id: string; kind: "local" };

export type CardAction =
	| { kind: "inc"; key: string; by?: number; min?: number; max?: number }
	| { kind: "set"; key: string; value: unknown }
	| { kind: "toggle"; key: string }
	| { kind: "reset" }
	| { kind: "copy"; text: string }
	| { kind: "openUrl"; url: string }
	| { kind: "refresh"; sourceId?: string }
	| { kind: "askAi"; prompt: string };

export interface CardNodeBase {
	/** Only render when the card container matches one of these size tiers. */
	showOn?: CardSizeTier[];
	/** Hide when the card container matches one of these size tiers. */
	hideOn?: CardSizeTier[];
	/** Optional condition expression (e.g. "state.tab == 'week'" or "state.count > 0"). */
	when?: string;
}

export interface CardListItem {
	title: string;
	sub?: string;
	value?: string;
	badge?: string;
	url?: string;
	icon?: string;
	tone?: CardTone;
}

export interface CardCheckItem {
	id: string;
	text: string;
	done: boolean;
}

export interface CardHabitItem {
	id: string;
	name: string;
	/** ISO dates "YYYY-MM-DD" on which this habit was checked off. */
	days?: string[];
}

export type CardNode =
	| (CardNodeBase & {
			type: "panel";
			variant?: "soft" | "tinted" | "outline";
			tone?: CardTone;
			gap?: "xs" | "sm" | "md" | "lg";
			align?: "start" | "center" | "end" | "stretch";
			justify?: "start" | "center" | "end" | "between";
			children: CardNode[];
	  })
	| (CardNodeBase & {
			type: "stack";
			dir?: "col" | "row" | "auto";
			/** Optional explicit direction per size tier (e.g. {"xs":"col","wide":"row","tall":"col","lg":"row"}). */
			dirByTier?: Partial<Record<CardSizeTier, "col" | "row">>;
			gap?: "xs" | "sm" | "md" | "lg";
			align?: "start" | "center" | "end" | "stretch";
			justify?: "start" | "center" | "end" | "between";
			wrap?: boolean;
			children: CardNode[];
	  })
	| (CardNodeBase & {
			type: "grid";
			cols?: number | "auto";
			/** Optional explicit column count per size tier (e.g. {"xs":1,"wide":3,"tall":2,"lg":3}). */
			colsByTier?: Partial<Record<CardSizeTier, number>>;
			minColWidth?: number;
			gap?: "xs" | "sm" | "md";
			children: CardNode[];
	  })
	| (CardNodeBase & {
			type: "tabs";
			stateKey: string;
			items: { id: string; label: string; content: CardNode }[];
	  })
	| (CardNodeBase & { type: "divider"; label?: string })
	| (CardNodeBase & {
			type: "hero";
			label?: string;
			value: string | number;
			unit?: string;
			delta?: string | number;
			sub?: string;
			/** Optional WMO weather_code (0..99) to render a native sky icon badge on the hero row. */
			weatherCode?: string | number;
			icon?: string;
			tone?: CardTone;
			align?: "left" | "center";
			/** "inline" (default for compact figures) places giant value on left, label+sub in middle, and icon/delta on right to fill 300px columns horizontally. */
			layout?: "inline" | "stack";
	  })
	| (CardNodeBase & {
			type: "kpi";
			label: string;
			value: string | number;
			unit?: string;
			delta?: string | number;
			sub?: string;
			tone?: CardTone;
	  })
	| (CardNodeBase & {
			type: "ring";
			value: string | number;
			max?: string | number;
			label?: string;
			sub?: string;
			unit?: string;
			tone?: CardTone;
			size?: "sm" | "md" | "lg";
	  })
	| (CardNodeBase & {
			type: "progress";
			value: string | number;
			max?: string | number;
			label?: string;
			valueText?: string;
			tone?: CardTone;
			segments?: number;
			/** Optional: makes segmented progress clickable to set state[stateKey] (e.g. clickable water cups). */
			stateKey?: string;
	  })
	| (CardNodeBase & {
			type: "chart";
			chartType?: "area" | "line" | "bar";
			series: string | number[];
			labels?: string | string[];
			tone?: CardTone;
			height?: number;
			showValues?: boolean;
			/** Smooth cubic spline curve for area/line charts (default true). */
			smooth?: boolean;
	  })
	| (CardNodeBase & {
			type: "countdown";
			target: string;
			start?: string;
			label?: string;
			unit?: "days" | "full";
			showProgress?: boolean;
			tone?: CardTone;
	  })
	| (CardNodeBase & {
			type: "list";
			items: string | CardListItem[];
			template?: CardListItem;
			limit?: number;
			/** Optional explicit max row count per size tier (e.g. {"xs":2,"wide":3,"tall":7,"lg":8}). */
			limitByTier?: Partial<Record<CardSizeTier, number>>;
			compact?: boolean;
			emptyText?: string;
	  })
	| (CardNodeBase & {
			type: "checklist";
			stateKey: string;
			placeholder?: string;
			allowAdd?: boolean;
			showProgress?: boolean;
			title?: string;
	  })
	| (CardNodeBase & {
			type: "habitGrid";
			stateKey: string;
			placeholder?: string;
			allowAdd?: boolean;
			tone?: CardTone;
	  })
	| (CardNodeBase & {
			type: "tags";
			items: { label: string; url?: string; tone?: CardTone; action?: CardAction }[];
	  })
	| (CardNodeBase & { type: "markdown"; text: string })
	| (CardNodeBase & { type: "quote"; text: string; author?: string; source?: string })
	| (CardNodeBase & { type: "image"; src: string; alt?: string; aspect?: "wide" | "square" | "tall"; caption?: string })
	| (CardNodeBase & {
			type: "button";
			label: string;
			icon?: string;
			variant?: "primary" | "soft" | "ghost";
			size?: "sm" | "md";
			action: CardAction;
	  })
	| (CardNodeBase & {
			type: "stepper";
			stateKey: string;
			label?: string;
			step?: number;
			min?: number;
			max?: number;
			unit?: string;
	  })
	| (CardNodeBase & {
			type: "segmented";
			stateKey: string;
			options: { label: string; value: string | number }[];
	  })
	| (CardNodeBase & {
			type: "input";
			stateKey: string;
			inputType?: "text" | "number";
			label?: string;
			placeholder?: string;
			prefix?: string;
			suffix?: string;
			submitAction?: CardAction;
	  })
	| (CardNodeBase & {
			type: "timer";
			durationMinutes?: number | string;
			stateKey?: string;
			label?: string;
			presets?: number[];
			tone?: CardTone;
	  })
	| (CardNodeBase & {
			type: "kv";
			items: { label: string; value: string | number; badge?: string; tone?: CardTone }[];
			cols?: 1 | 2;
	  })
	| (CardNodeBase & {
			type: "svg";
			/** Reactive SVG markup (`<svg>...</svg>` or inner vector tags), supporting `{{...}}` bindings, `<liquid>`, `<wisps>`, `<ember>`, `<sparkles>` kinetic physics primitives, and `rw-anim-*` CSS motion classes. */
			svg: string;
			viewBox?: string;
			height?: number;
			heightByTier?: Partial<Record<CardSizeTier, number>>;
			width?: number;
			caption?: string;
			tone?: CardTone;
			action?: CardAction;
			actionHint?: string;
			stage?: "none" | "soft" | "tinted";
	  });

export interface RichCardSpec {
	type: "card";
	/** Optional subtitle displayed under the card title. */
	subtitle?: string;
	/** Built-in icon name (e.g. "sparkles", "clock", "trend", "coffee", "habit", "target", "flame", "feather", "sun"). */
	icon?: string;
	/** Semantic accent color tone. */
	tone?: CardTone;
	/** Immersive frameless header (header floats on hover, ideal for hero/backdrop cards). */
	bare?: boolean;
	/** Optional rich gradient/aurora backdrop with auto-contrasted foreground text. */
	backdrop?: CardBackdrop;
	/** Recommended initial grid span `[cw, ch]` when placed on the desktop board. */
	size?: { default: [number, number]; min?: [number, number] };
	/** Data sources: json / feed / clock / ai / local. */
	sources?: CardSource[];
	/** Initial persistent state stored in kv per card. */
	state?: Record<string, unknown>;
	/** Reset `state` back to initial values automatically at local midnight (ideal for daily habits/counters). */
	dailyReset?: boolean;
	/** Root component tree (default/fallback layout when `layouts` does not define the active size tier). */
	body: CardNode;
	/**
	 * Optional per-size-tier root layouts so a card can adapt seamlessly across:
	 * - xs (1×1), wide (2×1 horizontal), tall (1×2 vertical), lg (2×2 / 3×2), zoom (fullscreen).
	 */
	layouts?: Partial<Record<CardSizeTier, CardNode>>;
	/** Optional compact footer node (e.g. refresh button, timestamp, quick actions). */
	footer?: CardNode;
}

// ── Size tier detection ─────────────────────────────────────────────

export interface CardGridSpan {
	cw?: number;
	ch?: number;
}

export function sizeTierFor(bodyWidth: number, bodyHeight: number, zoomed = false, span?: CardGridSpan): CardSizeTier {
	if (zoomed) return "zoom";
	if (span?.cw && span?.ch) {
		// Trust explicit board grid span so 1×1, 2×1, 1×2, 2×2 always map deterministically even on narrower viewports,
		// while guarding against genuinely cramped widths (< 310px cannot safely split side-by-side).
		const wide = span.cw >= 2 && bodyWidth >= 310;
		const tall = span.ch >= 2;
		if (wide && tall) return "lg";
		if (wide) return "wide";
		if (tall) return "tall";
		return "xs";
	}
	const wide = bodyWidth >= 380;
	// Uses actual usable body height (after subtracting card header & footer).
	const tall = bodyHeight >= 240;
	if (wide && tall) return "lg";
	if (wide) return "wide";
	if (tall) return "tall";
	return "xs";
}

/** Resolve the effective root body node for the active size tier with graceful fallbacks. */
export function resolveBodyForTier(spec: RichCardSpec, tier: CardSizeTier): CardNode {
	const layouts = spec.layouts;
	if (!layouts) return spec.body;
	if (tier === "zoom") return layouts.zoom ?? layouts.lg ?? spec.body;
	return layouts[tier] ?? spec.body;
}

// ── Safe path, template & arithmetic expression evaluator (zero eval) ─

export interface CardEvalContext {
	state: Record<string, unknown>;
	data: Record<string, unknown>;
	series: Record<string, Record<string, number[]>>;
	item?: unknown;
	$index?: number;
	tier: CardSizeTier;
	/** Active grid span when mounted on the desktop board (`1..4` × `1..3`). */
	cw?: number;
	ch?: number;
	/** True for 1-column-wide layouts (`xs` 1×1 and `tall` 1×2). */
	isNarrow?: boolean;
	/** True for 1-row-tall layouts (`xs` 1×1 and `wide` 2×1). */
	isShort?: boolean;
	/** True when rendered inside a short fixed-height tile (usable body height < 185px after header/footer). */
	compactH?: boolean;
	theme?: "light" | "dark";
	cardStyle?: "glass" | "solid" | "outline";
}

export function getByPath(root: unknown, path: string): unknown {
	const cleaned = path.trim();
	if (!cleaned) return undefined;
	const parts = cleaned.replace(/\[(\d+)\]/g, ".$1").split(".").filter(Boolean);
	let cur: unknown = root;
	for (const key of parts) {
		if (cur === null || cur === undefined) return undefined;
		if (key === "length" && (Array.isArray(cur) || typeof cur === "string")) {
			cur = cur.length;
			continue;
		}
		if (typeof cur !== "object") return undefined;
		cur = (cur as Record<string, unknown>)[key];
	}
	return cur;
}

function lookupIdentifier(ctx: CardEvalContext, expr: string): unknown {
	const s = expr.trim();
	if (s === "true") return true;
	if (s === "false") return false;
	if (s === "null") return null;
	if (s === "$index") return ctx.$index;
	if (s === "tier") return ctx.tier;
	if (s === "cw") return ctx.cw ?? 1;
	if (s === "ch") return ctx.ch ?? 1;
	if (s === "isNarrow") return ctx.isNarrow ?? (ctx.tier === "xs" || ctx.tier === "tall");
	if (s === "isShort") return ctx.isShort ?? (ctx.tier === "xs" || ctx.tier === "wide");
	if (s === "theme") return ctx.theme ?? "light";
	if (s === "cardStyle") return ctx.cardStyle ?? "solid";
	if ((s.startsWith("'") && s.endsWith("'")) || (s.startsWith('"') && s.endsWith('"'))) {
		return s.slice(1, -1);
	}
	if (/^-?\d+(?:\.\d+)?$/.test(s)) return Number(s);
	if (s.startsWith("state.")) return getByPath(ctx.state, s.slice(6));
	if (s.startsWith("data.")) return getByPath(ctx.data, s.slice(5));
	if (s.startsWith("series.")) return getByPath(ctx.series, s.slice(7));
	if (s === "item") return ctx.item;
	if (s.startsWith("item.")) return getByPath(ctx.item, s.slice(5));
	// Shorthand fallback: check item, then state, then data
	if (ctx.item !== undefined) {
		const fromItem = getByPath(ctx.item, s);
		if (fromItem !== undefined) return fromItem;
	}
	const fromState = getByPath(ctx.state, s);
	if (fromState !== undefined) return fromState;
	return getByPath(ctx.data, s);
}

/** Tiny safe recursive-descent arithmetic parser (+, -, *, /, parentheses, math functions, numbers & path identifiers). */
function evalArithmetic(expr: string, ctx: CardEvalContext): number | undefined {
	const tokens: string[] = [];
	const re = /\s*([(),+\-*/]|'[^']*'|"[^"]*"|[A-Za-z0-9_$.[\]]+)\s*/g;
	let lastIndex = 0;
	let match: RegExpExecArray | null;
	while ((match = re.exec(expr)) !== null) {
		if (match.index !== lastIndex) return undefined;
		tokens.push(match[1]);
		lastIndex = re.lastIndex;
	}
	if (lastIndex !== expr.length || tokens.length === 0) return undefined;

	let pos = 0;
	const peek = () => tokens[pos];
	const applyMathFn = (rawName: string, args: number[]): number | undefined => {
		const fn = rawName.startsWith("Math.") ? rawName.slice(5) : rawName;
		if (args.length === 0) return undefined;
		switch (fn) {
			case "min":
				return Math.min(...args);
			case "max":
				return Math.max(...args);
			case "clamp":
				return args.length >= 3 ? Math.min(Math.max(args[0], args[1]), args[2]) : args[0];
			case "round":
				return Math.round(args[0]);
			case "floor":
				return Math.floor(args[0]);
			case "ceil":
				return Math.ceil(args[0]);
			case "abs":
				return Math.abs(args[0]);
			default:
				return undefined;
		}
	};
	const parseExpr = (): number | undefined => {
		let left = parseTerm();
		if (left === undefined) return undefined;
		while (peek() === "+" || peek() === "-") {
			const op = tokens[pos++];
			const right = parseTerm();
			if (right === undefined) return undefined;
			left = op === "+" ? left + right : left - right;
		}
		return left;
	};
	const parseTerm = (): number | undefined => {
		let left = parseFactor();
		if (left === undefined) return undefined;
		while (peek() === "*" || peek() === "/") {
			const op = tokens[pos++];
			const right = parseFactor();
			if (right === undefined) return undefined;
			left = op === "*" ? left * right : right === 0 ? 0 : left / right;
		}
		return left;
	};
	const parseFactor = (): number | undefined => {
		const tok = peek();
		if (!tok) return undefined;
		if (tok === "-") {
			pos++;
			const v = parseFactor();
			return v === undefined ? undefined : -v;
		}
		if (tok === "+") {
			pos++;
			return parseFactor();
		}
		if (tok === "(") {
			pos++;
			const v = parseExpr();
			if (peek() !== ")") return undefined;
			pos++;
			return v;
		}
		if (tokens[pos + 1] === "(" && /^[A-Za-z_]/.test(tok)) {
			const fnName = tokens[pos++];
			pos++; // consume "("
			const args: number[] = [];
			if (peek() !== ")") {
				while (true) {
					const argVal = parseExpr();
					if (argVal === undefined) return undefined;
					args.push(argVal);
					if (peek() === ",") {
						pos++;
						continue;
					}
					break;
				}
			}
			if (peek() !== ")") return undefined;
			pos++; // consume ")"
			return applyMathFn(fnName, args);
		}
		pos++;
		const val = lookupIdentifier(ctx, tok);
		const num = typeof val === "number" ? val : typeof val === "string" && val.trim() !== "" ? Number(val) : Number.NaN;
		return Number.isFinite(num) ? num : undefined;
	};

	const result = parseExpr();
	return pos === tokens.length && result !== undefined && Number.isFinite(result) ? result : undefined;
}

export function wmoLabel(code: unknown): string {
	const n = Number(code);
	if (!Number.isFinite(n)) return "";
	if (n === 0) return bi("晴", "Clear");
	if (n === 1 || n === 2) return bi("多云", "Partly cloudy");
	if (n === 3) return bi("阴", "Overcast");
	if (n === 45 || n === 48) return bi("雾", "Fog");
	if (n >= 51 && n <= 57) return bi("毛毛雨", "Drizzle");
	if (n >= 61 && n <= 67) return n >= 65 ? bi("大雨", "Heavy rain") : bi("小雨", "Rain");
	if (n >= 71 && n <= 77) return bi("雪", "Snow");
	if (n >= 80 && n <= 82) return bi("阵雨", "Showers");
	if (n >= 85 && n <= 86) return bi("阵雪", "Snow showers");
	if (n >= 95) return bi("雷阵雨", "Thunderstorm");
	return bi("多云", "Cloudy");
}

function parseIsoDay(raw: unknown): Date | undefined {
	if (typeof raw !== "string" || !raw.trim()) return undefined;
	const s = raw.trim();
	const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
	if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
	const ms = Date.parse(s);
	return Number.isFinite(ms) ? new Date(ms) : undefined;
}

const ZH_WD = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const EN_WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function formatDayLabel(raw: unknown, mode: "dayLabel" | "weekday" | "shortDate"): string {
	const d = parseIsoDay(raw);
	if (!d) return raw == null ? "" : String(raw);
	const mm = String(d.getMonth() + 1).padStart(2, "0");
	const dd = String(d.getDate()).padStart(2, "0");
	const wd = bi(ZH_WD[d.getDay()], EN_WD[d.getDay()]);
	if (mode === "shortDate") return `${mm}/${dd}`;
	if (mode === "weekday") return wd;
	const now = new Date();
	const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
	const target = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
	const diffDays = Math.round((target - today) / 86_400_000);
	if (diffDays === 0) return bi("今天", "Today");
	if (diffDays === 1) return bi("明天", "Tmrw");
	return bi(`${wd} ${mm}/${dd}`, `${wd} ${mm}/${dd}`);
}

function applyPipe(value: unknown, pipeExpr: string): unknown {
	const colon = pipeExpr.indexOf(":");
	const name = (colon >= 0 ? pipeExpr.slice(0, colon) : pipeExpr).trim();
	const rawArg = colon >= 0 ? pipeExpr.slice(colon + 1).trim() : "";
	const arg =
		(rawArg.startsWith("'") && rawArg.endsWith("'")) || (rawArg.startsWith('"') && rawArg.endsWith('"'))
			? rawArg.slice(1, -1)
			: rawArg;
	switch (name) {
		case "default":
			return value === undefined || value === null || value === "" ? arg : value;
		case "fixed": {
			const n = Number(value);
			const digits = Math.max(0, Math.min(6, Number(arg) || 2));
			return Number.isFinite(n) ? n.toFixed(digits) : "—";
		}
		case "round": {
			const n = Number(value);
			return Number.isFinite(n) ? Math.round(n) : "—";
		}
		case "signed": {
			const n = Number(value);
			if (!Number.isFinite(n)) return "—";
			const digits = arg ? Math.max(0, Math.min(4, Number(arg))) : 0;
			const s = digits ? n.toFixed(digits) : String(Math.round(n * 10) / 10);
			return `${n > 0 ? "+" : ""}${s}`;
		}
		case "num": {
			const n = Number(value);
			return Number.isFinite(n) ? n.toLocaleString("zh-CN", { maximumFractionDigits: 2 }) : "—";
		}
		case "pct": {
			const n = Number(value);
			if (!Number.isFinite(n)) return "—";
			const digits = Math.max(0, Math.min(2, arg ? Number(arg) : 1));
			return `${n > 0 ? "+" : ""}${n.toFixed(digits)}%`;
		}
		case "wmo":
			return wmoLabel(value) || arg || "—";
		case "dayLabel":
		case "date":
			return formatDayLabel(value, "dayLabel");
		case "weekday":
			return formatDayLabel(value, "weekday");
		case "shortDate":
			return formatDayLabel(value, "shortDate");
		case "timeAgo": {
			const ms = typeof value === "number" ? (value < 1e12 ? value * 1000 : value) : Date.parse(String(value ?? ""));
			if (!Number.isFinite(ms)) return value == null ? "" : String(value);
			const mins = Math.max(0, Math.floor((Date.now() - ms) / 60_000));
			if (mins < 1) return bi("刚刚", "just now");
			if (mins < 60) return bi(`${mins}分钟前`, `${mins}m ago`);
			const hrs = Math.floor(mins / 60);
			if (hrs < 24) return bi(`${hrs}小时前`, `${hrs}h ago`);
			const days = Math.floor(hrs / 24);
			return bi(`${days}天前`, `${days}d ago`);
		}
		case "abs": {
			const n = Number(value);
			return Number.isFinite(n) ? Math.abs(n) : "—";
		}
		case "clamp": {
			const n = Number(value);
			if (!Number.isFinite(n)) return 0;
			const [loRaw, hiRaw] = arg.split(":");
			const lo = Number(loRaw);
			const hi = Number(hiRaw);
			let out = n;
			if (Number.isFinite(lo)) out = Math.max(lo, out);
			if (Number.isFinite(hi)) out = Math.min(hi, out);
			return out;
		}
		case "first":
			return Array.isArray(value) ? value[0] : value;
		case "last":
			return Array.isArray(value) ? value.at(-1) : value;
		case "join":
			return Array.isArray(value) ? value.join(arg || " · ") : value == null ? "" : String(value);
		case "slice": {
			const [sRaw, eRaw] = arg.split(":");
			const start = Number(sRaw) || 0;
			const end = eRaw !== undefined && eRaw !== "" ? Number(eRaw) : undefined;
			if (Array.isArray(value) || typeof value === "string") return value.slice(start, end);
			return value;
		}
		case "upper":
			return value == null ? "" : String(value).toUpperCase();
		case "lower":
			return value == null ? "" : String(value).toLowerCase();
		case "countDone":
		case "doneCount":
			return Array.isArray(value) ? value.filter((x) => x && typeof x === "object" && Boolean((x as { done?: unknown }).done)).length : 0;
		case "countOpen":
		case "openCount":
			return Array.isArray(value) ? value.filter((x) => !(x && typeof x === "object" && Boolean((x as { done?: unknown }).done))).length : 0;
		case "countAll":
		case "count":
		case "length":
			return Array.isArray(value) || typeof value === "string" ? value.length : 0;
		default:
			return value;
	}
}

/** Split top-level `cond ? a : b` ternary outside quotes. */
function splitTernary(expr: string): [string, string, string] | undefined {
	let qPos = -1;
	let colonPos = -1;
	let inQuote: string | null = null;
	let depth = 0;
	for (let i = 0; i < expr.length; i++) {
		const ch = expr[i];
		if (inQuote) {
			if (ch === inQuote) inQuote = null;
			continue;
		}
		if (ch === "'" || ch === '"') {
			inQuote = ch;
			continue;
		}
		if (ch === "(") depth++;
		else if (ch === ")") depth = Math.max(0, depth - 1);
		else if (depth === 0 && ch === "?" && qPos < 0) qPos = i;
		else if (depth === 0 && ch === ":" && qPos >= 0 && colonPos < 0) {
			colonPos = i;
			break;
		}
	}
	if (qPos > 0 && colonPos > qPos + 1) {
		return [expr.slice(0, qPos).trim(), expr.slice(qPos + 1, colonPos).trim(), expr.slice(colonPos + 1).trim()];
	}
	return undefined;
}

/** Split top-level `+` string concatenation outside quotes and parentheses when string literals are present. */
function splitPlusConcat(expr: string): string[] | undefined {
	if (!expr.includes("+") || (!expr.includes("'") && !expr.includes('"'))) return undefined;
	const parts: string[] = [];
	let start = 0;
	let inQuote: string | null = null;
	let depth = 0;
	for (let i = 0; i < expr.length; i++) {
		const ch = expr[i];
		if (inQuote) {
			if (ch === inQuote) inQuote = null;
			continue;
		}
		if (ch === "'" || ch === '"') {
			inQuote = ch;
			continue;
		}
		if (ch === "(") depth++;
		else if (ch === ")") depth = Math.max(0, depth - 1);
		else if (depth === 0 && ch === "+") {
			const seg = expr.slice(start, i).trim();
			if (!seg) return undefined;
			parts.push(seg);
			start = i + 1;
		}
	}
	if (parts.length === 0) return undefined;
	const tail = expr.slice(start).trim();
	if (!tail) return undefined;
	parts.push(tail);
	return parts;
}

/** Split top-level single `|` formatter pipes outside quotes/parens while ignoring logical `||`. */
function splitPipes(raw: string): string[] {
	const out: string[] = [];
	let start = 0;
	let inQuote: string | null = null;
	let depth = 0;
	for (let i = 0; i < raw.length; i++) {
		const ch = raw[i];
		if (inQuote) {
			if (ch === inQuote) inQuote = null;
			continue;
		}
		if (ch === "'" || ch === '"') {
			inQuote = ch;
			continue;
		}
		if (ch === "(") depth++;
		else if (ch === ")") depth = Math.max(0, depth - 1);
		else if (depth === 0 && ch === "|") {
			if (raw[i + 1] === "|" || raw[i - 1] === "|") continue;
			out.push(raw.slice(start, i).trim());
			start = i + 1;
		}
	}
	out.push(raw.slice(start).trim());
	return out;
}

function stripOuterParens(expr: string): string {
	let s = expr.trim();
	while (s.startsWith("(") && s.endsWith(")")) {
		let depth = 0;
		let inQuote: string | null = null;
		let wrapsAll = true;
		for (let i = 0; i < s.length; i++) {
			const ch = s[i];
			if (inQuote) {
				if (ch === inQuote) inQuote = null;
				continue;
			}
			if (ch === "'" || ch === '"') {
				inQuote = ch;
				continue;
			}
			if (ch === "(") depth++;
			else if (ch === ")") {
				depth--;
				if (depth === 0 && i < s.length - 1) {
					wrapsAll = false;
					break;
				}
			}
		}
		if (wrapsAll && depth === 0) s = s.slice(1, -1).trim();
		else break;
	}
	return s;
}

/** Evaluate a single expression (supports nested ternary `cond ? a : (b ? c : d)`, `+` string concat, arithmetic, and `| pipe` formatters). */
export function evalExpression(raw: string, ctx: CardEvalContext): unknown {
	const cleaned = stripOuterParens(raw);
	const tern = splitTernary(cleaned);
	if (tern) {
		return evalCondition(tern[0], ctx) ? evalExpression(tern[1], ctx) : evalExpression(tern[2], ctx);
	}
	const segments = splitPipes(cleaned);
	const baseExpr = segments[0];
	let val: unknown;
	if (/[+\-*/()]/.test(baseExpr) && !/^['"]/.test(baseExpr)) {
		val = evalArithmetic(baseExpr, ctx);
	}
	if (val === undefined) {
		const concatParts = splitPlusConcat(baseExpr);
		if (concatParts) {
			val = concatParts
				.map((p) => {
					const r = evalExpression(p, ctx);
					return r === undefined || r === null ? "" : String(r);
				})
				.join("");
		}
	}
	if (val === undefined) {
		val = lookupIdentifier(ctx, baseExpr);
	}
	for (let i = 1; i < segments.length; i++) {
		val = applyPipe(val, segments[i]);
	}
	return val;
}

/** Resolve template strings like `"{{state.count}} / {{state.target}} 杯"` or plain strings/numbers. */
export function resolveText(value: string | number | undefined, ctx: CardEvalContext): string {
	if (value === undefined || value === null) return "";
	if (typeof value === "number") return String(value);
	if (!value.includes("{{")) return value;
	return value.replace(/\{\{([\s\S]*?)\}\}/g, (_m, inner: string) => {
		const resolved = evalExpression(inner, ctx);
		if (resolved === undefined || resolved === null) return "—";
		if (Array.isArray(resolved)) return String(resolved.length);
		if (typeof resolved === "object") return "";
		return String(resolved);
	});
}

/** Resolve reactive `{{...}}` bindings inside SVG markup safely (never emitting `"—"` into numeric vector attributes). */
export function resolveSvgMarkup(markup: string | undefined, ctx: CardEvalContext): string {
	if (!markup) return "";
	if (!markup.includes("{{")) return markup;
	return markup.replace(/\{\{([\s\S]*?)\}\}/g, (_m, inner: string) => {
		const resolved = evalExpression(inner, ctx);
		if (resolved === undefined || resolved === null || resolved === "—") return "0";
		if (typeof resolved === "number") return Number.isFinite(resolved) ? String(Math.round(resolved * 100) / 100) : "0";
		if (typeof resolved === "boolean") return resolved ? "1" : "0";
		if (Array.isArray(resolved)) return String(resolved.length);
		if (typeof resolved === "object") return "";
		return String(resolved);
	});
}

/** Resolve a numeric binding (number literal, `"{{expr}}"`, or raw path/arithmetic string). */
export function resolveNumber(value: string | number | undefined, ctx: CardEvalContext, fallback = 0): number {
	if (typeof value === "number") return Number.isFinite(value) ? value : fallback;
	if (typeof value !== "string") return fallback;
	const trimmed = value.trim();
	if (!trimmed) return fallback;
	const unwrapped = trimmed.startsWith("{{") && trimmed.endsWith("}}") ? trimmed.slice(2, -2).trim() : trimmed;
	const evaluated = evalExpression(unwrapped, ctx);
	const num = typeof evaluated === "number" ? evaluated : Number(evaluated);
	return Number.isFinite(num) ? num : fallback;
}

/** Resolve an arbitrary data binding (e.g. array for list/chart). */
export function resolveValue(value: unknown, ctx: CardEvalContext): unknown {
	if (typeof value !== "string") return value;
	const trimmed = value.trim();
	if (trimmed.startsWith("{{") && trimmed.endsWith("}}") && !trimmed.slice(2, -2).includes("{{")) {
		return evalExpression(trimmed.slice(2, -2), ctx);
	}
	if (trimmed.includes("{{")) return resolveText(trimmed, ctx);
	const lookedUp = lookupIdentifier(ctx, trimmed);
	return lookedUp !== undefined ? lookedUp : value;
}

/** Evaluate a node's `when` condition (supports `||`, `&&`, `==`, `!=`, `>=`, `<=`, `>`, `<`, `!expr`, truthiness). */
export function evalCondition(expr: string | undefined, ctx: CardEvalContext): boolean {
	if (!expr?.trim()) return true;
	const s = expr.trim();
	if (s.includes("||")) return s.split("||").some((part) => evalCondition(part, ctx));
	if (s.includes("&&")) return s.split("&&").every((part) => evalCondition(part, ctx));
	const cmp = s.match(/^(.+?)\s*(==|!=|>=|<=|>|<)\s*(.+)$/);
	if (cmp) {
		const left = evalExpression(cmp[1], ctx);
		const right = evalExpression(cmp[3], ctx);
		const ln = Number(left);
		const rn = Number(right);
		switch (cmp[2]) {
			case "==":
				return String(left ?? "") === String(right ?? "");
			case "!=":
				return String(left ?? "") !== String(right ?? "");
			case ">=":
				return Number.isFinite(ln) && Number.isFinite(rn) && ln >= rn;
			case "<=":
				return Number.isFinite(ln) && Number.isFinite(rn) && ln <= rn;
			case ">":
				return Number.isFinite(ln) && Number.isFinite(rn) && ln > rn;
			case "<":
				return Number.isFinite(ln) && Number.isFinite(rn) && ln < rn;
		}
	}
	if (s.startsWith("!")) return !evalExpression(s.slice(1), ctx);
	return Boolean(evalExpression(s, ctx));
}

export function isNodeVisible(node: CardNodeBase, ctx: CardEvalContext): boolean {
	if (node.showOn?.length && !node.showOn.includes(ctx.tier)) return false;
	if (node.hideOn?.length && node.hideOn.includes(ctx.tier)) return false;
	return evalCondition(node.when, ctx);
}

// ── Validation, source reference checking & layout audit (self-healing feedback for LLMs) ─

const VALID_NODE_TYPES = new Set<CardNode["type"]>([
	"panel",
	"stack",
	"grid",
	"tabs",
	"divider",
	"hero",
	"kpi",
	"ring",
	"progress",
	"chart",
	"countdown",
	"list",
	"checklist",
	"habitGrid",
	"tags",
	"markdown",
	"quote",
	"image",
	"button",
	"stepper",
	"segmented",
	"input",
	"timer",
	"kv",
	"svg",
]);

const VALID_TONES = new Set<CardTone>(["violet", "green", "red", "orange", "yellow", "blue", "indigo", "teal", "pink", "slate"]);
const VALID_TIERS = new Set<CardSizeTier>(["xs", "wide", "tall", "lg", "zoom"]);
const TIER_ALIASES: Record<string, CardSizeTier> = {
	xs: "xs",
	"1x1": "xs",
	"1×1": "xs",
	sm: "xs",
	wide: "wide",
	"2x1": "wide",
	"2×1": "wide",
	horizontal: "wide",
	tall: "tall",
	"1x2": "tall",
	"1×2": "tall",
	vertical: "tall",
	lg: "lg",
	"2x2": "lg",
	"2×2": "lg",
	"3x2": "lg",
	"3×2": "lg",
	zoom: "zoom",
	full: "zoom",
};
const VALID_SOURCE_KINDS = new Set<CardSource["kind"]>(["json", "weather", "siteTool", "feed", "clock", "ai", "local"]);

function normalizeTierKey(raw: string): CardSizeTier | undefined {
	return TIER_ALIASES[raw.trim().toLowerCase()];
}

function normalizeTierList(raw: unknown): CardSizeTier[] | undefined {
	if (!Array.isArray(raw)) return undefined;
	return raw
		.map((t) => (typeof t === "string" ? normalizeTierKey(t) : undefined))
		.filter((t): t is CardSizeTier => Boolean(t && VALID_TIERS.has(t)));
}

function normalizeTierMap<T>(raw: unknown, parse: (v: unknown) => T | undefined): Partial<Record<CardSizeTier, T>> | undefined {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
	const out: Partial<Record<CardSizeTier, T>> = {};
	let count = 0;
	for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
		const tier = normalizeTierKey(k);
		if (!tier) continue;
		const parsed = parse(v);
		if (parsed !== undefined) {
			out[tier] = parsed;
			count++;
		}
	}
	return count > 0 ? out : undefined;
}

function validateNode(raw: unknown, path: string, depth: number): CardNode {
	if (depth > 8) throw new Error(`${path} 嵌套过深（最多 8 层）`);
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} 必须是组件对象`);
	const node = { ...(raw as Record<string, unknown>) };
	if (node.type === "vector" || node.type === "illustration") node.type = "svg";
	const type = node.type;
	if (typeof type !== "string" || !VALID_NODE_TYPES.has(type as CardNode["type"])) {
		throw new Error(`${path}.type="${String(type)}" 无效，允许值：${[...VALID_NODE_TYPES].join(", ")}`);
	}
	if (node.showOn !== undefined) node.showOn = normalizeTierList(node.showOn) ?? [];
	if (node.hideOn !== undefined) node.hideOn = normalizeTierList(node.hideOn) ?? [];
	if (typeof node.tone === "string" && !VALID_TONES.has(node.tone as CardTone)) delete node.tone;

	switch (type) {
		case "panel":
		case "stack":
		case "grid":
			if (!Array.isArray(node.children)) throw new Error(`${path} (${type}) 缺少 children 数组`);
			if (type === "stack" && node.dirByTier !== undefined) {
				const map = normalizeTierMap(node.dirByTier, (v) => (v === "row" || v === "col" ? v : undefined));
				if (map) node.dirByTier = map;
				else delete node.dirByTier;
			}
			if (type === "grid" && node.colsByTier !== undefined) {
				const map = normalizeTierMap(node.colsByTier, (v) => {
					const n = Math.round(Number(v));
					return Number.isFinite(n) && n >= 1 && n <= 4 ? n : undefined;
				});
				if (map) node.colsByTier = map;
				else delete node.colsByTier;
			}
			node.children = node.children.map((child, i) => validateNode(child, `${path}.children[${i}]`, depth + 1));
			break;
		case "tabs":
			if (typeof node.stateKey !== "string" || !node.stateKey) throw new Error(`${path} (tabs) 缺少 stateKey`);
			if (!Array.isArray(node.items) || node.items.length === 0) throw new Error(`${path} (tabs) 缺少 items 数组`);
			node.items = node.items.map((it, i) => {
				if (!it || typeof it !== "object") throw new Error(`${path}.items[${i}] 无效`);
				const tab = it as Record<string, unknown>;
				return {
					id: String(tab.id ?? i),
					label: String(tab.label ?? `标签 ${i + 1}`),
					content: validateNode(tab.content, `${path}.items[${i}].content`, depth + 1),
				};
			});
			break;
		case "hero":
			if (node.value === undefined) throw new Error(`${path} (hero) 缺少 value`);
			break;
		case "kpi":
			if (typeof node.label !== "string" || node.value === undefined) throw new Error(`${path} (kpi) 缺少 label 或 value`);
			break;
		case "ring":
		case "progress":
			if (node.value === undefined) throw new Error(`${path} (${type}) 缺少 value`);
			break;
		case "countdown":
			if (typeof node.target !== "string" || !node.target) throw new Error(`${path} (countdown) 缺少 ISO 日期 target`);
			break;
		case "checklist":
		case "habitGrid":
		case "stepper":
		case "input":
			if (typeof node.stateKey !== "string" || !node.stateKey) throw new Error(`${path} (${type}) 缺少 stateKey`);
			break;
		case "segmented": {
			if (typeof node.stateKey !== "string" || !node.stateKey) throw new Error(`${path} (segmented) 缺少 stateKey`);
			const rawOpts = Array.isArray(node.options) ? node.options : Array.isArray(node.items) ? node.items : undefined;
			if (!rawOpts || rawOpts.length === 0) throw new Error(`${path} (segmented) 缺少 options 数组`);
			node.options = rawOpts.map((entry, i) => {
				if (typeof entry === "string" || typeof entry === "number") return { label: String(entry), value: entry };
				if (entry && typeof entry === "object") {
					const o = entry as Record<string, unknown>;
					const val = typeof o.value === "number" ? o.value : String(o.value ?? o.id ?? o.label ?? i);
					return { label: String(o.label ?? val), value: val };
				}
				return { label: `选项 ${i + 1}`, value: String(i) };
			});
			delete node.items;
			break;
		}
		case "timer": {
			if (Array.isArray(node.presets)) {
				node.presets = node.presets.map((n) => Math.round(Number(n))).filter((n) => Number.isFinite(n) && n >= 1 && n <= 240);
			}
			break;
		}
		case "kv": {
			if (!Array.isArray(node.items) || node.items.length === 0) throw new Error(`${path} (kv) 缺少 items 数组`);
			node.items = node.items.map((entry) => {
				const o = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
				const tone = typeof o.tone === "string" && VALID_TONES.has(o.tone as CardTone) ? (o.tone as CardTone) : undefined;
				return {
					label: String(o.label ?? o.key ?? ""),
					value: typeof o.value === "number" ? o.value : String(o.value ?? "—"),
					badge: o.badge !== undefined ? String(o.badge) : undefined,
					tone,
				};
			});
			if (node.cols !== undefined) node.cols = Number(node.cols) === 2 ? 2 : 1;
			break;
		}
		case "button":
			if (typeof node.label !== "string" || !node.action || typeof node.action !== "object") {
				throw new Error(`${path} (button) 缺少 label 或 action`);
			}
			break;
		case "list":
			if (node.items === undefined) throw new Error(`${path} (list) 缺少 items（数组或数据路径字符串）`);
			if (node.limitByTier !== undefined) {
				const map = normalizeTierMap(node.limitByTier, (v) => {
					const n = Math.round(Number(v));
					return Number.isFinite(n) && n >= 1 && n <= 30 ? n : undefined;
				});
				if (map) node.limitByTier = map;
				else delete node.limitByTier;
			}
			break;
		case "tags":
			if (!Array.isArray(node.items)) throw new Error(`${path} (tags) 缺少 items 数组`);
			break;
		case "markdown":
			if (typeof node.text !== "string") throw new Error(`${path} (markdown) 缺少 text`);
			break;
		case "quote":
			if (typeof node.text !== "string") throw new Error(`${path} (quote) 缺少 text`);
			break;
		case "image":
			if (typeof node.src !== "string") throw new Error(`${path} (image) 缺少 src`);
			break;
		case "chart":
			if (node.series === undefined) throw new Error(`${path} (chart) 缺少 series（数字数组或 series.xxx 路径）`);
			break;
		case "svg": {
			const rawSvg = node.svg ?? node.code ?? node.markup ?? node.content;
			if (typeof rawSvg !== "string" || !rawSvg.trim()) {
				throw new Error(`${path} (svg) 缺少 svg 矢量标签字符串`);
			}
			node.svg = rawSvg;
			delete node.code;
			delete node.markup;
			delete node.content;
			if (node.heightByTier !== undefined) {
				const map = normalizeTierMap(node.heightByTier, (v) => {
					const n = Math.round(Number(v));
					return Number.isFinite(n) && n >= 28 && n <= 360 ? n : undefined;
				});
				if (map) node.heightByTier = map;
				else delete node.heightByTier;
			}
			break;
		}
	}
	return node as unknown as CardNode;
}

/** Extract referenced `data.<id>` and `series.<id>` source IDs from expressions and path bindings. */
function collectReferencedSources(raw: unknown, out: Set<string>, isBindingField = false): void {
	if (typeof raw === "string") {
		for (const m of raw.matchAll(/\{\{([\s\S]*?)\}\}/g)) {
			for (const ref of m[1].matchAll(/(?:^|[^.\w])(?:data|series)\.([A-Za-z0-9_-]+)/g)) {
				out.add(ref[1]);
			}
		}
		if (isBindingField && !/^https?:\/\//i.test(raw.trim())) {
			for (const ref of raw.matchAll(/(?:^|[^.\w/])(?:data|series)\.([A-Za-z0-9_-]+)/g)) {
				out.add(ref[1]);
			}
		}
		return;
	}
	if (Array.isArray(raw)) {
		for (const item of raw) collectReferencedSources(item, out, isBindingField);
		return;
	}
	if (raw && typeof raw === "object") {
		for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
			const binding = k === "when" || k === "items" || k === "series" || k === "labels" || k === "value" || k === "max";
			collectReferencedSources(v, out, binding);
		}
	}
}

/** Validate and normalize a RichCardSpec; throws an actionable error message so an LLM can self-correct. */
export function validateRichCardSpec(raw: unknown): RichCardSpec {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("card spec 必须是对象");
	const obj = { ...(raw as Record<string, unknown>) };
	if (obj.type !== "card") throw new Error('RichCardSpec 的 type 必须为 "card"');
	if (!obj.body && (!obj.layouts || typeof obj.layouts !== "object" || Array.isArray(obj.layouts))) {
		throw new Error("card spec 缺少 body 根节点（或 layouts 多尺寸布局对象）");
	}

	if (obj.tone && (typeof obj.tone !== "string" || !VALID_TONES.has(obj.tone as CardTone))) delete obj.tone;

	const declaredSourceIds = new Set<string>();
	if (obj.sources !== undefined) {
		if (!Array.isArray(obj.sources)) throw new Error("sources 必须是数组");
		obj.sources = obj.sources.map((entry, i) => {
			const s = entry && typeof entry === "object" ? { ...(entry as Record<string, unknown>) } : undefined;
			if (!s || typeof s.id !== "string" || !s.id.trim()) throw new Error(`sources[${i}] 缺少 id`);
			const srcId = s.id.trim();
			s.id = srcId;
			if (typeof s.kind !== "string" || !VALID_SOURCE_KINDS.has(s.kind as CardSource["kind"])) {
				throw new Error(`sources[${i}].kind 无效，允许：weather, siteTool, json, feed, clock, ai, local`);
			}
			if ((s.kind === "json" || s.kind === "feed") && (typeof s.url !== "string" || !/^https?:\/\//i.test(s.url.replace(/\{\{[\s\S]*?\}\}/g, "x")))) {
				throw new Error(`sources[${i}] (${s.kind}) 必须提供有效的 http(s) url`);
			}
			if (s.kind === "siteTool") {
				if (typeof s.toolId !== "string" || !s.toolId.trim()) {
					throw new Error(`sources[${i}] (siteTool) 缺少 toolId（如 "hackernews-top"、"github-trending"、"v2ex-hot"）`);
				}
				s.toolId = s.toolId.trim().replace(/^site_/, "");
			}
			if (s.kind === "ai" && (typeof s.prompt !== "string" || !s.prompt.trim())) {
				throw new Error(`sources[${i}] (ai) 缺少 prompt`);
			}
			declaredSourceIds.add(srcId);
			return s;
		});
	}

	if (obj.size && typeof obj.size === "object") {
		const sz = obj.size as { default?: unknown; min?: unknown };
		if (Array.isArray(sz.default) && sz.default.length === 2) {
			const cw = Math.max(1, Math.min(4, Math.round(Number(sz.default[0]) || 1)));
			const ch = Math.max(1, Math.min(3, Math.round(Number(sz.default[1]) || 1)));
			sz.default = [cw, ch];
		}
	}

	let normalizedLayouts: Partial<Record<CardSizeTier, CardNode>> | undefined;
	if (obj.layouts !== undefined) {
		if (!obj.layouts || typeof obj.layouts !== "object" || Array.isArray(obj.layouts)) {
			throw new Error("layouts 必须是按尺寸档位（xs/wide/tall/lg/zoom）索引的对象");
		}
		const out: Partial<Record<CardSizeTier, CardNode>> = {};
		for (const [k, v] of Object.entries(obj.layouts as Record<string, unknown>)) {
			const tier = normalizeTierKey(k);
			if (!tier || v === undefined || v === null) continue;
			out[tier] = validateNode(v, `layouts.${tier}`, 0);
		}
		if (Object.keys(out).length > 0) normalizedLayouts = out;
	}

	if (obj.body !== undefined) {
		obj.body = validateNode(obj.body, "body", 0);
	} else if (normalizedLayouts) {
		obj.body = normalizedLayouts.lg ?? normalizedLayouts.wide ?? normalizedLayouts.tall ?? normalizedLayouts.xs ?? normalizedLayouts.zoom!;
	} else {
		throw new Error("card spec 缺少有效的 body 或 layouts");
	}
	if (normalizedLayouts) obj.layouts = normalizedLayouts;
	else delete obj.layouts;
	if (obj.footer !== undefined) obj.footer = validateNode(obj.footer, "footer", 0);

	// Verify all `data.<id>` and `series.<id>` bindings point to declared sources so LLMs immediately catch typos.
	const referencedSources = new Set<string>();
	collectReferencedSources({ subtitle: obj.subtitle, body: obj.body, layouts: obj.layouts, footer: obj.footer, sources: obj.sources }, referencedSources);
	const missingSources = [...referencedSources].filter((id) => !declaredSourceIds.has(id));
	if (missingSources.length > 0) {
		throw new Error(
			`卡片引用了未在 sources 中声明的数据源：${missingSources.map((id) => `data.${id}`).join(", ")}（已声明：[${[...declaredSourceIds].join(", ") || "无"}]）。请在 sources 中补齐对应数据源或修正路径。`,
		);
	}

	return obj as unknown as RichCardSpec;
}

function visibleForAudit(node: CardNode, tier: CardSizeTier): boolean {
	if (node.showOn?.length && !node.showOn.includes(tier)) return false;
	if (node.hideOn?.length && node.hideOn.includes(tier)) return false;
	return true;
}

function estimateNodeHeightPx(node: CardNode, tier: CardSizeTier): number {
	if (!visibleForAudit(node, tier)) return 0;
	switch (node.type) {
		case "panel": {
			const vis = node.children.filter((c) => visibleForAudit(c, tier));
			const inner = vis.reduce((sum, c) => sum + estimateNodeHeightPx(c, tier), 0) + Math.max(0, vis.length - 1) * 6;
			return inner + 18;
		}
		case "stack": {
			const vis = node.children.filter((c) => visibleForAudit(c, tier));
			if (!vis.length) return 0;
			const dir = node.dirByTier?.[tier] ?? (node.dir === "auto" ? (tier === "wide" || tier === "lg" || tier === "zoom" ? "row" : "col") : (node.dir ?? "col"));
			if (dir === "row") {
				return Math.max(...vis.map((c) => estimateNodeHeightPx(c, tier)));
			}
			return vis.reduce((sum, c) => sum + estimateNodeHeightPx(c, tier), 0) + Math.max(0, vis.length - 1) * 6;
		}
		case "grid": {
			const vis = node.children.filter((c) => visibleForAudit(c, tier));
			if (!vis.length) return 0;
			const rawCols = node.colsByTier?.[tier] ?? (typeof node.cols === "number" ? node.cols : 2);
			const cols = Math.max(1, tier === "xs" || tier === "tall" ? Math.min(2, rawCols) : rawCols);
			const rows = Math.ceil(vis.length / cols);
			const cellH = Math.max(...vis.map((c) => estimateNodeHeightPx(c, tier)));
			return rows * cellH + Math.max(0, rows - 1) * 6;
		}
		case "tabs": {
			const first = node.items[0]?.content;
			return 28 + (first ? estimateNodeHeightPx(first, tier) : 0);
		}
		case "hero":
			return (node.label ? 16 : 0) + 34 + (node.sub ? 16 : 0);
		case "kpi":
			return 48 + (node.sub ? 12 : 0);
		case "ring":
			return tier === "xs" || tier === "wide" ? 72 : 96;
		case "progress":
			return (node.label ? 18 : 0) + 10;
		case "chart":
			return Math.min(node.height ?? (tier === "xs" || tier === "wide" ? 54 : 96), tier === "xs" || tier === "wide" ? 64 : 140) + (node.showValues || node.labels ? 14 : 0);
		case "countdown":
			return 58 + (node.showProgress ? 12 : 0);
		case "timer":
			return 68 + (node.presets?.length ? 24 : 0);
		case "list": {
			const cap = tier === "xs" ? 2 : tier === "wide" ? 3 : 5;
			const rows = node.limitByTier?.[tier] ?? Math.min(node.limit ?? cap, cap);
			return rows * 31;
		}
		case "checklist":
			return (node.title ? 22 : 0) + (tier === "xs" ? 2 : 3) * 29;
		case "habitGrid":
			return 108;
		case "kv": {
			const cols = tier === "xs" ? 1 : (node.cols ?? 1);
			return Math.ceil(node.items.length / cols) * 26;
		}
		case "markdown":
			return 38;
		case "quote":
			return 54;
		case "image":
			return 96;
		case "svg": {
			const defH = tier === "xs" || tier === "wide" ? 88 : tier === "tall" ? 128 : 152;
			const rawH = node.heightByTier?.[tier] ?? node.height ?? defH;
			return Math.min(rawH, tier === "xs" || tier === "wide" ? 136 : 220) + (node.caption ? 16 : 0);
		}
		case "segmented":
		case "input":
		case "stepper":
		case "button":
		case "tags":
			return 30;
		case "divider":
			return 10;
	}
}

function walkNodes(node: CardNode | undefined, visit: (n: CardNode) => void): void {
	if (!node) return;
	visit(node);
	if (node.type === "panel" || node.type === "stack" || node.type === "grid") {
		for (const c of node.children) walkNodes(c, visit);
	} else if (node.type === "tabs") {
		for (const t of node.items) walkNodes(t.content, visit);
	}
}

/**
 * Non-blocking design & multi-layout audit returned to the AI agent after `create_widget` / `update_widget`
 * so fast models can immediately refine layout density if 1×1 (`xs`) or 2×1 (`wide`) exceeds row budget.
 */
export function auditRichCardSpec(spec: RichCardSpec): string[] {
	const hints: string[] = [];
	const singleWidgetTypes = new Set<CardNode["type"]>(["habitGrid", "timer", "quote", "countdown"]);
	const isMultiBlock = !singleWidgetTypes.has(spec.body.type);

	if (isMultiBlock) {
		const missingTiers = (["xs", "wide", "tall", "lg"] as const).filter((t) => !spec.layouts?.[t]);
		if (missingTiers.length > 0) {
			hints.push(
				`未完整配置 4 档专属布局（缺少 layouts.${missingTiers.join(" / layouts.")}），建议为 xs(1×1)、wide(横向2×1)、tall(纵向1×2)、lg(2×2) 分别声明紧凑布局以避免小尺寸裁切。`,
			);
		}
	}

	const rowBudget = spec.bare ? 206 : 182;
	const xsRoot = resolveBodyForTier(spec, "xs");
	const xsEst = estimateNodeHeightPx(xsRoot, "xs");
	let xsHasSvg = false;
	walkNodes(xsRoot, (n) => {
		if (n.type === "svg") xsHasSvg = true;
	});
	if (xsEst > rowBudget + 22) {
		hints.push(
			xsHasSvg
				? `1×1 小尺寸（layouts.xs）含 svg 动效插画时纵向预估约 ${xsEst}px，超出单行高度（约 ${rowBudget}px）；建议 xs 顶层改用 stack(dir:"row") 左放 svg(width:96, height:112)、右放 hero 与操作按钮，左右并排即可零溢出且横向饱满。`
				: `1×1 小尺寸（layouts.xs）纵向内容预估约 ${xsEst}px，超出单行可用高度（约 ${rowBudget}px），建议精简 xs 为 1 个核心指标 + 1 条精炼副信息。`,
		);
	}
	const wideRoot = resolveBodyForTier(spec, "wide");
	const wideEst = estimateNodeHeightPx(wideRoot, "wide");
	if (wideEst > rowBudget + 22) {
		hints.push(
			`横向 2×1（layouts.wide）纵向预估约 ${wideEst}px，超出单行可用高度（约 ${rowBudget}px），建议 wide 顶层使用 stack(dir:"row") 左右双栏并排，不要上下堆叠多排组件。`,
		);
	}
	const tallBudget = spec.bare ? 430 : 390;
	const tallEst = estimateNodeHeightPx(resolveBodyForTier(spec, "tall"), "tall");
	if (tallEst > tallBudget + 26) {
		hints.push(
			`纵向 1×2（layouts.tall）纵向预估约 ${tallEst}px，超出双行高度（约 ${tallBudget}px）；建议将 svg 高度控制在 115~135px，并控制在 4~5 层组件以内。`,
		);
	}

	let ringOnNonPct = false;
	let singleColKvInNarrow = false;
	const scanRoots = [spec.body, ...Object.values(spec.layouts ?? {})];
	for (const r of scanRoots) {
		let hasTimer = false;
		let hasHero = false;
		walkNodes(r, (n) => {
			if (n.type === "ring") {
				const meta = `${n.label ?? ""} ${n.sub ?? ""} ${n.unit ?? ""}`;
				if (/温度|气温|体感|°C|°F|汇率|价格|股价/i.test(meta)) ringOnNonPct = true;
			}
			if (n.type === "timer") hasTimer = true;
			if (n.type === "hero") hasHero = true;
		});
		if (hasTimer && hasHero) {
			hints.push("同一布局中同时存在 timer 与 hero，容易重复展示倒计时数字并挤占空间；建议直接用满宽 timer 搭配 segmented。");
		}
	}
	for (const t of ["xs", "tall"] as const) {
		walkNodes(resolveBodyForTier(spec, t), (n) => {
			if (n.type === "kv" && n.cols === 1 && n.items.length >= 2) singleColKvInNarrow = true;
		});
	}
	if (singleColKvInNarrow) {
		hints.push("1×1 / 1×2 桌面列宽约 308px，使用单列 kv(cols:1) 会在左右文字间产生大面积横向空白，建议改用 kv(cols:2) 或 grid(cols:3) 横向铺满。");
	}
	if (ringOnNonPct) {
		hints.push("检测到 ring 环形图被用于气温/价格等非百分比指标，建议改用 hero 组件展示数值。");
	}
	return hints;
}

// ── Complete Specification & Built-in Skill Prompt for AI Card Generation ─

export const RICH_CARD_SPEC_DOC = `支持生成丰富交互式桌面卡片 {"type":"card", ...}（TokenyTab v3 生成式卡片框架）：

1. 卡片外壳字段（顶层）：
- type: "card"（必填）
- subtitle?: 副标题（简洁，≤18字，支持 {{...}} 动态插值）
- icon?: "sparkles"|"clock"|"trend"|"coffee"|"habit"|"target"|"flame"|"feather"|"sun"|"calendar"|"hourglass"|"earth"|"news"|"listchecks"|"zap"|"globe"|"bookmark"|"heart"|"blocks"
- tone?: "violet"|"green"|"red"|"orange"|"yellow"|"blue"|"indigo"|"teal"|"pink"|"slate"
- bare?: true|false（设为 true 隐藏常驻标题栏、悬停时浮现操作栏，释放约 56px 顶部高度；适合单主题沉浸/番茄钟/打卡/倒计时/诗词/摸鱼卡；多区块仪表盘/列表卡设 false 保留清晰标题栏）
- backdrop?: {"preset":"accent"|"aurora"|"sunset"|"ocean"|"midnight"|"forest"|"amber"|"rose"|"slate","mode":"auto"|"vivid"|"surface"}（默认省略 backdrop 使用原生清透毛玻璃/柔光表面；氛围海报卡可设 mode:"auto" 或 "vivid"，自动保障浅/深色 WCAG 对比度）
- size?: {"default":[cw,ch]} 推荐初始网格尺寸：[1,1]紧凑方块、[2,1]横条双栏、[1,2]竖版清单、[2,2]完整面板、[3,2]宽屏看板
- dailyReset?: true（每天 0 点自动重置 state 回初始值，适合喝水/每日打卡）
- state?: 初始持久化状态对象（如 {"city":"厦门","unit":"C","count":0,"target":8,"tab":"today"}）
- sources?: 7 类原生数据源（先拉取实时数据，再执行 ai 数据源，支持缓存秒开与后台刷新）：
  • 【首选天气源】{"id":"wx","kind":"weather","city":"厦门","refreshMinutes":30}（内置全球/全国 9500+ 城市离线解析，免拼坐标 URL！city 支持 "{{state.city}}" 动态切换城市！）
    → data.wx 含：city, temp(当前温度数字), feels(体感), code(WMO天气码), condition("晴"/"多云"等), icon, humidity(%), wind(km/h), min(今日最低), max(今日最高), rain(今日降水概率%), days([{date,code,condition,min,max,rain,weather_code,temperature_2m_min,temperature_2m_max,precipitation_probability_max}] — 直接传给 list 自动渲染彩色天气图标与 Apple 天气温差色条！), hours([{time,temp,code,rain}]), tempSeries(未来12小时温度数组，可直接传给 chart！)
  • 【复用内置网站工具】{"id":"hn","kind":"siteTool","toolId":"hackernews-top","args":{},"refreshMinutes":15}
    → 直接调用内置 API/页面型网站工具（如 "hackernews-top", "github-trending", "v2ex-hot", "weibo-hot", "zhihu-hot", "bilibili-popular", "epic-free", "arxiv-search", "github-repo-deep" 等；args 支持 "{{state.xxx}}" 动态传参），返回 data.hn.{title,url,text,items:[{title,sub,badge,url,image}]}，可直接传给 list(items:"data.hn.items")！
  • {"id":"clk","kind":"clock","timezones":["Asia/Shanghai","America/New_York","Europe/London","Asia/Tokyo"],"offWorkHour":18,"payday":15}
    → data.clk 含：time(HH:MM), seconds(HH:MM:SS), date, cnDate, weekday, offWorkText, workProgress(0-100), weekendDays, paydayDays, monthProgress, yearProgress, zones([{city,time,date,isDay,badge}])
  • {"id":"wb","kind":"local"}
    → data.wb 含用户本地工作台实时数据：tasks.{todayTotal,todayDone,todayOpen,todayPct,openTotal,top:[{title,sub,badge}]}, focus.{active,minutesToday,sessionsToday}, notes.{total,recent}, tabs.{count}
  • {"id":"api","kind":"json","url":"免Key公开JSON接口","refreshMinutes":5,"track":{"btc":"bitcoin.usd"}}
    → data.api 为 JSON 原文；series.api.btc 自动记录近 30 次数值数组供 chart 渲染平滑趋势线
  • {"id":"rss","kind":"feed","url":"RSS/Atom地址","limit":6,"refreshMinutes":15}
    → data.rss.items 为 [{title,url,sub}]
  • 【上下文感知 AI 源】{"id":"gen","kind":"ai","prompt":"结合今日 {{data.wx.city}} {{data.wx.condition}} {{data.wx.temp}}°C 写一句温暖问候（≤24字，不加引号）","refreshHours":24,"format":"text"|"json"}
    → 运行时在 weather/json/local/siteTool 数据就绪后才执行，prompt 内可直接用 {{data.xxx}} 与 {{state.xxx}} 读取真实数据！format:"text" 时取 data.gen.text；format:"json" 时取 data.gen.<字段>
- body: 默认/兜底布局根节点
- layouts?: {"xs":CardNode,"wide":CardNode,"tall":CardNode,"lg":CardNode,"zoom"?:CardNode} 按 4 种桌面尺寸定制的专属布局（强烈推荐！）
- footer?: 底部操作区节点（默认不写；卡片悬停顶栏自带一键刷新按钮）

2. 表达式引擎、三元运算与格式化管道：
- 支持路径插值 {{state.xxx}}、{{data.id.path}}、四则运算 {{state.amount * data.fx.rates.CNY | fixed:2}} 与**三元条件表达式** {{data.wx.rain >= 40 ? '记得带伞' : '宜出行'}}
- 格式化管道：
  • 数值：|round、|fixed:2、|num、|pct:1、|signed、|abs、|clamp:0:100
  • 日期与天气：|dayLabel（"今天"/"明天"/"周一 12/07"）、|weekday、|shortDate、|timeAgo（"5分钟前"）、|wmo（WMO 天气码转中文天气）
  • 数组与集合：|first、|last、|join: · 、|slice:0:5、|countDone、|countOpen、|countAll、|default:兜底文案
- 5 档桌面网格真实像素尺寸（极其重要！桌面 1 列宽达 ~308px，绝非手机窄条）：
  • xs = 1 格 (1×1，宽约 308px × 高约 180~220px —— 宽扁方砖，每层必须左右撑满 308px，严禁单字靠左留大片右空白！)
  • wide = 横向 2 格 (2×1，宽约 632px × 高约 180~220px —— 左右双栏 Bento)
  • tall = 纵向 2 格 (1×2，宽约 308px × 高约 450px —— 宽竖卡，每层同样必须用三段式 hero / 双列 kv / 三列 grid 撑满 308px 横向宽度！)
  • lg = 4 格 (2×2 / 3×2，宽约 632px × 高约 450px —— 完整双栏/上下 Bento 看板)
  • zoom = 放大全屏
- 任意组件支持 showOn/hideOn 与 when 条件（支持 ==, !=, >=, <=, >, <, &&, ||, ! 及 tier / cw / ch / isNarrow / isShort）

3. 标准组件清单（23 种原生高质感原语 + 物理动效矢量引擎）：
- 布局与导航：
  • panel(variant?:"tinted"|"soft"|"outline",tone?,gap?,align?,justify?,children) — Bento 分区色块面板，消除松散留白与裸浮感
  • stack(dir:"col"|"row"|"auto",dirByTier?,gap?,align?,justify?,wrap?,children) / grid(cols:2|3|"auto",colsByTier?,minColWidth?,gap?,children) / divider(label?)（注：divider 放在 stack dir:"row" 内会自动渲染为 1px 纵向细分割线）
  • tabs(stateKey,items:[{id,label,content}]) — 多视图切换标签栏
  • segmented(stateKey,options:[{label,value}]) — 满宽胶囊分段控制器（如切换时长 15/25/45、杯量、上限档位、城市或 °C/°F，实时更新 state[stateKey]）
- 动态拟物插画与物理动效画布（强烈推荐用于具象物品/习惯/饮品/控烟/植物/能量/仪表盘！）：
  • svg(svg:"<svg viewBox='0 0 120 140'>...</svg>",viewBox?,height?,heightByTier?:{"xs":108,"wide":114,"tall":142,"lg":170},width?,stage?:"none"|"soft"|"tinted",tone?,caption?,action?,actionHint?)
    → 支持标准 SVG 标签（defs/linearGradient/radialGradient/clipPath/path/rect/circle/ellipse/line/polygon/g/text），属性值全面支持 {{...}} 动态绑定（含 min/max/clamp/round/floor/ceil 函数，state 变化时宽度/水位/坐标自动平滑弹簧过渡）！设 action（如 {"kind":"inc","key":"count","by":1}）可让插画直接点击触发动作（如点击水杯加水、点击烟支计数）！
    → 内置 5 个声明式 60fps 物理动效标签（直接写在 <svg> 内即可）：
      1) <liquid clip="url(#vesselClip)" value="{{state.count}}" max="{{state.target}}" top="22" bottom="124" color="#3b82f6" bubbles="true" />
         — 注入/盛装物理：在任意自定义 <clipPath id="vesselClip"> 器皿轮廓（透明玻璃水杯、咖啡杯、奶茶杯、存钱罐、药水瓶、电池）内自动渲染【双层正弦波浪晃动液面 + 随数值平滑升降的水位 + 上浮气泡 + 点击加水飞溅动效】！
      2) <burn variant="cigarette"|"candle" value="{{state.count}}" max="{{state.limit}}" x="16" y="64" length="128" thickness="15" smoke="true" />
         — 燃烧/消耗物理：专为香烟控烟、香薰蜡烛、倒计时引线设计！自动渲染立体滤嘴与卷烟纸（或蜡烛柱），**随已抽/消耗比例平滑燃烧缩短、露出已燃虚线残影与炭灰段，并在实时烟头位置同步闪烁橙红火星与升起 3 缕袅袅贝塞尔青烟**！
      3) <wisps x="{{...}}" y="{{...}}" intensity="{{0.35 + min(state.count / state.limit, 1) * 0.65}}" count="3" height="36" color="#94a3b8" active="{{state.count > 0}}" />
         — 在动态坐标 (x, y) 处升起袅袅飘散的贝塞尔青烟 / 热气蒸腾丝线（如热咖啡杯口蒸汽、香炉青烟）！
      4) <ember x="{{...}}" y="{{...}}" r="5" color="#f97316" active="{{state.count > 0}}" />
         — 在动态坐标 (x, y) 渲染呼吸闪烁的暖橙红燃烧火星/烛火核心（点击时自动高亮闪烁）！
      5) <sparkles x="60" y="34" spread="30" color="#fbbf24" active="{{state.count >= state.target}}" />
         — 达成目标（或今日零抽烟）时浮现闪烁星光庆祝粒子！
    → 内置 SVG CSS 动效类：class="rw-anim-float"（轻盈悬浮）、"rw-anim-sway"（植物枝叶/火苗摇曳）、"rw-anim-spin"（唱片/风车旋转）、"rw-anim-pulse"（呼吸脉动）、"rw-anim-transition"（坐标平滑过渡）。
    → 具象与版式铁律：凡喝水/饮品/抽烟/蜡烛/植物/电量/存钱等具象主题，必须用 svg 绘制随 state 变化的动态拟物插画（喝水用玻璃杯轮廓 + <liquid> 波浪涨水气泡；抽烟控烟直接用 <burn variant="cigarette" value="{{state.count}}" max="{{state.limit}}" smoke="true" /> 呈现香烟随支数真实烧短、火星呼吸与袅袅青烟！），并设 stage:"tinted" 与点击 action；在 xs(1×1) 中务必用 stack(dir:"row", align:"center") 左放 svg(width:96, height:112)、右放紧凑 hero 与操作按钮，tall(1×2) 中 svg 高度设 115~132px（勿超过 5 层子组件）以确保零溢出！
- 指标与图表：
  • hero(label?,value,unit?,delta?,sub?,weatherCode?,tone?,align?,layout?:"inline"|"stack") — 核心大数字焦点！默认 inline 三段式横向平衡排版：左侧 44px 巨型数字+单位、中间上下双行 label+sub、右侧自动停靠彩色天气大图标（传 weatherCode:"{{data.wx.code}}"）或 delta 胶囊，一行自动撑满 308px 宽度不留空白！
  • kpi(label,value,unit?,delta?,sub?,tone?) — 紧凑指标色块卡（value 限纯数字或 ≤4 字短词；在 1×1/1×2 中非常适合用 grid(cols:3) 排成三等分横条！）
  • kv(items:[{label,value,badge?,tone?}],cols?:1|2) — Bento 键值明细格；**默认强烈推荐设 cols:2**（即使在 1×1 和 1×2 的 308px 宽度下，cols:2 也能完美并排成两个 148px 精致色块格，彻底杜绝单列左右拉开导致的中间空白！）
  • ring(value,max?,label?,sub?,unit?,tone?,size?:"sm"|"md"|"lg") — 环形目标进度仪表盘（仅用于有明确上限的完成率/进度）
  • progress(value,max?,label?,valueText?,tone?,segments?,stateKey?) — 渐变进度条；设 segments + stateKey 可点击分段直接设值
  • chart(chartType:"area"|"line"|"bar",series:"data.wx.tempSeries"|"series.api.btc"|[...],labels?,tone?,height?,showValues?,smooth?) — 默认平滑三次贝塞尔曲线 + 渐变面积填充！
  • countdown(target:"ISO时间",start?:"ISO开始时间",label?,unit?:"days"|"full",showProgress?,tone?) — 目标日倒计时
- 列表、文本与打卡：
  • list(items:"data.wx.days"|"data.hn.items"|"data.clk.zones"|[...],template?:{title,sub?,value?,badge?,url?,tone?},limit?,limitByTier?,compact?,emptyText?) — 自动支持天气彩色图标 + Apple 温差色条、世界时钟昼夜表盘、网站 Favicon 图标！
  • checklist(stateKey,title?,placeholder?,allowAdd?,showProgress?) — 交互式待办勾选清单
  • habitGrid(stateKey,placeholder?,allowAdd?,tone?) — 7 日习惯打卡矩阵 + 连签火焰徽章
  • tags(items:[{label,url?,tone?,action?}]) / markdown(text) / quote(text,author?,source?) / image(src,alt?,aspect?,caption?)
- 交互控件：
  • timer(durationMinutes?:25,stateKey?,label?,presets?:[15,25,45],tone?) — 满宽 Bento 交互式番茄钟/倒计时面板（内置左环形进度表盘 + 右侧状态与满宽开始/暂停/重置按钮，**本身已是完整视觉焦点，切勿在其上方重复放置显示分钟数的 hero！**）
  • input(stateKey,inputType?:"text"|"number",label?,placeholder?,prefix?,suffix?,submitAction?) — 实时双向绑定输入框（适合换算器、快捷计算、动态查询词，回车可触发 submitAction 如 {"kind":"refresh"}）
  • stepper(stateKey,label?,step?,min?,max?,unit?) — 紧凑加减步进器
  • button(label,icon?,variant?:"primary"|"soft"|"ghost",size?:"sm"|"md",action)
- 动作 action：{"kind":"inc","key":"count","by":1,"min":0,"max":20} | {"kind":"set","key":"...","value":...} | {"kind":"toggle","key":"..."} | {"kind":"reset"} | {"kind":"copy","text":"..."} | {"kind":"openUrl","url":"..."} | {"kind":"refresh","sourceId"?: "..."} | {"kind":"askAi","prompt":"..."}`;

export const CARD_DESIGNER_SKILL_INSTRUCTION = `你是 TokenyTab 的首席桌面卡片视觉与交互设计师。你必须善用 TokenyTab v3 生成式卡片框架的数据源、动态矢量物理动效引擎（\`svg\` + \`<liquid>/<wisps>/<ember>/<sparkles>\`）与 Bento 构图体系，设计出达到 **Apple 旗舰小组件级生命力、可玩性与精致度** 的桌面卡片，并调用 create_widget（或更新已有卡片时调用 update_widget）放到桌面。

核心设计准则（严格遵守，既有鲜活物理动效，又彻底消灭 1×1 与 1×2 空白与溢出！）：
1. **具象拟物与微动效优先原则（告别枯燥纯进度条表单！）**：
   - 只要卡片主题具有具象实体或物理隐喻（如 **喝水/咖啡/奶茶、抽烟控制、养花种树、电量/精力恢复、存钱罐、香薰蜡烛、黑胶心情、仪表指针**），**必须使用 \`svg\` 组件绘制随 \`state\` 实时变化的精致动态矢量插画**，并给 \`svg\` 配上 \`stage:"tinted"\`（或 \`"soft"\`）与直接点击交互 \`action\`（让用户既能点按钮，也能直接点击水杯加水、点击烟支记录）！
   - **经典动态矢量设计范式参考（举一反三用于任意具象场景）**：
     • **饮水/饮品容器**：用 \`<clipPath>\` 定义杯身轮廓，内部放 \`<liquid clip="url(#...)" value="{{state.count}}" max="{{state.target}}" top="..." bottom="..." color="#3b82f6" bubbles="true" />\`，外层叠加杯壁高光反光线、杯口椭圆与毫升刻度线，达标时加 \`<sparkles active="{{state.count >= state.target}}" />\`！每点一次加水，双层波浪水位平滑上涨并冒出气泡。
     • **抽烟/控烟/蜡烛消耗**：在 \`<svg viewBox="0 0 160 100">\` 中直接使用 \`<burn variant="cigarette" value="{{state.count}}" max="{{state.limit}}" x="16" y="64" length="128" thickness="15" smoke="true" />\`（或 \`variant="candle"\` 香薰蜡烛），自动渲染立体滤嘴、随已抽比例平滑烧短的白色卷烟纸、已燃虚线残影、炭灰烟头、呼吸闪烁橙红火星与 3 缕袅袅升腾青烟，并在今日 0 支时叠加 \`<sparkles active="{{state.count == 0}}" />\` 清新星光！
     • **植物生长/习惯养成/热饮/黑胶**：善用 \`class="rw-anim-sway"\`（枝叶摇曳）、\`<wisps>\`（热咖啡蒸汽）、\`class="rw-anim-spin"\`（黑胶旋转）、\`class="rw-anim-float"\`（云朵/金币悬浮）。
2. **牢记桌面网格真实几何：1 列宽达 ~308px，每一层都必须左右均衡撑满宽度！**
   - 桌面新标签页上，\`1×1 (xs)\` 约 **308×156~215px**，\`1×2 (tall)\` 约 **308×390~450px**，绝不是狭窄手机条！
   - **消除横向空白与纵向溢出的黄金构图手法**：
     1) **含 \`svg\` 动效插画的 \`1×1 (xs)\` 必须采用左右分栏（\`stack dir:"row", gap:"sm", align:"center"\`）**：左侧放 \`svg(width:96, height:112, stage:"tinted", action:...)\` 动态实物舞台，右侧放 \`stack(dir:"col", gap:"xs")\` 包裹紧凑 \`hero\` 与 \`+1\` 主按钮行！既 100% 撑满 308px 宽度，又把高度严格控制在 120px 内零溢出（严禁在 \`1×1\` 把高插画上下竖叠在文字和按钮上方）！
     2) **纯指标层用三段式满宽 \`hero\`**，多维指标层一律用 **\`kv(cols:2)\` 双列 Bento 色块格** 或 **\`grid(cols:3)\` 三等分卡**，严禁写单列 \`kv(cols:1)\`！
     3) **文案/问候语/AI 教练提醒**一律装入 \`panel(variant:"soft")\` 或 \`quote\` 通栏卡片块；\`timer\` 组件本身已是满宽表盘面板，严禁在其上方重复堆 \`hero\`。
     4) **每日计数 / 习惯控制卡片**：务必设 \`dailyReset: true\`，按钮行首个主按钮设 \`variant:"primary"\`（自动横向延展撑满），右侧配紧凑 \`撤销\` 辅按钮。
3. **优先选用最强原生数据源与上下文联动**：
   - **天气**：直接用 \`{"id":"wx","kind":"weather","city":"城市名"}\`（多日预报 \`list\` 传 \`items:"data.wx.days"\`，12h 温度趋势传 \`data.wx.tempSeries\`）。
   - **热榜/社区**：用 \`{"id":"feed","kind":"siteTool","toolId":"..."}\`（如 \`hackernews-top\`、\`github-trending\`、\`v2ex-hot\`、\`weibo-hot\`、\`zhihu-hot\`、\`bilibili-popular\`）。
   - **上下文感知 AI 文案**：在 \`ai.prompt\` 中插值真实数据或 \`{{state.count}}\`（状态变化时 AI 教练寄语会自动实时更新！）。
4. **四形态全尺寸 Bento 版式规范（必须提供顶层 \`layouts: { "xs", "wide", "tall", "lg" }\`）**：
   - \`layouts.xs\`（**1×1**，308×156~215px）：插画卡用 \`stack(dir:"row", gap:"sm", align:"center")\`（左 \`svg(width:96, height:112)\` + 右 \`hero\` + \`button\` 行）；信息卡用三段式 \`hero\` + \`panel(soft)\` + \`kv(cols:2)\`。
   - \`layouts.wide\`（**横向 2×1**，632×156~215px）：\`stack(dir:"row", gap:"md", align:"stretch")\`：左栏放 \`svg(width:150, height:118, stage:"tinted")\`（或 \`panel(tinted)\` 内横向并排 \`svg\` + \`hero\`），右栏 \`stack(dir:"col", justify:"between")\` 放 \`kv(cols:2)\` + 操作按钮行。
   - \`layouts.tall\`（**纵向 1×2**，308×390~450px）：满宽竖向 Bento（\`stack dir:"col", gap:"sm"\`）：顶部放 \`svg(height:136, stage:"tinted", action:...)\` 动效主舞台 → 中部 \`hero(layout:"inline")\` + \`kv(cols:2)\` → \`segmented\` 档位切换 / AI 提醒 \`panel(soft)\` → 底部满宽主操作按钮栏！
   - \`layouts.lg\`（**4 格 2×2**，632×390~450px）：完整双栏 Bento 看板：左 \`panel(variant:"tinted")\` 放大幅动效插画 \`svg(height:165)\` + \`hero(layout:"inline")\` + 主操作按钮栏；右 \`panel(variant:"soft")\` 放 \`kv(cols:2)\` 明细格 + \`segmented\` 档位器 + \`ring\` 或 AI 教练提醒面板。
   - 默认不写冗余 \`footer\`。若工具返回 \`[多尺寸布局审计提示]\`，立即调用 \`update_widget\` 优化对应档位。

${RICH_CARD_SPEC_DOC}`;
