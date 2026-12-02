# Repository Guidelines

## Project Overview

TokenyTab is a local-first Chrome/Edge MV3 extension: an AI new-tab page plus an `Alt+K` side panel, powered by pi (`@earendil-works/pi-ai`, `pi-agent-core`, `pi-schema`). It combines a BYOK agent, 100+ website tools that reuse the browser's login state, isolated-tab browser automation, direct "Web Chat" with ChatGPT, Claude, Gemini, DeepSeek, Kimi, Qwen, Doubao, Perplexity and Grok, plus notes, tasks, focus sessions, RSS briefs, widgets and weather. There is no backend: all data stays in IndexedDB and `chrome.storage`.

## Architecture & Data Flow

```mermaid
flowchart LR
  NT[newtab.html → src/ui/newtab.tsx] --> SP[ShellProvider]
  SPN[sidepanel.html → src/ui/sidepanel.tsx] --> SP
  SP --> TS[ThreadStore / ChatSession]
  TS --> AG[createWorkbenchAgent<br/>pi-agent-core Agent]
  AG --> TL[tools.ts / webTools.ts<br/>toolRouter.ts]
  TL --> BO[browserOps.ts sendToPage]
  BO --> CS[public/content.js<br/>injected on demand]
  BG[background.js<br/>src/background/index.ts] -->|runInOffscreen| OF[offscreen.html → src/offscreen/main.ts]
  OF -->|get-settings| BG
```

- **Surfaces:** new tab and side panel both render `ShellProvider` (`surface="newtab"` or `initialView="chat"`). `public/boot-theme.js` runs before React to restore theme, wallpaper, zoom and language without a flash.
- **Service worker (`src/background/index.ts`):** handles install, context menus, alarms, notifications, side-panel behavior and focus tracking. **Never import pi-ai into the background graph.** Provider SDKs use dynamic imports, which MV3 workers forbid. The worker hands AI jobs to the offscreen document instead. Those jobs are `WorkerMessage {target:"offscreen", job}` with `enrich-note`, `build-brief`, `focus-review` or `run-automation`.
- **Offscreen document:** it has no `chrome.storage`, so `loadSettings()` asks the worker with `{target:"background", type:"get-settings"}`.
- **Prompt flow:** the path is `Composer` → `ShellProvider.ask()` / `ThreadStore.send()` → `ChatSession.send()` (`src/ui/thread/session.ts`). Each step:
  1. Build the user text, `<引用>` context and images. If a run is already busy, steer it.
  2. Use direct Web Chat if a target is set. Otherwise `ensureAgent()` loads settings, tools, skills and memories.
  3. `preparePrompt()` runs, then `agent.prompt()` runs the LLM/tool loop.
  4. Tool results return `details.card`.
  5. Subscriptions update `messages` and `streaming` and persist to IDB `conversations`.
  6. React reads the store through `useSyncExternalStore`, and `ThreadLog` renders it.
- **Interrupted runs:** `repairTranscript()` writes failed results for orphaned tool calls.
- **Tool exposure (`src/shared/ai/toolRouter.ts`):** the core tools, the browser entry tool and discovery are always exposed. At most 14 `site_*` tools are added, 8 of them pre-recalled by prompt ranking.
- **Web Chat (`src/shared/sitetools/aiChat.ts`):** selector-based adapters drive logged-in tabs through `chrome.scripting.executeScript`. They use no private APIs. A target is picked by `settings.webChatTarget` or an `@xxx-ask` reference. Tabs are reused per `sessionId::chatId`.
  - "Streaming" here means DOM polling every 160 ms. A reply counts as done after 10 stable polls. This is not SSE.
- **Content bridge:** `public/content.js` is not a declared `content_scripts` entry. `sendToPage()` in `src/shared/browserOps.ts` injects it when no receiver answers. Commands are untyped `msg.action` values, replies use `{success, error, ...}`, and async listeners must `return true`.
  - Page overlays emit `tokenytab:agent-stop|return|resume` events.
- **Cross-context sync:** IndexedDB changes are announced on `BroadcastChannel("tokeny-db")`. A context-menu "ask" passes its `pendingPrompt` through `chrome.storage.session`.

## Key Directories

| Path | Purpose |
|---|---|
| `src/background/` | MV3 service worker. No AI SDK imports. |
| `src/offscreen/` | Background AI jobs (briefs, automations, focus review) |
| `src/shared/ai/` | Agent, models/providers, OAuth, tools, tool router |
| `src/shared/sitetools/` | Website tool catalog, runners, Web Chat adapters |
| `src/shared/features/` | Feature logic, e.g. `places.ts` (weather search), `files.ts` |
| `src/ui/` | React UI: `shell/`, `thread/`, `chat/`, `views/`, `cards/` |
| `public/` | Copied verbatim into `dist/`: manifest, `content.js`, `boot-theme.js`, `_locales/`, `providers/*.svg`, `places.json`, wallpapers, shrine images |
| `scripts/` | Node `.mjs` release/data scripts |
| `dist/` | Build output. The build empties it, so never edit it by hand. |
| `release/` | Generated ZIPs, `SHA256SUMS.txt`, store listing assets |

## Development Commands

```bash
npm install
npm run dev            # vite build --watch into dist/ (NO dev server / HMR)
npm run build          # production build
npm run check          # tsc --noEmit (TypeScript 7)
npm run package        # build + version check + release/tokenytab-<ver>.zip + SHA256SUMS.txt
npm run places         # regenerate public/places.json (network; caches in .cache/places/)
npm run release:notes -- --tag vX.Y.Z --zip tokenytab-X.Y.Z.zip --out release/RELEASE_NOTES.md
```

To run it, open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and pick `dist/`. After UI changes, refresh the tab. After changes to `background.js`, `public/content.js` or `public/manifest.json`, reload the extension.

## Code Conventions & Common Patterns

- **Formatting:** tabs, double quotes, semicolons and trailing commas, with no formatter configured. Follow the existing style. YAML and Markdown use spaces.
- **TypeScript:** `strict`, `noUnusedLocals/Parameters` and `verbatimModuleSyntax` are on, so use `import type` for types. Imports are relative; there are no aliases and no `import.meta.env`.
- **Naming:** PascalCase components, `use*` hooks, camelCase modules and functions, CSS co-located with components.
- **Async:** use `async/await`, `AbortSignal` for cancellation, `Promise.withResolvers` and explicit listener cleanup. Prefix intentional fire-and-forget calls with `void`.
- **Errors:** throw a descriptive `Error` or `AiNotConfiguredError`, and let the UI catch it into error state. Retry only transient failures that happen before streaming starts.
- **State:** there is no Redux or Zustand. Use `ShellContext` for shared UI state and `ThreadStore` (outside React) for concurrent conversations. Hooks in `src/ui/hooks.ts` include `useStoreQuery`, `useKv`, settings, locale and permission hooks, and `useAsyncAction`.
- **Persistence:**
  - **IndexedDB:** `src/shared/db.ts`, DB `tokeny`, version 3. A schema change needs a version bump; release notes detect it.
  - **`chrome.storage.local`:** settings, appearance, focus, automations.
  - **`sessionStorage`:** per-tab view.
  - **`localStorage`:** first-paint cache.
- **i18n:** the UI uses `bi()` / `useBi()` with `{key}` interpolation from `src/shared/i18n.ts`. `_locales/` covers only the manifest strings `name`, `description` and `actionTitle`.
- **Extension recipes:**
  - **Core agent tool:** add it to `createCoreTools()` in `src/shared/ai/tools.ts` using `defineTool` and pi-schema, and return `ok(text, card)`.
  - **Website tool:** add an entry to `BUILTIN_TOOLS` in `src/shared/sitetools/catalog.ts`. The `api`, `page`, `tab` and `app` modes are generic. The `builtin` mode needs a handler in `src/shared/sitetools/run.ts` or `capabilities.ts`.
  - **Web Chat target:** update `AiChatProviderId`, `AI_CHAT_ADAPTERS`, the ordering, and the catalog `*-ask` entry.
  - **API provider:** register the factory in `PROVIDER_FACTORIES` (`models.ts`, or `cnProviders.ts` for Chinese vendors). Add metadata to `META` in `providerMeta.ts`, plus an optional `public/providers/<id>.svg`.
- **Privacy rules (product contract):**
  - No telemetry, analytics or remote code.
  - Keys stay local and are never proxied.
  - `history`, `bookmarks` and `topSites` stay optional permissions that are off by default.
  - Network calls happen only when a feature triggers them.

## Important Files

- `vite.config.ts`: entries `newtab.html`, `sidepanel.html`, `offscreen.html` and `src/background/index.ts`. The worker is pinned to `dist/background.js`; other entries are written to `assets/[name]-[hash].js`, with `target: chrome120`.
- `public/manifest.json`: MV3 with `<all_urls>` host access, `default_locale: zh_CN`, CSP `script-src 'self'` and Chrome 120+.
- `src/shared/ai/agent.ts`: `createWorkbenchAgent()` and the system prompt. `models.ts` is the provider, model and credential registry.
- `src/shared/ai/webTools.ts` and `src/shared/browserOps.ts`: browser and site tools plus the page automation driver.
- `src/ui/thread/session.ts` and `useThread.ts`: conversation execution and the external store.
- `src/ui/shell/ShellProvider.tsx` and `src/ui/chat/ThreadLog.tsx`: shell state and transcript rendering.
- `scripts/package.mjs` and `scripts/release-notes.mjs`: packaging and Chinese release notes.

## Runtime/Tooling Preferences

- Node 22+ with npm, using `npm ci` and lockfile v3. Dependencies are pinned to exact versions, so keep them pinned.
- TypeScript is `typescript@7.0.2`. Run it through `npm run check`, not a global `tsc`.
- Packaging needs the system `zip` command (PowerShell `Compress-Archive` on Windows).
- **Version sync:** `package.json` is the single source. `npm version X.Y.Z --no-git-tag-version` runs `scripts/version.mjs` (via the `version` lifecycle script) to sync `package-lock.json` and `public/manifest.json`; `npm run check` and `npm run package` fail on any mismatch. Never hand-edit the manifest version. Chrome requires plain `X.Y.Z` (no prerelease suffix in the version itself).
- **Release:** bump with `npm version`, commit, then push tag `vX.Y.Z`; `.github/workflows/release.yml` builds and publishes. A tag with a hyphen becomes a prerelease. Curated notes can go in `release/notes/vX.Y.Z.md`; `release/RELEASE_NOTES.md` is a gitignored generated artifact.
- Docs: `README.md` is in Chinese and `README.en.md` mirrors it in English, so update both. Commits follow Conventional Commits, e.g. `feat: add xxx site tool`.

## Testing & QA

- **There is no automated test suite.** There is also no linter or formatter config, and no `test` or `lint` script.
- **Required gate:** `npm run check` plus `npm run build`. CI (`.github/workflows/ci.yml`, on pushes to `main` and on PRs) runs `npm ci`, `npm run check` and `npm run package`.
- `scripts/*.mjs`, `public/content.js` and `public/boot-theme.js` are **not** type-checked, so review changes to them by hand.
- **Manual QA:**
  - Load `dist/` unpacked.
  - Check UI in light mode, dark mode, with custom card backgrounds, and with reduced motion.
  - For site-tool changes, actually trigger the tool and inspect its result card.
  - Attach screenshots to UI PRs.
