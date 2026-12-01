// 工具 cards: 计算器, 金额大写, 上香. State lives in kv (see shared/features/planner.ts); the math and the
// conversions are pure modules (calc.ts, convert.ts). 计算器 switches to a scientific keypad in 放大.
import { ArrowLeftRight, Copy, Trash2, X } from "lucide-react";
import { type CSSProperties, type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { habitStreak, KV } from "../../shared/features/planner";
import { today } from "../../shared/settings";
import { useBi, useKv } from "../hooks";
import { copyText } from "../shell/ContextMenu";
import { type CalcKey, groupDigits, insertValue, press, preview, scientific, type SciKey, toExpr } from "./calc";
import { CardFrame, IconButton } from "./CardFrame";
import { useCanvas } from "./context";
import { IncenseSmoke } from "./incenseSmoke";
import { rmbUppercase } from "./convert";
import { useTicker } from "./widgets";
import "./fun.css";
import "./tools.css";

// ── 计算器 ─────────────────────────────────────────────────────────

interface CalcEntry {
	expr: string;
	result: string;
}

const HISTORY_SIZE = 5;

type PadKey = CalcKey | "=";

/** 5 × 5 keypad; AC, 0 and = take two cells. */
const PAD: { key: PadKey; kind?: "fn" | "op" | "eq"; wide?: boolean; label?: string }[] = [
	{ key: "AC", kind: "fn", wide: true },
	{ key: "(", kind: "fn" },
	{ key: ")", kind: "fn" },
	{ key: "÷", kind: "op" },
	{ key: "7" },
	{ key: "8" },
	{ key: "9" },
	{ key: "⌫", kind: "fn", label: "退格" },
	{ key: "×", kind: "op" },
	{ key: "4" },
	{ key: "5" },
	{ key: "6" },
	{ key: "%", kind: "fn" },
	{ key: "−", kind: "op" },
	{ key: "1" },
	{ key: "2" },
	{ key: "3" },
	{ key: "±", kind: "fn", label: "正负号" },
	{ key: "+", kind: "op" },
	{ key: "0", wide: true },
	{ key: "." },
	{ key: "=", kind: "eq", wide: true },
];

/** The scientific keys beside the standard pad (放大 → 科学); Ans and Rand insert a number. */
const SCI_PAD: { key: SciKey | "Ans" | "Rand"; label: string; title: string }[] = [
	{ key: "sin(", label: "sin", title: "正弦" },
	{ key: "cos(", label: "cos", title: "余弦" },
	{ key: "tan(", label: "tan", title: "正切" },
	{ key: "π", label: "π", title: "圆周率 π" },
	{ key: "ℯ", label: "e", title: "自然常数 e" },
	{ key: "sin⁻¹(", label: "sin⁻¹", title: "反正弦" },
	{ key: "cos⁻¹(", label: "cos⁻¹", title: "反余弦" },
	{ key: "tan⁻¹(", label: "tan⁻¹", title: "反正切" },
	{ key: "Ans", label: "Ans", title: "上一次的结果" },
	{ key: "mod", label: "mod", title: "取余数" },
	{ key: "²", label: "x²", title: "平方" },
	{ key: "³", label: "x³", title: "立方" },
	{ key: "^", label: "xʸ", title: "乘方" },
	{ key: "√(", label: "√x", title: "平方根" },
	{ key: "∛(", label: "∛x", title: "立方根" },
	{ key: "ln(", label: "ln", title: "自然对数" },
	{ key: "log(", label: "log", title: "常用对数（以 10 为底）" },
	{ key: "ℯ^(", label: "eˣ", title: "e 的乘方" },
	{ key: "10^(", label: "10ˣ", title: "10 的乘方" },
	{ key: "E", label: "EXP", title: "科学计数法输入：1.5 EXP 3 = 1.5×10³" },
	{ key: "⁻¹", label: "1/x", title: "倒数" },
	{ key: "!", label: "n!", title: "阶乘" },
	{ key: "abs(", label: "|x|", title: "绝对值" },
	{ key: "2^(", label: "2ˣ", title: "2 的乘方" },
	{ key: "Rand", label: "Rand", title: "0 到 1 的随机数" },
];

interface CalcMode {
	sci: boolean;
	/** Trigonometry in degrees (else radians). */
	deg: boolean;
	/** Show results as 1.23×10⁵. */
	notation: boolean;
}

const DEFAULT_CALC_MODE: CalcMode = { sci: false, deg: true, notation: false };

const KEYBOARD: Record<string, PadKey> = {
	"+": "+",
	"-": "−",
	"*": "×",
	x: "×",
	X: "×",
	"/": "÷",
	"%": "%",
	"(": "(",
	")": ")",
	".": ".",
	",": ".",
	"=": "=",
	Enter: "=",
	Backspace: "⌫",
	Escape: "AC",
	Delete: "AC",
	// the scientific keypad (放大 → 科学) only
	"^": "^",
	"!": "!",
	p: "π",
	e: "ℯ",
};

export function CalculatorCard() {
	const canvas = useCanvas();
	const t = useBi();
	const [history, setHistory] = useKv<CalcEntry[]>(KV.calcHistory, []);
	const [mode, setMode] = useKv<CalcMode>(KV.calcMode, DEFAULT_CALC_MODE);
	const [expr, setExpr] = useState("");
	// `fresh`: expr is the result of `done` (the expression that produced it) — a digit starts over
	const [done, setDone] = useState<string>();
	const [hit, setHit] = useState<string>();
	const [shake, setShake] = useState(0);
	// 放大: the tile opened large, where the scientific keypad fits
	const [zoomed, setZoomed] = useState(false);
	const rootRef = useRef<HTMLDivElement>(null);
	const hitTimer = useRef(0);
	const sci = zoomed && mode.sci;
	const fresh = done !== undefined;
	const live = preview(expr, mode.deg);

	useLayoutEffect(() => setZoomed(!!rootRef.current?.closest(".w-zoom")), []);

	const input = (key: PadKey) => {
		if (key !== "=") {
			setExpr(press(expr, fresh, key));
			setDone(undefined);
			return;
		}
		if (fresh || !expr) return;
		if (!live.value) {
			setShake((n) => n + 1);
			return;
		}
		const result = live.value;
		setHistory((prev) => [{ expr, result }, ...prev.filter((e) => e.expr !== expr)].slice(0, HISTORY_SIZE));
		setExpr(toExpr(result));
		setDone(expr);
	};

	/** A number into the expression: after an operator it is the next operand, after a value it multiplies. */
	const insert = (value: string) => {
		setExpr(insertValue(expr, fresh, value));
		setDone(undefined);
	};

	const sciInput = (key: (typeof SCI_PAD)[number]["key"]) => {
		if (key === "Ans") {
			if (history[0]) insert(history[0].result);
		} else if (key === "Rand") insert(String(Math.round(Math.random() * 1e6) / 1e6));
		else input(key);
	};

	/** A history result goes into the expression: appended after an operator, otherwise it replaces it. */
	const reuse = (result: string) => {
		setExpr(!fresh && /(?:[+−×÷(^]|mod)$/.test(expr) ? expr + toExpr(result) : toExpr(result));
		setDone(undefined);
	};

	const flash = (key: string) => {
		setHit(key);
		clearTimeout(hitTimer.current);
		hitTimer.current = window.setTimeout(() => setHit(undefined), 140);
	};

	const onKey = (e: KeyboardEvent) => {
		if (e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return;
		const key: PadKey | undefined = /^\d$/.test(e.key) ? (e.key as CalcKey) : KEYBOARD[e.key];
		if (!key || (!sci && !PAD.some((k) => k.key === key))) return;
		// handled here: no button activation on Enter, no composer focus on "/", no overlay close on Escape
		e.preventDefault();
		e.stopPropagation();
		input(key);
		flash(key);
	};
	useEffect(() => () => clearTimeout(hitTimer.current), []);

	const value = fresh ? expr.replace(/−/g, "-") : live.value;
	const shown = value && (sci && mode.notation ? scientific(value) : groupDigits(value));
	const copy = () => value && copyText(value, canvas.toast, t(`已复制 ${value}`, `Copied ${value}`));
	const setSci = (on: boolean) => setMode((m) => ({ ...m, sci: on }));

	return (
		<CardFrame
			icon="calculator"
			tone="slate"
			title={t("计算器", "Calculator")}
			subtitle={zoomed ? t("点结果复制 · 支持键盘输入", "Click result to copy · keyboard ready") : t("点结果复制 · 放大后可用科学计算器", "Click result to copy · expand for scientific")}
			className="fun-col calc-body"
			actions={history.length > 0 && <IconButton icon={Trash2} label={t("清空计算历史", "Clear history")} onClick={() => setHistory([])} />}
		>
			<div ref={rootRef} className={`calc${sci ? " sci" : ""}${zoomed ? " zoomed" : ""}`} tabIndex={-1} data-keys onKeyDown={onKey}>
				{zoomed && (
					<div className="calc-bar">
						<div className="seg calc-seg" role="tablist" aria-label={t("计算器类型", "Calculator mode")}>
							<button type="button" role="tab" aria-selected={!mode.sci} className={mode.sci ? "" : "on"} onClick={() => setSci(false)}>
								{t("标准", "Standard")}
							</button>
							<button type="button" role="tab" aria-selected={mode.sci} className={mode.sci ? "on" : ""} onClick={() => setSci(true)}>
								{t("科学", "Scientific")}
							</button>
						</div>
						{sci && (
							<div className="calc-flags">
								<button type="button" className="calc-flag on" title={t("三角函数的角度单位，点击切换", "Angle unit for trig functions")} onClick={() => setMode((m) => ({ ...m, deg: !m.deg }))}>
									{mode.deg ? t("角度 DEG", "DEG") : t("弧度 RAD", "RAD")}
								</button>
								<button
									type="button"
									className={`calc-flag${mode.notation ? " on" : ""}`}
									aria-pressed={mode.notation}
									title={t("结果用科学计数法显示，如 1.23×10⁵", "Show results in scientific notation")}
									onClick={() => setMode((m) => ({ ...m, notation: !m.notation }))}
								>
									{t("科学计数法", "Sci notation")}
								</button>
							</div>
						)}
					</div>
				)}
				<div className="calc-screen" tabIndex={0} aria-label={t("计算器显示屏，可直接用键盘输入", "Calculator display, type directly")}>
					<div className="calc-expr" title={fresh ? done : expr}>
						<span>{fresh ? `${done} =` : expr || " "}</span>
					</div>
					<button
						type="button"
						key={shake}
						className={`calc-result${live.error && !fresh ? " err" : ""}${fresh ? " final" : ""}${shake ? " shake" : ""}`}
						title={value ? t("点击复制结果", "Click to copy") : undefined}
						disabled={!value}
						onClick={copy}
					>
						{!fresh && live.error ? live.error : shown ? `${fresh ? "" : "= "}${shown}` : "0"}
					</button>
				</div>
				<div className="calc-hist fun-scroll">
					{history.length === 0 && <span className="meta">{t("计算历史会显示在这里", "History appears here")}</span>}
					{history.map((h) => (
						<button key={h.expr} type="button" className="calc-hist-row" title={t(`使用结果 ${h.result}`, `Use ${h.result}`)} onClick={() => reuse(h.result)}>
							<span className="ellipsis">{h.expr}</span>
							<b>= {groupDigits(h.result)}</b>
						</button>
					))}
				</div>
				{sci && (
					<div className="calc-sci">
						{SCI_PAD.map((k) => (
							<button
								key={k.key}
								type="button"
								className={`calc-key k-sci${hit === k.key ? " hit" : ""}`}
								title={k.title}
								aria-label={k.title}
								disabled={k.key === "Ans" && !history.length}
								onClick={() => sciInput(k.key)}
							>
								{k.label}
							</button>
						))}
					</div>
				)}
				<div className="calc-keys">
					{PAD.map((k) => (
						<button
							key={k.key}
							type="button"
							className={`calc-key${k.kind ? ` k-${k.kind}` : ""}${k.wide ? " wide" : ""}${hit === k.key ? " hit" : ""}`}
							aria-label={k.label ?? k.key}
							onClick={() => input(k.key)}
						>
							{k.key}
						</button>
					))}
				</div>
			</div>
		</CardFrame>
	);
}

// ── 单位换算 (Unit Converter — Global Metric ↔ Imperial) ──────────

type UnitGroupId = "length" | "weight" | "temp" | "data" | "area" | "speed";

interface UnitDef {
	id: string;
	symbol: string;
	zh: string;
	en: string;
	/** Convert value into group's base unit */
	toBase: (v: number) => number;
	/** Convert from group's base unit */
	fromBase: (v: number) => number;
}

const linear = (id: string, symbol: string, zh: string, en: string, factor: number): UnitDef => ({
	id,
	symbol,
	zh,
	en,
	toBase: (v) => v * factor,
	fromBase: (v) => v / factor,
});

const UNIT_GROUPS: { id: UnitGroupId; zh: string; en: string; defFrom: string; defTo: string; units: UnitDef[] }[] = [
	{
		id: "length",
		zh: "长度",
		en: "Length",
		defFrom: "mi",
		defTo: "km",
		units: [
			linear("km", "km", "千米", "Kilometer", 1000),
			linear("m", "m", "米", "Meter", 1),
			linear("cm", "cm", "厘米", "Centimeter", 0.01),
			linear("mm", "mm", "毫米", "Millimeter", 0.001),
			linear("mi", "mi", "英里", "Mile", 1609.344),
			linear("yd", "yd", "码", "Yard", 0.9144),
			linear("ft", "ft", "英尺", "Foot", 0.3048),
			linear("in", "in", "英寸", "Inch", 0.0254),
		],
	},
	{
		id: "weight",
		zh: "重量",
		en: "Weight",
		defFrom: "lb",
		defTo: "kg",
		units: [
			linear("kg", "kg", "千克", "Kilogram", 1),
			linear("g", "g", "克", "Gram", 0.001),
			linear("lb", "lb", "磅", "Pound", 0.45359237),
			linear("oz", "oz", "盎司", "Ounce", 0.028349523125),
			linear("st", "st", "英石", "Stone", 6.35029318),
		],
	},
	{
		id: "temp",
		zh: "温度",
		en: "Temp",
		defFrom: "F",
		defTo: "C",
		units: [
			{ id: "C", symbol: "°C", zh: "摄氏度", en: "Celsius", toBase: (v) => v, fromBase: (v) => v },
			{ id: "F", symbol: "°F", zh: "华氏度", en: "Fahrenheit", toBase: (v) => ((v - 32) * 5) / 9, fromBase: (v) => (v * 9) / 5 + 32 },
			{ id: "K", symbol: "K", zh: "开尔文", en: "Kelvin", toBase: (v) => v - 273.15, fromBase: (v) => v + 273.15 },
		],
	},
	{
		id: "data",
		zh: "数据",
		en: "Data",
		defFrom: "GB",
		defTo: "MB",
		units: [
			linear("B", "B", "字节", "Byte", 1),
			linear("KB", "KB", "KB", "Kilobyte", 1024),
			linear("MB", "MB", "MB", "Megabyte", 1024 ** 2),
			linear("GB", "GB", "GB", "Gigabyte", 1024 ** 3),
			linear("TB", "TB", "TB", "Terabyte", 1024 ** 4),
		],
	},
	{
		id: "speed",
		zh: "速度",
		en: "Speed",
		defFrom: "mph",
		defTo: "kmh",
		units: [
			linear("kmh", "km/h", "公里/时", "km/h", 1 / 3.6),
			linear("mph", "mph", "英里/时", "mph", 0.44704),
			linear("ms", "m/s", "米/秒", "m/s", 1),
			linear("kn", "kn", "节", "Knot", 0.514444444),
		],
	},
	{
		id: "area",
		zh: "面积",
		en: "Area",
		defFrom: "sqft",
		defTo: "sqm",
		units: [
			linear("sqm", "m²", "平方米", "Sq Meter", 1),
			linear("sqft", "ft²", "平方英尺", "Sq Foot", 0.09290304),
			linear("ha", "ha", "公顷", "Hectare", 10000),
			linear("ac", "ac", "英亩", "Acre", 4046.8564224),
		],
	},
];

function fmtUnitNumber(n: number): string {
	if (!Number.isFinite(n)) return "";
	if (Math.abs(n) >= 1e9 || (Math.abs(n) > 0 && Math.abs(n) < 1e-4)) return n.toPrecision(5).replace(/\.?0+e/, "e");
	return Number(n.toFixed(4)).toString();
}

export function UnitConvertCard() {
	const canvas = useCanvas();
	const t = useBi();
	const [groupId, setGroupId] = useState<UnitGroupId>("length");
	const group = UNIT_GROUPS.find((g) => g.id === groupId) ?? UNIT_GROUPS[0];
	const [fromId, setFromId] = useState(group.defFrom);
	const [toId, setToId] = useState(group.defTo);
	const [inputVal, setInputVal] = useState("1");

	const switchGroup = (id: UnitGroupId) => {
		const next = UNIT_GROUPS.find((g) => g.id === id) ?? UNIT_GROUPS[0];
		setGroupId(id);
		setFromId(next.defFrom);
		setToId(next.defTo);
		setInputVal(id === "temp" ? "72" : "1");
	};

	const fromUnit = group.units.find((u) => u.id === fromId) ?? group.units[0];
	const toUnit = group.units.find((u) => u.id === toId) ?? group.units[1] ?? group.units[0];
	const parsed = Number.parseFloat(inputVal);
	const output = Number.isFinite(parsed) ? fmtUnitNumber(toUnit.fromBase(fromUnit.toBase(parsed))) : "";

	const swap = () => {
		setFromId(toUnit.id);
		setToId(fromUnit.id);
		if (output) setInputVal(output);
	};

	const copyOut = () => {
		if (!output) return;
		const text = `${output} ${toUnit.symbol}`;
		copyText(text, canvas.toast, t(`已复制 ${text}`, `Copied ${text}`));
	};

	return (
		<CardFrame
			icon="convert"
			tone="teal"
			title={t("单位换算", "Unit Converter")}
			subtitle={t("公制 · 英制 · 温度 · 数据即时换算", "Metric · Imperial · Temp · Data")}
			className="fun-col uc-body"
		>
			<div className="uc-cats" role="tablist" aria-label={t("换算类别", "Category")}>
				{UNIT_GROUPS.map((g) => (
					<button key={g.id} type="button" role="tab" aria-selected={g.id === groupId} className={`uc-cat${g.id === groupId ? " on" : ""}`} onClick={() => switchGroup(g.id)}>
						{t(g.zh, g.en)}
					</button>
				))}
			</div>
			<div className="uc-grid">
				<div className="uc-box">
					<select className="uc-sel" aria-label={t("源单位", "From unit")} value={fromUnit.id} onChange={(e) => setFromId(e.target.value)}>
						{group.units.map((u) => (
							<option key={u.id} value={u.id}>
								{t(u.zh, u.en)} ({u.symbol})
							</option>
						))}
					</select>
					<input
						className="uc-val"
						type="text"
						inputMode="decimal"
						value={inputVal}
						placeholder="0"
						aria-label={t("输入数值", "Input value")}
						onChange={(e) => setInputVal(e.target.value)}
					/>
				</div>
				<button type="button" className="uc-swap" title={t("互换单位", "Swap units")} aria-label={t("互换单位", "Swap units")} onClick={swap}>
					<ArrowLeftRight className="i s" />
				</button>
				<button type="button" className="uc-box uc-out" title={output ? t("点击复制结果", "Click to copy result") : undefined} disabled={!output} onClick={copyOut}>
					<select
						className="uc-sel"
						aria-label={t("目标单位", "To unit")}
						value={toUnit.id}
						onClick={(e) => e.stopPropagation()}
						onChange={(e) => setToId(e.target.value)}
					>
						{group.units.map((u) => (
							<option key={u.id} value={u.id}>
								{t(u.zh, u.en)} ({u.symbol})
							</option>
						))}
					</select>
					<div className="uc-res">
						<span className="ellipsis">{output || "—"}</span>
						<span className="uc-sym">{toUnit.symbol}</span>
					</div>
				</button>
			</div>
		</CardFrame>
	);
}

// ── 金额大写 ───────────────────────────────────────────────────────

const AMOUNT_SAMPLE = "1234.56";

/** 金额大写: ¥ amount in, 人民币大写 as the hero (tap to copy); before any input a muted example shows. */
export function AmountCard() {
	const canvas = useCanvas();
	const [amount, setAmount] = useState("");
	const empty = !amount.trim();
	const result = rmbUppercase(empty ? AMOUNT_SAMPLE : amount);
	const ok = !empty && "text" in result;
	const copy = () => ok && copyText(result.text, canvas.toast, "已复制大写金额");
	const long = "text" in result && result.text.length > 16;

	return (
		<CardFrame icon="banknote" tone="red" title="金额大写" subtitle="数字转人民币大写" className="fun-col amt-body">
			<label className="amt-field">
				<span className="amt-cur" aria-hidden>
					¥
				</span>
				<input
					value={amount}
					placeholder={AMOUNT_SAMPLE}
					inputMode="decimal"
					spellCheck={false}
					aria-label="金额"
					onChange={(e) => setAmount(e.target.value)}
					onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && copy()}
				/>
				{ok && <span className="amt-num">¥{result.amount}</span>}
				{!empty && (
					<button type="button" className="amt-clear" aria-label="清空" onClick={() => setAmount("")}>
						<X className="i" />
					</button>
				)}
			</label>
			<button type="button" className={`amt-hero${ok ? " ok" : empty ? " sample" : " err"}${long ? " long" : ""}`} disabled={!ok} title={ok ? "点击复制" : undefined} onClick={copy}>
				<span className="amt-head">
					<span className="amt-tag">{empty ? `示例 · ¥${AMOUNT_SAMPLE}` : "人民币大写"}</span>
					{ok && (
						<span className="amt-copy">
							<Copy className="i" />
							复制
						</span>
					)}
				</span>
				<span className="amt-text">{"text" in result ? result.text : result.error}</span>
			</button>
		</CardFrame>
	);
}

// ── 上香 ───────────────────────────────────────────────────────────

type Deity = "caishen" | "kaoshen";

interface Offering {
	/** When the current three sticks were lit; they burn for BURN_MS. */
	litAt?: number;
	/** The blessing drawn when they were lit. */
	blessing?: string;
	/** Days (YYYY-MM-DD) with an offering. */
	days: string[];
	total: number;
	wish?: { day: string; text: string };
}

interface IncenseState {
	deity: Deity;
	caishen: Offering;
	kaoshen: Offering;
}

const DEFAULT_INCENSE: IncenseState = { deity: "caishen", caishen: { days: [], total: 0 }, kaoshen: { days: [], total: 0 } };

const BURN_MS = 30 * 60_000;

const DEITIES: Record<Deity, { name: string; glyph: string; image: string; idle: string; wish: string; blessings: string[] }> = {
	caishen: {
		name: "财神",
		glyph: "財",
		image: "/shrine/caishen.webp",
		idle: "诚心敬香，财运亨通",
		wish: "许个心愿，如：今年加薪",
		blessings: ["财源广进", "日进斗金", "招财进宝", "恭喜发财", "财运亨通", "金玉满堂", "生意兴隆", "富贵吉祥", "年年有余", "五福临门", "大吉大利", "好运连连"],
	},
	kaoshen: {
		name: "考神",
		glyph: "文",
		image: "/shrine/kaoshen.webp",
		idle: "敬一炷香，文思泉涌",
		wish: "许个心愿，如：考研上岸",
		blessings: ["逢考必过", "金榜题名", "下笔如有神", "蟾宫折桂", "一举夺魁", "学业有成", "独占鳌头", "思如泉涌", "旗开得胜", "前程似锦", "门门高分", "心想事成"],
	},
};

export function IncenseCard() {
	const canvas = useCanvas();
	const [state, setState] = useKv<IncenseState>(KV.incense, DEFAULT_INCENSE);
	const now = useTicker(5000);
	const day = today(new Date(now));
	const deity = state.deity;
	const meta = DEITIES[deity];
	const log = state[deity];
	// the ticker can lag Date.now() (used for litAt) by a few seconds
	const elapsed = log.litAt === undefined ? Number.POSITIVE_INFINITY : Math.max(0, now - log.litAt);
	const burning = elapsed < BURN_MS;
	const litToday = log.days.includes(day);
	const streak = habitStreak(log.days, day);
	const savedWish = log.wish?.day === day ? log.wish.text : "";
	const [wish, setWish] = useState(savedWish);
	const [note, setNote] = useState<string>();
	const [broken, setBroken] = useState<Record<string, true>>({});
	const noteTimer = useRef(0);
	const sticksRef = useRef<HTMLDivElement>(null);
	// The sticks burn down by a CSS animation started when they mount (keyed by litAt below): lit sticks stand at full
	// height at once, and a reload picks the burn up where it was.
	const burnDelay = useMemo(() => (log.litAt === undefined ? 0 : -Math.min(BURN_MS, Date.now() - log.litAt)), [log.litAt]);

	useEffect(() => setWish(savedWish), [deity, savedWish]);
	useEffect(() => () => clearTimeout(noteTimer.current), []);

	const flash = (text: string) => {
		setNote(text);
		clearTimeout(noteTimer.current);
		noteTimer.current = window.setTimeout(() => setNote(undefined), 2600);
	};

	const light = () => {
		if (burning) {
			flash("香火正旺");
			return;
		}
		const pool = meta.blessings.filter((b) => b !== log.blessing);
		const blessing = pool[Math.floor(Math.random() * pool.length)];
		const text = wish.trim();
		setState((prev) => {
			const current = prev[prev.deity];
			return {
				...prev,
				[prev.deity]: {
					...current,
					litAt: Date.now(),
					blessing,
					total: current.total + 1,
					days: current.days.includes(day) ? current.days : [...current.days, day].slice(-400),
					wish: text ? { day, text } : current.wish?.day === day ? current.wish : undefined,
				},
			};
		});
		canvas.toast(`已给${meta.name}上香：${blessing}`);
	};

	/** After today's offering, edits to the wish are saved with it. */
	const saveWish = () => {
		const text = wish.trim();
		if (!litToday || text === savedWish) return;
		setState((prev) => ({ ...prev, [deity]: { ...prev[deity], wish: text ? { day, text } : undefined } }));
	};

	const left = burning ? 1 - elapsed / BURN_MS : 0;
	const minutes = Math.max(1, Math.ceil((BURN_MS - elapsed) / 60_000));
	const sticks = burning ? "lit" : litToday ? "ash" : "none";
	const blessing = (burning || litToday) && log.blessing;

	return (
		<CardFrame
			icon="incense"
			tone={deity === "caishen" ? "red" : "blue"}
			title="上香"
			subtitle={burning ? `${meta.name}香火正旺 · 还剩 ${minutes} 分钟` : litToday ? `今日已给${meta.name}上香` : `给${meta.name}上一炷香`}
			className="fun-col inc-body"
		>
			<div className={`inc ${deity}`}>
				<div className="inc-shrine">
					<span className={`inc-halo${burning ? " lit" : ""}`} />
					{broken[meta.image] ? (
						<span className="inc-glyph" aria-label={meta.name}>
							{meta.glyph}
						</span>
					) : (
						<img className="inc-deity" src={meta.image} alt={meta.name} draggable={false} onError={() => setBroken((b) => ({ ...b, [meta.image]: true }))} />
					)}
					<div className="inc-altar">
						<div
							key={sticks === "lit" ? log.litAt : sticks}
							ref={sticksRef}
							className={`inc-sticks ${sticks}`}
							style={{ "--left": left, "--burn": `${BURN_MS}ms`, "--delay": `${burnDelay}ms` } as CSSProperties}
							aria-hidden
						>
							<span className="inc-stick" />
							<span className="inc-stick" />
							<span className="inc-stick" />
						</div>
						{burning && <IncenseSmoke sticks={sticksRef} />}
						{broken.burner ? (
							<span className="inc-burner fallback" />
						) : (
							<img className="inc-burner" src="/shrine/xianglu.webp" alt="香炉" draggable={false} onError={() => setBroken((b) => ({ ...b, burner: true }))} />
						)}
					</div>
				</div>
				<div className="inc-side">
					<div className="inc-top">
						<div className="seg inc-seg" role="tablist" aria-label="选择神明">
							{(Object.keys(DEITIES) as Deity[]).map((d) => (
								<button key={d} type="button" role="tab" aria-selected={d === deity} className={d === deity ? "on" : ""} onClick={() => setState((prev) => ({ ...prev, deity: d }))}>
									{DEITIES[d].name}
								</button>
							))}
						</div>
						{note ? <span className="inc-note">{note}</span> : burning && <span className="inc-time">还剩 {minutes} 分钟</span>}
					</div>
					<div className={`inc-bless${blessing ? " on" : ""}`}>{blessing || meta.idle}</div>
					<div className="inc-stats">
						<span className={`inc-stat${litToday ? " on" : ""}`}>
							<span className="meta">今日</span>
							<b>{litToday ? "已上香" : "未上香"}</b>
						</span>
						<span className="inc-stat">
							<span className="meta">累计</span>
							<b>{log.total} 次</b>
						</span>
						<span className="inc-stat">
							<span className="meta">连续</span>
							<b>{streak} 天</b>
						</span>
					</div>
					<span className="inc-line meta">
						累计 {log.total} 次 · 连续 {streak} 天
					</span>
					<div className="inc-act">
						<input
							className="mini-input flush inc-wish"
							value={wish}
							maxLength={40}
							placeholder={meta.wish}
							onChange={(e) => setWish(e.target.value)}
							onBlur={saveWish}
							onKeyDown={(e) => {
								if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
								if (litToday) saveWish();
								else light();
							}}
						/>
						<button type="button" className="inc-light" onClick={light}>
							上香
						</button>
					</div>
				</div>
			</div>
		</CardFrame>
	);
}
