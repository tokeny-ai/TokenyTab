import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { uiZoom } from "../../shared/appearance";
import { listBoard } from "../../shared/cards";
import { onCloudRestored, syncOnTabOpen } from "../../shared/cloudSync";
import { checkUpdateOnTabOpen, dismissUpdateBanner } from "../../shared/update";
import { CustomizeDrawer } from "../board/CustomizeDrawer";
import { CardsPage } from "../board/CardsPage";
import { CanvasContext } from "../cards/context";
import { ChatView } from "../chat/ChatView";
import { Composer } from "../chat/Composer";
import { ConversationList } from "../chat/ConversationList";
import { WeatherSky } from "../components/WeatherScene";
import { useBi, useCloudAuth, useCloudSyncState, useFocusState, useStoreQuery, useUpdateStatus } from "../hooks";
import { NavPage } from "../nav/NavPage";
import { AddToolModal } from "../overlays/AddToolModal";
import { AppearanceDrawer } from "../overlays/AppearanceDrawer";
import { FocusPopover } from "../overlays/FocusPopover";
import { FocusScreen, formatFocusClock } from "../overlays/FocusScreen";
import { Onboarding } from "../overlays/Onboarding";
import { TabsPopover } from "../overlays/TabsPopover";
import { TokenyPopover } from "../overlays/TokenyPopover";
import { ToolsSheet } from "../overlays/ToolsSheet";
import { PanelSheet } from "../views/PanelSheet";
import { requestSettingsSubpage } from "../views/SettingsView";
import { ContextMenuHost, type MenuSection } from "./ContextMenu";
import { type View, useShell } from "./context";
import { Icon, type IconName } from "./Icon";

function useTabCount(): number {
	const [count, setCount] = useState(0);
	useEffect(() => {
		const refresh = () => void chrome.tabs.query({}).then((tabs) => setCount(tabs.length));
		refresh();
		chrome.tabs.onCreated.addListener(refresh);
		chrome.tabs.onRemoved.addListener(refresh);
		return () => {
			chrome.tabs.onCreated.removeListener(refresh);
			chrome.tabs.onRemoved.removeListener(refresh);
		};
	}, []);
	return count;
}

function FocusPill({ endsAt, goal, onClick }: { endsAt: number; goal: string; onClick: () => void }) {
	const t = useBi();
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, []);
	return (
		<button type="button" className="pill focus-pill" onClick={onClick} title={t(`专注中：${goal} · 点击进入全屏倒计时`, `Focusing: ${goal} · Click for full-screen timer`)}>
			<span className="dot" />
			<b>{formatFocusClock(endsAt - now)}</b>
			<span>{t("专注中", "Focusing")}</span>
		</button>
	);
}

function Topbar({
	historyOpen,
	historyBtnRef,
	onToggleHistory,
	tokenyOpen,
	tokenyBtnRef,
	onToggleTokeny,
	focusChip,
}: {
	historyOpen: boolean;
	historyBtnRef: RefObject<HTMLButtonElement | null>;
	onToggleHistory: () => void;
	tokenyOpen: boolean;
	tokenyBtnRef: RefObject<HTMLButtonElement | null>;
	onToggleTokeny: () => void;
	focusChip?: ReactNode;
}) {
	const { view, go, back, screen, thread } = useShell();
	const t = useBi();
	const tabCount = useTabCount();
	const updateStatus = useUpdateStatus();
	const cloudAuth = useCloudAuth();
	const cloudSync = useCloudSyncState();
	const hasUpdate = !!updateStatus?.hasUpdate;
	const showUpdatePill = hasUpdate && updateStatus.dismissedTag !== updateStatus.latestTag;
	const toggle = (v: View) => (view === v ? back() : go(v));
	// Conversations working off screen: all of them on the home page, the others while one is open.
	const away = thread.running.filter((r) => screen !== "chat" || r.id !== thread.conversationId);
	const waiting = away.some((r) => r.waiting);
	const cloudName = cloudAuth?.user.nickname || cloudAuth?.user.mobileMasked || "Tokeny";
	const cloudInitial = Array.from(cloudName.trim())[0]?.toUpperCase() || "T";
	const cloudSyncing = cloudSync?.status === "syncing";
	const cloudWarn = cloudSync?.status === "error" || (!cloudAuth && cloudSync?.status === "needs_reauth");
	return (
		<header className="topbar">
			<button type="button" className="brand" aria-label="TokenyTab" onClick={() => go("home")}>
				<img className="logo" src="/icons/icon.svg" alt="" />
				<span>TokenyTab</span>
			</button>
			<div className="right">
				{focusChip}
				{showUpdatePill && (
					<span className="pill update-pill">
						<button
							type="button"
							className="update-pill-main"
							onClick={() => {
								requestSettingsSubpage("about");
								go("settings");
							}}
							title={t(`发现新版本 ${updateStatus.latestTag} · 点击查看更新详情`, `New release ${updateStatus.latestTag} · Click to view details`)}
						>
							<span className="dot" />
							<span>{t("新版本", "Update")}</span>
							<b>{updateStatus.latestTag}</b>
						</button>
						<button
							type="button"
							className="update-pill-x"
							onClick={() => void dismissUpdateBanner(updateStatus.latestTag)}
							title={t("忽略此版本提醒", "Dismiss")}
							aria-label={t("忽略此版本提醒", "Dismiss")}
						>
							<Icon name="x" size="s" />
						</button>
					</span>
				)}
				<button
					ref={historyBtnRef}
					type="button"
					className={`pill${historyOpen ? " on" : ""}`}
					aria-expanded={historyOpen}
					onClick={onToggleHistory}
					title={
						away.length
							? t(`历史对话 · ${away.length} 个对话正在进行${waiting ? "，有操作等你确认" : ""}`, `History · ${away.length} running${waiting ? ", action awaiting approval" : ""}`)
							: t("历史对话", "Chat History")
					}
				>
					<Icon name="history" size="s" />
					<span className="pill-label">{t("历史对话", "History")}</span>
					{away.length > 0 && (
						<span className={`run-badge${waiting ? " waiting" : ""}`}>
							<i className="run-dot" />
							{waiting ? t("待确认", "Confirm") : t(`${away.length} 进行中`, `${away.length} running`)}
						</span>
					)}
				</button>
				<button type="button" className="pill" onClick={() => toggle("tabs")} title={t("整理标签页", "Organize tabs")} aria-label={t(`整理 ${tabCount} 个标签页`, `Organize ${tabCount} tabs`)}>
					<Icon name="layers" size="s" />
					<b>{tabCount}</b> <span className="pill-label">{t("个标签", "tabs")}</span>
					<Icon className="pill-label" name="wand" size="s" />
				</button>
				<button
					ref={tokenyBtnRef}
					type="button"
					className={`pill tokeny-pill${tokenyOpen ? " on" : ""}${cloudAuth ? " signed-in" : ""}${cloudWarn ? " warn" : ""}`}
					aria-expanded={tokenyOpen}
					aria-label={
						cloudAuth
							? t(`Tokeny 账号：${cloudName} · 云同步与生态应用`, `Tokeny account: ${cloudName} · Cloud sync & ecosystem`)
							: t("Tokeny 账号 · 开启云同步与生态应用", "Tokeny account · Cloud sync & ecosystem")
					}
					title={
						cloudAuth
							? cloudSyncing
								? t(`${cloudName} · 正在同步云端数据…`, `${cloudName} · Syncing…`)
								: cloudWarn
									? t(`${cloudName} · 云同步需要注意，点击查看`, `${cloudName} · Cloud sync needs attention`)
									: t(`${cloudName} · Tokeny 云同步与生态`, `${cloudName} · Tokeny Cloud & Ecosystem`)
							: t("登录 Tokeny 账号开启跨设备云同步", "Sign in with Tokeny for cross-device cloud sync")
					}
					onClick={onToggleTokeny}
				>
					{cloudAuth ? (
						<>
							{cloudAuth.user.avatarUrl ? (
								<img className="tk-pill-ava" src={cloudAuth.user.avatarUrl} alt="" />
							) : (
								<span className="tk-pill-ava fallback" aria-hidden="true">
									{cloudInitial}
								</span>
							)}
							<span className="tk-pill-name ellipsis">{cloudName}</span>
							<span className={`tk-pill-dot${cloudSyncing ? " busy" : cloudWarn ? " err" : " ok"}`} aria-hidden="true" />
						</>
					) : (
						<>
							<Icon name="cloud" size="s" />
							<span className="pill-label">Tokeny</span>
							{cloudWarn && <span className="tk-pill-dot err" aria-hidden="true" />}
						</>
					)}
				</button>
				<span className="sep" />
				<nav className="tb-icons">
					<IconButton icon="target" title={t("专注", "Focus")} on={view === "focus"} onClick={() => toggle("focus")} />
					<IconButton icon="zap" title={t("网站工具", "Site Tools")} on={view === "tools" || view === "addtool"} onClick={() => toggle("tools")} />
					<IconButton icon="layout" title={t("定制首页", "Customize Home")} on={view === "customize"} onClick={() => toggle("customize")} />
					<IconButton icon="sliders" title={t("外观", "Appearance")} on={view === "appearance"} onClick={() => toggle("appearance")} />
					<IconButton
						icon="settings"
						title={hasUpdate ? t(`设置 · 有新版本 ${updateStatus.latestTag}`, `Settings · Update ${updateStatus.latestTag} available`) : t("设置", "Settings")}
						on={view === "models" || view === "settings" || view === "knowledge" || view === "workspaces"}
						badge={hasUpdate}
						onClick={() => toggle("settings")}
					/>
				</nav>
			</div>
		</header>
	);
}

function IconButton({ icon, title, on, badge, onClick }: { icon: IconName; title: string; on: boolean; badge?: boolean; onClick: () => void }) {
	return (
		<button type="button" className={`ib${on ? " on" : ""}${badge ? " has-badge" : ""}`} title={title} aria-label={title} aria-pressed={on} onClick={onClick}>
			<Icon name={icon} size="l" />
			{badge && <i className="ib-badge" />}
		</button>
	);
}

/** 导航 | 卡片 switch above the composer; the thumb slides under the active button. */
function Compass({ cardCount }: { cardCount: number }) {
	const { page, setPage } = useShell();
	const t = useBi();
	const ref = useRef<HTMLDivElement>(null);
	const [ready, setReady] = useState(false);
	useLayoutEffect(() => {
		const el = ref.current;
		const on = el?.querySelector<HTMLButtonElement>("button.on");
		if (!el || !on) return;
		el.style.setProperty("--tx", `${on.offsetLeft - 4}px`);
		el.style.setProperty("--tw", `${on.offsetWidth}px`);
		const raf = requestAnimationFrame(() => setReady(true));
		return () => cancelAnimationFrame(raf);
	}, [page, cardCount, t]);
	return (
		<div ref={ref} className={`compass${ready ? " ready" : ""}`} data-page={page} title={t("切换页面（← → 或滚轮）", "Switch view (← → or scroll)")}>
			<span className="compass-thumb" />
			<button type="button" className={page === 0 ? "on" : ""} onClick={() => setPage(0)}>
				<Icon name="compass" size="s" className="needle" />
				{t("导航", "Home")}
			</button>
			<button type="button" className={page === 1 ? "on" : ""} onClick={() => setPage(1)}>
				<Icon name="layout" size="s" />
				{t("卡片", "Cards")}
				{cardCount > 0 && <span className="count">{cardCount}</span>}
			</button>
		</div>
	);
}

const WHEEL_THRESHOLD = 80;
const WHEEL_LOCK_MS = 700;
/** After the slide settles, a short pause ends the gesture that opened Cards. */
const WHEEL_IDLE_MS = 220;
/** Page flips run on a critically damped spring (stiffness, 1/s²): a soft start, no overshoot, ~0.4s to settle, and
 *  a flip reversed mid-flight keeps its momentum instead of restarting. */
const PAGE_SPRING = 160;
/** Pull past the bottom of 导航 that switches to 卡片: 5 mouse notches in a row, or a long trackpad swipe. */
const PULL_THRESHOLD = 360;
/** One event never covers more than this, so a single fast flick cannot cross the threshold. */
const PULL_STEP_MAX = 100;
/** Each step counts for less as the pull grows (0 = linear): the last notches are the heaviest. */
const PULL_RESISTANCE = 0.5;
/** After the wheel stops, the pull holds this long before easing back (spans the gap between notches). */
const PULL_HOLD_MS = 380;
/** How far the 导航 content follows the pull at most, in px (stiff rubber band). */
const PULL_STRETCH = 28;
/** Time constant of the painted pull chasing the wheel, in ms: separate notches blend into one smooth motion. */
const PULL_SMOOTH_MS = 90;

/**
 * True when the wheel lands on something inside the page that scrolls along that axis by itself (a card body, a
 * table, a horizontal strip, a text box). Those own the wheel even at their edges — like `overscroll-behavior:
 * contain` — so scrolling a card never flips the page.
 */
function innerScroller(target: EventTarget | null, page: HTMLElement, horizontal: boolean): boolean {
	for (let el = target instanceof Element ? target : null; el && el !== page; el = el.parentElement) {
		const overflow = getComputedStyle(el)[horizontal ? "overflowX" : "overflowY"];
		if (!/auto|scroll/.test(overflow) && el.tagName !== "TEXTAREA") continue;
		if (horizontal ? el.scrollWidth > el.clientWidth + 1 : el.scrollHeight > el.clientHeight + 1) return true;
	}
	return false;
}

/** Two horizontally paged screens; the wheel at a page edge, ←/→ or the compass switches pages smoothly. */
function Pages({ children, minimal }: { children: [ReactNode, ReactNode]; minimal: boolean }) {
	const { page, setPage, view } = useShell();
	const ref = useRef<HTMLDivElement>(null);
	const pageRef = useRef(page);
	pageRef.current = page;
	const first = useRef(true);
	const rafRef = useRef(0);
	const velocityRef = useRef(0);
	const lockedUntilRef = useRef(0);
	const wheelTailUntilRef = useRef(0);

	useEffect(() => {
		if (minimal && page !== 0) setPage(0);
	}, [minimal, page, setPage]);

	useLayoutEffect(() => {
		const el = ref.current;
		if (!el) return;
		if (page === 0) wheelTailUntilRef.current = 0;
		const target = page * el.clientWidth;
		const reduced = document.documentElement.dataset.motion === "reduced" || matchMedia("(prefers-reduced-motion: reduce)").matches;
		if (first.current || reduced || (!rafRef.current && Math.abs(el.scrollLeft - target) < 1)) {
			cancelAnimationFrame(rafRef.current);
			rafRef.current = 0;
			velocityRef.current = 0;
			el.scrollLeft = target;
			first.current = false;
			return;
		}
		// A spring already in flight just retargets: it reads pageRef every frame.
		if (rafRef.current) return;
		const k = PAGE_SPRING;
		const c = 2 * Math.sqrt(PAGE_SPRING);
		let x = el.scrollLeft;
		let last = 0;
		const step = (now: number) => {
			const dt = last ? Math.min(0.032, Math.max(0, now - last) / 1000) : 1 / 60;
			last = now;
			// Recompute the target width in case the container resized mid-flight.
			const to = pageRef.current * el.clientWidth;
			velocityRef.current += (k * (to - x) - c * velocityRef.current) * dt;
			x += velocityRef.current * dt;
			if (Math.abs(to - x) < 0.5 && Math.abs(velocityRef.current) < 10) {
				el.scrollLeft = to;
				velocityRef.current = 0;
				rafRef.current = 0;
				return;
			}
			el.scrollLeft = x;
			rafRef.current = requestAnimationFrame(step);
		};
		rafRef.current = requestAnimationFrame(step);
	}, [page]);

	useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

	// Only snap scrollLeft when the viewport / container width actually changes (e.g. window resize or right drawer toggle).
	useEffect(() => {
		const el = ref.current;
		if (!el) return;
		let lastWidth = el.clientWidth;
		const align = () => {
			const w = el.clientWidth;
			if (Math.abs(w - lastWidth) < 1) return;
			lastWidth = w;
			cancelAnimationFrame(rafRef.current);
			rafRef.current = 0;
			velocityRef.current = 0;
			el.scrollLeft = pageRef.current * w;
		};
		const observer = new ResizeObserver(align);
		observer.observe(el);
		window.addEventListener("resize", align);
		return () => {
			observer.disconnect();
			window.removeEventListener("resize", align);
		};
	}, []);

	useEffect(() => {
		if ((view !== "home" && view !== "appearance" && view !== "customize") || minimal) return;
		const onKey = (e: KeyboardEvent) => {
			if ((e.target as HTMLElement).closest("input, textarea, [contenteditable]")) return;
			if (e.key === "ArrowRight") setPage(1);
			if (e.key === "ArrowLeft") setPage(0);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [view, minimal, setPage]);

	useEffect(() => {
		const el = ref.current;
		const current = el?.children[page] as HTMLElement | undefined;
		if (!el || !current || (view !== "home" && view !== "appearance" && view !== "customize") || minimal) return;
		let acc = 0;
		// 导航 → 卡片 takes a deliberate pull past the bottom. The pull lives here (not in React state): `pull` is what the
		// wheel has accumulated, `shown` chases it every frame and is painted as --pull (0–1) / --pull-y on the page, so
		// notches and reversals blend into one smooth rubber band; when the wheel stops the pull eases back.
		let pull = 0;
		let shown = 0;
		let lastWheel = 0;
		let lastFrame = 0;
		let frame = 0;
		const reduced = () => document.documentElement.dataset.motion === "reduced" || matchMedia("(prefers-reduced-motion: reduce)").matches;
		const paint = () => {
			current.style.setProperty("--pull", Math.min(1, shown / PULL_THRESHOLD).toFixed(3));
			current.style.setProperty("--pull-y", `${reduced() ? 0 : (-PULL_STRETCH * (1 - Math.exp(-shown / 200))).toFixed(2)}px`);
			current.toggleAttribute("data-pulling", shown > 0);
		};
		const tick = (now: number) => {
			const dt = lastFrame ? Math.min(48, now - lastFrame) : 16.7;
			lastFrame = now;
			if (pull > 0 && now - lastWheel > PULL_HOLD_MS) pull = pull < 1 ? 0 : pull * 0.9 ** (dt / 16.7);
			shown += (pull - shown) * (1 - Math.exp(-dt / PULL_SMOOTH_MS));
			if (pull === 0 && shown < 0.5) shown = 0;
			paint();
			frame = pull > 0 || shown > 0 ? requestAnimationFrame(tick) : 0;
			if (!frame) lastFrame = 0;
		};
		const animate = () => {
			if (!frame) frame = requestAnimationFrame(tick);
		};
		/** Drop the pull: eased back, or at once (`snap`) when the page goes away. */
		const release = (snap = false) => {
			pull = 0;
			if (!snap) {
				if (shown > 0) animate();
				return;
			}
			cancelAnimationFrame(frame);
			frame = 0;
			lastFrame = 0;
			if (shown === 0) return;
			shown = 0;
			paint();
		};
		const atBottom = () => current.scrollTop + current.clientHeight >= current.scrollHeight - 1;
		const onScroll = () => {
			if (pull > 0 && !atBottom()) release();
		};
		const flip = (next: 0 | 1) => {
			acc = 0;
			lockedUntilRef.current = performance.now() + WHEEL_LOCK_MS;
			setPage(next);
		};
		const onWheel = (e: WheelEvent) => {
			if (e.ctrlKey || document.querySelector(".drag-ghost")) return release();
			const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY);
			// The wheel can land on Cards (or a scrollable card) before the slide ends.
			// Consume the rest of the same burst, even when inertia outlasts the flip lock.
			if (wheelTailUntilRef.current && !horizontal && e.deltaY > 0) {
				// The spring can keep ticking after the page is visually aligned.
				const sliding = rafRef.current && el.clientWidth - el.scrollLeft > 2;
				if (sliding || e.timeStamp < wheelTailUntilRef.current) {
					e.preventDefault();
					wheelTailUntilRef.current = e.timeStamp + WHEEL_IDLE_MS;
					return;
				}
			}
			wheelTailUntilRef.current = 0;
			if (performance.now() < lockedUntilRef.current) return release();
			if (innerScroller(e.target, current, horizontal)) {
				acc = 0;
				return release();
			}
			if (!horizontal && page === 0) {
				acc = 0;
				const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? current.clientHeight : 1;
				const dy = e.deltaY * unit;
				// Scrolling back up first undoes the stretch, then scrolls the page as usual.
				if (dy < 0) {
					if (pull <= 0) return;
					e.preventDefault();
					pull = Math.max(0, pull + dy);
					lastWheel = performance.now();
					animate();
					return;
				}
				// The event that reaches the bottom still belongs to native scrolling.
				if (dy === 0 || !atBottom()) return release();
				e.preventDefault();
				pull += Math.min(dy, PULL_STEP_MAX) * (1 - PULL_RESISTANCE * (pull / PULL_THRESHOLD));
				lastWheel = performance.now();
				if (pull >= PULL_THRESHOLD) {
					release(true);
					wheelTailUntilRef.current = e.timeStamp + WHEEL_IDLE_MS;
					el.children[1].scrollTop = 0;
					flip(1);
					return;
				}
				animate();
				return;
			}
			release();
			const delta = horizontal ? e.deltaX : e.deltaY;
			const canFlip = page === 0 ? delta > 0 : delta < 0 && (horizontal || current.scrollTop <= 0);
			if (!canFlip) {
				acc = 0;
				return;
			}
			acc += delta;
			if (Math.abs(acc) >= WHEEL_THRESHOLD) flip(page === 0 ? 1 : 0);
		};
		// Both pages must be able to cancel native scrolling during the handoff.
		el.addEventListener("wheel", onWheel, { passive: false });
		if (page === 0) current.addEventListener("scroll", onScroll, { passive: true });
		return () => {
			el.removeEventListener("wheel", onWheel);
			current.removeEventListener("scroll", onScroll);
			release(true);
		};
	}, [page, view, minimal, setPage]);

	return (
		<div className="pages" ref={ref}>
			<section className="page page-nav">{children[0]}</section>
			<section className="page page-cards">{children[1]}</section>
		</div>
	);
}

/** Keep --top-h / --dock-h in sync with the real topbar and composer heights (pages pad for them). */
function useChromeMetrics(): void {
	useEffect(() => {
		const root = document.documentElement;
		const observer = new ResizeObserver(() => {
			const top = document.querySelector<HTMLElement>(".topbar");
			const dock = document.querySelector<HTMLElement>(".omni-wrap");
			if (top) root.style.setProperty("--top-h", `${top.offsetHeight}px`);
			if (dock?.offsetHeight) root.style.setProperty("--dock-h", `${dock.offsetHeight + 40}px`);
		});
		const watch = () => {
			observer.disconnect();
			for (const el of document.querySelectorAll(".topbar, .omni-wrap")) observer.observe(el);
		};
		watch();
		const mo = new MutationObserver(watch);
		mo.observe(document.body, { childList: true, subtree: true });
		return () => {
			observer.disconnect();
			mo.disconnect();
		};
	}, []);
}

function HistoryPopover({ anchor, onClose, onPick }: { anchor: RefObject<HTMLButtonElement | null>; onClose: () => void; onPick: () => void }) {
	const t = useBi();
	const [right, setRight] = useState(360);

	useLayoutEffect(() => {
		const update = () => {
			const rect = anchor.current?.getBoundingClientRect();
			if (rect) setRight(Math.max(16, Math.round((window.innerWidth - rect.right) / uiZoom())));
		};
		update();
		window.addEventListener("resize", update);
		return () => window.removeEventListener("resize", update);
	}, [anchor]);

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape") return;
			e.preventDefault();
			e.stopPropagation();
			onClose();
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [onClose]);

	return (
		<>
			<div className="pop-catch" onClick={onClose} />
			<div className="popover v-history" role="dialog" aria-label={t("历史对话", "Chat History")} style={{ right }}>
				<div className="pop-head">
					<span className="pop-ico">
						<Icon name="history" />
					</span>
					<b>{t("历史对话", "Chat History")}</b>
					<span className="grow" />
					<button type="button" className="ib sm" title={t("关闭", "Close")} onClick={onClose}>
						<Icon name="x" size="s" />
					</button>
				</div>
				<div className="hist-pop-body">
					<ConversationList onPick={onPick} />
				</div>
			</div>
		</>
	);
}

export function NewTab() {
	const shell = useShell();
	const t = useBi();
	const { view, go, back, screen, appearance } = shell;
	const board = useStoreQuery(["board"], listBoard, []);
	const focus = useFocusState();
	const boardCanvas = useMemo(() => shell.canvas("board"), [shell.canvas]);
	const [historyOpen, setHistoryOpen] = useState(false);
	const [tokenyOpen, setTokenyOpen] = useState(false);
	const [focusBypassed, setFocusBypassed] = useState(false);
	const lastFocusStart = useRef<number | undefined>(undefined);
	const historyBtnRef = useRef<HTMLButtonElement>(null);
	const tokenyBtnRef = useRef<HTMLButtonElement>(null);
	const focusActive = !!focus?.active;
	const focusScreenOpen = focusActive && !focusBypassed;
	const minimal = appearance.minimal && appearance.showGreeting && view === "home";
	useChromeMetrics();

	// Check GitHub's latest release and run throttled silent cloud sync when a New Tab page opens.
	useEffect(() => {
		void checkUpdateOnTabOpen();
		void syncOnTabOpen();
		return onCloudRestored(() => {
			shell.toast(t("已从 Tokeny 云端同步最新数据", "Synced latest data from Tokeny Cloud"));
		});
	}, [shell.toast, t]);

	// Whenever a new focus session starts, automatically enter the full-screen countdown and dismiss overlays.
	useEffect(() => {
		if (!focus?.active) {
			lastFocusStart.current = undefined;
			setFocusBypassed(false);
			return;
		}
		if (lastFocusStart.current !== focus.startedAt) {
			lastFocusStart.current = focus.startedAt;
			setFocusBypassed(false);
			setHistoryOpen(false);
			setTokenyOpen(false);
			if (view === "focus") back();
		}
	}, [focus?.active, focus?.startedAt, view, back]);

	useEffect(() => {
		setHistoryOpen(false);
		setTokenyOpen(false);
	}, [view]);

	/** Right-click on blank space of the page (not in drawers, sheets or menus): what the page can do from here. */
	const pageMenu = (target: Element): MenuSection[] => {
		if (focusScreenOpen || !target.closest(".nt-main") || target.closest(".dropdown, .popover")) return [];
		if (screen === "chat")
			return [
				{
					items: [
						{ label: t("新对话", "New chat"), icon: <Icon name="plus" size="s" />, run: shell.thread.newConversation },
						{ label: t("历史对话", "Chat history"), icon: <Icon name="history" size="s" />, run: () => setHistoryOpen(true) },
						{ label: t("返回首页", "Back to Home"), icon: <Icon name="left" size="s" />, run: () => go("home") },
					],
				},
			];
		const onCards = shell.page === 1;
		return [
			{
				items: [
					{ label: onCards ? t("切换到导航", "Switch to Home") : t("切换到卡片", "Switch to Cards"), icon: <Icon name={onCards ? "compass" : "blocks"} size="s" />, hint: onCards ? "←" : "→", run: () => shell.setPage(onCards ? 0 : 1) },
					{ label: t("历史对话", "Chat history"), icon: <Icon name="history" size="s" />, run: () => setHistoryOpen(true) },
					{ label: t("整理标签页", "Organize tabs"), icon: <Icon name="layers" size="s" />, run: () => go("tabs") },
				],
			},
			{
				items: [
					{ label: t("定制首页", "Customize Home"), icon: <Icon name="layout" size="s" />, hint: t("添加卡片", "Add cards"), run: () => go("customize") },
					{ label: t("外观与壁纸", "Appearance & Wallpaper"), icon: <Icon name="sliders" size="s" />, run: () => go("appearance") },
					{ label: t("设置", "Settings"), icon: <Icon name="settings" size="s" />, run: () => go("settings") },
				],
			},
		];
	};

	return (
		<CanvasContext.Provider value={boardCanvas}>
			{appearance.wallpaper === "weather" && !appearance.dailyWallpaper && <WeatherSky />}
			<div className={`nt-shell${focusScreenOpen ? " focus-hidden" : ""}`} aria-hidden={focusScreenOpen}>
				<div className="nt-main">
					<Topbar
						historyOpen={historyOpen}
						historyBtnRef={historyBtnRef}
						onToggleHistory={() => {
							setTokenyOpen(false);
							setHistoryOpen((o) => !o);
						}}
						tokenyOpen={tokenyOpen}
						tokenyBtnRef={tokenyBtnRef}
						onToggleTokeny={() => {
							setHistoryOpen(false);
							setTokenyOpen((o) => !o);
						}}
						focusChip={
							focusActive && focusBypassed && focus ? (
								<FocusPill endsAt={focus.endsAt} goal={focus.goal} onClick={() => setFocusBypassed(false)} />
							) : undefined
						}
					/>
					{screen === "chat" ? (
						<ChatView />
					) : (
						<main className={`view v-home${minimal ? " minimal" : ""}`}>
							<Pages minimal={minimal}>
								<NavPage />
								<CardsPage />
							</Pages>
							<Composer variant="home" leading={<Compass cardCount={board.filter((b) => !b.pinned).length} />} />
						</main>
					)}
				</div>
				{view === "customize" && <CustomizeDrawer />}
				{view === "appearance" && <AppearanceDrawer />}
			</div>
			{!focusScreenOpen && historyOpen && (
				<HistoryPopover
					anchor={historyBtnRef}
					onClose={() => setHistoryOpen(false)}
					onPick={() => {
						setHistoryOpen(false);
						go("chat");
					}}
				/>
			)}
			{!focusScreenOpen && tokenyOpen && (
				<TokenyPopover
					anchor={tokenyBtnRef}
					onClose={() => setTokenyOpen(false)}
				/>
			)}
			{!focusScreenOpen && view === "tabs" && <TabsPopover />}
			{!focusScreenOpen && view === "focus" && <FocusPopover onEnterFullScreen={() => setFocusBypassed(false)} />}
			{!focusScreenOpen && (view === "tools" || view === "addtool") && <ToolsSheet />}
			{!focusScreenOpen && view === "addtool" && <AddToolModal />}
			{!focusScreenOpen && (view === "models" || view === "settings" || view === "knowledge" || view === "workspaces") && <PanelSheet view={view} />}
			<FocusScreen focus={focus} open={focusScreenOpen} onBack={() => setFocusBypassed(true)} />
			{!focusScreenOpen && <Onboarding />}
			<ContextMenuHost fallback={pageMenu} />
		</CanvasContext.Provider>
	);
}
