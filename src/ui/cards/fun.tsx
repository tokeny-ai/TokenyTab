// 娱乐 cards: 热榜, 每日一图, 喜加一, 今日诗词, 摸鱼日历. Network data is cached in kv by the shared features.
import { ChevronLeft, ChevronRight, Copy, ExternalLink, Maximize2, RotateCw, Settings2 } from "lucide-react";
import { type CSSProperties, useEffect, useState } from "react";
import { holidayOf, toLunar } from "../../shared/features/calendar";
import { type DailyImage, getDailyImages, getPoem, type Poem, type PoemMode } from "../../shared/features/daily";
import { EPIC_FREE_PAGE, type FreeGame, getEpicFreeGames } from "../../shared/features/games";
import { defaultHotSource, getHotList, type HotList, type HotSource, hotSourceLabel, hotSourceName, hotSourcesForLocale } from "../../shared/features/hot";
import { DEFAULT_MOYU, KV, type MoyuConfig, moyuStatus } from "../../shared/features/planner";
import { today } from "../../shared/settings";
import { useAsyncAction, useBi, useKv, useLocale } from "../hooks";
import { CardFrame, Empty, IconButton, Skeleton, Status } from "./CardFrame";
import { useCanvas } from "./context";
import { useTicker } from "./widgets";
import "./fun.css";

const WEEKDAYS_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const WEEKDAYS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "刚刚" / "12 分钟前" / "3 小时前" */
function ago(at: number, locale: "zh-CN" | "en", now = Date.now()): string {
	const min = Math.floor((now - at) / 60_000);
	if (locale === "en") {
		if (min < 1) return "just now";
		if (min < 60) return `${min}m ago`;
		return `${Math.floor(min / 60)}h ago`;
	}
	if (min < 1) return "刚刚";
	if (min < 60) return `${min} 分钟前`;
	return `${Math.floor(min / 60)} 小时前`;
}

function openTab(url: string) {
	void chrome.tabs.create({ url });
}

// ── 热榜 ───────────────────────────────────────────────────────────

export function HotCard({ source }: { source?: HotSource }) {
	const locale = useLocale();
	const t = useBi();
	const sources = hotSourcesForLocale(locale);
	const [stored, store] = useKv<HotSource>(KV.hotTab, defaultHotSource(locale));
	// A card shown by the AI for one source switches locally; the board card remembers the last tab.
	const [local, setLocal] = useState(source);
	const candidate = local ?? stored;
	const meta = sources.find((s) => s.id === candidate) ?? sources[0];
	const tab = meta.id;
	const [list, setList] = useState<HotList>();
	const action = useAsyncAction();
	const load = (force: boolean) => action.run(async (signal) => setList(await getHotList(tab, { force, signal })));

	useEffect(() => {
		void load(false);
	}, [tab]);

	const shown = list?.source === tab ? list : undefined;
	const metaName = hotSourceName(meta.id, locale);
	return (
		<CardFrame
			icon="flame"
			tone="red"
			title={t("热榜", "Trending")}
			hint={shown ? t(`${metaName} · ${ago(shown.at, locale)}更新`, `${metaName} · updated ${ago(shown.at, locale)}`) : metaName}
			className="fun-col"
			actions={
				<>
					<IconButton icon={RotateCw} label={t("刷新", "Refresh")} disabled={action.busy} onClick={() => load(true)} />
					<IconButton icon={ExternalLink} label={t(`打开${metaName}`, `Open ${metaName}`)} onClick={() => openTab(meta.home)} />
				</>
			}
		>
			<div className="card-segments hot-tabs" role="tablist" aria-label={t("热榜来源", "Trending source")}>
				{sources.map((s) => (
					<button key={s.id} type="button" role="tab" aria-selected={s.id === tab} className={s.id === tab ? "on" : ""} onClick={() => (source ? setLocal(s.id) : store(s.id))}>
						{hotSourceLabel(s.id, locale)}
					</button>
				))}
			</div>
			{action.error && <Status action={action} />}
			{!shown && !action.error && <Skeleton lines={4} />}
			{shown && shown.items.length === 0 && <Empty>{t("榜单暂时为空", "Nothing trending right now")}</Empty>}
			{shown && shown.items.length > 0 && (
				<div className="fun-scroll hot-list">
					{shown.items.map((item, i) => (
						<a key={`${i}-${item.url}`} className="hot-row" href={item.url} target="_blank" rel="noreferrer" title={[item.title, item.heat, item.note].filter(Boolean).join("\n")}>
							<b className={`hot-rank${i < 3 ? ` top${i + 1}` : ""}`}>{i + 1}</b>
							<span className="hot-main">
								<span className="ellipsis">{item.title}</span>
								{item.note && <span className="hot-note ellipsis">{item.note}</span>}
							</span>
							{item.heat && <span className="hot-heat">{item.heat}</span>}
						</a>
					))}
				</div>
			)}
		</CardFrame>
	);
}

// ── 每日一图 ───────────────────────────────────────────────────────

export function DailyImageCard() {
	const locale = useLocale();
	const t = useBi();
	const [images, setImages] = useState<DailyImage[]>();
	const [index, setIndex] = useState(0);
	const [loaded, setLoaded] = useState<string>();
	const action = useAsyncAction();

	useEffect(() => {
		void action.run(async (signal) => setImages(await getDailyImages(signal)));
	}, [locale]);

	const img = images?.[index];
	const date = img && new Date(`${img.date}T00:00`);
	const dateText = date
		? index === 0
			? t("今日", "Today")
			: locale === "en"
				? date.toLocaleDateString("en-US", { month: "short", day: "numeric" })
				: `${date.getMonth() + 1}月${date.getDate()}日`
		: "";
	return (
		<CardFrame
			icon="image"
			tone="blue"
			title={t("每日一图", "Daily Photo")}
			hint={date ? `${dateText} · ${t("必应壁纸", "Bing Photo")}` : t("必应每日壁纸", "Bing Photo of the Day")}
			detail={index > 0 ? dateText : undefined}
			className="fun-col"
			actions={<IconButton icon={Maximize2} label={t("查看原图", "Open full image")} disabled={!img} onClick={() => img && openTab(img.full)} />}
		>
			<Status action={{ ...action, busy: false }} />
			{!img && !action.error && <div className="dimg dimg-loading" aria-busy="true" />}
			{img && (
				<figure className={`dimg${loaded === img.url ? " ready" : ""}`}>
					<img src={img.url} alt={img.title} draggable={false} onLoad={() => setLoaded(img.url)} />
					<button type="button" className="dimg-nav prev" aria-label={t("前一天", "Previous day")} disabled={!images || index >= images.length - 1} onClick={() => setIndex(index + 1)}>
						<ChevronLeft className="i" />
					</button>
					<button type="button" className="dimg-nav next" aria-label={t("后一天", "Next day")} disabled={index === 0} onClick={() => setIndex(index - 1)}>
						<ChevronRight className="i" />
					</button>
					<figcaption>
						<b className="ellipsis">{img.title}</b>
						{img.link ? (
							<a className="ellipsis" href={img.link} target="_blank" rel="noreferrer" title={img.copyright}>
								{img.copyright}
							</a>
						) : (
							<span className="ellipsis">{img.copyright}</span>
						)}
					</figcaption>
				</figure>
			)}
		</CardFrame>
	);
}

// ── 喜加一 ─────────────────────────────────────────────────────────

export function GamesCard() {
	const locale = useLocale();
	const t = useBi();
	const [data, setData] = useState<{ at: number; games: FreeGame[] }>();
	const action = useAsyncAction();
	const load = (force: boolean) => action.run(async (signal) => setData(await getEpicFreeGames({ force, signal })));

	useEffect(() => {
		void load(false);
	}, []);

	const games = data?.games ?? [];
	const nowCount = games.filter((g) => g.status === "now").length;
	return (
		<CardFrame
			icon="gamepad"
			tone="violet"
			title={t("喜加一", "Free Games")}
			hint={
				data
					? t(
							`Epic 本周免费 ${nowCount} 款${games.length > nowCount ? ` · 即将免费 ${games.length - nowCount} 款` : ""}`,
							`Epic: ${nowCount} free now${games.length > nowCount ? ` · ${games.length - nowCount} coming soon` : ""}`,
						)
					: t("Epic 每周免费游戏", "Epic Games Weekly Freebies")
			}
			className="fun-col"
			actions={
				<>
					<IconButton icon={RotateCw} label={t("刷新", "Refresh")} disabled={action.busy} onClick={() => load(true)} />
					<IconButton icon={ExternalLink} label={t("打开 Epic 免费游戏页", "Open Epic Free Games")} onClick={() => openTab(EPIC_FREE_PAGE)} />
				</>
			}
		>
			<Status action={{ ...action, busy: false }} />
			{!data && !action.error && <Skeleton lines={3} />}
			{data && games.length === 0 && <Empty>{t("这周没有免费游戏", "No free games this week")}</Empty>}
			{games.length > 0 && (
				// 3 per row, 4 when there are 4+; fewer games stay the same size, centred.
				<div className={`games${games.length >= 4 ? " four" : ""}`} style={{ "--n": Math.min(games.length, games.length >= 4 ? 4 : 3) } as CSSProperties}>
					{games.map((g) => {
						const d = new Date(g.status === "now" ? g.end : g.start).toLocaleDateString(locale === "en" ? "en-US" : "zh-CN", { month: locale === "en" ? "short" : "numeric", day: "numeric" });
						return (
							<a key={g.url + g.start} className={`game ${g.status}`} href={g.url} target="_blank" rel="noreferrer" title={g.description || g.title}>
								<span className="game-cover">
									{g.image && <img src={g.image.includes("?") ? g.image : `${g.image}?resize=1&w=480&h=270&quality=medium`} alt="" loading="lazy" draggable={false} />}
									<span className="game-badge">{g.status === "now" ? t("免费领取", "Free Now") : t("即将免费", "Coming Soon")}</span>
								</span>
								<b className="ellipsis">{g.title}</b>
								<span className="meta ellipsis">
									{g.status === "now" ? t(`截至 ${d}`, `Until ${d}`) : t(`${d} 起`, `Starts ${d}`)}
									{g.price && g.price !== "0" && <s>{g.price}</s>}
								</span>
								{g.description && g.description !== g.title && <span className="game-desc">{g.description}</span>}
							</a>
						);
					})}
				</div>
			)}
		</CardFrame>
	);
}

// ── 今日诗词 / 一言 / Daily Quote ──────────────────────────────────

export function PoemCard() {
	const canvas = useCanvas();
	const locale = useLocale();
	const t = useBi();
	const [mode, setMode] = useKv<PoemMode>(KV.poemMode, "poem");
	const [poem, setPoem] = useState<Poem>();
	const action = useAsyncAction();
	const load = (force: boolean) => action.run(async (signal) => setPoem(await getPoem(mode, { force, signal })));

	useEffect(() => {
		void load(false);
	}, [mode, locale]);

	const shown = poem?.mode === mode ? poem : undefined;
	return (
		<CardFrame
			icon="feather"
			tone="teal"
			title={locale === "en" ? "Daily Quote" : mode === "poem" ? "今日诗词" : "一言"}
			className="fun-col poem-body"
			actions={
				<>
					<IconButton
						icon={Copy}
						label={t("复制", "Copy")}
						disabled={!shown}
						onClick={() =>
							shown &&
							void navigator.clipboard.writeText(shown.source ? `${shown.text}\n— ${shown.source}` : shown.text).then(() => canvas.toast(t("已复制", "Copied")))
						}
					/>
					<IconButton icon={RotateCw} label={t("换一句", "Next quote")} disabled={action.busy} onClick={() => load(true)} />
				</>
			}
			footer={
				locale === "zh-CN" ? (
					<span className="card-segments">
						<button type="button" aria-pressed={mode === "poem"} className={mode === "poem" ? "on" : ""} onClick={() => setMode("poem")}>
							诗词
						</button>
						<button type="button" aria-pressed={mode === "hitokoto"} className={mode === "hitokoto" ? "on" : ""} onClick={() => setMode("hitokoto")}>
							一言
						</button>
					</span>
				) : undefined
			}
		>
			<Status action={{ ...action, busy: false }} />
			{!shown && !action.error && <Skeleton lines={2} />}
			{shown && (
				<blockquote className={`poem${action.busy ? " fading" : ""}`}>
					<p>{shown.text}</p>
					{shown.source && <cite>{shown.source}</cite>}
				</blockquote>
			)}
		</CardFrame>
	);
}

// ── 摸鱼日历 ───────────────────────────────────────────────────────

function hms(ms: number): string {
	const s = Math.floor(ms / 1000);
	return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((n) => String(n).padStart(2, "0")).join(":");
}

export function MoyuCard() {
	const locale = useLocale();
	const t = useBi();
	const [config, setConfig] = useKv<MoyuConfig>(KV.moyu, DEFAULT_MOYU);
	const [editing, setEditing] = useState(false);
	const now = new Date(useTicker(1000));
	const day = today(now);
	const status = moyuStatus(config, now, day);
	const lunar = locale === "zh-CN" ? toLunar(day) : undefined;
	const off = locale === "zh-CN" ? holidayOf(day) : undefined;
	const beforeWork = status.workday && status.progress === 0;

	let hero: { label: string; value: string; note?: string };
	if (!status.workday) hero = { label: off?.kind === "off" ? `${off.name}假期` : t("今天休息", "Day off"), value: t("放假啦 🏖️", "Off work 🏖️"), note: t("好好休息，别看工作群", "Relax and recharge") };
	else if (status.untilOff > 0 && !beforeWork)
		hero = { label: t("距离下班", "Until off-work"), value: hms(status.untilOff), note: t(`今日进度 ${Math.round(status.progress * 100)}%`, `${Math.round(status.progress * 100)}% of workday done`) };
	else if (beforeWork) hero = { label: t(`${config.workStart} 上班`, `Starts at ${config.workStart}`), value: t("还没上班 ☕", "Pre-work ☕"), note: t(`下班 ${config.workEnd}`, `Ends at ${config.workEnd}`) };
	else hero = { label: t("已下班", "Clocked out"), value: t("下班啦 🎉", "Done for today 🎉"), note: t(`明天 ${config.workStart} 见`, `See you at ${config.workStart}`) };

	const stats = [
		{ label: t("周末", "Weekend"), value: status.toWeekend === 0 ? t("休息中", "Now") : status.toWeekend === 1 ? t("明天", "Tmrw") : t(`${status.toWeekend} 天`, `${status.toWeekend}d`) },
		...(locale === "zh-CN"
			? [
					status.holiday
						? { label: status.holiday.name, value: status.holiday.days <= 0 ? "放假中" : `${status.holiday.days} 天` }
						: { label: "假期", value: "待公布" },
				]
			: []),
		{ label: t("发薪", "Payday"), value: status.toPayday === 0 ? t("今天 💰", "Today 💰") : t(`${status.toPayday} 天`, `${status.toPayday}d`) },
	];

	return (
		<CardFrame
			icon="coffee"
			tone="orange"
			title={t("摸鱼日历", "Workday Countdown")}
			detail={`${(locale === "en" ? WEEKDAYS_EN : WEEKDAYS_ZH)[now.getDay()]}${lunar ? ` · ${lunar.monthName}${lunar.dayName}` : ""}${off?.kind === "work" ? " · 调休上班" : ""}`}
			className="fun-col moyu-body"
			actions={<IconButton icon={Settings2} label={editing ? t("完成设置", "Done") : t("设置上下班时间和发薪日", "Work hours & payday")} active={editing} onClick={() => setEditing(!editing)} />}
		>
			{editing ? (
				<div className="moyu-form">
					<label>
						<span>{t("上班", "Start")}</span>
						<input type="time" value={config.workStart} onChange={(e) => e.target.value && setConfig({ ...config, workStart: e.target.value })} />
					</label>
					<label>
						<span>{t("下班", "End")}</span>
						<input type="time" value={config.workEnd} onChange={(e) => e.target.value && setConfig({ ...config, workEnd: e.target.value })} />
					</label>
					<label>
						<span>{t("发薪日", "Payday")}</span>
						<input
							type="number"
							min={1}
							max={31}
							value={config.payday}
							onChange={(e) => setConfig({ ...config, payday: Math.min(31, Math.max(1, Math.round(Number(e.target.value) || 1))) })}
						/>
						<span className="meta">{t("号", "th")}</span>
					</label>
				</div>
			) : (
				<div className="moyu">
					<div className="moyu-hero">
						<span className="meta">{hero.label}</span>
						<span className="moyu-big">{hero.value}</span>
						{status.workday && status.untilOff > 0 && !beforeWork ? (
							<span className="moyu-bar" title={hero.note}>
								<span style={{ width: `${status.progress * 100}%` }} />
							</span>
						) : (
							<span className="meta">{hero.note}</span>
						)}
					</div>
					<div className="moyu-stats">
						{stats.map((s) => (
							<span key={s.label} className="moyu-stat">
								<span className="meta ellipsis">{s.label}</span>
								<b>{s.value}</b>
							</span>
						))}
					</div>
				</div>
			)}
		</CardFrame>
	);
}
