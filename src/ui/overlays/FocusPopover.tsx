import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useState } from "react";
import { uiZoom } from "../../shared/appearance";
import { getAll } from "../../shared/db";
import { reviewFocusSession, startFocus } from "../../shared/features/focus";
import { finishFocus } from "../../shared/records";
import type { FocusSession } from "../../shared/types";
import { Status } from "../cards/CardFrame";
import { Markdown } from "../components/Markdown";
import { useAsyncAction, useBi, useFocusState, useStoreQuery } from "../hooks";
import { useShell } from "../shell/context";
import { Icon } from "../shell/Icon";
import "./panels.css";

const FOCUS_PRESETS = [25, 45, 90];
const POPOVER_W = 340;
const EDGE = 12;

/** Place the popover under the topbar's 专注 button (right-aligned to it, kept on screen). */
function useAnchoredStyle(): CSSProperties | undefined {
	const [style, setStyle] = useState<CSSProperties>();
	useLayoutEffect(() => {
		const place = () => {
			const anchor = document.querySelector<HTMLElement>(".topbar [title='专注'], .topbar [title='Focus']");
			if (!anchor) return setStyle(undefined);
			// Boxes and innerWidth are viewport px; the popover is placed in the page's (zoomed) CSS px.
			const z = uiZoom();
			const r = anchor.getBoundingClientRect();
			const width = innerWidth / z;
			const right = Math.min(Math.max(EDGE, width - r.right / z - 40), width - POPOVER_W - EDGE);
			setStyle({ top: r.bottom / z + 8, right: Math.max(EDGE, right) });
		};
		place();
		addEventListener("resize", place);
		return () => removeEventListener("resize", place);
	}, []);
	return style;
}

/** 专注: start a session with a goal and duration, follow the countdown, end early with an AI review. */
export function FocusPopover({ onEnterFullScreen }: { onEnterFullScreen?: () => void }) {
	const { go, toast } = useShell();
	const t = useBi();
	const focus = useFocusState();
	const style = useAnchoredStyle();
	const [goal, setGoal] = useState("");
	const [minutes, setMinutes] = useState(45);
	const [now, setNow] = useState(Date.now());
	const last = useStoreQuery<FocusSession | undefined>(
		["focusSessions"],
		async () => (await getAll("focusSessions")).sort((a, b) => b.endedAt - a.endedAt)[0],
		undefined,
	);
	const action = useAsyncAction();
	const active = focus?.active ?? false;

	useEffect(() => {
		if (!active) return;
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [active]);

	const start = () => {
		const g = goal.trim();
		if (!g) return;
		void action.run(async () => {
			await startFocus(g, minutes);
			setGoal("");
			toast(t(`开始专注「${g}」${minutes} 分钟`, `Started ${minutes}m focus on "${g}"`));
		});
	};

	const end = () =>
		action.run(async (signal) => {
			const session = await finishFocus();
			if (session) await reviewFocusSession(session.id, signal);
		});

	let body: ReactNode;
	if (focus?.active) {
		const total = Math.max(1, focus.endsAt - focus.startedAt);
		const left = Math.max(0, focus.endsAt - now);
		const mm = String(Math.floor(left / 60_000)).padStart(2, "0");
		const ss = String(Math.floor((left % 60_000) / 1000)).padStart(2, "0");
		const endClock = new Date(focus.endsAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
		body = (
			<>
				<div className="fp-goal">{focus.goal}</div>
				<div className="fp-time">
					{mm}:{ss}
				</div>
				<div className="fp-bar">
					<span style={{ width: `${100 - (left / total) * 100}%` }} />
				</div>
				<div className="meta">
					{t(
						`分心提醒 ${focus.interruptions} 次 · 访问 ${Object.keys(focus.visits).length} 个网站 · ${endClock} 结束`,
						`${focus.interruptions} nudges · ${Object.keys(focus.visits).length} sites · ends ${endClock}`,
					)}
				</div>
				<div className="pop-actions">
					{onEnterFullScreen && (
						<button
							type="button"
							className="btn sm"
							onClick={() => {
								go("home");
								onEnterFullScreen();
							}}
						>
							<Icon name="target" size="s" />
							{t("全屏倒计时", "Full Screen")}
						</button>
					)}
					<button type="button" className="btn primary sm grow" disabled={action.busy} onClick={end}>
						<Icon name="stop" size="s" />
						{t("提前结束并复盘", "End & Review")}
					</button>
				</div>
			</>
		);
	} else {
		body = (
			<>
				<input
					className="inp full"
					value={goal}
					autoFocus
					placeholder={t("这次要完成什么？", "What are you focusing on?")}
					onChange={(e) => setGoal(e.target.value)}
					onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && start()}
				/>
				<div className="focus-presets">
					{FOCUS_PRESETS.map((m) => (
						<button key={m} type="button" className={minutes === m ? "on" : ""} onClick={() => setMinutes(m)}>
							{t(`${m} 分钟`, `${m} min`)}
						</button>
					))}
					<input
						type="number"
						min={5}
						max={240}
						className={FOCUS_PRESETS.includes(minutes) ? "" : "on"}
						value={minutes}
						title={t("自定义分钟数", "Custom minutes")}
						onChange={(e) => setMinutes(Math.min(240, Math.max(5, Number(e.target.value) || 5)))}
					/>
				</div>
				<div className="meta">{t("分心网站（在「设置」中配置）会被温和提醒。", "Distracting sites (configured in Settings) trigger a gentle nudge.")}</div>
				<button type="button" className="btn primary" disabled={!goal.trim() || action.busy} onClick={start}>
					<Icon name="play" size="s" />
					{t("开始专注", "Start Focus")}
				</button>
			</>
		);
	}

	return (
		<>
			<div className="pop-catch" onClick={() => go("home")} />
			<div className="popover v-focus" style={style}>
				<div className="pop-head">
					<span className="pop-ico fp-ico">
						<Icon name="target" />
					</span>
					<b>{active ? t("专注中", "Focusing") : t("专注", "Focus")}</b>
					<span className="grow" />
					<button type="button" className="ib sm" title={t("关闭", "Close")} onClick={() => go("home")}>
						<Icon name="x" size="s" />
					</button>
				</div>
				{body}
				<Status action={action} label={active ? t("正在结束并生成复盘…", "Ending & reviewing…") : t("处理中…", "Working…")} />
				{last && !active && (
					<div className="fp-last">
						<div className="meta">
							{t(
								`上次 · ${last.goal} · ${Math.round((last.endedAt - last.startedAt) / 60_000)} 分钟 · 分心 ${last.interruptions} 次`,
								`Last · ${last.goal} · ${Math.round((last.endedAt - last.startedAt) / 60_000)}m · ${last.interruptions} nudges`,
							)}
						</div>
						{last.review ? (
							<Markdown text={last.review} className="small" />
						) : (
							<button type="button" className="pn-link" disabled={action.busy} onClick={() => action.run((s) => reviewFocusSession(last.id, s))}>
								{t("生成复盘", "AI Review")}
							</button>
						)}
					</div>
				)}
			</div>
		</>
	);
}
