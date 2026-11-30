import { type ChangeEvent, type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { findBrandIcon } from "../../shared/brandIcons";
import { hostname, type NavSite, normalizeUrl, siteColor, siteLetter } from "../../shared/nav";
import { type DiscoveredIcon, discoverSiteIcons, inlineIconAsDataUrl, readUploadedIcon } from "../../shared/siteIconFetch";
import { PRESET_CATEGORIES, PRESET_SITES, type PresetSite } from "../../shared/sitePresets";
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
	const editing = !!draft.id;
	const [title, setTitle] = useState(draft.title);
	const [url, setUrl] = useState(draft.url);
	const [icon, setIcon] = useState<string | undefined>(draft.icon);
	const [iconTouched, setIconTouched] = useState(!!draft.icon);
	const [scraping, setScraping] = useState(false);
	const [saving, setSaving] = useState(false);
	const [iconHint, setIconHint] = useState<string>();
	const [candidates, setCandidates] = useState<DiscoveredIcon[]>([]);
	const [query, setQuery] = useState("");
	const [cat, setCat] = useState<string>(ALL);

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

	const runScrape = useCallback(
		async (targetUrl: string, mode: "auto" | "manual") => {
			scrapeCtrl.current?.abort();
			const ctrl = new AbortController();
			scrapeCtrl.current = ctrl;
			setScraping(true);
			if (mode === "manual") setIconHint("正在从网站采集高清图标…");
			try {
				const found = await discoverSiteIcons(targetUrl, ctrl.signal);
				if (ctrl.signal.aborted) return;
				setCandidates(found);
				if (found.length === 0) {
					setIconHint(mode === "manual" ? "未采集到可用图标，你可以上传本地图片" : undefined);
					return;
				}
				const best = found[0];
				const bestSize = best.isSvg ? 256 : Math.max(best.width, best.height);
				const hasBrand = !!findBrandIcon(hostname(targetUrl));
				// Manual click always picks the sharpest candidate immediately; auto mode picks it when the site
				// has no built-in vector brand icon and the user hasn't manually set an icon yet.
				if (mode === "manual") {
					setIcon(best.url);
					setIconTouched(true);
					setIconHint(`已采集到 ${found.length} 个图标，可点击下方缩略图切换`);
				} else if (!iconTouched && !hasBrand && bestSize >= 64) {
					setIcon(best.url);
					setIconHint(`已自动采集 ${found.length} 个候选图标`);
				} else {
					setIconHint(`已自动采集 ${found.length} 个候选图标，点击即可选用`);
				}
			} catch {
				if (!ctrl.signal.aborted && mode === "manual") setIconHint("采集失败，请检查网址或改用本地上传");
			} finally {
				if (!ctrl.signal.aborted) setScraping(false);
			}
		},
		[iconTouched],
	);

	// Automatic debounced scraping whenever the user enters or changes to a valid domain URL.
	useEffect(() => {
		if (!validDomain || !normalizedUrl) return;
		if (normalizedUrl === lastAutoUrl.current) return;
		const timer = setTimeout(() => {
			lastAutoUrl.current = normalizedUrl;
			void runScrape(normalizedUrl, "auto");
		}, 650);
		return () => clearTimeout(timer);
	}, [validDomain, normalizedUrl, runScrape]);

	const onPickFile = async (e: ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		e.target.value = "";
		if (!file) return;
		try {
			const dataUrl = await readUploadedIcon(file);
			setIcon(dataUrl);
			setIconTouched(true);
			setIconHint(`已上传自定义图标（${file.name}）`);
		} catch (err) {
			setIconHint((err as Error).message || "上传图标失败");
		}
	};

	const existingKeys = useMemo(() => new Set(existing.map((s) => urlKey(s.url))), [existing]);

	const q = query.trim().toLowerCase();
	const filtered = useMemo(
		() =>
			PRESET_SITES.filter((p) => {
				if (cat !== ALL && p.category !== cat) return false;
				if (!q) return true;
				return `${p.title} ${p.desc} ${p.category} ${hostname(p.url)} ${p.keywords ?? ""}`.toLowerCase().includes(q);
			}),
		[cat, q],
	);

	const counts = useMemo(() => {
		const map = new Map<string, number>([[ALL, PRESET_SITES.length]]);
		for (const c of PRESET_CATEGORIES) map.set(c, 0);
		for (const p of PRESET_SITES) map.set(p.category, (map.get(p.category) ?? 0) + 1);
		return map;
	}, []);

	const submitCustom = async (e: FormEvent) => {
		e.preventDefault();
		if (saving) return;
		const normalized = normalizeUrl(url);
		if (!normalized) {
			onSaveCustom({ id: draft.id, title, url, icon });
			return;
		}
		setSaving(true);
		try {
			// Cache scraped remote icons into compact local data URLs so they stay fast & available offline.
			const finalIcon = icon ? await inlineIconAsDataUrl(icon) : undefined;
			const ok = onSaveCustom({
				id: draft.id,
				title: title.trim() || hostname(normalized),
				url: normalized,
				icon: finalIcon,
			});
			if (!ok) return;
			if (editing) onClose();
			else {
				setTitle("");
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
				title={`${p.title} · ${hostname(p.url)}\n${added ? "点击从当前分组移除" : "点击添加到当前分组"}`}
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
			<section className={`modal add-site-modal${editing ? " edit-only" : ""}`} role="dialog" aria-modal="true" aria-label={editing ? "编辑网站" : "添加网站"}>
				<header className="asm-head">
					<span className="drawer-ico">
						<Icon name={editing ? "pencil" : "globe"} />
					</span>
					<div className="grow">
						<h2>{editing ? "编辑网站" : `添加网站到「${groupName}」`}</h2>
						{!editing && <p className="meta">自定义输入网址，或直接从下方 {PRESET_SITES.length} 个常用网站中一键添加</p>}
					</div>
					<button type="button" className="ib" title="关闭" aria-label="关闭" onClick={onClose}>
						<Icon name="x" size="l" />
					</button>
				</header>

				<form className="asm-custom" onSubmit={(e) => void submitCustom(e)}>
					<input
						className="inp asm-name"
						autoFocus={editing}
						placeholder="网站名称（可留空）"
						value={title}
						onChange={(e) => setTitle(e.target.value)}
					/>
					<input
						className="inp grow"
						placeholder="输入网址，如 zhihu.com 或 https://…"
						value={url}
						onChange={(e) => setUrl(e.target.value)}
					/>
					<button type="submit" className="btn primary" disabled={!url.trim() || saving}>
						<Icon name={editing ? "check" : "plus"} size="s" />
						{saving ? "保存中…" : editing ? "保存修改" : "添加网址"}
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
										上传图标
									</button>
									<button
										type="button"
										className="btn sm"
										disabled={!validDomain || scraping}
										title="从该网站页面 HTML / Manifest / 高清源采集可用图标"
										onClick={() => normalizedUrl && void runScrape(normalizedUrl, "manual")}
									>
										<Icon name="refresh" size="s" />
										{scraping ? "采集中…" : "从网站采集"}
									</button>
									{icon && (
										<button
											type="button"
											className="btn ghost sm"
											onClick={() => {
												setIcon(undefined);
												setIconTouched(true);
												setIconHint("已恢复自动匹配图标");
											}}
										>
											恢复默认
										</button>
									)}
								</div>
								<div className="meta asm-icon-hint">
									{iconHint ?? "支持上传本地图片（PNG/SVG/JPG/WebP），输入网址也会自动采集网站图标"}
								</div>
							</div>
						</div>

						{candidates.length > 0 && (
							<div className="asm-cands" role="listbox" aria-label="采集到的网站图标">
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
											title={`${c.label}（${badge}）\n${c.url}`}
											onClick={() => {
												setIcon(c.url);
												setIconTouched(true);
												setIconHint(`已选用：${c.label}（${badge}）`);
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
								<input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索网站：名称、拼音、域名、分类…" />
								{query && (
									<button type="button" className="ib sm" aria-label="清空" onClick={() => setQuery("")}>
										<Icon name="x" size="s" />
									</button>
								)}
							</label>
							<div className="cats asm-cats">
								{CATS.map((c) => (
									<button type="button" key={c} className={c === cat ? "on" : ""} onClick={() => setCat(c)}>
										{c}
										<b>{counts.get(c) ?? 0}</b>
									</button>
								))}
							</div>
						</div>

						<div className="asm-body">
							{filtered.length === 0 ? (
								<div className="empty-tools">
									没有找到匹配「{query.trim()}」的内置网站 · 可直接在上方输入框添加任意网址
								</div>
							) : cat === ALL && !q ? (
								PRESET_CATEGORIES.map((category) => {
									const items = filtered.filter((p) => p.category === category);
									if (!items.length) return null;
									return (
										<div key={category} className="asm-sec">
											<div className="asm-sec-head">
												<h3>{category}</h3>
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
