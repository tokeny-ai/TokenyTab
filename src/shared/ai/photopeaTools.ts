// photopea_* tools: the agent drives a visible Photopea editor step by step (open → script steps →
// inspect → export). The session itself lives in the chat UI (src/ui/chat/photopea.tsx), which shows
// the editor while it is active; these tools only see the PhotopeaSession contract below.
import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";
import type { ImageContent, TextContent } from "@earendil-works/pi-ai";
import { bool, int, obj, oneOf, opt, str } from "./schema";
import { blobToDataUrl } from "../sitetools/run";
import type { BrowserStepDetails, WebToolHost } from "./webTools";

export interface PhotopeaLayer {
	name: string;
	kind: string;
	visible: boolean;
	/** Nesting depth inside layer groups. */
	depth: number;
	/** [left, top, right, bottom] in document pixels. */
	bounds?: number[];
	text?: string;
}

export interface PhotopeaDoc {
	name: string;
	width: number;
	height: number;
	layers: PhotopeaLayer[];
	activeLayer?: string;
}

export interface PhotopeaStepResult {
	/** The active document after the step (undefined when none is open). */
	doc?: PhotopeaDoc;
	/** Strings the script sent with app.echoToOE. */
	echoes: string[];
	/** The script threw (message from Photopea). */
	error?: string;
	/** Downscaled render of the document after the step. */
	preview?: Blob;
}

export type PhotopeaFormat = "png" | "jpg" | "webp";

/** A visible Photopea editor the agent works in across several tool calls. */
export interface PhotopeaSession {
	/** Opens the editor if needed, then the image (or a blank canvas) as the active document. */
	open(source: { image?: Blob; width?: number; height?: number; transparent?: boolean }, signal?: AbortSignal): Promise<PhotopeaStepResult>;
	run(script: string, label: string, signal?: AbortSignal): Promise<PhotopeaStepResult>;
	inspect(signal?: AbortSignal): Promise<PhotopeaStepResult>;
	exportImage(format: PhotopeaFormat, signal?: AbortSignal): Promise<Blob>;
	close(): void;
}

const MIME: Record<PhotopeaFormat, string> = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };

function docText(doc: PhotopeaDoc | undefined): string {
	if (!doc) return "当前没有打开的文档。";
	const layers = doc.layers.map((l) => {
		const extra = [l.kind, l.visible ? "" : "隐藏", l.bounds ? `[${l.bounds.join(",")}]` : "", l.text ? `文字「${l.text.slice(0, 40)}」` : ""].filter(Boolean).join("，");
		return `${"  ".repeat(l.depth)}- ${l.name}（${extra}）`;
	});
	return `文档「${doc.name}」${doc.width}×${doc.height}px，${doc.layers.length} 个图层${doc.activeLayer ? `，当前图层「${doc.activeLayer}」` : ""}：\n${layers.join("\n")}`;
}

async function stepResult(title: string, r: PhotopeaStepResult): Promise<AgentToolResult<BrowserStepDetails>> {
	if (r.error) throw new Error(`Photopea 脚本出错：${r.error}\n${docText(r.doc)}`);
	const lines = [title];
	if (r.echoes.length) lines.push(`脚本输出：\n${r.echoes.join("\n").slice(0, 2000)}`);
	lines.push(docText(r.doc));
	const content: (TextContent | ImageContent)[] = [{ type: "text", text: lines.join("\n") }];
	if (!r.preview) return { content, details: { step: title } };
	const src = await blobToDataUrl(r.preview);
	content.push({ type: "image", data: src.split(",")[1], mimeType: r.preview.type || "image/webp" });
	return { content, details: { step: title, card: { kind: "image", src, title: `Photopea · ${title}`, download: "photopea-preview.webp" } } };
}

export function photopeaTools(host: WebToolHost): AgentTool<any, BrowserStepDetails>[] {
	const session = (): PhotopeaSession => {
		if (!host.photopeaSession) throw new Error("Photopea 只能在新标签页或侧边栏的对话中使用");
		return host.photopeaSession;
	};
	return [
		{
			name: "photopea_open",
			label: "Photopea 打开",
			description:
				"在对话里打开一个用户能看到的 Photopea 编辑器会话（后续用 photopea_run 分步编辑，photopea_export 导出）。source：attachment = 对话里最近的一张图片（用户附件或上一步图片工具的结果，默认，有图片时），url = 网络图片，blank = 新建空白画布（width/height，默认 1080×1080）。",
			parameters: obj({
				source: opt(oneOf(["attachment", "url", "blank"])),
				url: opt(str({ description: "source=url 时的图片地址" })),
				width: opt(int({ description: "空白画布宽度（像素）" })),
				height: opt(int({ description: "空白画布高度（像素）" })),
				transparent: opt(bool({ description: "空白画布使用透明背景" })),
			}),
			execute: async (_id, p: { source?: "attachment" | "url" | "blank"; url?: string; width?: number; height?: number; transparent?: boolean }, signal) => {
				const source = p.source ?? (p.url ? "url" : host.lastImage?.() ? "attachment" : "blank");
				let image: Blob | undefined;
				if (source === "attachment") {
					image = host.lastImage?.();
					if (!image) throw new Error("对话里没有图片：请让用户附加图片，或用 source=url / source=blank");
				} else if (source === "url") {
					if (!p.url) throw new Error("source=url 需要 url");
					const res = await fetch(p.url, { signal });
					if (!res.ok) throw new Error(`图片下载失败 ${res.status}`);
					image = await res.blob();
				}
				const width = p.width ?? 1080;
				const height = p.height ?? 1080;
				const r = await session().open({ image, width, height, transparent: p.transparent }, signal);
				if (!r.doc) throw new Error(image ? "Photopea 没能打开这张图片（格式不支持或文件损坏）" : "Photopea 没能新建画布");
				return stepResult(image ? "已在 Photopea 中打开图片" : `已新建 ${width}×${height} 画布`, r);
			},
		},
		{
			name: "photopea_run",
			label: "Photopea 编辑",
			description:
				"在当前 Photopea 会话里执行一步 Photoshop 脚本（JavaScript），返回文档与图层信息和预览图。常用：var doc = app.activeDocument; doc.resizeImage(w, h); doc.resizeCanvas(w, h); doc.crop([l, t, r, b]); doc.rotateCanvas(90); " +
				"文字图层：var t = doc.artLayers.add(); t.kind = LayerKind.TEXT; t.textItem.contents = '标题'; t.textItem.size = 64; t.textItem.position = [x, y]; var c = new SolidColor(); c.rgb.hexValue = 'ff3366'; t.textItem.color = c; " +
				"调整：doc.activeLayer.adjustBrightnessContrast(20, 10); doc.activeLayer.applyGaussianBlur(4); doc.activeLayer.desaturate(); doc.flatten()。可用 app.echoToOE(字符串) 回传结果。不要调用 saveToOE（导出用 photopea_export）。每次只做一步，并用 label 说明这一步。",
			parameters: obj({
				script: str({ description: "Photopea / Photoshop JavaScript" }),
				label: str({ description: "这一步在做什么（展示给用户），如「添加标题文字」" }),
			}),
			execute: async (_id, p: { script: string; label: string }, signal) => stepResult(p.label, await session().run(p.script, p.label, signal)),
		},
		{
			name: "photopea_inspect",
			label: "Photopea 查看文档",
			description: "读取当前 Photopea 文档的尺寸、图层列表（名称、类型、可见性、边界、文字内容）和预览图。",
			parameters: obj({}),
			execute: async (_id, _p: Record<string, never>, signal) => stepResult("当前文档", await session().inspect(signal)),
		},
		{
			name: "photopea_export",
			label: "Photopea 导出",
			description: "导出当前 Photopea 文档为图片并展示给用户（可下载）。默认导出后结束会话；keepOpen=true 保持编辑器打开。",
			parameters: obj({ format: opt(oneOf(["png", "jpg", "webp"])), keepOpen: opt(bool()) }),
			execute: async (_id, p: { format?: PhotopeaFormat; keepOpen?: boolean }, signal) => {
				const format = p.format ?? "png";
				const s = session();
				const blob = await s.exportImage(format, signal);
				if (!p.keepOpen) s.close();
				const src = await blobToDataUrl(new Blob([blob], { type: MIME[format] }));
				return {
					content: [{ type: "text", text: `已导出 ${format.toUpperCase()}（${Math.round(blob.size / 1024)} KB），结果已展示给用户${p.keepOpen ? "，编辑器仍保持打开" : "，Photopea 会话已结束"}。` }],
					details: { step: `导出 ${format.toUpperCase()}`, card: { kind: "image", src, title: "Photopea 导出", download: `photopea.${format === "jpg" ? "jpg" : format}` } },
				};
			},
		},
	];
}
