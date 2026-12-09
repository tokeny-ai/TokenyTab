import { type ChangeEvent, type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { findBrandIcon } from "../../shared/brandIcons";
import { hostname, type NavSite, normalizeUrl, siteColor, siteLetter } from "../../shared/nav";
import { type DiscoveredIcon, discoverSiteMeta, inlineIconAsDataUrl, readUploadedIcon } from "../../shared/siteIconFetch";
import { PRESET_CATEGORIES, presetCategoryLabel, presetSitesForLocale, type PresetSite } from "../../shared/sitePresets";
import { useBi, useLocale } from "../hooks";
import { Icon } from "../shell/Icon";
import { SiteIcon } from "./SiteIcon";

export interface SiteModalDraft {
	/** Present when editing an existing site; omitted when adding new sites. */
	id?: string;
	title: string;
	url: string;
	icon?: string;
}

const ALL = "全部";
const CATS = [ALL, ...PRESET_CATEGORIES] as const;

/** Normalize a URL to a host+path key so already-added presets match regardless of trailing slash / www. */
export function urlKey(url: string): string {
	try {
		const u = new URL(url);
		return `${u.hostname.replace(/^www\./, "").toLowerCase()}${u.pathname.replace(/\/+$/, "")}`;
	} catch {
		return url.trim().toLowerCase();
	}
}

/**
 * Modal for adding or editing navigation sites. Supports custom icon upload and automatic/manual
 * icon scraping directly from the target website, plus a searchable library of popular presets.
 */
export function AddSiteModal({
	groupName,
	existing,
	draft,
	onClose,
	onSaveCustom,
	onTogglePreset,
}: {
	groupName: string;
	existing: NavSite[];
	draft: SiteModalDraft;
	onClose: () => void;
	onSaveCustom: (data: { id?: string; title: string; url: string; icon?: string }) => boolean;
	onTogglePreset: (site: { title: string; url: string }) => void;
}) {
	const locale = useLocale();
	const t = useBi();
	const presetSites = useMemo(() => presetSitesForLocale(locale), [locale]);
	const presetByKey = useMemo(() => {
		const map = new Map<string, PresetSite>();
		for (const p of presetSites) map.set(urlKey(p.url), p);
		return map;
	}, [presetSites]);
	const editing = !!draft.id;
	const [title, setTitle] = useState(draft.title);
	const [titleTouched, setTitleTouched] = useState(() => Boolean(draft.id && draft.title.trim()));
	const [url, setUrl] = useState(draft.url);
	const [icon, setIcon] = useState<string | undefined>(draft.icon);
	const [iconTouched, setIconTouched] = useState(!!draft.icon);
	const [scraping, setScraping] = useState(false);
	const [saving, setSaving] = useState(false);
	const [iconHint, setIconHint] = useState<string>();
	const [candidates, setCandidates] = useState<DiscoveredIcon[]>([]);
	const [query, setQuery] = useState("");
	const [cat, setCat] = useState<string>(ALL);

	const titleRef = useRef(title);
	titleRef.current = title;
	const titleTouchedRef = useRef(titleTouched);
	titleTouchedRef.current = titleTouched;
	const iconTouchedRef = useRef(iconTouched);
	iconTouchedRef.current = iconTouched;

	const fileRef = useRef<HTMLInputElement>(null);
	const scrapeCtrl = useRef<AbortController | null>(null);
	const lastAutoUrl = useRef<string>(editing ? normalizeUrl(draft.url) ?? "" : "");

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape") return;
			e.preventDefault();
			e.stopPropagation();
			onClose();
		};
		window.addEventListener("keydown", onKey, true);
		return () => {
			window.removeEventListener("keydown", onKey, true);
			scrapeCtrl.current?.abort();
		};
	}, [onClose]);

	const normalizedUrl = useMemo(() => normalizeUrl(url), [url]);
	const validDomain = useMemo(() => {
		if (!normalizedUrl) return false;
		try {
			const u = new URL(normalizedUrl);
			return /^https?:$/i.test(u.protocol) && (u.hostname.includes(".") || u.hostname === "localhost");
		} catch {
			return false;
		}
	}, [normalizedUrl]);

	const applyAutoTitle = useCallback((candidate: string | undefined, mode: "auto" | "manual") => {
		if (!candidate) return false;
		const canFill = mode === "manual" ? !titleTouchedRef.current || !titleRef.current.trim() : !titleTouchedRef.current;
		if (!canFill) return false;
		setTitle(candidate);
		titleRef.current = candidate;
		return true;
	}, []);

	const runScrape = useCallback(
		async (targetUrl: string, mode: "auto" | "manual") => {
			scrapeCtrl.current?.abort();
			const ctrl = new AbortController();
			scrapeCtrl.current = ctrl;
			setScraping(true);
			if (mode === "manual") setIconHint(t("正在从网站获取标题与高清图标…", "Fetching title & high-res icons from site…"));

			const presetTitle = presetByKey.get(urlKey(targetUrl))?.title;
			if (presetTitle) applyAutoTitle(presetTitle, mode);

			try {
				const meta = await discoverSiteMeta(targetUrl, ctrl.signal, (earlyTitle) => {
					// Prefer curated short preset name for exact root matches; otherwise fill live page title immediately.
					if (!presetTitle) applyAutoTitle(earlyTitle, mode);
				});
				if (ctrl.signal.aborted) return;
				const resolvedTitle = presetTitle ?? meta.title;
				const filledTitle = applyAutoTitle(resolvedTitle, mode);
				const found = meta.icons;
				setCandidates(found);
				if (found.length === 0) {
					if (filledTitle && resolvedTitle) {
						setIconHint(t(`已自动获取标题「${resolvedTitle}」`, `Auto-fetched title "${resolvedTitle}"`));
					} else {
						setIconHint(mode === "manual" ? t("未获取到可用图标，你可以上传本地图片", "No icons found — you can upload a local image") : undefined);
					}
					return;
				}
				const best = found[0];
				const bestSize = best.isSvg ? 256 : Math.max(best.width, best.height);
				const hasBrand = !!findBrandIcon(hostname(targetUrl));
				if (mode === "manual") {
					setIcon(best.url);
					setIconTouched(true);
					setIconHint(
						filledTitle && resolvedTitle
							? t(`已获取标题「${resolvedTitle}」与 ${found.length} 个图标，可点击缩略图切换`, `Fetched title "${resolvedTitle}" & ${found.length} icons`)
							: t(`已采集到 ${found.length} 个图标，可点击下方缩略图切换`, `Found ${found.length} icons — click a thumbnail below to switch`),
					);
				} else if (!iconTouchedRef.current && !hasBrand && bestSize >= 64) {
					setIcon(best.url);
					setIconHint(
						filledTitle && resolvedTitle
							? t(`已自动获取标题「${resolvedTitle}」与 ${found.length} 个候选图标`, `Auto-fetched "${resolvedTitle}" & ${found.length} icons`)
							: t(`已自动采集 ${found.length} 个候选图标`, `Auto-fetched ${found.length} icon candidates`),
					);
				} else {
					setIconHint(
						filledTitle && resolvedTitle
							? t(`已自动获取标题「${resolvedTitle}」与 ${found.length} 个候选图标，点击即可选用`, `Auto-fetched "${resolvedTitle}" & ${found.length} icon candidates`)
							: t(`已自动采集 ${found.length} 个候选图标，点击即可选用`, `Found ${found.length} icon candidates — click any to use`),
					);
				}
			} catch {
				if (!ctrl.signal.aborted && mode === "manual") setIconHint(t("获取失败，请检查网址或手动填写", "Fetch failed — check the URL or fill in manually"));
			} finally {
				if (!ctrl.signal.aborted) setScraping(false);
			}
		},
		[applyAutoTitle, presetByKey, t],
	);

	// Automatic debounced scraping whenever the user enters or changes to a valid domain URL.
	useEffect(() => {
		if (!validDomain || !normalizedUrl) return;
		if (normalizedUrl !== lastAutoUrl.current && !titleTouchedRef.current) {
			const preset = presetByKey.get(urlKey(normalizedUrl));
			const nextTitle = preset?.title ?? "";
			setTitle(nextTitle);
			titleRef.current = nextTitle;
		}
		if (normalizedUrl === lastAutoUrl.current) return;
		const timer = setTimeout(() => {
			lastAutoUrl.current = normalizedUrl;
			void runScrape(normalizedUrl, "auto");
		}, 380);
		return () => clearTimeout(timer);
	}, [validDomain, normalizedUrl, presetByKey, runScrape]);

	const onPickFile = async (e: ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		e.target.value = "";
		if (!file) return;
		try {
			const dataUrl = await readUploadedIcon(file);
			setIcon(dataUrl);
			setIconTouched(true);
			setIconHint(t(`已上传自定义图标（${file.name}）`, `Uploaded custom icon (${file.name})`));
		} catch (err) {
			setIconHint((err as Error).message || t("上传图标失败", "Failed to upload icon"));
		}
	};

	const existingKeys = useMemo(() => new Set(existing.map((s) => urlKey(s.url))), [existing]);

	const q = query.trim().toLowerCase();
	const filtered = useMemo(
		() =>
			presetSites.filter((p) => {
				if (cat !== ALL && p.category !== cat) return false;
				if (!q) return true;
				return `${p.title} ${p.desc} ${p.category} ${presetCategoryLabel(p.category, "en")} ${hostname(p.url)} ${p.keywords ?? ""}`.toLowerCase().includes(q);
			}),
		[presetSites, cat, q],
	);

	const counts = useMemo(() => {
		const map = new Map<string, number>([[ALL, presetSites.length]]);
		for (const c of PRESET_CATEGORIES) map.set(c, 0);
		for (const p of presetSites) map.set(p.category, (map.get(p.category) ?? 0) + 1);
		return map;
	}, [presetSites]);

	const submitCustom = async (e: FormEvent) => {
		e.preventDefault();
		if (saving) return;
		const normalized = normalizeUrl(url);
		if (!normalized) {
			onSaveCustom({ id: draft.id, title, url, icon });
			return;
		}
		scrapeCtrl.current?.abort();
		setScraping(false);
		setSaving(true);
		try {
			let resolvedTitle = title.trim() || presetByKey.get(urlKey(normalized))?.title || "";
			let pickedIcon = icon;
			const hasBrand = !!findBrandIcon(hostname(normalized));
			// If the user pasted a URL and pressed Enter immediately before auto-fetch finished, fetch title & icon on the spot!
			if (!resolvedTitle || (!pickedIcon && !iconTouched && !hasBrand)) {
				const quickCtrl = new AbortController();
				const quickTimer = setTimeout(() => quickCtrl.abort(), 2600);
				try {
					const meta = await discoverSiteMeta(normalized, quickCtrl.signal);
					if (!resolvedTitle && meta.title) resolvedTitle = meta.title;
					if (!pickedIcon && !iconTouched && !hasBrand && meta.icons.length > 0) {
						const best = meta.icons[0];
						const bestSize = best.isSvg ? 256 : Math.max(best.width, best.height);
						if (bestSize >= 64) pickedIcon = best.url;
					}
				} catch {
					/* fall back to hostname */
				} finally {
					clearTimeout(quickTimer);
				}
			}
			// Cache scraped remote icons into compact local data URLs so they stay fast & available offline.
			const finalIcon = pickedIcon ? await inlineIconAsDataUrl(pickedIcon) : undefined;
			const ok = onSaveCustom({
				id: draft.id,
				title: resolvedTitle || hostname(normalized),
				url: normalized,
				icon: finalIcon,
			});
			if (!ok) return;
			if (editing) onClose();
			else {
				setTitle("");
				setTitleTouched(false);
				setUrl("");
				setIcon(undefined);
				setIconTouched(false);
				setCandidates([]);
				setIconHint(undefined);
				lastAutoUrl.current = "";
			}
		} finally {
			setSaving(false);
		}
	};

	const renderPreset = (p: PresetSite) => {
		const added = existingKeys.has(urlKey(p.url));
		return (
			<button
				key={p.url}
				type="button"
				className={`preset-card${added ? " on" : ""}`}
				aria-pressed={added}
				title={`${p.title} · ${hostname(p.url)}\n${added ? t("点击从当前分组移除", "Click to remove from group") : t("点击添加到当前分组", "Click to add to group")}`}
				onClick={() => onTogglePreset({ title: p.title, url: p.url })}
			>
				<SiteIcon url={p.url} color={p.color ?? siteColor(p.url)} letter={siteLetter(p.title, p.url)} />
				<span className="preset-info">
					<b className="ellipsis">{p.title}</b>
					<span className="meta ellipsis">{p.desc}</span>
				</span>
				<span className="preset-mark" aria-hidden>
					<Icon name={added ? "check" : "plus"} size="s" />
				</span>
			</button>
		);
	};

	const previewUrl = normalizedUrl ?? "https://example.com";

	return createPortal(
		<>
			<div className="modal-backdrop" onClick={onClose} />
			<section className={`modal add-site-modal${editing ? " edit-only" : ""}`} role="dialog" aria-modal="true" aria-label={editing ? t("编辑网站", "Edit site") : t("添加网站", "Add site")}>
				<header className="asm-head">
					<span className="drawer-ico">
						<Icon name={editing ? "pencil" : "globe"} />
					</span>
					<div className="grow">
						<h2>{editing ? t("编辑网站", "Edit Site") : t(`添加网站到「${groupName}」`, `Add Site to "${groupName}"`)}</h2>
						{!editing && <p className="meta">{t(`自定义输入网址，或直接从下方 ${presetSites.length} 个常用网站中一键添加`, `Enter any URL or pick from ${presetSites.length} popular sites below`)}</p>}
					</div>
					<button type="button" className="ib" title={t("关闭", "Close")} aria-label={t("关闭", "Close")} onClick={onClose}>
						<Icon name="x" size="l" />
					</button>
				</header>

				<form className="asm-custom" onSubmit={(e) => void submitCustom(e)}>
					<input
						className="inp asm-name"
						autoFocus={editing}
						placeholder={
							scraping && !title.trim()
								? t("正在获取标题…", "Fetching title…")
								: t("网站名称（自动获取）", "Site name (auto-fetched)")
						}
						value={title}
						onChange={(e) => {
							const v = e.target.value;
							setTitle(v);
							setTitleTouched(v.trim().length > 0);
						}}
					/>
					<input
						className="inp grow"
						placeholder={t("输入网址，如 zhihu.com 或 https://…", "Enter URL, e.g. github.com or https://…")}
						value={url}
						onChange={(e) => {
							const v = e.target.value;
							setUrl(v);
							// If the user clears the URL input and hadn't manually typed a custom title, clear the auto-filled title too.
							if (!v.trim() && !titleTouchedRef.current) {
								setTitle("");
								lastAutoUrl.current = "";
							}
						}}
					/>
					<button type="submit" className="btn primary" disabled={!url.trim() || saving}>
						<Icon name={editing ? "check" : "plus"} size="s" />
						{saving ? t("获取并保存…", "Saving…") : editing ? t("保存修改", "Save") : t("添加网址", "Add URL")}
					</button>
				</form>

				{(editing || validDomain || !!icon || candidates.length > 0) && (
					<div className="asm-icon-sec">
						<div className="asm-icon-row">
							<div className="asm-icon-preview">
								<SiteIcon url={previewUrl} icon={icon} color={siteColor(previewUrl)} letter={siteLetter(title, previewUrl)} />
							</div>
							<div className="asm-icon-main grow">
								<div className="asm-icon-acts">
									<input
										ref={fileRef}
										type="file"
										accept="image/*,.ico,.svg"
										hidden
										onChange={(e) => void onPickFile(e)}
									/>
									<button type="button" className="btn sm" onClick={() => fileRef.current?.click()}>
										<Icon name="upload" size="s" />
										{t("上传图标", "Upload Icon")}
									</button>
									<button
										type="button"
										className="btn sm"
										disabled={!validDomain || scraping}
										title={t("从该网站自动获取标题与高清图标", "Fetch title and high-res icons from the website")}
										onClick={() => normalizedUrl && void runScrape(normalizedUrl, "manual")}
									>
										<Icon name="refresh" size="s" />
										{scraping ? t("获取中…", "Fetching…") : t("从网站获取", "Fetch from site")}
									</button>
									{icon && (
										<button
											type="button"
											className="btn ghost sm"
											onClick={() => {
												setIcon(undefined);
												setIconTouched(true);
												setIconHint(t("已恢复自动匹配图标", "Reset to auto icon"));
											}}
										>
											{t("恢复默认", "Reset")}
										</button>
									)}
								</div>
								<div className="meta asm-icon-hint">
									{iconHint ?? t("输入网址会自动获取网站标题与图标，也支持手动修改或上传本地图片", "Auto-fetches site title & icon from URL, or edit manually / upload an image")}
								</div>
							</div>
						</div>

						{candidates.length > 0 && (
							<div className="asm-cands" role="listbox" aria-label={t("采集到的网站图标", "Fetched site icons")}>
								{candidates.map((c) => {
									const selected = icon === c.url;
									const badge = c.isSvg ? "SVG" : `${c.width}×${c.height}`;
									return (
										<button
											key={c.url}
											type="button"
											role="option"
											aria-selected={selected}
											className={`asm-cand${selected ? " on" : ""}`}
											title={`${c.label} (${badge})\n${c.url}`}
											onClick={() => {
												setIcon(c.url);
												setIconTouched(true);
												setIconHint(t(`已选用：${c.label}（${badge}）`, `Selected: ${c.label} (${badge})`));
											}}
										>
											<img src={c.url} alt="" referrerPolicy="no-referrer" draggable={false} />
											<span>{badge}</span>
										</button>
									);
								})}
							</div>
						)}
					</div>
				)}

				{!editing && (
					<>
						<div className="asm-toolbar">
							<label className="search asm-search">
								<Icon name="search" size="s" />
								<input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("搜索网站：名称、拼音、域名、分类…", "Search sites by name, domain, category…")} />
								{query && (
									<button type="button" className="ib sm" aria-label={t("清空", "Clear")} onClick={() => setQuery("")}>
										<Icon name="x" size="s" />
									</button>
								)}
							</label>
							<div className="cats asm-cats">
								{CATS.map((c) => (
									<button type="button" key={c} className={c === cat ? "on" : ""} onClick={() => setCat(c)}>
										{c === ALL ? t("全部", "All") : presetCategoryLabel(c, locale)}
										<b>{counts.get(c) ?? 0}</b>
									</button>
								))}
							</div>
						</div>

						<div className="asm-body">
							{filtered.length === 0 ? (
								<div className="empty-tools">
									{t(`没有找到匹配「${query.trim()}」的内置网站 · 可直接在上方输入框添加任意网址`, `No built-in sites match "${query.trim()}" — enter any URL above to add it.`)}
								</div>
							) : cat === ALL && !q ? (
								PRESET_CATEGORIES.map((category) => {
									const items = filtered.filter((p) => p.category === category);
									if (!items.length) return null;
									return (
										<div key={category} className="asm-sec">
											<div className="asm-sec-head">
												<h3>{presetCategoryLabel(category, locale)}</h3>
												<span className="meta">{items.length}</span>
											</div>
											<div className="preset-grid">{items.map(renderPreset)}</div>
										</div>
									);
								})
							) : (
								<div className="preset-grid">{filtered.map(renderPreset)}</div>
							)}
						</div>
					</>
				)}
			</section>
		</>,
		document.body,
	);
}
