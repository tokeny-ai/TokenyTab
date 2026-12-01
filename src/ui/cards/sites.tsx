// 网站 card: a grid of site links like the 导航 grid. A tile opens its site; resting on it shows its × (撤销 in the
// toast). 编辑: click a tile to change it, drag tiles to reorder. 添加 opens the 导航 site picker. No header: the icons
// are the card. On a board tile the grid fits the tile — three icons across and two down per grid cell — so a 1×1
// 网站格子 (`list`: its own list, added from 常用卡片's right-click menu) sits among the cards like six 导航 icons.
import { Pencil } from "lucide-react";
import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { iconRadius } from "../../shared/appearance";
import { newId } from "../../shared/db";
import { KV } from "../../shared/features/planner";
import { hostname, type NavSite, normalizeUrl, siteColor, siteLetter } from "../../shared/nav";
import { toolDisplay } from "../../shared/sitetools/i18n";
import { toolsForUrl } from "../../shared/sitetools/store";
import { useBi, useKv, useLocale } from "../hooks";
import { AddSiteModal, type SiteModalDraft, urlKey } from "../nav/AddSiteModal";
import { SiteIcon } from "../nav/SiteIcon";
import { siteMenu } from "../nav/siteMenu";
import { useSiteDrag } from "../nav/useSiteDrag";
import { addMenuSection } from "../shell/ContextMenu";
import { useShell } from "../shell/context";
import { Icon } from "../shell/Icon";
import type { Reference } from "../thread/session";
import { CardFrame, IconButton } from "./CardFrame";
import { useCanvas } from "./context";
import { useLinkTarget } from "./parts";

/** Minimum slot footprint around one site icon on a board tile, scaled from `appearance.iconSize`. */
const slotFor = (icon: number, labels: boolean) => ({
	w: Math.round(icon * 1.2 + 22),
	h: Math.round(icon + (labels ? 34 : 18)),
});

const ADD_EVENT = "tt:sites-add";
const pendingAdd = new Set<string>();

/** Open the site picker of 网站格子 `list` as soon as it is on screen (BoardGrid creates the cell, then asks). */
export function requestSiteAdd(list: string): void {
	pendingAdd.add(list);
	window.dispatchEvent(new Event(ADD_EVENT));
}

export function SitesCard({ list }: { list?: string }) {
	const canvas = useCanvas();
	const locale = useLocale();
	const t = useBi();
	const { appearance, siteTools, enabledToolIds, references, setReferences } = useShell();
	const [sites, setSites] = useKv<NavSite[]>(list ? `${KV.sites}:${list}` : KV.sites, []);
	const [editingOn, setEditing] = useState(false);
	const [draft, setDraft] = useState<SiteModalDraft>();
	const target = useLinkTarget();
	const enabledTools = useMemo(() => siteTools.filter((x) => enabledToolIds.has(x.id)), [siteTools, enabledToolIds]);
	const editing = editingOn && sites.length > 0;
	const iconSize = appearance.iconSize;
	const iconVars = { "--icon": `${iconSize}px`, "--icon-r": iconRadius(appearance.iconShape, iconSize) } as CSSProperties;
	const mention = (refs: Reference[]) => setReferences([...references, ...refs.filter((r) => !references.some((x) => x.id === r.id))]);
	const scrollRef = useRef<HTMLDivElement>(null);
	const gridRef = useRef<HTMLDivElement>(null);
	const [fit, setFit] = useState<{ cols: number; rows: number; row: number }>();

	// Board tiles (not 放大 or chat, which size to their content): columns and row height follow the user's icon size.
	useLayoutEffect(() => {
		const el = scrollRef.current;
		if (!el?.closest(".w") || el.closest(".w-zoom")) return;
		const slot = slotFor(iconSize, appearance.showLabels);
		const measure = () => {
			const cols = Math.max(1, Math.floor((el.clientWidth + 4) / slot.w));
			const rows = Math.max(1, Math.floor(el.clientHeight / slot.h));
			const row = Math.floor(el.clientHeight / rows);
			setFit((f) => (f?.cols === cols && f.rows === rows && f.row === row ? f : { cols, rows, row }));
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(el);
		return () => observer.disconnect();
	}, [iconSize, appearance.showLabels]);

	useEffect(() => {
		if (!list) return;
		const open = () => {
			if (pendingAdd.delete(list)) setDraft({ title: "", url: "" });
		};
		open();
		window.addEventListener(ADD_EVENT, open);
		return () => window.removeEventListener(ADD_EVENT, open);
	}, [list]);

	const saveCustom = (data: { id?: string; title: string; url: string; icon?: string }): boolean => {
		const url = normalizeUrl(data.url);
		if (!url) {
			canvas.toast(t("网址无效，请检查后重试", "Invalid URL — please check and try again"));
			return false;
		}
		const title = data.title.trim() || hostname(url);
		const id = data.id;
		const icon = data.icon?.trim() || undefined;
		setSites((list) =>
			id
				? list.map((s) => {
						if (s.id !== id) return s;
						const next: NavSite = { id: s.id, title, url };
						if (icon) next.icon = icon;
						return next;
					})
				: [...list, icon ? { id: newId(), title, url, icon } : { id: newId(), title, url }],
		);
		canvas.toast(id ? t(`已更新「${title}」`, `Updated "${title}"`) : t(`已添加「${title}」`, `Added "${title}"`));
		return true;
	};

	const togglePreset = (preset: { title: string; url: string }) => {
		const key = urlKey(preset.url);
		const added = sites.some((s) => urlKey(s.url) === key);
		setSites((list) => (list.some((s) => urlKey(s.url) === key) ? list.filter((s) => urlKey(s.url) !== key) : [...list, { id: newId(), title: preset.title, url: preset.url }]));
		canvas.toast(added ? t(`已移除「${preset.title}」`, `Removed "${preset.title}"`) : t(`已添加「${preset.title}」`, `Added "${preset.title}"`));
	};

	/** 撤销 puts the tile back where it was, keeping whatever changed in between. */
	const removeSite = (s: NavSite) => {
		const index = sites.findIndex((x) => x.id === s.id);
		setSites((list) => list.filter((x) => x.id !== s.id));
		canvas.toast(t(`已移除「${s.title}」`, `Removed "${s.title}"`), {
			label: t("撤销", "Undo"),
			run: () => setSites((list) => (list.some((x) => x.id === s.id) ? list : [...list.slice(0, index), s, ...list.slice(index)])),
		});
	};

	const { orderedSites, dragId, itemProps } = useSiteDrag({
		sites,
		enabled: sites.length > 1,
		gridRef,
		onCommit: (next) => setSites(() => next),
	});

	return (
		<CardFrame
			icon="globe"
			tone="teal"
			bare
			title={list ? t("网站格子", "Site Grid") : t("网站", "Sites")}
			className="fun-col sites-body"
			actions={sites.length > 0 && <IconButton icon={Pencil} label={editing ? t("完成编辑", "Done") : t("编辑：点网站修改，拖动排序", "Edit: click to edit, drag to reorder")} active={editing} onClick={() => setEditing(!editing)} />}
		>
			<div ref={scrollRef} className="fun-scroll">
				<div
					ref={gridRef}
					className={`sites-grid${editing ? " editing" : ""}${fit ? " fit" : ""}`}
					style={{ ...iconVars, ...(fit ? { gridTemplateColumns: `repeat(${fit.cols}, minmax(0, 1fr))`, gridAutoRows: `${fit.row}px` } : {}) } as CSSProperties}
					onContextMenu={(e) =>
						addMenuSection(e, {
							fallback: true,
							items: [
								{ label: t("添加网站", "Add site"), icon: <Icon name="plus" size="s" />, run: () => setDraft({ title: "", url: "" }) },
								...(sites.length ? [{ label: editing ? t("完成编辑", "Done editing") : t("编辑网站", "Edit sites"), icon: <Icon name="pencil" size="s" />, hint: t("点网站修改 · 直接拖动排序", "Click to edit · drag to reorder"), run: () => setEditing(!editing) }] : []),
							],
						})
					}
				>
					{orderedSites.map((s) => {
						const brand = toolsForUrl(siteTools, s.url)[0];
						const tools = toolsForUrl(enabledTools, s.url);
						return (
							<a
								key={s.id}
								className={`site${dragId === s.id ? " dragging" : ""}`}
								href={s.url}
								target={target}
								rel="noreferrer"
								title={editing ? t(`点击编辑「${s.title}」，拖动排序`, `Click to edit "${s.title}", drag to reorder`) : `${s.title}\n${hostname(s.url)}`}
								onClick={
									editing
										? (e) => {
												e.preventDefault();
												setDraft({ id: s.id, title: s.title, url: s.url, icon: s.icon });
											}
										: undefined
								}
								{...itemProps(s)}
								onContextMenu={(e) =>
									addMenuSection(
										e,
										...siteMenu(s, {
											sameTab: !target,
											toast: canvas.toast,
											tools,
											mention,
											edit: () => setDraft({ id: s.id, title: s.title, url: s.url, icon: s.icon }),
											remove: () => removeSite(s),
										}),
									)
								}
							>
								<SiteIcon key={`${s.url}|${s.icon ?? ""}`} url={s.url} icon={s.icon} color={brand?.color ?? siteColor(s.url)} letter={brand?.icon ?? siteLetter(s.title, s.url)}>
									{tools.length > 0 && (
										<span className="badge-tool" title={t("AI 可调用：", "AI tools: ") + tools.map((x) => { const d = toolDisplay(x, locale); return `${d.site} · ${d.action}`; }).join(", ")}>
											<Icon name="zap" filled />
										</span>
									)}
									<span
										className="rm-site"
										role="button"
										tabIndex={-1}
										title={t(`移除「${s.title}」`, `Remove "${s.title}"`)}
										aria-label={t(`移除「${s.title}」`, `Remove "${s.title}"`)}
										onClick={(e) => {
											e.preventDefault();
											e.stopPropagation();
											removeSite(s);
										}}
									>
										<Icon name="x" />
									</span>
								</SiteIcon>
								<span className="site-name">{s.title}</span>
							</a>
						);
					})}
					{(!fit || sites.length < fit.cols * fit.rows) && (
						<button type="button" className="site" onClick={() => setDraft({ title: "", url: "" })}>
							<span className="site-icon add">
								<Icon name="plus" />
							</span>
							<span className="site-name">{t("添加", "Add")}</span>
						</button>
					)}
				</div>
			</div>
			{draft && (
				<AddSiteModal groupName={list ? t("网站格子", "Site Grid") : t("网站卡片", "Sites Card")} existing={sites} draft={draft} onClose={() => setDraft(undefined)} onSaveCustom={saveCustom} onTogglePreset={togglePreset} />
			)}
		</CardFrame>
	);
}
