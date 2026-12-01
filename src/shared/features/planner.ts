// State of the small personal cards (便签, 网站, 倒数日, 世界时钟, 习惯打卡, 摸鱼日历). Each card keeps one kv record
// under `KV`; the defaults below show until the user edits the card for the first time.
import { bi, getLocale, type Locale } from "../i18n";
import { today } from "../settings";
import { addDays, daysBetween, isWorkday, nextHoliday } from "./calendar";

export const KV = {
	memo: "card:memo",
	sites: "card:sites",
	countdowns: "card:countdowns",
	clocks: "card:clocks",
	habits: "card:habits",
	moyu: "card:moyu",
	hotTab: "card:hot-tab",
	poemMode: "card:poem-mode",
	calcHistory: "card:calc-history",
	/** 计算器 in 放大: standard or scientific keypad, degrees or radians, 科学计数法 display. */
	calcMode: "card:calc-mode",
	incense: "card:incense",
	/** 天气: cities added besides the home city (设置), and the one shown. */
	weatherCities: "card:weather-cities",
} as const;

// ── 便签 ──

export interface MemoNote {
	id: string;
	text: string;
	updatedAt: number;
}

export interface MemoState {
	notes: MemoNote[];
	active?: string;
}

export const DEFAULT_MEMO: MemoState = { notes: [{ id: "memo-1", text: "", updatedAt: 0 }] };

// ── 倒数日 ──

export interface CountdownItem {
	id: string;
	name: string;
	/** YYYY-MM-DD */
	date: string;
	/** Birthdays, anniversaries: counts to the next occurrence of the month-day. */
	yearly?: boolean;
}

export const DEFAULT_COUNTDOWNS: CountdownItem[] = [
	{ id: "cd-newyear", name: "元旦", date: "2027-01-01", yearly: true },
	{ id: "cd-spring", name: "春节", date: "2027-02-06" },
	{ id: "cd-xmas", name: "圣诞节", date: "2026-12-25", yearly: true },
];

export function defaultCountdownsFor(locale: Locale = getLocale()): CountdownItem[] {
	if (locale === "en") {
		return [
			{ id: "cd-newyear", name: "New Year's Day", date: "2027-01-01", yearly: true },
			{ id: "cd-xmas", name: "Christmas", date: "2026-12-25", yearly: true },
			{ id: "cd-summer", name: "Summer Solstice", date: "2027-06-21", yearly: true },
		];
	}
	return DEFAULT_COUNTDOWNS;
}

/** The date counted to and the days left (negative = days since). Yearly items roll over to the next occurrence. */
export function countdownTarget(item: CountdownItem, day: string): { date: string; days: number } {
	if (!item.yearly) return { date: item.date, days: daysBetween(day, item.date) };
	const md = item.date.slice(5);
	let date = `${day.slice(0, 4)}-${md}`;
	if (date < day) date = `${Number(day.slice(0, 4)) + 1}-${md}`;
	return { date, days: daysBetween(day, date) };
}

// ── 世界时钟 ──

export const ZONES: { tz: string; city: string; cityEn: string }[] = [
	{ tz: "Asia/Shanghai", city: "北京", cityEn: "Beijing" },
	{ tz: "Asia/Hong_Kong", city: "香港", cityEn: "Hong Kong" },
	{ tz: "Asia/Taipei", city: "台北", cityEn: "Taipei" },
	{ tz: "Asia/Tokyo", city: "东京", cityEn: "Tokyo" },
	{ tz: "Asia/Seoul", city: "首尔", cityEn: "Seoul" },
	{ tz: "Asia/Singapore", city: "新加坡", cityEn: "Singapore" },
	{ tz: "Asia/Bangkok", city: "曼谷", cityEn: "Bangkok" },
	{ tz: "Asia/Kolkata", city: "新德里", cityEn: "New Delhi" },
	{ tz: "Asia/Dubai", city: "迪拜", cityEn: "Dubai" },
	{ tz: "Europe/Moscow", city: "莫斯科", cityEn: "Moscow" },
	{ tz: "Europe/Berlin", city: "柏林", cityEn: "Berlin" },
	{ tz: "Europe/Paris", city: "巴黎", cityEn: "Paris" },
	{ tz: "Europe/London", city: "伦敦", cityEn: "London" },
	{ tz: "America/Sao_Paulo", city: "圣保罗", cityEn: "Sao Paulo" },
	{ tz: "America/New_York", city: "纽约", cityEn: "New York" },
	{ tz: "America/Chicago", city: "芝加哥", cityEn: "Chicago" },
	{ tz: "America/Denver", city: "丹佛", cityEn: "Denver" },
	{ tz: "America/Los_Angeles", city: "洛杉矶", cityEn: "Los Angeles" },
	{ tz: "Pacific/Honolulu", city: "檀香山", cityEn: "Honolulu" },
	{ tz: "Australia/Sydney", city: "悉尼", cityEn: "Sydney" },
	{ tz: "Pacific/Auckland", city: "奥克兰", cityEn: "Auckland" },
	{ tz: "UTC", city: "UTC", cityEn: "UTC" },
];

export function zoneCityLabel(tz: string, locale: Locale = getLocale()): string {
	const hit = ZONES.find((z) => z.tz === tz);
	if (hit) return bi(hit.city, hit.cityEn, locale);
	return tz.split("/").at(-1)?.replaceAll("_", " ") ?? tz;
}

export const DEFAULT_CLOCKS = ["Asia/Shanghai", "America/New_York", "Europe/London", "Asia/Tokyo"];

export function defaultClocksFor(locale: Locale = getLocale()): string[] {
	return locale === "en" ? ["America/New_York", "Europe/London", "America/Los_Angeles", "Asia/Tokyo"] : DEFAULT_CLOCKS;
}

// ── 习惯打卡 ──

export interface Habit {
	id: string;
	name: string;
	emoji: string;
}

export interface HabitState {
	habits: Habit[];
	/** habit id → checked YYYY-MM-DD days */
	done: Record<string, string[]>;
}

export const DEFAULT_HABITS: HabitState = {
	habits: [
		{ id: "habit-water", name: "喝 8 杯水", emoji: "💧" },
		{ id: "habit-move", name: "运动 30 分钟", emoji: "🏃" },
		{ id: "habit-read", name: "阅读 20 页", emoji: "📖" },
	],
	done: {},
};

export function defaultHabitsFor(locale: Locale = getLocale()): HabitState {
	if (locale === "en") {
		return {
			habits: [
				{ id: "habit-water", name: "Drink 8 glasses of water", emoji: "💧" },
				{ id: "habit-move", name: "Exercise 30 min", emoji: "🏃" },
				{ id: "habit-read", name: "Read 20 pages", emoji: "📖" },
			],
			done: {},
		};
	}
	return DEFAULT_HABITS;
}

/** Consecutive checked days ending today, or yesterday while today is still open. */
export function habitStreak(days: string[], day: string): number {
	const set = new Set(days);
	let cursor = set.has(day) ? day : addDays(day, -1);
	let n = 0;
	while (set.has(cursor)) {
		n++;
		cursor = addDays(cursor, -1);
	}
	return n;
}

// ── 摸鱼日历 ──

export interface MoyuConfig {
	/** HH:mm */
	workStart: string;
	workEnd: string;
	/** Day of month; months shorter than this pay on their last day. */
	payday: number;
}

export const DEFAULT_MOYU: MoyuConfig = { workStart: "09:00", workEnd: "18:00", payday: 10 };

export interface MoyuStatus {
	workday: boolean;
	/** ms until work ends today; 0 after hours or on a day off. */
	untilOff: number;
	/** 0–1 of today's working hours elapsed. */
	progress: number;
	/** Days until the next non-workday; 0 = today is off. */
	toWeekend: number;
	holiday?: { name: string; days: number };
	toPayday: number;
}

function atTime(now: Date, hhmm: string): number {
	const [h, m] = hhmm.split(":").map(Number);
	return new Date(now.getFullYear(), now.getMonth(), now.getDate(), h || 0, m || 0).getTime();
}

export function moyuStatus(config: MoyuConfig, now: Date, day: string): MoyuStatus {
	const workday = isWorkday(day);
	const start = atTime(now, config.workStart);
	const end = atTime(now, config.workEnd);
	const t = now.getTime();
	let toWeekend = 0;
	while (toWeekend < 14 && isWorkday(addDays(day, toWeekend))) toWeekend++;
	const holiday = nextHoliday(day);
	const payDay = (y: number, m: number) => Math.min(config.payday, new Date(y, m + 1, 0).getDate());
	let pay = new Date(now.getFullYear(), now.getMonth(), payDay(now.getFullYear(), now.getMonth()));
	if (pay.getDate() < now.getDate()) pay = new Date(now.getFullYear(), now.getMonth() + 1, payDay(now.getFullYear(), now.getMonth() + 1));
	return {
		workday,
		untilOff: workday ? Math.max(0, end - t) : 0,
		progress: workday ? Math.min(1, Math.max(0, (t - start) / Math.max(1, end - start))) : 1,
		toWeekend,
		holiday: holiday && { name: holiday.name, days: daysBetween(day, holiday.from) },
		toPayday: daysBetween(day, today(pay)),
	};
}
