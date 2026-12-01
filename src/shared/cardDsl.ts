// Declarative Generative Desktop Card DSL (TokenyTab v2):
// CSP-safe, theme-native, size-aware component tree + data sources + persistent state + safe actions.
// Designed so LLMs (including fast models like DeepSeek) can reliably compose Apple-Widget-grade
// interactive desktop cards that adapt seamlessly across 1×1, 2×1, 1×2, 2×2, 3×2 and fullscreen zoom.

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
			gap?: "xs" | "sm" | "md" | "lg";
			align?: "start" | "center" | "end" | "stretch";
			justify?: "start" | "center" | "end" | "between";
			wrap?: boolean;
			children: CardNode[];
	  })
	| (CardNodeBase & {
			type: "grid";
			cols?: number | "auto";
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
			tone?: CardTone;
			align?: "left" | "center";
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
	/** Root component tree. */
	body: CardNode;
	/** Optional compact footer node (e.g. refresh button, timestamp, quick actions). */
	footer?: CardNode;
}

// ── Size tier detection ─────────────────────────────────────────────

export function sizeTierFor(bodyWidth: number, bodyHeight: number, zoomed = false): CardSizeTier {
	if (zoomed) return "zoom";
	const wide = bodyWidth >= 400;
	// Uses actual usable body height (after subtracting card header & footer).
	const tall = bodyHeight >= 240;
	if (wide && tall) return "lg";
	if (wide) return "wide";
	if (tall) return "tall";
	return "xs";
}

// ── Safe path, template & arithmetic expression evaluator (zero eval) ─

export interface CardEvalContext {
	state: Record<string, unknown>;
	data: Record<string, unknown>;
	series: Record<string, Record<string, number[]>>;
	item?: unknown;
	$index?: number;
	tier: CardSizeTier;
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

/** Tiny safe recursive-descent arithmetic parser (+, -, *, /, parentheses, numbers & path identifiers). */
function evalArithmetic(expr: string, ctx: CardEvalContext): number | undefined {
	const tokens: string[] = [];
	const re = /\s*([()+\-*/]|'[^']*'|"[^"]*"|[A-Za-z0-9_$.[\]]+)\s*/g;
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
		if (tok === "(") {
			pos++;
			const v = parseExpr();
			if (peek() !== ")") return undefined;
			pos++;
			return v;
		}
		pos++;
		const val = lookupIdentifier(ctx, tok);
		const num = typeof val === "number" ? val : typeof val === "string" && val.trim() !== "" ? Number(val) : Number.NaN;
		return Number.isFinite(num) ? num : undefined;
	};

	const result = parseExpr();
	return pos === tokens.length && result !== undefined && Number.isFinite(result) ? result : undefined;
}

function applyPipe(value: unknown, pipeExpr: string): unknown {
	const colon = pipeExpr.indexOf(":");
	const name = (colon >= 0 ? pipeExpr.slice(0, colon) : pipeExpr).trim();
	const arg = colon >= 0 ? pipeExpr.slice(colon + 1).trim() : "";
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

/** Evaluate a single expression (with optional `| pipe` formatters or simple arithmetic). */
export function evalExpression(raw: string, ctx: CardEvalContext): unknown {
	const segments = raw.split("|").map((s) => s.trim());
	const baseExpr = segments[0];
	let val: unknown;
	if (/[+\-*/()]/.test(baseExpr) && !/^['"]/.test(baseExpr)) {
		val = evalArithmetic(baseExpr, ctx);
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

// ── Validation & normalization (self-healing feedback for LLMs) ─────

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
]);

const VALID_TONES = new Set<CardTone>(["violet", "green", "red", "orange", "yellow", "blue", "indigo", "teal", "pink", "slate"]);
const VALID_TIERS = new Set<CardSizeTier>(["xs", "wide", "tall", "lg", "zoom"]);
const VALID_SOURCE_KINDS = new Set<CardSource["kind"]>(["json", "feed", "clock", "ai", "local"]);

function validateNode(raw: unknown, path: string, depth: number): CardNode {
	if (depth > 8) throw new Error(`${path} 嵌套过深（最多 8 层）`);
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} 必须是组件对象`);
	const node = { ...(raw as Record<string, unknown>) };
	const type = node.type;
	if (typeof type !== "string" || !VALID_NODE_TYPES.has(type as CardNode["type"])) {
		throw new Error(`${path}.type="${String(type)}" 无效，允许值：${[...VALID_NODE_TYPES].join(", ")}`);
	}
	if (Array.isArray(node.showOn)) node.showOn = node.showOn.filter((t) => typeof t === "string" && VALID_TIERS.has(t as CardSizeTier));
	if (Array.isArray(node.hideOn)) node.hideOn = node.hideOn.filter((t) => typeof t === "string" && VALID_TIERS.has(t as CardSizeTier));
	if (typeof node.tone === "string" && !VALID_TONES.has(node.tone as CardTone)) delete node.tone;

	switch (type) {
		case "panel":
		case "stack":
		case "grid":
			if (!Array.isArray(node.children)) throw new Error(`${path} (${type}) 缺少 children 数组`);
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
			if (typeof node.stateKey !== "string" || !node.stateKey) throw new Error(`${path} (${type}) 缺少 stateKey`);
			break;
		case "button":
			if (typeof node.label !== "string" || !node.action || typeof node.action !== "object") {
				throw new Error(`${path} (button) 缺少 label 或 action`);
			}
			break;
		case "list":
			if (node.items === undefined) throw new Error(`${path} (list) 缺少 items（数组或数据路径字符串）`);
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
	}
	return node as unknown as CardNode;
}

/** Validate and normalize a RichCardSpec; throws an actionable error message so an LLM can self-correct. */
export function validateRichCardSpec(raw: unknown): RichCardSpec {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("card spec 必须是对象");
	const obj = { ...(raw as Record<string, unknown>) };
	if (obj.type !== "card") throw new Error('RichCardSpec 的 type 必须为 "card"');
	if (!obj.body) throw new Error("card spec 缺少 body 根节点");

	if (obj.tone && (typeof obj.tone !== "string" || !VALID_TONES.has(obj.tone as CardTone))) delete obj.tone;

	if (obj.sources !== undefined) {
		if (!Array.isArray(obj.sources)) throw new Error("sources 必须是数组");
		for (let i = 0; i < obj.sources.length; i++) {
			const s = obj.sources[i] as Record<string, unknown> | undefined;
			if (!s || typeof s !== "object" || typeof s.id !== "string" || !s.id) throw new Error(`sources[${i}] 缺少 id`);
			if (typeof s.kind !== "string" || !VALID_SOURCE_KINDS.has(s.kind as CardSource["kind"])) {
				throw new Error(`sources[${i}].kind 无效，允许：json, feed, clock, ai, local`);
			}
			if ((s.kind === "json" || s.kind === "feed") && (typeof s.url !== "string" || !/^https?:\/\//i.test(s.url))) {
				throw new Error(`sources[${i}] (${s.kind}) 必须提供有效的 http(s) url`);
			}
			if (s.kind === "ai" && (typeof s.prompt !== "string" || !s.prompt.trim())) {
				throw new Error(`sources[${i}] (ai) 缺少 prompt`);
			}
		}
	}

	if (obj.size && typeof obj.size === "object") {
		const sz = obj.size as { default?: unknown; min?: unknown };
		if (Array.isArray(sz.default) && sz.default.length === 2) {
			const cw = Math.max(1, Math.min(4, Math.round(Number(sz.default[0]) || 1)));
			const ch = Math.max(1, Math.min(3, Math.round(Number(sz.default[1]) || 1)));
			sz.default = [cw, ch];
		}
	}

	obj.body = validateNode(obj.body, "body", 0);
	if (obj.footer !== undefined) obj.footer = validateNode(obj.footer, "footer", 0);

	return obj as unknown as RichCardSpec;
}

// ── Complete Specification & Built-in Skill Prompt for AI Card Generation ─

export const RICH_CARD_SPEC_DOC = `支持生成丰富交互式桌面卡片 {"type":"card", ...}（同时兼容旧版简单类型）：

1. 卡片外壳字段（顶层）：
- type: "card"（必填）
- subtitle?: 副标题（简洁，≤18字）
- icon?: "sparkles"|"clock"|"trend"|"coffee"|"habit"|"target"|"flame"|"feather"|"sun"|"calendar"|"hourglass"|"earth"|"news"|"listchecks"|"zap"|"globe"|"bookmark"|"heart"|"blocks"
- tone?: "violet"|"green"|"red"|"orange"|"yellow"|"blue"|"indigo"|"teal"|"pink"|"slate"
- bare?: true|false（自动决定是否隐藏顶部标题栏：设为 true 可释放约 56px 顶部高度，悬停时自动浮现操作栏；适合单主题沉浸/计数/打卡/倒计时/诗词/摸鱼卡；多区块仪表盘/列表卡则设为 false 保留清晰标题栏）
- backdrop?: {"preset":"accent"|"aurora"|"sunset"|"ocean"|"midnight"|"forest"|"amber"|"rose"|"slate","mode":"auto"|"vivid"|"surface"}（默认 mode:"auto" 自动随用户浅色/深色主题、毛玻璃/柔光实底/线框材质无缝切换，并自动保证文字 WCAG 高对比度；需要浓郁氛围海报感时可设 mode:"vivid"；省略 backdrop 则完全使用原生主题卡片表面）
- size?: {"default":[cw,ch]} 推荐初始网格尺寸：[1,1]紧凑方块、[2,1]横条仪表盘、[1,2]竖版清单、[2,2]完整面板、[3,2]宽屏看板
- dailyReset?: true（每天 0 点自动把 state 重置回初始值，适合喝水/习惯/每日打卡）
- state?: 初始持久化状态对象（如 {"count":0,"target":8,"tab":"today","todos":[{"id":"1","text":"喝第一杯水","done":false}]}）
- sources?: 数据源数组（结果注入 data.<id> 与 series.<id>）：
  • {"id":"clk","kind":"clock","timezones":["Asia/Shanghai","America/New_York","Europe/London","Asia/Tokyo"],"offWorkHour":18,"payday":15}
    → data.clk 含：time(HH:MM), seconds(HH:MM:SS), date, cnDate, offWorkText(如"3小时20分"), workProgress(0-100), weekendDays, paydayDays, monthProgress, yearProgress, zones([{city,time,date,isDay,badge}])
  • {"id":"wb","kind":"local"}
    → data.wb 含用户本地工作台实时数据：tasks.{todayTotal,todayDone,todayOpen,todayPct,openTotal,top:[{title,sub,badge}]}, focus.{active,minutesToday,sessionsToday}, notes.{total}, tabs.{count}
  • {"id":"api","kind":"json","url":"免Key公开JSON接口","refreshMinutes":5,"track":{"btc":"bitcoin.usd"}}
    → data.api 为 JSON 原文；series.api.btc 自动记录近30次数值数组供 chart 渲染
  • {"id":"rss","kind":"feed","url":"RSS/Atom地址","limit":6,"refreshMinutes":15}
    → data.rss.items 为 [{title,url,sub}]
  • {"id":"gen","kind":"ai","prompt":"提示词","refreshHours":24,"format":"text"|"json"}
    → text 时 data.gen.text；json 时 data.gen 为解析后的 JSON 对象
- body: 组件树根节点；footer?: 底部操作区节点

2. 模板插值与响应式尺寸（关键规范）：
- 任意文案/数值字段支持 {{state.xxx}}、{{data.id.path}}、简单四则运算 {{state.count / state.target * 100 | round}} 及管道 |round、|fixed:2、|num、|pct:1、|default:文案、|countDone、|countOpen、|countAll
- 容器自动按真实宽高分为 5 档：xs(1×1)、wide(2×1)、tall(1×2)、lg(2×2)、zoom(放大全屏)
- 任意组件支持 showOn/hideOn（如 "hideOn":["xs"]、"showOn":["wide","lg","zoom"]）与 when 条件（如 "state.count >= state.target"）
- stack 的 dir:"auto" 在 xs/tall 自动纵排，在 wide/lg/zoom 自动横排；gap 用 "xs"|"sm"|"md"|"lg"，justify 用 "start"|"center"|"end"|"between"

3. 标准组件清单（type）：
- 布局与分区：
  • panel(variant?:"tinted"|"soft"|"outline",tone?,gap?,align?,justify?,children) — 带柔和底色/微边框的 Bento 子面板，用来包裹左侧核心焦点（如倒计时、饮水圆环、主时间），避免控件裸浮在空白区域里！
  • stack(dir:"col"|"row"|"auto",gap,align,justify,wrap,children) / grid(cols:2|3|"auto",minColWidth,gap,children) / tabs(stateKey,items:[{id,label,content}]) / divider(label?)
- 指标可视化：
  • hero(label?,value,unit?,delta?,sub?,tone?,align?) — 视觉焦点大字
  • kpi(label,value,unit?,delta?,sub?,tone?) — 紧凑指标卡片（仅短数字/短词 ≤8 字）
  • ring(value,max?,label?,sub?,unit?,tone?,size?:"sm"|"md"|"lg") — SVG 发光环形仪表盘
  • progress(value,max?,label?,valueText?,tone?,segments?,stateKey?) — 渐变进度条；设 segments + stateKey 时可点击分段直接设值（如 8 格喝水进度）
  • chart(chartType:"area"|"line"|"bar",series:"series.api.btc"|[...],labels?,tone?,height?,showValues?) — 趋势图表
  • countdown(target:"ISO时间",start?:"ISO开始时间",label?,unit?:"days"|"full",showProgress?,tone?) — 实时倒计时
- 内容列表与打卡：
  • list(items:"data.clk.zones"|[...],template?:{title:"{{item.city}}",sub?,value:"{{item.time}}",badge?,url?,tone?},limit?,compact?,emptyText?) — 内置精致分割线；传入 clock 时区数据时会自动渲染白天/夜晚模拟表盘！
  • checklist(stateKey,title?,placeholder?,allowAdd?,showProgress?) — 带分割线与完成度徽章的精致勾选清单
  • habitGrid(stateKey,placeholder?,allowAdd?,tone?) — 7 天（周一到周日）可视化打卡矩阵 + 连续天数火焰徽章（state 初始值如 [{"id":"h1","name":"喝足8杯水","days":[]},{"id":"h2","name":"阅读20分钟","days":[]}]）
  • tags(items:[{label,url?,tone?,action?}]) — 胶囊标签/链接/快捷操作
  • markdown(text) / quote(text,author?,source?)（内置宋体衬线排版，适合诗词/名言） / image(src,alt?,aspect?,caption?)
- 交互控件：
  • button(label,icon?,variant?:"primary"|"soft"|"ghost",size?:"sm"|"md",action)
  • stepper(stateKey,label?,step?,min?,max?,unit?) — 精致紧凑步进器
- 动作 action：{"kind":"inc","key":"count","by":1,"min":0,"max":20} | {"kind":"set","key":"...","value":...} | {"kind":"toggle","key":"..."} | {"kind":"reset"} | {"kind":"copy","text":"..."} | {"kind":"openUrl","url":"..."} | {"kind":"refresh","sourceId":"..."} | {"kind":"askAi","prompt":"..."}`;

export const CARD_DESIGNER_SKILL_INSTRUCTION = `你是 TokenyTab 的首席桌面卡片视觉设计师。你设计的卡片必须达到 **Apple 小组件 / TokenyTab 原生内置插件级** 的克制、平衡、精致视觉质感，并调用 create_widget（或更新已有卡片时调用 update_widget）放到桌面。

美学与版式铁律（必须严格遵守，杜绝丑陋松散的拼装感）：
1. **用 panel 打造 Bento 分区秩序（拒绝组件裸浮在空白里）**：
   - 双栏卡片（stack dir:"auto"）中，**左侧核心焦点必须用 panel(variant:"tinted", align:"center", justify:"center", gap:"md") 包裹**，形成一块柔和的色块锚点，右侧放置带分割线的 list / checklist / kpi 网格。
   - **绝对禁止**在单列里用 justify:"between" 把两个小组件撑开留出大块空白！核心数字/圆环与其步进器或按钮要紧凑成组（gap:"sm" 或 "md"）。
2. **极度克制，禁止重复控件与冗余 footer**：
   - **同一动作只保留 1 个最顺手的入口！**例如喝水卡片：左侧 panel 里已有 ring + stepper（或 1 个主按钮「+1 杯」），就**绝不要**在右侧又塞「喝一杯/+250ml」标签、又在 footer 里再塞一个「喝一杯」按钮！
   - **能不写 footer 就不写 footer**：只有当主操作确实放不下（如诗词卡的「换一首/复制」、行情卡的「刷新」）时才用单行轻量 footer，且 footer 只允许放简洁 button，严禁塞 kpi 块。
   - 已有 ring 或 checklist(showProgress:true) 时，不要再多放一条重复的 progress 条。
   - **kpi.value 仅限短数字/短词（≤8 字）**；诗词必须用 quote（自动宋体衬线排版），赏析/摘要用 markdown。
3. **4 套经验证的原生级版式蓝图（优先套用）**：
   - **蓝图 A（左锚点面板 + 右清单/列表）**— 适合喝水与习惯打卡、工作台总览、世界时钟：
     • 不加厚重全卡渐变（或用轻量 mode:"auto"），body 用 stack(dir:"auto", gap:"md")：
       左 = panel(variant:"tinted", tone:主色, align:"center", justify:"center", gap:"sm", children:[ring 或 hero, 1 个核心操作如 stepper])
       右 = checklist(title:"今日习惯", allowAdd:true, showProgress:true) 或 list(compact:false)
     • 无冗余 footer！缩到 xs (1×1) 时右侧 hideOn:["xs"]，只剩精致的左侧主面板。
   - **蓝图 B（7 日习惯矩阵）**— 适合纯习惯追踪：
     • body 直接用 habitGrid(stateKey:"habits", allowAdd:true, tone:"green")，无额外堆砌，还原原生习惯打卡的高级感！
   - **蓝图 C（Hero + 渐变进度条 + 底部 3 栏数据卡）**— 适合摸鱼日历、目标进度：
     • 上半区：hero(大数字) + progress(渐变条)；下半区：grid(cols:3) 放 3 个等宽居中 kpi（距周末/距发薪/年进度）；无需多余标签和繁琐 footer。
   - **蓝图 D（居中衬线体诗意卡）**— 适合每日一诗、每日一句：
     • bare:true + backdrop(preset:"accent", mode:"auto")；主体仅放 quote(诗句+作者出处) + 1 句简短 markdown 赏析（hideOn:["xs"]），footer 靠右放「换一首」与「复制」两个轻量按钮。
4. **标题栏自动取舍（bare）与真实高度预算**：
   - **主动判断 bare（是否显示顶部标题栏）**：
     • **单主题沉浸 / 轻量计数 / 打卡 / 倒计时 / 摸鱼 / 诗词类卡片**（尤其是 [1,1] 或 [2,1] 尺寸，主体内已有「今日已抽」「今日饮水」「距离下班」等清晰标签），**应设 bare: true** 隐藏重复标题栏、释放约 56px 内部高度，让视觉更沉浸、绝不拥挤！
     • **多区块仪表盘 / 列表 / 习惯矩阵 / 行情 / 双清单类大卡**（[2,2] / [1,2]），设 bare: false（或不填）保留图标+标题栏，明确卡片身份。
   - **高度预算（扣除标题栏后的真实可用高度）**：
     • 有标题栏的 [2,1] 正文可用高度仅约 **140px**（bare:true 约 195px），只放精简双栏（如左侧圆环+步进器，右侧 2 个 KPI），**不要再叠加分割线 + 长段文字 + 底部按钮**！
     • 含 3~4 行列表、多标签 tabs、habitGrid、双栏清单、双图表、或「主区 + 提示文案 + 操作按钮」的卡片，size.default 必须设 [2,2]（或把长提示/辅助区加上 hideOn:["xs","wide"]）。
   - 所有辅助明细、副面板与列表均设置 hideOn:["xs"]，确保 1×1 时干净聚焦、0 截断。
5. **自动主题与材质适配**：
   - **信息工具类卡片（习惯打卡、工作台、世界时钟、行情、清单）默认省略 backdrop（使用原生清透毛玻璃/柔光表面）**，用内部 panel(variant:"tinted") 提供层次感，与内置卡片风格 100% 统一！
   - 仅情绪氛围类卡片（摸鱼日历、倒数日、每日一诗）使用 backdrop: {"preset":"...","mode":"auto"}，自动跟随浅色/深色与毛玻璃/实底/线框切换。
6. **真实数据原则**：时间/摸鱼/多城市时钟用 kind:"clock"；本地任务/专注/标签用 kind:"local"；行情/汇率用免 Key 公开 API（如 api.coingecko.com、open.er-api.com）并配 track；每日诗词/灵感用 kind:"ai"；打卡/清单务必配 state + dailyReset（如适用）。严禁编造需 Key 的私有 API。

${RICH_CARD_SPEC_DOC}`;
