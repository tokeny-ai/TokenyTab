import { useEffect, useLayoutEffect, useRef } from "react";
import { type CardKind, type CardSpec, cardTitle, describeCard, listBoard } from "../../shared/cards";
import type { BoardItem } from "../../shared/types";
import { BoardGrid } from "../board/BoardGrid";
import { useBi, useLocale, useStoreQuery } from "../hooks";
import { useShell } from "../shell/context";
import { Icon, type IconName } from "../shell/Icon";

const KIND_ICONS: Record<CardKind, IconName> = {
	resume: "compass",
	tasks: "listchecks",
	brief: "news",
	review: "book",
	focus: "target",
	weather: "sun",
	widget: "blocks",
	tabs: "layers",
	workspaces: "briefcase",
	notes: "bookmark",
	web: "globe",
	image: "image",
	gen: "wand",
	"tab-plan": "wand",
	history: "history",
	pages: "file",
	"local-files": "folder",
	file: "file",
	links: "link",
	table: "table",
	stats: "trend",
	checklist: "check",
	choices: "listchecks",
	markdown: "file",
	media: "play",
	entity: "sparkles",
	chart: "trend",
	timeline: "clock",
	proscons: "shield",
	hot: "flame",
	"daily-image": "image",
	games: "gamepad",
	poem: "feather",
	moyu: "coffee",
	memo: "note",
	sites: "globe",
	calendar: "calendar",
	"countdown-days": "hourglass",
	"world-clock": "earth",
	habits: "habit",
	calculator: "calculator",
	"unit-convert": "convert",
	"rmb-upper": "banknote",
	incense: "incense",
	"site-tool": "zap",
};

function chipTitle(card: CardSpec, locale: "zh-CN" | "en"): string {
	const title = ("title" in card && typeof card.title === "string" ? card.title : undefined) ?? cardTitle(card.kind, locale);
	if (title && title !== card.kind) return title;
	const text = describeCard(card);
	return text.length > 18 ? `${text.slice(0, 18)}…` : text;
}

/**
 * 常用卡片: pinned board cards on the 导航 page. `collapsed` (set by the page fit) swaps the grid for a chip strip.
 * Calls `onLayout` when its natural height changes (cards loaded, added, removed).
 */
export function PinnedCards({ collapsed, onLayout }: { collapsed: boolean; onLayout: () => void }) {
	const { setPage } = useShell();
	const locale = useLocale();
	const t = useBi();
	const board = useStoreQuery(["board"], listBoard, [] as BoardItem[]);
	const pinned = board.filter((b) => b.pinned);
	const gridRef = useRef<HTMLDivElement>(null);

	useLayoutEffect(onLayout, [pinned.length]);

	// The grid renders its cards asynchronously; refit when its height settles. Zero = hidden (collapsed/empty).
	useEffect(() => {
		const el = gridRef.current;
		if (!el) return;
		let last = 0;
		const observer = new ResizeObserver(() => {
			if (el.querySelector(".wgrid.editing")) return;
			const h = el.offsetHeight;
			if (!h || Math.abs(h - last) < 1) return;
			last = h;
			onLayout();
		});
		observer.observe(el);
		return () => observer.disconnect();
	}, [onLayout]);

	return (
		<section className={`pinned-sec${collapsed ? " collapsed" : ""}${pinned.length ? "" : " empty"}`}>
			<div className="sec-head">
				<span className="pin-title">
					<Icon name="pin" size="s" />
					{t("常用卡片", "Pinned Cards")}
				</span>
				<div className="right">
					<button type="button" className="btn ghost sm" onClick={() => setPage(1)}>
						{t("全部卡片", "All Cards")}
						<Icon name="chevr" size="s" />
					</button>
				</div>
			</div>
			<div ref={gridRef}>
				<BoardGrid variant="pinned" onLayout={onLayout} />
			</div>
			<button type="button" className="pin-empty" onClick={() => setPage(1)}>
				<Icon name="pin" size="s" />
				{t("还没有常用卡片 · 去「卡片」页把卡片固定到这里", "No pinned cards yet · Pin cards from the Cards view")}
			</button>
			<div className="pin-strip">
				{pinned.map((item) => (
					<button key={item.id} type="button" className="chip" onClick={() => setPage(1)}>
						<span className="w-icon">
							<Icon name={KIND_ICONS[item.card.kind]} size="s" />
						</span>
						{chipTitle(item.card, locale)}
					</button>
				))}
				<span className="meta pin-strip-note">{t("空间不足，已收起 · 拉高窗口可展开", "Collapsed to fit · expand window to show")}</span>
			</div>
		</section>
	);
}
