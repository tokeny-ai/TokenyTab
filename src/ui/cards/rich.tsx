// Rich display forms for AI and tool output: cover grids (videos, notes, products, posters, images), a detail
// card for one entity, charts, timelines and pros/cons. All render inside CardFrame so they can be quoted/pinned.
import { Check, ExternalLink, Heart, Minus, Play, Star } from "lucide-react";
import { type CSSProperties, useState } from "react";
import { hostOf } from "../../shared/browser";
import type { CardSpec } from "../../shared/cards";
import { siteColor } from "../../shared/nav";
import type { MediaLayout, SiteResultItem } from "../../shared/sitetools/types";
import { CardFrame, IconButton } from "./CardFrame";
import { useLimit } from "./parts";
import "./rich.css";

type Spec<K extends CardSpec["kind"]> = Extract<CardSpec, { kind: K }>;

/** Website tools return at most 12 results; all of them show. Only longer lists (a model-built media card) fold. */
const MEDIA_LIMIT = 12;

export const LAYOUT_NAMES: Record<MediaLayout, string> = { video: "视频", banner: "游戏", note: "笔记", product: "商品", poster: "影视 / 书", image: "图片" };

/** Covers come from other sites: no referrer (B站 / 豆瓣 block foreign referrers) and a lettered tile when they fail. */
function Cover({ src, alt, url }: { src?: string; alt: string; url?: string }) {
	const [failed, setFailed] = useState(false);
	if (!src || failed)
		return (
			<span className="mt-ph" style={{ "--c": url ? siteColor(url) : "var(--accent)" } as CSSProperties}>
				{alt.trim().slice(0, 1)}
			</span>
		);
	return <img src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer" draggable={false} onError={() => setFailed(true)} />;
}

function MediaTile({ item, layout }: { item: SiteResultItem; layout: MediaLayout }) {
	const [first, second] = item.meta ?? [];
	const rating = layout === "poster" && item.badge && /^\d+(\.\d+)?$/.test(item.badge);
	const body = (
		<>
			<span className="mt-cover">
				<Cover src={item.image} alt={item.title} url={item.url} />
				{item.badge && layout !== "product" && (
					<span className={`mt-badge${rating ? " rating" : ""}`}>
						{rating && <Star className="i" />}
						{item.badge}
					</span>
				)}
				{layout === "video" && (
					<span className="mt-play" aria-hidden>
						<Play className="i" />
					</span>
				)}
				{layout === "image" && <span className="mt-cap ellipsis">{item.title}</span>}
			</span>
			{layout !== "image" && (
				<span className="mt-info">
					<span className="mt-title">{item.title}</span>
					{layout === "product" && item.badge && <span className="mt-price">{item.badge}</span>}
					{layout === "note"
						? (first || second) && (
								<span className="mt-meta note">
									<span className="ellipsis">{first}</span>
									{second && (
										<span className="mt-likes">
											<Heart className="i" />
											{second}
										</span>
									)}
								</span>
							)
						: item.meta?.length
							? <span className="mt-meta ellipsis">{item.meta.join(" · ")}</span>
							: item.snippet && <span className="mt-meta clamp2">{item.snippet}</span>}
				</span>
			)}
		</>
	);
	return item.url ? (
		<a className="mt" href={item.url} target="_blank" rel="noreferrer" title={item.title}>
			{body}
		</a>
	) : (
		<div className="mt">{body}</div>
	);
}

/** Cover grid; column count follows the available width (container queries), so it fits chat and board tiles. */
export function MediaGrid({ items, layout }: { items: SiteResultItem[]; layout: MediaLayout }) {
	const { shown, toggle } = useLimit(items, MEDIA_LIMIT);
	return (
		<>
			<div className={`mgrid mg-${layout}`}>
				{shown.map((item, i) => (
					<MediaTile key={`${i}${item.url ?? item.title}`} item={item} layout={layout} />
				))}
			</div>
			{toggle}
		</>
	);
}

/** Results render as covers only when most of them actually have one. */
export const hasCovers = (items: SiteResultItem[]) => items.length > 0 && items.filter((i) => i.image).length * 2 >= items.length;

export function MediaCard({ card }: { card: Spec<"media"> }) {
	const layout = card.layout ?? "video";
	const hosts = [...new Set(card.items.flatMap((i) => (i.url ? [hostOf(i.url).replace(/^www\./, "")] : [])))];
	return (
		<CardFrame
			icon={layout === "video" ? "play" : "image"}
			tone="pink"
			title={card.title ?? LAYOUT_NAMES[layout]}
			hint={`${card.items.length} 个${LAYOUT_NAMES[layout]}${hosts.length ? ` · ${hosts.slice(0, 2).join("、")}` : ""}`}
			className="media-body"
		>
			<MediaGrid items={card.items} layout={layout} />
		</CardFrame>
	);
}

// ── 详情 ───────────────────────────────────────────────────────────

function Stars({ value, max }: { value: number; max: number }) {
	const pct = Math.max(0, Math.min(1, value / max)) * 100;
	return (
		<span className="stars" aria-label={`${value} / ${max}`}>
			<span className="stars-bg">★★★★★</span>
			<span className="stars-fg" style={{ width: `${pct}%` }}>
				★★★★★
			</span>
		</span>
	);
}

export function EntityCard({ card }: { card: Spec<"entity"> }) {
	const max = card.ratingMax ?? 10;
	return (
		<CardFrame
			icon="sparkles"
			tone="violet"
			title={card.title}
			subtitle={card.subtitle}
			actions={card.url ? <IconButton icon={ExternalLink} label="打开" onClick={() => void chrome.tabs.create({ url: card.url! })} /> : undefined}
			className="entity-body"
		>
			<div className={`entity${card.image ? " has-img" : ""}`}>
				{card.image && (
					<a className="entity-img" href={card.url ?? card.image} target="_blank" rel="noreferrer">
						<Cover src={card.image} alt={card.title} url={card.url} />
					</a>
				)}
				<div className="entity-main">
					{card.rating !== undefined && (
						<div className="entity-rating">
							<b>{card.rating}</b>
							<Stars value={card.rating} max={max} />
							<span className="meta">/ {max}</span>
						</div>
					)}
					{card.tags?.length ? (
						<div className="entity-tags">
							{card.tags.map((t) => (
								<span key={t} className="tag">
									{t}
								</span>
							))}
						</div>
					) : null}
					{card.summary && <p className="entity-sum">{card.summary}</p>}
					{card.facts?.length ? (
						<dl className="entity-facts">
							{card.facts.map((f) => (
								<div key={f.label}>
									<dt>{f.label}</dt>
									<dd>{f.value}</dd>
								</div>
							))}
						</dl>
					) : null}
				</div>
			</div>
		</CardFrame>
	);
}

// ── 图表 ───────────────────────────────────────────────────────────

const PALETTE = ["var(--accent)", "var(--teal)", "var(--orange)", "var(--blue)", "#db4b8c", "var(--green)", "var(--yellow)", "var(--red)"];

const fmt = (n: number) => (Math.abs(n) >= 1e8 ? `${+(n / 1e8).toFixed(2)}亿` : Math.abs(n) >= 1e4 ? `${+(n / 1e4).toFixed(1)}万` : `${+n.toFixed(2)}`);

function Legend({ series }: { series: { name: string }[] }) {
	if (series.length < 2) return null;
	return (
		<div className="ch-legend">
			{series.map((s, i) => (
				<span key={s.name}>
					<i style={{ background: PALETTE[i % PALETTE.length] }} />
					{s.name}
				</span>
			))}
		</div>
	);
}

/** One series: a ranked horizontal bar list (labels stay readable at any length). */
function HBars({ labels, values, unit }: { labels: string[]; values: number[]; unit: string }) {
	const max = Math.max(...values.map(Math.abs), 1e-9);
	return (
		<div className="hbars">
			{labels.map((l, i) => (
				<div key={l + i} className="hbar">
					<span className="hbar-label ellipsis" title={l}>
						{l}
					</span>
					<span className="hbar-track">
						<span className="hbar-fill" style={{ width: `${(Math.abs(values[i] ?? 0) / max) * 100}%`, animationDelay: `${i * 40}ms` }} />
					</span>
					<span className="hbar-val">
						{fmt(values[i] ?? 0)}
						{unit}
					</span>
				</div>
			))}
		</div>
	);
}

/** Several series: grouped vertical columns, values on hover. */
function Columns({ labels, series, unit }: { labels: string[]; series: { name: string; values: number[] }[]; unit: string }) {
	const max = Math.max(...series.flatMap((s) => s.values.map(Math.abs)), 1e-9);
	return (
		<div className="cols">
			{labels.map((l, i) => (
				<div key={l + i} className="col">
					<div className="col-bars">
						{series.map((s, k) => (
							<span
								key={s.name}
								className="col-bar"
								title={`${s.name} · ${l}：${fmt(s.values[i] ?? 0)}${unit}`}
								style={{ height: `${(Math.abs(s.values[i] ?? 0) / max) * 100}%`, background: PALETTE[k % PALETTE.length] }}
							/>
						))}
					</div>
					<span className="col-label ellipsis" title={l}>
						{l}
					</span>
				</div>
			))}
		</div>
	);
}

function Lines({ labels, series, unit }: { labels: string[]; series: { name: string; values: number[] }[]; unit: string }) {
	const all = series.flatMap((s) => s.values);
	const lo = Math.min(...all, 0);
	const hi = Math.max(...all, 1e-9);
	const n = Math.max(labels.length - 1, 1);
	const y = (v: number) => 100 - ((v - lo) / (hi - lo || 1)) * 92 - 4;
	const pts = (values: number[]) => values.map((v, i) => `${(i / n) * 100},${y(v)}`).join(" ");
	const ticks = labels.length <= 6 ? labels.map((_, i) => i) : [0, Math.round(n / 4), Math.round(n / 2), Math.round((3 * n) / 4), n];
	return (
		<div className="lines">
			<div className="lines-y">
				<span>
					{fmt(hi)}
					{unit}
				</span>
				<span>
					{fmt(lo)}
					{unit}
				</span>
			</div>
			<div className="lines-plot">
				<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
					<defs>
						<linearGradient id="ch-area" x1="0" x2="0" y1="0" y2="1">
							<stop offset="0" stopColor="var(--accent)" stopOpacity=".22" />
							<stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
						</linearGradient>
					</defs>
					{[25, 50, 75].map((g) => (
						<line key={g} x1="0" x2="100" y1={g} y2={g} className="ch-grid" vectorEffect="non-scaling-stroke" />
					))}
					{series.length === 1 && <polygon points={`0,100 ${pts(series[0].values)} 100,100`} fill="url(#ch-area)" />}
					{series.map((s, k) => (
						<polyline key={s.name} points={pts(s.values)} fill="none" stroke={PALETTE[k % PALETTE.length]} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
					))}
				</svg>
				<div className="lines-hover">
					{labels.map((l, i) => (
						<span key={l + i} className="lh-col">
							<span className="lh-tip">
								<b>{l}</b>
								{series.map((s) => (
									<span key={s.name}>
										{series.length > 1 ? `${s.name} ` : ""}
										{fmt(s.values[i] ?? 0)}
										{unit}
									</span>
								))}
							</span>
						</span>
					))}
				</div>
			</div>
			<div className="lines-x">
				{ticks.map((i) => (
					<span key={i} style={{ left: `${(i / n) * 100}%` }}>
						{labels[i]}
					</span>
				))}
			</div>
		</div>
	);
}

function Donut({ labels, values, unit }: { labels: string[]; values: number[]; unit: string }) {
	const total = values.reduce((a, b) => a + Math.max(0, b), 0) || 1;
	let offset = 25;
	return (
		<div className="donut">
			<svg viewBox="0 0 42 42" aria-hidden>
				<circle cx="21" cy="21" r="15.915" className="donut-track" />
				{values.map((v, i) => {
					const pct = (Math.max(0, v) / total) * 100;
					const seg = (
						<circle
							key={labels[i] ?? i}
							cx="21"
							cy="21"
							r="15.915"
							fill="none"
							stroke={PALETTE[i % PALETTE.length]}
							strokeWidth="5"
							strokeDasharray={`${Math.max(pct - 0.6, 0)} ${100 - Math.max(pct - 0.6, 0)}`}
							strokeDashoffset={offset}
						/>
					);
					offset -= pct;
					return seg;
				})}
			</svg>
			<div className="donut-legend">
				{labels.map((l, i) => (
					<div key={l + i}>
						<i style={{ background: PALETTE[i % PALETTE.length] }} />
						<span className="grow ellipsis">{l}</span>
						<b>{(((values[i] ?? 0) / total) * 100).toFixed(0)}%</b>
						<span className="meta">
							{fmt(values[i] ?? 0)}
							{unit}
						</span>
					</div>
				))}
			</div>
		</div>
	);
}

export function ChartCard({ card }: { card: Spec<"chart"> }) {
	const type = card.type ?? "bar";
	const unit = card.unit ?? "";
	const series = card.series.filter((s) => s.values.length);
	return (
		<CardFrame icon="trend" tone="blue" title={card.title ?? "图表"} hint={`${card.labels.length} 项${series.length > 1 ? ` · ${series.length} 组` : ""}${unit ? ` · 单位 ${unit}` : ""}`} detail={unit} className="chart-body">
			{series.length === 0 ? null : type === "pie" ? (
				<Donut labels={card.labels} values={series[0].values} unit={unit} />
			) : type === "line" ? (
				<Lines labels={card.labels} series={series} unit={unit} />
			) : series.length === 1 ? (
				<HBars labels={card.labels} values={series[0].values} unit={unit} />
			) : (
				<Columns labels={card.labels} series={series} unit={unit} />
			)}
			{type !== "pie" && <Legend series={series} />}
		</CardFrame>
	);
}

// ── 时间线 / 利弊 ─────────────────────────────────────────────────

export function TimelineCard({ card }: { card: Spec<"timeline"> }) {
	return (
		<CardFrame icon="clock" tone="teal" title={card.title ?? "时间线"} hint={`${card.items.length} 个节点`}>
			<ol className="tl">
				{card.items.map((it, i) => (
					<li key={i}>
						<span className="tl-time">{it.time}</span>
						<span className="tl-dot" aria-hidden />
						<span className="tl-main">
							<b>{it.title}</b>
							{it.note && <span className="meta">{it.note}</span>}
						</span>
					</li>
				))}
			</ol>
		</CardFrame>
	);
}

export function ProsConsCard({ card }: { card: Spec<"proscons"> }) {
	return (
		<CardFrame icon="shield" tone="green" title={card.title ?? "利弊分析"} hint={`${card.pros.length} 个优点 · ${card.cons.length} 个缺点`}>
			<div className="pc">
				<div className="pc-col pro">
					<h5>优点</h5>
					{card.pros.map((p) => (
						<div key={p} className="pc-item">
							<Check className="i" />
							<span>{p}</span>
						</div>
					))}
				</div>
				<div className="pc-col con">
					<h5>缺点</h5>
					{card.cons.map((p) => (
						<div key={p} className="pc-item">
							<Minus className="i" />
							<span>{p}</span>
						</div>
					))}
				</div>
			</div>
			{card.verdict && (
				<div className="pc-verdict">
					<b>结论</b>
					<span>{card.verdict}</span>
				</div>
			)}
		</CardFrame>
	);
}
