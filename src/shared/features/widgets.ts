import { completeJSON, completeText } from "../ai/complete";
import { CARD_DESIGNER_SKILL_INSTRUCTION, RICH_CARD_SPEC_DOC, validateRichCardSpec } from "../cardDsl";
import { get, getAll, newId, put, update } from "../db";
import type { Widget, WidgetSpec } from "../types";

/** Widget spec contract shown to the model (prompt-side twin of the WidgetSpec type). */
export const WIDGET_SPEC_DOC = `${RICH_CARD_SPEC_DOC}

（旧版简单类型同样兼容：markdown / links / countdown / clock / feed / json / prompt）`;

const SPEC_TYPES: Record<WidgetSpec["type"], true> = {
	card: true,
	markdown: true,
	links: true,
	countdown: true,
	clock: true,
	feed: true,
	json: true,
	prompt: true,
};

function normalizeWidgetSpec(spec: WidgetSpec): WidgetSpec {
	if (!spec || typeof spec !== "object" || !Object.hasOwn(SPEC_TYPES, spec.type)) {
		throw new Error(`不支持的小组件类型：${String((spec as { type?: unknown } | undefined)?.type)}，请使用 "card" 组合卡片规范。`);
	}
	if (spec.type === "card") return validateRichCardSpec(spec);
	return spec;
}

export function widgetDefaultSpan(widget: Pick<Widget, "spec">): { cw: number; ch: number } {
	if (widget.spec.type === "card" && widget.spec.size?.default) {
		const [cw, ch] = widget.spec.size.default;
		return {
			cw: Math.max(1, Math.min(4, Math.round(cw || 1))),
			ch: Math.max(1, Math.min(3, Math.round(ch || 1))),
		};
	}
	return { cw: 1, ch: 1 };
}

export async function addWidget(title: string, spec: WidgetSpec): Promise<Widget> {
	const clean = normalizeWidgetSpec(spec);
	const widgets = await getAll("widgets");
	const widget: Widget = { id: newId(), title: title.trim() || "桌面卡片", spec: clean, order: widgets.length, createdAt: Date.now() };
	await put("widgets", widget);
	return widget;
}

export async function updateWidget(id: string, patch: { title?: string; spec?: WidgetSpec }): Promise<Widget> {
	const existing = await get("widgets", id);
	if (!existing) throw new Error(`找不到小组件 ${id}`);
	const nextSpec = patch.spec ? normalizeWidgetSpec(patch.spec) : existing.spec;
	const next: Widget = {
		...existing,
		title: patch.title?.trim() || existing.title,
		spec: nextSpec,
	};
	await put("widgets", next);
	return next;
}

/** "给我一个追踪 BTC 和 NVDA 的卡片" / "喝水打卡卡片" -> rich interactive desktop card widget. */
export async function generateWidget(request: string, signal?: AbortSignal): Promise<Widget> {
	const r = await completeJSON<{ title: string; spec: WidgetSpec }>({
		signal,
		system: `${CARD_DESIGNER_SKILL_INSTRUCTION}\n\n请严格输出 JSON：{"title":"简洁卡片标题","spec":{"type":"card",...}}，不要输出任何额外说明。`,
		prompt: `用户需求：${request}\n当前时间：${new Date().toLocaleString("zh-CN")}\n请生成美观、可交互、能无缝自适应 1×1(xs) / 横向 2×1(wide) / 纵向 1×2(tall) / 4 格 2×2(lg) 四种布局的桌面卡片 spec（优先用 layouts 或完善的 showOn/hideOn + colsByTier/limitByTier 保证每种尺寸都干净均衡无裁切）。`,
	});
	return addWidget(r.title, r.spec);
}

export function readJsonPath(data: unknown, path: string): unknown {
	let cur: unknown = data;
	for (const key of path.split(".").filter(Boolean)) {
		if (cur === null || typeof cur !== "object") return undefined;
		cur = (cur as Record<string, unknown>)[key];
	}
	return cur;
}

/** Prompt widgets regenerate when their cache expires. */
export async function refreshPromptWidget(widget: Widget, force = false): Promise<string> {
	if (widget.spec.type !== "prompt") throw new Error("不是 prompt 小组件");
	const ttl = (widget.spec.refreshHours ?? 24) * 3600_000;
	if (!force && widget.cache && Date.now() - widget.cache.at < ttl) return widget.cache.text;
	const text = await completeText({
		system: "你为用户的新标签页小组件生成简短内容（≤120字，Markdown）。",
		prompt: `${widget.spec.prompt}\n当前时间：${new Date().toLocaleString("zh-CN")}`,
	});
	await update("widgets", widget.id, (w) => ({ ...w, cache: { at: Date.now(), text } }));
	return text;
}
