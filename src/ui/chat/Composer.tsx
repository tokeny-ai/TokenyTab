import { Fragment, type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { hasPermission, hostOf, listTabs } from "../../shared/browser";
import { getAll, latest } from "../../shared/db";
import { searchNotes } from "../../shared/features/notes";
import { listSkills, skillPrompt } from "../../shared/features/skills";
import { loadNav, normalizeUrl, siteColor, siteLetter } from "../../shared/nav";
import { searchEngine, searchUrl } from "../../shared/search";
import type { SiteTool } from "../../shared/sitetools/types";
import type { Skill } from "../../shared/types";
import { useLocalFolder, useSettings, useStoreQuery } from "../hooks";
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

const PLACEHOLDER: Record<Variant, string> = {
	home: "问 AI 任何事，或 @ 一个网站让它去办…",
	chat: "继续对话… 用 @ 指定网站工具、标签页或笔记",
	side: "关于这个页面…   / 指令 · @ 引用",
};

const PANELS: [string, View, string][] = [
	["知识库", "knowledge", "book"],
	["工作区", "workspaces", "briefcase"],
	["设置", "settings", "settings"],
	["模型", "models", "sparkles"],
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

/** The AI composer (`.omni-wrap` for home/chat, `.panel .composer` in the side panel). */
export function Composer({ variant, leading }: { variant: Variant; leading?: ReactNode }) {
	const shell = useShell();
	const { thread, references, setReferences, siteTools, enabledToolIds, go, toast, surface } = shell;
	const folder = useLocalFolder();
	const input = useRef<HTMLTextAreaElement>(null);
	const fileInput = useRef<HTMLInputElement>(null);
	const [text, setText] = useState("");
	const [mode, setMode] = useState<"ai" | "search">("ai");
	const settings = useSettings();
	const engine = searchEngine(settings);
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
	const box = useRef<HTMLDivElement>(null);
	const dropdownRef = useRef<HTMLDivElement>(null);
	/** Set by ↑/↓ so only keyboard moves scroll the menu (scrolling under a hovering pointer would chain). */
	const keyNav = useRef(false);
	// The composer's light is still at rest and flows when something is happening: slowly on focus, faster while typing,
	// fastest while the AI works. Speed changes go through playbackRate so the ring never jumps.
	// On the home page a message starts a new conversation, so a conversation still working elsewhere never makes it busy.
	const busy = thread.busy && variant !== "home";
	const flow = busy ? "busy" : focused ? (text ? "typing" : "focus") : "idle";
	useEffect(() => {
		const rate = { idle: 0, focus: 0.35, typing: 0.7, busy: 2.2 }[flow];
		for (const a of box.current?.getAnimations({ subtree: true }) ?? []) {
			if (!(a instanceof CSSAnimation) || a.animationName !== "omni-flow") continue;
			// At rest the ring holds its current angle without repainting every frame.
			if (rate === 0) a.pause();
			else {
				a.updatePlaybackRate(rate);
				if (a.playState === "paused") a.play();
			}
		}
	}, [flow]);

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

	// Autosize
	useEffect(() => {
		const el = input.current;
		if (!el) return;
		el.style.height = "auto";
		el.style.height = `${Math.min(el.scrollHeight, variant === "side" ? 160 : 240)}px`;
	}, [text, variant]);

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
	const slashEntry = (id: string, section: "指令" | "技能", entry: Pick<Skill, "name" | "instruction">, hint: string, arg?: string): MenuItem => ({
		id,
		section,
		icon: iconTile(section === "指令" ? <b>/</b> : <Icon name="wand" size="s" />),
		title: <b>/{entry.name}</b>,
		hint: arg && !slashArg ? `${hint} · 后接${arg}` : hint,
		run: () => {
			if (arg ? !slashArg : !slashArg && text !== `/${entry.name} `) {
				setText(`/${entry.name} `);
				focusInput();
			} else sendAI(`/${entry.name}${slashArg ? ` ${slashArg}` : ""}`, [{ id, label: `${section} /${entry.name}`, context: skillPrompt(entry, slashArg) }]);
		},
	});

	// "/" menu: built-in commands, the user's skills, panels.
	const slash = text.startsWith("/") ? text.slice(1) : undefined;
	const slashName = slash?.split(/\s+/)[0] ?? "";
	const slashArg = slash?.slice(slashName.length).trim() ?? "";
	const slashItems: MenuItem[] =
		slash === undefined
			? []
			: [
					...COMMANDS.filter((c) => c.name.startsWith(slashName)).map((c) => slashEntry(`cmd-${c.name}`, "指令", c, c.description, c.arg)),
					...skills.filter((s) => s.name.startsWith(slashName)).map((s) => slashEntry(`skill-${s.id}`, "技能", s, s.description)),
					...(surface === "newtab" ? PANELS : ([] as typeof PANELS))
						.filter(([name]) => name.startsWith(slashName))
						.map(([name, view, icon]) => ({
							id: `panel-${view}`,
							section: "面板",
							icon: iconTile(<Icon name={icon} size="s" />),
							title: <b>/{name}</b>,
							hint: "打开面板",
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
			setText((t) => t.replace(/@[^\s@]*$/, ""));
			focusInput();
		};
		const toolItems: MenuItem[] = tools
			.filter((t) => !q || `${t.site} ${t.action} ${t.domain}`.toLowerCase().includes(q))
			.slice(0, 6)
			.map((t) => ({ id: `tool-${t.id}`, section: "网站工具", icon: toolTile(t), title: <b>{`${t.site} · ${t.action}`}</b>, hint: t.description, run: pick(toolReference(t)) }));
		setMentionItems(toolItems);
		void (async () => {
			const [tabs, workspaces, notes] = await Promise.all([listTabs(), getAll("workspaces"), q ? searchNotes(q, 4) : Promise.resolve([])]);
			if (!alive) return;
			setMentionItems([
				...toolItems,
				...tabs
					.filter((t) => !q || t.title.toLowerCase().includes(q) || t.url.toLowerCase().includes(q))
					.slice(0, 6)
					.map((t) => ({ id: `tab-${t.id}`, section: "标签页", icon: iconTile(<Icon name="globe" size="s" />), title: t.title || t.url, hint: hostOf(t.url), run: pick(tabReference(t)) })),
				...notes.map((n) => ({ id: `note-${n.id}`, section: "笔记", icon: iconTile(<Icon name="book" size="s" />), title: n.title, hint: n.summary, run: pick(noteReference(n)) })),
				...workspaces
					.filter((w) => !q || w.name.toLowerCase().includes(q))
					.slice(0, 3)
					.map((w) => ({ id: `ws-${w.id}`, section: "工作区", icon: iconTile(<Icon name="briefcase" size="s" />), title: w.name, hint: `${w.tabs.length} 个标签`, run: pick(workspaceReference(w)) })),
			]);
		})();
		return () => {
			alive = false;
		};
		// Pickers read refsRef, so only the query and the tool list re-run this.
	}, [atQuery, tools]);

	// Typing dropdown (home): ask AI, matching website tools, web search and matching tabs/sites/history.
	const query = text.trim();
	const typingOpen = variant === "home" && mode === "ai" && focused && !!query && slash === undefined && atQuery === undefined && !dismissed;
	const lowerQuery = query.toLowerCase();
	const matchedTools = typingOpen
		? tools
				.filter((t) => {
					const site = t.site.toLowerCase();
					return lowerQuery.includes(site) || (lowerQuery.length >= 2 && (site.includes(lowerQuery) || t.domain.includes(lowerQuery)));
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
			const tabItems = tabs
				.filter((t) => match(t.title, t.url) && fresh(t.url))
				.slice(0, 3)
				.map((t) => ({ id: `open-tab-${t.id}`, section: "搜索与导航", icon: iconTile(<Icon name="layers" size="s" />), title: t.title || t.url, hint: `切换到标签页 · ${hostOf(t.url)}`, run: () => void focusTab(t.id, t.windowId) }));
			const siteItems = groups
				.flatMap((g) => g.sites)
				.filter((s) => match(s.title, s.url) && fresh(s.url))
				.slice(0, 2)
				.map((s) => ({ id: `site-${s.id}`, section: "搜索与导航", icon: iconTile(siteLetter(s.title, s.url), siteColor(s.url)), title: `打开 ${hostOf(s.url) || s.title}`, hint: `${s.title} · 常用网站`, run: () => openUrl(s.url) }));
			const historyItems = history
				.filter((h) => h.url && fresh(h.url))
				.slice(0, 3)
				.map((h) => ({
					id: `history-${h.id}`,
					section: "搜索与导航",
					icon: iconTile(<Icon name="history" size="s" />),
					title: h.title || h.url,
					hint: `${hostOf(h.url ?? "")} · ${h.lastVisitTime ? new Date(h.lastVisitTime).toLocaleDateString("zh-CN") : ""} 访问`,
					run: () => openUrl(h.url!),
				}));
			setLookupItems([...tabItems, ...siteItems, ...historyItems]);
		}, 150);
		return () => {
			alive = false;
			clearTimeout(timer);
		};
	}, [typingOpen, query]);

	const typingItems: MenuItem[] = typingOpen
		? [
				{
					id: "ask",
					section: "AI",
					icon: iconTile(<Icon name="sparkles" size="s" />, "linear-gradient(135deg,#6a5cf6,#8c5cf6)"),
					title: (
						<>
							问 AI：<b>{query}</b>
						</>
					),
					kbd: "Enter",
					run: () => sendAI(text),
				},
				...matchedTools.map((t, i) => ({
					id: `tool-${t.id}`,
					section: "网站工具",
					icon: toolTile(t),
					title: <b>{`${t.site} · ${t.action}`}</b>,
					hint: t.description,
					kbd: i === 0 ? "Tab" : undefined,
					run: () => mentionTool(t),
				})),
				...(URL_LIKE.test(query)
					? [{ id: "open-url", section: "搜索与导航", icon: iconTile(<Icon name="globe" size="s" />), title: <>打开 {query}</>, run: () => openOrSearch(query) }]
					: []),
				{ id: "web-search", section: "搜索与导航", icon: iconTile(<Icon name="search" size="s" />), title: `用 ${engine.name} 搜索「${query}」`, kbd: "Shift Enter", run: () => webSearch(query) },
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
		const exampleTool = tools.find((t) => t.example);
		if (exampleTool)
			chips.push({
				key: "tool",
				icon: (
					<span className="zap">
						<Icon name="zap" size="s" filled />
					</span>
				),
				label: `@${exampleTool.site} ${exampleTool.example}`,
				run: () => {
					mentionTool(exampleTool);
					setText(exampleTool.example);
				},
			});
		const conv = lastConversation[0];
		if (conv)
			chips.push({
				key: "conversation",
				icon: <Icon name="msg" size="s" />,
				label: `继续「${conv.title}」`,
				run: async () => {
					if (thread.conversationId !== conv.id) await thread.openConversation(conv.id);
					go("chat");
				},
			});
		chips.push({ key: "plan", icon: <Icon name="listchecks" size="s" />, label: "帮我排今天的计划", run: () => shell.ask("帮我排今天的计划", undefined, { fresh: true }) });
	}

	const canSend = !!query || images.length > 0;
	const sendButton =
		busy && !canSend ? (
			<button
				type="button"
				className={`send${variant === "side" ? " sm" : " big"}`}
				title="停止生成"
				aria-label="停止"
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
				className={`send${variant === "side" ? " sm" : " big"}`}
				title={mode === "search" ? "搜索（Enter）" : steering ? "插话（Enter）· Alt+Enter 等它答完再发" : "发送（Enter）"}
				aria-label={steering ? "插话" : "发送"}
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
					<button type="button" aria-label="移除引用" onClick={() => setReferences(references.filter((x) => x.id !== r.id))}>
						<Icon name="x" size="s" />
					</button>
				</span>
			))}
			{images.map((img) => (
				<span key={img.id} className="att-chip">
					<img src={img.url} alt="" />
					<span className="ellipsis">{img.name}</span>
					<button type="button" aria-label="移除图片" onClick={() => setImages(images.filter((x) => x.id !== img.id))}>
						<Icon name="x" size="s" />
					</button>
				</span>
			))}
		</div>
	);

	const dropdown = menu.length > 0 && (slash !== undefined || atQuery !== undefined || typingOpen) && (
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

	const textarea = (
		<textarea
			ref={input}
			value={text}
			rows={variant === "side" ? 1 : 2}
			autoFocus
			placeholder={mode === "search" ? `用 ${engine.name} 搜索，或输入网址` : steering ? "插话：AI 做完当前这一步就会看到 · Alt+Enter 等它答完再发" : PLACEHOLDER[variant]}
			onChange={(e) => setText(e.target.value)}
			onFocus={() => setFocused(true)}
			onBlur={() => setFocused(false)}
			onKeyDown={onKeyDown}
		/>
	);

	const toolButtons = (
		<>
			<button
				type="button"
				className="tb"
				title="@ 网站工具 / 标签页 / 笔记 / 工作区"
				onClick={() => {
					setText((t) => `${t}${t && !t.endsWith(" ") ? " " : ""}@`);
					focusInput();
				}}
			>
				<Icon name="at" size="s" />
				{variant !== "side" && "网站 / 标签"}
			</button>
			<button
				type="button"
				className="tb"
				title={variant === "side" ? "截图提问（当前网页，无权限时将请求授权）" : "截图提问（选择标签页、窗口或屏幕）"}
				onClick={() => void attachScreenshot()}
			>
				<Icon name="camera" size="s" />
				{variant !== "side" && "截图"}
			</button>
			<button type="button" className="tb" title="添加图片或文本文件" onClick={() => fileInput.current?.click()}>
				<Icon name="file" size="s" />
				{variant !== "side" && "文件"}
			</button>
			<button
				type="button"
				className="tb mono"
				title="指令与技能"
				onClick={() => {
					setText("/");
					focusInput();
				}}
			>
				/
			</button>
		</>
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

	if (variant === "side") {
		return (
			<div className="side-dock">
				<SideQuick onScreenshot={attachScreenshot} />
				<div className="side-box">
					{dropdown}
					<div className="composer">
						{attachRow}
						{textarea}
						<div className="bar">
							{toolButtons}
							<span className="grow" />
							<ModelPicker />
							{sendButton}
						</div>
					</div>
				</div>
				{fileField}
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
							<button type="button" key={c.key} className="chip" title={c.label} onClick={c.run}>
								{c.icon}
								<span className="ellipsis">{c.label}</span>
							</button>
						))}
					</div>
				</div>
			)}
			<div ref={box} className="omni-box" data-flow={flow}>
				<div className="omni-glow" />
				<div className="omni">
					{attachRow}
					{textarea}
					<div className="omni-bar">
						<button type="button" className="mode" title="切换：AI / 搜索引擎" onClick={() => setMode(mode === "ai" ? "search" : "ai")}>
							<Icon name={mode === "ai" ? "sparkles" : "search"} size="s" />
							{mode === "ai" ? "AI" : "搜索"}
							<Icon name="chevd" size="s" />
						</button>
						{toolButtons}
						<span className="grow" />
						<button type="button" className="cap-chip" title="AI 可调用的网站工具" onClick={() => go("tools")}>
							<span className="zap">
								<Icon name="zap" size="s" filled />
							</span>
							{tools.length} 个网站工具
						</button>
						{variant === "chat" && (
							<span className="cap-chip" title="AI 可以在专用标签页中打开网页、点击和输入">
								<Icon name="pointer" size="s" />
								浏览器操作
							</span>
						)}
						{folder && (
							<button
								type="button"
								className="cap-chip"
								title={`本地文件夹「${folder.name}」：AI 可以搜索和读取其中的文本文件，生成的文件${folder.writable ? "会存进这里" : "保存前会请你授权"}`}
								onClick={() => go("knowledge")}
							>
								<Icon name="folder" size="s" />
								<span className="ellipsis">{folder.name}</span>
							</button>
						)}
						<ModelPicker />
						{sendButton}
					</div>
				</div>
				{dropdown}
			</div>
			{fileField}
		</div>
	);
}
