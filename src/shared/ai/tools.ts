import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";
import { arr, bool, int, obj, oneOf, opt, str, unknown } from "./schema";
import {
	closeTabs,
	discardIdleTabs,
	fetchReadable,
	findDuplicateTabs,
	getActiveWebTab,
	groupTabs,
	hostOf,
	listTabs,
	openUrls,
	readTab,
	searchBookmarks,
	searchHistory,
	toSavedTab,
} from "../browser";
import { addToBoard, type CardSpec, listBoard, parseShowCard, saveBoard, SHOW_CARD_DOC } from "../cards";
import { auditRichCardSpec } from "../cardDsl";
import { getAll } from "../db";
import { type AutomationSchedule, describeSchedule, listAutomations, saveAutomation } from "../features/automations";
import { buildBrief } from "../features/brief";
import { startFocus } from "../features/focus";
import { FILE_FORMAT_IDS, FILE_FORMATS, fileBlob, fileName, resolveFormat } from "../features/files";
import { getFolderStatus, readLocalFile, saveToFolder, searchLocalFiles } from "../features/localfiles";
import { forgetMemory, type MemoryCategory, saveMemory } from "../features/memory";
import { addNote, searchNotes } from "../features/notes";
import { addTasks, selectTasks, setTaskDone, type TaskScope } from "../features/tasks";
import { addWidget, updateWidget, WIDGET_SPEC_DOC, widgetDefaultSpan } from "../features/widgets";
import { planTabClusters, restoreWorkspace, saveWorkspace, semanticHistorySearch } from "../features/workspace";
import { BUILTIN_TOOLS } from "../sitetools/catalog";
import { agentToolName } from "../sitetools/store";
import type { SiteTool } from "../sitetools/types";
import type { WidgetSpec } from "../types";
import { createWebToolGroups, createWebTools, type WebToolGroups, type WebToolHost } from "./webTools";

export type ToolHost = WebToolHost;

/** UI payload of a tool result: the card rendered under the tool call. */
export interface ToolCardDetails {
	card?: CardSpec;
}

/** Identity helper so each tool's `params` is typed from its schema. */
function defineTool<P extends object>(tool: AgentTool<P, ToolCardDetails>): AgentTool<P, ToolCardDetails> {
	return tool;
}

function ok(text: string, card?: CardSpec): AgentToolResult<ToolCardDetails> {
	return { content: [{ type: "text", text }], details: { card } };
}

const json = (value: unknown): string => JSON.stringify(value);

/** Core workspace/browser/notes/tasks/files tools (without web/site/photopea tools). */
export function createCoreTools(host: ToolHost): AgentTool<any, ToolCardDetails>[] {
	return [
		// ── Canvas ───────────────────────────────────────────────────
		defineTool({
			name: "show_card",
			label: "展示卡片",
			description: `在对话中展示一张卡片。${SHOW_CARD_DOC}`,
			parameters: obj({ card: unknown({ description: "卡片 JSON 对象" }) }),
			execute: async (_id, p) => {
				const card = parseShowCard(p.card);
				return ok(`已展示 ${card.kind} 卡片`, card);
			},
		}),

		// ── Tabs & pages ─────────────────────────────────────────────
		defineTool({
			name: "list_tabs",
			label: "查看标签页",
			description: "列出浏览器中打开的网页标签（id、标题、URL、是否当前激活、窗口）。",
			parameters: obj({ currentWindowOnly: opt(bool({ description: "只看当前窗口" })) }),
			execute: async (_id, p) => {
				const tabs = await listTabs({ currentWindow: p.currentWindowOnly });
				return ok(
					json(tabs.map(({ id, windowId, title, url, active }) => ({ id, windowId, title, url, active }))),
					{ kind: "tabs", tabIds: tabs.map((t) => t.id) },
				);
			},
		}),
		defineTool({
			name: "get_active_tab",
			label: "读取当前页面",
			description: "读取用户当前正在看的网页的正文和选中文字。",
			parameters: obj({}),
			execute: async () => {
				const tab = await getActiveWebTab();
				if (!tab) throw new Error("当前激活的不是普通网页（可能是新标签页或浏览器内置页面）。");
				const page = await readTab(tab.id);
				return ok(json(page), { kind: "pages", pages: [{ tabId: tab.id, title: page.title, url: page.url, chars: page.text.length }] });
			},
		}),
		defineTool({
			name: "read_tabs",
			label: "读取标签页",
			description: "读取一个或多个已打开标签页的正文，用于跨页面问答、对比、总结。",
			parameters: obj({
				tabIds: arr(int(), { description: "标签页 id，来自 list_tabs" }),
				maxCharsEach: opt(int({ description: "每页最多字符数，默认 8000" })),
			}),
			execute: async (_id, p) => {
				const pages = await Promise.all(
					p.tabIds.map((id) => readTab(id, p.maxCharsEach ?? 8000).catch((e: Error) => ({ tabId: id, error: e.message }))),
				);
				const read = pages.flatMap((pg) => ("text" in pg ? [{ tabId: pg.tabId, title: pg.title, url: pg.url, chars: pg.text.length }] : []));
				return ok(json(pages), { kind: "pages", pages: read });
			},
		}),
		defineTool({
			name: "fetch_url",
			label: "抓取网页",
			description: "抓取任意 URL 的正文（不打开标签页）。",
			parameters: obj({ url: str() }),
			execute: async (_id, p, signal) => {
				const page = await fetchReadable(p.url, 12000, signal);
				return ok(json(page), { kind: "pages", pages: [{ title: page.title, url: p.url, chars: page.text.length }] });
			},
		}),
		defineTool({
			name: "open_urls",
			label: "打开网页",
			description: "在新标签页（或新窗口）打开 URL。",
			parameters: obj({ urls: arr(str()), newWindow: opt(bool()) }),
			execute: async (_id, p) => {
				await openUrls(p.urls, { newWindow: p.newWindow });
				return ok(`已打开 ${p.urls.length} 个页面`);
			},
		}),
		defineTool({
			name: "plan_tab_groups",
			label: "规划标签分组",
			description: "分析所有打开的标签页，生成按任务分组 + 建议关闭的方案，以卡片形式交给用户确认后一键应用。",
			parameters: obj({}),
			execute: async (_id, _p, signal) => {
				const { plan, tabs } = await planTabClusters(signal);
				// Nothing to apply (few tabs, or the model found no grouping): no empty action card.
				if (plan.groups.length === 0 && plan.close.length === 0) return ok(`${tabs.length} 个标签无需分组或关闭`);
				return ok(json(plan), {
					kind: "tab-plan",
					plan,
					tabs: tabs.map(({ id, title, url, favIconUrl }) => ({ id, title, url, favIconUrl })),
				});
			},
		}),
		defineTool({
			name: "group_tabs",
			label: "标签分组",
			description: "直接把标签页分组（Chrome 标签组）。color 可选 blue/red/yellow/green/pink/purple/cyan/orange/grey。",
			parameters: obj({
				groups: arr(obj({ name: str(), tabIds: arr(int()), color: opt(str()) })),
			}),
			execute: async (_id, p) => ok(`已分组 ${await groupTabs(p.groups)} 个标签页`),
		}),
		defineTool({
			name: "close_tabs",
			label: "关闭标签页",
			description: "关闭标签页（会先请用户确认）。",
			parameters: obj({ tabIds: arr(int()), reason: str({ description: "向用户说明为什么关闭" }) }),
			executionMode: "sequential",
			execute: async (_id, p) => {
				const tabs = (await listTabs()).filter((t) => p.tabIds.includes(t.id));
				const confirmed = await host.confirm(`关闭 ${tabs.length} 个标签页？\n${p.reason}\n\n${tabs.map((t) => `· ${t.title}`).join("\n")}`);
				if (!confirmed) return ok("用户取消了关闭操作");
				await closeTabs(tabs.map((t) => t.id));
				return ok(`已关闭 ${tabs.length} 个标签页`);
			},
		}),
		defineTool({
			name: "close_duplicate_tabs",
			label: "关闭重复标签",
			description: "找出重复打开的同一页面，确认后只保留一份。",
			parameters: obj({}),
			execute: async () => {
				const dups = findDuplicateTabs(await listTabs());
				const extra = dups.flatMap((d) => d.extra);
				if (!extra.length) return ok("没有重复的标签页");
				const confirmed = await host.confirm(`关闭 ${extra.length} 个重复标签页？\n\n${dups.map((d) => `· ${d.keep.title} ×${d.extra.length + 1}`).join("\n")}`);
				if (!confirmed) return ok("用户取消了关闭操作");
				await closeTabs(extra.map((t) => t.id));
				return ok(`已关闭 ${extra.length} 个重复标签页`);
			},
		}),
		defineTool({
			name: "discard_idle_tabs",
			label: "休眠闲置标签",
			description: "让长时间没看的后台标签页休眠以释放内存（标签保留，点开时重新加载）。",
			parameters: obj({ idleMinutes: opt(int({ description: "闲置多少分钟算闲置，默认 30" })) }),
			execute: async (_id, p) => ok(`已休眠 ${await discardIdleTabs(p.idleMinutes ?? 30)} 个闲置标签页`),
		}),

		// ── Workspaces ────────────────────────────────────────────────
		defineTool({
			name: "save_workspace",
			label: "保存工作区",
			description: "把一组标签页保存为可恢复的工作区（项目）。不传 tabIds 时保存当前窗口全部标签。",
			parameters: obj({ name: opt(str()), tabIds: opt(arr(int())) }),
			execute: async (_id, p) => {
				const all = await listTabs({ currentWindow: !p.tabIds });
				const tabs = p.tabIds ? all.filter((t) => p.tabIds!.includes(t.id)) : all;
				const ws = await saveWorkspace({ tabs: tabs.map(toSavedTab), name: p.name });
				return ok(`已保存工作区「${ws.name}」（${ws.tabs.length} 个标签），id=${ws.id}`, { kind: "workspaces", ids: [ws.id] });
			},
		}),
		defineTool({
			name: "list_workspaces",
			label: "查看工作区",
			description: "列出已保存的工作区。",
			parameters: obj({}),
			execute: async () => {
				const list = (await getAll("workspaces")).sort((a, b) => b.createdAt - a.createdAt);
				return ok(
					json(list.map((w) => ({ id: w.id, name: w.name, summary: w.summary, tabs: w.tabs.length, createdAt: new Date(w.createdAt).toLocaleString() }))),
					{ kind: "workspaces" },
				);
			},
		}),
		defineTool({
			name: "restore_workspace",
			label: "恢复工作区",
			description: "在新窗口重新打开某个工作区的全部标签。",
			parameters: obj({ id: str() }),
			execute: async (_id, p) => ok(`已恢复工作区「${(await restoreWorkspace(p.id)).name}」`),
		}),

		// ── History & bookmarks ──────────────────────────────────────
		defineTool({
			name: "search_history",
			label: "搜索浏览历史",
			description: "按关键词搜索浏览历史（标题和 URL）。query 为空字符串时返回该时间段内最近访问的页面。语义描述请先自行拆成多个关键词分别搜索。",
			parameters: obj({
				query: str(),
				days: opt(int({ description: "回溯天数，默认 7" })),
				maxResults: opt(int({ description: "默认 50" })),
			}),
			execute: async (_id, p) => {
				const hits = await searchHistory(p.query, { days: p.days, maxResults: p.maxResults ?? 50 });
				return ok(
					json(hits.map((h) => ({ title: h.title, url: h.url, lastVisit: new Date(h.lastVisitTime).toLocaleString(), visits: h.visitCount }))),
					{ kind: "history", query: p.query || "最近访问", results: hits.slice(0, 12).map(({ url, title, lastVisitTime }) => ({ url, title, lastVisitTime })) },
				);
			},
		}),
		defineTool({
			name: "find_history",
			label: "找回浏览记忆",
			description: "按一段描述找回浏览过的页面（如「上周看的讲 React 缓存的文章」）：自动扩展关键词检索浏览历史，按相关度挑出最多 8 条并说明理由。已知确切关键词时用 search_history。",
			parameters: obj({ query: str({ description: "用户对页面的描述" }), days: opt(int({ description: "回溯天数，默认 30" })) }),
			execute: async (_id, p, signal) => {
				const results = await semanticHistorySearch(p.query, { days: p.days, signal });
				return ok(
					json(results.map((r) => ({ title: r.title, url: r.url, lastVisit: new Date(r.lastVisitTime).toLocaleString(), reason: r.reason }))),
					{ kind: "history", query: p.query, results: results.map(({ url, title, lastVisitTime, reason }) => ({ url, title, lastVisitTime, reason })) },
				);
			},
		}),
		defineTool({
			name: "search_bookmarks",
			label: "搜索书签",
			description: "按关键词搜索浏览器书签。",
			parameters: obj({ query: str() }),
			execute: async (_id, p) => {
				const hits = await searchBookmarks(p.query);
				return ok(json(hits), { kind: "links", title: `书签：${p.query}`, items: hits.slice(0, 12) });
			},
		}),

		// ── Knowledge base ────────────────────────────────────────────
		defineTool({
			name: "search_notes",
			label: "搜索知识库",
			description: "在用户的收藏/笔记知识库中搜索。query 为空返回最近的笔记。",
			parameters: obj({ query: str(), limit: opt(int()) }),
			execute: async (_id, p) => {
				const notes = await searchNotes(p.query, p.limit ?? 10);
				return ok(
					json(notes.map((n) => ({ id: n.id, title: n.title, url: n.url, tags: n.tags, summary: n.summary, content: n.content.slice(0, 1500), createdAt: new Date(n.createdAt).toLocaleDateString() }))),
					{ kind: "notes", ids: notes.map((n) => n.id), title: p.query ? `知识库：${p.query}` : "最近笔记" },
				);
			},
		}),
		defineTool({
			name: "save_note",
			label: "保存笔记",
			description: "把内容保存到知识库（会自动生成摘要和标签）。",
			parameters: obj({ content: str(), title: opt(str()), url: opt(str()), tags: opt(arr(str())) }),
			execute: async (_id, p) => {
				const note = await addNote(p);
				return ok(`已保存到知识库：${note.title}`, { kind: "notes", ids: [note.id], title: "已保存" });
			},
		}),
		defineTool({
			name: "search_local_files",
			label: "搜索本地文件夹",
			description: "在用户连接的本地文件夹中全文搜索文本文件（Markdown、txt、CSV、HTML、JSON），返回路径和片段。",
			parameters: obj({ query: str({ description: "空格分隔的关键词" }) }),
			execute: async (_id, p) => {
				const hits = await searchLocalFiles(p.query);
				return ok(json(hits), { kind: "local-files", query: p.query, hits });
			},
		}),
		defineTool({
			name: "read_local_file",
			label: "读取本地文件",
			description: "读取本地文件夹中的文本文件，path 来自 search_local_files。",
			parameters: obj({ path: str() }),
			execute: async (_id, p) => {
				const text = await readLocalFile(p.path);
				return ok(text, { kind: "pages", pages: [{ title: p.path, url: "", chars: text.length }] });
			},
		}),

		// ── Files ─────────────────────────────────────────────────────
		defineTool({
			name: "create_file",
			label: "生成文件",
			description:
				"生成一个文件交给用户：Markdown(md)、纯文本(txt)、CSV 表格(csv)、网页(html)、JSON(json)。用户要求写文档、报告、清单、表格、网页或导出内容时使用。content 是完整的文件内容：CSV 第一行是表头，逗号分隔，含逗号、引号或换行的单元格用双引号包起来；HTML 写成完整的单页，样式写在页面里，不引用外部脚本。对话里会显示文件卡片供预览、下载；用户连接了本地文件夹且允许修改时会直接存进去（不覆盖同名文件）。不要在回复里重复文件内容。",
			parameters: obj({
				filename: str({ description: "文件名，用中文概括主题，可带扩展名，如「周报 11月第4周.md」" }),
				content: str({ description: "完整的文件内容" }),
				format: opt(oneOf(FILE_FORMAT_IDS, { description: "省略时按扩展名判断，默认 md" })),
			}),
			execute: async (_id, p) => {
				const format = resolveFormat(p.filename, p.format);
				let name = fileName(p.filename, format);
				let savedTo: string | undefined;
				// Saving needs edit access; only when it is already granted, since asking for it takes a click.
				if ((await getFolderStatus())?.writable) {
					const saved = await saveToFolder(name, fileBlob(p.content, format, name.replace(/\.[^.]+$/, "")), { prompt: false });
					name = saved.name;
					savedTo = `${saved.folder}/${saved.name}`;
				}
				const card: CardSpec = { kind: "file", name, format, content: p.content, savedTo };
				return ok(
					savedTo
						? `已生成「${name}」（${FILE_FORMATS[format].label}），并保存到本地文件夹：${savedTo}。`
						: `已生成「${name}」（${FILE_FORMATS[format].label}），用户可以在卡片上预览、下载或保存到本地文件夹。`,
					card,
				);
			},
		}),

		// ── Tasks & focus ─────────────────────────────────────────────
		defineTool({
			name: "list_tasks",
			label: "查看任务",
			description: "列出任务。scope：today 今天的计划（还没排计划时是最靠前的 6 个待办）/ open 未完成（默认，含 12 小时内刚完成的）/ all 全部含已完成。",
			parameters: obj({
				scope: opt(str({ description: "today | open | all，默认 open" })),
				includeDone: opt(bool({ description: "true 等同 scope=all" })),
			}),
			execute: async (_id, p) => {
				const scope: TaskScope = p.scope === "today" || p.scope === "all" ? p.scope : p.includeDone ? "all" : "open";
				return ok(json(selectTasks(await getAll("tasks"), scope)), { kind: "tasks", scope });
			},
		}),
		defineTool({
			name: "add_tasks",
			label: "添加任务",
			description: "向任务收件箱添加任务。priority: 1 重要紧急 / 2 一般 / 3 可延后；due 格式 YYYY-MM-DD。",
			parameters: obj({
				tasks: arr(obj({ title: str(), detail: opt(str()), priority: opt(int()), estimateMin: opt(int()), due: opt(str()) })),
			}),
			execute: async (_id, p) => {
				const created = await addTasks(p.tasks);
				return ok(`已添加 ${created.length} 个任务：${created.map((t) => `${t.title}(id=${t.id})`).join("；")}`, {
					kind: "tasks",
					ids: created.map((t) => t.id),
				});
			},
		}),
		defineTool({
			name: "complete_task",
			label: "完成任务",
			description: "把任务标记为完成（或撤销）。",
			parameters: obj({ id: str(), done: opt(bool()) }),
			execute: async (_id, p) => {
				await setTaskDone(p.id, p.done ?? true);
				return ok("已更新任务状态", { kind: "tasks", ids: [p.id] });
			},
		}),
		defineTool({
			name: "start_focus",
			label: "开始专注",
			description: "开始一次专注会话：期间打开分心网站会收到提醒，结束后自动生成复盘。",
			parameters: obj({ goal: str(), minutes: int({ minimum: 5, maximum: 240 }) }),
			execute: async (_id, p) => {
				await startFocus(p.goal, p.minutes);
				return ok(`专注已开始：${p.goal}（${p.minutes} 分钟）`, { kind: "focus" });
			},
		}),

		// ── Brief & widgets ───────────────────────────────────────────
		defineTool({
			name: "get_brief",
			label: "每日简报",
			description: "获取今天的资讯简报（基于用户订阅源，按兴趣筛选）。",
			parameters: obj({ refresh: opt(bool()) }),
			execute: async (_id, p, signal) => {
				const brief = await buildBrief({ force: p.refresh, signal });
				return brief ? ok(json(brief), { kind: "brief" }) : ok("没有可用的订阅源内容，请在设置中添加 RSS 订阅。");
			},
		}),
		defineTool({
			name: "save_memory",
			label: "记住偏好",
			description:
				"把用户明确希望长期记住的个人偏好、习惯、背景信息或固定工作方式存进跨会话长期记忆（如「以后周报用英文」「我常住杭州」「偏好简洁列表」）。只存长期有效的信息，不存一次性任务或密码/密钥。",
			parameters: obj({
				text: str({ description: "简洁的一句话记忆内容" }),
				category: opt(oneOf(["preference", "profile", "workflow", "fact"], { description: "类型：preference 偏好 / profile 个人信息 / workflow 工作习惯 / fact 常用事实" })),
			}),
			execute: async (_id, p) => {
				const { item, updated } = await saveMemory(p.text, (p.category as MemoryCategory | undefined) ?? "preference");
				return ok(`${updated ? "已更新" : "已记住"}长期记忆「${item.text}」（用户可随时在「设置 → 个人与偏好 → AI 长期记忆」中查看或删除）。`);
			},
		}),
		defineTool({
			name: "delete_memory",
			label: "忘记偏好",
			description: "当用户要求忘掉之前记住的某条偏好或信息过时时，按关键词或记忆 id 删除对应的长期记忆。",
			parameters: obj({ query: str({ description: "要删除的记忆 id 或关键词" }) }),
			execute: async (_id, p) => {
				const removed = await forgetMemory(p.query);
				if (!removed.length) return ok(`没有找到与「${p.query}」匹配的长期记忆。`);
				return ok(`已删除 ${removed.length} 条长期记忆：${removed.map((m) => `「${m.text}」`).join("、")}`);
			},
		}),
		defineTool({
			name: "list_automations",
			label: "查看定时任务",
			description: "列出用户已配置的定时自动任务及其调度时间与最近执行状态。",
			parameters: obj({}),
			execute: async () => {
				const list = await listAutomations();
				if (!list.length) return ok("当前没有已配置的定时自动任务（可以在「设置 → 定时任务」中管理，或直接让我帮你创建）。");
				return ok(
					json(
						list.map((r) => ({
							id: r.id,
							name: r.name,
							enabled: r.enabled,
							schedule: describeSchedule(r),
							lastStatus: r.lastStatus,
							lastRunAt: r.lastRunAt,
							lastSummary: r.lastSummary,
						})),
					),
				);
			},
		}),
		defineTool({
			name: "create_automation",
			label: "创建定时任务",
			description:
				"创建一个定时后台自主运行的 AI 任务（如每天早 8:30 生成科技速递、每周五下午 5 点自动整理本周周报）。后台运行结果会自动保存为对话与知识库笔记并推送桌面通知。",
			parameters: obj({
				name: str({ description: "任务名称，如「每日科技速递」「每周五周报」" }),
				prompt: str({ description: "到点时交给 AI 自动执行的完整指令（可点名工具或技能）" }),
				schedule: oneOf(["daily", "weekly", "interval"], { description: "调度类型：daily 每天 / weekly 每周 / interval 每隔几小时" }),
				hour: opt(int({ description: "小时（0–23，daily/weekly 使用，默认 9）" })),
				minute: opt(int({ description: "分钟（0–59，daily/weekly 使用，默认 0）" })),
				weekday: opt(int({ description: "周几（0=周日, 1=周一…5=周五, 6=周六，weekly 使用，默认 5）" })),
				intervalHours: opt(int({ description: "间隔小时数（1–24，interval 使用，默认 6）" })),
			}),
			execute: async (_id, p) => {
				const rule = await saveAutomation({
					name: p.name.trim(),
					prompt: p.prompt.trim(),
					enabled: true,
					schedule: p.schedule as AutomationSchedule,
					hour: p.hour ?? 9,
					minute: p.minute ?? 0,
					weekday: p.weekday,
					intervalHours: p.intervalHours,
					saveToNote: true,
					notify: true,
				});
				return ok(`已创建定时任务「${rule.name}」（${describeSchedule(rule)}），到点后会在后台自动执行并将结果存入对话与知识库。可在「设置 → 定时任务」中随时编辑、立即运行或停用。`);
			},
		}),
		defineTool({
			name: "create_widget",
			label: "创建桌面卡片",
			description: `设计并创建一个高颜值、可交互、多尺寸自适应的桌面卡片，并自动放到首页/卡片页。优先使用 {"type":"card", ...} 组合规范。\n${WIDGET_SPEC_DOC}`,
			parameters: obj({
				title: str({ description: "简洁的卡片标题" }),
				spec: unknown({ description: '卡片 spec JSON 对象（推荐 {"type":"card", ...}）' }),
				pin: opt(bool({ description: "是否固定到首页「常用卡片」，默认 true" })),
			}),
			execute: async (_id, p) => {
				const widget = await addWidget(p.title, p.spec as WidgetSpec);
				const span = widgetDefaultSpan(widget);
				const pinned = p.pin !== false;
				await addToBoard({ kind: "widget", id: widget.id }, { pinned, ...span });
				const audit = widget.spec.type === "card" ? auditRichCardSpec(widget.spec) : [];
				const auditNote = audit.length ? `\n\n[多尺寸布局审计提示]：\n- ${audit.join("\n- ")}\n如需优化小尺寸观感，可立即调用 update_widget(id="${widget.id}") 调整。` : "";
				return ok(
					`已创建桌面卡片「${widget.title}」（ID: ${widget.id}，推荐尺寸 ${span.cw}×${span.ch}，已${pinned ? "固定到首页" : "添加到卡片页"}，支持自由调整大小与拖拽）。${auditNote}`,
					{ kind: "widget", id: widget.id },
				);
			},
		}),
		defineTool({
			name: "update_widget",
			label: "修改桌面卡片",
			description: "按 ID 更新已有桌面卡片的标题或 spec（布局、组件、配色背景、数据源、交互状态或推荐尺寸），立即生效。",
			parameters: obj({
				id: str({ description: "要修改的卡片 ID" }),
				title: opt(str({ description: "可选新标题" })),
				spec: opt(unknown({ description: "可选完整新 spec JSON 对象" })),
			}),
			execute: async (_id, p) => {
				const widget = await updateWidget(p.id, { title: p.title, spec: p.spec as WidgetSpec | undefined });
				const span = widgetDefaultSpan(widget);
				if (p.spec) {
					const board = await listBoard();
					let changed = false;
					const next = board.map((item) => {
						if (item.card.kind === "widget" && item.card.id === widget.id && (item.cw !== span.cw || item.ch !== span.ch)) {
							changed = true;
							return { ...item, cw: span.cw, ch: span.ch };
						}
						return item;
					});
					if (changed) await saveBoard(next);
				}
				const audit = widget.spec.type === "card" ? auditRichCardSpec(widget.spec) : [];
				const auditNote = audit.length ? `\n\n[多尺寸布局审计提示]：\n- ${audit.join("\n- ")}` : "";
				return ok(`已更新桌面卡片「${widget.title}」（ID: ${widget.id}）${auditNote}`, { kind: "widget", id: widget.id });
			},
		}),
	];
}

export interface WorkbenchToolGroups extends WebToolGroups {
	core: AgentTool<any, ToolCardDetails>[];
}

/** Tool groups for progressive disclosure via toolRouter; also refreshes dynamic UI labels for custom site tools. */
export function createWorkbenchToolGroups(host: ToolHost): WorkbenchToolGroups {
	registerSiteToolLabels(host.siteTools);
	return {
		core: createCoreTools(host),
		...createWebToolGroups(host),
	};
}

export function createTools(host: ToolHost): AgentTool<any, ToolCardDetails>[] {
	registerSiteToolLabels(host.siteTools);
	return [...createCoreTools(host), ...createWebTools(host)];
}

let staticLabels: Record<string, string> | undefined;
const dynamicSiteLabels = new Map<string, string>();

/** Keep UI labels up to date whenever custom / learned site_* tools are loaded or saved. */
export function registerSiteToolLabels(siteTools: Pick<SiteTool, "id" | "site" | "action">[]): void {
	for (const t of siteTools) {
		dynamicSiteLabels.set(agentToolName(t as SiteTool), `${t.site} · ${t.action}`);
	}
}

function getStaticLabels(): Record<string, string> {
	if (!staticLabels) {
		const base = Object.fromEntries(createTools({ confirm: async () => false, siteTools: BUILTIN_TOOLS }).map((t) => [t.name, t.label]));
		staticLabels = { ...base, find_site_tools: "查找网站工具" };
	}
	return staticLabels;
}

/** Short UI label for a tool call: the tool's label plus its main argument. */
export function describeToolCall(name: string, args: Record<string, unknown>, siteTools?: SiteTool[]): string {
	if (siteTools?.length) registerSiteToolLabels(siteTools);
	const label = dynamicSiteLabels.get(name) ?? getStaticLabels()[name] ?? name;
	const url = typeof args.url === "string" ? hostOf(args.url) : "";
	const query =
		typeof args.query === "string"
			? args.query
			: typeof args.prompt === "string"
				? args.prompt.replace(/\s+/g, " ").slice(0, 48)
				: "";
	// browser_fill_form: field count; browser_click_at: the point; photopea_run: the step's own label.
	const detail =
		typeof args.label === "string"
			? args.label
			: Array.isArray(args.fields)
				? `${args.fields.length} 项`
				: typeof args.x === "number" && typeof args.y === "number"
					? `(${Math.round(args.x)}, ${Math.round(args.y)})`
					: "";
	return [label, url || query || detail].filter(Boolean).join(" · ");
}
