import { useMemo } from "react";
import { CanvasContext } from "../cards/context";
import { useBi } from "../hooks";
import { useShell } from "../shell/context";
import { Icon } from "../shell/Icon";
import { Composer } from "./Composer";
import { PhotopeaHost } from "./photopea";
import { ThreadLog } from "./ThreadLog";
import "./chat.css";

/** The conversation view of the new tab: header, the thread, and the docked composer. */
export function ChatView() {
	const shell = useShell();
	const t = useBi();
	const { thread, go } = shell;
	const canvas = useMemo(() => shell.canvas("thread"), [shell.canvas]);

	return (
		<CanvasContext.Provider value={canvas}>
			<main className="view v-chat">
				<div className="chat-head">
					<button
						type="button"
						className="chat-back"
						title={thread.busy ? t("返回首页（AI 会在后台继续，可从「历史对话」回来）", "Back to Home (AI continues in background)") : t("返回首页", "Back to Home")}
						aria-label={t("返回首页", "Back to Home")}
						onClick={() => go("home")}
					>
						<Icon name="left" size="s" />
					</button>
					<b className="grow ellipsis chat-title" title={thread.title}>
						{thread.title}
					</b>
					<button type="button" className="btn sm" onClick={thread.newConversation}>
						<Icon name="plus" size="s" />
						{t("新对话", "New Chat")}
					</button>
				</div>
				{/* The conversation scrolls here, below the header, so the header needs no background. */}
				<div className="chat-scroll">
					<div className="chat">
						{thread.messages.length === 0 && !thread.busy && (
							<div className="chat-empty">
								<h2>{t("新对话", "New Conversation")}</h2>
								<p className="meta">{t("问我任何事，或用 @ 指定网站工具、标签页、笔记；用 / 调出指令与技能。", "Ask anything, use @ to mention site tools, tabs, or notes, or / for commands & skills.")}</p>
							</div>
						)}
						<ThreadLog />
					</div>
				</div>
				<div className="dock">
					<Composer variant="chat" />
				</div>
				<PhotopeaHost />
			</main>
		</CanvasContext.Provider>
	);
}
