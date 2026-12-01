// 设置: a sidebar of sections (模型 channels first, like Tokeny's model settings) and one section at a time.
// Changes save automatically.
import type { Api, Model } from "@earendil-works/pi-ai";
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { backupFileName, exportBackup, type ParsedBackup, readBackup, restoreBackup } from "../../shared/backup";
import { pingModel } from "../../shared/ai/complete";
import { CUSTOM_PROVIDER, hasOAuthCredential, hasProviderCredentials, listModels, listProviders } from "../../shared/ai/models";
import { isOAuthProvider, oauthProviderInfo } from "../../shared/ai/oauth";
import { providerMeta, providerOrderFor } from "../../shared/ai/providerMeta";
import { clearTelemetry, loadTelemetry, summarizeTelemetry, type TelemetrySummary } from "../../shared/ai/telemetry";
import { describeToolCall } from "../../shared/ai/tools";
import { type OptionalPermission, requestPermission } from "../../shared/browser";
import { newId, put, remove } from "../../shared/db";
import {
	type AutomationRule,
	type AutomationSchedule,
	deleteAutomation,
	describeSchedule,
	listAutomations,
	runAutomation,
	saveAutomation,
} from "../../shared/features/automations";
import { type FolderStatus, getFolderStatus, grantFolderAccess, pickFolder } from "../../shared/features/localfiles";
import { clearMemories, deleteMemoryById, listMemories, MEMORY_CATEGORY_LABELS, type MemoryCategory, type MemoryItem, saveMemory } from "../../shared/features/memory";
import { listSkills } from "../../shared/features/skills";
import { defaultCityForLocale, type LanguagePref, resolveLocale } from "../../shared/i18n";
import { resetNavToLocale } from "../../shared/nav";
import { isSearchTemplate, SEARCH_ENGINES, searchEngineLabel, type SearchEngineId } from "../../shared/search";
import { type Settings, saveSettings, type ThinkingLevel } from "../../shared/settings";
import { resetToolsToLocale } from "../../shared/sitetools/store";
import type { Skill } from "../../shared/types";
import { Status } from "../cards/CardFrame";
import { useAsyncAction, useBi, useLocale, usePermission, useSettings, useStoreQuery } from "../hooks";
import { ToolIcon } from "../overlays/ToolIcon";
import { useShell } from "../shell/context";
import { Icon, type IconName } from "../shell/Icon";
import { OAuthLoginBox } from "./OAuthLoginBox";
import "./settings.css";

type Patch = (patch: Partial<Settings>) => void;

const THINKING: { value: ThinkingLevel; label: string }[] = [
	{ value: "off", label: "关闭" },
	{ value: "minimal", label: "极少" },
	{ value: "low", label: "低" },
	{ value: "medium", label: "中" },
	{ value: "high", label: "高" },
];

const SAVE_DELAY_MS = 400;

export const isConfigured = (s: Settings, provider: string) => hasProviderCredentials(s, provider);

const ctx = (n: number) => (n >= 1_000_000 ? `${Math.round(n / 100_000) / 10}M` : `${Math.round(n / 1000)}K`);

// ── building blocks ─────────────────────────────────────────────────

export function ProviderIcon({ id, size = 20 }: { id: string; size?: number }) {
	const meta = providerMeta(id);
	const style = { "--pi": `${size}px` } as CSSProperties;
	if (meta.icon)
		return (
			<span className="prov-ico" style={style}>
				<img src={`/${meta.icon}`} alt="" draggable={false} />
			</span>
		);
	if (id === CUSTOM_PROVIDER)
		return (
			<span className="prov-ico letter" style={{ ...style, background: meta.color }}>
				<Icon name="link" size="s" />
			</span>
		);
	return (
		<span className="prov-ico fav" style={style}>
			<ToolIcon tool={{ domain: meta.domain, icon: meta.name.slice(0, 1), color: meta.color, site: meta.name }} />
		</span>
	);
}

function Section({ title, hint, actions, children }: { title: string; hint?: ReactNode; actions?: ReactNode; children: ReactNode }) {
	return (
		<section className="st-card">
			<div className="st-card-head">
				<div className="grow">
					<h3>{title}</h3>
					{hint && <p>{hint}</p>}
				</div>
				{actions}
			</div>
			<div className="st-card-body">{children}</div>
		</section>
	);
}

/** One settings row: label + hint on the left, control on the right. */
function Row({ label, hint, children, stack }: { label: string; hint?: ReactNode; children: ReactNode; stack?: boolean }) {
	return (
		<div className={`st-row${stack ? " stack" : ""}`}>
			<div className="st-row-l">
				<div className="st-row-t">{label}</div>
				{hint && <div className="st-row-h">{hint}</div>}
			</div>
			<div className="st-row-c">{children}</div>
		</div>
	);
}

function PageHead({ icon, title, hint, actions }: { icon: ReactNode; title: string; hint?: ReactNode; actions?: ReactNode }) {
	return (
		<header className="st-page-head">
			{icon}
			<div className="grow">
				<h2>{title}</h2>
				{hint && <p>{hint}</p>}
			</div>
			{actions}
		</header>
	);
}

export function SecretInput({ value, placeholder, onChange }: { value: string; placeholder?: string; onChange: (v: string) => void }) {
	const t = useBi();
	const [shown, setShown] = useState(false);
	return (
		<div className="st-secret">
			<input className="inp mono" type={shown ? "text" : "password"} value={value} placeholder={placeholder} spellCheck={false} autoComplete="off" onChange={(e) => onChange(e.target.value.trim())} />
			<button type="button" className="ib sm" title={shown ? t("隐藏", "Hide") : t("显示", "Show")} aria-label={shown ? t("隐藏", "Hide") : t("显示", "Show")} onClick={() => setShown(!shown)}>
				<Icon name={shown ? "eye-off" : "eye"} size="s" />
			</button>
		</div>
	);
}

function TestButton({ draft, provider, modelId }: { draft: Settings; provider: string; modelId: string }) {
	const t = useBi();
	const test = useAsyncAction();
	const [reply, setReply] = useState<string>();
	return (
		<div className="st-test">
			<button
				type="button"
				className="btn sm"
				disabled={test.busy || !isConfigured(draft, provider)}
				onClick={() =>
					test.run(async (signal) => {
						setReply(undefined);
						setReply(await pingModel(draft, provider, modelId, signal));
					})
				}
			>
				<Icon name="play" size="s" />
				{test.busy ? t("测试中…", "Testing…") : t("测试连接", "Test Connection")}
			</button>
			<Status action={test} label={t("正在请求模型…", "Pinging model…")} />
			{reply && !test.busy && (
				<span className="st-ok ellipsis" title={reply}>
					<Icon name="check" size="s" />
					{reply}
				</span>
			)}
		</div>
	);
}

// ── 模型 ────────────────────────────────────────────────────────────

/** 全局设置: the default model (grouped by configured channel) and reasoning effort. */
function GlobalModel({ draft, set, open }: { draft: Settings; set: Patch; open: (provider: string) => void }) {
	const locale = useLocale();
	const t = useBi();
	const providers = providerList(draft).filter((p) => isConfigured(draft, p.id));
	const value = `${draft.provider}::${draft.provider === CUSTOM_PROVIDER ? draft.custom.modelId : draft.modelId}`;
	const fastValue = draft.fastProvider ? `${draft.fastProvider}::${draft.fastProvider === CUSTOM_PROVIDER ? draft.custom.modelId : draft.fastModelId}` : "";
	const thinkingLabels: Record<ThinkingLevel, string> = {
		off: t("关闭", "Off"),
		minimal: t("极少", "Min"),
		low: t("低", "Low"),
		medium: t("中", "Med"),
		high: t("高", "High"),
	};
	return (
		<>
			<PageHead
				icon={<span className="st-page-ico"><Icon name="sliders" /></span>}
				title={t("全局设置", "Model Overview")}
				hint={t("选择对话默认使用的模型。渠道在左侧配置，登录账号或填写 API Key 后它的模型才会出现在这里。", "Pick your default AI model. Configure a provider on the left via one-click OAuth or API key.")}
			/>
			<Section title={t("默认模型", "Default Models")} hint={t("对话默认使用这个模型；输入框里也可以临时切换。后台轻量任务可单独指定快模型以提速省费。", "Used by default in chat (switchable anytime). Optionally pick a fast model for background tasks.")}>
				{providers.length === 0 ? (
					<div className="st-empty">
						<Icon name="sparkles" />
						<div>{t("还没有可用的渠道", "No AI providers configured yet")}</div>
						<button type="button" className="btn primary sm" onClick={() => open(locale === "en" ? "openrouter" : "deepseek")}>
							{locale === "en" ? "Configure OpenRouter" : "配置 DeepSeek"}
						</button>
					</div>
				) : (
					<>
						<Row label={t("对话模型", "Chat Model")} hint={t("渠道 / 模型", "Provider / model")}>
							<select
								className="inp"
								value={value}
								onChange={(e) => {
									const [provider, ...rest] = e.target.value.split("::");
									const modelId = rest.join("::");
									set(provider === CUSTOM_PROVIDER ? { provider } : { provider, modelId });
								}}
							>
								{providers.map((p) => (
									<optgroup key={p.id} label={providerMeta(p.id, p.name, locale).name}>
										{listModels(draft, p.id).map((m) => (
											<option key={m.id} value={`${p.id}::${m.id}`}>
												{m.name}
											</option>
										))}
									</optgroup>
								))}
							</select>
						</Row>
						<Row label={t("轻量快模型", "Fast Model")} hint={t("起标题、简报、历史检索、标签分组与长对话压缩（可选）", "Optional faster model for titles, briefs, tab clustering & compaction")}>
							<select
								className="inp"
								value={fastValue}
								onChange={(e) => {
									if (!e.target.value) {
										set({ fastProvider: "", fastModelId: "" });
										return;
									}
									const [fastProvider, ...rest] = e.target.value.split("::");
									const fastModelId = fastProvider === CUSTOM_PROVIDER ? "" : rest.join("::");
									set({ fastProvider, fastModelId });
								}}
							>
								<option value="">{t("跟随默认模型", "Same as Chat Model")}</option>
								{providers.map((p) => (
									<optgroup key={p.id} label={providerMeta(p.id, p.name, locale).name}>
										{listModels(draft, p.id).map((m) => (
											<option key={m.id} value={`${p.id}::${m.id}`}>
												{m.name}
											</option>
										))}
									</optgroup>
								))}
							</select>
						</Row>
					</>
				)}
				{providers.length > 0 && (
					<Row label={t("连接测试", "Test Connection")} hint={t("用默认模型发一句话", "Send a quick ping to your default model")}>
						<TestButton draft={draft} provider={draft.provider} modelId={draft.provider === CUSTOM_PROVIDER ? draft.custom.modelId : draft.modelId} />
					</Row>
				)}
			</Section>
			<Section title={t("推理", "Reasoning")} hint={t("支持思考的模型会先推理再回答；越高越慢、越贵。不支持的模型忽略此项。", "Reasoning effort for thinking-capable models. Ignored by standard models.")}>
				<Row label={t("思考强度", "Thinking Effort")}>
					<div className="choice">
						{THINKING.map((lv) => (
							<button key={lv.value} type="button" className={draft.thinkingLevel === lv.value ? "on" : ""} onClick={() => set({ thinkingLevel: lv.value })}>
								{thinkingLabels[lv.value]}
							</button>
						))}
					</div>
				</Row>
			</Section>
			<Section title={t("渠道", "Providers")} hint={t("点击进入渠道进行一键 OAuth 登录或配置 API Key。", "Click any provider to sign in via OAuth or enter your API key.")}>
				<div className="st-chans">
					{providerList(draft).map((p) => {
						const on = isConfigured(draft, p.id);
						const viaOAuth = hasOAuthCredential(draft, p.id);
						return (
							<button key={p.id} type="button" className={`st-chan${on ? " on" : ""}`} onClick={() => open(p.id)}>
								<ProviderIcon id={p.id} size={22} />
								<span className="grow ellipsis">{providerMeta(p.id, p.name, locale).name}</span>
								<span className={`st-state${on ? " on" : ""}`}>{viaOAuth ? t("已登录", "Signed in") : on ? t("已配置", "Ready") : t("未配置", "Not set")}</span>
							</button>
						);
					})}
				</div>
			</Section>
		</>
	);
}

function ModelRow({ model, isDefault, canUse, onDefault }: { model: Model<Api>; isDefault: boolean; canUse: boolean; onDefault: () => void }) {
	const t = useBi();
	return (
		<div className={`st-model${isDefault ? " on" : ""}`}>
			<div className="grow">
				<div className="st-model-name">
					<span className="ellipsis">{model.name}</span>
					{model.reasoning && <span className="tag local">{t("推理", "Reasoning")}</span>}
					{model.input.includes("image") && <span className="tag read">{t("视觉", "Vision")}</span>}
				</div>
				<div className="meta mono ellipsis">
					{model.id} · {t("上下文", "Context")} {ctx(model.contextWindow)}
				</div>
			</div>
			{isDefault ? (
				<span className="tag ok">
					<Icon name="check" size="s" />
					{t("默认", "Default")}
				</span>
			) : (
				<button type="button" className="btn ghost sm st-set-default" disabled={!canUse} title={canUse ? undefined : t("先登录账号或填写 API Key", "Sign in or enter an API key first")} onClick={onDefault}>
					{t("设为默认", "Set Default")}
				</button>
			)}
		</div>
	);
}

/** One channel: header with status and key link, credentials, then its models. */
function Channel({ id, draft, set }: { id: string; draft: Settings; set: Patch }) {
	const { toast } = useShell();
	const locale = useLocale();
	const t = useBi();
	const meta = providerMeta(id, undefined, locale);
	const models = listModels(draft, id);
	const [query, setQuery] = useState("");
	const on = isConfigured(draft, id);
	const viaOAuth = hasOAuthCredential(draft, id);
	const oauthInfo = oauthProviderInfo(id);
	const custom = id === CUSTOM_PROVIDER;
	const shown = query ? models.filter((m) => `${m.id} ${m.name}`.toLowerCase().includes(query.toLowerCase())) : models;
	const testModel = draft.provider === id ? draft.modelId : (models.find((m) => m.id === meta.model)?.id ?? models[0]?.id ?? "");

	return (
		<>
			<PageHead
				icon={<ProviderIcon id={id} size={36} />}
				title={meta.name}
				hint={
					<>
						{meta.description}
						{meta.description && " · "}
						{t(`${models.length} 个模型`, `${models.length} models`)}
					</>
				}
				actions={
					<div className="row">
						<span className={`st-state${on ? " on" : ""}`}>{viaOAuth ? t("已登录", "Signed in") : on ? t("已配置", "Ready") : t("未配置", "Not set")}</span>
						{meta.keyUrl && (
							<a className="btn sm" href={meta.keyUrl} target="_blank" rel="noreferrer">
								{t("获取 API Key", "Get API Key")}
								<Icon name="ext" size="s" />
							</a>
						)}
					</div>
				}
			/>

			{custom ? (
				<Section title={t("连接", "Connection")} hint={t("任何 OpenAI 兼容的接口：本地 Ollama / LM Studio / vLLM，或第三方中转。", "Any OpenAI-compatible API: local Ollama / LM Studio / vLLM, or custom relay.")}>
					<Row label="Base URL" hint={t("通常以 /v1 结尾", "Usually ends with /v1")}>
						<input className="inp mono" value={draft.custom.baseUrl} placeholder="http://localhost:11434/v1" onChange={(e) => set({ custom: { ...draft.custom, baseUrl: e.target.value.trim() } })} />
					</Row>
					<Row label={t("模型 ID", "Model ID")}>
						<input className="inp mono" value={draft.custom.modelId} placeholder="qwen3:8b" onChange={(e) => set({ custom: { ...draft.custom, modelId: e.target.value.trim() } })} />
					</Row>
					<Row label={t("上下文窗口", "Context Window")} hint="tokens">
						<input className="inp num" type="number" min={1024} step={1024} value={draft.custom.contextWindow} onChange={(e) => set({ custom: { ...draft.custom, contextWindow: Number(e.target.value) } })} />
					</Row>
					<Row label="API Key" hint={t("本地模型可留空", "Optional for local models")}>
						<SecretInput value={draft.custom.apiKey} placeholder="sk-…" onChange={(apiKey) => set({ custom: { ...draft.custom, apiKey } })} />
					</Row>
					<Row label={t("视觉能力（图片输入）", "Vision (Image Input)")} hint={t("中转站多模态模型或本地 VL 模型开启，用于看网页截图与修图", "Enable for multimodal / VL models to read screenshots & images")}>
						<div className="choice">
							<button type="button" className={draft.custom.vision !== false ? "on" : ""} onClick={() => set({ custom: { ...draft.custom, vision: true } })}>
								{t("支持", "Enabled")}
							</button>
							<button type="button" className={draft.custom.vision === false ? "on" : ""} onClick={() => set({ custom: { ...draft.custom, vision: false } })}>
								{t("纯文本", "Text Only")}
							</button>
						</div>
					</Row>
					<Row label={t("推理能力（思考模式）", "Reasoning (Thinking Mode)")} hint={t("支持 reasoning_effort 的思考模型可开启", "Enable for models supporting reasoning_effort")}>
						<div className="choice">
							<button type="button" className={draft.custom.reasoning ? "on" : ""} onClick={() => set({ custom: { ...draft.custom, reasoning: true } })}>
								{t("支持", "Enabled")}
							</button>
							<button type="button" className={!draft.custom.reasoning ? "on" : ""} onClick={() => set({ custom: { ...draft.custom, reasoning: false } })}>
								{t("不支持", "Disabled")}
							</button>
						</div>
					</Row>
					<Row label={t("连接测试", "Test Connection")}>
						<TestButton draft={draft} provider={id} modelId={draft.custom.modelId} />
					</Row>
					<p className="st-note">
						<Icon name="shield" size="s" />
						{t("Ollama 需允许扩展来源：设置环境变量 OLLAMA_ORIGINS=chrome-extension://* 后重启 Ollama。", "For Ollama, allow extension origins by setting OLLAMA_ORIGINS=chrome-extension://* and restarting Ollama.")}
					</p>
				</Section>
			) : (
				<Section
					title={oauthInfo ? (oauthInfo.oauthOnly ? t("账号登录", "Account Sign-in") : t("账号登录与密钥", "Account Sign-in & API Key")) : "API Key"}
					hint={t("凭据只保存在本机（chrome.storage.local），请求直接从浏览器发往服务商。", "Credentials stay locally in chrome.storage.local; requests go directly to the provider.")}
				>
					{isOAuthProvider(id) && (
						<OAuthLoginBox
							providerId={id}
							draft={draft}
							onAuthorized={(result) => {
								if (result.type === "api_key") {
									set({ apiKeys: { ...draft.apiKeys, [id]: result.apiKey } });
									toast(t(`已通过 OAuth 获取并保存 ${meta.name} API Key`, `Saved ${meta.name} API key via OAuth`));
								} else {
									set({ oauth: { ...draft.oauth, [id]: result.credential } });
									toast(t(`已登录 ${meta.name}`, `Signed in to ${meta.name}`));
								}
							}}
							onLogout={() => {
								const next = { ...draft.oauth };
								delete next[id];
								set({ oauth: next });
								toast(t(`已退出 ${meta.name} 登录`, `Signed out of ${meta.name}`));
							}}
						/>
					)}
					{!oauthInfo?.oauthOnly && (
						<Row label={t("密钥", "API Key")} hint={viaOAuth ? t("已使用 OAuth 登录，密钥为可选备用", "Signed in via OAuth; API key is optional fallback") : undefined}>
							<SecretInput value={draft.apiKeys[id] ?? ""} placeholder={t("粘贴 API Key", "Paste API Key")} onChange={(key) => set({ apiKeys: { ...draft.apiKeys, [id]: key } })} />
						</Row>
					)}
					<Row label={t("连接测试", "Test Connection")} hint={on ? t(`使用 ${testModel}`, `Using ${testModel}`) : oauthInfo?.oauthOnly ? t("登录后可测试", "Sign in to test") : t("登录或填写密钥后可测试", "Sign in or enter API key to test")}>
						<TestButton draft={draft} provider={id} modelId={testModel} />
					</Row>
				</Section>
			)}

			<Section
				title={t("模型", "Models")}
				hint={on ? t("设为默认后，对话将使用该模型。", "Set any model as default for chat.") : oauthInfo?.oauthOnly ? t("登录账号后即可使用这些模型。", "Sign in to use these models.") : t("登录账号或填写 API Key 后即可使用这些模型。", "Sign in or enter an API key to use these models.")}
				actions={
					models.length > 8 ? (
						<div className="search st-filter">
							<Icon name="search" size="s" />
							<input value={query} placeholder={t("筛选模型", "Filter models")} onChange={(e) => setQuery(e.target.value)} />
						</div>
					) : undefined
				}
			>
				<div className="st-models">
					{shown.map((m) => (
						<ModelRow
							key={m.id}
							model={m}
							isDefault={draft.provider === id && (custom || draft.modelId === m.id)}
							canUse={on}
							onDefault={() => set(custom ? { provider: id } : { provider: id, modelId: m.id })}
						/>
					))}
					{shown.length === 0 && <div className="st-empty small">{custom ? t("填写模型 ID 后出现在这里", "Enter a model ID above to see it here") : t("没有匹配的模型", "No matching models")}</div>}
				</div>
			</Section>
		</>
	);
}

function providerList(draft: Settings): { id: string; name: string }[] {
	const order = providerOrderFor();
	const all = listProviders(draft);
	const rank = (id: string) => {
		const i = order.indexOf(id);
		return i < 0 ? order.length : i;
	};
	return all.toSorted((a, b) => rank(a.id) - rank(b.id));
}

// ── 通用 ────────────────────────────────────────────────────────────

const lines = (value: string) =>
	value
		.split("\n")
		.map((s) => s.trim())
		.filter(Boolean);

const MEMORY_CATEGORY_EN: Record<MemoryCategory, string> = {
	preference: "Preference",
	profile: "Profile",
	workflow: "Workflow",
	fact: "Fact",
};

function MemorySection() {
	const locale = useLocale();
	const t = useBi();
	const en = locale === "en";
	const [items, setItems] = useState<MemoryItem[]>([]);
	const [draftText, setDraftText] = useState("");
	const [category, setCategory] = useState<MemoryCategory>("preference");
	const reload = () => void listMemories().then(setItems);
	useEffect(() => {
		reload();
	}, []);
	const onAdd = async () => {
		const trimmed = draftText.trim();
		if (!trimmed) return;
		await saveMemory(trimmed, category);
		setDraftText("");
		reload();
	};
	return (
		<Section
			title={t("AI 长期记忆", "AI Long-Term Memory")}
			hint={t("跨会话记住你的偏好、习惯与背景信息（对话里说「记住…」也会自动存到这里）。你可以随时查看、添加或删除。", "Remembers your preferences and context across chats (saying 'Remember…' saves here too).")}
			actions={
				items.length > 0 ? (
					<button
						type="button"
						className="btn ghost sm"
						onClick={async () => {
							await clearMemories();
							reload();
						}}
					>
						{t("清空全部", "Clear all")}
					</button>
				) : undefined
			}
		>
			<div className="row" style={{ gap: 8, marginBottom: items.length ? 12 : 0 }}>
				<select className="inp" style={{ width: 108, flex: "none" }} value={category} onChange={(e) => setCategory(e.target.value as MemoryCategory)}>
					{(Object.keys(MEMORY_CATEGORY_LABELS) as MemoryCategory[]).map((k) => (
						<option key={k} value={k}>
							{en ? MEMORY_CATEGORY_EN[k] : MEMORY_CATEGORY_LABELS[k]}
						</option>
					))}
				</select>
				<input
					className="inp grow"
					value={draftText}
					placeholder={t("例如：写周报时优先用简洁要点、回复不要太长", "e.g. Keep summaries concise with bullet points")}
					onChange={(e) => setDraftText(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === "Enter") {
							e.preventDefault();
							void onAdd();
						}
					}}
				/>
				<button type="button" className="btn sm" disabled={!draftText.trim()} onClick={() => void onAdd()}>
					{t("添加", "Add")}
				</button>
			</div>
			{items.length > 0 && (
				<div className="st-models">
					{items.map((m) => (
						<div key={m.id} className="st-model">
							<div className="grow">
								<div className="st-model-name">
									<span className="tag local">{en ? (MEMORY_CATEGORY_EN[m.category] ?? "Preference") : (MEMORY_CATEGORY_LABELS[m.category] ?? "偏好")}</span>
									<span>{m.text}</span>
								</div>
							</div>
							<button
								type="button"
								className="btn ghost sm"
								title={t("删除这条记忆", "Delete memory")}
								onClick={async () => {
									await deleteMemoryById(m.id);
									reload();
								}}
							>
								<Icon name="x" size="s" />
							</button>
						</div>
					))}
				</div>
			)}
		</Section>
	);
}

function General({ draft, set }: { draft: Settings; set: Patch }) {
	const { toast } = useShell();
	const locale = useLocale();
	const t = useBi();
	const [applying, setApplying] = useState(false);

	const switchLanguage = (language: LanguagePref) => {
		set({ language });
		// Persist immediately so locale hooks & boot cache update without waiting for debounce.
		void saveSettings({ language });
	};

	const applyLocaleDefaults = async () => {
		const target = resolveLocale(draft.language);
		setApplying(true);
		try {
			await Promise.all([
				resetNavToLocale(target),
				resetToolsToLocale(target),
				saveSettings({
					city: defaultCityForLocale(target),
					searchEngine: target === "en" ? "google" : "bing",
				}),
			]);
			toast(t("已切换到当前语言的常用网站、搜索引擎与默认网站工具", "Switched default sites, search engine, and site tools to your language"));
		} finally {
			setApplying(false);
		}
	};

	return (
		<>
			<PageHead
				icon={<span className="st-page-ico"><Icon name="pin" /></span>}
				title={t("个人与偏好", "General & Preferences")}
				hint={t("语言、称呼、所在城市、长期记忆与默认搜索引擎。", "Language, profile, city, long-term memory, and default search engine.")}
			/>
			<Section title={t("语言与地区", "Language & Region")} hint={t("界面语言、AI 回复语言与地区常用内容适配。", "Interface language, AI reply language, and regional defaults.")}>
				<Row label={t("显示语言", "Display Language")} hint={t("自动模式会跟随浏览器语言（中文 / English）", "Auto follows your browser language (English / 简体中文)")}>
					<div className="choice">
						{(
							[
								["auto", t("跟随系统", "Auto")],
								["en", "English"],
								["zh-CN", "简体中文"],
							] as [LanguagePref, string][]
						).map(([val, label]) => (
							<button key={val} type="button" className={(draft.language ?? "auto") === val ? "on" : ""} onClick={() => switchLanguage(val)}>
								{label}
							</button>
						))}
					</div>
				</Row>
				<Row
					label={t("地区默认配置", "Regional Defaults")}
					hint={t("一键切换导航常用网站、搜索引擎、默认城市和推荐网站工具（不影响已保存的自定义工具）", "Reset navigation sites, search engine, city & recommended site tools for the selected language")}
				>
					<button type="button" className="btn sm" disabled={applying} onClick={() => void applyLocaleDefaults()}>
						<Icon name="globe" size="s" />
						{applying ? t("应用中…", "Applying…") : t("应用当前语言默认网站与工具", "Apply Locale Sites & Tools")}
					</button>
				</Row>
			</Section>
			<Section title={t("个人", "Profile")}>
				<Row label={t("称呼", "Your Name")} hint={t("问候语与 AI 对你的称呼", "Used in greetings and AI conversations")}>
					<input className="inp" value={draft.userName} placeholder={t("例如：Tokeny", "e.g. Alex")} onChange={(e) => set({ userName: e.target.value })} />
				</Row>
				<Row label={t("所在城市", "City")} hint={t("天气卡片与天气工具", "Used by the Weather card & weather tool")}>
					<input className="inp" value={draft.city} placeholder={t("例如：北京", "e.g. San Francisco")} onChange={(e) => set({ city: e.target.value })} />
				</Row>
				<Row label={t("关注领域", "Interests")} hint={t("影响简报筛选与建议", "Guides Daily Brief curation & suggestions")} stack>
					<textarea className="inp" rows={2} value={draft.interests} onChange={(e) => set({ interests: e.target.value })} />
				</Row>
			</Section>
			<MemorySection />
			<Section title={t("搜索", "Search")} hint={t("输入框的「搜索」模式、Shift+Enter 和下拉里的「用 … 搜索」都使用这个搜索引擎。", "Used by Search mode, Shift+Enter, and omnibox search suggestions.")}>
				<Row label={t("默认搜索引擎", "Default Search Engine")}>
					<select className="inp" value={draft.searchEngine} onChange={(e) => set({ searchEngine: e.target.value as SearchEngineId })}>
						{SEARCH_ENGINES.map((e) => (
							<option key={e.id} value={e.id}>
								{searchEngineLabel(e.id, locale)}
							</option>
						))}
						<option value="custom">{t("自定义…", "Custom…")}</option>
					</select>
				</Row>
				{draft.searchEngine === "custom" && (
					<Row
						label={t("搜索网址", "Search URL")}
						hint={
							!draft.customSearchUrl.trim() || isSearchTemplate(draft.customSearchUrl) ? (
								t("用 %s 代表搜索词", "Use %s as the search query placeholder")
							) : (
								<span className="st-bad">{t("需要以 http(s):// 开头并包含 %s；填好前使用 Google", "Must start with http(s):// and contain %s; defaults to Google until valid")}</span>
							)
						}
					>
						<input
							className="inp mono"
							value={draft.customSearchUrl}
							placeholder="https://example.com/search?q=%s"
							spellCheck={false}
							onChange={(e) => set({ customSearchUrl: e.target.value })}
						/>
					</Row>
				)}
			</Section>
			<Section title={t("表单资料", "Form Autofill Profile")} hint={t("AI 替你填写网页表单时使用。只有在填表时 AI 主动调用「读取表单资料」才会读到，提交前总会先请你确认。", "Used when AI helps fill web forms. Always asks for your confirmation before submitting.")}>
				<Row label={t("资料", "Profile Details")} hint={t("每行一项，写法随意", "One item per line, freeform")} stack>
					<textarea
						className="inp"
						rows={6}
						value={draft.formProfile}
						placeholder={t("姓名：张三\n邮箱：zhangsan@example.com\n电话：138 0000 0000\n地址：北京市海淀区…\n公司：…　职位：…", "Name: Alex Rivera\nEmail: alex@example.com\nPhone: +1 (415) 555-0199\nCity: San Francisco, CA")}
						onChange={(e) => set({ formProfile: e.target.value })}
					/>
				</Row>
			</Section>
		</>
	);
}

function Brief({ draft, set }: { draft: Settings; set: Patch }) {
	const t = useBi();
	return (
		<>
			<PageHead icon={<span className="st-page-ico"><Icon name="news" /></span>} title={t("每日简报", "Daily Brief")} hint={t("按设定时间读取订阅源，按你的关注领域挑出最值得读的 5 条。", "Reads your RSS/Atom feeds on schedule and picks the top 5 stories for your interests.")} />
			<Section title={t("生成", "Schedule & Feeds")}>
				<Row label={t("生成时间", "Daily Hour")} hint={t("每天几点（0–23）", "Hour of day (0–23)")}>
					<input className="inp num" type="number" min={0} max={23} value={draft.briefHour} onChange={(e) => set({ briefHour: Number(e.target.value) })} />
				</Row>
				<Row label={t("订阅源", "Feeds")} hint={t("RSS / Atom，每行一个", "RSS / Atom URLs, one per line")} stack>
					<textarea className="inp mono" rows={6} value={draft.feeds.join("\n")} onChange={(e) => set({ feeds: lines(e.target.value) })} />
				</Row>
			</Section>
		</>
	);
}

function Focus({ draft, set }: { draft: Settings; set: Patch }) {
	const t = useBi();
	return (
		<>
			<PageHead icon={<span className="st-page-ico"><Icon name="target" /></span>} title={t("专注", "Focus")} hint={t("专注期间打开分心网站时，会收到温和的提醒。", "Shows a gentle nudge when you visit distracting domains during a focus session.")} />
			<Section title={t("分心网站", "Distracting Sites")}>
				<Row label={t("域名列表", "Domains")} hint={t("每行一个，子域名同样生效", "One domain per line; subdomains included")} stack>
					<textarea className="inp mono" rows={8} value={draft.distractions.join("\n")} onChange={(e) => set({ distractions: lines(e.target.value) })} />
				</Row>
			</Section>
		</>
	);
}

function PermissionRow({ permission, label, hint }: { permission: OptionalPermission; label: string; hint: string }) {
	const granted = usePermission(permission);
	return (
		<Row label={label} hint={hint}>
			<button
				type="button"
				role="switch"
				aria-checked={!!granted}
				aria-label={label}
				className={`switch${granted ? " on" : ""}`}
				disabled={granted === undefined}
				onClick={() => void (granted ? chrome.permissions.remove({ permissions: [permission] }) : requestPermission(permission))}
			/>
		</Row>
	);
}

function Privacy() {
	const t = useBi();
	const [folder, setFolder] = useState<FolderStatus>();
	const action = useAsyncAction();
	useEffect(() => void getFolderStatus().then(setFolder), []);
	const access = folder
		? folder.writable
			? t("可读写", "Read & write")
			: folder.readable
				? t("只读：生成的文件保存前会请你授权", "Read-only: asks before saving generated files")
				: t("需重新授权", "Needs re-authorization")
		: undefined;
	return (
		<>
			<PageHead icon={<span className="st-page-ico"><Icon name="shield" /></span>} title={t("隐私与权限", "Privacy & Permissions")} hint={t("数据全部保存在本机。只有你发起的 AI 请求，会把完成任务所需的片段发给你配置的模型服务商。", "All data stays locally in your browser. Only context needed for your AI requests is sent directly to your configured provider.")} />
			<Section title={t("浏览器权限", "Browser Permissions")} hint={t("按需授权，随时可以撤销。", "Optional permissions you can revoke anytime.")}>
				<PermissionRow permission="history" label={t("浏览历史", "Browsing History")} hint={t("工作现场推荐、找回浏览记忆、周报", "Smart site suggestions, memory search, and weekly reports")} />
				<PermissionRow permission="bookmarks" label={t("书签", "Bookmarks")} hint={t("在对话中搜索书签", "Search your bookmarks from chat")} />
			</Section>
			<Section title={t("本地文件夹", "Local Folder")} hint={t("AI 只能访问你选的这一个文件夹：搜索和读取其中的文本文件；AI 生成的文件会存进这里（同名文件不会被覆盖）。", "AI can only access the single folder you pick: read text files and save generated files without overwriting.")}>
				<Row label={t("文件夹", "Folder")} hint={folder ? `${folder.name} · ${access}` : t("还没有选择；不选也能生成文件，在对话里下载", "None selected; generated files can still be downloaded in chat")}>
					<div className="row">
						{folder && !folder.writable && (
							<button
								type="button"
								className="btn sm"
								onClick={() =>
									action.run(async () => {
										await grantFolderAccess("readwrite");
										setFolder(await getFolderStatus());
									})
								}
							>
								{t("授权读写", "Grant Write Access")}
							</button>
						)}
						<button type="button" className="btn sm" onClick={() => action.run(async () => setFolder(await pickFolder()))}>
							<Icon name="folder" size="s" />
							{folder ? t("更换", "Change") : t("选择文件夹", "Choose Folder")}
						</button>
					</div>
				</Row>
				<Status action={action} />
			</Section>
		</>
	);
}

// ── 数据备份 ────────────────────────────────────────────────────────

const STORE_LABELS: [key: string, zh: string, en: string][] = [
	["conversations", "对话", "Chats"],
	["notes", "笔记", "Notes"],
	["tasks", "任务", "Tasks"],
	["workspaces", "工作区", "Workspaces"],
	["briefs", "简报", "Briefs"],
	["board", "首页卡片", "Cards"],
	["siteTools", "自建网站工具", "Custom Tools"],
	["skills", "技能", "Skills"],
	["focusSessions", "专注记录", "Focus Logs"],
	["widgets", "小组件", "Widgets"],
	["files", "图片文件", "Files"],
];

const countsText = (counts: Record<string, number>, locale: "zh-CN" | "en") =>
	STORE_LABELS.filter(([k]) => counts[k])
		.map(([k, zh, en]) => `${locale === "en" ? en : zh} ${counts[k]}`)
		.join(" · ") || (locale === "en" ? "No records" : "没有记录");

const fileSize = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

function Backup() {
	const locale = useLocale();
	const t = useBi();
	const [secrets, setSecrets] = useState(true);
	const [exported, setExported] = useState<string>();
	const [pending, setPending] = useState<{ name: string; backup: ParsedBackup }>();
	const exporting = useAsyncAction();
	const restoring = useAsyncAction();
	const fileInput = useRef<HTMLInputElement>(null);

	const download = () =>
		exporting.run(async () => {
			setExported(undefined);
			const { zip, manifest } = await exportBackup(secrets);
			const name = backupFileName(new Date(manifest.exportedAt));
			const url = URL.createObjectURL(zip);
			const a = document.createElement("a");
			a.href = url;
			a.download = name;
			a.click();
			setTimeout(() => URL.revokeObjectURL(url), 60_000);
			setExported(t(`已导出 ${name}（${fileSize(zip.size)}）：${countsText(manifest.counts, locale)}`, `Exported ${name} (${fileSize(zip.size)}): ${countsText(manifest.counts, locale)}`));
		});

	const choose = (file: File | undefined) => {
		if (!file) return;
		setPending(undefined);
		void restoring.run(async () => {
			setPending({ name: file.name, backup: await readBackup(file) });
		});
	};

	const restore = (backup: ParsedBackup) =>
		restoring.run(async () => {
			await restoreBackup(backup);
			// Every view of this page holds state read before the restore: start over from the restored data.
			location.reload();
		});

	const m = pending?.backup.manifest;
	return (
		<>
			<PageHead
				icon={<span className="st-page-ico"><Icon name="download" /></span>}
				title={t("数据备份", "Backup & Restore")}
				hint={t("TokenyTab 的数据只保存在这个浏览器里。导出成一个 zip 包留作备份，换电脑、重装浏览器或误删后可以从它恢复。", "All TokenyTab data lives locally in this browser. Export a .zip archive to back up or move to another device.")}
			/>
			<Section title={t("导出", "Export")} hint={t("包含对话、笔记、任务、工作区、简报、技能、首页卡片与导航网站、自建网站工具、设置和外观（含自定义壁纸）。", "Includes chats, notes, tasks, workspaces, briefs, skills, cards, sites, custom tools, settings, and appearance.")}>
				<Row label={t("包含 API Key", "Include API Keys")} hint={secrets ? t("备份文件没有加密：请妥善保管，不要发给别人", "Archive is unencrypted — keep it safe and private") : t("恢复时保留那台电脑上已有的 API Key", "Keeps existing API keys on the destination browser when restoring")}>
					<button type="button" role="switch" aria-checked={secrets} aria-label={t("包含 API Key", "Include API Keys")} className={`switch${secrets ? " on" : ""}`} onClick={() => setSecrets(!secrets)} />
				</Row>
				<Row label={t("导出备份", "Export Archive")} hint={exported ?? t("生成 zip 包并下载", "Create and download a .zip backup")}>
					<button type="button" className="btn sm" disabled={exporting.busy} onClick={download}>
						<Icon name="download" size="s" />
						{exporting.busy ? t("导出中…", "Exporting…") : t("导出 zip", "Export .zip")}
					</button>
				</Row>
				<Status action={exporting} label={t("正在打包…", "Packing archive…")} />
			</Section>
			<Section title={t("恢复", "Restore")} hint={t("用备份里的数据替换当前的全部数据。本地文件夹授权和浏览器权限不在备份里，恢复后保持不变。", "Replaces all current local data with the archive. Browser permissions and folder access remain unchanged.")}>
				<Row label={t("备份文件", "Backup File")} hint={t("选择之前导出的 tokenytab-backup-….zip，确认后才会恢复", "Choose a tokenytab-backup-….zip file; confirms before replacing")}>
					<input
						ref={fileInput}
						type="file"
						accept=".zip,application/zip"
						hidden
						onChange={(e) => {
							choose(e.target.files?.[0]);
							e.target.value = "";
						}}
					/>
					<button type="button" className="btn sm" disabled={restoring.busy} onClick={() => fileInput.current?.click()}>
						<Icon name="folder" size="s" />
						{t("选择文件", "Choose File")}
					</button>
				</Row>
				{pending && m && (
					<div className="st-restore">
						<div className="st-restore-head">
							<Icon name="file" size="s" />
							<b className="grow ellipsis">{pending.name}</b>
						</div>
						<div className="meta">
							{t("导出于", "Exported")} {new Date(m.exportedAt).toLocaleString(locale === "en" ? "en-US" : "zh-CN", { dateStyle: "medium", timeStyle: "short" })} · TokenyTab {m.appVersion} · {m.secrets ? t("包含 API Key", "Includes API keys") : t("不含 API Key", "No API keys")}
						</div>
						<div className="st-restore-counts">{countsText(m.counts, locale)}</div>
						<p className="st-note">
							<Icon name="shield" size="s" />
							{t("恢复后，当前所有的对话、笔记、任务、设置等都会被这个备份替换，无法撤销。需要的话，先在上面导出一份当前数据。", "Restoring replaces all current chats, notes, tasks, and settings. Export a backup above first if needed.")}
						</p>
						<div className="row st-restore-acts">
							<button type="button" className="btn sm ghost" disabled={restoring.busy} onClick={() => setPending(undefined)}>
								{t("取消", "Cancel")}
							</button>
							<button type="button" className="btn sm danger" disabled={restoring.busy} onClick={() => restore(pending.backup)}>
								{restoring.busy ? t("恢复中…", "Restoring…") : t("替换为备份数据", "Replace with Backup")}
							</button>
						</div>
					</div>
				)}
				<Status action={restoring} label={t("正在读取备份…", "Reading backup…")} />
			</Section>
		</>
	);
}

function SkillEditor({ skill }: { skill: Skill }) {
	const t = useBi();
	const [draft, setDraft] = useState(skill);
	useEffect(() => setDraft(skill), [skill]);
	const dirty = JSON.stringify(draft) !== JSON.stringify(skill);
	return (
		<div className="st-skill">
			<div className="row">
				<span className="skill-slash">/</span>
				<input className="inp st-skill-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value.replace(/\s/g, "") })} />
				<input className="inp grow" value={draft.description} placeholder={t("一句话描述", "One-line description")} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
			</div>
			<textarea className="inp" rows={3} value={draft.instruction} onChange={(e) => setDraft({ ...draft, instruction: e.target.value })} />
			<div className="row">
				<span className="grow" />
				<button type="button" className="btn ghost sm danger-text" onClick={() => confirm(t(`删除技能 /${skill.name}？`, `Delete skill /${skill.name}?`)) && remove("skills", skill.id)}>
					{t("删除", "Delete")}
				</button>
				<button type="button" className="btn sm" disabled={!dirty || !draft.name} onClick={() => put("skills", draft)}>
					{t("保存", "Save")}
				</button>
			</div>
		</div>
	);
}

function Skills() {
	const t = useBi();
	const skills = useStoreQuery(["skills"], listSkills, []);
	return (
		<>
			<PageHead
				icon={<span className="st-page-ico"><Icon name="wand" /></span>}
				title={t("技能", "Skills")}
				hint={t("在输入框输入 /技能名 + 内容即可调用。技能是一段交给 AI 的指令，它可以使用全部工具。", "Type /skill + message in chat to invoke reusable AI workflows with full tool access.")}
				actions={
					<button
						type="button"
						className="btn primary sm"
						onClick={() =>
							put("skills", {
								id: newId(),
								name: t(`技能${skills.length + 1}`, `Skill${skills.length + 1}`),
								description: "",
								instruction: t("描述 AI 要执行的步骤，可以点名要用的工具，如 search_history、read_tabs、list_tasks。", "Describe the steps AI should follow and any tools to call, e.g. search_history, read_tabs, list_tasks."),
							})
						}
					>
						<Icon name="plus" size="s" />
						{t("新技能", "New Skill")}
					</button>
				}
			/>
			<div className="st-skills">
				{skills.map((s) => (
					<SkillEditor key={s.id} skill={s} />
				))}
			</div>
		</>
	);
}

const AUTOMATION_TEMPLATES: { name: string; nameEn: string; schedule: AutomationSchedule; hour: number; minute: number; weekday?: number; prompt: string; promptEn: string }[] = [
	{
		name: "每日科技速递",
		nameEn: "Daily Tech Digest",
		schedule: "daily",
		hour: 8,
		minute: 30,
		prompt: "结合我的关注领域，调用 GitHub 热门或科技资讯工具获取今日最值得关注的 5 条 AI 与工程动态，按「一句话总览 + 5 条精选（含链接与看点）」输出 Markdown。",
		promptEn: "Based on my interests, fetch Hacker News and GitHub Trending to summarize today's top 5 AI & engineering highlights in Markdown with links and takeaways.",
	},
	{
		name: "每周五自动周报",
		nameEn: "Friday Weekly Report",
		schedule: "weekly",
		hour: 17,
		minute: 0,
		weekday: 5,
		prompt: "按周报技能执行：查看近 7 天工作相关浏览记录、已完成任务与知识库收藏，输出「本周完成 / 进行中 / 下周计划 / 风险」周报草稿。",
		promptEn: "Run the weekly report workflow: inspect the last 7 days of work history, completed tasks, and saved notes, then draft Done / In Progress / Next Week / Risks.",
	},
];

const WEEKDAYS_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const WEEKDAYS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function Automations() {
	const locale = useLocale();
	const t = useBi();
	const weekdays = locale === "en" ? WEEKDAYS_EN : WEEKDAYS_ZH;
	const [rules, setRules] = useState<AutomationRule[]>([]);
	const [runningId, setRunningId] = useState<string>();
	const [name, setName] = useState("");
	const [prompt, setPrompt] = useState("");
	const [schedule, setSchedule] = useState<AutomationSchedule>("daily");
	const [hour, setHour] = useState(8);
	const [minute, setMinute] = useState(30);
	const [weekday, setWeekday] = useState(5);
	const [intervalHours, setIntervalHours] = useState(6);

	const reload = () => void listAutomations().then(setRules);
	useEffect(() => {
		reload();
	}, []);

	const addRule = async () => {
		if (!name.trim() || !prompt.trim()) return;
		await saveAutomation({ name: name.trim(), prompt: prompt.trim(), enabled: true, schedule, hour, minute, weekday, intervalHours, saveToNote: true, notify: true });
		setName("");
		setPrompt("");
		reload();
	};

	const runNow = async (id: string) => {
		setRunningId(id);
		try {
			await runAutomation(id);
		} finally {
			setRunningId(undefined);
			reload();
		}
	};

	return (
		<>
			<PageHead
				icon={<span className="st-page-ico"><Icon name="clock" /></span>}
				title={t("定时任务", "Automations")}
				hint={t("让 AI 按计划在后台自主运行（安全模式：不会自动提交表单或执行不可撤销操作），完成后自动存入对话与知识库并通知你。", "Run scheduled AI tasks in the background (safe read-only mode). Results are saved to chats & notes with a notification.")}
			/>
			<Section title={t("新建定时任务", "New Automation")} hint={t("也可以在对话里直接让 AI 帮你创建（如「每周五 17:00 自动写周报」）。", "You can also ask AI in chat to schedule one (e.g. 'Write my weekly report every Friday at 5pm').")}>
				<div className="row" style={{ gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
					{AUTOMATION_TEMPLATES.map((tpl) => (
						<button
							key={tpl.name}
							type="button"
							className="btn ghost sm"
							onClick={() => {
								setName(t(tpl.name, tpl.nameEn));
								setPrompt(t(tpl.prompt, tpl.promptEn));
								setSchedule(tpl.schedule);
								setHour(tpl.hour);
								setMinute(tpl.minute);
								if (tpl.weekday !== undefined) setWeekday(tpl.weekday);
							}}
						>
							<Icon name="plus" size="s" />
							{t("模板：", "Template: ")}
							{t(tpl.name, tpl.nameEn)}
						</button>
					))}
				</div>
				<Row label={t("任务名称", "Name")}>
					<input className="inp" value={name} placeholder={t("例如：每日科技速递", "e.g. Daily Tech Digest")} onChange={(e) => setName(e.target.value)} />
				</Row>
				<Row label={t("执行周期", "Schedule")}>
					<div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
						<select className="inp" style={{ width: 120 }} value={schedule} onChange={(e) => setSchedule(e.target.value as AutomationSchedule)}>
							<option value="daily">{t("每天", "Daily")}</option>
							<option value="weekly">{t("每周", "Weekly")}</option>
							<option value="interval">{t("每隔几小时", "Every N hrs")}</option>
						</select>
						{schedule === "weekly" && (
							<select className="inp" style={{ width: 88 }} value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>
								{weekdays.map((w, i) => (
									<option key={w} value={i}>
										{w}
									</option>
								))}
							</select>
						)}
						{schedule === "interval" ? (
							<input className="inp num" type="number" min={1} max={24} value={intervalHours} onChange={(e) => setIntervalHours(Number(e.target.value))} />
						) : (
							<>
								<input className="inp num" style={{ width: 64 }} type="number" min={0} max={23} value={hour} onChange={(e) => setHour(Number(e.target.value))} />
								<span>:</span>
								<input className="inp num" style={{ width: 64 }} type="number" min={0} max={59} value={minute} onChange={(e) => setMinute(Number(e.target.value))} />
							</>
						)}
					</div>
				</Row>
				<Row label={t("AI 指令", "AI Prompt")} hint={t("到点时自动交给 AI 执行", "Sent to AI automatically on schedule")} stack>
					<textarea className="inp" rows={3} value={prompt} placeholder={t("描述要 AI 自动完成的工作…", "Describe what AI should do automatically…")} onChange={(e) => setPrompt(e.target.value)} />
				</Row>
				<div className="row" style={{ justifyContent: "flex-end", marginTop: 8 }}>
					<button type="button" className="btn primary sm" disabled={!name.trim() || !prompt.trim()} onClick={() => void addRule()}>
						<Icon name="plus" size="s" />
						{t("添加定时任务", "Add Automation")}
					</button>
				</div>
			</Section>
			<Section title={t(`已配置任务（${rules.length}）`, `Scheduled Tasks (${rules.length})`)} hint={t("开启后每分钟自动检查到点任务；也可点击「立即运行」马上测试。", "Checks every minute when enabled. Click Run Now to test immediately.")}>
				{rules.length === 0 ? (
					<div className="st-empty small">{t("还没有定时任务，点击上方模板快速创建一个。", "No automations yet — click a template above to get started.")}</div>
				) : (
					<div className="st-models">
						{rules.map((r) => {
							const busy = runningId === r.id;
							return (
								<div key={r.id} className="st-model" style={{ alignItems: "flex-start" }}>
									<div className="grow">
										<div className="st-model-name">
											<span>{r.name}</span>
											<span className="tag local">{describeSchedule(r)}</span>
											{r.lastStatus === "ok" && <span className="tag ok">{t("上次成功", "Succeeded")}</span>}
											{r.lastStatus === "error" && <span className="tag">{t("上次失败", "Failed")}</span>}
										</div>
										<div className="meta ellipsis" title={r.prompt}>
											{r.prompt}
										</div>
										{r.lastRunAt && (
											<div className="meta" style={{ marginTop: 2 }}>
												{t("最近运行：", "Last run: ")}
												{new Date(r.lastRunAt).toLocaleString(locale === "en" ? "en-US" : "zh-CN", { dateStyle: "short", timeStyle: "short" })}
												{r.lastError ? t(` · 错误：${r.lastError}`, ` · Error: ${r.lastError}`) : r.lastSummary ? ` · ${r.lastSummary.slice(0, 60)}` : ""}
											</div>
										)}
									</div>
									<div className="row" style={{ gap: 6, flexShrink: 0 }}>
										<button type="button" className="btn sm" disabled={busy} onClick={() => void runNow(r.id)}>
											<Icon name="play" size="s" />
											{busy ? t("运行中…", "Running…") : t("立即运行", "Run Now")}
										</button>
										<button
											type="button"
											role="switch"
											aria-checked={r.enabled}
											aria-label={r.name}
											className={`switch${r.enabled ? " on" : ""}`}
											onClick={async () => {
												await saveAutomation({ ...r, enabled: !r.enabled });
												reload();
											}}
										/>
										<button
											type="button"
											className="btn ghost sm"
											title={t("删除任务", "Delete")}
											onClick={async () => {
												await deleteAutomation(r.id);
												reload();
											}}
										>
											<Icon name="x" size="s" />
										</button>
									</div>
								</div>
							);
						})}
					</div>
				)}
			</Section>
		</>
	);
}

const fmtTokens = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n));
const fmtCost = (c: number) => (c > 0 ? `$${c.toFixed(4)}` : "—");
const fmtDur = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`);

function Diagnostics() {
	const t = useBi();
	const [summary, setSummary] = useState<TelemetrySummary>();
	const reload = () => void loadTelemetry().then((d) => setSummary(summarizeTelemetry(d)));
	useEffect(() => {
		reload();
	}, []);

	return (
		<>
			<PageHead
				icon={<span className="st-page-ico"><Icon name="sparkles" /></span>}
				title={t("运行诊断", "Diagnostics")}
				hint={t("全部统计仅保存在本机，帮助你掌握 Token 消耗、缓存命中率、响应耗时与工具健康度。", "Local-only telemetry for token usage, prompt cache hits, latency, and tool reliability.")}
				actions={
					summary && summary.totalTurns > 0 ? (
						<button
							type="button"
							className="btn ghost sm"
							onClick={async () => {
								await clearTelemetry();
								reload();
							}}
						>
							{t("清空统计", "Clear Stats")}
						</button>
					) : undefined
				}
			/>
			<Section title={t("Token 与成本概览", "Tokens & Cost")}>
				{!summary || summary.totalTurns === 0 ? (
					<div className="st-empty small">{t("还没有记录到对话统计，发起几次对话后这里会自动更新。", "No usage recorded yet. Start a few chats to populate metrics.")}</div>
				) : (
					<>
						<Row label={t("今日用量", "Today")} hint={t(`${summary.todayTurns} 轮模型请求`, `${summary.todayTurns} turns`)}>
							<span className="mono">
								{fmtTokens(summary.todayTokens)} tokens · {fmtCost(summary.todayCost)}
							</span>
						</Row>
						<Row label={t("累计用量", "All Time")} hint={t(`${summary.totalTurns} 轮模型请求 · 输入 ${fmtTokens(summary.totalInput)} / 输出 ${fmtTokens(summary.totalOutput)}`, `${summary.totalTurns} turns · in ${fmtTokens(summary.totalInput)} / out ${fmtTokens(summary.totalOutput)}`)}>
							<span className="mono">
								{fmtTokens(summary.totalTokens)} tokens · {fmtCost(summary.totalCost)}
							</span>
						</Row>
						<Row label={t("Prompt Cache 命中率", "Prompt Cache Hit Rate")} hint={t(`累计命中缓存 ${fmtTokens(summary.totalCacheRead)} tokens`, `${fmtTokens(summary.totalCacheRead)} cached tokens read`)}>
							<span className="mono">{`${Math.round(summary.cacheHitRate * 100)}%`}</span>
						</Row>
						<Row label={t("平均单轮耗时", "Avg Turn Latency")} hint={t("近 120 轮请求均值", "Average across last 120 turns")}>
							<span className="mono">{summary.avgDurationMs > 0 ? fmtDur(summary.avgDurationMs) : "—"}</span>
						</Row>
					</>
				)}
			</Section>
			{summary && summary.byModel.length > 0 && (
				<Section title={t("模型分布", "By Model")} hint={t("最近 120 轮请求的模型 Token 占比。", "Token share across the last 120 turns.")}>
					<div className="st-models">
						{summary.byModel.map((m) => (
							<div key={m.key} className="st-model">
								<div className="grow">
									<div className="st-model-name mono">{m.key}</div>
									<div className="meta">{t(`${m.turns} 轮`, `${m.turns} turns`)}</div>
								</div>
								<span className="mono">
									{fmtTokens(m.tokens)} · {fmtCost(m.cost)}
								</span>
							</div>
						))}
					</div>
				</Section>
			)}
			{summary && summary.topTools.length > 0 && (
				<Section title={t("工具健康度排行", "Tool Health")} hint={t("按调用次数排序，方便识别慢工具或高失败率工具。", "Sorted by calls to spot slow or failing tools.")}>
					<div className="st-models">
						{summary.topTools.map((tool) => (
							<div key={tool.name} className="st-model">
								<div className="grow">
									<div className="st-model-name">
										<span>{describeToolCall(tool.name, {})}</span>
										<span className={`tag ${tool.errors === 0 ? "ok" : "local"}`}>{t(`成功率 ${Math.round(tool.successRate * 100)}%`, `${Math.round(tool.successRate * 100)}% OK`)}</span>
									</div>
									<div className="meta mono ellipsis">
										{tool.name} · {t(`${tool.calls} 次`, `${tool.calls} calls`)}
										{tool.errors ? t(`（失败 ${tool.errors} 次）`, ` (${tool.errors} failed)`) : ""} · {t("均耗时", "avg")} {fmtDur(tool.avgMs)}
										{tool.lastError ? t(` · 最近报错：${tool.lastError}`, ` · Last error: ${tool.lastError}`) : ""}
									</div>
								</div>
							</div>
						))}
					</div>
				</Section>
			)}
		</>
	);
}

// ── shell ───────────────────────────────────────────────────────────

type Page = { kind: "global" } | { kind: "channel"; id: string } | { kind: "general" | "brief" | "focus" | "skills" | "automations" | "diagnostics" | "privacy" | "backup" };

const GENERAL_PAGES: { kind: Exclude<Page["kind"], "global" | "channel">; label: string; labelEn: string; icon: IconName }[] = [
	{ kind: "general", label: "个人与偏好", labelEn: "General & Language", icon: "pin" },
	{ kind: "brief", label: "每日简报", labelEn: "Daily Brief", icon: "news" },
	{ kind: "focus", label: "专注", labelEn: "Focus", icon: "target" },
	{ kind: "skills", label: "技能", labelEn: "Skills", icon: "wand" },
	{ kind: "automations", label: "定时任务", labelEn: "Automations", icon: "clock" },
	{ kind: "diagnostics", label: "运行诊断", labelEn: "Diagnostics", icon: "sparkles" },
	{ kind: "privacy", label: "隐私与权限", labelEn: "Privacy", icon: "shield" },
	{ kind: "backup", label: "数据备份", labelEn: "Backup", icon: "download" },
];

const LINKS: { view: "tools" | "appearance" | "customize"; label: string; labelEn: string; icon: IconName }[] = [
	{ view: "tools", label: "网站工具", labelEn: "Site Tools", icon: "zap" },
	{ view: "appearance", label: "外观", labelEn: "Appearance", icon: "sliders" },
	{ view: "customize", label: "定制首页", labelEn: "Customize Home", icon: "layout" },
];

/** Draft that saves itself shortly after each change; external changes flow in when nothing is pending. */
function useAutosave(): { draft: Settings; set: Patch; saved: boolean } {
	const settings = useSettings();
	const [draft, setDraft] = useState(settings);
	const [saved, setSaved] = useState(true);
	const draftRef = useRef(draft);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => {
		if (saved) {
			draftRef.current = settings;
			setDraft(settings);
		}
	}, [settings, saved]);
	useEffect(() => () => clearTimeout(timer.current), []);
	const set: Patch = (patch) => {
		const next = { ...draftRef.current, ...patch };
		draftRef.current = next;
		setDraft(next);
		setSaved(false);
		clearTimeout(timer.current);
		timer.current = setTimeout(() => void saveSettings(next).then(() => setSaved(true)), SAVE_DELAY_MS);
	};
	return { draft, set, saved };
}

/**
 * `models`: 全局设置 (default model, reasoning) plus one page per provider channel.
 * `settings`: personal preferences, brief, focus, skills and privacy.
 */
export function SettingsView({ section }: { section: "models" | "settings" }) {
	const { go } = useShell();
	const locale = useLocale();
	const t = useBi();
	const { draft, set, saved } = useAutosave();
	const [page, setPage] = useState<Page>(section === "models" ? { kind: "global" } : { kind: "general" });
	useEffect(() => setPage(section === "models" ? { kind: "global" } : { kind: "general" }), [section]);
	const providers = useMemo(() => providerList(draft), [draft, locale]);
	const key = page.kind === "channel" ? `channel:${page.id}` : page.kind;

	const nav = (k: string, label: string, icon: ReactNode, onClick: () => void, trailing?: ReactNode) => (
		<button key={k} type="button" className={`st-nav-item${key === k ? " on" : ""}`} aria-current={key === k ? "page" : undefined} onClick={onClick}>
			{icon}
			<span className="grow ellipsis">{label}</span>
			{trailing}
		</button>
	);

	return (
		<div className="st">
			<aside className="st-nav">
				{section === "models" ? (
					<>
						{nav("global", t("全局设置", "Overview"), <Icon name="sliders" size="s" />, () => setPage({ kind: "global" }))}
						<div className="st-nav-sec">{t("渠道", "Providers")}</div>
						{providers.map((p) =>
							nav(
								`channel:${p.id}`,
								providerMeta(p.id, p.name, locale).name,
								<ProviderIcon id={p.id} size={18} />,
								() => setPage({ kind: "channel", id: p.id }),
								isConfigured(draft, p.id) ? <span className="st-dot" title={t("已配置", "Configured")} /> : undefined,
							),
						)}
					</>
				) : (
					<>
						{GENERAL_PAGES.map((p) => nav(p.kind, t(p.label, p.labelEn), <Icon name={p.icon} size="s" />, () => setPage({ kind: p.kind })))}
						<div className="st-nav-sec">{t("更多", "More")}</div>
						{LINKS.map((l) => nav(`link:${l.view}`, t(l.label, l.labelEn), <Icon name={l.icon} size="s" />, () => go(l.view), <Icon name="chevr" size="s" className="muted" />))}
					</>
				)}
				<div className="st-saved">{saved ? t("✓ 已自动保存到本机", "✓ Auto-saved locally") : t("保存中…", "Saving…")}</div>
			</aside>
			<div className="st-main" key={key}>
				{page.kind === "global" && <GlobalModel draft={draft} set={set} open={(id) => setPage({ kind: "channel", id })} />}
				{page.kind === "channel" && <Channel id={page.id} draft={draft} set={set} />}
				{page.kind === "general" && <General draft={draft} set={set} />}
				{page.kind === "brief" && <Brief draft={draft} set={set} />}
				{page.kind === "focus" && <Focus draft={draft} set={set} />}
				{page.kind === "skills" && <Skills />}
				{page.kind === "automations" && <Automations />}
				{page.kind === "diagnostics" && <Diagnostics />}
				{page.kind === "privacy" && <Privacy />}
				{page.kind === "backup" && <Backup />}
			</div>
		</div>
	);
}
