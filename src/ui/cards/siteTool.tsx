// 网站工具 card: a tool the AI saved from its own work (save_site_tool), shown live from the store — what it does, how
// it gets there (a URL, a JSON endpoint or the steps it took), and 试一下 / 修改 / 停用 / 删除 so the user stays in charge of what it
// learned.
import { Pencil, Play, Trash2 } from "lucide-react";
import { useState } from "react";
import type { CardSpec } from "../../shared/cards";
import { toolDisplay } from "../../shared/sitetools/i18n";
import { toolSteps } from "../../shared/sitetools/learn";
import { deleteCustomTool, setToolEnabled } from "../../shared/sitetools/store";
import { useBi, useLocale } from "../hooks";
import { ToolIcon } from "../overlays/ToolIcon";
import { useShell } from "../shell/context";
import { CardFrame, Empty, IconButton } from "./CardFrame";
import { useCanvas } from "./context";

export function SiteToolCard({ card }: { card: Extract<CardSpec, { kind: "site-tool" }> }) {
	const { siteTools, enabledToolIds, editTool, ask, surface } = useShell();
	const canvas = useCanvas();
	const locale = useLocale();
	const t = useBi();
	const [confirmDelete, setConfirmDelete] = useState(false);
	const tool = siteTools.find((x) => x.id === card.id);
	if (!tool)
		return (
			<CardFrame icon="zap" tone="violet" title={t("网站工具", "Site Tool")} subtitle={t("已删除", "Deleted")}>
				<Empty>{t("这个网站工具已经删除", "This site tool has been deleted")}</Empty>
			</CardFrame>
		);
	const disp = toolDisplay(tool, locale);
	const on = enabledToolIds.has(tool.id);
	const steps = toolSteps(tool);
	const toggle = () =>
		void setToolEnabled(tool.id, !on).then(() =>
			canvas.toast(on ? t(`已停用「${disp.site} · ${disp.action}」`, `Disabled "${disp.site} · ${disp.action}"`) : t(`已启用「${disp.site} · ${disp.action}」`, `Enabled "${disp.site} · ${disp.action}"`)),
		);
	const remove = () => {
		if (!confirmDelete) return setConfirmDelete(true);
		void deleteCustomTool(tool.id).then(() => canvas.toast(t(`已删除「${disp.site} · ${disp.action}」`, `Deleted "${disp.site} · ${disp.action}"`)));
	};
	return (
		<CardFrame
			icon="zap"
			tone="violet"
			badge={<ToolIcon tool={tool} />}
			title={`${disp.site} · ${disp.action}`}
			subtitle={`${tool.learned ? t("AI 总结的网站工具", "AI-learned site tool") : t("自建网站工具", "Custom site tool")} · ${on ? t("已启用", "Enabled") : t("已停用", "Disabled")}`}
			className="stool"
			actions={
				<>
					{surface === "newtab" && <IconButton icon={Pencil} label={t("修改", "Edit")} onClick={() => editTool(tool)} />}
					<IconButton icon={Trash2} label={confirmDelete ? t("再点一次删除", "Click again to delete") : t("删除", "Delete")} active={confirmDelete} onClick={remove} />
				</>
			}
			footer={
				<>
					<button type="button" className="btn sm" disabled={!on} title={on ? t(`发送「${disp.example}」试一下`, `Try "${disp.example}"`) : t("先启用", "Enable first")} onClick={() => ask(disp.example)}>
						<Play className="i s" />
						{t("试一下", "Try it")}
					</button>
					<span className="grow" />
					<span className="meta">{on ? t("已启用，AI 会自动调用", "Enabled · AI uses automatically") : t("已停用", "Disabled")}</span>
					<button type="button" className={`switch${on ? " on" : ""}`} role="switch" aria-checked={on} aria-label={t("启用", "Enable")} onClick={toggle} />
				</>
			}
		>
			<p className="stool-desc">{disp.description}</p>
			<div className="stool-how">
				<span className={`tag ${tool.kind === "act" ? "act" : tool.mode === "app" ? "app" : "read"}`}>
					{tool.mode === "app"
						? t(`打开网页 · ${steps.length} 步操作`, `Open app · ${steps.length} steps`)
						: tool.mode === "api"
							? t("公开接口 · 返回数据", "JSON API · structured data")
							: t("直达网址 · 读取结果", "Direct URL · extract results")}
				</span>
				{tool.confirm && <span className="tag">{t("运行前确认", "Confirm before running")}</span>}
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
