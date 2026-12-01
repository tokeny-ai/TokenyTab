import { Trash2 } from "lucide-react";
import { type CSSProperties, useState } from "react";
import { saveAppearance } from "../../shared/appearance";
import { addToBoard, type CardSpec, deleteWidget, listBoard, removeFromBoard } from "../../shared/cards";
import { getAll } from "../../shared/db";
import { generateWidget, widgetDefaultSpan } from "../../shared/features/widgets";
import type { BoardItem, Widget } from "../../shared/types";
import { IconButton, Status, TONES, type Tone } from "../cards/CardFrame";
import { WIDGET_LOOK, widgetSubtitle } from "../cards/widgets";
import { useAsyncAction, useStoreQuery } from "../hooks";
import { useShell } from "../shell/context";
import { Icon, type IconName } from "../shell/Icon";
import "./board.css";

interface LibraryEntry {
	card: CardSpec;
	icon: IconName;
	tone: Tone;
	title: string;
	note?: string;
}

/** Live cards a user can add from the library, by group (widgets are listed from the store). */
const LIBRARY: { group: string; entries: LibraryEntry[] }[] = [
	{
		group: "工作",
		entries: [
			{ card: { kind: "resume" }, icon: "compass", tone: "violet", title: "工作现场", note: "按浏览习惯推荐接着打开的网站" },
			{ card: { kind: "tasks", scope: "today" }, icon: "listchecks", tone: "green", title: "今日任务", note: "AI 拆解与排程" },
			{ card: { kind: "focus" }, icon: "target", tone: "red", title: "专注", note: "分心网站会被温和提醒" },
			{ card: { kind: "brief" }, icon: "news", tone: "orange", title: "每日简报", note: "订阅源 + 兴趣筛选" },
			{ card: { kind: "weather" }, icon: "sun", tone: "yellow", title: "天气", note: "城市在「设置」中修改" },
			{ card: { kind: "review" }, icon: "book", tone: "yellow", title: "每日回顾", note: "温故知新 + 洞见" },
			{ card: { kind: "notes" }, icon: "bookmark", tone: "pink", title: "最近收藏", note: "知识库里的新内容" },
			{ card: { kind: "workspaces" }, icon: "briefcase", tone: "teal", title: "工作区", note: "一键恢复一组标签" },
			{ card: { kind: "tabs" }, icon: "layers", tone: "blue", title: "标签页", note: "当前打开的标签" },
		],
	},
	{
		group: "功能",
		entries: [
			{ card: { kind: "calendar" }, icon: "calendar", tone: "indigo", title: "日历", note: "农历、节假日与调休安排" },
			{ card: { kind: "memo" }, icon: "note", tone: "yellow", title: "便签", note: "随手记，自动保存" },
			{ card: { kind: "sites" }, icon: "globe", tone: "teal", title: "网站", note: "像网站导航一样放一组常用网站" },
			{ card: { kind: "countdown-days" }, icon: "hourglass", tone: "pink", title: "倒数日", note: "考试、旅行、纪念日还有几天" },
			{ card: { kind: "world-clock" }, icon: "earth", tone: "blue", title: "世界时钟", note: "多个城市的时间与昼夜" },
			{ card: { kind: "habits" }, icon: "habit", tone: "green", title: "习惯打卡", note: "每周打卡与连续天数" },
			{ card: { kind: "calculator" }, icon: "calculator", tone: "slate", title: "计算器", note: "支持括号与键盘输入，保留最近算式" },
			{ card: { kind: "rmb-upper" }, icon: "banknote", tone: "red", title: "金额大写", note: "数字转人民币大写、中文数字" },
		],
	},
	{
		group: "娱乐",
		entries: [
			{ card: { kind: "hot" }, icon: "flame", tone: "red", title: "热榜", note: "B站、知乎、百度、抖音、HN" },
			{ card: { kind: "moyu" }, icon: "coffee", tone: "orange", title: "摸鱼日历", note: "下班、周末、假期、发薪倒计时" },
			{ card: { kind: "daily-image" }, icon: "image", tone: "blue", title: "每日一图", note: "必应每日壁纸" },
			{ card: { kind: "games" }, icon: "gamepad", tone: "violet", title: "喜加一", note: "Epic 每周免费游戏" },
			{ card: { kind: "poem" }, icon: "feather", tone: "teal", title: "今日诗词", note: "每天一句诗词或一言" },
			{ card: { kind: "incense" }, icon: "incense", tone: "red", title: "上香", note: "给财神、考神上一炷香，讨个好彩头" },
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
function LibraryItem({ entry, tiles }: { entry: LibraryEntry; tiles: BoardItem[] }) {
	const { toast } = useShell();
	const on = tiles.length > 0;
	const toggle = async () => {
		if (on) {
			for (const tile of tiles) await removeFromBoard(tile.id);
			toast(`已移除「${entry.title}」`);
		} else {
			await addToBoard(entry.card);
			toast(`已把「${entry.title}」添加到卡片页`);
		}
	};
	return (
		<button
			type="button"
			className={`lib-item${on ? " on" : ""}`}
			aria-pressed={on}
			title={on ? "点击从卡片页移除" : "点击添加到卡片页"}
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
			toast(`已生成「${widget.title}」并添加到卡片页`);
		});
	};

	return (
		<aside className="drawer view v-customize">
			<div className="drawer-head">
				<span className="drawer-ico">
					<Icon name="layout" />
				</span>
				<h2 className="grow">定制首页</h2>
				<button type="button" className="btn primary sm" onClick={() => go("home")}>
					完成
				</button>
			</div>
			<div className="drawer-body">
				<section className="ap-sec d-sec">
					<h3>
						<Icon name="compass" size="s" />
						首页显示
					</h3>
					<div className="ap-card">
						<Switch label="问候与今日摘要" on={appearance.showGreeting} onToggle={() => void saveAppearance({ showGreeting: !appearance.showGreeting })} />
						<Switch label="网站导航" on={appearance.showNav} onToggle={() => void saveAppearance({ showNav: !appearance.showNav })} />
						<Switch label="常用卡片" on={appearance.showPinned} onToggle={() => void saveAppearance({ showPinned: !appearance.showPinned })} />
						<div className="ap-row">
							<span>导航每行</span>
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
						卡片库
						<span className="h3-note">点击添加到卡片页或移除</span>
					</h3>
					<div className="lib-list">
						{LIBRARY.map(({ group, entries }) => [
							<div key={group} className="sec-label">
								{group}
							</div>,
							...entries.map((entry) => (
								<LibraryItem
									key={entry.card.kind}
									entry={entry}
									// Cards pinned from a conversation with specific ids/query/tabs/source are not library entries.
									tiles={board.filter(
										({ card: c }) =>
											c.kind === entry.card.kind && !("ids" in c && c.ids) && !("query" in c && c.query) && !("tabIds" in c && c.tabIds) && !("source" in c && c.source),
									)}
								/>
							)),
						])}
						{widgets.length > 0 && <div className="sec-label">小组件</div>}
						{widgets.map((w) => (
							<div key={w.id} className="lib-row">
								<LibraryItem
									entry={{ card: { kind: "widget", id: w.id }, ...WIDGET_LOOK[w.spec.type], title: w.title, note: widgetSubtitle(w.spec) }}
									tiles={board.filter((i) => i.card.kind === "widget" && i.card.id === w.id)}
								/>
								<IconButton
									icon={Trash2}
									label="删除小组件"
									onClick={() =>
										void deleteWidget(w.id).then(() => toast(`已删除小组件「${w.title}」`))
									}
								/>
							</div>
						))}
					</div>
				</section>
				<section className="ap-sec d-sec">
					<h3>
						<Icon name="sparkles" size="s" />
						生成小组件
					</h3>
					<label className="lib-gen">
						<span className="lib-tile">
							<Icon name="sparkles" size="s" />
						</span>
						<input
							value={request}
							placeholder="一句话生成：每日一句英语 / BTC 价格 / 春节倒计时…"
							disabled={action.busy}
							onChange={(e) => setRequest(e.target.value)}
							onKeyDown={(e) => {
								if (e.key === "Enter" && !e.nativeEvent.isComposing) generate();
							}}
						/>
						{request.trim() && (
							<button type="button" className="btn primary sm" onClick={generate}>
								生成
							</button>
						)}
					</label>
					<Status action={action} label="正在生成小组件…" />
				</section>
				<section className="ap-sec d-sec">
					<h3>
						<Icon name="sliders" size="s" />
						外观
					</h3>
					<button type="button" className="lib-item" onClick={() => go("appearance")}>
						<span className="lib-tile">
							<Icon name="sliders" size="s" />
						</span>
						<div className="grow">
							<div className="lib-title">主题、壁纸、宽度、图标、卡片、图表</div>
							<span className="meta">在「外观」中调整</span>
						</div>
						<Icon name="chevr" size="s" className="muted" />
					</button>
				</section>
			</div>
		</aside>
	);
}
