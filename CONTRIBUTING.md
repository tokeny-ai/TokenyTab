# 参与贡献 TokenyTab

感谢你对 **TokenyTab** 的关注！无论是修复一个细节、提一个网站工具点子、完善英文国际化，还是直接提交 PR，我们都非常欢迎。

*(English contributors: PRs for new website tools, bug fixes, and English i18n are very welcome! Run `npm install`, `npm run check`, and `npm run build` to test locally in `chrome://extensions`.)*

---

## 本地开发环境

### 环境要求
- Node.js **22+**
- Chrome 120+ 或 Edge（支持 Manifest V3 与 Side Panel）

### 启动步骤

```bash
git clone https://github.com/tokeny-ai/TokenyTab.git
cd TokenyTab
npm install
npm run dev      # 监听变动并构建到 dist/
```

1. 打开 `chrome://extensions`（Edge 打开 `edge://extensions`）。
2. 开启右上角「开发者模式」，点击「加载已解压的扩展程序」，选择项目根目录下的 `dist/`。
3. 每次代码重新构建后：
   - 修改新标签页 / 侧边栏代码：直接刷新标签页即可生效；
   - 修改 `background.js`、`public/content.js` 或 `public/manifest.json`：需要在 `chrome://extensions` 点击扩展卡片上的刷新按钮。

### 提交前检查

```bash
npm run check    # TypeScript 类型检查（CI 必过）
npm run build    # 生产构建检查
```

---

## 最推荐的贡献方式：新增一个「网站工具」

TokenyTab 的核心特色之一是开箱即用的**网站工具库**（定义在 `src/shared/sitetools/catalog.ts`，类型定义见 `src/shared/sitetools/types.ts`）。为一个常用网站补上工具通常只需要 **15~25 行声明式配置**！

### 5 种执行模式 (`mode`)

| `mode` | 适用场景 | 说明 |
|---|---|---|
| `api` | 公开 JSON 接口 | 直接 GET 请求，通过 `items` 字段模板映射成卡片列表 |
| `page` | 服务端渲染 HTML | 直接 fetch 页面并按 `linkPattern` 提取正文与结果链接 |
| `tab` | 前端渲染 / 需要登录态 | 在后台标签页加载页面（复用用户登录状态），等待 `waitFor` 后按 `cards` 或链接提取，读完自动关闭 |
| `app` | 交互型网页应用 | 在 AI 独立标签页打开页面，配合 `instructions` 让 Agent 使用 `browser_*` 工具操作 |
| `builtin` | 复杂本地/组合逻辑 | 在代码中实现独立处理函数（如 Photopea、Mermaid、天气） |

### 示例：往 `src/shared/sitetools/catalog.ts` 新增一个 `tab` 工具

```ts
tool({
	id: "example-search",
	site: "示例网站",
	action: "搜索",
	category: "搜索资讯", // 可选：搜索资讯 / 创作设计 / 文档效率 / 开发 / 游戏娱乐 / 学习研究 / 生活出行 / 购物比价
	icon: "例",
	color: "#6d5efc",
	domain: "example.com",
	description: "一句话告诉 AI 这个工具能查什么、适合什么场景。",
	example: "给用户看的示例提问",
	mode: "tab",
	url: "https://example.com/search?q={query}",
	linkPattern: "example\\.com/item/",
	waitFor: ".result-card",
	cards: {
		item: ".result-card",
		title: ".result-title",
		image: "img",
		meta: [".author", ".votes"],
	},
	free: true, // 或 login: true（需用户先在浏览器登录该网站）
}),
```

> **提示**：你也可以先在 TokenyTab 界面里用「网站工具 → + 添加网站工具」在线调试好 URL、选择器和测试结果，确认稳定后再写成配置提 PR。

---

## 架构约定（写代码前必看）

1. **不要在 `background.js`（Service Worker）里引入 `pi-ai`**：Chrome MV3 Service Worker 禁用动态 `import()`，所有 AI 调用都必须在扩展页面（`newtab` / `sidepanel`）或 `offscreen.html` 中执行。
2. **隐私优先**：不要引入任何遥测、埋点、分析或外部统计脚本；新增需要额外浏览器权限的能力时，优先考虑放进 `optional_permissions`。
3. **样式与主题兼容**：新增 UI 组件或卡片时，请使用 `src/ui/styles.css` 中已有的 CSS 变量，并同时检查**亮色模式、深色模式、自定义卡片背景色**和**减少动画**下的表现。

---

## 提交 PR 流程

1. Fork 本仓库并从 `main` 创建功能分支（如 `feat/sitetool-douban` 或 `fix/weather-card`）。
2. Commit 信息建议使用简洁的 Conventional Commits（如 `feat: add xxx site tool`、`fix: ...`、`docs: ...`）。
3. 确保 `npm run check` 和 `npm run build` 全部通过。
4. 提交 Pull Request，并按 PR 模板附上简短说明与测试截图。

感谢你的每一份贡献！
