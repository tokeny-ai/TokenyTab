import { type CSSProperties, useState } from "react";
import { CATEGORIES } from "../../shared/sitetools/catalog";
import { deleteCustomTool, draftFromPage, setToolEnabled } from "../../shared/sitetools/store";
import type { SiteTool } from "../../shared/sitetools/types";
import { useShell } from "../shell/context";
import { Icon } from "../shell/Icon";
import { lastWebTab } from "./lastWebTab";
import { ToolIcon } from "./ToolIcon";
import "./tools.css";

const ALL = "全部";
const ENABLED = "已启用";
const MINE = "我创建的";
const CATS = [ALL, ENABLED, ...CATEGORIES, MINE];

/** Execution badge: how the tool reaches the site (prototype `.tag.read/.act/.api/.app/.local`). */
function modeTag(t: SiteTool): [string, string] {
	if (t.kind === "act") return ["act", "操作"];
	if (t.kind === "app" || t.mode === "app") return ["app", "网页应用"];
	if (t.mode === "api") return ["api", "接口"];
	return ["read", "读取"];
}

/** Showcase of web-app tools: brand colour only as a corner glow and icon; the example prompt is the call to action. */
const FEATURED: { id: string; title: string; tagline: string; icon: string; brand: string; ask: string; steps: string[] }[] = [
	{
		id: "photopea-edit",
		title: "Photopea",
		tagline: "在线 PS，AI 用脚本替你修图",
		icon: "Pp",
		brand: "#18a0fb",
		ask: "把这张商品图缩放到 1080×1080，加上白色背景，导出 PNG",
		steps: ["载入图片", "脚本修图", "导出回对话"],
	},
	{
		id: "iloveimg-remove-bg",
		title: "iLoveIMG 抠图",
		tagline: "免登录 AI 去背景，原图尺寸无水印",
		icon: "iL",
		brand: "#4d90fe",
		ask: "在网上找一张小狗图片，把背景去掉",
		steps: ["找图或用附件", "上传 iLoveIMG 抠图", "透明 PNG 回对话"],
	},
	{
		id: "steam-search",
		title: "Steam 游戏助手",
		tagline: "查价格、判史低、看愿望单折扣",
		icon: "St",
		brand: "#2a475e",
		ask: "黑神话：悟空现在多少钱？是不是史低？",
		steps: ["国区价格", "史低对比", "愿望单折扣"],
	},
	{
		id: "quickchart",
		title: "QuickChart 图表",
		tagline: "一句话把数据画成 2x 高清统计图",
		icon: "QC",
		brand: "#10b981",
		ask: "把 2026 年 Q1-Q4 营收 120、165、210、290 万画成柱状图",
		steps: ["整理数据", "云端渲染 PNG", "直接下载或再修图"],
	},
	{
		id: "kroki-diagram",
		title: "Kroki 架构图",
		tagline: "PlantUML / D2 / Graphviz / C4 专业出图",
		icon: "Kr",
		brand: "#7c3aed",
		ask: "用 D2 画一张前端、API 网关、Redis 与数据库的架构图",
		steps: ["生成架构源码", "Kroki 渲染", "高清图回对话"],
	},
	{
		id: "code-run",
		title: "代码沙箱运行",
		tagline: "真跑 Python / JS / Go / Rust / SQLite 验证结果",
		icon: "▶",
		brand: "#16a34a",
		ask: "用 Python 算一下 2026 年所有 13 号星期五分别是哪几天",
		steps: ["编写代码", "云端沙箱实跑", "真实输出验证"],
	},
];

function ToolCard({ tool, on }: { tool: SiteTool; on: boolean }) {
	const { editTool, toast } = useShell();
	const [confirmDelete, setConfirmDelete] = useState(false);
	const [cls, label] = modeTag(tool);
	const toggle = () => void setToolEnabled(tool.id, !on).catch((err: Error) => toast(err.message));
	const remove = () => {
		if (!confirmDelete) return setConfirmDelete(true);
		void deleteCustomTool(tool.id).then(
			() => toast(`已删除「${tool.site} · ${tool.action}」`),
			(err: Error) => toast(err.message),
		);
	};
	return (
		<div className={`tool${on ? " on" : ""}`}>
			<div className="tool-top">
				<ToolIcon tool={tool} />
				<span className="tool-name grow">
					{tool.site} · {tool.action}
				</span>
				<button type="button" className={`switch${on ? " on" : ""}`} title={on ? "停用" : "启用"} aria-pressed={on} onClick={toggle} />
			</div>
			<div className="tool-desc">{tool.description}</div>
			{tool.example && (
				<div className="tool-ex" title={tool.example}>
					{tool.example}
				</div>
			)}
			<div className="tool-meta">
				<span className={`tag ${cls}`}>{label}</span>
				{tool.confirm && (
					<span className="tag">
						<Icon name="shield" size="s" className="tag-i" />
						需确认
					</span>
				)}
				{tool.login && <span className="tag ok">需要登录</span>}
				{tool.free && <span className="tag">免费</span>}
				{tool.custom && <span className="tag local">{tool.learned ? "AI 总结" : "我创建的"}</span>}
				{tool.custom && (
					<span className="tool-actions">
						<button type="button" className="ib sm" title="编辑" onClick={() => editTool(tool)}>
							<Icon name="pencil" size="s" />
						</button>
						<button
							type="button"
							className={confirmDelete ? "btn sm danger" : "ib sm"}
							title="删除"
							onClick={remove}
							onBlur={() => setConfirmDelete(false)}
						>
							{confirmDelete ? "确认删除" : <Icon name="trash" size="s" />}
						</button>
					</span>
				)}
			</div>
		</div>
	);
}

export function ToolsSheet() {
	const { siteTools, enabledToolIds, go, editTool, ask, toast } = useShell();
	const [query, setQuery] = useState("");
	const [cat, setCat] = useState(ALL);
	const q = query.trim().toLowerCase();

	const inCat = (t: SiteTool, c: string) => (c === ALL ? true : c === ENABLED ? enabledToolIds.has(t.id) : c === MINE ? !!t.custom : !t.custom && t.category === c);
	const list = siteTools.filter(
		(t) => inCat(t, cat) && (!q || `${t.site} ${t.action} ${t.description} ${t.example} ${t.category} ${t.domain}`.toLowerCase().includes(q)),
	);
	const overview = cat === ALL && !q;

	const fromPage = async () => {
		try {
			const tab = await lastWebTab();
			editTool(draftFromPage(tab.url, tab.title ?? ""));
		} catch (err) {
			toast((err as Error).message);
		}
	};

	const grid = (tools: SiteTool[]) => (
		<div className="tool-grid">
			{tools.map((t) => (
				<ToolCard key={t.id} tool={t} on={enabledToolIds.has(t.id)} />
			))}
		</div>
	);

	return (
		<>
			<div className="backdrop" onClick={() => go("home")} />
			<section className="sheet v-tools">
				<div className="sheet-head">
					<div>
						<h2>网站工具</h2>
						<p>把网站变成 AI 能调用的工具。AI 在后台标签页里用你的登录态访问网站，读取结果或代你操作，不需要 API Key。</p>
					</div>
					<div className="right">
						<button type="button" className="btn" onClick={() => void fromPage()}>
							<Icon name="pointer" size="s" />
							从当前页面创建
						</button>
						<button type="button" className="btn primary" onClick={() => editTool()}>
							<Icon name="plus" size="s" />
							添加网站工具
						</button>
						<button type="button" className="ib" title="关闭" onClick={() => go("home")}>
							<Icon name="x" size="l" />
						</button>
					</div>
				</div>
				<div className="sheet-bar">
					<label className="search">
						<Icon name="search" size="s" />
						<input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索工具：图片、PDF、Steam、翻译…" />
					</label>
					<div className="cats">
						{CATS.map((c) => (
							<button type="button" key={c} className={c === cat ? "on" : ""} onClick={() => setCat(c)}>
								{c}
								<b>{siteTools.filter((t) => inCat(t, c)).length}</b>
							</button>
						))}
					</div>
				</div>
				<div className="sheet-body">
					{overview && (
						<div>
							<div className="sec-title">
								<h3>不只是搜索：把网页应用变成工具</h3>
								<span className="meta">AI 打开网页应用、调用它的功能、把结果交还给你</span>
							</div>
							<div className="feat">
								{FEATURED.map((f) => (
									<div key={f.id} className="feat-card" style={{ "--brand": f.brand } as CSSProperties}>
										<div className="feat-top">
											<span className="feat-icon">{f.icon}</span>
											<div className="grow">
												<h4>{f.title}</h4>
												<p>{f.tagline}</p>
											</div>
										</div>
										<ol className="feat-steps">
											{f.steps.map((step) => (
												<li key={step}>{step}</li>
											))}
										</ol>
										<button type="button" className="feat-try" onClick={() => ask(f.ask)} title="发送这句话试一试">
											<Icon name="sparkles" size="s" />
											<span className="grow ellipsis">{f.ask}</span>
											<Icon name="chevr" size="s" className="feat-go" />
										</button>
									</div>
								))}
							</div>
						</div>
					)}

					<div>
						{list.length === 0 ? (
							<div className="empty-tools">
								{q ? `没有找到「${query.trim()}」相关的工具` : cat === MINE ? "还没有自己创建的工具" : "这里还没有工具"} ·{" "}
								<button type="button" className="link-btn" onClick={() => editTool()}>
									把任意网站变成工具 →
								</button>
							</div>
						) : overview ? (
							[...CATEGORIES, MINE].map((c) => {
								const items = list.filter((t) => inCat(t, c));
								if (!items.length) return null;
								return (
									<div key={c} className="tool-sec">
										<div className="sec-title">
											<h3>{c}</h3>
											<span className="meta">
												{items.length} 个 · 已启用 {items.filter((t) => enabledToolIds.has(t.id)).length}
											</span>
										</div>
										{grid(items)}
									</div>
								);
							})
						) : (
							<>
								<div className="sec-title">
									<h3>{q ? `搜索「${query.trim()}」` : cat}</h3>
									<span className="meta">{list.length} 个</span>
								</div>
								{grid(list)}
							</>
						)}
					</div>
				</div>
			</section>
		</>
	);
}
