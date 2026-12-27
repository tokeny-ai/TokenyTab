import { Globe, Maximize2, Minimize2, Palette, Pin, PinOff, Quote, Square, SquareDashed, X } from "lucide-react";
import { type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { uiZoom } from "../../shared/appearance";
import { CARD_COLORS, cardPalette, pageTheme } from "../../shared/cardColor";
import { describeCard, listBoard, removeFromBoard, saveBoard } from "../../shared/cards";
import { newId } from "../../shared/db";
import type { BoardItem } from "../../shared/types";
import { IconButton } from "../cards/CardFrame";
import { CardView } from "../cards/CardView";
import { requestSiteAdd } from "../cards/sites";
import { useCanvas } from "../cards/context";
import { useBi, useStoreQuery } from "../hooks";
import { addMenuSection, hasMenuSections, type MenuEntry } from "../shell/ContextMenu";
import { useShell } from "../shell/context";
import { useGridColumns } from "../useGridColumns";
import "./board.css";
import { firstFree, type Layout, MAX_SPAN_ROWS, pack, placeWith, rowsOf, withoutEmptyRows } from "./layout";

/** Spans offered under 大小 in a card's right-click menu (columns × rows; wider ones only when the grid has them). */
const SIZES: [number, number][] = [
	[1, 1],
	[2, 1],
	[1, 2],
	[2, 2],
	[3, 2],
];

/** Must match the `.wgrid` gap in styles.css. */
const GAP = 14;
const DRAG_THRESHOLD = 5;
/** Let the previous reflow animation settle before moving the drop slot again. */
const REORDER_THROTTLE_MS = 160;

/** Rows of 常用卡片 the 导航 page holds: 2 on standard viewports, 3 on tall screens (CSS px of the zoomed page). */
const pinRowsFor = () => (innerHeight / uiZoom() >= 1000 ? 3 : 2);

/** Items with their cells from `layout`, in reading order (the order the chip strip and the 卡片 page use). */
const located = (list: BoardItem[], layout: Layout): BoardItem[] =>
	list
		.map((i) => {
			const b = layout.get(i.id);
			return b ? { ...i, x: b.x, y: b.y } : i;
		})
		.sort((a, b) => (a.y ?? 0) - (b.y ?? 0) || (a.x ?? 0) - (b.x ?? 0));

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const reducedMotion = () => document.documentElement.dataset.motion === "reduced";

/** 背景色 → 自定义: the swatch, and the hidden picker input of the last pick (removed when the next one opens). */
const RAINBOW = "conic-gradient(#ff5f5f, #ffb13d, #ffe14d, #3ccf7a, #3fa8ff, #8b5cf6, #ff5fbf, #ff5f5f)";
const FRAMELESS = "transparent";
const CHECKER = "repeating-conic-gradient(var(--surface-3) 0 25%, var(--surface) 0 50%) 50% / 10px 10px";
const isFrameless = (bg?: string) => bg === FRAMELESS;
const isTinted = (bg?: string) => !!bg && bg !== FRAMELESS;
let pickerInput: HTMLInputElement | undefined;

/** Tiles with no header of their own (CardFrame `bare`) are dragged and double-clicked anywhere that is not a control. */
const isBare = (tile: HTMLElement) => !!tile.querySelector(":scope > .w-head.bare");

/** View-transition name shared by a tile and its 放大 view, so the browser morphs one into the other. */
const ZOOM_NAME = "tt-zoom";

/** Run a DOM change as a view transition when supported (Chrome 111+), else immediately. */
function morph(change: () => void): Promise<void> {
	if (!document.startViewTransition || reducedMotion()) {
		change();
		return Promise.resolve();
	}
	return document.startViewTransition(change).finished.catch(() => {});
}

interface Resize {
	id: string;
	cw: number;
	ch: number;
	/** Rubber band origin and size at pointer-down, in px relative to the grid. */
	x: number;
	y: number;
	w: number;
	h: number;
}

/** FLIP: `capture()` before a layout change; the next commit animates every tile from its old box. */
function useFlip(grid: RefObject<HTMLDivElement | null>): () => void {
	const before = useRef<Map<Element, DOMRect>>(undefined);
	useLayoutEffect(() => {
		const rects = before.current;
		before.current = undefined;
		if (!rects || !grid.current || document.documentElement.dataset.motion === "reduced") return;
		// Boxes are in viewport px; the transform is in the page's (zoomed) CSS px.
		const z = uiZoom();
		for (const el of grid.current.querySelectorAll(":scope > .w")) {
			const a = rects.get(el);
			const b = el.getBoundingClientRect();
			if (!a || !a.width || !b.width) continue;
			const dx = (a.left - b.left) / z;
			const dy = (a.top - b.top) / z;
			const sx = a.width / b.width;
			const sy = a.height / b.height;
			if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) continue;
			el.animate(
				[
					{ transformOrigin: "top left", transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
					{ transformOrigin: "top left", transform: "none" },
				],
				{ duration: 240, easing: "cubic-bezier(.2,.8,.2,1)" },
			);
		}
	});
	return () => {
		const el = grid.current;
		if (el) before.current = new Map([...el.querySelectorAll(":scope > .w")].map((w) => [w, w.getBoundingClientRect()]));
	};
}

/**
 * Board cards as `.w` tiles: drag by the head to move, drag the edges to resize, pin to move between 导航 (pinned) and
 * 卡片 (full), remove. 卡片 is a dense auto-flow grid in list order; 常用卡片 places every tile at its own cell (see
 * layout.ts), so tiles can go anywhere and leave gaps. Every change persists via saveBoard.
 */
export function BoardGrid({ variant, onLayout }: { variant: "pinned" | "full"; onLayout?: () => void }) {
	const { appearance, toast } = useShell();
	const t = useBi();
	const canvas = useCanvas();
	const pinned = variant === "pinned";
	const stored = useStoreQuery(["board"], listBoard, [] as BoardItem[]);
	const [board, setBoard] = useState(stored);
	const [drag, setDrag] = useState<{ id: string; index: number; layout?: Layout }>();
	const [resize, setResize] = useState<Resize>();
	const [guides, setGuides] = useState(0);
	const [zoomed, setZoomed] = useState<string>();
	const bandRef = useRef<HTMLDivElement>(null);
	const gridRef = useRef<HTMLDivElement>(null);
	const capacity = useGridColumns(gridRef, appearance.widgetCols, pinned ? 238 : 200);
	const tiles = useRef(new Map<string, HTMLDivElement>());
	const boardRef = useRef(board);
	boardRef.current = board;
	const capture = useFlip(gridRef);
	const items = board.filter((i) => i.pinned === pinned);
	// Keep a four-cell strip balanced when the window no longer fits four columns.
	const balance = pinned && capacity === 3 && appearance.widgetCols > 3
		&& items.every((item) => item.ch === 1 && item.cw <= 2)
		&& items.reduce((sum, item) => sum + item.cw, 0) === 4;
	const cols = balance ? 2 : capacity;
	const editing = !!drag || !!resize;
	const wasEditing = useRef(false);

	useEffect(() => {
		if (wasEditing.current && !editing) onLayout?.();
		wasEditing.current = editing;
	}, [editing, onLayout]);

	useEffect(() => {
		capture();
		setBoard(stored);
	}, [stored]);

	useEffect(() => {
		if (!zoomed) return;
		const onKey = (e: KeyboardEvent) => {
			// Widgets that use Escape themselves (the calculator's clear, a card's own popup) mark it with data-keys.
			if (e.key !== "Escape" || (e.target instanceof Element && e.target.closest("[data-keys]"))) return;
			e.stopPropagation();
			closeZoom();
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [zoomed]);

	/** 放大: the tile morphs into a large centered view of the same card (its body scrolls there). */
	const openZoom = (item: BoardItem) => {
		const el = tiles.current.get(item.id);
		if (el) el.style.viewTransitionName = ZOOM_NAME;
		void morph(() => {
			if (el) el.style.viewTransitionName = "";
			flushSync(() => setZoomed(item.id));
		});
	};

	const closeZoom = () => {
		const el = zoomed ? tiles.current.get(zoomed) : undefined;
		void morph(() => {
			flushSync(() => setZoomed(undefined));
			if (el) el.style.viewTransitionName = ZOOM_NAME;
		}).then(() => {
			if (el) el.style.viewTransitionName = "";
		});
	};

	useLayoutEffect(() => {
		const grid = gridRef.current;
		if (!editing || !grid) return;
		const row = Number.parseFloat(getComputedStyle(grid).gridAutoRows) || (pinned ? 220 : 248);
		const count = (Math.round((grid.offsetHeight + GAP) / (row + GAP)) + 1) * cols;
		if (count !== guides) setGuides(count);
	});

	const persist = (next: BoardItem[]) => {
		setBoard(next);
		void saveBoard(next);
	};

	/** Replace this grid's items, keeping the other grid's items (pinned items are stored first). */
	const commit = (mine: BoardItem[]) => {
		const others = boardRef.current.filter((i) => i.pinned !== pinned);
		persist(pinned ? [...mine, ...others] : [...others, ...mine]);
	};

	const togglePin = (item: BoardItem) => {
		const title = tiles.current.get(item.id)?.querySelector(".w-title")?.textContent || describeCard(item.card);
		const rest = boardRef.current.filter((i) => i.id !== item.id);
		const pinnedRest = rest.filter((i) => i.pinned);
		const cardsRest = rest.filter((i) => !i.pinned);
		capture();
		if (item.pinned) {
			persist([...pinnedRest, { ...item, pinned: false }, ...cardsRest]);
			toast(`「${title}」已移回卡片页`);
			return;
		}
		const pinRows = pinRowsFor();
		const w = Math.min(item.cw, cols);
		const h = clamp(item.ch, 1, MAX_SPAN_ROWS);
		const here = pack(pinnedRest, cols);
		// Gaps the user left can block a big card: the others tidied toward the top-left.
		const tidied = pack(
			pinnedRest.map((i) => ({ ...i, x: undefined, y: undefined })),
			cols,
		);
		// Its own span first; when the rows left are too few, shorter (down to one row), then narrower.
		const spans: [number, number][] = [];
		for (let ch = h; ch >= 1; ch--) spans.push([w, ch]);
		for (let cw = w - 1; cw >= 1; cw--) spans.push([cw, 1]);
		let fit: { placed: Layout; spot: { x: number; y: number }; cw: number; ch: number } | undefined;
		for (const [cw, ch] of spans) {
			for (const placed of [here, tidied]) {
				const spot = firstFree(placed, cols, cw, ch, pinRows);
				if (spot) {
					fit = { placed, spot, cw, ch };
					break;
				}
			}
			if (fit) break;
		}
		if (!fit) {
			toast(`导航页最多放 ${pinRows} 行常用卡片，先取消固定一张`);
			return;
		}
		const shrunk = fit.cw !== w || fit.ch !== h;
		persist([...located(pinnedRest, fit.placed), { ...item, pinned: true, x: fit.spot.x, y: fit.spot.y, cw: fit.cw, ch: fit.ch }, ...cardsRest]);
		toast(shrunk ? `已把「${title}」固定到导航页，缩为 ${fit.cw}×${fit.ch} 放进剩余空间` : `已把「${title}」固定到导航页`);
	};

	const remove = (item: BoardItem) => {
		capture();
		setBoard(boardRef.current.filter((i) => i.id !== item.id));
		void removeFromBoard(item.id);
	};

	/** New span for a tile; in 常用卡片 it keeps its cell (moved left when it would stick out) and covered tiles step aside. */
	const setSpan = (item: BoardItem, cw: number, ch: number) => {
		const before = boardRef.current.filter((i) => i.pinned === pinned);
		const mine = before.map((i) => (i.id === item.id ? { ...i, cw, ch } : i));
		const base = pinned ? pack(before, cols) : undefined;
		const at = base?.get(item.id);
		capture();
		commit(base && at ? located(mine, withoutEmptyRows(placeWith(mine, cols, item.id, { x: Math.min(at.x, cols - cw), y: at.y, w: cw, h: ch }, base))) : mine);
	};

	const quote = (item: BoardItem) => {
		const text = describeCard(item.card);
		canvas.quote({ id: newId(), label: text.slice(0, 24), context: text });
		toast(t("已引用到输入框", "Quoted into composer"));
	};

	/** Card colour; `save` false previews (the colour picker reports every move, it is saved when the picker closes). */
	const setBg = (item: BoardItem, bg: string | undefined, save = true) => {
		const next = boardRef.current.map((i) => (i.id === item.id ? { ...i, bg } : i));
		if (save) persist(next);
		else setBoard(next);
	};

	/** 自定义颜色: the browser's colour picker, opened at the tile; the card previews the colour live. */
	const pickBg = (item: BoardItem) => {
		pickerInput?.remove();
		const input = document.createElement("input");
		pickerInput = input;
		input.type = "color";
		input.value = isTinted(item.bg) ? item.bg! : "#ffffff";
		const r = tiles.current.get(item.id)?.getBoundingClientRect();
		const z = uiZoom();
		Object.assign(input.style, { position: "fixed", left: `${(r?.left ?? 0) / z}px`, top: `${(r?.bottom ?? 0) / z}px`, width: "1px", height: "1px", opacity: "0", pointerEvents: "none" });
		document.body.append(input);
		input.addEventListener("input", () => setBg(item, input.value, false));
		input.addEventListener("change", () => {
			setBg(item, input.value);
			input.remove();
		});
		input.click();
	};

	const toggleFrameless = (item: BoardItem) => setBg(item, isFrameless(item.bg) ? undefined : FRAMELESS);

	const colorEntry = (item: BoardItem): MenuEntry => ({
		label: t("背景色", "Background"),
		icon: <Palette />,
		choices: [
			{ label: t("默认", "Default"), swatch: "linear-gradient(135deg, transparent 46%, var(--red) 46% 54%, transparent 54%), var(--surface)", on: !item.bg, run: () => setBg(item, undefined) },
			{ label: t("无背景", "Transparent"), swatch: CHECKER, on: isFrameless(item.bg), run: () => setBg(item, FRAMELESS) },
			...CARD_COLORS.map((c) => ({ label: c.name, swatch: c.hex, on: item.bg === c.hex, run: () => setBg(item, c.hex) })),
			{ label: t("自定义颜色…", "Custom color…"), swatch: RAINBOW, on: isTinted(item.bg) && !CARD_COLORS.some((c) => c.hex === item.bg), run: () => pickBg(item) },
		],
	});

	/**
	 * 常用卡片: a 网站 cell (a 1×1 tile of site icons) at `at`, or the first free cell; its site picker opens right away.
	 * Starts frameless (`bg: "transparent"`) so standalone website icons sit cleanly on the wallpaper; users can toggle
	 * the card background back on anytime from the hover toolbar or right-click menu.
	 */
	const addSitesCell = (at?: { x: number; y: number }) => {
		const mine = boardRef.current.filter((i) => i.pinned);
		const base = pack(mine, cols);
		const free = (x: number, y: number) => x >= 0 && x < cols && ![...base.values()].some((b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);
		const spot = at && free(at.x, at.y) ? at : firstFree(base, cols, 1, 1, pinRowsFor());
		if (!spot) {
			toast(t(`导航页最多放 ${pinRowsFor()} 行常用卡片，先移走一张卡片`, `Pinned area fits up to ${pinRowsFor()} rows — unpin a card first`));
			return;
		}
		const list = newId();
		const item: BoardItem = { id: newId(), card: { kind: "sites", list }, cw: 1, ch: 1, pinned: true, x: spot.x, y: spot.y, order: 0, bg: FRAMELESS, createdAt: Date.now() };
		capture();
		commit([...located(mine, base), item]);
		requestSiteAdd(list);
	};

	/** Right-click on blank space in 常用卡片: add a 网站 cell where the pointer is. */
	const gridMenu = (e: ReactMouseEvent<HTMLDivElement>) => {
		const grid = gridRef.current;
		if (!pinned || !grid || (e.target as Element).closest(".w")) return;
		const g = grid.getBoundingClientRect();
		const z = uiZoom();
		const col = (grid.clientWidth - GAP * (cols - 1)) / cols;
		const row = Number.parseFloat(getComputedStyle(grid).gridAutoRows) || 220;
		const at = { x: Math.floor((e.clientX - g.left) / z / (col + GAP)), y: Math.floor((e.clientY - g.top) / z / (row + GAP)) };
		addMenuSection(e, { title: t("常用卡片", "Pinned Cards"), items: [{ label: t("在这里添加网站", "Add site grid here"), icon: <Globe />, run: () => addSitesCell(at) }] });
	};

	/**
	 * Right-click on a tile: open / pin / quote / size, then remove. Something inside the card (a site, a link) puts its
	 * own items first; the card then adds only open / pin / remove so the menu stays short.
	 */
	const cardMenu = (e: ReactMouseEvent<HTMLElement>, item: BoardItem) => {
		const span = { w: Math.min(item.cw, cols), h: clamp(item.ch, 1, MAX_SPAN_ROWS) };
		const inner = hasMenuSections(e);
		const pin: MenuEntry = { label: item.pinned ? t("移回卡片页", "Unpin to Cards") : t("固定到导航页", "Pin to Home"), icon: item.pinned ? <PinOff /> : <Pin />, run: () => togglePin(item) };
		const frameless: MenuEntry[] =
			item.card.kind === "sites"
				? [{ label: isFrameless(item.bg) ? t("显示背景卡片", "Show card background") : t("移除背景卡片", "Hide card background"), icon: isFrameless(item.bg) ? <Square /> : <SquareDashed />, run: () => toggleFrameless(item) }]
				: [];
		const removeItem: MenuEntry = { label: t("移除卡片", "Remove card"), icon: <X />, danger: true, run: () => remove(item) };
		const title = e.currentTarget.querySelector(".w-title")?.textContent || describeCard(item.card);
		const addSites: MenuEntry[] = item.pinned ? [{ label: t("添加网站格子", "Add site grid"), icon: <Globe />, run: () => addSitesCell() }] : [];
		if (inner) {
			addMenuSection(e, { title, items: [{ label: t("放大", "Expand"), icon: <Maximize2 />, run: () => openZoom(item) }, pin, ...frameless, colorEntry(item)] }, { items: [...addSites, removeItem] });
			return;
		}
		addMenuSection(
			e,
			{
				title,
				items: [
					{ label: t("放大", "Expand"), icon: <Maximize2 />, hint: t("双击标题", "Double-click"), run: () => openZoom(item) },
					pin,
					...frameless,
					{ label: t("引用到对话", "Quote in chat"), icon: <Quote />, run: () => quote(item) },
					{
						label: t("大小", "Size"),
						choices: SIZES.filter(([w]) => w <= cols).map(([w, h]) => ({ label: `${w}×${h}`, on: span.w === w && span.h === h, run: () => setSpan(item, w, h) })),
					},
					colorEntry(item),
				],
			},
			{ items: [...addSites, removeItem] },
		);
	};

	/**
	 * Resize: a rubber band follows the pointer continuously while the tile itself snaps to the nearest span under it
	 * (other tiles reflow with FLIP). On release the band settles onto the tile's final box and fades.
	 */
	const startResize = (e: ReactPointerEvent, item: BoardItem, dir: "e" | "s" | "se") => {
		const el = tiles.current.get(item.id);
		const grid = gridRef.current;
		if (e.button !== 0 || !el || !grid) return;
		e.preventDefault();
		e.stopPropagation();
		const row = Number.parseFloat(getComputedStyle(grid).gridAutoRows) || (pinned ? 220 : 248);
		const col = (grid.clientWidth - GAP * (cols - 1)) / cols;
		// offset* ignore the transforms of a running FLIP animation.
		const x = el.offsetLeft;
		const y = el.offsetTop;
		const w0 = el.offsetWidth;
		const h0 = el.offsetHeight;
		const x0 = e.clientX;
		const y0 = e.clientY;
		// Pointer moves are viewport px; tile sizes are the page's (zoomed) CSS px.
		const z = uiZoom();
		let cw = Math.min(item.cw, cols);
		let ch = item.ch;
		setResize({ id: item.id, cw, ch, x, y, w: w0, h: h0 });
		document.body.style.cursor = getComputedStyle(e.currentTarget).cursor;
		document.body.style.userSelect = "none";
		const move = (ev: PointerEvent) => {
			const w = dir === "s" ? w0 : clamp(w0 + (ev.clientX - x0) / z, col * 0.7, grid.clientWidth - x);
			const h = dir === "e" ? h0 : clamp(h0 + (ev.clientY - y0) / z, row * 0.7, MAX_SPAN_ROWS * (row + GAP) - GAP + row * 0.3);
			const band = bandRef.current;
			if (band) Object.assign(band.style, { width: `${w}px`, height: `${h}px` });
			const nextCw = dir === "s" ? cw : clamp(Math.round((w + GAP) / (col + GAP)), 1, cols);
			const nextCh = dir === "e" ? ch : clamp(Math.round((h + GAP) / (row + GAP)), 1, MAX_SPAN_ROWS);
			if (nextCw === cw && nextCh === ch) return;
			cw = nextCw;
			ch = nextCh;
			capture();
			setResize((r) => r && { ...r, cw, ch });
		};
		const up = () => {
			window.removeEventListener("pointermove", move);
			window.removeEventListener("pointerup", up);
			window.removeEventListener("pointercancel", up);
			document.body.style.cursor = "";
			document.body.style.userSelect = "";
			if (cw !== Math.min(item.cw, cols) || ch !== item.ch) setSpan(item, cw, ch);
			const band = bandRef.current;
			const tile = tiles.current.get(item.id);
			if (!band || !tile || reducedMotion()) return setResize(undefined);
			const to = { left: `${tile.offsetLeft}px`, top: `${tile.offsetTop}px`, width: `${tile.offsetWidth}px`, height: `${tile.offsetHeight}px`, opacity: 0 };
			band.animate([to], { duration: 220, easing: "cubic-bezier(.2,.8,.2,1)", fill: "forwards" }).onfinish = () => setResize(undefined);
		};
		window.addEventListener("pointermove", move);
		window.addEventListener("pointerup", up);
		window.addEventListener("pointercancel", up);
	};

	const startDrag = (e: ReactPointerEvent, item: BoardItem) => {
		const el = tiles.current.get(item.id);
		const grid = gridRef.current;
		if (!el || !grid) return;
		const mine = boardRef.current.filter((i) => i.pinned === pinned);
		const others = mine.filter((i) => i.id !== item.id);
		const rect = el.getBoundingClientRect();
		const x0 = e.clientX;
		const y0 = e.clientY;
		// The ghost is fixed in the zoomed page: viewport px (boxes, pointer) / z = its CSS px.
		const z = uiZoom();
		let index = mine.findIndex((i) => i.id === item.id);
		let ghost: HTMLElement | undefined;
		let lastMove = 0;
		// 常用卡片: the cell under the ghost's top-left corner, and the layout with the tile there.
		const base = pinned ? pack(mine, cols) : undefined;
		const span = { w: Math.min(item.cw, cols), h: clamp(item.ch, 1, MAX_SPAN_ROWS) };
		const rowLimit = base ? Math.max(pinRowsFor(), rowsOf(base)) : 0;
		let slot = base?.get(item.id);
		let layout = base;
		const move = (ev: PointerEvent) => {
			if (!ghost) {
				if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < DRAG_THRESHOLD) return;
				ghost = el.cloneNode(true) as HTMLElement;
				ghost.classList.add("drag-ghost");
				Object.assign(ghost.style, { width: `${rect.width / z}px`, height: `${rect.height / z}px` });
				document.body.append(ghost);
				document.body.style.cursor = "grabbing";
				document.body.style.userSelect = "none";
				setDrag({ id: item.id, index, layout });
			}
			Object.assign(ghost.style, { left: `${(ev.clientX - (x0 - rect.left)) / z}px`, top: `${(ev.clientY - (y0 - rect.top)) / z}px` });
			if (base && slot) {
				const g = grid.getBoundingClientRect();
				const col = (grid.clientWidth - GAP * (cols - 1)) / cols;
				const row = Number.parseFloat(getComputedStyle(grid).gridAutoRows) || 220;
				const left = (ev.clientX - (x0 - rect.left) - g.left) / z;
				const top = (ev.clientY - (y0 - rect.top) - g.top) / z;
				const x = clamp(Math.round(left / (col + GAP)), 0, cols - span.w);
				const y = clamp(Math.round(top / (row + GAP)), 0, Math.max(0, rowLimit - span.h));
				if (x === slot.x && y === slot.y) return;
				slot = { x, y, ...span };
				layout = placeWith(mine, cols, item.id, slot, base);
				capture();
				setDrag({ id: item.id, index, layout });
				return;
			}
			if (performance.now() - lastMove < REORDER_THROTTLE_MS) return;
			const target = others.find((o) => {
				const b = tiles.current.get(o.id)?.getBoundingClientRect();
				return b && ev.clientX >= b.left && ev.clientX <= b.right && ev.clientY >= b.top && ev.clientY <= b.bottom;
			});
			let next: number;
			if (target) {
				const b = tiles.current.get(target.id)?.getBoundingClientRect();
				next = others.indexOf(target) + (b && ev.clientX > b.left + b.width / 2 ? 1 : 0);
			} else {
				const g = grid.getBoundingClientRect();
				const last = others.length ? tiles.current.get(others[others.length - 1].id)?.getBoundingClientRect() : undefined;
				if (ev.clientY < g.top || ev.clientY > g.bottom + 120) return;
				if (last && ev.clientY < last.bottom - 20) return;
				next = others.length;
			}
			if (next === index) return;
			index = next;
			lastMove = performance.now();
			capture();
			setDrag({ id: item.id, index });
		};
		const up = () => {
			window.removeEventListener("pointermove", move);
			window.removeEventListener("pointerup", up);
			window.removeEventListener("pointercancel", up);
			if (!ghost) return;
			const g = ghost;
			const to = grid.querySelector(".drop-slot")?.getBoundingClientRect();
			if (to) g.animate([{ left: g.style.left, top: g.style.top }, { left: `${to.left / z}px`, top: `${to.top / z}px`, transform: "none" }], { duration: 160, easing: "ease-out" }).onfinish = () => g.remove();
			else g.remove();
			document.body.style.cursor = "";
			document.body.style.userSelect = "";
			setDrag(undefined);
			if (base && layout) {
				const final = withoutEmptyRows(layout);
				const changed = mine.some((i) => {
					const b = final.get(i.id);
					return !b || b.x !== i.x || b.y !== i.y;
				});
				if (changed) commit(located(mine, final));
				return;
			}
			const order = [...others];
			order.splice(index, 0, item);
			if (order.some((o, i) => o.id !== mine[i].id)) commit(order);
		};
		window.addEventListener("pointermove", move);
		window.addEventListener("pointerup", up);
		window.addEventListener("pointercancel", up);
	};

	// 常用卡片: every tile at its cell — live while dragging (the slot) and resizing (the tiles it covers step aside).
	let layout: Layout | undefined;
	if (pinned) {
		const base = pack(items, cols);
		const at = resize && base.get(resize.id);
		layout = drag?.layout ?? (resize && at ? placeWith(items, cols, resize.id, { x: at.x, y: at.y, w: resize.cw, h: resize.ch }, base) : base);
	}
	const cell = (id: string): CSSProperties => {
		const b = layout?.get(id);
		return b ? { gridColumn: `${b.x + 1} / span ${b.w}`, gridRow: `${b.y + 1} / span ${b.h}` } : {};
	};
	// A coloured card carries its own token set (text, fills, accent) derived from its background.
	const theme = board.some((i) => isTinted(i.bg)) ? pageTheme() : undefined;
	const tint = (item: BoardItem): CSSProperties | undefined => (isTinted(item.bg) ? (cardPalette(item.bg!, theme) as CSSProperties | undefined) : undefined);
	const grabbable = (e: ReactMouseEvent<HTMLDivElement>) => {
		const t = e.target as HTMLElement;
		return !t.closest("button, a, input, textarea, select, .acts, [contenteditable], [data-nodrag]") && (!!t.closest(".w-head") || isBare(e.currentTarget));
	};

	const tile = (item: BoardItem, hidden = false) => {
		const span = resize?.id === item.id ? resize : { cw: Math.min(item.cw, cols), ch: item.ch };
		const actions = (
			<>
				{item.card.kind === "sites" && (
					<IconButton
						icon={isFrameless(item.bg) ? Square : SquareDashed}
						label={isFrameless(item.bg) ? t("显示背景卡片", "Show card background") : t("移除背景卡片", "Hide card background")}
						active={isFrameless(item.bg)}
						onClick={() => toggleFrameless(item)}
					/>
				)}
				<IconButton icon={Maximize2} label={t("放大", "Expand")} onClick={() => openZoom(item)} />
				<IconButton icon={Pin} label={item.pinned ? t("取消固定（移回卡片页）", "Unpin to Cards") : t("固定到导航页", "Pin to Home")} active={item.pinned} onClick={() => togglePin(item)} />
				<IconButton icon={X} label={t("移除卡片", "Remove card")} onClick={() => remove(item)} />
			</>
		);
		return (
			<div
				key={item.id}
				ref={(el) => {
					if (!el) return;
					tiles.current.set(item.id, el);
					return () => {
						tiles.current.delete(item.id);
					};
				}}
				className={`w${isTinted(item.bg) ? " tinted" : ""}${isFrameless(item.bg) ? " frameless" : ""}${resize?.id === item.id ? " resizing" : ""}`}
				data-cw={span.cw}
				data-ch={span.ch}
				style={{ ...tint(item), "--cw": span.cw, "--ch": span.ch, ...cell(item.id), ...(hidden ? { display: "none" } : {}) } as CSSProperties}
				onPointerDown={(e) => {
					if (e.button === 0 && grabbable(e)) startDrag(e, item);
				}}
				onDoubleClick={(e) => {
					if (grabbable(e)) openZoom(item);
				}}
				onContextMenu={(e) => cardMenu(e, item)}
			>
				<CardView card={item.card} variant="tile" tileActions={actions} tinted={isTinted(item.bg)} />
				<div className="rz rz-e" title={t("拖动调整宽度", "Drag to resize width")} onPointerDown={(e) => startResize(e, item, "e")} />
				<div className="rz rz-s" title={t("拖动调整高度", "Drag to resize height")} onPointerDown={(e) => startResize(e, item, "s")} />
				<div className="rz rz-se" title={t("拖动调整大小", "Drag to resize")} onPointerDown={(e) => startResize(e, item, "se")} />
			</div>
		);
	};

	const dragged = drag && items.find((i) => i.id === drag.id);
	const visible = dragged ? items.filter((i) => i !== dragged) : items;
	const children: ReactNode[] = visible.map((item) => tile(item));
	if (dragged) {
		// The dragged tile stays mounted (hidden) next to its drop slot so its card keeps its state.
		children.splice(
			pinned ? children.length : drag.index,
			0,
			<div key="drop-slot" className="drop-slot" style={{ "--cw": Math.min(dragged.cw, cols), "--ch": dragged.ch, ...cell(dragged.id) } as CSSProperties} />,
			tile(dragged, true),
		);
	}

	const zoomItem = zoomed ? board.find((i) => i.id === zoomed) : undefined;

	return (
		<div ref={gridRef} className={`wgrid${pinned ? " pinned" : ""}${editing ? " editing" : ""}`} style={{ "--wcols": cols } as CSSProperties} onContextMenu={gridMenu}>
			<div className="grid-guides">{editing && Array.from({ length: guides }, (_, i) => <span key={i} />)}</div>
			{children}
			{resize && (
				<div ref={bandRef} className="rz-band" style={{ left: resize.x, top: resize.y, width: resize.w, height: resize.h }}>
					<b key={`${resize.cw}x${resize.ch}`}>
						{resize.cw} × {resize.ch}
					</b>
				</div>
			)}
			{zoomItem &&
				createPortal(
					<>
						<div className="zoom-backdrop" onClick={closeZoom} />
						<div
							className={`w w-zoom${isTinted(zoomItem.bg) ? " tinted" : ""}`}
							role="dialog"
							aria-modal="true"
							aria-label={describeCard(zoomItem.card).slice(0, 40)}
							style={{ ...tint(zoomItem), viewTransitionName: ZOOM_NAME }}
							onContextMenu={(e) =>
								addMenuSection(e, {
									items: [
										{ label: t("收起", "Close"), icon: <Minimize2 />, hint: "Esc", run: closeZoom },
										{ label: t("引用到对话", "Quote in chat"), icon: <Quote />, run: () => quote(zoomItem) },
									],
								})
							}
						>
							<CardView card={zoomItem.card} variant="tile" tinted={isTinted(zoomItem.bg)} tileActions={<IconButton icon={Minimize2} label={t("收起", "Close")} onClick={closeZoom} />} />
						</div>
					</>,
					document.body,
				)}
		</div>
	);
}
