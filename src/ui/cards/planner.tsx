// 功能 cards: 便签, 日历, 倒数日, 世界时钟, 习惯打卡. State lives in kv (see shared/features/planner.ts).
import { Check, ChevronLeft, ChevronRight, Moon, Pencil, Plus, Sun, Trash2, Undo2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { newId } from "../../shared/db";
import { addDays, dayLabel, daysBetween, type Holiday, HOLIDAYS_UNTIL, holidayOf, parseDateKey, toLunar, upcomingHolidays } from "../../shared/features/calendar";
import {
	type CountdownItem,
	countdownTarget,
	defaultClocksFor,
	defaultCountdownsFor,
	defaultHabitsFor,
	DEFAULT_MEMO,
	type HabitState,
	habitStreak,
	KV,
	type MemoState,
	zoneCityLabel,
	ZONES,
} from "../../shared/features/planner";
import { today } from "../../shared/settings";
import { useBi, useKv, useLocale } from "../hooks";
import { CardFrame, Empty, IconButton } from "./CardFrame";
import { useCanvas } from "./context";
import { useTicker } from "./widgets";
import "./planner.css";
import "./fun.css";

const WEEK_ZH = ["一", "二", "三", "四", "五", "六", "日"];
const WEEK_EN = ["M", "T", "W", "T", "F", "S", "S"];
const WEEKDAYS_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const WEEKDAYS_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// ── 便签 ───────────────────────────────────────────────────────────

const SAVE_DELAY = 400;

export function MemoCard() {
	const canvas = useCanvas();
	const t = useBi();
	const [memo, setMemo, loaded] = useKv<MemoState>(KV.memo, DEFAULT_MEMO);
	const note = memo.notes.find((n) => n.id === memo.active) ?? memo.notes[0];
	const [text, setText] = useState(note.text);
	// Typing outruns the kv round trip: while a save is pending the draft wins over the stored text.
	const pending = useRef<{ id: string; text: string; timer: number }>(undefined);
	const memoRef = useRef(memo);
	memoRef.current = memo;

	const flush = () => {
		const p = pending.current;
		if (!p) return;
		clearTimeout(p.timer);
		pending.current = undefined;
		const current = memoRef.current;
		setMemo({ ...current, notes: current.notes.map((n) => (n.id === p.id ? { ...n, text: p.text, updatedAt: Date.now() } : n)) });
	};

	useEffect(() => {
		if (!pending.current) setText(note.text);
	}, [note.id, note.text, loaded]);
	useEffect(() => flush, []);

	const edit = (value: string) => {
		setText(value);
		if (pending.current) clearTimeout(pending.current.timer);
		pending.current = { id: note.id, text: value, timer: window.setTimeout(flush, SAVE_DELAY) };
	};

	const select = (id: string) => {
		flush();
		setMemo({ ...memoRef.current, active: id });
	};

	const add = () => {
		flush();
		const fresh = { id: newId(), text: "", updatedAt: Date.now() };
		setMemo({ notes: [...memoRef.current.notes, fresh], active: fresh.id });
	};

	const removeNote = () => {
		if (pending.current) clearTimeout(pending.current.timer);
		pending.current = undefined;
		const rest = memo.notes.filter((n) => n.id !== note.id);
		setMemo(rest.length ? { notes: rest, active: rest[Math.max(0, memo.notes.indexOf(note) - 1)].id } : DEFAULT_MEMO);
		canvas.toast(rest.length ? t("已删除便签", "Note deleted") : t("已清空便签", "Note cleared"));
	};

	return (
		<CardFrame
			icon="note"
			tone="yellow"
			title={t("便签", "Sticky Note")}
			subtitle={text ? t(`${text.length} 字 · 自动保存`, `${text.length} chars · auto-saved`) : t("自动保存在本地", "Saved locally")}
			className="fun-col memo-body"
			actions={
				<>
					<IconButton icon={Plus} label={t("新便签", "New note")} onClick={add} />
					<IconButton
						icon={Trash2}
						label={memo.notes.length > 1 ? t("删除这张便签", "Delete note") : t("清空便签", "Clear note")}
						disabled={memo.notes.length === 1 && !text}
						onClick={removeNote}
					/>
				</>
			}
		>
			{memo.notes.length > 1 && (
				<div className="memo-tabs">
					{memo.notes.map((n, i) => (
						<button key={n.id} type="button" className={n.id === note.id ? "on" : ""} onClick={() => select(n.id)}>
							{(n.id === note.id ? text : n.text).trim().split("\n")[0].slice(0, 10) || t(`便签 ${i + 1}`, `Note ${i + 1}`)}
						</button>
					))}
				</div>
			)}
			<textarea
				className="memo-text"
				value={text}
				placeholder={t("随手记点什么… 自动保存", "Jot anything down… auto-saved")}
				spellCheck={false}
				onChange={(e) => edit(e.target.value)}
				onBlur={flush}
			/>
		</CardFrame>
	);
}

// ── 日历 ───────────────────────────────────────────────────────────

/** 42 day keys (6 weeks, Monday first) covering `month` (YYYY-MM). */
function monthGrid(month: string): string[] {
	const first = parseDateKey(`${month}-01`);
	const start = addDays(`${month}-01`, -((first.getDay() + 6) % 7));
	return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

/** "1月1日" / "1/1". */
const md = (key: string, short = false) => {
	const [, m, d] = key.split("-").map(Number);
	return short ? `${m}/${d}` : `${m}月${d}日`;
};

/** "10月1日–7日", "1月31日–2月6日", a single day as "6月9日". */
function holidayRange(h: Holiday): string {
	if (h.from === h.to) return md(h.from);
	return `${md(h.from)}–${h.from.slice(0, 7) === h.to.slice(0, 7) ? `${Number(h.to.slice(8))}日` : md(h.to)}`;
}

/** What kind of day `key` is: a holiday (day N of M), a 调休 workday, a weekend or a workday, plus its festival. */
function dayStatus(key: string, en: boolean): { kind: "off" | "work" | "wk" | "day"; text: string } {
	const day = parseDateKey(key).getDay();
	if (en) {
		return day === 0 || day === 6 ? { kind: "wk", text: "Weekend" } : { kind: "day", text: "Weekday" };
	}
	const holiday = holidayOf(key);
	const festival = dayLabel(key);
	const extra = festival.festival && festival.text !== holiday?.name ? ` · ${festival.text}` : "";
	if (holiday?.kind === "off") {
		const h = upcomingHolidays(key, 1)[0];
		return { kind: "off", text: `${holiday.name}假期 · 第 ${daysBetween(h.from, key) + 1} 天，共 ${daysBetween(h.from, h.to) + 1} 天${extra}` };
	}
	if (holiday?.kind === "work") return { kind: "work", text: `${holiday.name}调休 · 这天要上班${extra}` };
	return day === 0 || day === 6 ? { kind: "wk", text: `周末休息${extra}` } : { kind: "day", text: `工作日${extra}` };
}

/** 日历: month grid with lunar dates and 休 / 班 marks (zh-CN) or clean Gregorian calendar (en). */
export function CalendarCard() {
	const locale = useLocale();
	const t = useBi();
	const en = locale === "en";
	const now = today(new Date(useTicker(60_000)));
	const [month, setMonth] = useState(now.slice(0, 7));
	const [selected, setSelected] = useState(now);

	const shift = (n: number) => {
		const d = parseDateKey(`${month}-01`);
		d.setMonth(d.getMonth() + n);
		setMonth(today(d).slice(0, 7));
	};
	const show = (key: string) => {
		setSelected(key);
		setMonth(key.slice(0, 7));
	};

	const [y, m] = month.split("-").map(Number);
	const monthDate = parseDateKey(`${month}-01`);
	const monthTitle = en ? monthDate.toLocaleDateString("en-US", { month: "long", year: "numeric" }) : `${y}年${m}月`;
	const sel = parseDateKey(selected);
	const selLunar = en ? undefined : toLunar(selected);
	const selHoliday = en ? undefined : holidayOf(selected);
	const status = dayStatus(selected, en);
	const offset = daysBetween(now, selected);
	const coming = en ? [] : upcomingHolidays(now, 4);
	const weekLabels = en ? WEEK_EN : WEEK_ZH;
	const weekdays = en ? WEEKDAYS_EN : WEEKDAYS_ZH;

	return (
		<CardFrame
			icon="calendar"
			tone="indigo"
			title={monthTitle}
			subtitle={
				en
					? sel.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
					: selLunar
						? `农历${selLunar.monthName}${selLunar.dayName}${selHoliday ? ` · ${selHoliday.name}${selHoliday.kind === "off" ? "假期" : "调休上班"}` : ""}`
						: "日历"
			}
			className="cal-body"
			actions={
				<>
					<IconButton icon={ChevronLeft} label={t("上个月", "Previous month")} onClick={() => shift(-1)} />
					<IconButton icon={Undo2} label={t("回到今天", "Jump to today")} disabled={month === now.slice(0, 7) && selected === now} onClick={() => show(now)} />
					<IconButton icon={ChevronRight} label={t("下个月", "Next month")} onClick={() => shift(1)} />
				</>
			}
		>
			<div className="cal">
				<div className="cal-in">
					<div className="cal-grid" role="grid" aria-label={monthTitle}>
						{weekLabels.map((w, i) => (
							<span key={`${w}-${i}`} className={`cal-wd${i > 4 ? " wk" : ""}`}>
								{w}
							</span>
						))}
						{monthGrid(month).map((key) => {
							const d = parseDateKey(key);
							const holiday = en ? undefined : holidayOf(key);
							const label = en ? { text: "", festival: false } : dayLabel(key);
							const cls = [
								"cal-day",
								key.slice(0, 7) !== month && "out",
								key === now && "today",
								key === selected && "sel",
								(d.getDay() === 0 || d.getDay() === 6) && "wk",
								holiday?.kind,
							]
								.filter(Boolean)
								.join(" ");
							return (
								<button
									key={key}
									type="button"
									className={cls}
									aria-pressed={key === selected}
									title={`${key}${label.text ? ` ${label.text}` : ""}${holiday ? ` · ${holiday.name}${holiday.kind === "off" ? "休" : "班"}` : ""}`}
									onClick={() => show(key)}
								>
									<span className="n">{d.getDate()}</span>
									{!en && <span className={`lu${label.festival ? " fest" : ""}`}>{label.text}</span>}
									{holiday && <span className="cal-tag">{holiday.kind === "off" ? "休" : "班"}</span>}
								</button>
							);
						})}
					</div>
					<div className="cal-side">
						<div className="cal-date">
							<b>{sel.getDate()}</b>
							<span>
								<span className="cal-wday">
									{weekdays[sel.getDay()]}
									{offset === 0 ? t(" · 今天", " · Today") : offset === 1 ? t(" · 明天", " · Tomorrow") : offset === -1 ? t(" · 昨天", " · Yesterday") : ""}
								</span>
								<span className="meta ellipsis">
									{en
										? sel.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
										: selLunar
											? `${selLunar.monthName}${selLunar.dayName}`
											: `${sel.getMonth() + 1}月${sel.getDate()}日`}
									{offset > 1 ? t(` · ${offset} 天后`, ` · in ${offset}d`) : offset < -1 ? t(` · ${-offset} 天前`, ` · ${-offset}d ago`) : ""}
								</span>
							</span>
						</div>
						<div className={`cal-status ${status.kind}`} title={status.text}>
							<i aria-hidden />
							<span className="ellipsis">{status.text}</span>
						</div>
						{!en && (
							<div className="cal-hols">
								<div className="cal-hols-head">接下来的假期</div>
								{coming.length === 0 && <span className="meta">已收录到 {HOLIDAYS_UNTIL.slice(0, 4)} 年，之后的放假安排还没公布</span>}
								{coming.map((h) => {
									const until = daysBetween(now, h.from);
									const detail = `${holidayRange(h)} · 放假 ${daysBetween(h.from, h.to) + 1} 天${h.work.length ? ` · ${h.work.map((w) => md(w, true)).join("、")} 补班` : ""}`;
									return (
										<button key={h.from} type="button" className={`cal-hol${until <= 0 ? " now" : ""}`} title={`${h.name}：${detail}`} onClick={() => show(h.from)}>
											<span className="cal-hol-main">
												<b>{h.name}</b>
												<span className="meta ellipsis">{detail}</span>
											</span>
											<span className="cal-hol-in">{until <= 0 ? "放假中" : until === 1 ? "明天" : `${until} 天后`}</span>
										</button>
									);
								})}
							</div>
						)}
					</div>
				</div>
			</div>
		</CardFrame>
	);
}

// ── 倒数日 ─────────────────────────────────────────────────────────

export function CountdownDaysCard() {
	const locale = useLocale();
	const t = useBi();
	const [items, setItems] = useKv<CountdownItem[]>(KV.countdowns, defaultCountdownsFor(locale));
	const [editing, setEditing] = useState(false);
	const [name, setName] = useState("");
	const [date, setDate] = useState("");
	const [yearly, setYearly] = useState(false);
	const day = today(new Date(useTicker(60_000)));
	const weekdays = locale === "en" ? WEEKDAYS_EN : WEEKDAYS_ZH;
	const rows = items
		.map((item) => ({ item, ...countdownTarget(item, day) }))
		.sort((a, b) => Number(a.days < 0) - Number(b.days < 0) || Math.abs(a.days) - Math.abs(b.days));
	const [hero, ...rest] = rows;
	const add = () => {
		if (!name.trim() || !date) return;
		setItems([...items, { id: newId(), name: name.trim(), date, yearly: yearly || undefined }]);
		setName("");
		setDate("");
		setYearly(false);
	};

	return (
		<CardFrame
			icon="hourglass"
			tone="pink"
			title={t("倒数日", "Countdowns")}
			subtitle={t(`${items.length} 个日子`, `${items.length} events`)}
			className="fun-col cd-body"
			actions={<IconButton icon={Pencil} label={editing ? t("完成编辑", "Done") : t("编辑", "Edit")} active={editing} onClick={() => setEditing(!editing)} />}
		>
			{!editing && !hero && <Empty>{t("记下考试、旅行、生日，看看还有几天", "Track trips, launches, and birthdays")}</Empty>}
			<div className="cd-main">
				{!editing && hero && (
					<div className={`cd-hero${hero.days < 0 ? " past" : ""}`}>
						<span className="meta ellipsis">
							{hero.days === 0 ? t("就是今天", "Today") : hero.days > 0 ? t("距离", "Until") : t("已经过去", "Since")} · {hero.item.name}
						</span>
						<span className="cd-big">
							{hero.days === 0 ? "🎉" : Math.abs(hero.days)}
							{hero.days !== 0 && <small>{t("天", "d")}</small>}
						</span>
						<span className="meta ellipsis">
							{hero.date} {weekdays[parseDateKey(hero.date).getDay()]}
							{hero.item.yearly ? t(" · 每年", " · yearly") : ""}
						</span>
					</div>
				)}
				<div className="fun-scroll cd-list">
					{(editing ? rows : rest).map(({ item, date: d, days }) => (
						<div key={item.id} className="cd-row">
							<span className="grow ellipsis" title={item.name}>
								{item.name}
							</span>
							<span className="meta">{d.slice(5).replace("-", "/")}</span>
							{editing ? (
								<IconButton icon={Trash2} label={t("删除", "Delete")} onClick={() => setItems(items.filter((x) => x.id !== item.id))} />
							) : (
								<b className={`cd-days${days < 0 ? " past" : ""}`}>
									{days === 0 ? t("今天", "Today") : days > 0 ? t(`${days} 天`, `${days}d`) : t(`已过 ${-days} 天`, `${-days}d ago`)}
								</b>
							)}
						</div>
					))}
				</div>
			</div>
			{editing && (
				<div className="cd-form">
					<input
						className="mini-input flush"
						value={name}
						placeholder={t("名称，如：考研", "Name, e.g. Launch day")}
						onChange={(e) => setName(e.target.value)}
						onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && add()}
					/>
					<input className="mini-input flush" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
					<label className="cd-yearly" title={t("生日、纪念日每年重复", "Repeat every year")}>
						<input type="checkbox" checked={yearly} onChange={(e) => setYearly(e.target.checked)} />
						{t("每年", "Yearly")}
					</label>
					<button type="button" className="btn sm primary" disabled={!name.trim() || !date} onClick={add}>
						{t("添加", "Add")}
					</button>
				</div>
			)}
		</CardFrame>
	);
}

// ── 世界时钟 ───────────────────────────────────────────────────────

/** Wall-clock time in a timezone; `utc` reads those fields as if they were UTC, so two zones subtract to their offset. */
interface Zoned {
	key: string;
	h: number;
	m: number;
	utc: number;
}

function zoned(at: number, tz: string): Zoned {
	const parts = Object.fromEntries(
		new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
			.formatToParts(at)
			.map((p) => [p.type, p.value]),
	);
	const [y, mo, d, h, m] = [parts.year, parts.month, parts.day, parts.hour, parts.minute].map(Number);
	return { key: `${parts.year}-${parts.month}-${parts.day}`, h, m, utc: Date.UTC(y, mo - 1, d, h, m) };
}

function Dial({ h, m, night }: { h: number; m: number; night: boolean }) {
	const hand = (deg: number, len: number) => {
		const r = (deg - 90) * (Math.PI / 180);
		return { x2: 16 + Math.cos(r) * len, y2: 16 + Math.sin(r) * len };
	};
	return (
		<svg className={`dial${night ? " night" : ""}`} viewBox="0 0 32 32" aria-hidden>
			<circle cx="16" cy="16" r="15" />
			{[0, 90, 180, 270].map((deg) => {
				const r = (deg * Math.PI) / 180;
				return <circle key={deg} className="tick" cx={16 + Math.cos(r) * 12} cy={16 + Math.sin(r) * 12} r="1" />;
			})}
			<line className="hh" x1="16" y1="16" {...hand((h % 12) * 30 + m / 2, 7)} />
			<line className="mh" x1="16" y1="16" {...hand(m * 6, 10.5)} />
			<circle className="pin" cx="16" cy="16" r="1.6" />
		</svg>
	);
}

export function WorldClockCard() {
	const locale = useLocale();
	const t = useBi();
	const [zones, setZones] = useKv<string[]>(KV.clocks, defaultClocksFor(locale));
	const [editing, setEditing] = useState(false);
	const now = useTicker(1000);
	const local = zoned(now, Intl.DateTimeFormat().resolvedOptions().timeZone);
	const available = ZONES.filter((z) => !zones.includes(z.tz));

	return (
		<CardFrame
			icon="earth"
			tone="blue"
			title={t("世界时钟", "World Clock")}
			subtitle={t(`本地 ${String(local.h).padStart(2, "0")}:${String(local.m).padStart(2, "0")} · ${zones.length} 个时区`, `Local ${String(local.h).padStart(2, "0")}:${String(local.m).padStart(2, "0")} · ${zones.length} zones`)}
			className="fun-col wc-body"
			actions={<IconButton icon={Pencil} label={editing ? t("完成编辑", "Done") : t("编辑时区", "Edit time zones")} active={editing} onClick={() => setEditing(!editing)} />}
		>
			{zones.length === 0 && !editing && <Empty>{t("点右上角的笔添加时区", "Click edit to add time zones")}</Empty>}
			<div className="fun-scroll wc-list">
				{zones.map((tz) => {
					let z: Zoned;
					try {
						z = zoned(now, tz);
					} catch {
						return null;
					}
					const night = z.h < 6 || z.h >= 18;
					const diff = Math.round((z.utc - local.utc) / 3600_000);
					const rel = daysBetween(local.key, z.key);
					return (
						<div key={tz} className="wc-row">
							<Dial h={z.h} m={z.m} night={night} />
							<span className="grow wc-city">
								<b className="ellipsis">{zoneCityLabel(tz, locale)}</b>
								<span className="meta ellipsis">
									{rel === 0 ? t("今天", "Today") : rel > 0 ? t("明天", "Tomorrow") : t("昨天", "Yesterday")} ·{" "}
									{diff === 0 ? t("本地时间", "Local") : t(`${diff > 0 ? "+" : ""}${diff} 小时`, `${diff > 0 ? "+" : ""}${diff}h`)}
								</span>
							</span>
							{editing ? (
								<IconButton icon={Trash2} label={t("移除", "Remove")} onClick={() => setZones(zones.filter((x) => x !== tz))} />
							) : (
								<span className="wc-time">
									{night ? <Moon className="i s" /> : <Sun className="i s" />}
									{String(z.h).padStart(2, "0")}:{String(z.m).padStart(2, "0")}
								</span>
							)}
						</div>
					);
				})}
			</div>
			{editing && available.length > 0 && (
				<select className="mini-input flush wc-add" value="" onChange={(e) => e.target.value && setZones([...zones, e.target.value])}>
					<option value="">{t("＋ 添加城市…", "+ Add city…")}</option>
					{available.map((z) => (
						<option key={z.tz} value={z.tz}>
							{locale === "en" ? z.cityEn : z.city}
						</option>
					))}
				</select>
			)}
		</CardFrame>
	);
}

// ── 习惯打卡 ───────────────────────────────────────────────────────

export function HabitsCard() {
	const locale = useLocale();
	const t = useBi();
	const [state, setState] = useKv<HabitState>(KV.habits, defaultHabitsFor(locale));
	const [editing, setEditing] = useState(false);
	const [draft, setDraft] = useState("");
	const day = today(new Date(useTicker(60_000)));
	const monday = addDays(day, -((parseDateKey(day).getDay() + 6) % 7));
	const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
	const doneToday = state.habits.filter((h) => state.done[h.id]?.includes(day)).length;
	const weekDone = state.habits.reduce((n, h) => n + week.filter((d) => state.done[h.id]?.includes(d)).length, 0);
	const weekPossible = state.habits.length * (week.indexOf(day) + 1);
	const weekLabels = locale === "en" ? WEEK_EN : WEEK_ZH;

	const toggle = (id: string, key: string) => {
		const days = state.done[id] ?? [];
		setState({ ...state, done: { ...state.done, [id]: days.includes(key) ? days.filter((d) => d !== key) : [...days, key] } });
	};
	const add = () => {
		const text = draft.trim();
		if (!text) return;
		// A leading emoji becomes the habit's icon: "🧘 冥想 10 分钟".
		const match = text.match(/^(\p{Extended_Pictographic}\uFE0F?)\s*(.+)$/u);
		setState({ ...state, habits: [...state.habits, { id: newId(), emoji: match?.[1] ?? "✅", name: match?.[2] ?? text }] });
		setDraft("");
	};
	const removeHabit = (id: string) => {
		const { [id]: _, ...done } = state.done;
		setState({ habits: state.habits.filter((h) => h.id !== id), done });
	};

	return (
		<CardFrame
			icon="habit"
			tone="green"
			title={t("习惯打卡", "Habits")}
			subtitle={
				state.habits.length
					? t(
							`今天 ${doneToday}/${state.habits.length} · 本周完成率 ${weekPossible ? Math.round((weekDone / weekPossible) * 100) : 0}%`,
							`Today ${doneToday}/${state.habits.length} · ${weekPossible ? Math.round((weekDone / weekPossible) * 100) : 0}% this week`,
						)
					: t("养成好习惯", "Build daily routines")
			}
			className="fun-col habit-body"
			actions={<IconButton icon={Pencil} label={editing ? t("完成编辑", "Done") : t("编辑习惯", "Edit habits")} active={editing} onClick={() => setEditing(!editing)} />}
			input={
				editing && (
					<input
						className="mini-input"
						value={draft}
						placeholder={t("新习惯，如：🧘 冥想 10 分钟", "New habit, e.g. 🧘 Meditate 10 min")}
						onChange={(e) => setDraft(e.target.value)}
						onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && add()}
					/>
				)
			}
		>
			{state.habits.length === 0 && <Empty>{t("点右上角的笔添加习惯", "Click edit to add habits")}</Empty>}
			{state.habits.length > 0 && (
				<div className="fun-scroll habit-grid">
					<span className="habit-pad" />
					{week.map((key, i) => (
						<span key={key} className={`habit-wd${key === day ? " today" : ""}`}>
							{weekLabels[i]}
							<small>{Number(key.slice(8))}</small>
						</span>
					))}
					<span className="habit-pad" />
					{state.habits.map((h) => {
						const days = state.done[h.id] ?? [];
						const streak = habitStreak(days, day);
						return (
							<div key={h.id} className="habit-row">
								<span className="habit-name ellipsis" title={h.name}>
									<span aria-hidden>{h.emoji}</span> {h.name}
								</span>
								{week.map((key) => {
									const on = days.includes(key);
									const future = key > day;
									return (
										<button
											key={key}
											type="button"
											className={`habit-cell${on ? " on" : ""}${key === day ? " today" : ""}`}
											disabled={future}
											aria-pressed={on}
											aria-label={`${h.name} ${key}${on ? t(" 已打卡", " done") : ""}`}
											onClick={() => toggle(h.id, key)}
										>
											{on && <Check className="i" />}
										</button>
									);
								})}
								{editing ? (
									<IconButton icon={Trash2} label={t("删除习惯", "Delete habit")} onClick={() => removeHabit(h.id)} />
								) : (
									<span className={`habit-streak${streak ? " on" : ""}`} title={t(`连续 ${streak} 天`, `${streak}-day streak`)}>
										{streak ? `🔥${streak}` : "—"}
									</span>
								)}
							</div>
						);
					})}
				</div>
			)}
		</CardFrame>
	);
}
