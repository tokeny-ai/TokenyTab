import { type CSSProperties, useMemo, useState } from "react";
import { CATEGORIES } from "../../shared/sitetools/catalog";
import { toolCategoryLabel, toolDisplay, toolsForLocale } from "../../shared/sitetools/i18n";
import { deleteCustomTool, draftFromPage, setToolEnabled } from "../../shared/sitetools/store";
import type { SiteTool } from "../../shared/sitetools/types";
import { useBi, useLocale } from "../hooks";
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
function modeTag(t: SiteTool, en: boolean): [string, string] {
	if (t.builtin === "ai-chat") return ["app", en ? "AI Chat" : "AI 对话"];
	if (t.kind === "act") return ["act", en ? "Action" : "操作"];
	if (t.kind === "app" || t.mode === "app") return ["app", en ? "Web App" : "网页应用"];
	if (t.mode === "api") return ["api", "API"];
	return ["read", en ? "Read" : "读取"];
}

/** Showcase of web-app tools: brand colour only as a corner glow and icon; the example prompt is the call to action. */
const FEATURED: { id: string; title: string; titleEn: string; tagline: string; taglineEn: string; icon: string; brand: string; ask: string; askEn: string; steps: string[]; stepsEn: string[] }[] = [
	{
		id: "chatgpt-ask",
		title: "多模型网页会诊",
		titleEn: "Multi-AI Web Council",
		tagline: "后台直连 ChatGPT / Claude / Gemini / DeepSeek / Qwen / 豆包 / Perplexity / Grok",
		taglineEn: "Query ChatGPT, Claude, Gemini, DeepSeek, Qwen, Perplexity & Grok in parallel",
		icon: "AI",
		brand: "#10a37f",
		ask: "把「独立开发者做 SaaS 最容易踩的 3 个坑」同时问一下 ChatGPT、Claude 和 DeepSeek，汇总它们的共识与分歧",
		askEn: "Ask ChatGPT, Claude, and Gemini for the top 3 SaaS pitfalls for solo founders, then compare their answers",
		steps: ["复用网页登录态", "多标签并发提问", "提取全文汇总对比"],
		stepsEn: ["Reuse web login", "Query tabs in parallel", "Compare full replies"],
	},
	{
		id: "photopea-edit",
		title: "Photopea",
		titleEn: "Photopea",
		tagline: "在线 PS，AI 用脚本替你修图",
		taglineEn: "Online Photoshop — AI edits images via scripts",
		icon: "Pp",
		brand: "#18a0fb",
		ask: "把这张商品图缩放到 1080×1080，加上白色背景，导出 PNG",
		askEn: "Resize this product image to 1080×1080 on white and export PNG",
		steps: ["载入图片", "脚本修图", "导出回对话"],
		stepsEn: ["Load image", "Run PS script", "Export to chat"],
	},
	{
		id: "iloveimg-remove-bg",
		title: "iLoveIMG 抠图",
		titleEn: "iLoveIMG Cutout",
		tagline: "免登录 AI 去背景，原图尺寸无水印",
		taglineEn: "No-login AI background removal, full-res PNG",
		icon: "iL",
		brand: "#4d90fe",
		ask: "在网上找一张小狗图片，把背景去掉",
		askEn: "Find a photo of a golden retriever and remove its background",
		steps: ["找图或用附件", "上传 iLoveIMG 抠图", "透明 PNG 回对话"],
		stepsEn: ["Find or attach photo", "Remove background", "Return transparent PNG"],
	},
	{
		id: "steam-search",
		title: "Steam 游戏助手",
		titleEn: "Steam Deal Finder",
		tagline: "查价格、判史低、看愿望单折扣",
		taglineEn: "Check prices, historical lows, and wishlist deals",
		icon: "St",
		brand: "#2a475e",
		ask: "黑神话：悟空现在多少钱？是不是史低？",
		askEn: "What is Elden Ring's price on Steam and its historical low?",
		steps: ["国区价格", "史低对比", "愿望单折扣"],
		stepsEn: ["Store price", "Historical low", "Wishlist deals"],
	},
	{
		id: "quickchart",
		title: "QuickChart 图表",
		titleEn: "QuickChart",
		tagline: "一句话把数据画成 2x 高清统计图",
		taglineEn: "Turn numbers into crisp 2x charts from one prompt",
		icon: "QC",
		brand: "#10b981",
		ask: "把 2026 年 Q1-Q4 营收 120、165、210、290 万画成柱状图",
		askEn: "Plot a bar chart of Q1–Q4 revenue: 120, 165, 210, 290",
		steps: ["整理数据", "云端渲染 PNG", "直接下载或再修图"],
		stepsEn: ["Structure data", "Render 2x PNG", "Download or edit"],
	},
	{
		id: "kroki-diagram",
		title: "Kroki 架构图",
		titleEn: "Kroki Diagrams",
		tagline: "PlantUML / D2 / Graphviz / C4 专业出图",
		taglineEn: "Render PlantUML, D2, Graphviz & C4 diagrams",
		icon: "Kr",
		brand: "#7c3aed",
		ask: "用 D2 画一张前端、API 网关、Redis 与数据库的架构图",
		askEn: "Draw a D2 architecture diagram with Web, API Gateway, Redis & Postgres",
		steps: ["生成架构源码", "Kroki 渲染", "高清图回对话"],
		stepsEn: ["Author diagram", "Render via Kroki", "Return crisp PNG"],
	},
	{
		id: "code-run",
		title: "代码沙箱运行",
		titleEn: "Code Sandbox",
		tagline: "真跑 Python / JS / Go / Rust / SQLite 验证结果",
		taglineEn: "Run real Python, JS, Go, Rust & SQLite to verify answers",
		icon: "▶",
		brand: "#16a34a",
		ask: "用 Python 算一下 2026 年所有 13 号星期五分别是哪几天",
		askEn: "Use Python to list every Friday the 13th in 2026",
		steps: ["编写代码", "云端沙箱实跑", "真实输出验证"],
		stepsEn: ["Write code", "Run in sandbox", "Verified output"],
	},
];

function ToolCard({ tool, on }: { tool: SiteTool; on: boolean }) {
	const { editTool, toast } = useShell();
	const locale = useLocale();
	const t = useBi();
	const en = locale === "en";
	const disp = toolDisplay(tool, locale);
	const [confirmDelete, setConfirmDelete] = useState(false);
	const [cls, label] = modeTag(tool, en);
	const toggle = () => void setToolEnabled(tool.id, !on).catch((err: Error) => toast(err.message));
	const remove = () => {
		if (!confirmDelete) return setConfirmDelete(true);
		void deleteCustomTool(tool.id).then(
			() => toast(t(`已删除「${disp.site} · ${disp.action}」`, `Deleted "${disp.site} · ${disp.action}"`)),
			(err: Error) => toast(err.message),
		);
	};
	return (
		<div className={`tool${on ? " on" : ""}`}>
			<div className="tool-top">
				<ToolIcon tool={tool} />
				<span className="tool-name grow">
					{disp.site} · {disp.action}
				</span>
				<button type="button" className={`switch${on ? " on" : ""}`} title={on ? t("停用", "Disable") : t("启用", "Enable")} aria-pressed={on} onClick={toggle} />
			</div>
			<div className="tool-desc">{disp.description}</div>
			{disp.example && (
				<div className="tool-ex" title={disp.example}>
					{disp.example}
				</div>
			)}
			<div className="tool-meta">
				<span className={`tag ${cls}`}>{label}</span>
				{tool.confirm && (
					<span className="tag">
						<Icon name="shield" size="s" className="tag-i" />
						{t("需确认", "Confirm")}
					</span>
				)}
				{tool.login && <span className="tag ok">{t("需要登录", "Login")}</span>}
				{tool.free && <span className="tag">{t("免费", "Free")}</span>}
				{tool.custom && <span className="tag local">{tool.learned ? t("AI 总结", "AI Learned") : t("我创建的", "Custom")}</span>}
				{tool.custom && (
					<span className="tool-actions">
						<button type="button" className="ib sm" title={t("编辑", "Edit")} onClick={() => editTool(tool)}>
							<Icon name="pencil" size="s" />
						</button>
						<button
							type="button"
							className={confirmDelete ? "btn sm danger" : "ib sm"}
							title={t("删除", "Delete")}
							onClick={remove}
							onBlur={() => setConfirmDelete(false)}
						>
							{confirmDelete ? t("确认删除", "Confirm") : <Icon name="trash" size="s" />}
						</button>
					</span>
				)}
			</div>
		</div>
	);
}

export function ToolsSheet() {
	const { siteTools, enabledToolIds, go, editTool, ask, toast } = useShell();
	const locale = useLocale();
	const t = useBi();
	const en = locale === "en";
	const [query, setQuery] = useState("");
	const [cat, setCat] = useState(ALL);
	const q = query.trim().toLowerCase();

	const orderedTools = useMemo(() => toolsForLocale(siteTools, locale), [siteTools, locale]);
	const inCat = (tool: SiteTool, c: string) => (c === ALL ? true : c === ENABLED ? enabledToolIds.has(tool.id) : c === MINE ? !!tool.custom : !tool.custom && tool.category === c);
	const list = orderedTools.filter((tool) => {
		if (!inCat(tool, cat)) return false;
		if (!q) return true;
		const d = toolDisplay(tool, locale);
		return `${tool.site} ${tool.action} ${d.site} ${d.action} ${d.description} ${d.example} ${d.category} ${tool.domain}`.toLowerCase().includes(q);
	});
	const overview = cat === ALL && !q;
	const catLabel = (c: string) => (c === ALL ? t("全部", "All") : c === ENABLED ? t("已启用", "Enabled") : toolCategoryLabel(c, locale));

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
			{tools.map((tool) => (
				<ToolCard key={tool.id} tool={tool} on={enabledToolIds.has(tool.id)} />
			))}
		</div>
	);

	return (
		<>
			<div className="backdrop" onClick={() => go("home")} />
			<section className="sheet v-tools">
				<div className="sheet-head">
					<div>
						<h2>{t("网站工具", "Site Tools")}</h2>
						<p>
							{t(
								"把网站变成 AI 能调用的工具。AI 在后台标签页里用你的登录态访问网站，读取结果或代你操作，不需要 API Key。",
								"Turn live websites into AI tools. AI uses public APIs or your browser session to search, read, and run web apps — no extra API keys needed.",
							)}
						</p>
					</div>
					<div className="right">
						<button type="button" className="btn" onClick={() => void fromPage()}>
							<Icon name="pointer" size="s" />
							{t("从当前页面创建", "From Current Page")}
						</button>
						<button type="button" className="btn primary" onClick={() => editTool()}>
							<Icon name="plus" size="s" />
							{t("添加网站工具", "Add Site Tool")}
						</button>
						<button type="button" className="ib" title={t("关闭", "Close")} onClick={() => go("home")}>
							<Icon name="x" size="l" />
						</button>
					</div>
				</div>
				<div className="sheet-bar">
					<label className="search">
						<Icon name="search" size="s" />
						<input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("搜索工具：图片、PDF、Steam、翻译…", "Search tools: Reddit, GitHub, IMDb, Steam, images…")} />
					</label>
					<div className="cats">
						{CATS.map((c) => (
							<button type="button" key={c} className={c === cat ? "on" : ""} onClick={() => setCat(c)}>
								{catLabel(c)}
								<b>{orderedTools.filter((tool) => inCat(tool, c)).length}</b>
							</button>
						))}
					</div>
				</div>
				<div className="sheet-body">
					{overview && (
						<div>
							<div className="sec-title">
								<h3>{t("不只是搜索：把网页应用变成工具", "Beyond Search: Web Apps as AI Tools")}</h3>
								<span className="meta">{t("AI 打开网页应用、调用它的功能、把结果交还给你", "AI drives web apps, renders charts & edits images right in chat")}</span>
							</div>
							<div className="feat">
								{FEATURED.map((f) => {
									const prompt = en ? f.askEn : f.ask;
									return (
										<div key={f.id} className="feat-card" style={{ "--brand": f.brand } as CSSProperties}>
											<div className="feat-top">
												<span className="feat-icon">{f.icon}</span>
												<div className="grow">
													<h4>{en ? f.titleEn : f.title}</h4>
													<p>{en ? f.taglineEn : f.tagline}</p>
												</div>
											</div>
											<ol className="feat-steps">
												{(en ? f.stepsEn : f.steps).map((step) => (
													<li key={step}>{step}</li>
												))}
											</ol>
											<button type="button" className="feat-try" onClick={() => ask(prompt)} title={t("发送这句话试一试", "Click to try this prompt")}>
												<Icon name="sparkles" size="s" />
												<span className="grow ellipsis">{prompt}</span>
												<Icon name="chevr" size="s" className="feat-go" />
											</button>
										</div>
									);
								})}
							</div>
						</div>
					)}

					<div>
						{list.length === 0 ? (
							<div className="empty-tools">
								{q ? t(`没有找到「${query.trim()}」相关的工具`, `No tools match "${query.trim()}"`) : cat === MINE ? t("还没有自己创建的工具", "No custom tools yet") : t("这里还没有工具", "No tools here")} ·{" "}
								<button type="button" className="link-btn" onClick={() => editTool()}>
									{t("把任意网站变成工具 →", "Turn any site into a tool →")}
								</button>
							</div>
						) : overview ? (
							[...CATEGORIES, MINE].map((c) => {
								const items = list.filter((tool) => inCat(tool, c));
								if (!items.length) return null;
								return (
									<div key={c} className="tool-sec">
										<div className="sec-title">
											<h3>{catLabel(c)}</h3>
											<span className="meta">
												{t(`${items.length} 个 · 已启用 ${items.filter((tool) => enabledToolIds.has(tool.id)).length}`, `${items.length} tools · ${items.filter((tool) => enabledToolIds.has(tool.id)).length} enabled`)}
											</span>
										</div>
										{grid(items)}
									</div>
								);
							})
						) : (
							<>
								<div className="sec-title">
									<h3>{q ? t(`搜索「${query.trim()}」`, `Search "${query.trim()}"`) : catLabel(cat)}</h3>
									<span className="meta">{t(`${list.length} 个`, `${list.length} tools`)}</span>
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
