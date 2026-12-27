import { Fragment, type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { hasPermission, hostOf, listTabs } from "../../shared/browser";
import { getAll, latest } from "../../shared/db";
import { searchNotes } from "../../shared/features/notes";
import { listSkills, skillPrompt } from "../../shared/features/skills";
import { loadNav, normalizeUrl, siteColor, siteLetter } from "../../shared/nav";
import { searchEngine, searchUrl } from "../../shared/search";
import { toolDisplay } from "../../shared/sitetools/i18n";
import type { SiteTool } from "../../shared/sitetools/types";
import type { Skill } from "../../shared/types";
import { useBi, useLocale, useLocalFolder, useSettings, useStoreQuery } from "../hooks";
import { useShell, type View } from "../shell/context";
import { Icon } from "../shell/Icon";
import type { Reference } from "../thread/session";
import { captureScreenshot, type PendingImage, readFile } from "./attachments";
import { COMMANDS } from "./commands";
import { ModelPicker } from "./ModelPicker";
import { isToolReference, noteReference, tabReference, toolReference, workspaceReference } from "./references";
import { SideQuick } from "./SideQuick";
import "./chat.css";

type Variant = "home" | "chat" | "side";

interface MenuItem {
	id: string;
	section: string;
	icon: ReactNode;
	title: ReactNode;
	hint?: ReactNode;
	kbd?: string;
	run: () => void;
}

const URL_LIKE = /^(https?:\/\/)?(localhost|[\w-]+(\.[\w-]+)+)(:\d+)?([/?#]\S*)?$/i;
const HISTORY_DAYS = 90;

const PLACEHOLDER_ZH: Record<Variant, string> = {
	home: "问点什么，或用 @ 引用…",
	chat: "继续对话，或用 @ 引用…",
	side: "询问此页…",
};

const PLACEHOLDER_EN: Record<Variant, string> = {
	home: "Ask anything, or type @ to mention…",
	chat: "Reply, or type @ to mention…",
	side: "Ask about this page…",
};

const PANELS: [string, string, View, string][] = [
	["知识库", "Knowledge", "knowledge", "book"],
	["工作区", "Workspaces", "workspaces", "briefcase"],
	["设置", "Settings", "settings", "settings"],
	["模型", "Models", "models", "sparkles"],
];

const iconTile = (content: ReactNode, background?: string) => (
	<span className={`dd-icon${background ? "" : " neutral"}`} style={background ? { background } : undefined}>
		{content}
	</span>
);

const toolTile = (t: SiteTool) => iconTile(t.icon, t.color);

async function focusTab(tabId: number, windowId: number) {
	await chrome.tabs.update(tabId, { active: true });
	await chrome.windows.update(windowId, { focused: true });
}

function ComposerActions({ children }: { children: ReactNode }) {
	const t = useBi();
	const [open, setOpen] = useState(false);
	const trigger = useRef<HTMLButtonElement>(null);
	const label = t("添加附件、引用或指令", "Add attachments, mentions or commands");

	return (
		<div
			className="omni-actions"
			onBlur={(e) => {
				if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
			}}
			onKeyDown={(e) => {
				if (!open) return;
				if (e.key === "Escape") {
					e.preventDefault();
					setOpen(false);
					trigger.current?.focus();
				} else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
					e.preventDefault();
					const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>(".action-list button")];
					const index = items.findIndex((button) => button === e.target);
					const next = e.key === "ArrowDown" ? index + 1 : index <= 0 ? items.length - 1 : index - 1;
					items[next % items.length]?.focus();
				}
			}}
		>
			<button ref={trigger} type="button" className="action-toggle" title={label} aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>
				<Icon name="plus" size="l" />
			</button>
			{open && (
				<div
					className="action-list"
					role="group"
					aria-label={label}
					onClick={(e) => {
						if (e.target instanceof Element && e.target.closest("button")) setOpen(false);
					}}
				>
					{children}
				</div>
			)}
		</div>
	);
}

export function Composer({ variant, leading }: { variant: Variant; leading?: ReactNode }) {
	const shell = useShell();
	const locale = useLocale();
	const t = useBi();
	const en = locale === "en";
	const { thread, references, setReferences, siteTools, enabledToolIds, go, toast, surface } = shell;
	const folder = useLocalFolder();
	const input = useRef<HTMLTextAreaElement>(null);
	const fileInput = useRef<HTMLInputElement>(null);
	const [text, setText] = useState("");
	const [mode, setMode] = useState<"ai" | "search">("ai");
	const settings = useSettings();
	const engine = searchEngine(settings, locale);
	const engineName = engine.name;
	const [focused, setFocused] = useState(false);
	const [dismissed, setDismissed] = useState(false);
	const [selected, setSelected] = useState(0);
	const [images, setImages] = useState<PendingImage[]>([]);
	const [skills, setSkills] = useState<Skill[]>([]);
	const [mentionItems, setMentionItems] = useState<MenuItem[]>([]);
	const [lookupItems, setLookupItems] = useState<MenuItem[]>([]);
	const lastConversation = useStoreQuery(["conversations"], () => latest("conversations", 1), []);
	const tools = useMemo(() => siteTools.filter((t) => enabledToolIds.has(t.id)), [siteTools, enabledToolIds]);
	// Async pickers add references after awaits; read the latest list, not the one they closed over.
	const refsRef = useRef(references);
	refsRef.current = references;
	const dropdownRef = useRef<HTMLDivElement>(null);
	/** Set by ↑/↓ so only keyboard moves scroll the menu (scrolling under a hovering pointer would chain). */
	const keyNav = useRef(false);
	// On the home page a message starts a new conversation, so a conversation still working elsewhere never makes it busy.
	const busy = thread.busy && variant !== "home";

	useEffect(() => void listSkills().then(setSkills), []);

	// "/" or Ctrl/⌘+K focuses the composer (Chrome keeps the omnibox focused on fresh new tabs);
	// "/" also starts a command, so the command menu opens right away.
	useEffect(() => {
		const onKey = (e: globalThis.KeyboardEvent) => {
			const inField = e.target instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable);
			if ((e.key === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !inField)) {
				e.preventDefault();
				if (e.key === "/") setText((t) => t || "/");
				input.current?.focus();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);

	// Older Chromium needs a fallback for field-sizing: content.
	useLayoutEffect(() => {
		const el = input.current;
		if (!el || CSS.supports("field-sizing", "content")) return;
		const resize = () => {
			el.style.height = "auto";
			if (el.value) el.style.height = `${el.scrollHeight}px`;
		};
		resize();
		let width = el.clientWidth;
		const observer = new ResizeObserver(() => {
			if (el.clientWidth === width) return;
			width = el.clientWidth;
			resize();
		});
		observer.observe(el);
		return () => observer.disconnect();
	}, [text]);

	useEffect(() => {
		setSelected(0);
		setDismissed(false);
	}, [text]);

	const focusInput = () => input.current?.focus();
	const addReferences = (refs: Reference[]) => {
		const current = refsRef.current;
		const next = [...current, ...refs.filter((r) => !current.some((c) => c.id === r.id))];
		refsRef.current = next;
		setReferences(next);
	};
	const mentionTool = (tool: SiteTool) => {
		addReferences([toolReference(tool)]);
		focusInput();
	};
	const openUrl = (url: string) => void (surface === "newtab" ? chrome.tabs.update({ url }) : chrome.tabs.create({ url }));
	const webSearch = (q: string) => {
		openUrl(searchUrl(q, settings));
		setText("");
	};
	/** Search-mode Enter: a URL opens, anything else goes to the search engine. */
	const openOrSearch = (q: string) => {
		const t = q.trim();
		if (!t) return;
		const url = URL_LIKE.test(t) ? normalizeUrl(t) : undefined;
		if (url) {
			openUrl(url);
			setText("");
		} else webSearch(t);
	};
	/**
	 * `extra`: context attached to this prompt only (a skill's instructions), shown as a chip, not in the bubble.
	 * While the AI works the message is a 插话; `followUp` (Alt+Enter) waits until the answer is done instead.
	 */
	const sendAI = (prompt: string, extra: Reference[] = [], followUp = false) => {
		if (!prompt.trim() && images.length === 0) return;
		const refs = [...references, ...extra];
		const fresh = variant === "home";
		if (images.length) {
			go("chat");
			void thread.send(
				prompt,
				refs,
				images.map(({ data, mimeType }) => ({ data, mimeType })),
				{ fresh, followUp },
			);
		} else shell.ask(prompt, refs, { fresh, followUp });
		setText("");
		setImages([]);
		setReferences([]);
	};
	/**
	 * One "/" entry, a built-in command or a user skill: the first pick completes "/名 " so details can follow; Enter
	 * again (or typed text) sends it to the AI with the instruction attached as a chip. A command that needs input
	 * waits for it.
	 */
	const slashEntry = (id: string, section: "指令" | "技能", entry: Pick<Skill, "name" | "instruction">, hint: string, arg?: string): MenuItem => {
		const secLabel = section === "指令" ? t("指令", "Commands") : t("技能", "Skills");
		return {
			id,
			section: secLabel,
			icon: iconTile(section === "指令" ? <b>/</b> : <Icon name="wand" size="s" />),
			title: <b>/{entry.name}</b>,
			hint: arg && !slashArg ? t(`${hint} · 后接${arg}`, `${hint} · + ${arg}`) : hint,
			run: () => {
				if (arg ? !slashArg : !slashArg && text !== `/${entry.name} `) {
					setText(`/${entry.name} `);
					focusInput();
				} else sendAI(`/${entry.name}${slashArg ? ` ${slashArg}` : ""}`, [{ id, label: `${secLabel} /${entry.name}`, context: skillPrompt(entry, slashArg) }]);
			},
		};
	};

	// "/" menu: built-in commands, the user's skills, panels.
	const slash = text.startsWith("/") ? text.slice(1) : undefined;
	const slashName = slash?.split(/\s+/)[0] ?? "";
	const slashArg = slash?.slice(slashName.length).trim() ?? "";
	const slashItems: MenuItem[] =
		slash === undefined
			? []
			: [
					...COMMANDS.filter((c) => c.name.startsWith(slashName)).map((c) => slashEntry(`cmd-${c.name}`, "指令", c, c.description, c.arg)),
					...skills.filter((s) => s.name.toLowerCase().startsWith(slashName.toLowerCase())).map((s) => slashEntry(`skill-${s.id}`, "技能", s, s.description)),
					...(surface === "newtab" ? PANELS : ([] as typeof PANELS))
						.filter(([zhName, enName]) => (en ? enName : zhName).toLowerCase().startsWith(slashName.toLowerCase()))
						.map(([zhName, enName, view, icon]) => ({
							id: `panel-${view}`,
							section: t("面板", "Panels"),
							icon: iconTile(<Icon name={icon} size="s" />),
							title: <b>/{en ? enName : zhName}</b>,
							hint: t("打开面板", "Open panel"),
							run: () => {
								setText("");
								go(view);
							},
						})),
				];

	// "@" menu: website tools, tabs, notes, workspaces.
	const atQuery = slash === undefined ? text.match(/(?:^|\s)@([^\s@]*)$/)?.[1] : undefined;
	useEffect(() => {
		if (atQuery === undefined) return setMentionItems([]);
		let alive = true;
		const q = atQuery.toLowerCase();
		const pick = (ref: Reference) => () => {
			addReferences([ref]);
			setText((s) => s.replace(/@[^\s@]*$/, ""));
			focusInput();
		};
		const toolItems: MenuItem[] = tools
			.filter((tool) => {
				if (!q) return true;
				const d = toolDisplay(tool, locale);
				return `${tool.site} ${tool.action} ${d.site} ${d.action} ${tool.domain}`.toLowerCase().includes(q);
			})
			.slice(0, 6)
			.map((tool) => {
				const d = toolDisplay(tool, locale);
				return { id: `tool-${tool.id}`, section: t("网站工具", "Site Tools"), icon: toolTile(tool), title: <b>{`${d.site} · ${d.action}`}</b>, hint: d.description, run: pick(toolReference(tool)) };
			});
		setMentionItems(toolItems);
		void (async () => {
			const [tabs, workspaces, notes] = await Promise.all([listTabs(), getAll("workspaces"), q ? searchNotes(q, 4) : Promise.resolve([])]);
			if (!alive) return;
			setMentionItems([
				...toolItems,
				...tabs
					.filter((tab) => !q || tab.title.toLowerCase().includes(q) || tab.url.toLowerCase().includes(q))
					.slice(0, 6)
					.map((tab) => ({ id: `tab-${tab.id}`, section: t("标签页", "Open Tabs"), icon: iconTile(<Icon name="globe" size="s" />), title: tab.title || tab.url, hint: hostOf(tab.url), run: pick(tabReference(tab)) })),
				...notes.map((n) => ({ id: `note-${n.id}`, section: t("笔记", "Notes"), icon: iconTile(<Icon name="book" size="s" />), title: n.title, hint: n.summary, run: pick(noteReference(n)) })),
				...workspaces
					.filter((w) => !q || w.name.toLowerCase().includes(q))
					.slice(0, 3)
					.map((w) => ({ id: `ws-${w.id}`, section: t("工作区", "Workspaces"), icon: iconTile(<Icon name="briefcase" size="s" />), title: w.name, hint: t(`${w.tabs.length} 个标签`, `${w.tabs.length} tabs`), run: pick(workspaceReference(w)) })),
			]);
		})();
		return () => {
			alive = false;
		};
		// Pickers read refsRef, so only the query and the tool list re-run this.
	}, [atQuery, tools, locale]);

	// Typing dropdown (home): ask AI, matching website tools, web search and matching tabs/sites/history.
	const query = text.trim();
	const typingOpen = variant === "home" && mode === "ai" && focused && !!query && slash === undefined && atQuery === undefined && !dismissed;
	const lowerQuery = query.toLowerCase();
	const matchedTools = typingOpen
		? tools
				.filter((tool) => {
					const d = toolDisplay(tool, locale);
					const site = d.site.toLowerCase();
					return lowerQuery.includes(site) || (lowerQuery.length >= 2 && (site.includes(lowerQuery) || tool.domain.includes(lowerQuery)));
				})
				.slice(0, 3)
		: [];
	useEffect(() => {
		if (!typingOpen) return setLookupItems([]);
		let alive = true;
		const q = query.toLowerCase();
		const timer = setTimeout(async () => {
			const [tabs, history, groups] = await Promise.all([
				listTabs(),
				hasPermission("history").then((ok): Promise<chrome.history.HistoryItem[]> | chrome.history.HistoryItem[] =>
					ok ? chrome.history.search({ text: query, maxResults: 4, startTime: Date.now() - HISTORY_DAYS * 86400_000 }) : [],
				),
				loadNav(),
			]);
			if (!alive) return;
			const match = (title: string, url: string) => title.toLowerCase().includes(q) || url.toLowerCase().includes(q);
			const seen = new Set<string>();
			const fresh = (url: string) => !seen.has(url) && !!seen.add(url);
			const navSec = t("搜索与导航", "Search & Navigate");
			const tabItems = tabs
				.filter((tab) => match(tab.title, tab.url) && fresh(tab.url))
				.slice(0, 3)
				.map((tab) => ({ id: `open-tab-${tab.id}`, section: navSec, icon: iconTile(<Icon name="layers" size="s" />), title: tab.title || tab.url, hint: t(`切换到标签页 · ${hostOf(tab.url)}`, `Switch to tab · ${hostOf(tab.url)}`), run: () => void focusTab(tab.id, tab.windowId) }));
			const siteItems = groups
				.flatMap((g) => g.sites)
				.filter((s) => match(s.title, s.url) && fresh(s.url))
				.slice(0, 2)
				.map((s) => ({ id: `site-${s.id}`, section: navSec, icon: iconTile(siteLetter(s.title, s.url), siteColor(s.url)), title: t(`打开 ${hostOf(s.url) || s.title}`, `Open ${hostOf(s.url) || s.title}`), hint: t(`${s.title} · 常用网站`, `${s.title} · Saved site`), run: () => openUrl(s.url) }));
			const historyItems = history
				.filter((h) => h.url && fresh(h.url))
				.slice(0, 3)
				.map((h) => ({
					id: `history-${h.id}`,
					section: navSec,
					icon: iconTile(<Icon name="history" size="s" />),
					title: h.title || h.url,
					hint: `${hostOf(h.url ?? "")} · ${h.lastVisitTime ? new Date(h.lastVisitTime).toLocaleDateString(locale) : ""}${en ? "" : " 访问"}`,
					run: () => openUrl(h.url!),
				}));
			setLookupItems([...tabItems, ...siteItems, ...historyItems]);
		}, 150);
		return () => {
			alive = false;
			clearTimeout(timer);
		};
	}, [typingOpen, query, locale]);

	const typingItems: MenuItem[] = typingOpen
		? [
				{
					id: "ask",
					section: "AI",
					icon: iconTile(<Icon name="sparkles" size="s" />, "linear-gradient(135deg,#6a5cf6,#8c5cf6)"),
					title: (
						<>
							{t("问 AI：", "Ask AI: ")}<b>{query}</b>
						</>
					),
					kbd: "Enter",
					run: () => sendAI(text),
				},
				...matchedTools.map((tool, i) => {
					const d = toolDisplay(tool, locale);
					return {
						id: `tool-${tool.id}`,
						section: t("网站工具", "Site Tools"),
						icon: toolTile(tool),
						title: <b>{`${d.site} · ${d.action}`}</b>,
						hint: d.description,
						kbd: i === 0 ? "Tab" : undefined,
						run: () => mentionTool(tool),
					};
				}),
				...(URL_LIKE.test(query)
					? [{ id: "open-url", section: t("搜索与导航", "Search & Navigate"), icon: iconTile(<Icon name="globe" size="s" />), title: <>{t("打开 ", "Open ")}{query}</>, run: () => openOrSearch(query) }]
					: []),
				{ id: "web-search", section: t("搜索与导航", "Search & Navigate"), icon: iconTile(<Icon name="search" size="s" />), title: t(`用 ${engineName} 搜索「${query}」`, `Search ${engineName} for "${query}"`), kbd: "Shift Enter", run: () => webSearch(query) },
				...lookupItems,
			]
		: [];

	const menu = slash !== undefined ? slashItems : atQuery !== undefined ? mentionItems : typingItems;
	const current = Math.min(selected, Math.max(menu.length - 1, 0));
	// Keep the item picked with ↑/↓ in view, with its section title when it is the first of a section.
	useLayoutEffect(() => {
		const list = dropdownRef.current;
		if (!keyNav.current || !list) return;
		keyNav.current = false;
		const item = list.querySelector<HTMLElement>(".dd-item.sel");
		if (!item) return;
		const head = item.previousElementSibling as HTMLElement | null;
		const first = head?.classList.contains("dd-sec") ? head : item;
		// The list's own top padding counts too when the pick is at the very start.
		const top = first === list.firstElementChild ? 0 : first.offsetTop;
		const bottom = item.offsetTop + item.offsetHeight;
		if (top < list.scrollTop) list.scrollTop = top;
		else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
	}, [current]);
	const steering = busy && mode === "ai";

	const submit = () => {
		if ((slash !== undefined || atQuery !== undefined || typingOpen) && menu.length) return menu[current].run();
		if (mode === "search") return openOrSearch(text);
		sendAI(text);
	};

	const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
		if (e.nativeEvent.isComposing || e.keyCode === 229) return;
		if (menu.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
			e.preventDefault();
			keyNav.current = true;
			setSelected(e.key === "ArrowDown" ? Math.min(current + 1, menu.length - 1) : Math.max(current - 1, 0));
		} else if (e.key === "ArrowUp" && !text && thread.queued.length) {
			// ↑ in an empty composer takes the last queued message back to edit it.
			e.preventDefault();
			const last = thread.queued[thread.queued.length - 1];
			thread.unqueue(last.id);
			setText(last.text);
		} else if (e.key === "Escape" && menu.length) {
			e.preventDefault();
			if (slash !== undefined) setText("");
			else if (atQuery !== undefined) setText((t) => t.replace(/@[^\s@]*$/, ""));
			else setDismissed(true);
		} else if (e.key === "Escape") {
			// Escape inside the composer only leaves the input; a second Escape (outside) closes the view.
			e.preventDefault();
			e.currentTarget.blur();
		} else if (e.key === "Tab" && typingOpen && matchedTools.length) {
			e.preventDefault();
			mentionTool(matchedTools.find((t) => `tool-${t.id}` === menu[current]?.id) ?? matchedTools[0]);
		} else if (e.key === "Enter" && e.shiftKey && typingOpen) {
			e.preventDefault();
			webSearch(query);
		} else if (e.key === "Enter" && e.altKey && steering) {
			e.preventDefault();
			sendAI(text, [], true);
		} else if (e.key === "Enter" && !e.shiftKey) {
			e.preventDefault();
			submit();
		}
	};

	const attachScreenshot = async () => {
		try {
			const img = await captureScreenshot({ preferCurrentTab: variant === "side" });
			if (!img) return;
			setImages((list) => [...list, img]);
			setMode("ai");
			focusInput();
		} catch (err) {
			toast(`截图失败：${(err as Error).message}`);
		}
	};

	const addFiles = async (files: File[]) => {
		const refs: Reference[] = [];
		for (const file of files) {
			try {
				const result = await readFile(file);
				if ("image" in result) setImages((list) => [...list, result.image]);
				else refs.push(result.reference);
			} catch (err) {
				toast((err as Error).message);
			}
		}
		if (refs.length) addReferences(refs);
		focusInput();
	};

	const chips: { key: string; icon: ReactNode; label: string; run: () => void }[] = [];
	if (variant === "home") {
		const exampleTool = tools.find((tool) => toolDisplay(tool, locale).example);
		if (exampleTool) {
			const disp = toolDisplay(exampleTool, locale);
			chips.push({
				key: "tool",
				icon: (
					<span className="zap">
						<Icon name="zap" size="s" filled />
					</span>
				),
				label: disp.example.includes(disp.site) ? disp.example : `@${disp.site} ${disp.example}`,
				run: () => {
					mentionTool(exampleTool);
					setText(disp.example);
				},
			});
		}
		const conv = lastConversation[0];
		if (conv)
			chips.push({
				key: "conversation",
				icon: <Icon name="msg" size="s" />,
				label: t(`继续「${conv.title}」`, `Resume "${conv.title}"`),
				run: async () => {
					if (thread.conversationId !== conv.id) await thread.openConversation(conv.id);
					go("chat");
				},
			});
		const planPrompt = t("帮我排今天的计划", "Plan my day");
		chips.push({ key: "plan", icon: <Icon name="listchecks" size="s" />, label: planPrompt, run: () => shell.ask(planPrompt, undefined, { fresh: true }) });
	}

	const canSend = !!query || images.length > 0;
	const sendButton =
		busy && !canSend ? (
			<button
				type="button"
				className="send"
				title={t("停止生成", "Stop generating")}
				aria-label={t("停止", "Stop")}
				onClick={() => {
					// Messages still waiting for the AI come back into the composer instead of being lost.
					const dropped = thread.abort();
					if (dropped.length) setText(dropped.join("\n"));
				}}
			>
				<Icon name="stop" size={variant === "side" ? "s" : "l"} filled />
			</button>
		) : (
			<button
				type="button"
				className="send"
				title={mode === "search" ? t("搜索（Enter）", "Search (Enter)") : steering ? t("插话（Enter）· Alt+Enter 等它答完再发", "Steer (Enter) · Alt+Enter to queue") : t("发送（Enter）", "Send (Enter)")}
				aria-label={mode === "search" ? t("搜索", "Search") : steering ? t("插话", "Steer") : t("发送", "Send")}
				disabled={!canSend}
				onClick={submit}
			>
				<Icon name={mode === "search" ? "search" : "up"} size={variant === "side" ? "s" : "l"} />
			</button>
		);

	const attachRow = (references.length > 0 || images.length > 0) && (
		<div className="omni-attach">
			{references.map((r) => (
				<span key={r.id} className="mention ref-chip" title={r.context.slice(0, 200)}>
					<Icon name={isToolReference(r) ? "zap" : "at"} size="s" filled={isToolReference(r)} />
					<span className="ellipsis">{r.label}</span>
					<button type="button" aria-label={t("移除引用", "Remove reference")} onClick={() => setReferences(references.filter((x) => x.id !== r.id))}>
						<Icon name="x" size="s" />
					</button>
				</span>
			))}
			{images.map((img) => (
				<span key={img.id} className="att-chip">
					<img src={img.url} alt="" />
					<span className="ellipsis">{img.name}</span>
					<button type="button" aria-label={t("移除图片", "Remove image")} onClick={() => setImages(images.filter((x) => x.id !== img.id))}>
						<Icon name="x" size="s" />
					</button>
				</span>
			))}
		</div>
	);

	const dropdown = focused && menu.length > 0 && (slash !== undefined || atQuery !== undefined || typingOpen) && (
		<div className="dropdown" role="listbox" ref={dropdownRef}>
			{menu.map((item, i) => (
				<Fragment key={item.id}>
					{(i === 0 || menu[i - 1].section !== item.section) && <div className="dd-sec">{item.section}</div>}
					<div
						role="option"
						aria-selected={i === current}
						className={`dd-item${i === current ? " sel" : ""}`}
						onMouseEnter={() => setSelected(i)}
						onMouseDown={(e) => e.preventDefault()}
						onClick={item.run}
					>
						{item.icon}
						<div className="grow dd-main">
							<div className="ellipsis">{item.title}</div>
							{item.hint && <div className="meta ellipsis">{item.hint}</div>}
						</div>
						{item.kbd && <span className="k">{item.kbd}</span>}
					</div>
				</Fragment>
			))}
		</div>
	);

	const placeholders = en ? PLACEHOLDER_EN : PLACEHOLDER_ZH;
	const textarea = (
		<textarea
			ref={input}
			value={text}
			rows={1}
			autoFocus
			aria-label={mode === "search" ? t("搜索或输入网址", "Search or enter URL") : t("输入消息", "Message")}
			title={steering ? t("Enter 插话，Alt+Enter 排队发送", "Enter to steer, Alt+Enter to queue") : undefined}
			placeholder={
				mode === "search"
					? t(`用 ${engineName} 搜索，或输入网址`, `Search ${engineName}, or enter a URL`)
					: steering
						? t("插话，或按 Alt+Enter 排队发送…", "Steer, or Alt+Enter to queue…")
						: placeholders[variant]
			}
			onChange={(e) => setText(e.target.value)}
			onFocus={() => setFocused(true)}
			onBlur={() => setFocused(false)}
			onKeyDown={onKeyDown}
		/>
	);

	const actions = (
		<ComposerActions>
			<button type="button" onClick={() => fileInput.current?.click()}>
				<Icon name="file" />
				{t("添加图片或文件", "Add image or file")}
			</button>
			<button
				type="button"
				title={variant === "side" ? t("截取当前网页，无权限时将请求授权", "Capture the current page") : t("选择标签页、窗口或屏幕", "Choose a tab, window or screen")}
				onClick={() => void attachScreenshot()}
			>
				<Icon name="camera" />
				{t("截图提问", "Capture screenshot")}
			</button>
			<button
				type="button"
				title={t("网站工具、标签页、笔记或工作区", "Site tools, tabs, notes or workspaces")}
				onClick={() => {
					setText((s) => `${s}${s && !s.endsWith(" ") ? " " : ""}@`);
					focusInput();
				}}
			>
				<Icon name="at" />
				{t("引用工具或内容", "Mention tools or content")}
				<kbd>@</kbd>
			</button>
			<button
				type="button"
				onClick={() => {
					setText("/");
					focusInput();
				}}
			>
				<Icon name="wand" />
				{t("指令与技能", "Commands & skills")}
				<kbd>/</kbd>
			</button>
			{variant !== "side" && (
				<>
					<hr />
					<button type="button" onClick={() => go("tools")}>
						<Icon name="zap" />
						{t(`${tools.length} 个网站工具`, `${tools.length} site tools`)}
					</button>
					{folder && (
						<button
							type="button"
							title={t(
								`本地文件夹「${folder.name}」：AI 可以搜索和读取其中的文本文件，生成的文件${folder.writable ? "会存进这里" : "保存前会请你授权"}`,
								`Local folder "${folder.name}": AI can search & read text files${folder.writable ? " and save outputs here" : ""}`,
							)}
							onClick={() => go("knowledge")}
						>
							<Icon name="folder" />
							<span className="ellipsis">{folder.name}</span>
						</button>
					)}
					{variant === "chat" && (
						<div className="meta">{t("AI 可在专用标签页中打开网页、点击和输入", "AI can browse, click, and type in dedicated tabs")}</div>
					)}
				</>
			)}
		</ComposerActions>
	);

	const fileField = (
		<input
			ref={fileInput}
			type="file"
			multiple
			hidden
			accept="image/*,text/*,.md,.markdown,.json,.csv,.tsv,.xml,.yaml,.yml,.log"
			onChange={(e) => {
				const files = [...(e.target.files ?? [])];
				e.target.value = "";
				void addFiles(files);
			}}
		/>
	);

	const composer = (
		<div className={variant === "side" ? "side-box" : "omni-box"}>
			<div className="omni">
				{attachRow}
				<div className="omni-bar">
					{actions}
					{textarea}
					{variant !== "side" && (
						<button
							type="button"
							className="mode"
							aria-label={mode === "ai" ? t("AI 模式，切换到网页搜索", "AI mode, switch to web search") : t("搜索模式，切换到 AI", "Search mode, switch to AI")}
							title={mode === "ai" ? t("切换到网页搜索", "Switch to web search") : t("切换到 AI", "Switch to AI")}
							onClick={() => {
								setMode(mode === "ai" ? "search" : "ai");
								focusInput();
							}}
						>
							<Icon name={mode === "ai" ? "sparkles" : "search"} />
							<span>{mode === "ai" ? "AI" : t("搜索", "Search")}</span>
						</button>
					)}
					{mode === "ai" && <ModelPicker />}
					{sendButton}
				</div>
			</div>
			{dropdown}
			{fileField}
		</div>
	);

	if (variant === "side") {
		return (
			<div className="side-dock">
				<SideQuick onScreenshot={attachScreenshot} />
				{composer}
			</div>
		);
	}

	return (
		<div className={`omni-wrap omni-${variant}`}>
			{variant === "home" && (
				<div className="omni-row">
					{leading}
					<div className={`omni-hints${text ? " typing" : ""}`}>
						{chips.map((c) => (
							<button type="button" key={c.key} className="chip" title={c.label} aria-label={c.label} onClick={c.run}>
								{c.icon}
								<span className="ellipsis">{c.label}</span>
							</button>
						))}
					</div>
				</div>
			)}
			{composer}
		</div>
	);
}
