import type { RichCardSpec } from "./cardDsl";
import type { CardSpec } from "./cards";

// Domain records persisted in IndexedDB. Everything stays local; only the pieces an AI call needs
// are sent to the configured model provider.

export interface Note {
	id: string;
	kind: "clip" | "note";
	title: string;
	url?: string;
	content: string;
	summary?: string;
	tags: string[];
	related: string[];
	status: "pending" | "ready" | "error";
	error?: string;
	createdAt: number;
	/** Spaced-repetition schedule for the daily review. */
	review: { due: number; interval: number };
}

export interface Task {
	id: string;
	title: string;
	detail?: string;
	/** 1 = high, 2 = normal, 3 = low */
	priority: 1 | 2 | 3;
	estimateMin?: number;
	/** YYYY-MM-DD */
	due?: string;
	/** YYYY-MM-DD the task is planned for (today plan). */
	plannedFor?: string;
	done: boolean;
	doneAt?: number;
	createdAt: number;
}

export interface SavedTab {
	url: string;
	title: string;
	favIconUrl?: string;
}

export interface Workspace {
	id: string;
	name: string;
	summary?: string;
	tabs: SavedTab[];
	createdAt: number;
}

export interface BriefItem {
	title: string;
	url: string;
	source: string;
	reason: string;
}

export interface Brief {
	/** YYYY-MM-DD */
	id: string;
	createdAt: number;
	overview: string;
	items: BriefItem[];
}

export type WidgetSpec =
	| RichCardSpec
	| { type: "markdown"; text: string }
	| { type: "links"; links: { title: string; url: string }[] }
	| { type: "countdown"; target: string; label?: string }
	| { type: "clock"; timezones: string[] }
	| { type: "feed"; url: string; limit?: number }
	| { type: "json"; url: string; fields: { label: string; path: string; prefix?: string; suffix?: string }[]; refreshMinutes?: number }
	| { type: "prompt"; prompt: string; refreshHours?: number };

export interface Widget {
	id: string;
	title: string;
	spec: WidgetSpec;
	order: number;
	createdAt: number;
	/** Cached output for prompt widgets. */
	cache?: { at: number; text: string };
}

export interface Skill {
	id: string;
	/** Invoked as /name in the command palette. */
	name: string;
	description: string;
	instruction: string;
}

export interface Conversation {
	id: string;
	title: string;
	/** `title` was written by the model after the first answer; otherwise it is the first message, re-derived on save. */
	named?: boolean;
	/** Serialized pi AgentMessage[] */
	messages: unknown[];
	updatedAt: number;
}

/** A card on the home board. Pinned items show on the navigation page, the rest on the cards page. */
export interface BoardItem {
	id: string;
	card: CardSpec;
	/** Grid span: columns and rows. */
	cw: number;
	ch: number;
	pinned: boolean;
	/** Cell in the 常用卡片 grid (column, row from 0), kept where the user put it; unset = first free spot. */
	x?: number;
	y?: number;
	order: number;
	/** Background colour the user gave the card (hex), or "transparent" to hide the card container (frameless). */
	bg?: string;
	createdAt: number;
}

export interface FocusSession {
	id: string;
	goal: string;
	startedAt: number;
	endedAt: number;
	interruptions: number;
	visits: Record<string, number>;
	review?: string;
}

export interface FocusState {
	active: boolean;
	goal: string;
	startedAt: number;
	endsAt: number;
	interruptions: number;
	/** host -> visit count during the session */
	visits: Record<string, number>;
}

/** Messages exchanged between service worker, offscreen document and pages. */
export type WorkerJob =
	| { type: "enrich-note"; id: string }
	| { type: "build-brief"; force?: boolean }
	| { type: "focus-review"; id: string }
	| { type: "run-automation"; id: string };

export interface WorkerMessage {
	target: "offscreen";
	job: WorkerJob;
}
