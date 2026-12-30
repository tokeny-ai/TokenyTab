# TokenyTab

**三个报价页，一张对比表。** 在 Chrome 或 Edge 里按 `Alt+K`，引用打开的网页，让 AI 逐项列出价格、限制和原链接。还可以把重复的网页操作存成工具。

[安装 Chrome 版](https://chromewebstore.google.com/detail/tokenytab/dohjggcaeldigijembfbbjdiaackhbdm?utm_source=github&utm_medium=referral&utm_campaign=tab_compare) · [安装 Edge 版](https://microsoftedge.microsoft.com/addons/detail/ongkldekhcipedilejibnbjbeialaclb) · [上手练习](https://tokeny-ai.github.io/TokenyTab/compare/?src=github#try) · [官网](https://tab.tokeny-ai.com/?src=github) · [English](README.en.md)

![TokenyTab 本地练习，调整人数并对比三份虚构报价](docs/screenshots/compare-zh.png)

### 不用 Key，先算一笔账

从 0.6.25 起，新装后打开新标签页即可试练。试着把 5 人拖到 4 人。松林每人每月 24 元，月费从 120 元变成 96 元，反而比 99 元的团队套餐便宜 3 元。再拖到 6 人，团队套餐超过人数限制，价格会标为待确认。点击「导出示例 CSV」即可带走表格。

这是本地计算的虚构示例，不读标签页、不调用模型。老用户可在「设置 → 关于与更新 → 上手练习」打开。商店版本较旧时也可以先用[在线报价样例](https://tokeny-ai.github.io/TokenyTab/compare/?src=github#try)。

### 用自己的网页做一次对比

1. 在「设置 → 模型」连接支持工具调用的模型。可用支持的账号授权、自己的 API Key 或本地模型。第三方服务可能收费。
2. 打开要比较的网页。按 `Alt+K` 或点击扩展图标打开侧栏，输入 `@` 逐个选择标签页。也可以用这三份虚构报价试试。[松林](https://tokeny-ai.github.io/TokenyTab/compare/assets/quotes/pine.html) · [海湾](https://tokeny-ai.github.io/TokenyTab/compare/assets/quotes/bay.html) · [麦田](https://tokeny-ai.github.io/TokenyTab/compare/assets/quotes/wheat.html)
3. 发送下面的指令，再展开工具记录，点网页标题核对原文。网页可能加载不全或限制读取，重要条款请自行确认。

> 只读取我引用的三页。按 5 人团队月付列出原价、计价单位、人数上限、计算式、月费和原链接。年付折算单列。资料不全标为待确认，不要猜。

**Edge 安装后没变化？** 在地址栏打开 `edge://extensions`，确认 TokenyTab 已启用。新建标签页，如果希望由它接管新标签页，在浏览器提示中选择「保留更改」。如受组织策略限制，请联系管理员。

### 给开发者

从 [对比指令](src/shared/features/skills.ts) 跟到 [list_tabs 和 read_tabs](src/shared/ai/tools.ts)，再看 [网页正文提取](src/shared/browser.ts) 和 [来源卡片](src/ui/cards/snapshot.tsx)。阅读[英文实现笔记](docs/compare-tabs.md)，或参考[贡献指南](CONTRIBUTING.md)接入新的网站工具。项目采用 MIT 许可，基于 [pi](https://github.com/earendil-works/pi) 构建。

## 快速安装

支持 **Chrome 120+**、**Edge** 及其他 Chromium 内核浏览器。

### 方式一：从应用商店安装（推荐）

无需开启开发者模式，支持自动更新：

- **Chrome 应用商店**：打开 [Chrome 应用商店中的 TokenyTab](https://chromewebstore.google.com/detail/tokenytab/dohjggcaeldigijembfbbjdiaackhbdm?utm_source=github&utm_medium=referral&utm_campaign=tab_compare)，点击「添加至 Chrome」。
- **Microsoft Edge 加载项**：打开 [Microsoft Edge 加载项中的 TokenyTab](https://microsoftedge.microsoft.com/addons/detail/ongkldekhcipedilejibnbjbeialaclb)，点击「获取」。

### 方式二：下载发行版（手动安装）

1. 前往 [Releases](https://github.com/tokeny-ai/TokenyTab/releases) 页面下载最新版本的 `tokenytab-x.y.z.zip` 并解压到本地目录。
2. 打开扩展管理页：Chrome 访问 `chrome://extensions`（Edge 访问 `edge://extensions`）。
3. 开启右上角「**开发者模式**」→ 点击「**加载已解压的扩展程序**」→ 选择刚才解压的目录。
4. 新建标签页，跟随首次引导配置模型渠道（账号授权、API Key 或本地模型）及按需开启可选浏览器权限即可开始使用。

### 方式三：从源码构建

需要 Node.js 22+：

```bash
git clone https://github.com/tokeny-ai/TokenyTab.git
cd TokenyTab
npm install
npm run build    # 生产构建，输出到 dist/
```

然后在 `chrome://extensions` 开启「开发者模式」加载 `dist/` 目录即可。

<details>
<summary>其他开发与打包脚本</summary>

```bash
npm run dev      # vite build --watch，监听文件变更并输出到 dist/
npm run check    # TypeScript 类型检查
npm run package  # 生产构建并打包到 release/tokenytab-<version>.zip
npm run places   # 重新生成天气地点列表 public/places.json
```

**发布新版本**：版本号只在 `package.json` 维护。执行 `npm version 0.7.0 --no-git-tag-version`，会自动同步 `package-lock.json` 与 `public/manifest.json`（`npm run check` 会校验三者一致），提交后推送 `v*` 标签（例如 `git tag v0.7.0 && git push origin v0.7.0`），或在 GitHub Actions 手动触发 **Release** 工作流，CI 会自动完成类型检查、构建、打包并创建 GitHub Release。

</details>

---

<a id="演示视频"></a>

https://github.com/user-attachments/assets/0750f75b-cd56-46af-99b2-86cd5cfea2ba

<div align="center">
  <p>
    <sub>AI 流式输出与多主题对比 · 早期版本网站工具演示 · 自由卡片缩放与互动 · 实时外观与天气主题切换 · <a href="https://github.com/tokeny-ai/TokenyTab/releases/download/v0.6.2/TokenyTab-Demo-1080p.mp4">下载 1080p 原画质版 (42 MB)</a></sub>
  </p>
</div>

---

## 核心亮点

### ⚡ 网站工具：复用你的登录态，用 144 个工具处理网页任务
- **部分网站可复用登录态，AI 任务仍需模型**：内置 **144 个** 网站工具（覆盖 AI 对话、AI 生成、搜索资讯、股票财经、创作设计、文档效率、开发、游戏娱乐、学习研究、生活出行、购物比价），支持 JSON 接口、页面抓取、后台标签页读取、网页应用操作和深度内置引擎 5 种执行模式。
- **不只是搜索，而是把专业网站变成 AI 生产力能力**：直接让 AI 驱动 **Photopea** 脚本修图、**iLoveIMG / iLovePDF** 去背景 / 人脸打码 / 图像放大 / PDF 互转压缩、**Excalidraw** 生成手绘白板图、**Carbon / 代码美图**导出高清代码 PNG、**regex101** 解析正则匹配与语法、**WolframAlpha** 符号计算与定积分、**QuickChart** 画 2x 高清统计图表、**Kroki** 渲染 PlantUML / D2 / Graphviz / C4 架构图、**LaTeX** 数学公式出图、**云端代码沙箱**真跑 Python / JS / Go / Rust / SQLite 验证结果，还能一键深读 B 站视频+热评与 GitHub 仓库完整 README。搜到的图片和上一步生成的图，下一句就能继续处理。
- **越用越会干活（AI 自动沉淀工具）**：AI 在没有现成工具的网站上替你办成一件事后，可以把做法自动存成新的「网站工具」（或点浏览器操作卡上的「存为网站工具」），下次一句话直接复用。

### 🧭 无侵入浏览器操作 & 后台并行对话
- **独立标签页执行，不打断你**：通过可访问性快照与 `[ref=eN]` 引用驱动 12 个浏览器操作工具（打开、点击、输入、按键、滚动、选择、提取文字、截图等），AI 始终在自己的标签页里操作，不覆盖你正在看的页面；敏感操作在对话流里内联确认，不弹窗打扰。
- **真正的多任务后台对话**：AI 干活时切回首页、开新对话或去干别的，原对话不会中断；支持边跑边插话（`Enter` 当前步后插队 / `Alt+Enter` 回答完排队），右上角实时显示进行中的任务数。
- **随处唤起的侧边栏（`Alt+K`）**：与新标签页共享对话记录，浏览任意网页时一键「总结此页 / 收藏 / 截图提问 / 读取此页」，或直接把当前网站创建成工具。

### 🧩 自由可控的个人工作台
- **双屏布局 + 自适应美学**：首页分「导航」与「卡片」两屏，支持自由拖拽网格、缩放卡片、网站格子混排、每张卡片独立配色（WCAG 对比度自动适配），以及随城市实时天气变换的动态背景（晴、云、雨、雪、雷雨、星空）。
- **一句话生成动态小组件**：直接对 AI 描述需求，即可生成支持 `1×1` / `2×1` / `1×2` / `2×2` 四尺寸自适应 Bento 排版的交互式桌面卡片 —— 内置离线天气、`siteTool` 网站热榜、本机工作台与上下文感知 AI 等 7 类数据源，以及番茄钟、打卡、平滑曲线图和带流体波浪/燃烧青烟物理动效的动态矢量插画（`svg` + `<liquid>` / `<burn>`）。
- **完整日常工具箱**：日历（含农历、法定节假日与补班、摸鱼日历）、每日简报、任务收件箱、专注模式、知识库与每日回顾、工作现场推荐、科学计算器、金额大写等。

### 🔒 本地优先、隐私可控、自带 Key（BYOK）
- **本地优先，无使用统计**：所有数据默认仅保存在本机浏览器（`IndexedDB` 与 `chrome.storage.local`），API Key 绝不经由第三方中转；完整说明见 [隐私政策](PRIVACY.md)。
- **可选跨设备自动云同步**：登录 Tokeny 账号即可将工作台数据压缩同步至云端私有空间，支持变更自动防抖同步与最近 5 份历史快照一键回滚；所有模型 **API Key**、第三方 **OAuth 授权**与**个人填表资料**均严格留在本地、永不上传。
- **主流模型任选**：开箱支持 DeepSeek、阿里云百炼、火山方舟、硅基流动、Kimi、智谱、MiniMax、Claude、OpenAI、Gemini 等渠道，支持添加多个自定义兼容渠道（OpenAI / Anthropic 兼容，含本地模型与中转服务）并自由命名。
- **按需授权 & 一键备份**：「浏览历史」「书签」「最常访问」均为可选权限，默认不开启；「设置 → 数据备份」支持将全部数据导出为单个 zip 包（可选是否包含 API Key）随时迁移恢复。

---

## 界面预览

<table>
  <tr>
    <td colspan="2"><img src="docs/screenshots/home.webp" alt="TokenyTab 首页：问候、网站导航、常用卡片与 AI 输入框" /></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><strong>新标签页首页</strong>：问候与天气、网站快捷导航、自由排布的常用卡片与全能 AI 输入框</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/chat.webp" alt="对话：AI 生成 Markdown 文件，卡片里预览、下载" /></td>
    <td width="50%"><img src="docs/screenshots/cards-dark.webp" alt="卡片页（深色主题）" /></td>
  </tr>
  <tr>
    <td align="center"><strong>智能对话与文件生成</strong>：调用工具、生成可预览/下载的 Markdown、CSV、HTML 等文件</td>
    <td align="center"><strong>卡片工作台（深色主题）</strong>：每日简报、专注、热榜、摸鱼日历、自定义小组件…</td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/screenshots/tools.webp" alt="网站工具：把网站变成 AI 能调用的工具" /></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><strong>网站工具库</strong>：部分工具可沿用网站的登录状态，发起 AI 任务仍需连接模型</td>
  </tr>
</table>

---

## 完整功能

| 模块 | 说明 |
|---|---|
| **AI 智能体** | 基于 [pi](https://github.com/earendil-works/pi)（`@earendil-works/pi-ai` + `@earendil-works/pi-agent-core`）+ 内置工具 + 网站工具 + 12 个浏览器操作工具；新标签页与侧边栏共用本地对话 |
| **网站工具** | 内置 144 个常用工具（含 77 个深度内置解析与渲染引擎：Photopea、iLoveIMG、iLovePDF、Excalidraw、Carbon、regex101、WolframAlpha、QuickChart、Kroki、LaTeX、代码美图、代码沙箱运行、B站视频+热评、GitHub 仓库深读等）；用已登录的豆包、即梦、通义万相账号生图 / 生视频；同花顺、东方财富、雪球查行情、看股吧讨论、读自选股；支持自建工具与 AI 自动总结沉淀 |
| **浏览器操作** | 可访问性快照 + `[ref=eN]` 引用：打开、点击、输入、按键、滚动、选择、提取文字、截图、后退、关闭，在独立标签页中运行 |
| **工作现场** | 纯本地分析近 7 天浏览习惯（不调用 AI），按时段与跨天规律推荐接着打开的网站，自动过滤已开页面与搜索/登录页 |
| **标签整理** | AI 按任务将标签聚类为 Chrome 标签组，建议可关闭的标签，一键关闭重复标签或休眠闲置标签 |
| **知识库 & 每日回顾** | 右键「保存选中内容 / 此页面到 TokenyTab」，AI 自动摘要、打标签、关联已有笔记，并结合间隔重复提炼每日洞见 |
| **找回浏览记忆** | 用自然语言描述模糊印象 → AI 扩展关键词 → 检索本机 Chrome 历史 → AI 重排找回页面 |
| **本地文件夹** | 通过 File System Access API 挂载本地目录（如 Obsidian 库），AI 可搜索读取文件，授权后直接写入生成文档（同名不覆盖） |
| **生成文件** | AI 使用 `create_file` 生成 Markdown、纯文本、CSV、HTML、JSON（`/文档` 直达），对话内直接渲染预览、复制、下载或存入本地目录 |
| **任务与专注** | 一句话随手记 → AI 拆解任务并排今日计划；专注模式自动监测分心网站并温和提醒，结束后由 AI 复盘 |
| **每日简报** | 订阅 RSS / Atom 源，按设定时间后台自动生成，按你的兴趣精选 5 条要点 |
| **天气与动态壁纸** | Open-Meteo 预报 + 内置 3500+ 国内城市区县、2600 景区、3400+ 海外中文地名离线联想；卡片与全局壁纸随实时天气与昼夜动态变化 |
| **可生成小组件 & 技能** | 生成式桌面卡片引擎（7 类数据源 + 23 种交互/图表组件 + 动态矢量流体/烟雾物理动效，原生适配 `1×1`–`2×2` 多尺寸网格）；支持在「设置 → 技能」自定义 `/指令` |
| **实用小工具** | 农历/节假日/摸鱼日历、标准/科学计算器、人民币金额大写、上香（财神 / 考神） |
| **外观与备份** | 亮/暗/跟随天气自动主题、自由网格与单卡智能配色、4 张 AI 照片壁纸 + 每日轮换、减少动画开关；全量数据一键 zip 导出与预览恢复 |

<details>
<summary>展开查看详细的界面与交互设计说明</summary>

样式位于 `src/ui/styles.css`，动效位于 `src/ui/motion.css`。

- **首页两屏**：「导航」（问候、网站导航、常用卡片）和「卡片」（全部卡片），通过输入框上方的罗盘、`← →` 方向键或在页面边缘滚动滚轮切换。导航会根据窗口高度自动调整显示行数。
- **卡片网格与网站混排**：拖动标题移动，拖动右边、下边或右下角调整大小（1×1 到 3×2），点图钉在两屏间切换，布局自动保存。导航页常用卡片支持自由摆放和留空；右键「添加网站格子」可在 1×1 格子内放入 6 个网站图标，实现网站与卡片混排。
- **智能卡片配色**：右键「背景色」为每张卡片选择 12 种预设色或自定义颜色。配色引擎按背景亮度和色相重算文字、边框、内部底色、强调色和状态色，WCAG 对比度不足时自动加深或提亮，适配纯色 / 毛玻璃 / 线框三种卡片风格。
- **专属右键菜单**：针对网站图标、卡片、对话内卡片、AI 回答与空白处提供场景化快捷菜单；输入框、选中文字与 `Shift + 右键` 保留浏览器原生菜单。
- **全能输入框**默认只占一行，长文本自动展开。点左侧 `+` 添加图片或文本文件、截图、引用内容或选择指令。也可以输入 `@` 引用网站工具、标签页、笔记或工作区，输入 `/` 打开内置指令（`/今日` `/任务` `/记` `/历史` `/文档`…）和自定义技能。
- 在新标签页点输入框右侧的 **AI** 切换到网页搜索，点 **搜索** 切回 AI。首页输入问题时可用 `Shift+Enter` 直接搜索，支持 Google、必应、百度、搜狗、DuckDuckGo、Perplexity 或自定义 `%s`。在 AI 模式下可随时切换模型。
- **流式对话与插话机制**：工具调用以步骤展示，结果渲染为富媒体卡片，浏览器操作自动合并为单张操作卡。首次回答后自动生成简短对话标题。AI 运行期间按 `Enter` 可在当前步后插队，`Alt+Enter` 排到回答结束后；空输入框按 `↑` 可取回等待中的消息编辑。
- **日历与工具卡片**：月历带农历、节日与休/班标记，并列出接下来的法定假期与补班日；计算器支持键盘输入、优先级括号、历史记录与放大切换科学计算器；金额大写支持一键复制结果。
- **动效控制**：提供抽屉滑入、面板上滑、对话浮现与图标入场动效；开启「外观 → 减少动画」或系统减少动画设置后自动关闭全部动效。

</details>

---

## 架构

```text
newtab.html / sidepanel.html   React UI，运行 pi Agent（扩展页面可直接 fetch 模型 API）
offscreen.html                 AI 后台任务：笔记整理、简报、专注复盘（由 service worker 派发）
background.js                  service worker：右键菜单、定时器、专注监控（不引入 pi-ai）
public/content.js              页面桥：可访问性快照与 [ref=eN] 交互
src/shared/ai                  pi 集成：Models、Agent 工厂、内置工具（tools.ts）、网站与浏览器工具（webTools.ts）
src/shared/sitetools           网站工具：目录（catalog.ts）、存储、执行、正文提取、自动学习（learn.ts）
src/shared/browserOps.ts       浏览器操作驱动（Agent 的 browser_* 工具）
src/shared/features            业务逻辑（AI + IndexedDB）
src/ui/shell                   顶栏、两屏翻页、面板路由、外观应用
src/ui/nav, board, cards       导航页、卡片网格与各类卡片
src/ui/chat                    输入框、对话流、侧边栏组件、Photopea 桥
src/ui/overlays, views         设置与各类功能面板
```

- **消息兼容性**：对话中的富卡片和用户操作以 pi 的自定义消息（`CustomAgentMessages`：`card`、`event`）存储，发送模型前由 `convertToLlm` 折叠进下一条用户消息，确保严格要求 `user/assistant` 交替的模型服务商同样稳定工作。
- **MV3 Service Worker 隔离**：Chrome MV3 的 Service Worker 不支持动态 `import()`，而 `pi-ai` 按需懒加载各家 SDK，因此所有 AI 调用均在扩展页面或 `offscreen` 文档中执行，Service Worker 仅负责调度与事件监听。

<details>
<summary>使用本地 pi 源码开发</summary>

当前依赖 npm 上发布的 `@earendil-works/*@1.6.1`。如果要改用本地的 [pi](https://github.com/earendil-works/pi) 源码（假设克隆在本项目旁边的 `../pi`）：

```bash
cd ../pi && npm install && npm run build
cd ../TokenyTab && npm install ../pi/packages/ai ../pi/packages/agent ../pi/packages/schema
```

</details>

---

## 隐私与安全

- **本地存储与可选同步**。工作台数据默认保存在本机。开启云同步后，笔记、对话等会上传到个人空间，模型密钥和第三方授权留在本机。
- **最小权限原则**：「浏览历史」「书签」「最常访问」为可选权限，按需在「设置 → 隐私与权限」开启。
- **网页与模型**。AI 请求会把任务所需内容发给所选服务商。网站工具、联网卡片和更新检查会访问相应服务。
- 详细说明请参阅 [隐私政策 (PRIVACY.md)](PRIVACY.md)。

---

## 参与贡献

非常欢迎提 Issue、提交 PR，尤其是**贡献新的网站工具**！

- 想要某个网站的 AI 工具？[提交网站工具请求](https://github.com/tokeny-ai/TokenyTab/issues/new?template=site-tool-request.yml)
- 发现 Bug 或有功能建议？[提交 Issue](https://github.com/tokeny-ai/TokenyTab/issues/new/choose)
- 想直接写代码或往 `catalog.ts` 新增网站工具？请阅读 [贡献指南 (CONTRIBUTING.md)](CONTRIBUTING.md)

如果 TokenyTab 帮到了你，欢迎点个 ⭐ Star 支持一下！

---

## 致谢与数据来源

- AI 执行引擎：[pi](https://github.com/earendil-works/pi)（`@earendil-works/pi-ai` + `@earendil-works/pi-agent-core`）
- 天气地点数据 `public/places.json` 由 `scripts/build-places.mjs` 基于以下公开数据生成：
  - [和风天气常用城市列表](https://github.com/qwd/LocationList)（QWeather LocationList）：中国城市、区县、港澳台和景区
  - [GeoNames](https://www.geonames.org/) `cities15000`（CC BY 4.0）：海外城市及其中文名
  - [OpenCC](https://github.com/BYVoid/OpenCC)（Apache-2.0）：繁简转换表

## 许可证

[MIT](LICENSE)
