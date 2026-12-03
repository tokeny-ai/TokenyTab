// Snapshot cards: data produced by a tool or the model, with actions into built-in features.
import { ArrowRight, Check, Download, ExternalLink, FileText } from "lucide-react";
import { type ReactNode, useContext, useState } from "react";
import { hostOf } from "../../shared/browser";
import type { CardSpec } from "../../shared/cards";
import { addTasks } from "../../shared/features/tasks";
import { siteColor } from "../../shared/nav";
import type { SiteToolMode } from "../../shared/sitetools/types";
import { Markdown } from "../components/Markdown";
import { useAsyncAction, useBi } from "../hooks";
import { ToolIcon } from "../overlays/ToolIcon";
import { useShell } from "../shell/context";
import { Icon } from "../shell/Icon";
import { CardFrame, CardHost, Empty, IconButton, Status } from "./CardFrame";
import { useCanvas } from "./context";
import { ClampText, ResRow, useLimit } from "./parts";
import { hasCovers, MediaGrid } from "./rich";

type Spec<K extends CardSpec["kind"]> = Extract<CardSpec, { kind: K }>;

/** A toggleable row with the prototype's `.cb` checkbox. */
function CheckRow({ on, onToggle, children }: { on: boolean; onToggle: () => void; children: ReactNode }) {
	return (
		<button type="button" className="task check-row" onClick={onToggle} aria-pressed={on}>
			<span className={`cb${on ? " on" : ""}`}>{on && <Check className="i" style={{ width: 10, height: 10, strokeWidth: 3 }} />}</span>
			{children}
		</button>
	);
}

function toggled<T>(set: Set<T>, value: T): Set<T> {
	const next = new Set(set);
	if (!next.delete(value)) next.add(value);
	return next;
}

const visitTime = (t: number) => new Date(t).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

// ── 网站工具结果 ───────────────────────────────────────────────────

const MODE_NOTES: Record<SiteToolMode, string> = {
	api: "公开接口",
	page: "读取网页 · 使用你的登录态",
	tab: "后台标签页读取 · 使用你的登录态",
	app: "在标签页中操作",
	builtin: "内置工具",
};

/** Results shown before "展开其余 N 条". */
const WEB_LIMIT = 4;

export function WebCard({ card }: { card: Spec<"web"> }) {
	const tool = useShell().siteTools.find((t) => t.id === card.toolId);
	const host = hostOf(card.url);
	const { shown, toggle } = useLimit(card.items, WEB_LIMIT);
	const grid = card.layout && hasCovers(card.items) ? card.layout : undefined;
	return (
		<CardFrame
			icon="globe"
			tone="blue"
			badge={<ToolIcon tool={tool ?? { domain: host, icon: "", color: siteColor(card.url), site: host }} />}
			title={tool ? `${tool.site} · ${tool.action}` : card.title}
			subtitle={`${tool ? `${card.title} · ` : ""}${card.items.length ? `${card.items.length} 条结果` : host}`}
			actions={<IconButton icon={ExternalLink} label="在标签页中打开" onClick={() => void chrome.tabs.create({ url: card.url })} />}
			footer={
				<>
					<Icon name="lock" size="s" />
					<span className="ellipsis">
						{tool ? MODE_NOTES[tool.mode] : host}
						{card.durationMs !== undefined ? ` · ${(card.durationMs / 1000).toFixed(1)}s` : ""}
					</span>
					<span className="grow" />
					<a className="foot-link" href={card.url} target="_blank" rel="noreferrer">
						在网页中查看 <ArrowRight className="i s" />
					</a>
				</>
			}
			className={grid ? "media-body" : undefined}
		>
			{card.items.length === 0 && (card.excerpt ? <ClampText text={card.excerpt} className="excerpt" /> : <Empty>没有结果。</Empty>)}
			{grid ? (
				<MediaGrid items={card.items} layout={grid} />
			) : (
				card.items.length > 0 && (
					<>
						<div className="rows">
							{shown.map((i, n) => (
								<ResRow key={`${n}${i.url}`} url={i.url} title={i.title} snippet={i.snippet} meta={i.meta?.length ? i.meta.join(" · ") : undefined} />
							))}
						</div>
						{toggle}
					</>
				)
			)}
		</CardFrame>
	);
}

export function ImageCard({ card }: { card: Spec<"image"> }) {
	return (
		<CardFrame
			icon="image"
			tone="pink"
			title={card.title ?? "图片"}
			className="img-body"
			footer={
				<>
					<span className="grow" />
					<a className="btn ghost sm" href={card.src} download={card.download ?? "image.png"}>
						<Download className="i s" /> 下载
					</a>
				</>
			}
		>
			<a className="img-stage" href={card.src} target="_blank" rel="noreferrer" title="在新标签页查看原图">
				<img className="card-img" src={card.src} alt={card.title ?? ""} />
			</a>
		</CardFrame>
	);
}

/** Saves a picture / clip from another site's CDN: `<a download>` is ignored cross-origin, so fetch it first. */
async function saveRemote(src: string, name: string) {
	const res = await fetch(src, { referrerPolicy: "no-referrer" });
	if (!res.ok) throw new Error(`下载失败 ${res.status}`);
	const blob = await res.blob();
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = `${name}.${blob.type.split("/")[1]?.replace("jpeg", "jpg") || "bin"}`;
	a.click();
	setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function GenTile({ media, name }: { media: Spec<"gen">["media"][number]; name: string }) {
	const t = useBi();
	const save = useAsyncAction();
	return (
		<div className="gen-tile">
			{media.type === "video" ? (
				<video src={media.src} poster={media.poster} controls playsInline preload="metadata" />
			) : (
				<a href={media.src} target="_blank" rel="noreferrer" title={t("在新标签页查看原图", "Open full size")}>
					<img src={media.src} alt={name} loading="lazy" referrerPolicy="no-referrer" draggable={false} />
				</a>
			)}
			<button type="button" className="gen-save" onClick={() => void save.run(() => saveRemote(media.src, name))} disabled={save.busy} title={save.error ?? t("下载", "Download")}>
				<Download className="i s" />
			</button>
		</div>
	);
}

export function GenCard({ card }: { card: Spec<"gen"> }) {
	const t = useBi();
	const video = card.media[0]?.type === "video";
	const what = video ? t("视频", "video") : t("图片", "images");
	return (
		<CardFrame
			icon={video ? "play" : "image"}
			tone="pink"
			title={t(`${card.site} 生成的${what}`, `${card.site} · generated ${what}`)}
			subtitle={card.prompt}
			className="gen-body"
			footer={
				<>
					<span className="grow" />
					<a className="btn ghost sm" href={card.url} target="_blank" rel="noreferrer">
						<ExternalLink className="i s" /> {t(`在${card.site}查看`, `Open in ${card.site}`)}
					</a>
				</>
			}
		>
			<div className={`gen-grid${card.media.length === 1 ? " one" : ""}`}>
				{card.media.map((m, i) => (
					<GenTile key={m.src} media={m} name={`${card.site}-${i + 1}`} />
				))}
			</div>
		</CardFrame>
	);
}

// ── 浏览记录 / 页面 / 本地文件 / 链接 ─────────────────────────────

export function HistoryCard({ card }: { card: Spec<"history"> }) {
	return (
		<CardFrame icon="history" tone="slate" title={`浏览记忆：${card.query}`} subtitle={`${card.results.length} 条`}>
			{card.results.length === 0 && <Empty>没有找到匹配的浏览记录。</Empty>}
			{card.results.length > 0 && (
				<div className="rows">
					{card.results.map((r) => (
						<ResRow
							key={r.url}
							url={r.url}
							title={r.title || r.url}
							meta={`${hostOf(r.url)} · ${visitTime(r.lastVisitTime)}${r.reason ? ` · ${r.reason}` : ""}`}
						/>
					))}
				</div>
			)}
		</CardFrame>
	);
}

/** Receipt of pages the agent read: inline chips in the conversation, a regular card on the board. */
export function PagesCard({ card }: { card: Spec<"pages"> }) {
	const chips = (
		<div className="page-chips">
			{card.pages.map((p) => (
				<a key={`${p.url}${p.title}`} className="chip" href={p.url || undefined} target="_blank" rel="noreferrer" title={p.url}>
					<FileText className="i s" />
					<span className="ellipsis">{p.title || p.url}</span>
					<span className="meta">{p.chars > 1000 ? `${Math.round(p.chars / 1000)}k 字` : `${p.chars} 字`}</span>
				</a>
			))}
		</div>
	);
	if (useContext(CardHost)?.variant === "chat") return chips;
	return (
		<CardFrame icon="file" tone="slate" title="已读取的页面" subtitle={`${card.pages.length} 个`}>
			{chips}
		</CardFrame>
	);
}

export function LocalFilesCard({ card }: { card: Spec<"local-files"> }) {
	return (
		<CardFrame icon="folder" tone="teal" title={`本地文件夹：${card.query}`} subtitle={`${card.hits.length} 个文件`}>
			{card.hits.length === 0 && <Empty>本地文件夹里没有匹配的文件。</Empty>}
			{card.hits.length > 0 && (
				<div className="rows">
					{card.hits.map((h) => (
						<ResRow
							key={h.path}
							mono
							lead={
								<span className="fav-img file">
									<FileText className="i s" />
								</span>
							}
							title={h.path}
							snippet={h.snippet}
						/>
					))}
				</div>
			)}
		</CardFrame>
	);
}

export function LinksCard({ card }: { card: Spec<"links"> }) {
	return (
		<CardFrame icon="link" tone="blue" title={card.title ?? "链接"} subtitle={`${card.items.length} 个`}>
			{card.items.length === 0 && <Empty>没有链接。</Empty>}
			{card.items.length > 0 && (
				<div className="rows">
					{card.items.map((i) => (
						<ResRow key={i.url} url={i.url} title={i.title} meta={`${hostOf(i.url)}${i.note ? ` · ${i.note}` : ""}`} />
					))}
				</div>
			)}
		</CardFrame>
	);
}

// ── 表格 / 数据 / 清单 / 选项 / 文本 ──────────────────────────────

/** A number with optional sign, currency, thousands separators and a short unit: "98,586", "-3.2%", "¥12万", "45ms". */
const NUMERIC = /^[+\-−~≈]?\s*[¥$€£]?\s*\d[\d,]*(\.\d+)?\s*(%|‰|[kKmMbBwW]|万|亿|千|°C?|ms|s|x|倍|元|个|次|人|条|天|小时|分钟)?$/;
const BLANK = ["", "—", "-", "–", "N/A", "n/a"];

/** Columns whose every non-blank cell looks numeric; those align right with tabular figures. */
function numericColumns(columns: string[], rows: string[][]): boolean[] {
	return columns.map((_, j) => {
		const cells = rows.map((r) => String(r[j] ?? "").trim()).filter((c) => !BLANK.includes(c));
		return cells.length > 0 && cells.every((c) => NUMERIC.test(c));
	});
}

export function TableCard({ card }: { card: Spec<"table"> }) {
	const numeric = numericColumns(card.columns, card.rows);
	return (
		<CardFrame icon="table" tone="indigo" title={card.title ?? "对比"} subtitle={`${card.rows.length} 行 · ${card.columns.length} 列`}>
			<div className="tbl">
				<table style={{ "--cols": card.columns.length } as React.CSSProperties}>
					<thead>
						<tr>
							{card.columns.map((c, j) => (
								<th key={c} className={numeric[j] ? "num" : undefined}>
									{c}
								</th>
							))}
						</tr>
					</thead>
					<tbody>
						{card.rows.map((r, i) => (
							<tr key={i}>
								{r.map((cell, j) => (
									<td key={j} className={numeric[j] ? "num" : undefined}>
										{cell}
									</td>
								))}
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</CardFrame>
	);
}

export function StatsCard({ card }: { card: Spec<"stats"> }) {
	return (
		<CardFrame icon="trend" tone="green" title={card.title ?? "数据"} subtitle={`${card.items.length} 项`}>
			<div className="stat-grid">
				{card.items.map((s) => (
					<div key={s.label} className="stat-cell">
						<span className="stat-label ellipsis">{s.label}</span>
						<b>{s.value}</b>
						{s.note && <span className="meta">{s.note}</span>}
					</div>
				))}
			</div>
		</CardFrame>
	);
}

export function ChecklistCard({ card }: { card: Spec<"checklist"> }) {
	const canvas = useCanvas();
	const [picked, setPicked] = useState(() => new Set(card.items.map((_, i) => i)));
	const [added, setAdded] = useState(false);
	const action = useAsyncAction();
	return (
		<CardFrame
			icon="listchecks"
			tone="green"
			title={card.title ?? "行动清单"}
			subtitle={`已选 ${picked.size} / ${card.items.length} 项`}
			footer={
				<>
					<Status action={action} />
					<span className="grow" />
					<button
						type="button"
						className="btn primary sm"
						disabled={added || picked.size === 0 || action.busy}
						onClick={() =>
							action.run(async () => {
								const items = card.items.filter((_, i) => picked.has(i));
								await addTasks(items.map((title) => ({ title })));
								setAdded(true);
								canvas.report(`把 ${items.length} 项加入了任务收件箱：${items.join("、")}`);
							})
						}
					>
						{added ? (
							<>
								<Check className="i s" /> 已加入任务
							</>
						) : (
							`加入任务（${picked.size}）`
						)}
					</button>
				</>
			}
		>
			<div className="rows">
				{card.items.map((item, i) => (
					<CheckRow key={i} on={picked.has(i)} onToggle={() => setPicked(toggled(picked, i))}>
						<span className="grow">{item}</span>
					</CheckRow>
				))}
			</div>
		</CardFrame>
	);
}

export function ChoicesCard({ card }: { card: Spec<"choices"> }) {
	const canvas = useCanvas();
	const [chosen, setChosen] = useState<string>();
	const options = (
		<div className="opts">
			{card.options.map((o) => (
				<button
					type="button"
					key={o}
					className={`opt-btn${chosen === o ? " on" : ""}`}
					disabled={!!chosen}
					onClick={() => {
						setChosen(o);
						canvas.send(o);
					}}
				>
					<span className="grow">{o}</span>
					{chosen === o ? <Check className="i s" /> : <ArrowRight className="i s opt-arrow" />}
				</button>
			))}
		</div>
	);
	if (useContext(CardHost)?.variant === "chat")
		return (
			<div className="choices">
				{card.question && <div className="choices-q">{card.question}</div>}
				{options}
			</div>
		);
	return (
		<CardFrame icon="msg" tone="violet" title={card.question ?? "请选择"} subtitle={`${card.options.length} 个选项`}>
			{options}
		</CardFrame>
	);
}

export function MarkdownCard({ card }: { card: Spec<"markdown"> }) {
	return (
		<CardFrame icon="file" tone="yellow" title={card.title ?? "笔记"}>
			<Markdown text={card.text} />
		</CardFrame>
	);
}
