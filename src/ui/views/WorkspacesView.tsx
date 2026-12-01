import { type CSSProperties, useState } from "react";
import { hostOf } from "../../shared/browser";
import { getAll, remove } from "../../shared/db";
import { restoreWorkspace, saveCurrentWindow } from "../../shared/features/workspace";
import type { Workspace } from "../../shared/types";
import { Empty, Status } from "../cards/CardFrame";
import { useAsyncAction, useBi, useStoreQuery } from "../hooks";
import { Icon } from "../shell/Icon";

function WorkspaceRow({ ws }: { ws: Workspace }) {
	const t = useBi();
	const [open, setOpen] = useState(false);
	return (
		<div className="lib-col">
			<div className="lib-row">
				<span className="lib-tile" style={{ "--tone": "var(--teal)" } as CSSProperties}>
					<Icon name="briefcase" size="s" />
				</span>
				<div className="grow">
					<b>{ws.name}</b>
					<div className="meta">
						{t(`${ws.tabs.length} 个标签`, `${ws.tabs.length} tabs`)} · {new Date(ws.createdAt).toLocaleString()}
						{ws.summary ? ` · ${ws.summary}` : ""}
					</div>
				</div>
				<button type="button" className="btn sm" onClick={() => restoreWorkspace(ws.id, true)}>
					<Icon name="play" size="s" />
					{t("新窗口恢复", "Open in New Window")}
				</button>
				<button type="button" className="btn ghost sm" onClick={() => restoreWorkspace(ws.id, false)}>
					{t("当前窗口打开", "Open Here")}
				</button>
				<button type="button" className="ib sm" title={open ? t("收起", "Collapse") : t("查看标签", "Show tabs")} aria-expanded={open} onClick={() => setOpen(!open)}>
					<Icon name={open ? "chevd" : "chevr"} size="s" />
				</button>
				<button type="button" className="ib sm" title={t("删除", "Delete")} onClick={() => confirm(t(`删除工作区「${ws.name}」？`, `Delete workspace "${ws.name}"?`)) && remove("workspaces", ws.id)}>
					<Icon name="trash" size="s" />
				</button>
			</div>
			{open && (
				<div className="tab-list">
					{ws.tabs.map((tab) => (
						<a key={tab.url} href={tab.url} target="_blank" rel="noreferrer">
							<span>{tab.title || tab.url}</span>
							<span className="meta">{hostOf(tab.url)}</span>
						</a>
					))}
				</div>
			)}
		</div>
	);
}

export function WorkspacesView() {
	const t = useBi();
	const workspaces = useStoreQuery(["workspaces"], async () => (await getAll("workspaces")).sort((a, b) => b.createdAt - a.createdAt), [] as Workspace[]);
	const action = useAsyncAction();
	return (
		<div className="pn">
			<div className="pn-head">
				<span className="pn-ico">
					<Icon name="briefcase" />
				</span>
				<h3>
					{t("已保存的工作区", "Saved Workspaces")} <span className="meta">{t(`${workspaces.length} 个`, `${workspaces.length}`)}</span>
				</h3>
				<button type="button" className="btn primary sm" disabled={action.busy} onClick={() => action.run(() => saveCurrentWindow())}>
					<Icon name="plus" size="s" />
					{t("保存当前窗口", "Save Current Window")}
				</button>
			</div>
			<p className="note">{t("AI 会根据标签内容自动命名。", "AI automatically names workspaces from their open tabs.")}</p>
			<Status action={action} />
			{workspaces.length === 0 && <Empty>{t("还没有工作区。", "No saved workspaces yet.")}</Empty>}
			{workspaces.map((ws) => (
				<WorkspaceRow key={ws.id} ws={ws} />
			))}
		</div>
	);
}
