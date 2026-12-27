// Widgets generated from one sentence (定制首页 → 一句话生成): each renders as its own card.
import { RotateCw, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { hostOf } from "../../shared/browser";
import { deleteWidget } from "../../shared/cards";
import { get, kvGet, kvSet } from "../../shared/db";
import { type FeedItem, fetchFeed } from "../../shared/features/brief";
import { readJsonPath, refreshPromptWidget } from "../../shared/features/widgets";
import { bi } from "../../shared/i18n";
import type { Widget, WidgetSpec } from "../../shared/types";
import { Markdown } from "../components/Markdown";
import { useAsyncAction, useBi, useLocale, useStoreQuery } from "../hooks";
import { useShell } from "../shell/context";
import type { IconName } from "../shell/Icon";
import { CardFrame, Empty, IconButton, Status, type Tone } from "./CardFrame";
import { useCanvas } from "./context";
import { Favicon } from "./parts";
import { RichWidgetCard } from "./RichWidgetCard";

/** Icon and colour per widget type (card head and the customize library). */
export const WIDGET_LOOK: Record<WidgetSpec["type"], { icon: IconName; tone: Tone }> = {
	card: { icon: "sparkles", tone: "indigo" },
	json: { icon: "trend", tone: "blue" },
	feed: { icon: "news", tone: "orange" },
	countdown: { icon: "clock", tone: "violet" },
	clock: { icon: "clock", tone: "teal" },
	prompt: { icon: "sparkles", tone: "indigo" },
	markdown: { icon: "file", tone: "slate" },
	links: { icon: "link", tone: "blue" },
};

export function widgetSubtitle(spec: WidgetSpec): string {
	switch (spec.type) {
		case "card":
			return spec.subtitle ?? bi("AI 智能桌面卡片", "AI Desktop Card");
		case "json":
			return bi(`${hostOf(spec.url)} · ${spec.refreshMinutes ?? 5} 分钟刷新`, `${hostOf(spec.url)} · every ${spec.refreshMinutes ?? 5}m`);
		case "feed":
			return bi(`订阅 · ${hostOf(spec.url)}`, `Feed · ${hostOf(spec.url)}`);
		case "countdown":
			return spec.label ?? bi("倒计时", "Countdown");
		case "clock":
			return bi("世界时钟", "World Clock");
		case "prompt":
			return bi(`AI 生成 · 每 ${spec.refreshHours ?? 24} 小时更新`, `AI · every ${spec.refreshHours ?? 24}h`);
		case "markdown":
			return bi("一句话生成", "AI Generated");
		case "links":
			return bi(`${spec.links.length} 个链接`, `${spec.links.length} links`);
	}
}

export function useTicker(ms: number): number {
	const [now, setNow] = useState(Date.now());
	useEffect(() => {
		const t = setInterval(() => setNow(Date.now()), ms);
		return () => clearInterval(t);
	}, [ms]);
	return now;
}

/** Sparkline in the user's chart style; colour follows .up/.down (red-up or green-up per appearance). */
function Spark({ values }: { values: number[] }) {
	const { chart } = useShell().appearance;
	if (chart === "none" || values.length < 2) return null;
	const W = 76;
	const H = 24;
	const min = Math.min(...values);
	const max = Math.max(...values);
	const y = (v: number) => H - 2 - ((v - min) / (max - min || 1)) * (H - 4);
	const trend = (values.at(-1) ?? 0) >= values[0] ? "up" : "down";
	if (chart === "bar") {
		const step = W / values.length;
		return (
			<svg className={`spark ${trend}`} viewBox={`0 0 ${W} ${H}`} aria-hidden>
				{values.map((v, i) => (
					<rect key={i} x={i * step + 1} y={y(v)} width={step - 2} height={H - y(v)} rx={1.5} fill="currentColor" opacity={0.35 + (0.65 * i) / values.length} />
				))}
			</svg>
		);
	}
	const line = values.map((v, i) => `${i ? "L" : "M"}${((i * W) / (values.length - 1)).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
	return (
		<svg className={`spark ${trend}`} viewBox={`0 0 ${W} ${H}`} aria-hidden>
			{chart === "area" && <path d={`${line} L${W} ${H} L0 ${H}Z`} fill="currentColor" opacity={0.14} />}
			<path d={line} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

function Countdown({ target, label }: { target: string; label?: string }) {
	const locale = useLocale();
	const t = useBi();
	const now = useTicker(1000);
	const diff = Date.parse(target) - now;
	if (Number.isNaN(diff)) return <div className="status error">{t(`无效日期：${target}`, `Invalid date: ${target}`)}</div>;
	const days = Math.floor(Math.abs(diff) / 86400_000);
	const hours = Math.floor((Math.abs(diff) % 86400_000) / 3600_000);
	return (
		<>
			<div className="big">
				{diff < 0 ? t("已过 ", "Past ") : ""}
				{days}
				<small className="unit">{t("天", "d")}</small> {hours}
				<small className="unit">{t("小时", "h")}</small>
			</div>
			<div className="meta">
				{label ? `${label} · ` : ""}
				{new Date(target).toLocaleString(locale, { year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}
			</div>
		</>
	);
}

function Clock({ timezones }: { timezones: string[] }) {
	const locale = useLocale();
	const t = useBi();
	const now = useTicker(1000);
	return timezones.map((tz) => {
		let time: string;
		try {
			time = new Date(now).toLocaleTimeString(locale, { timeZone: tz, hour: "2-digit", minute: "2-digit" });
		} catch {
			time = t("无效时区", "Invalid TZ");
		}
		return (
			<div key={tz} className="stat-row">
				<span className="grow ellipsis">{tz.split("/").at(-1)?.replaceAll("_", " ")}</span>
				<b>{time}</b>
			</div>
		);
	});
}

function Feed({ url, limit }: { url: string; limit?: number }) {
	const t = useBi();
	const [items, setItems] = useState<FeedItem[]>();
	const action = useAsyncAction();
	useEffect(() => {
		void action.run(async (signal) => setItems((await fetchFeed(url, signal)).slice(0, limit ?? 5)));
	}, [url, limit]);
	return (
		<>
			<Status action={action} label={t("加载中…", "Loading…")} />
			{items && items.length === 0 && <Empty>{t("订阅源暂无内容。", "Feed is empty.")}</Empty>}
			{items && items.length > 0 && (
				<div className="rows">
					{items.map((i) => (
						<a key={i.url} className="feed-row" href={i.url} target="_blank" rel="noreferrer" title={i.title}>
							<Favicon url={i.url} />
							<span className="ellipsis">{i.title}</span>
						</a>
					))}
				</div>
			)}
		</>
	);
}

type Series = Record<string, { at: number; v: number }[]>;
const SERIES_POINTS = 30;

/** Numeric fields of a JSON widget; every refresh appends to a per-widget history that feeds the sparklines. */
function JsonFields({ id, spec }: { id: string; spec: Extract<WidgetSpec, { type: "json" }> }) {
	const [data, setData] = useState<unknown>();
	const [series, setSeries] = useState<Series>({});
	const action = useAsyncAction();
	useEffect(() => {
		const key = `widget-series:${id}`;
		const interval = Math.max(1, spec.refreshMinutes ?? 5) * 60_000;
		const load = () =>
			action.run(async (signal) => {
				const res = await fetch(spec.url, { signal });
				if (!res.ok) throw new Error(`请求失败 ${res.status}`);
				const json: unknown = await res.json();
				setData(json);
				const history: Series = (await kvGet<Series>(key)) ?? {};
				const at = Date.now();
				for (const f of spec.fields) {
					const v = Number(readJsonPath(json, f.path));
					if (!Number.isFinite(v)) continue;
					const points = history[f.label] ?? [];
					// Several open tabs refresh the same widget; keep one point per refresh interval.
					if (points.length && at - (points.at(-1)?.at ?? 0) < interval / 2) points[points.length - 1] = { at, v };
					else points.push({ at, v });
					history[f.label] = points.slice(-SERIES_POINTS);
				}
				await kvSet(key, history);
				setSeries(history);
			});
		void kvGet<Series>(key).then((s) => s && setSeries(s));
		void load();
		const t = setInterval(load, interval);
		return () => clearInterval(t);
	}, [id, spec.url, spec.refreshMinutes]);
	return (
		<>
			<Status action={{ ...action, busy: false }} />
			{spec.fields.map((f) => {
				const value = data === undefined ? undefined : readJsonPath(data, f.path);
				const values = (series[f.label] ?? []).map((p) => p.v);
				const first = values[0];
				const change = values.length > 1 && first ? (((values.at(-1) ?? first) - first) / Math.abs(first)) * 100 : undefined;
				return (
					<div key={f.label} className="stat-row">
						<span className="sym ellipsis" title={f.label}>
							{f.label}
						</span>
						<Spark values={values} />
						<b>
							{f.prefix}
							{value === undefined ? "…" : typeof value === "number" ? value.toLocaleString() : String(value ?? "—")}
							{f.suffix}
							{change !== undefined && Math.abs(change) >= 0.01 && (
								<span className={change >= 0 ? "up" : "down"}>
									{" "}
									{change >= 0 ? "+" : "−"}
									{Math.abs(change).toFixed(1)}%
								</span>
							)}
						</b>
					</div>
				);
			})}
		</>
	);
}

function WidgetBody({ widget }: { widget: Widget }) {
	const spec = widget.spec;
	switch (spec.type) {
		case "card":
			return null;
		case "markdown":
			return <Markdown text={spec.text} className="small" />;
		case "links":
			return (
				<div className="chips">
					{spec.links.map((l) => (
						<a key={l.url} className="chip" href={l.url}>
							{l.title}
						</a>
					))}
				</div>
			);
		case "countdown":
			return <Countdown target={spec.target} label={spec.label} />;
		case "clock":
			return <Clock timezones={spec.timezones} />;
		case "feed":
			return <Feed url={spec.url} limit={spec.limit} />;
		case "json":
			return <JsonFields id={widget.id} spec={spec} />;
		case "prompt":
			return null;
	}
}

export function WidgetCard({ id }: { id: string }) {
	const canvas = useCanvas();
	const locale = useLocale();
	const t = useBi();
	const widget = useStoreQuery(["widgets"], () => get("widgets", id), undefined as Widget | undefined, [id]);
	const prompt = useAsyncAction();
	const [text, setText] = useState<string>();

	useEffect(() => {
		if (widget?.spec.type !== "prompt") return;
		setText(widget.cache?.text);
		void prompt.run(async () => setText(await refreshPromptWidget(widget)));
	}, [widget?.id, widget?.spec.type]);

	if (!widget)
		return (
			<CardFrame icon="blocks" tone="indigo" title={t("小组件", "Widget")}>
				<Empty>{t("这个小组件已被删除。", "This widget has been deleted.")}</Empty>
			</CardFrame>
		);
	if (widget.spec.type === "card") {
		return <RichWidgetCard widget={widget} spec={widget.spec} />;
	}
	const look = WIDGET_LOOK[widget.spec.type];
	return (
		<CardFrame
			icon={look.icon}
			tone={look.tone}
			title={widget.title}
			hint={widgetSubtitle(widget.spec)}
			detail={widget.spec.type === "countdown" ? widget.spec.label : undefined}
			actions={
				<IconButton
					icon={Trash2}
					label={t("删除小组件", "Delete widget")}
					onClick={() => deleteWidget(id).then(() => canvas.report(t(`删除了小组件「${widget.title}」`, `Deleted widget "${widget.title}"`)))}
				/>
			}
			footer={
				widget.spec.type === "prompt" && (
					<>
						<span>
							{widget.cache
								? `${t("更新于 ", "Updated ")}${new Date(widget.cache.at).toLocaleString(locale, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}`
								: ""}
						</span>
						<span className="grow" />
						<button type="button" className="foot-link" disabled={prompt.busy} onClick={() => prompt.run(async () => setText(await refreshPromptWidget(widget, true)))}>
							<RotateCw className="i s" /> {t("换一个", "Refresh")}
						</button>
					</>
				)
			}
		>
			{widget.spec.type === "prompt" ? (
				<>
					<Status action={prompt} />
					{text && <Markdown text={text} className="small" />}
				</>
			) : (
				<WidgetBody widget={widget} />
			)}
		</CardFrame>
	);
}
