# TokenyTab

AI 原生的新标签页：把浏览器上下文（标签页、历史、书签）、个人知识库、任务和专注整合成一个由 AI 驱动的个人工作台。AI 执行引擎是 [pi](https://github.com/earendil-works/pi)（`@earendil-works/pi-ai` + `@earendil-works/pi-agent-core`）。

![首页：问候、网站导航、常用卡片和 AI 输入框](docs/screenshots/home.webp)

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/chat.webp" alt="对话：AI 生成 Markdown 文件，卡片里预览、下载"></td>
    <td width="50%"><img src="docs/screenshots/cards-dark.webp" alt="卡片页（深色主题）"></td>
  </tr>
  <tr>
    <td align="center">对话：AI 调用工具，生成可预览、下载的文件</td>
    <td align="center">卡片页：简报、专注、热榜、日历…（深色主题）</td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/screenshots/tools.webp" alt="网站工具：把网站变成 AI 能调用的工具"></td>
  </tr>
  <tr>
    <td colspan="2" align="center">网站工具：用你的登录态访问网站，读取结果或代你操作，不需要 API Key</td>
  </tr>
</table>

## 安装

### 方式一：下载发行版（推荐）

1. 前往 [Releases](https://github.com/tokeny-ai/TokenyTab/releases) 页面下载最新版本的 `tokenytab-x.y.z.zip` 并解压到本地目录。
2. Chrome 打开 `chrome://extensions`（Edge 打开 `edge://extensions`）→ 开启「开发者模式」→「加载已解压的扩展程序」→ 选择解压后的目录。
3. 打开新标签页，点右上角设置图标进入「模型」：左侧选择渠道（DeepSeek、Kimi、智谱、Claude、OpenAI…或自定义 OpenAI 兼容端点）填写 API Key，再在「全局设置」里选默认模型。改动自动保存。

### 方式二：从源码构建

```bash
npm install
npm run dev      # vite build --watch，输出到 dist/
npm run build    # 生产构建，输出到 dist/
npm run check    # 类型检查
npm run package  # 生产构建并打包到 release/tokenytab-<version>.zip
```

在 `chrome://extensions` 开启「开发者模式」后加载 `dist/` 目录即可。

### 发布新版本

同步更新 `package.json` 与 `public/manifest.json` 的 `version` 后，推送 `v*` 标签（例如 `git tag v0.1.0 && git push origin v0.1.0`）或在 GitHub Actions 手动触发 **Release** 工作流，会自动完成类型检查、构建、打包并创建 GitHub Release。

## 界面

样式在 `src/ui/styles.css`。

- **首页两屏**：「导航」（问候、网站导航、常用卡片）和「卡片」（全部卡片），用输入框上方的罗盘切换，也可以用 ← → 或在页面边缘滚动滚轮。导航按窗口高度自动决定显示几行，放不下时依次收起多余行、缩小问候、把常用卡片收成一行标签。
- **卡片网格**：拖动标题移动，拖动右边、下边或右下角调整大小，点图钉在两屏之间移动，布局自动保存。导航页的常用卡片自由摆放：拖到哪一格就停在哪一格，可以留空位，被压到的卡片挪到离原位最近的空位，整行空出来时自动收起；卡片页按顺序紧密排列。「网站」卡片像网站导航一样放一组常用网站：从同一个网站库添加，悬停出现 × 删除（可撤销），编辑模式下点网站修改、拖动排序。
- **右键菜单**：新标签页用自己的右键菜单。网站图标：打开 / 新标签页 / 新窗口打开、复制链接、让 AI 用这个网站的工具、编辑、删除；卡片：放大、固定或移回、引用到对话、改大小（1×1 到 3×2）、移除；对话里的卡片：引用、固定到首页、复制内容；回答：复制、引用；空白处：切换导航 / 卡片、历史对话、整理标签页、定制首页、外观、设置。普通链接和图片附带打开 / 复制链接。输入框、选中的文字和 Shift+右键仍用浏览器自带菜单。
- **输入框**：AI / 搜索引擎两种模式；输入时下拉给出「问 AI」、匹配的网站工具（Tab 选中）、网页搜索（Shift+Enter，搜索引擎在「设置 → 个人与偏好 → 搜索」里选：Google、必应、百度、搜狗、DuckDuckGo、Perplexity 或自定义 `%s` 网址）、标签页和历史记录；`@` 引用网站工具、标签页、笔记、工作区；`/` 唤起指令和技能：内置指令（/今日 /任务 /记 /历史…）和技能一样交给 AI 执行，选中后可以补充要求再发送；支持截图、上传图片和文本文件；可直接切换模型。
- **对话**：工具调用显示为步骤，结果渲染成卡片（网站结果、图片、表格、清单…，网站工具的 12 条结果全部显示），浏览器操作合并成一张操作卡；需要确认的操作在对话里出现确认条，不再弹窗。卡片右上角的「引用」「固定到首页」一直显示。第一次回答完成后，AI 会给对话起一个简短标题（显示在对话顶部和历史对话里），失败时沿用第一条消息。AI 工作时可以插话：Enter 发出的消息在 AI 做完当前这一步（一次工具调用或正在写的回复）后送达，Alt+Enter 则排到这次回答结束之后；等待中的消息显示在对话末尾，可以撤回，输入框为空时按 ↑ 取回编辑，点停止时它们回到输入框。
- **后台对话**：AI 还在工作时返回首页、开始新对话或打开别的对话，原对话不会中断，会在后台继续。顶栏「历史对话」显示有几个对话在进行（有操作等你确认时变橙色）；历史列表顶部的「进行中」列出这些对话，点一下就回到对话现场。侧边栏的历史按钮也会亮起提示点。后台对话完成后照常保存。
- **日历卡片**：月历带农历、节日和休 / 班标记；右侧显示所选日期是假期第几天、调休上班、周末还是工作日，以及接下来的法定假期（日期、放假天数、补班日、还有几天），点一下跳到那天。
- **面板**：网站工具、添加网站工具、外观、定制首页、标签整理、专注、设置 / 知识库 / 工作区。
- **动效**（`src/ui/motion.css`）：抽屉滑入、面板上滑、弹层与下拉渐显、对话逐条浮现、导航图标依次入场，按钮与图标有悬停和按压反馈；「外观 → 减少动画」或系统的减少动画设置会关闭全部动效。
- **侧边栏**（Alt+K）：与当前页面对话，快捷「总结此页 / 收藏 / 截图提问 / 读取此页」，当前网站还没有工具时可一键添加。

## 功能

| 模块 | 说明 |
|---|---|
| AI 智能体 | pi `Agent` + 内置工具 + 每个启用的网站工具 + 12 个浏览器操作工具；新标签页和侧边栏共用对话，对话保存在本地 |
| 网站工具 | 把网站变成 AI 能调用的工具，内置 56 个（搜索资讯、创作设计、文档效率、开发、游戏、学习研究、生活出行、购物）。五种执行方式：JSON 接口、抓取页面、后台标签页读取（用你的登录态）、打开网页应用由 AI 操作、内置实现（Photopea、Mermaid 图表、二维码、图片转换、Steam、Epic 免费游戏、arXiv、天气）。可以从当前页面创建自己的工具，在添加窗口里测试后保存 |
| 浏览器操作 | 可访问性快照 + `[ref=eN]` 引用：打开、点击、输入、按键、滚动、选择、提取文字、截图、后退、关闭。AI 总在自己的标签页里操作，不覆盖你正在看的页面 |
| 工作现场 | 不调用 AI，只分析近 7 天的浏览历史（访问方式、次数、跨天习惯、当前时段），推荐接着打开的网站；已开着的网站、搜索结果页、登录页不推荐 |
| 标签整理 | AI 按任务聚类为 Chrome 标签组并建议可关闭的标签；关闭重复标签、休眠闲置标签 |
| 知识库 | 右键「保存选中内容/此页面到 TokenyTab」，AI 自动摘要、打标签、关联已有笔记 |
| 找回浏览记忆 | 自然语言描述 → AI 扩展关键词 → Chrome 历史检索 → AI 重排 |
| 每日回顾 | 间隔重复复习收藏，加上每日洞见 |
| 本地文件夹 | File System Access API 连接一个文件夹（Obsidian 库、文档目录）：AI 可搜索和读取其中的文本文件；授权修改后，AI 生成的文件直接存进去（同名不覆盖） |
| 生成文件 | AI 用 `create_file` 写出 Markdown、纯文本、CSV、HTML、JSON 文件，`/文档` 指令直达；对话里的文件卡片按格式预览（渲染 Markdown、CSV 表格、沙箱网页），可下载、保存到文件夹、复制；每条回答也能下载为 Markdown |
| 任务收件箱 | 一句话随手记 → AI 拆成任务，AI 排今日计划 |
| 每日简报 | RSS/Atom 订阅，按设定时间自动生成，按兴趣挑 5 条 |
| 专注模式 | 设定目标和时长，打开分心网站时提醒，结束后 AI 复盘 |
| 天气 | Open-Meteo，城市在设置里填写 |
| 可生成小组件 | 一句话生成：Markdown、链接、倒计时、世界时钟、RSS、公开 JSON API 数据（带走势图）、AI 定时生成内容 |
| 技能 | 自定义 `/指令`，在「设置 → 技能」里编辑 |
| 外观 | 主题、强调色、字号、宽度、壁纸（含上传与每日轮换）、卡片风格与圆角、网站图标样式、图表样式与涨跌颜色、减少动画 |

## 架构

```
newtab.html / sidepanel.html   React UI，运行 pi Agent（扩展页面可直接 fetch 模型 API）
offscreen.html                 AI 后台任务：笔记整理、简报、专注复盘（由 service worker 派发）
background.js                  service worker：右键菜单、定时器、专注监控；不引入 pi-ai
public/content.js              页面桥：可访问性快照与 ref 交互
src/shared/ai                  pi 集成：Models、Agent 工厂、工具（tools.ts）、网站与浏览器工具（webTools.ts）
src/shared/sitetools           网站工具：目录、存储、执行、正文提取
src/shared/browserOps.ts       浏览器操作驱动（Agent 的 browser_* 工具）
src/shared/features            业务逻辑（AI + IndexedDB）
src/ui/shell                   顶栏、两屏翻页、面板路由、外观应用
src/ui/nav, board, cards       导航页、卡片网格与卡片
src/ui/chat                    输入框、对话、侧边栏组件、Photopea 桥
src/ui/overlays, views         各类面板
```

对话里的卡片和用户操作是 pi 的自定义消息（`CustomAgentMessages`：`card`、`event`），由 `convertToLlm` 折叠进下一条用户消息发给模型，所以要求 user/assistant 交替的服务商也能正常使用。

service worker 不能使用动态 `import()`，而 pi-ai 按需懒加载各家 SDK，所以 service worker 里不能引入 pi-ai，所有 AI 调用都放在扩展页面或 offscreen 文档中执行。

## 隐私

- 数据全部存在本机（IndexedDB、`chrome.storage.local`），API Key 只保存在本机。
- 「浏览历史」「书签」是可选权限，在「设置 → 隐私与权限」中按需授权。
- 只有你主动发起的 AI 请求，才会把完成任务所需的片段发送给你配置的模型服务商。
- 完整说明见 [隐私政策](PRIVACY.md)。

## 使用本地 pi 源码

当前依赖 npm 上发布的 `@earendil-works/*@1.6.1`。如果要改用本地的 [pi](https://github.com/earendil-works/pi) 源码（假设克隆在本项目旁边的 `../pi`）：先在 pi 仓库运行 `npm install && npm run build`，再在本项目运行 `npm install ../pi/packages/ai ../pi/packages/agent ../pi/packages/schema`。

## 许可证

[MIT](LICENSE)
