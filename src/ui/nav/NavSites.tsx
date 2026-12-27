import { type KeyboardEvent, type MouseEvent as ReactMouseEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { newId } from "../../shared/db";
import {
	hasTopSitesAccess,
	hostname,
	loadNav,
	type NavGroup,
	type NavSite,
	normalizeUrl,
	onNavChange,
	requestTopSitesAccess,
	siteColor,
	siteLetter,
	TOP_SITES_GROUP,
	topSites,
	topSitesName,
	updateNav,
} from "../../shared/nav";
import { toolDisplay } from "../../shared/sitetools/i18n";
import { toolsForUrl } from "../../shared/sitetools/store";
import { useBi, useLocale } from "../hooks";
import { addMenuSection } from "../shell/ContextMenu";
import { useShell } from "../shell/context";
import { useGridColumns } from "../useGridColumns";
import { Icon } from "../shell/Icon";
import type { Reference } from "../thread/session";
import { AddSiteModal, type SiteModalDraft } from "./AddSiteModal";
import { SiteIcon } from "./SiteIcon";
import { siteMenu } from "./siteMenu";
import { reorderSiteList, useSiteDrag } from "./useSiteDrag";

const ACTIVE_GROUP_KEY = "tokeny-nav-group";

interface GroupDraft {
	id?: string;
	name: string;
}

export const moveItem = reorderSiteList;

/**
 * 网站导航: group switcher + `.nav-grid`. Shows at most `rows` rows (Infinity = all); the last visible slot then
 * becomes a "+N 更多" tile. In the customize view tiles can be removed, edited (click) and reordered (drag).
 */
export function NavSites({ rows, expanded, onToggleExpand, onLayout }: { rows: number; expanded: boolean; onToggleExpand: () => void; onLayout: () => void }) {
	const { view, appearance, siteTools, enabledToolIds, toast, go, references, setReferences } = useShell();
	const locale = useLocale();
	const t = useBi();
	const topLabel = topSitesName(locale);
	const customize = view === "customize";
	const [groups, setGroups] = useState<NavGroup[]>();
	useEffect(() => {
		let alive = true;
		const refresh = () => void loadNav().then((v) => alive && setGroups(v));
		refresh();
		const off = onNavChange(refresh);
		return () => {
			alive = false;
			off();
		};
	}, []);
	const [activeId, setActiveId] = useState(() => localStorage.getItem(ACTIVE_GROUP_KEY) ?? "");
	const [top, setTop] = useState<NavSite[]>([]);
	const [topAccess, setTopAccess] = useState<boolean>();
	const [siteDraft, setSiteDraft] = useState<SiteModalDraft>();
	const [groupDraft, setGroupDraft] = useState<GroupDraft>();
	const gridRef = useRef<HTMLDivElement>(null);

	const list = groups ?? [];
	const isTop = activeId === TOP_SITES_GROUP;
	const group = isTop ? undefined : (list.find((g) => g.id === activeId) ?? list[0]);
	const sites = isTop ? top : (group?.sites ?? []);
	const editable = !!group;
	const enabledTools = useMemo(() => siteTools.filter((x) => enabledToolIds.has(x.id)), [siteTools, enabledToolIds]);

	useEffect(() => {
		if (!isTop) return;
		let alive = true;
		void (async () => {
			const ok = await hasTopSitesAccess();
			if (!alive) return;
			setTopAccess(ok);
			if (!ok) return;
			const found = await topSites();
			if (alive) setTop(found);
		})();
		return () => {
			alive = false;
		};
	}, [isTop]);

	const grantTopSites = async () => {
		if (!(await requestTopSitesAccess())) return toast(t("未授权读取最常访问的网站", "Top Sites permission not granted"));
		setTopAccess(true);
		setTop(await topSites());
	};

	const select = (id: string) => {
		setActiveId(id);
		localStorage.setItem(ACTIVE_GROUP_KEY, id);
		setSiteDraft(undefined);
	};

	const saveGroups = (fn: (gs: NavGroup[]) => NavGroup[]) => {
		setGroups((prev) => (prev ? fn(prev) : prev));
		void updateNav(fn).then(setGroups);
	};
	const saveSites = (fn: (sites: NavSite[]) => NavSite[]) => {
		if (!group) return;
		const groupId = group.id;
		saveGroups((gs) => gs.map((g) => (g.id === groupId ? { ...g, sites: fn(g.sites) } : g)));
	};
	/** Remove a tile; the toast's 撤销 puts it back at the same position (re-read, so other edits in between survive). */
	const removeSite = (s: NavSite) => {
		if (!group) return;
		const groupId = group.id;
		const index = group.sites.findIndex((x) => x.id === s.id);
		saveSites((list) => list.filter((x) => x.id !== s.id));
		toast(t(`已移除「${s.title}」`, `Removed "${s.title}"`), {
			label: t("撤销", "Undo"),
			run: () =>
				void updateNav((gs) =>
					gs.map((g) => (g.id !== groupId || g.sites.some((x) => x.id === s.id) ? g : { ...g, sites: [...g.sites.slice(0, index), s, ...g.sites.slice(index)] })),
				).then(setGroups),
		});
	};

	const saveCustomSite = (data: { id?: string; title: string; url: string; icon?: string }): boolean => {
		const url = normalizeUrl(data.url);
		if (!url) {
			toast(t("网址无效，请检查后重试", "Invalid URL — please check and try again"));
			return false;
		}
		const title = data.title.trim() || hostname(url);
		const id = data.id;
		const icon = data.icon?.trim() || undefined;
		saveSites((s) =>
			id
				? s.map((x) => {
						if (x.id !== id) return x;
						const next: NavSite = { id: x.id, title, url };
						if (icon) next.icon = icon;
						return next;
					})
				: [...s, icon ? { id: newId(), title, url, icon } : { id: newId(), title, url }],
		);
		toast(id ? t(`已更新「${title}」`, `Updated "${title}"`) : t(`已添加「${title}」`, `Added "${title}"`));
		return true;
	};

	const togglePresetSite = (preset: { title: string; url: string }) => {
		const keyOf = (raw: string) => {
			try {
				const u = new URL(raw);
				return `${u.hostname.replace(/^www\./, "").toLowerCase()}${u.pathname.replace(/\/+$/, "")}`;
			} catch {
				return raw.trim().toLowerCase();
			}
		};
		const targetKey = keyOf(preset.url);
		const exists = sites.some((x) => keyOf(x.url) === targetKey);
		if (exists) {
			saveSites((s) => s.filter((x) => keyOf(x.url) !== targetKey));
			toast(t(`已从当前分组移除「${preset.title}」`, `Removed "${preset.title}" from group`));
		} else {
			saveSites((s) => [...s, { id: newId(), title: preset.title, url: preset.url }]);
			toast(t(`已添加「${preset.title}」`, `Added "${preset.title}"`));
		}
	};

	const commitGroup = () => {
		if (!groupDraft) return;
		const name = groupDraft.name.trim();
		const id = groupDraft.id;
		setGroupDraft(undefined);
		if (!name) return;
		if (id) return saveGroups((gs) => gs.map((g) => (g.id === id ? { ...g, name } : g)));
		const created: NavGroup = { id: newId(), name, sites: [] };
		saveGroups((gs) => [...gs, created]);
		select(created.id);
	};

	const removeGroup = (g: NavGroup) => {
		if (g.sites.length && !confirm(t(`删除分组「${g.name}」及其中的 ${g.sites.length} 个网站？`, `Delete group "${g.name}" and its ${g.sites.length} sites?`))) return;
		saveGroups((gs) => gs.filter((x) => x.id !== g.id));
		select(list.find((x) => x.id !== g.id)?.id ?? "");
	};

	const escapeTo = (cancel: () => void) => (e: KeyboardEvent) => {
		if (e.key !== "Escape") return;
		e.preventDefault();
		cancel();
	};

	const tileCount = sites.length + (editable ? 1 : 0);
	const cols = useGridColumns(gridRef, appearance.navCols, Math.max(74, appearance.iconSize + 22));
	const totalRows = Math.ceil(tileCount / cols);
	const folded = rows < totalRows;
	const visible = folded ? Math.max(0, rows * cols - 1) : tileCount;
	const hiddenSites = sites.length - visible;

	useLayoutEffect(onLayout, [cols, group?.id, isTop, tileCount, topAccess, groups === undefined, !!siteDraft, !!groupDraft]);

	const { orderedSites, dragId, itemProps } = useSiteDrag({
		sites,
		enabled: editable && sites.length > 1,
		gridRef,
		onCommit: (next) => saveSites(() => next),
	});

	const mention = (refs: Reference[]) => setReferences([...references, ...refs.filter((r) => !references.some((x) => x.id === r.id))]);
	const navMenu = (e: ReactMouseEvent) =>
		addMenuSection(e, {
			fallback: true,
			title: isTop ? topLabel : group?.name,
			items: [
				...(group ? [{ label: t(`添加网站到「${group.name}」`, `Add site to "${group.name}"`), icon: <Icon name="plus" size="s" />, run: () => setSiteDraft({ title: "", url: "" }) }] : []),
				{ label: t("新建分组", "New group"), icon: <Icon name="layers" size="s" />, run: () => setGroupDraft({ name: "" }) },
				{ label: t("定制网站导航", "Customize navigation"), icon: <Icon name="layout" size="s" />, hint: t("排序 · 列数", "Order · columns"), run: () => go("customize") },
			],
		});

	return (
		<section className="section" onContextMenu={navMenu}>
			<div className="sec-head">
				<div className="seg">
					{list.map((g) => {
						const on = !isTop && g.id === group?.id;
						return (
							<button
								key={g.id}
								type="button"
								className={on ? "on" : undefined}
								title={customize ? t("双击重命名", "Double-click to rename") : undefined}
								onClick={() => select(g.id)}
								onDoubleClick={customize ? () => setGroupDraft({ id: g.id, name: g.name }) : undefined}
							>
								{g.name}
								{customize && on && list.length > 1 && (
									<span
										className="seg-x"
										role="button"
										title={t("删除分组", "Delete group")}
										onClick={(e) => {
											e.stopPropagation();
											removeGroup(g);
										}}
									>
										<Icon name="x" size="s" />
									</span>
								)}
							</button>
						);
					})}
					<button type="button" className={isTop ? "on" : undefined} onClick={() => select(TOP_SITES_GROUP)}>
						{topLabel}
					</button>
				</div>
				{groupDraft ? (
					<form
						className="nav-name"
						onSubmit={(e) => {
							e.preventDefault();
							commitGroup();
						}}
					>
						<input
							className="inp"
							autoFocus
							placeholder={groupDraft.id ? t("分组名称", "Group name") : t("新分组名称", "New group name")}
							value={groupDraft.name}
							onChange={(e) => setGroupDraft({ ...groupDraft, name: e.target.value })}
							onKeyDown={escapeTo(() => setGroupDraft(undefined))}
							onBlur={commitGroup}
						/>
					</form>
				) : (
					<button type="button" className="ib sm" title={t("新建分组", "New group")} onClick={() => setGroupDraft({ name: "" })}>
						<Icon name="plus" size="s" />
					</button>
				)}
				{customize && editable && (
					<div className="right">
						<span className="meta">{t("拖动排序 · 点击编辑 · × 移除", "Drag to reorder · Click to edit · × remove")}</span>
					</div>
				)}
			</div>

			<div ref={gridRef} className="nav-grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
				{isTop && topAccess === false && (
					<button type="button" className="nav-note" onClick={() => void grantTopSites()}>
						<Icon name="history" size="s" />
						{t("允许 TokenyTab 读取你最常访问的网站", "Allow TokenyTab to read your most visited sites")}
					</button>
				)}
				{isTop && topAccess && top.length === 0 && <div className="nav-note">{t("还没有足够的浏览记录", "Not enough browsing history yet")}</div>}
				{orderedSites.slice(0, Math.min(visible, orderedSites.length)).map((s) => {
					const brand = toolsForUrl(siteTools, s.url)[0];
					const tools = toolsForUrl(enabledTools, s.url);
					return (
						<a
							key={s.id}
							className={`site${dragId === s.id ? " dragging" : ""}`}
							href={s.url}
							title={`${s.title}\n${hostname(s.url)}`}
							onClick={
								customize && editable
									? (e) => {
											e.preventDefault();
											setSiteDraft({ id: s.id, title: s.title, url: s.url, icon: s.icon });
										}
									: undefined
							}
							{...itemProps(s)}
							onContextMenu={(e) =>
								addMenuSection(
									e,
									...siteMenu(s, {
										sameTab: true,
										toast,
										tools,
										mention,
										edit: editable ? () => setSiteDraft({ id: s.id, title: s.title, url: s.url, icon: s.icon }) : undefined,
										remove: editable ? () => removeSite(s) : undefined,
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
								{editable && (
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
								)}
							</SiteIcon>
							<span className="site-name">{s.title}</span>
						</a>
					);
				})}
				{editable && visible > sites.length && (
					<button type="button" className="site" onClick={() => setSiteDraft({ title: "", url: "" })}>
						<span className="site-icon add">
							<Icon name="plus" size="l" />
						</span>
						<span className="site-name">{t("添加", "Add")}</span>
					</button>
				)}
				{(folded || expanded) && (
					<button type="button" className="site more" onClick={onToggleExpand} title={folded ? t(`展开其余 ${hiddenSites} 个网站`, `Show ${hiddenSites} more sites`) : t("收起多余行", "Collapse extra rows")}>
						<span className="site-icon">{folded ? `+${hiddenSites}` : <Icon name="chevu" size="l" />}</span>
						<span className="site-name">{folded ? t("更多", "More") : t("收起", "Less")}</span>
					</button>
				)}
			</div>

			{siteDraft && group && (
				<AddSiteModal
					groupName={group.name}
					existing={sites}
					draft={siteDraft}
					onClose={() => setSiteDraft(undefined)}
					onSaveCustom={saveCustomSite}
					onTogglePreset={togglePresetSite}
				/>
			)}
		</section>
	);
}
