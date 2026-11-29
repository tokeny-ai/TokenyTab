// The new tab's own right-click menu. Components add sections from their onContextMenu handlers while the event
// bubbles (innermost first: a site, then the card it sits in); ContextMenuHost, listening on window after React,
// opens one menu with all of them, adds link / image items for what is under the pointer, and falls back to the
// page's menu on blank space. Text fields, selected text and Shift+right-click keep the browser's menu. Without a
// host (the side panel) the sections are ignored and the browser's menu shows.
import { Fragment, type MouseEvent as ReactMouseEvent, type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { uiZoom } from "../../shared/appearance";
import { useShell } from "./context";
import { Icon } from "./Icon";
import "./contextMenu.css";

export interface MenuAction {
	label: string;
	icon?: ReactNode;
	/** Right-aligned note: a shortcut or the current state. */
	hint?: string;
	danger?: boolean;
	disabled?: boolean;
	run: () => void;
}

/** A row of mutually exclusive options (card sizes); with `swatch` colours they render as colour dots that wrap. */
export interface MenuChoices {
	label: string;
	icon?: ReactNode;
	choices: { label: string; on?: boolean; run: () => void; swatch?: string }[];
}

export type MenuEntry = MenuAction | MenuChoices;

export interface MenuSection {
	/** Small heading naming what was right-clicked. */
	title?: string;
	items: MenuEntry[];
	/** Blank-area menus: used only when nothing more specific under the pointer added a section. */
	fallback?: boolean;
	/** Already covers the link under the pointer, so the generic link items are left out. */
	link?: boolean;
}

const collected = new WeakMap<Event, MenuSection[]>();

/** Add sections to the menu this right-click opens. Call from onContextMenu; inner elements add first. */
export function addMenuSection(e: ReactMouseEvent | Event, ...sections: MenuSection[]): void {
	const ev = "nativeEvent" in e ? e.nativeEvent : e;
	const list = collected.get(ev) ?? [];
	for (const section of sections) {
		if (section.items.length === 0 || (section.fallback && list.length)) continue;
		list.push(section);
	}
	collected.set(ev, list);
}

const isChoices = (entry: MenuEntry): entry is MenuChoices => "choices" in entry;

/** Whether something inside already added to this right-click's menu (outer elements can then add less). */
export function hasMenuSections(e: ReactMouseEvent | Event): boolean {
	return !!collected.get("nativeEvent" in e ? e.nativeEvent : e)?.length;
}

/** Copy text and confirm with a toast. */
export function copyText(text: string, toast: (text: string) => void, done = "已复制"): void {
	void navigator.clipboard.writeText(text).then(
		() => toast(done),
		() => toast("复制失败：浏览器没有允许访问剪贴板"),
	);
}

function linkSection(url: string, toast: (text: string) => void): MenuSection {
	return {
		link: true,
		items: [
			{ label: "在新标签页打开", icon: <Icon name="ext" size="s" />, run: () => void chrome.tabs.create({ url, active: false }) },
			{ label: "在新窗口打开", icon: <Icon name="monitor" size="s" />, run: () => void chrome.windows.create({ url }) },
			{ label: "复制链接", icon: <Icon name="link" size="s" />, run: () => copyText(url, toast, "已复制链接") },
		],
	};
}

function imageSection(src: string, toast: (text: string) => void): MenuSection {
	return {
		items: [
			{ label: "在新标签页打开图片", icon: <Icon name="image" size="s" />, run: () => void chrome.tabs.create({ url: src, active: false }) },
			{ label: "复制图片地址", icon: <Icon name="copy" size="s" />, run: () => copyText(src, toast, "已复制图片地址") },
		],
	};
}

/** Mount once per page; `fallback` is the menu for blank space under `target` (empty keeps the browser's menu). */
export function ContextMenuHost({ fallback }: { fallback: (target: Element) => MenuSection[] }) {
	const { toast } = useShell();
	const [menu, setMenu] = useState<{ x: number; y: number; sections: MenuSection[] }>();
	const fallbackRef = useRef(fallback);
	fallbackRef.current = fallback;
	const close = useCallback(() => setMenu(undefined), []);

	useEffect(() => {
		const onMenu = (e: MouseEvent) => {
			const target = e.target instanceof Element ? e.target : null;
			if (!target) return;
			if (target.closest(".ctx-menu")) return e.preventDefault();
			// Shift+right-click, text fields and selected text keep the browser's menu (paste, spelling, copy).
			if (e.shiftKey || target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
			const sel = getSelection();
			if (sel && !sel.isCollapsed && sel.toString().trim() && sel.containsNode(target, true)) return;
			const sections = [...(collected.get(e) ?? [])];
			const extra: MenuSection[] = [];
			const link = target.closest<HTMLAnchorElement>("a[href]");
			if (link && /^https?:/.test(link.href) && !sections.some((s) => s.link)) extra.push(linkSection(link.href, toast));
			const img = target.closest("img");
			if (img && /^https?:/.test(img.src) && !img.closest(".site-icon, .fav-img, .site-sm")) extra.push(imageSection(img.src, toast));
			sections.unshift(...extra);
			if (sections.length === 0) sections.push(...fallbackRef.current(target));
			if (sections.length === 0) return;
			e.preventDefault();
			setMenu({ x: e.clientX, y: e.clientY, sections });
		};
		window.addEventListener("contextmenu", onMenu);
		return () => window.removeEventListener("contextmenu", onMenu);
	}, [toast]);

	return menu ? createPortal(<Menu key={`${menu.x},${menu.y}`} {...menu} onClose={close} />, document.body) : null;
}

function Menu({ x, y, sections, onClose }: { x: number; y: number; sections: MenuSection[]; onClose: () => void }) {
	const ref = useRef<HTMLDivElement>(null);
	const [pos, setPos] = useState<{ left: number; top: number }>();
	const [active, setActive] = useState(-1);
	// Keyboard order: enabled actions across sections (choice rows are pointer-only).
	const actions = sections.flatMap((s) => s.items).filter((i): i is MenuAction => !isChoices(i) && !i.disabled);

	// Open at the pointer, flipped left / up so it stays inside the window. Boxes are in the page's (zoomed) CSS px.
	useLayoutEffect(() => {
		const el = ref.current;
		if (!el) return;
		const z = uiZoom();
		const vw = innerWidth / z;
		const vh = innerHeight / z;
		let left = x / z;
		let top = y / z;
		if (left + el.offsetWidth > vw - 8) left = Math.max(8, left - el.offsetWidth);
		if (top + el.offsetHeight > vh - 8) top = Math.max(8, vh - el.offsetHeight - 8);
		setPos({ left, top });
		el.focus({ preventScroll: true });
	}, [x, y]);

	useEffect(() => {
		let swallow: ((e: MouseEvent) => void) | undefined;
		const onDown = (e: PointerEvent) => {
			if (ref.current?.contains(e.target as Node)) return;
			onClose();
			// Like the browser's menu, a left click that only dismisses the menu does not also press what is under it.
			if (e.button !== 0) return;
			swallow = (ev: MouseEvent) => {
				ev.preventDefault();
				ev.stopPropagation();
			};
			window.addEventListener("click", swallow, { capture: true, once: true });
			setTimeout(() => swallow && window.removeEventListener("click", swallow, true), 600);
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape") return;
			e.preventDefault();
			e.stopPropagation();
			onClose();
		};
		window.addEventListener("pointerdown", onDown, true);
		window.addEventListener("keydown", onKey, true);
		window.addEventListener("wheel", onClose, { capture: true, passive: true });
		window.addEventListener("resize", onClose);
		window.addEventListener("blur", onClose);
		return () => {
			window.removeEventListener("pointerdown", onDown, true);
			window.removeEventListener("keydown", onKey, true);
			window.removeEventListener("wheel", onClose, true);
			window.removeEventListener("resize", onClose);
			window.removeEventListener("blur", onClose);
		};
	}, [onClose]);

	const run = (fn: () => void) => {
		onClose();
		fn();
	};

	return (
		<div
			ref={ref}
			className="ctx-menu"
			role="menu"
			tabIndex={-1}
			style={pos ?? { left: -9999, top: -9999 }}
			onMouseLeave={() => setActive(-1)}
			onKeyDown={(e) => {
				if (e.key === "ArrowDown" || e.key === "ArrowUp") {
					e.preventDefault();
					const n = actions.length;
					if (n) setActive((i) => (e.key === "ArrowDown" ? (i + 1) % n : (i - 1 + n) % n));
				} else if ((e.key === "Enter" || e.key === " ") && actions[active]) {
					e.preventDefault();
					run(actions[active].run);
				}
			}}
		>
			{sections.map((section, si) => (
				<Fragment key={si}>
					{si > 0 && <div className="ctx-sep" role="separator" />}
					{section.title && <div className="ctx-title ellipsis">{section.title}</div>}
					{section.items.map((item, ii) =>
						isChoices(item) ? (
							<div key={ii} className={`ctx-choices${item.choices.some((c) => c.swatch) ? " swatches" : ""}`}>
								<span className="ctx-ico">{item.icon}</span>
								<span className="ctx-label">{item.label}</span>
								<span className="ctx-chips">
									{item.choices.map((c) =>
										c.swatch ? (
											<button
												key={c.label}
												type="button"
												className={`ctx-swatch${c.on ? " on" : ""}`}
												title={c.label}
												aria-label={c.label}
												aria-pressed={!!c.on}
												style={{ background: c.swatch }}
												onClick={() => run(c.run)}
											/>
										) : (
											<button key={c.label} type="button" className={c.on ? "on" : undefined} aria-pressed={!!c.on} onClick={() => run(c.run)}>
												{c.label}
											</button>
										),
									)}
								</span>
							</div>
						) : (
							<button
								key={ii}
								type="button"
								role="menuitem"
								className={`ctx-item${item.danger ? " danger" : ""}${actions[active] === item ? " active" : ""}`}
								disabled={item.disabled}
								onMouseEnter={() => setActive(actions.indexOf(item))}
								onClick={() => run(item.run)}
							>
								<span className="ctx-ico">{item.icon}</span>
								<span className="ctx-label ellipsis">{item.label}</span>
								{item.hint && <span className="ctx-hint">{item.hint}</span>}
							</button>
						),
					)}
				</Fragment>
			))}
		</div>
	);
}
