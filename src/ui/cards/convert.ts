// 金额大写: 人民币大写 (Chinese financial uppercase for amounts). Pure functions.

const UPPER_DIGITS = ["零", "壹", "贰", "叁", "肆", "伍", "陆", "柒", "捌", "玖"];
const UPPER_UNITS = ["", "拾", "佰", "仟"];
const MAX_INTEGER_DIGITS = 12; // up to 9999亿

type Parsed = { negative: boolean; int: string; frac: string } | { error: string };

/** "-1,234.50" / "¥1234.5" → sign, integer digits without leading zeros, fraction digits. */
function parseNumber(input: string): Parsed {
	const text = input.replace(/[\s,，_]/g, "").replace(/^([+-]?)[¥￥]/, "$1").replace(/元$/, "");
	const match = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(text);
	if (!text || !match || !(match[2] || match[3])) return { error: "请输入数字，如 1234.56" };
	const int = match[2].replace(/^0+(?=\d)/, "") || "0";
	if (int.length > MAX_INTEGER_DIGITS) return { error: "最大支持 9999 亿" };
	return { negative: match[1] === "-", int, frac: match[3] ?? "" };
}

/**
 * Integer digits in Chinese, four-digit groups under 亿 / 万. A zero is read once where digits are skipped inside
 * a group, across an empty group, or when a group starts with zeros ("1000050" → 壹佰万零伍拾).
 */
function integerWords(int: string): string {
	if (/^0+$/.test(int)) return "";
	const padded = int.padStart(MAX_INTEGER_DIGITS, "0");
	const groups = [padded.slice(0, 4), padded.slice(4, 8), padded.slice(8)];
	const groupUnits = ["亿", "万", ""];
	let out = "";
	let gap = false;
	groups.forEach((group, gi) => {
		if (group === "0000") {
			if (out) gap = true;
			return;
		}
		if (out && (gap || group[0] === "0")) out += UPPER_DIGITS[0];
		let part = "";
		let zero = false;
		for (let p = 0; p < 4; p++) {
			const n = Number(group[p]);
			if (n === 0) {
				if (part) zero = true;
				continue;
			}
			if (zero) part += UPPER_DIGITS[0];
			zero = false;
			part += UPPER_DIGITS[n] + UPPER_UNITS[3 - p];
		}
		out += part + groupUnits[gi];
		gap = false;
	});
	return out;
}

/**
 * 人民币大写: 1234.56 → 壹仟贰佰叁拾肆元伍角陆分, 100 → 壹佰元整, 0.5 → 伍角. `amount` is the number as read,
 * thousands-separated with two decimals ("1,234.56"), for showing next to the input.
 */
export function rmbUppercase(input: string): { text: string; amount: string } | { error: string } {
	const parsed = parseNumber(input);
	if ("error" in parsed) return parsed;
	if (parsed.frac.length > 2) return { error: "金额最多两位小数（到分）" };
	const yuan = integerWords(parsed.int);
	const jiao = Number(parsed.frac[0] ?? 0);
	const fen = Number(parsed.frac[1] ?? 0);
	let text: string;
	if (!jiao && !fen) text = `${yuan || "零"}元整`;
	else {
		const cents = `${jiao ? `${UPPER_DIGITS[jiao]}角` : yuan ? "零" : ""}${fen ? `${UPPER_DIGITS[fen]}分` : ""}`;
		text = (yuan ? `${yuan}元` : "") + cents;
	}
	const negative = parsed.negative && !!(yuan || jiao || fen);
	const amount = `${negative ? "-" : ""}${parsed.int.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${parsed.frac.padEnd(2, "0")}`;
	return { text: negative ? `负${text}` : text, amount };
}
