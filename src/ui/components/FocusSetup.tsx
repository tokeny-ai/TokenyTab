import { PencilLine, Play } from "lucide-react";
import { type KeyboardEvent, useState } from "react";
import { useBi } from "../hooks";
import "./focusSetup.css";

const PRESETS = [25, 45, 90];

/** Used by both the board and the toolbar. Keep custom minutes editable until the user starts. */
export function FocusSetup({ busy, onStart, autoFocus }: {
	busy: boolean;
	onStart: (goal: string, minutes: number) => void;
	autoFocus?: boolean;
}) {
	const t = useBi();
	const [goal, setGoal] = useState("");
	const [preset, setPreset] = useState(45);
	const [custom, setCustom] = useState("");
	const minutes = custom ? Number(custom) : preset;
	const valid = minutes >= 5 && minutes <= 240;
	const ready = !!goal.trim() && valid && !busy;
	const range = t("自定义时长，5 到 240 分钟", "Custom duration, 5 to 240 minutes");
	const start = () => {
		if (ready) onStart(goal.trim(), minutes);
	};
	const onEnter = (event: KeyboardEvent<HTMLInputElement>) => {
		if (event.key === "Enter" && !event.nativeEvent.isComposing) {
			event.preventDefault();
			start();
		}
	};

	return (
		<div className="focus-setup">
			<label className="focus-goal">
				<PencilLine className="i s" aria-hidden />
				<input
					autoFocus={autoFocus}
					value={goal}
					aria-label={t("专注目标", "Focus goal")}
					placeholder={t("这次要完成什么？", "What are you focusing on?")}
					onChange={(e) => setGoal(e.target.value)}
					onKeyDown={onEnter}
				/>
			</label>
			<div className="card-segments focus-duration" role="group" aria-label={t("专注时长", "Focus duration")}>
				{PRESETS.map((m) => (
					<button
						key={m}
						type="button"
						aria-pressed={!custom && preset === m}
						onClick={() => { setPreset(m); setCustom(""); }}
					>
						{m}<span>{t(" 分钟", " min")}</span>
					</button>
				))}
				<input
					type="text"
					inputMode="numeric"
					aria-label={range}
					title={range}
					aria-invalid={!valid}
					placeholder={t("自定义", "Custom")}
					value={custom}
					onChange={(e) => {
						const value = e.target.value.trim();
						if (/^\d*$/.test(value)) setCustom(value);
					}}
					onKeyDown={onEnter}
					onFocus={(e) => e.target.select()}
				/>
			</div>
			<button type="button" className="btn primary focus-action" disabled={!ready} onClick={start}>
				{valid && <Play className="i s" fill="currentColor" aria-hidden />}
				{valid ? t("开始专注", "Start Focus") : t("请输入 5–240 分钟", "Enter 5–240 minutes")}
			</button>
		</div>
	);
}
