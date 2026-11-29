// 计算器: a small recursive-descent evaluator and the keypad's editing rules. No eval: the extension CSP forbids it,
// and a parser gives readable errors. Standard: + − × ÷, postfix %, unary minus, parentheses, implicit ×. Scientific
// (the 放大 view): ^ and mod, sin cos tan and their inverses (degrees or radians), ln log √ ∛ |x|, postfix ² ³ ! ⁻¹,
// the constants π and ℯ, and E for entering powers of ten (1.5E−3). ℯ is its own glyph, so "1e+20" stays a number.

export class CalcError extends Error {}

type Op = "+" | "-" | "*" | "/" | "^" | "mod";
type Fn = "sin" | "cos" | "tan" | "sin⁻¹" | "cos⁻¹" | "tan⁻¹" | "ln" | "log" | "abs" | "√" | "∛";
type Post = "%" | "!" | "²" | "³" | "⁻¹";
type Token = { t: "num"; v: number } | { t: "op"; v: Op } | { t: "post"; v: Post } | { t: "fn"; v: Fn } | { t: "(" } | { t: ")" };

const OPS: Record<string, Op> = { "+": "+", "-": "-", "−": "-", "*": "*", "×": "*", x: "*", X: "*", "/": "/", "÷": "/", "^": "^" };
/** Longest first, so "sin⁻¹" wins over "sin". */
const FNS: Fn[] = ["sin⁻¹", "cos⁻¹", "tan⁻¹", "sin", "cos", "tan", "abs", "log", "ln", "√", "∛"];
const POSTS: Post[] = ["⁻¹", "%", "!", "²", "³"];
const CONSTS: Record<string, number> = { π: Math.PI, ℯ: Math.E };

function tokenize(src: string): Token[] {
	const out: Token[] = [];
	let i = 0;
	while (i < src.length) {
		const c = src[i];
		const rest = src.slice(i);
		if (c === " " || c === ",") {
			i++;
		} else if (/[\d.]/.test(c)) {
			let j = i;
			while (j < src.length && /[\d.]/.test(src[j])) j++;
			const mantissa = src.slice(i, j);
			if (mantissa === "." || mantissa.indexOf(".") !== mantissa.lastIndexOf(".")) throw new CalcError("数字格式不对");
			// powers of ten: 1.5E3, 1.5E−3, and results printed as 1e+20 / 1e-12
			const exp = /^[eE]([+\-−]?)(\d+)/.exec(src.slice(j));
			let value = Number(mantissa);
			if (exp) {
				value *= 10 ** (exp[1] === "-" || exp[1] === "−" ? -Number(exp[2]) : Number(exp[2]));
				j += exp[0].length;
			}
			out.push({ t: "num", v: value });
			i = j;
		} else if (CONSTS[c] !== undefined) {
			out.push({ t: "num", v: CONSTS[c] });
			i++;
		} else if (rest.startsWith("mod")) {
			out.push({ t: "op", v: "mod" });
			i += 3;
		} else if (FNS.some((f) => rest.startsWith(f))) {
			const fn = FNS.find((f) => rest.startsWith(f))!;
			out.push({ t: "fn", v: fn });
			i += fn.length;
		} else if (POSTS.some((p) => rest.startsWith(p))) {
			const post = POSTS.find((p) => rest.startsWith(p))!;
			out.push({ t: "post", v: post });
			i += post.length;
		} else if (OPS[c]) {
			out.push({ t: "op", v: OPS[c] });
			i++;
		} else if (c === "(" || c === ")") {
			out.push({ t: c });
			i++;
		} else {
			throw new CalcError(`不认识的符号「${c}」`);
		}
	}
	return out;
}

/** sin(180°) is 1.2e-16 in floating point; anything this close to zero is zero. */
const clean = (v: number) => (Math.abs(v) < 1e-12 ? 0 : v);

function factorial(n: number): number {
	if (!Number.isInteger(n) || n < 0 || n > 170) throw new CalcError("阶乘只支持 0 到 170 的整数");
	let r = 1;
	for (let k = 2; k <= n; k++) r *= k;
	return r;
}

function apply(fn: Fn, x: number, deg: boolean): number {
	const toRad = (v: number) => (deg ? (v * Math.PI) / 180 : v);
	const fromRad = (v: number) => (deg ? (v * 180) / Math.PI : v);
	switch (fn) {
		case "sin":
			return clean(Math.sin(toRad(x)));
		case "cos":
			return clean(Math.cos(toRad(x)));
		case "tan": {
			if (deg ? ((x % 180) + 180) % 180 === 90 : Math.abs(Math.cos(x)) < 1e-15) throw new CalcError("tan 在这里没有定义");
			return clean(Math.tan(toRad(x)));
		}
		case "sin⁻¹":
		case "cos⁻¹":
			if (x < -1 || x > 1) throw new CalcError(`${fn} 只接受 −1 到 1`);
			return fromRad(fn === "sin⁻¹" ? Math.asin(x) : Math.acos(x));
		case "tan⁻¹":
			return fromRad(Math.atan(x));
		case "ln":
		case "log":
			if (x <= 0) throw new CalcError("对数的真数要大于 0");
			return fn === "ln" ? Math.log(x) : Math.log10(x);
		case "√":
			if (x < 0) throw new CalcError("负数不能开平方");
			return Math.sqrt(x);
		case "∛":
			return Math.cbrt(x);
		case "abs":
			return Math.abs(x);
	}
}

/** Evaluate an expression (trigonometry in degrees when `deg`); throws CalcError ("算式不完整", "不能除以 0", …). */
export function evaluate(src: string, options: { deg?: boolean } = {}): number {
	const deg = options.deg ?? true;
	const tokens = tokenize(src);
	if (!tokens.length) throw new CalcError("算式不完整");
	let pos = 0;
	/** Consume the next token when it is one of `ops`. */
	const take = (...ops: Op[]): Op | undefined => {
		const tok = tokens[pos];
		if (tok?.t !== "op" || !ops.includes(tok.v)) return undefined;
		pos++;
		return tok.v;
	};

	// expr := term (("+" | "-") term)*
	const expr = (): number => {
		let value = term();
		for (let op = take("+", "-"); op; op = take("+", "-")) {
			const rhs = term();
			value = op === "+" ? value + rhs : value - rhs;
		}
		return value;
	};
	// term := unary (("*" | "/" | "mod") unary | implicit unary)*   — "2(3)", "2π" and "3sin(30)" multiply
	const term = (): number => {
		let value = unary();
		for (;;) {
			const op = take("*", "/", "mod");
			const next = tokens[pos]?.t;
			if (op) {
				const rhs = unary();
				if (op === "/") {
					if (rhs === 0) throw new CalcError("不能除以 0");
					value /= rhs;
				} else if (op === "mod") {
					if (rhs === 0) throw new CalcError("不能对 0 取模");
					value = ((value % rhs) + rhs) % rhs;
				} else value *= rhs;
			} else if (next === "(" || next === "num" || next === "fn") {
				value *= unary();
			} else return value;
		}
	};
	// unary := ("+" | "-") unary | power        — so −2² is −4
	const unary = (): number => {
		const sign = take("+", "-");
		if (sign) return sign === "-" ? -unary() : unary();
		return power();
	};
	// power := postfix ("^" unary)?             — right-associative: 2^3^2 is 2^9
	const power = (): number => {
		const base = postfix();
		return take("^") ? base ** unary() : base;
	};
	// postfix := primary ("%" | "!" | "²" | "³" | "⁻¹")*
	const postfix = (): number => {
		let value = primary();
		for (let tok = tokens[pos]; tok?.t === "post"; tok = tokens[pos]) {
			pos++;
			if (tok.v === "%") value /= 100;
			else if (tok.v === "!") value = factorial(value);
			else if (tok.v === "²") value **= 2;
			else if (tok.v === "³") value **= 3;
			else {
				if (value === 0) throw new CalcError("不能除以 0");
				value = 1 / value;
			}
		}
		return value;
	};
	// primary := number | "(" expr ")" | fn arg      arg := ("+" | "-") arg | primary   — sin(30)² is (sin 30)²
	const arg = (): number => {
		const sign = take("+", "-");
		if (sign) return sign === "-" ? -arg() : arg();
		return primary();
	};
	const primary = (): number => {
		const tok = tokens[pos++];
		if (tok?.t === "num") return tok.v;
		if (tok?.t === "(") {
			const value = expr();
			if (tokens[pos++]?.t !== ")") throw new CalcError("括号没有闭合");
			return value;
		}
		if (tok?.t === "fn") return apply(tok.v, arg(), deg);
		throw new CalcError(tok ? "算式有误" : "算式不完整");
	};

	const value = expr();
	if (pos < tokens.length) throw new CalcError(tokens[pos].t === ")" ? "多了一个右括号" : "算式有误");
	if (Number.isNaN(value)) throw new CalcError("结果不是实数");
	if (!Number.isFinite(value)) throw new CalcError("结果超出范围");
	return value;
}

/** Drop binary floating noise (0.1 + 0.2 → 0.3) and print plainly; huge or tiny results use e-notation. */
export function formatNumber(value: number): string {
	const n = Number(value.toPrecision(12)) || 0; // also turns -0 into 0
	const abs = Math.abs(n);
	if (abs >= 1e15 || (abs > 0 && abs < 1e-9)) return n.toExponential(9).replace(/\.?0+e/, "e");
	return String(n);
}

const SUPERSCRIPT: Record<string, string> = { "-": "⁻", "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹" };

/** 科学计数法 display: "123456" → "1.23456×10⁵" (display only; copies stay plain); 1 ≤ |x| < 10 stays as is. */
export function scientific(text: string): string {
	const n = Number(text);
	if (!Number.isFinite(n) || n === 0) return text;
	const [mantissa, exponent] = n.toExponential(9).split("e");
	const e = String(Number(exponent));
	const m = toExpr(mantissa.replace(/\.?0+$/, ""));
	return e === "0" ? m : `${m}×10${[...e].map((d) => SUPERSCRIPT[d]).join("")}`;
}

/** "1234567.5" → "1,234,567.5" (display only; copies stay plain). */
export function groupDigits(text: string): string {
	if (text.includes("e")) return text;
	const [int, frac] = text.split(".");
	return int.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (frac === undefined ? "" : `.${frac}`);
}

/** Display form of a number for the expression line (− instead of -). */
export const toExpr = (value: string) => value.replace(/-/g, "−");

/** Functions the keypad inserts with their opening parenthesis. */
const FN_KEYS = ["sin⁻¹(", "cos⁻¹(", "tan⁻¹(", "sin(", "cos(", "tan(", "abs(", "log(", "ln(", "√(", "∛("] as const;
/** An unfinished tail the preview drops before evaluating: operators, "(", ".", a dangling E or function name. */
const DANGLING = /(?:[+−×÷(.^E]|mod|sin⁻¹|cos⁻¹|tan⁻¹|sin|cos|tan|abs|log|ln|√|∛)$/;
/** The expression ends where a new operand would start (after an operator or an opening parenthesis). */
const OPEN_END = /(?:[+−×÷(^]|mod)$/;
/** A value just ended: a digit, a constant, ")" or a postfix operator. */
const VALUE_END = /[\d)%πℯ²³!¹]$/;

/** What the live preview under the expression shows: an unfinished expression is completed first. */
export function preview(expr: string, deg = true): { value?: string; error?: string } {
	let src = expr;
	while (DANGLING.test(src)) src = src.replace(DANGLING, "");
	if (!/[\dπℯ]/.test(src)) return {};
	const open = (src.match(/\(/g)?.length ?? 0) - (src.match(/\)/g)?.length ?? 0);
	src += ")".repeat(Math.max(0, open));
	try {
		return { value: formatNumber(evaluate(src, { deg })) };
	} catch (e) {
		return { error: e instanceof CalcError ? e.message : "算式有误" };
	}
}

export type SciKey = (typeof FN_KEYS)[number] | "ℯ^(" | "10^(" | "2^(" | "π" | "ℯ" | "²" | "³" | "!" | "⁻¹" | "^" | "mod" | "E";
export type CalcKey = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "." | "+" | "−" | "×" | "÷" | "%" | "(" | ")" | "±" | "AC" | "⌫" | SciKey;

/** A number (Ans, a random value, a history result) dropped into the expression. */
export function insertValue(expr: string, fresh: boolean, value: string): string {
	const v = toExpr(value);
	if (fresh || !expr) return v;
	if (OPEN_END.test(expr)) return expr + v;
	if (VALUE_END.test(expr)) return `${expr}×${v}`;
	return v;
}

/**
 * The keypad's editing rules. `fresh` = the expression is a result just computed: typing a digit starts over,
 * an operator continues from the result.
 */
export function press(expr: string, fresh: boolean, key: CalcKey): string {
	const last = expr.at(-1);
	const valueEnds = VALUE_END.test(expr) || last === ".";
	if (key === "AC") return "";
	if (key === "⌫") {
		// a function name and its "(", a "⁻¹" or "mod" go as one
		const token = expr.match(/(?:sin⁻¹\(|cos⁻¹\(|tan⁻¹\(|sin\(|cos\(|tan\(|abs\(|log\(|ln\(|√\(|∛\(|⁻¹|mod)$/)?.[0];
		return expr.slice(0, -(token?.length ?? 1));
	}
	// after E only the exponent: digits, one "−"
	if (!fresh && /E−?$/.test(expr)) {
		if (/^\d$/.test(key)) return expr + key;
		return key === "−" && last === "E" ? `${expr}−` : expr;
	}
	if (/^\d$/.test(key)) {
		if (fresh) return key;
		if (/[)%πℯ²³!¹]$/.test(expr)) return `${expr}×${key}`;
		// no leading zeros: "0" followed by a digit replaces the zero
		const number = expr.match(/[\d.]*$/)?.[0] ?? "";
		if (number === "0") return expr.slice(0, -1) + key;
		return expr + key;
	}
	if (key === ".") {
		if (fresh) return "0.";
		const number = expr.match(/[\d.]*$/)?.[0] ?? "";
		if (number.includes(".")) return expr;
		if (/[)%πℯ²³!¹]$/.test(expr)) return `${expr}×0.`;
		return number ? `${expr}.` : `${expr}0.`;
	}
	if (key === "E") {
		// a power of ten for the number just typed (not after a result already in e-notation)
		if (fresh && /e/i.test(expr)) return expr;
		return /\d$/.test(expr) && !/[eE][+\-−]?\d*$/.test(expr) ? `${expr}E` : expr;
	}
	if (key === "+" || key === "−" || key === "×" || key === "÷" || key === "^" || key === "mod") {
		let base = expr.replace(/\.$/, "");
		if (!base) return key === "−" ? "−" : "";
		const tail = base.at(-1);
		if (tail === "(") return key === "−" ? `${base}−` : base;
		// "5×" + "−" → "5×−" (a negative factor or exponent); any other operator replaces the trailing ones
		if (key === "−" && /(?:[×÷^]|mod)$/.test(base)) return `${base}−`;
		base = base.replace(/(?:[+−×÷^]|mod)+$/, "");
		if (!base || base.at(-1) === "(") return base + (key === "−" ? "−" : "");
		return base + key;
	}
	if (key === "%" || key === "!" || key === "²" || key === "³" || key === "⁻¹") return /[\d)πℯ%²³!¹]$/.test(expr) ? `${expr}${key}` : expr;
	if (key === "π" || key === "ℯ") {
		if (fresh) return key;
		return valueEnds ? `${expr.replace(/\.$/, "")}×${key}` : expr + key;
	}
	if (key.endsWith("(")) {
		// a function (or "(") on a result just computed takes the result: sin → sin(result)
		if (fresh) return key === "(" ? "(" : `${key}${expr})`;
		return valueEnds ? `${expr.replace(/\.$/, "")}×${key}` : expr + key;
	}
	if (key === ")") {
		const open = (expr.match(/\(/g)?.length ?? 0) - (expr.match(/\)/g)?.length ?? 0);
		return open > 0 && valueEnds ? `${expr.replace(/\.$/, "")})` : expr;
	}
	// ±: flip the sign of the trailing number ("12+3" → "12+−3" → "12+3"); "−" alone when nothing to flip
	const number = expr.match(/[\d.]+%*$/)?.[0];
	if (!number) {
		if (!expr || OPEN_END.test(expr)) return /(^|[+−×÷(^E]|mod)−$/.test(expr) ? expr.slice(0, -1) : `${expr}−`;
		return `−(${expr})`;
	}
	const start = expr.length - number.length;
	const before = expr[start - 1];
	const unaryMinus = before === "−" && (start === 1 || /[+−×÷(^E]/.test(expr[start - 2]) || expr.slice(0, start - 1).endsWith("mod"));
	return unaryMinus ? expr.slice(0, start - 1) + number : `${expr.slice(0, start)}−${number}`;
}
