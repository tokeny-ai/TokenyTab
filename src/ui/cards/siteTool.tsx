// 网站工具 card: a tool the AI saved from its own work (save_site_tool), shown live from the store — what it does, how
// it gets there (a URL, a JSON endpoint or the steps it took), and 试一下 / 修改 / 停用 / 删除 so the user stays in charge of what it
// learned.
import { Pencil, Play, Trash2 } from "lucide-react";
import { useState } from "react";
import type { CardSpec } from "../../shared/cards";
import { toolSteps } from "../../shared/sitetools/learn";
import { deleteCustomTool, setToolEnabled } from "../../shared/sitetools/store";
import { ToolIcon } from "../overlays/ToolIcon";
import { useShell } from "../shell/context";
import { CardFrame, Empty, IconButton } from "./CardFrame";
import { useCanvas } from "./context";

export function SiteToolCard({ card }: { card: Extract<CardSpec, { kind: "site-tool" }> }) {
	const { siteTools, enabledToolIds, editTool, ask, surface } = useShell();
	const canvas = useCanvas();
	const [confirmDelete, setConfirmDelete] = useState(false);
	const tool = siteTools.find((t) => t.id === card.id);
	if (!tool)
		return (
			<CardFrame icon="zap" tone="violet" title="网站工具" subtitle="已删除">
				<Empty>这个网站工具已经删除</Empty>
			</CardFrame>
		);
	const on = enabledToolIds.has(tool.id);
	const steps = toolSteps(tool);
	const toggle = () => void setToolEnabled(tool.id, !on).then(() => canvas.toast(on ? `已停用「${tool.site} · ${tool.action}」` : `已启用「${tool.site} · ${tool.action}」`));
	const remove = () => {
		if (!confirmDelete) return setConfirmDelete(true);
		void deleteCustomTool(tool.id).then(() => canvas.toast(`已删除「${tool.site} · ${tool.action}」`));
	};
	return (
		<CardFrame
			icon="zap"
			tone="violet"
			badge={<ToolIcon tool={tool} />}
			title={`${tool.site} · ${tool.action}`}
			subtitle={`${tool.learned ? "AI 总结的网站工具" : "自建网站工具"} · ${on ? "已启用" : "已停用"}`}
			className="stool"
			actions={
				<>
					{surface === "newtab" && <IconButton icon={Pencil} label="修改" onClick={() => editTool(tool)} />}
					<IconButton icon={Trash2} label={confirmDelete ? "再点一次删除" : "删除"} active={confirmDelete} onClick={remove} />
				</>
			}
			footer={
				<>
					<button type="button" className="btn sm" disabled={!on} title={on ? `发送「${tool.example}」试一下` : "先启用"} onClick={() => ask(tool.example)}>
						<Play className="i s" />
						试一下
					</button>
					<span className="grow" />
					<span className="meta">{on ? "已启用，AI 会自动调用" : "已停用"}</span>
					<button type="button" className={`switch${on ? " on" : ""}`} role="switch" aria-checked={on} aria-label="启用" onClick={toggle} />
				</>
			}
		>
			<p className="stool-desc">{tool.description}</p>
			<div className="stool-how">
				<span className={`tag ${tool.kind === "act" ? "act" : tool.mode === "app" ? "app" : "read"}`}>
					{tool.mode === "app" ? `打开网页 · ${steps.length} 步操作` : tool.mode === "api" ? "公开接口 · 返回数据" : "直达网址 · 读取结果"}
				</span>
				{tool.confirm && <span className="tag">运行前确认</span>}
				{tool.params.map((p) => (
					<span key={p.name} className="tag" title={p.description}>
						{`{${p.name}}`} {p.description !== p.name ? p.description : ""}
					</span>
				))}
			</div>
			<code className="stool-url" title={tool.url}>
				{tool.url}
			</code>
			{steps.length > 0 && (
				<ol className="stool-steps">
					{steps.map((s, i) => (
						<li key={i}>{s}</li>
					))}
				</ol>
			)}
		</CardFrame>
	);
}
