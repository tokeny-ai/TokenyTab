import { createContext, useContext } from "react";
import type { Appearance } from "../../shared/appearance";
import type { SiteTool } from "../../shared/sitetools/types";
import type { Canvas } from "../cards/context";
import type { Reference } from "../thread/session";
import type { Thread } from "../thread/useThread";

/**
 * What the new tab shows. "home" is the two-page home (导航 | 卡片); every other view is an overlay
 * on top of it, except "chat", which replaces it.
 */
/** The page the overlays sit on: the two-page home, or an open conversation. */
export type Screen = "home" | "chat";

export type View =
	| "home"
	| "chat"
	| "customize"
	| "appearance"
	| "tools"
	| "addtool"
	| "tabs"
	| "focus"
	| "models"
	| "settings"
	| "knowledge"
	| "workspaces";

export type Surface = "newtab" | "sidepanel";

/** A button inside the toast (e.g. 撤销); the toast stays up longer while it has one. */
export interface ToastAction {
	label: string;
	run: () => void;
}

export interface Shell {
	surface: Surface;
	view: View;
	go: (view: View) => void;
	/** The page under the overlays: "chat" while a conversation is open, else the home page. */
	screen: Screen;
	/** Close the open overlay and return to `screen`. */
	back: () => void;
	/** Home page: 0 = 导航 (sites + pinned cards), 1 = 卡片 (all cards). */
	page: 0 | 1;
	setPage: (page: 0 | 1) => void;
	toast: (text: string, action?: ToastAction) => void;
	/** The single conversation shared by the home composer, the chat view and thread cards. */
	thread: Thread;
	/** Send a prompt to the agent and switch to the chat view. */
	ask: (text: string, references?: Reference[], options?: { fresh?: boolean; followUp?: boolean }) => void;
	/** Context items attached to the next prompt (@-mentions, cards quoted from the board). */
	references: Reference[];
	setReferences: (refs: Reference[]) => void;
	/** Card actions for the given placement (board cards toast; thread cards post events). */
	canvas: (placement: Canvas["placement"]) => Canvas;
	appearance: Appearance;
	/** All website tools (catalog + custom) and the ids the user enabled for the agent. */
	siteTools: SiteTool[];
	enabledToolIds: ReadonlySet<string>;
	/** Draft shown by the add-tool modal; set by editTool. */
	toolDraft?: SiteTool;
	/** Open the add-tool modal, optionally prefilled (e.g. from the current page or an existing tool). */
	editTool: (draft?: SiteTool) => void;
}

export const ShellContext = createContext<Shell | null>(null);

export function useShell(): Shell {
	const shell = useContext(ShellContext);
	if (!shell) throw new Error("ShellContext missing");
	return shell;
}
