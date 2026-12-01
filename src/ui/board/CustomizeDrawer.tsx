import { Trash2 } from "lucide-react";
import { type CSSProperties, useState } from "react";
import { saveAppearance } from "../../shared/appearance";
import { addToBoard, type CardSpec, deleteWidget, listBoard, removeFromBoard } from "../../shared/cards";
import { getAll } from "../../shared/db";
import { generateWidget, widgetDefaultSpan } from "../../shared/features/widgets";
import type { BoardItem, Widget } from "../../shared/types";
import { IconButton, Status, TONES, type Tone } from "../cards/CardFrame";
import { WIDGET_LOOK, widgetSubtitle } from "../cards/widgets";
import { useAsyncAction, useBi, useLocale, useStoreQuery } from "../hooks";
import { useShell } from "../shell/context";
import { Icon, type IconName } from "../shell/Icon";
import "./board.css";

interface LibraryEntry {
	card: CardSpec;
	icon: IconName;
	tone: Tone;
	title: string;
	titleEn: string;
	note?: string;
	noteEn?: string;
	cnOnly?: boolean;
}

/** Live cards a user can add from the library, by group (widgets are listed from the store). */
const LIBRARY: { group: string; groupEn: string; entries: LibraryEntry[] }[] = [
	{
		group: "工作",
		groupEn: "Productivity",
		entries: [
			{ card: { kind: "resume" }, icon: "compass", tone: "violet", title: "工作现场", titleEn: "Pick Up Where You Left Off", note: "按浏览习惯推荐接着打开的网站", noteEn: "Smart suggestions from your browsing habits" },
			{ card: { kind: "tasks", scope: "today" }, icon: "listchecks", tone: "green", title: "今日任务", titleEn: "Today's Tasks", note: "AI 拆解与排程", noteEn: "AI task breakdown & daily planning" },
			{ card: { kind: "focus" }, icon: "target", tone: "red", title: "专注", titleEn: "Focus Timer", note: "分心网站会被温和提醒", noteEn: "Gentle nudges on distracting sites" },
			{ card: { kind: "brief" }, icon: "news", tone: "orange", title: "每日简报", titleEn: "Daily Brief", note: "订阅源 + 兴趣筛选", noteEn: "AI-curated from your RSS feeds" },
			{ card: { kind: "weather" }, icon: "sun", tone: "yellow", title: "天气", titleEn: "Weather", note: "城市在「设置」中修改", noteEn: "Live sky, °C/°F & 7-day forecast" },
			{ card: { kind: "review" }, icon: "book", tone: "yellow", title: "每日回顾", titleEn: "Daily Review", note: "温故知新 + 洞见", noteEn: "Spaced review & insights from notes" },
			{ card: { kind: "notes" }, icon: "bookmark", tone: "pink", title: "最近收藏", titleEn: "Saved Notes", note: "知识库里的新内容", noteEn: "Latest clips from your knowledge base" },
			{ card: { kind: "workspaces" }, icon: "briefcase", tone: "teal", title: "工作区", titleEn: "Workspaces", note: "一键恢复一组标签", noteEn: "Restore tab groups in one click" },
			{ card: { kind: "tabs" }, icon: "layers", tone: "blue", title: "标签页", titleEn: "Open Tabs", note: "当前打开的标签", noteEn: "Quick view & close open tabs" },
		],
	},
	{
		group: "功能",
		groupEn: "Utilities",
		entries: [
			{ card: { kind: "unit-convert" }, icon: "convert", tone: "teal", title: "单位换算", titleEn: "Unit Converter", note: "长度、重量、温度、数据、面积、速度", noteEn: "Length, weight, temp, data, speed & area" },
			{ card: { kind: "world-clock" }, icon: "earth", tone: "blue", title: "世界时钟", titleEn: "World Clock", note: "多个城市的时间与昼夜", noteEn: "Multiple time zones with day/night dials" },
			{ card: { kind: "calendar" }, icon: "calendar", tone: "indigo", title: "日历", titleEn: "Calendar", note: "农历、节假日与调休安排", noteEn: "Clean monthly calendar" },
			{ card: { kind: "memo" }, icon: "note", tone: "yellow", title: "便签", titleEn: "Sticky Note", note: "随手记，自动保存", noteEn: "Scratchpad with auto-save" },
			{ card: { kind: "sites" }, icon: "globe", tone: "teal", title: "网站", titleEn: "Sites", note: "像网站导航一样放一组常用网站", noteEn: "A mini bookmark grid on your board" },
			{ card: { kind: "countdown-days" }, icon: "hourglass", tone: "pink", title: "倒数日", titleEn: "Countdowns", note: "考试、旅行、纪念日还有几天", noteEn: "Days until trips, launches & birthdays" },
			{ card: { kind: "habits" }, icon: "habit", tone: "green", title: "习惯打卡", titleEn: "Habits", note: "每周打卡与连续天数", noteEn: "Weekly habit grid & streaks" },
			{ card: { kind: "calculator" }, icon: "calculator", tone: "slate", title: "计算器", titleEn: "Calculator", note: "支持括号与键盘输入，保留最近算式", noteEn: "Keyboard-ready & scientific mode" },
			{ card: { kind: "rmb-upper" }, icon: "banknote", tone: "red", title: "金额大写", titleEn: "CNY Uppercase", note: "数字转人民币大写、中文数字", noteEn: "Convert numbers to formal Chinese currency", cnOnly: true },
		],
	},
	{
		group: "娱乐",
		groupEn: "Discover & Fun",
		entries: [
			{ card: { kind: "hot" }, icon: "flame", tone: "red", title: "热榜", titleEn: "Trending", note: "B站、知乎、百度、抖音、HN", noteEn: "Hacker News, Reddit, GitHub, Lobsters" },
			{ card: { kind: "daily-image" }, icon: "image", tone: "blue", title: "每日一图", titleEn: "Daily Photo", note: "必应每日壁纸", noteEn: "Bing Photo of the Day" },
			{ card: { kind: "games" }, icon: "gamepad", tone: "violet", title: "喜加一", titleEn: "Free Games", note: "Epic 每周免费游戏", noteEn: "Epic Games Store weekly freebies" },
			{ card: { kind: "poem" }, icon: "feather", tone: "teal", title: "今日诗词", titleEn: "Daily Quote", note: "每天一句诗词或一言", noteEn: "A daily thought & quote" },
			{ card: { kind: "moyu" }, icon: "coffee", tone: "orange", title: "摸鱼日历", titleEn: "Workday Countdown", note: "下班、周末、假期、发薪倒计时", noteEn: "Off-work, weekend & payday countdown", cnOnly: true },
			{ card: { kind: "incense" }, icon: "incense", tone: "red", title: "上香", titleEn: "Lucky Shrine", note: "给财神、考神上一炷香，讨个好彩头", noteEn: "Traditional good-luck shrine", cnOnly: true },
		],
	},
];

const NAV_COLS = [6, 8, 10, 12];

function Switch({ on, label, onToggle }: { on: boolean; label: string; onToggle: () => void }) {
	return (
		<div className="ap-row">
			<span>{label}</span>
			<button type="button" className={`switch${on ? " on" : ""}`} role="switch" aria-checked={on} aria-label={label} onClick={onToggle} />
		</div>
	);
}

/** A library entry: on = shown on the board; clicking adds it to the 卡片 page or removes its tiles. */
function LibraryItem({ entry, tiles }: { entry: Pick<LibraryEntry, "card" | "icon" | "tone" | "title" | "note">; tiles: BoardItem[] }) {
	const { toast } = useShell();
	const t = useBi();
	const on = tiles.length > 0;
	const toggle = async () => {
		if (on) {
			for (const tile of tiles) await removeFromBoard(tile.id);
			toast(t(`已移除「${entry.title}」`, `Removed "${entry.title}"`));
		} else {
			await addToBoard(entry.card);
			toast(t(`已把「${entry.title}」添加到卡片页`, `Added "${entry.title}" to Cards`));
		}
	};
	return (
		<button
			type="button"
			className={`lib-item${on ? " on" : ""}`}
			aria-pressed={on}
			title={on ? t("点击从卡片页移除", "Click to remove from Cards") : t("点击添加到卡片页", "Click to add to Cards")}
			onClick={() => void toggle()}
		>
			<span className="lib-tile" style={{ "--tone": TONES[entry.tone] } as CSSProperties}>
				<Icon name={entry.icon} size="s" />
			</span>
			<div className="grow">
				<div className="lib-title ellipsis">{entry.title}</div>
				{entry.note && <span className="meta ellipsis">{entry.note}</span>}
			</div>
			<span className="lib-state">
				<Icon name={on ? "check" : "plus"} size="s" />
			</span>
		</button>
	);
}

/** 定制首页: what the 导航 page shows, the card library and one-sentence widget generation. */
export function CustomizeDrawer() {
	const { appearance, go, toast } = useShell();
	const locale = useLocale();
	const t = useBi();
	const en = locale === "en";
	const board = useStoreQuery(["board"], listBoard, [] as BoardItem[]);
	const widgets = useStoreQuery(["widgets"], async () => (await getAll("widgets")).sort((a, b) => a.order - b.order), [] as Widget[]);
	const [request, setRequest] = useState("");
	const action = useAsyncAction();

	const generate = () => {
		const text = request.trim();
		if (!text) return;
		setRequest("");
		void action.run(async (signal) => {
			const widget = await generateWidget(text, signal);
			await addToBoard({ kind: "widget", id: widget.id }, widgetDefaultSpan(widget));
			toast(t(`已生成「${widget.title}」并添加到卡片页`, `Created "${widget.title}" on Cards`));
		});
	};

	return (
		<aside className="drawer view v-customize">
			<div className="drawer-head">
				<span className="drawer-ico">
					<Icon name="layout" />
				</span>
				<h2 className="grow">{t("定制首页", "Customize Home")}</h2>
				<button type="button" className="btn primary sm" onClick={() => go("home")}>
					{t("完成", "Done")}
				</button>
			</div>
			<div className="drawer-body">
				<section className="ap-sec d-sec">
					<h3>
						<Icon name="compass" size="s" />
						{t("首页显示", "Home Sections")}
					</h3>
					<div className="ap-card">
						<Switch label={t("问候与今日摘要", "Greeting & summary")} on={appearance.showGreeting} onToggle={() => void saveAppearance({ showGreeting: !appearance.showGreeting })} />
						<Switch label={t("网站导航", "Site navigation")} on={appearance.showNav} onToggle={() => void saveAppearance({ showNav: !appearance.showNav })} />
						<Switch label={t("常用卡片", "Pinned cards")} on={appearance.showPinned} onToggle={() => void saveAppearance({ showPinned: !appearance.showPinned })} />
						<div className="ap-row">
							<span>{t("导航每行", "Icons per row")}</span>
							<span className="choice">
								{NAV_COLS.map((n) => (
									<button key={n} type="button" className={appearance.navCols === n ? "on" : ""} onClick={() => void saveAppearance({ navCols: n })}>
										{n}
									</button>
								))}
							</span>
						</div>
					</div>
				</section>
				<section className="ap-sec d-sec">
					<h3>
						<Icon name="blocks" size="s" />
						{t("卡片库", "Card Library")}
						<span className="h3-note">{t("点击添加到卡片页或移除", "Click to add or remove")}</span>
					</h3>
					<div className="lib-list">
						{LIBRARY.map(({ group, groupEn, entries }) => {
							const visible = en ? entries.filter((e) => !e.cnOnly) : entries;
							return [
								<div key={group} className="sec-label">
									{en ? groupEn : group}
								</div>,
								...visible.map((entry) => (
									<LibraryItem
										key={entry.card.kind}
										entry={{ ...entry, title: en ? entry.titleEn : entry.title, note: en ? entry.noteEn : entry.note }}
										// Cards pinned from a conversation with specific ids/query/tabs/source are not library entries.
										tiles={board.filter(
											({ card: c }) =>
												c.kind === entry.card.kind && !("ids" in c && c.ids) && !("query" in c && c.query) && !("tabIds" in c && c.tabIds) && !("source" in c && c.source),
										)}
									/>
								)),
							];
						})}
						{widgets.length > 0 && <div className="sec-label">{t("小组件", "AI Widgets")}</div>}
						{widgets.map((w) => (
							<div key={w.id} className="lib-row">
								<LibraryItem
									entry={{ card: { kind: "widget", id: w.id }, ...WIDGET_LOOK[w.spec.type], title: w.title, note: widgetSubtitle(w.spec) }}
									tiles={board.filter((i) => i.card.kind === "widget" && i.card.id === w.id)}
								/>
								<IconButton
									icon={Trash2}
									label={t("删除小组件", "Delete widget")}
									onClick={() => void deleteWidget(w.id).then(() => toast(t(`已删除小组件「${w.title}」`, `Deleted widget "${w.title}"`)))}
								/>
							</div>
						))}
					</div>
				</section>
				<section className="ap-sec d-sec">
					<h3>
						<Icon name="sparkles" size="s" />
						{t("生成小组件", "Generate AI Card")}
					</h3>
					<label className="lib-gen">
						<span className="lib-tile">
							<Icon name="sparkles" size="s" />
						</span>
						<input
							value={request}
							placeholder={t("一句话生成：每日一句英语 / BTC 价格 / 春节倒计时…", "One sentence: BTC tracker / Pomodoro / Launch countdown…")}
							disabled={action.busy}
							onChange={(e) => setRequest(e.target.value)}
							onKeyDown={(e) => {
								if (e.key === "Enter" && !e.nativeEvent.isComposing) generate();
							}}
						/>
						{request.trim() && (
							<button type="button" className="btn primary sm" onClick={generate}>
								{t("生成", "Create")}
							</button>
						)}
					</label>
					<Status action={action} label={t("正在生成小组件…", "Creating AI card…")} />
				</section>
				<section className="ap-sec d-sec">
					<h3>
						<Icon name="sliders" size="s" />
						{t("外观", "Appearance")}
					</h3>
					<button type="button" className="lib-item" onClick={() => go("appearance")}>
						<span className="lib-tile">
							<Icon name="sliders" size="s" />
						</span>
						<div className="grow">
							<div className="lib-title">{t("主题、壁纸、宽度、图标、卡片、图表", "Theme, wallpaper, width, icons, cards & charts")}</div>
							<span className="meta">{t("在「外观」中调整", "Open Appearance")}</span>
						</div>
						<Icon name="chevr" size="s" className="muted" />
					</button>
				</section>
			</div>
		</aside>
	);
}
