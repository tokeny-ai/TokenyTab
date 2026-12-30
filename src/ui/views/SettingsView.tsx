import { QuoteDemo } from "../overlays/QuoteDemo";
// 设置: a sidebar of sections (模型 channels first, like Tokeny's model settings) and one section at a time.
// Changes save automatically.
import type { Api, Model } from "@earendil-works/pi-ai";
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { backupFileName, exportBackup, type ParsedBackup, readBackup, restoreBackup } from "../../shared/backup";
import {
	type CloudLoginStep,
	type CloudSnapshotSummary,
	DEFAULT_CLOUD_SYNC_URL,
	deleteAllCloudData,
	listCloudSnapshots,
	logoutCloud,
	normalizeSyncServerUrl,
	rollbackCloudSnapshot,
	startTokenyLogin,
	syncNow,
	updateCloudSyncPrefs,
} from "../../shared/cloudSync";
import { VOLCENGINE_PROVIDER } from "../../shared/ai/cnProviders";
import { pingModel } from "../../shared/ai/complete";
import {
	currentModelId,
	defaultProviderBaseUrl,
	fetchEndpointModels,
	getCustomChannel,
	hasOAuthCredential,
	hasProviderCredentials,
	isCustomProvider,
	listModels,
	listProviders,
} from "../../shared/ai/models";
import { isOAuthProvider, oauthProviderInfo } from "../../shared/ai/oauth";
import { providerDisplayName, providerMeta, providerOrderFor } from "../../shared/ai/providerMeta";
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
import { applyLocaleNavDefaults } from "../../shared/nav";
import { isSearchTemplate, SEARCH_ENGINES, searchEngineLabel, type SearchEngineId } from "../../shared/search";
import {
	type CustomApiProtocol,
	type CustomChannel,
	type CustomModelSpec,
	createCustomChannel,
	type Settings,
	saveSettings,
	type ThinkingLevel,
} from "../../shared/settings";
import { resetToolsToLocale } from "../../shared/sitetools/store";
import type { Skill } from "../../shared/types";
import { checkLatestRelease, currentAppVersion, formatTag, GITHUB_RELEASES_URL, GITHUB_REPO_URL } from "../../shared/update";
import { Status } from "../cards/CardFrame";
import { Markdown } from "../components/Markdown";
import { useAsyncAction, useBi, useCloudAuth, useCloudSyncState, useLocale, usePermission, useSettings, useStoreQuery, useUpdateStatus } from "../hooks";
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

export function ProviderIcon({ id, name, size = 20 }: { id: string; name?: string; size?: number }) {
	const meta = providerMeta(id, name);
	const style = { "--pi": `${size}px` } as CSSProperties;
	if (meta.icon)
		return (
			<span className="prov-ico" style={style}>
				<img src={`/${meta.icon}`} alt="" draggable={false} />
			</span>
		);
	if (isCustomProvider(id)) {
		const trimmed = name?.trim();
		const isGeneric = !trimmed || trimmed.startsWith("自定义") || /^custom\b/i.test(trimmed);
		return (
			<span className="prov-ico letter" style={{ ...style, background: meta.color }}>
				{isGeneric ? <Icon name="link" size="s" /> : <b>{Array.from(trimmed)[0]?.toUpperCase()}</b>}
			</span>
		);
	}
	return (
		<span className="prov-ico fav" style={style}>
			<ToolIcon tool={{ domain: meta.domain, icon: (name?.trim() || meta.name).slice(0, 1), color: meta.color, site: name?.trim() || meta.name }} />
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

const CUSTOM_PROTOCOLS: { value: CustomApiProtocol; label: string; labelEn: string }[] = [
	{ value: "openai-completions", label: "OpenAI 兼容", labelEn: "OpenAI-Compatible" },
	{ value: "anthropic-messages", label: "Anthropic 兼容", labelEn: "Anthropic-Compatible" },
	{ value: "openai-responses", label: "OpenAI Responses", labelEn: "OpenAI Responses" },
];

/** 全局设置: the default model (grouped by configured channel) and reasoning effort. */
function GlobalModel({
	draft,
	set,
	open,
	onAddCustom,
}: {
	draft: Settings;
	set: Patch;
	open: (provider: string) => void;
	onAddCustom: () => void;
}) {
	const locale = useLocale();
	const t = useBi();
	const providers = providerList(draft).filter((p) => isConfigured(draft, p.id));
	const activeModel = currentModelId(draft);
	const value = `${draft.provider}::${activeModel}`;
	const fastModels = draft.fastProvider ? listModels(draft, draft.fastProvider) : [];
	const resolvedFastId = draft.fastProvider
		? (fastModels.find((m) => m.id === draft.fastModelId)?.id ?? fastModels[0]?.id ?? draft.fastModelId)
		: "";
	const fastValue = draft.fastProvider && resolvedFastId ? `${draft.fastProvider}::${resolvedFastId}` : "";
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
						<div className="row" style={{ gap: 8 }}>
							<button type="button" className="btn primary sm" onClick={() => open(locale === "en" ? "openrouter" : "deepseek")}>
								{locale === "en" ? "Configure OpenRouter" : "配置 DeepSeek"}
							</button>
							{locale !== "en" && (
								<button type="button" className="btn sm" onClick={() => open("bailian")}>
									配置阿里云百炼
								</button>
							)}
						</div>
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
									set({ provider, modelId });
								}}
							>
								{providers.map((p) => (
									<optgroup key={p.id} label={providerDisplayName(draft, p.id, p.name, locale)}>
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
									const fastModelId = rest.join("::");
									set({ fastProvider, fastModelId });
								}}
							>
								<option value="">{t("跟随默认模型", "Same as Chat Model")}</option>
								{providers.map((p) => (
									<optgroup key={p.id} label={providerDisplayName(draft, p.id, p.name, locale)}>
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
						<TestButton draft={draft} provider={draft.provider} modelId={activeModel} />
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
			<Section
				title={t("渠道", "Providers")}
				hint={t("点击进入渠道进行配置、自定义命名，或添加多个本地 / 中转自定义渠道。", "Click any provider to configure credentials, rename it, or add custom compatible endpoints.")}
				actions={
					<button type="button" className="btn primary sm" onClick={onAddCustom}>
						<Icon name="plus" size="s" />
						{t("新增自定义渠道", "Add Custom Channel")}
					</button>
				}
			>
				<div className="st-chans">
					{providerList(draft).map((p) => {
						const on = isConfigured(draft, p.id);
						const viaOAuth = hasOAuthCredential(draft, p.id);
						const label = providerDisplayName(draft, p.id, p.name, locale);
						return (
							<button key={p.id} type="button" className={`st-chan${on ? " on" : ""}`} onClick={() => open(p.id)}>
								<ProviderIcon id={p.id} name={label} size={22} />
								<span className="grow ellipsis">{label}</span>
								<span className={`st-state${on ? " on" : ""}`}>{viaOAuth ? t("已登录", "Signed in") : on ? t("已配置", "Ready") : t("未配置", "Not set")}</span>
							</button>
						);
					})}
				</div>
			</Section>
		</>
	);
}

function ModelRow({
	model,
	isDefault,
	canUse,
	badge,
	onDefault,
	onRemove,
}: {
	model: Model<Api>;
	isDefault: boolean;
	canUse: boolean;
	badge?: string;
	onDefault: () => void;
	onRemove?: () => void;
}) {
	const t = useBi();
	return (
		<div className={`st-model${isDefault ? " on" : ""}`}>
			<div className="grow">
				<div className="st-model-name">
					<span className="ellipsis">{model.name}</span>
					{badge && <span className="tag">{badge}</span>}
					{model.reasoning && <span className="tag local">{t("推理", "Reasoning")}</span>}
					{model.input.includes("image") && <span className="tag read">{t("视觉", "Vision")}</span>}
				</div>
				<div className="meta mono ellipsis">
					{model.id} · {t("上下文", "Context")} {ctx(model.contextWindow)}
				</div>
			</div>
			<div className="row" style={{ gap: 6, flexShrink: 0 }}>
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
				{onRemove && (
					<button type="button" className="ib sm" title={t("移除此自定义模型", "Remove custom model")} aria-label={t("移除模型", "Remove model")} onClick={onRemove}>
						<Icon name="x" size="s" />
					</button>
				)}
			</div>
		</div>
	);
}

/** Inline bar inside a channel's 模型 card to append custom model IDs / inference endpoint IDs. */
function AddModelBar({
	placeholder,
	defaultVision = true,
	defaultReasoning = false,
	onAdd,
}: {
	placeholder: string;
	defaultVision?: boolean;
	defaultReasoning?: boolean;
	onAdd: (spec: CustomModelSpec) => void;
}) {
	const t = useBi();
	const [id, setId] = useState("");
	const [name, setName] = useState("");
	const [vision, setVision] = useState(defaultVision);
	const [reasoning, setReasoning] = useState(defaultReasoning);

	const submit = () => {
		const cleanId = id.trim();
		if (!cleanId) return;
		onAdd({
			id: cleanId,
			...(name.trim() ? { name: name.trim() } : {}),
			vision,
			reasoning,
		});
		setId("");
		setName("");
	};

	return (
		<div className="st-add-model">
			<input
				className="inp mono grow"
				value={id}
				placeholder={placeholder}
				spellCheck={false}
				onChange={(e) => setId(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === "Enter") {
						e.preventDefault();
						submit();
					}
				}}
			/>
			<input
				className="inp st-add-model-alias"
				value={name}
				placeholder={t("备注名称（可选）", "Display name (opt.)")}
				onChange={(e) => setName(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === "Enter") {
						e.preventDefault();
						submit();
					}
				}}
			/>
			<button type="button" className={`btn sm ghost${vision ? " active-pill" : ""}`} title={t("是否支持图片输入", "Toggle image input support")} onClick={() => setVision(!vision)}>
				{t("视觉", "Vision")}{vision ? " ✓" : ""}
			</button>
			<button type="button" className={`btn sm ghost${reasoning ? " active-pill" : ""}`} title={t("是否支持思考/推理", "Toggle reasoning support")} onClick={() => setReasoning(!reasoning)}>
				{t("推理", "Reasoning")}{reasoning ? " ✓" : ""}
			</button>
			<button type="button" className="btn sm" disabled={!id.trim()} onClick={submit}>
				<Icon name="plus" size="s" />
				{t("添加模型", "Add Model")}
			</button>
		</div>
	);
}

/** One channel: header with status and key link, credentials & naming, then its models. */
function Channel({
	id,
	draft,
	set,
	onAddCustom,
	onDeleteCustom,
}: {
	id: string;
	draft: Settings;
	set: Patch;
	onAddCustom: () => void;
	onDeleteCustom: (id: string) => void;
}) {
	const { toast } = useShell();
	const locale = useLocale();
	const t = useBi();
	const custom = isCustomProvider(id);
	const customChannel = custom ? getCustomChannel(draft, id) : undefined;
	const meta = providerMeta(id, customChannel?.name, locale);
	const displayName = providerDisplayName(draft, id, meta.name, locale);
	const models = listModels(draft, id);
	const [query, setQuery] = useState("");
	const syncAction = useAsyncAction();
	const on = isConfigured(draft, id);
	const viaOAuth = hasOAuthCredential(draft, id);
	const oauthInfo = oauthProviderInfo(id);
	const shown = query ? models.filter((m) => `${m.id} ${m.name}`.toLowerCase().includes(query.toLowerCase())) : models;
	const activeDefaultId = currentModelId(draft);
	const testModel =
		draft.provider === id && activeDefaultId
			? activeDefaultId
			: (models.find((m) => m.id === meta.model)?.id ?? models[0]?.id ?? customChannel?.modelId ?? "");

	const defaultBaseUrl = !custom ? defaultProviderBaseUrl(id) : undefined;
	const builtinExtras = !custom ? (draft.extraModels?.[id] ?? []) : [];
	const builtinExtraIds = new Set(builtinExtras.map((m) => m.id));

	const patchCustomChannel = (patch: Partial<CustomChannel>) => {
		if (!customChannel) return;
		const nextChannels = draft.customChannels.map((c) => (c.id === id ? { ...c, ...patch } : c));
		set({ customChannels: nextChannels });
	};

	const setChannelAlias = (alias: string) => {
		const next = { ...draft.channelNames };
		if (alias) next[id] = alias;
		else delete next[id];
		set({ channelNames: next });
	};

	const setBuiltinBaseUrl = (url: string) => {
		const next = { ...draft.providerBaseUrls };
		if (url) next[id] = url;
		else delete next[id];
		set({ providerBaseUrls: next });
	};

	const addBuiltinExtraModel = (spec: CustomModelSpec) => {
		const prev = draft.extraModels?.[id] ?? [];
		const filtered = prev.filter((m) => m.id !== spec.id);
		const nextExtras = [spec, ...filtered];
		const patch: Partial<Settings> = { extraModels: { ...draft.extraModels, [id]: nextExtras } };
		if (draft.provider === id && !draft.modelId) {
			patch.modelId = spec.id;
		}
		set(patch);
		toast(t(`已添加模型 ${spec.id}`, `Added model ${spec.id}`));
	};

	const removeBuiltinExtraModel = (modelId: string) => {
		const prev = draft.extraModels?.[id] ?? [];
		const nextList = prev.filter((m) => m.id !== modelId);
		const nextMap = { ...draft.extraModels };
		if (nextList.length) nextMap[id] = nextList;
		else delete nextMap[id];
		set({ extraModels: nextMap });
	};

	const addCustomChannelModel = (spec: CustomModelSpec) => {
		if (!customChannel) return;
		if (!customChannel.modelId.trim()) {
			patchCustomChannel({
				modelId: spec.id,
				vision: spec.vision ?? customChannel.vision,
				reasoning: spec.reasoning ?? customChannel.reasoning,
			});
		} else if (customChannel.modelId.trim() !== spec.id) {
			const rest = (customChannel.models ?? []).filter((m) => m.id !== spec.id);
			patchCustomChannel({ models: [...rest, spec] });
		}
		toast(t(`已添加模型 ${spec.id}`, `Added model ${spec.id}`));
	};

	const removeCustomChannelModel = (modelId: string) => {
		if (!customChannel) return;
		const remaining = (customChannel.models ?? []).filter((m) => m.id !== modelId);
		if (customChannel.modelId.trim() === modelId) {
			const [promoted, ...tail] = remaining;
			patchCustomChannel({ modelId: promoted?.id ?? "", models: tail });
		} else {
			patchCustomChannel({ models: remaining });
		}
	};

	const syncRemoteModels = () =>
		syncAction.run(async (signal) => {
			if (custom && customChannel) {
				const fetched = await fetchEndpointModels({
					baseUrl: customChannel.baseUrl,
					apiKey: customChannel.apiKey,
					api: customChannel.api,
					providerId: id,
					signal,
				});
				const primary = customChannel.modelId.trim() || fetched[0].id;
				const existingMap = new Map((customChannel.models ?? []).map((m) => [m.id, m]));
				for (const item of fetched) {
					if (item.id !== primary && !existingMap.has(item.id)) existingMap.set(item.id, item);
				}
				patchCustomChannel({ modelId: primary, models: [...existingMap.values()] });
				toast(t(`已从接口同步 ${fetched.length} 个模型`, `Synced ${fetched.length} models from endpoint`));
			} else if (!custom) {
				const baseUrl = draft.providerBaseUrls?.[id]?.trim() || defaultBaseUrl || "";
				const fetched = await fetchEndpointModels({
					baseUrl,
					apiKey: draft.apiKeys[id],
					providerId: id,
					signal,
				});
				const presetIds = new Set(models.filter((m) => !builtinExtraIds.has(m.id)).map((m) => m.id));
				const existingExtras = new Map(builtinExtras.map((m) => [m.id, m]));
				let added = 0;
				for (const item of fetched) {
					if (!presetIds.has(item.id) && !existingExtras.has(item.id)) {
						existingExtras.set(item.id, item);
						added++;
					}
				}
				set({ extraModels: { ...draft.extraModels, [id]: [...existingExtras.values()] } });
				toast(
					added > 0
						? t(`已同步新增 ${added} 个模型（共发现 ${fetched.length} 个）`, `Added ${added} new models (${fetched.length} found)`)
						: t(`接口共返回 ${fetched.length} 个模型，均已在列表中`, `All ${fetched.length} returned models are already listed`),
				);
			}
		});

	if (custom && !customChannel) {
		return (
			<div className="st-empty">
				<Icon name="link" />
				<div>{t("该自定义渠道不存在或已删除", "This custom channel no longer exists")}</div>
				<button type="button" className="btn primary sm" onClick={onAddCustom}>
					<Icon name="plus" size="s" />
					{t("新增自定义渠道", "Add Custom Channel")}
				</button>
			</div>
		);
	}

	const isRenamedBuiltin = !custom && !!draft.channelNames?.[id]?.trim() && draft.channelNames[id].trim() !== meta.name;
	const supportsRemoteSync = custom || id === "siliconflow" || id === "bailian" || id === "deepseek" || id === "openai" || id === "openrouter";

	return (
		<>
			<PageHead
				icon={<ProviderIcon id={id} name={displayName} size={36} />}
				title={displayName}
				hint={
					<>
						{isRenamedBuiltin && `${meta.name} · `}
						{meta.description}
						{meta.description && " · "}
						{t(`${models.length} 个模型`, `${models.length} models`)}
					</>
				}
				actions={
					<div className="row" style={{ gap: 8 }}>
						<span className={`st-state${on ? " on" : ""}`}>{viaOAuth ? t("已登录", "Signed in") : on ? t("已配置", "Ready") : t("未配置", "Not set")}</span>
						{meta.keyUrl && (
							<a className="btn sm" href={meta.keyUrl} target="_blank" rel="noreferrer">
								{t("获取 API Key", "Get API Key")}
								<Icon name="ext" size="s" />
							</a>
						)}
						{custom && (
							<>
								<button type="button" className="btn sm" onClick={onAddCustom}>
									<Icon name="plus" size="s" />
									{t("新增渠道", "New Channel")}
								</button>
								<button
									type="button"
									className="btn ghost sm danger-text"
									onClick={() => {
										if (!on || confirm(t(`确定删除自定义渠道「${displayName}」？`, `Delete custom channel "${displayName}"?`))) onDeleteCustom(id);
									}}
								>
									<Icon name="trash" size="s" />
									{t("删除", "Delete")}
								</button>
							</>
						)}
					</div>
				}
			/>

			{custom && customChannel ? (
				<Section
					title={t("渠道与连接", "Channel & Connection")}
					hint={t(
						"支持添加多个自定义渠道并自由命名：可接入本地 Ollama / LM Studio / vLLM，或 OneAPI / NewAPI 等任意中转网关。",
						"Add multiple custom channels with custom names: connect local Ollama / LM Studio / vLLM, or any OpenAI / Anthropic compatible proxy.",
					)}
				>
					<Row label={t("渠道名称", "Channel Name")} hint={t("显示在左侧栏、全局设置与对话模型切换器中", "Shown in sidebar, overview, and chat model picker")}>
						<input
							className="inp"
							value={customChannel.name}
							placeholder={t("例如：本地 Ollama / 公司中转站 / 备用网关", "e.g. Local Ollama / Team Gateway / Relay")}
							onChange={(e) => patchCustomChannel({ name: e.target.value })}
						/>
					</Row>
					<Row label={t("接口协议", "API Protocol")} hint={t("绝大多数本地服务与中转站选择 OpenAI 兼容", "Most local servers and relays use OpenAI-Compatible")}>
						<div className="choice">
							{CUSTOM_PROTOCOLS.map((p) => (
								<button
									key={p.value}
									type="button"
									className={(customChannel.api ?? "openai-completions") === p.value ? "on" : ""}
									onClick={() => patchCustomChannel({ api: p.value })}
								>
									{t(p.label, p.labelEn)}
								</button>
							))}
						</div>
					</Row>
					<Row
						label="Base URL"
						hint={
							<>
								{(customChannel.api ?? "openai-completions") === "anthropic-messages"
									? t("Anthropic 兼容地址（如 https://api.example.com）", "Anthropic-compatible base URL")
									: t("通常以 /v1 结尾", "Usually ends with /v1")}
								{!customChannel.baseUrl && (
									<>
										{" · "}
										<button
											type="button"
											className="st-inline-link"
											onClick={() =>
												patchCustomChannel({
													name:
														!customChannel.name || customChannel.name.startsWith("自定义") || /^custom\b/i.test(customChannel.name)
															? t("本地 Ollama", "Local Ollama")
															: customChannel.name,
													baseUrl: "http://localhost:11434/v1",
													modelId: customChannel.modelId || "qwen3:8b",
												})
											}
										>
											{t("填入 Ollama 示例", "Fill Ollama preset")}
										</button>
									</>
								)}
							</>
						}
					>
						<input
							className="inp mono"
							value={customChannel.baseUrl}
							placeholder={(customChannel.api ?? "openai-completions") === "anthropic-messages" ? "https://api.example.com" : "http://localhost:11434/v1"}
							spellCheck={false}
							onChange={(e) => patchCustomChannel({ baseUrl: e.target.value.trim() })}
						/>
					</Row>
					<Row label="API Key" hint={t("本地 Ollama / LM Studio 等无鉴权服务可留空", "Optional for keyless local servers")}>
						<SecretInput value={customChannel.apiKey} placeholder="sk-…" onChange={(apiKey) => patchCustomChannel({ apiKey })} />
					</Row>
					<Row label={t("主力模型 ID", "Primary Model ID")} hint={t("填写默认模型 ID，也可点击下方「从接口获取模型」自动拉取", "Default model ID, or click Fetch Models below")}>
						<input
							className="inp mono"
							value={customChannel.modelId}
							placeholder={t("例如：qwen3:8b / deepseek-v3.2 / claude-sonnet-4-5", "e.g. qwen3:8b / llama3.2 / claude-sonnet-4-5")}
							spellCheck={false}
							onChange={(e) => patchCustomChannel({ modelId: e.target.value.trim() })}
						/>
					</Row>
					<Row label={t("上下文窗口", "Context Window")} hint="tokens">
						<input
							className="inp num"
							type="number"
							min={1024}
							step={1024}
							value={customChannel.contextWindow}
							onChange={(e) => patchCustomChannel({ contextWindow: Number(e.target.value) })}
						/>
					</Row>
					<Row label={t("视觉能力（图片输入）", "Vision (Image Input)")} hint={t("中转站多模态模型或本地 VL 模型开启，用于看网页截图与修图", "Enable for multimodal / VL models to read screenshots & images")}>
						<div className="choice">
							<button type="button" className={customChannel.vision !== false ? "on" : ""} onClick={() => patchCustomChannel({ vision: true })}>
								{t("支持", "Enabled")}
							</button>
							<button type="button" className={customChannel.vision === false ? "on" : ""} onClick={() => patchCustomChannel({ vision: false })}>
								{t("纯文本", "Text Only")}
							</button>
						</div>
					</Row>
					<Row label={t("推理能力（思考模式）", "Reasoning (Thinking Mode)")} hint={t("支持思考过程或 reasoning_effort 的模型可开启", "Enable for models supporting thinking / reasoning_effort")}>
						<div className="choice">
							<button type="button" className={customChannel.reasoning ? "on" : ""} onClick={() => patchCustomChannel({ reasoning: true })}>
								{t("支持", "Enabled")}
							</button>
							<button type="button" className={!customChannel.reasoning ? "on" : ""} onClick={() => patchCustomChannel({ reasoning: false })}>
								{t("不支持", "Disabled")}
							</button>
						</div>
					</Row>
					<Row label={t("连接测试", "Test Connection")} hint={testModel ? t(`使用 ${testModel}`, `Using ${testModel}`) : t("填写 Base URL 与模型 ID 后可测试", "Enter Base URL and Model ID to test")}>
						<TestButton draft={draft} provider={id} modelId={testModel} />
					</Row>
					<p className="st-note">
						<Icon name="shield" size="s" />
						{t("Ollama 需允许扩展来源：设置环境变量 OLLAMA_ORIGINS=chrome-extension://* 后重启 Ollama。", "For Ollama, allow extension origins by setting OLLAMA_ORIGINS=chrome-extension://* and restarting Ollama.")}
					</p>
				</Section>
			) : (
				<Section
					title={oauthInfo ? (oauthInfo.oauthOnly ? t("账号登录与渠道设置", "Account Sign-in & Channel") : t("账号登录与密钥", "Account Sign-in & API Key")) : t("API Key 与渠道设置", "API Key & Channel")}
					hint={t("凭据只保存在本机（chrome.storage.local），请求直接从浏览器发往服务商。", "Credentials stay locally in chrome.storage.local; requests go directly to the provider.")}
				>
					{isOAuthProvider(id) && (
						<OAuthLoginBox
							providerId={id}
							draft={draft}
							onAuthorized={(result) => {
								if (result.type === "api_key") {
									set({ apiKeys: { ...draft.apiKeys, [id]: result.apiKey } });
									toast(t(`已通过 OAuth 获取并保存 ${displayName} API Key`, `Saved ${displayName} API key via OAuth`));
								} else {
									set({ oauth: { ...draft.oauth, [id]: result.credential } });
									toast(t(`已登录 ${displayName}`, `Signed in to ${displayName}`));
								}
							}}
							onLogout={() => {
								const next = { ...draft.oauth };
								delete next[id];
								set({ oauth: next });
								toast(t(`已退出 ${displayName} 登录`, `Signed out of ${displayName}`));
							}}
						/>
					)}
					{!oauthInfo?.oauthOnly && (
						<Row label={t("密钥", "API Key")} hint={viaOAuth ? t("已使用 OAuth 登录，密钥为可选备用", "Signed in via OAuth; API key is optional fallback") : undefined}>
							<SecretInput value={draft.apiKeys[id] ?? ""} placeholder={t("粘贴 API Key", "Paste API Key")} onChange={(key) => set({ apiKeys: { ...draft.apiKeys, [id]: key } })} />
						</Row>
					)}
					<Row label={t("渠道名称", "Channel Name")} hint={t("可自定义别名（如区分工作/个人账号），留空恢复默认名称", "Optional custom alias; leave blank to use default name")}>
						<input className="inp" value={draft.channelNames?.[id] ?? ""} placeholder={meta.name} onChange={(e) => setChannelAlias(e.target.value)} />
					</Row>
					{!oauthInfo?.oauthOnly && defaultBaseUrl && (
						<Row label={t("接口地址（可选）", "Base URL (Optional)")} hint={meta.baseUrlHint ?? t("留空使用官方默认地址；如有专属地域节点或代理网关可在此覆盖", "Leave blank for official endpoint, or override with a regional/proxy URL")}>
							<input
								className="inp mono"
								value={draft.providerBaseUrls?.[id] ?? ""}
								placeholder={defaultBaseUrl}
								spellCheck={false}
								onChange={(e) => setBuiltinBaseUrl(e.target.value.trim())}
							/>
						</Row>
					)}
					<Row label={t("连接测试", "Test Connection")} hint={on ? t(`使用 ${testModel}`, `Using ${testModel}`) : oauthInfo?.oauthOnly ? t("登录后可测试", "Sign in to test") : t("登录或填写密钥后可测试", "Sign in or enter API key to test")}>
						<TestButton draft={draft} provider={id} modelId={testModel} />
					</Row>
					{id === VOLCENGINE_PROVIDER && (
						<p className="st-note">
							<Icon name="sparkles" size="s" />
							{t(
								"火山方舟既支持直接调用预置模型 ID（如 doubao-seed-2-0-pro-260215），也支持在下方「模型」中添加控制台创建的推理接入点 ID（形如 ep-2026xxxx-xxxx）。",
								"Volcengine Ark supports both preset model IDs (e.g. doubao-seed-2-0-pro-260215) and custom inference endpoint IDs (ep-2026xxxx-xxxx) added below.",
							)}
						</p>
					)}
				</Section>
			)}

			<Section
				title={t("模型", "Models")}
				hint={on ? t("设为默认后，对话将使用该模型。可手动补充新模型 ID 或推理接入点。", "Set any model as default for chat, or add custom model / endpoint IDs.") : oauthInfo?.oauthOnly ? t("登录账号后即可使用这些模型。", "Sign in to use these models.") : t("登录账号或填写 API Key 后即可使用这些模型。", "Sign in or enter an API key to use these models.")}
				actions={
					<div className="row" style={{ gap: 8 }}>
						{supportsRemoteSync && (
							<button
								type="button"
								className="btn sm"
								disabled={syncAction.busy || (custom ? !customChannel?.baseUrl.trim() : !on)}
								title={custom ? t("请求 Base URL 下的 /models 接口拉取模型", "Query /models from Base URL") : t("从服务商 /models 接口同步可用模型", "Sync available models from /models")}
								onClick={syncRemoteModels}
							>
								<Icon name="refresh" size="s" />
								{syncAction.busy ? t("获取中…", "Fetching…") : t("从接口获取模型", "Fetch Models")}
							</button>
						)}
						{!custom && builtinExtras.length > 0 && (
							<button
								type="button"
								className="btn ghost sm"
								onClick={() => {
									const next = { ...draft.extraModels };
									delete next[id];
									set({ extraModels: next });
								}}
							>
								{t(`清空自添（${builtinExtras.length}）`, `Clear Custom (${builtinExtras.length})`)}
							</button>
						)}
						{models.length > 8 && (
							<div className="search st-filter">
								<Icon name="search" size="s" />
								<input value={query} placeholder={t("筛选模型", "Filter models")} onChange={(e) => setQuery(e.target.value)} />
							</div>
						)}
					</div>
				}
			>
				<Status action={syncAction} label={t("正在从接口获取模型列表…", "Fetching model list…")} />
				{!oauthInfo?.oauthOnly && (
					<AddModelBar
						placeholder={custom ? t("添加更多模型 ID（同一渠道可配置多个模型）", "Add another model ID to this channel…") : (meta.extraModelPlaceholder ?? t("手动添加新模型 ID…", "Add custom model ID…"))}
						defaultVision={custom ? customChannel?.vision !== false : true}
						defaultReasoning={custom ? !!customChannel?.reasoning : id === VOLCENGINE_PROVIDER}
						onAdd={custom ? addCustomChannelModel : addBuiltinExtraModel}
					/>
				)}
				<div className="st-models">
					{shown.map((m) => {
						const isExtra = custom ? models.length > 1 || m.id === customChannel?.modelId : builtinExtraIds.has(m.id);
						return (
							<ModelRow
								key={m.id}
								model={m}
								badge={!custom && builtinExtraIds.has(m.id) ? t("自添", "Custom") : undefined}
								isDefault={draft.provider === id && activeDefaultId === m.id}
								canUse={on}
								onDefault={() => set({ provider: id, modelId: m.id })}
								onRemove={isExtra ? () => (custom ? removeCustomChannelModel(m.id) : removeBuiltinExtraModel(m.id)) : undefined}
							/>
						);
					})}
					{shown.length === 0 && (
						<div className="st-empty small">
							{custom
								? t("填写主力模型 ID 或点击右上角「从接口获取模型」后出现在这里", "Enter a Primary Model ID above or click Fetch Models")
								: t("没有匹配的模型", "No matching models")}
						</div>
					)}
				</div>
			</Section>
		</>
	);
}

function providerList(draft: Settings): { id: string; name: string }[] {
	const order = providerOrderFor();
	const all = listProviders(draft);
	const customOrder = new Map((draft.customChannels ?? []).map((c, idx) => [c.id, idx]));
	const rank = (id: string) => {
		if (isCustomProvider(id)) return order.length + (customOrder.get(id) ?? 999);
		const i = order.indexOf(id);
		return i < 0 ? order.length - 1 : i;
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
				applyLocaleNavDefaults(target),
				resetToolsToLocale(target),
				saveSettings({
					city: defaultCityForLocale(target),
					searchEngine: target === "en" ? "google" : "bing",
				}),
			]);
			toast(t("已切换到当前语言的常用网站、搜索引擎与默认网站工具（已保留自定义网站与分组）", "Switched regional sites, search engine & tools (custom sites and groups preserved)"));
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
					hint={t("一键切换导航常用网站、搜索引擎、默认城市和推荐网站工具（自动保留已添加的自定义网站、分组与工具）", "Switch regional preset sites, search engine, city & recommended site tools (preserves your custom sites, groups, and tools)")}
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

function CloudSync() {
	const { toast } = useShell();
	const locale = useLocale();
	const t = useBi();
	const auth = useCloudAuth();
	const sync = useCloudSyncState();
	const dateFmt = locale === "en" ? "en-US" : "zh-CN";

	const [loginBusy, setLoginBusy] = useState(false);
	const [loginStep, setLoginStep] = useState<CloudLoginStep>();
	const [loginError, setLoginError] = useState<string>();
	const [manualCode, setManualCode] = useState("");
	const abortRef = useRef<AbortController | undefined>(undefined);
	const manualResolveRef = useRef<((value: string) => void) | undefined>(undefined);

	const [deviceName, setDeviceName] = useState("");
	const [serverUrl, setServerUrl] = useState(DEFAULT_CLOUD_SYNC_URL);
	const [snapshots, setSnapshots] = useState<CloudSnapshotSummary[]>([]);
	const [maxHistory, setMaxHistory] = useState(5);
	const [snapshotsLoading, setSnapshotsLoading] = useState(false);
	const [snapshotsError, setSnapshotsError] = useState<string>();
	const [confirmRollback, setConfirmRollback] = useState<CloudSnapshotSummary>();
	const [confirmWipe, setConfirmWipe] = useState(false);

	const syncAction = useAsyncAction();
	const rollbackAction = useAsyncAction();
	const wipeAction = useAsyncAction();

	useEffect(() => {
		if (sync?.deviceName !== undefined) setDeviceName(sync.deviceName);
		if (sync?.serverUrl !== undefined) setServerUrl(sync.serverUrl);
	}, [sync?.deviceName, sync?.serverUrl]);

	useEffect(() => {
		return () => {
			abortRef.current?.abort();
			abortRef.current = undefined;
			manualResolveRef.current = undefined;
		};
	}, []);

	const refreshSnapshots = async () => {
		if (!auth) {
			setSnapshots([]);
			return;
		}
		setSnapshotsLoading(true);
		setSnapshotsError(undefined);
		try {
			const res = await listCloudSnapshots();
			setSnapshots(res.items);
			setMaxHistory(res.maxHistoryCount);
		} catch (err) {
			setSnapshotsError((err as Error).message || t("获取历史快照失败", "Failed to load cloud snapshots"));
		} finally {
			setSnapshotsLoading(false);
		}
	};

	useEffect(() => {
		void refreshSnapshots();
	}, [auth?.sessionId, sync?.lastSyncedRevision]);

	const cancelLogin = () => {
		abortRef.current?.abort();
		abortRef.current = undefined;
		manualResolveRef.current = undefined;
		setLoginBusy(false);
		setLoginStep(undefined);
	};

	const startLogin = async () => {
		abortRef.current?.abort();
		const controller = new AbortController();
		abortRef.current = controller;
		setLoginBusy(true);
		setLoginError(undefined);
		setManualCode("");
		setLoginStep({ phase: "starting", message: t("正在准备 Tokeny 安全授权…", "Preparing Tokeny sign-in…") });

		const manualPromise = new Promise<string>((resolve) => {
			manualResolveRef.current = resolve;
		});

		try {
			const res = await startTokenyLogin({
				signal: controller.signal,
				manualInput: manualPromise,
				onStep: (step) => {
					if (!controller.signal.aborted) setLoginStep(step);
				},
			});
			if (controller.signal.aborted) return;
			setLoginStep(undefined);
			if (res.syncError) {
				toast(t(`已登录 Tokeny，首次同步遇到问题：${res.syncError}`, `Signed in; initial sync failed: ${res.syncError}`));
			} else if (res.sync?.outcome === "pulled") {
				toast(t("已登录并同步云端最新工作台数据", "Signed in and restored latest cloud workspace"));
			} else {
				toast(t("已登录 Tokeny 并完成首次云同步", "Signed in to Tokeny and synced"));
			}
			void refreshSnapshots();
		} catch (err) {
			if (!controller.signal.aborted) {
				setLoginError((err as Error).message || t("Tokeny 登录失败，请重试", "Tokeny sign-in failed"));
			}
		} finally {
			if (abortRef.current === controller) {
				abortRef.current = undefined;
				manualResolveRef.current = undefined;
				setLoginBusy(false);
			}
		}
	};

	const runManualSync = (force = false) =>
		syncAction.run(async () => {
			const res = await syncNow({ source: "manual", force });
			if (res.outcome === "pushed") {
				toast(t(`已上传新快照至云端（版本 #${res.revision ?? 1}）`, `Uploaded cloud snapshot (Rev #${res.revision ?? 1})`));
			} else if (res.outcome === "pulled") {
				toast(t(`已拉取云端最新数据（版本 #${res.revision ?? 1}）`, `Restored latest cloud data (Rev #${res.revision ?? 1})`));
			} else if (res.outcome === "noop") {
				toast(t("本地与云端已是最新一致，无需上传", "Already up to date with cloud"));
			}
			await refreshSnapshots();
		});

	const runRollback = (snap: CloudSnapshotSummary) =>
		rollbackAction.run(async () => {
			await rollbackCloudSnapshot(snap.id);
			setConfirmRollback(undefined);
			toast(t(`已恢复至版本 #${snap.revision}，正在刷新页面…`, `Restored revision #${snap.revision}, reloading…`));
			location.reload();
		});

	const runWipeCloud = () =>
		wipeAction.run(async () => {
			await deleteAllCloudData();
			setConfirmWipe(false);
			setSnapshots([]);
			toast(t("已清空云端所有同步快照（本机数据保持不变）", "Deleted all cloud sync snapshots (local data untouched)"));
		});

	const saveDeviceName = async () => {
		const trimmed = deviceName.trim();
		if (!trimmed || trimmed === sync?.deviceName) return;
		await updateCloudSyncPrefs({ deviceName: trimmed });
		toast(t("已更新设备名称", "Device name saved"));
	};

	const saveServerUrl = async (raw: string) => {
		const normalized = normalizeSyncServerUrl(raw);
		setServerUrl(normalized);
		if (normalized === sync?.serverUrl) return;
		await updateCloudSyncPrefs({ serverUrl: normalized });
		setSnapshots([]);
		toast(t(`已切换云同步服务地址为 ${normalized}`, `Updated sync server to ${normalized}`));
	};

	const displayName = auth?.user.nickname || auth?.user.mobileMasked || "Tokeny";
	const avatarInitial = Array.from(displayName.trim())[0]?.toUpperCase() || "T";
	const isSyncing = syncAction.busy || sync?.status === "syncing";
	const needsReauth = !auth && sync?.status === "needs_reauth";
	const usedBytes = sync?.quota?.usedBytes ?? snapshots.reduce((sum, s) => sum + s.sizeBytes, 0);

	return (
		<>
			<PageHead
				icon={<span className="st-page-ico"><Icon name="cloud" /></span>}
				title={t("Tokeny 云同步", "Tokeny Cloud Sync")}
				hint={t(
					"接入 Tokeny 统一账号体系，自动将工作台数据压缩为 zip 同步至阿里云 OSS，默认采用静默最新覆盖（LWW）并保留最近 5 份云端历史版本。",
					"Sign in with Tokeny to auto-sync your workspace as a .zip archive to cloud storage with silent Last-Write-Wins and 5-version rollback.",
				)}
			/>

			<Section
				title={t("Tokeny 账号", "Tokeny Account")}
				hint={t("授权采用 PKCE S256 流程，仅用于云同步身份隔离，TokenyTab 仍保持纯自备密钥（BYOK）模式。", "Uses PKCE S256 SSO purely for cloud sync isolation; TokenyTab keeps your BYOK model setup.")}
			>
				{auth ? (
					<div className="st-sync-profile">
						{auth.user.avatarUrl ? (
							<img className="st-sync-avatar" src={auth.user.avatarUrl} alt="" />
						) : (
							<span className="st-sync-avatar fallback" aria-hidden="true">
								{avatarInitial}
							</span>
						)}
						<div className="grow min-w-0">
							<div className="st-sync-name">
								<b>{displayName}</b>
								<span className="st-state on">{t("已登录", "Signed in")}</span>
							</div>
							<div className="meta ellipsis">
								{auth.user.mobileMasked || `ID ${auth.user.memberId}`} · {sync?.deviceName || auth.deviceName}
							</div>
						</div>
						<div className="row" style={{ gap: 8, flexShrink: 0 }}>
							<button type="button" className="btn sm" disabled={loginBusy} onClick={() => void startLogin()}>
								<Icon name="refresh" size="s" />
								{t("重新授权", "Re-authorize")}
							</button>
							<button
								type="button"
								className="btn ghost sm"
								onClick={async () => {
									await logoutCloud();
									setSnapshots([]);
									toast(t("已退出 Tokeny 云同步（本机数据已保留）", "Signed out (local data kept)"));
								}}
							>
								<Icon name="log-out" size="s" />
								{t("退出登录", "Sign out")}
							</button>
						</div>
					</div>
				) : (
					<div className="st-oauth">
						<div className="st-oauth-top">
							<div className="grow">
								<div className="st-oauth-title">
									<span>{t("Tokeny 统一账号单点登录", "Tokeny Single Sign-On")}</span>
									<span className="tag api">PKCE S256</span>
									{needsReauth && <span className="tag">{t("登录已过期", "Session expired")}</span>}
								</div>
								<p className="st-oauth-desc">
									{needsReauth
										? t("当前设备的 Tokeny 登录凭证已过期，请重新授权以恢复跨设备自动同步。", "Your session expired on this device. Sign in again to resume auto-sync.")
										: t("点击后将在新标签页打开 Tokeny 授权确认页，授权完成后自动返回并同步你的导航、卡片、笔记、任务与设置。", "Opens Tokeny's authorization page in a new tab and returns automatically to start syncing.")}
								</p>
							</div>
							<div className="st-oauth-acts">
								{loginBusy ? (
									<button type="button" className="btn sm" onClick={cancelLogin}>
										{t("取消登录", "Cancel")}
									</button>
								) : (
									<button type="button" className="btn primary sm" onClick={() => void startLogin()}>
										<Icon name="cloud" size="s" />
										{needsReauth ? t("重新登录 Tokeny", "Re-sign in") : t("使用 Tokeny 账号登录", "Sign in with Tokeny")}
									</button>
								)}
							</div>
						</div>

						{loginBusy && loginStep && (
							<div className="st-oauth-flow" aria-live="polite">
								<div className="st-oauth-msg">{loginStep.message}</div>
								{loginStep.phase === "browser_redirect" && loginStep.authUrl && (
									<div className="st-oauth-pkce">
										<div className="row">
											<a className="btn sm" href={loginStep.authUrl} target="_blank" rel="noopener noreferrer">
												{t("重新打开 Tokeny 授权页", "Re-open Tokeny Auth")}
												<Icon name="ext" size="s" />
											</a>
										</div>
										<div className="st-oauth-manual">
											<input
												className="inp mono"
												value={manualCode}
												placeholder={t("若未自动跳回，可粘贴授权完成页显示的授权码或完整链接", "Paste authorization code or callback URL if not redirected")}
												onChange={(e) => setManualCode(e.target.value)}
											/>
											<button
												type="button"
												className="btn sm"
												disabled={!manualCode.trim()}
												onClick={() => manualResolveRef.current?.(manualCode.trim())}
											>
												{t("提交", "Submit")}
											</button>
										</div>
									</div>
								)}
							</div>
						)}

						{loginError && !loginBusy && (
							<div className="st-oauth-err" role="alert">
								{loginError}
							</div>
						)}
					</div>
				)}

				<div className="st-note">
					<Icon name="shield" size="s" />
					<div>
						{t(
							"敏感凭证严格隔离：云端 zip 压缩包仅包含工作台数据（导航、首页卡片、对话、笔记、任务、工作区、简报、技能、定时任务、网站工具、常规设置与壁纸），绝不同步你的模型 API Key、第三方 OAuth 授权信息、个人自动填表资料（formProfile）及本地文件夹句柄；跨设备同步或回滚时会自动保留本机已有密钥与资料。",
							"Strict credential isolation: cloud .zip archives include your workbench data (sites, cards, chats, notes, tasks, workspaces, briefs, skills, automations, site tools, settings, and wallpaper) while NEVER uploading API keys, third-party OAuth tokens, personal form-fill profile, or local folder handles.",
						)}
					</div>
				</div>
			</Section>

			<Section
				title={t("同步状态与偏好", "Sync Status & Preferences")}
				hint={t("开启自动同步后，数据变更将在约 20 秒防抖后自动静默上传，并在打开新标签页及后台每 5 分钟检查同步。", "When enabled, edits upload automatically after a ~20s debounce and sync silently on new tab open and every 5 minutes.")}
			>
				{auth && (
					<Row
						label={t("当前同步状态", "Sync Status")}
						hint={
							<span aria-live="polite">
								{isSyncing
									? t("正在与 Tokeny 云端核对并同步数据…", "Checking and syncing with Tokeny Cloud…")
									: sync?.lastSyncedAt
										? t(
												`版本 #${sync.lastSyncedRevision || 1} · 最近同步于 ${new Date(sync.lastSyncedAt).toLocaleString(dateFmt, { dateStyle: "medium", timeStyle: "short" })}`,
												`Revision #${sync.lastSyncedRevision || 1} · Last synced ${new Date(sync.lastSyncedAt).toLocaleString(dateFmt, { dateStyle: "medium", timeStyle: "short" })}`,
											)
										: t("尚未完成首次云端同步", "Not synced yet")}
							</span>
						}
					>
						<div className="row" style={{ gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
							<span className={`st-state${sync?.status === "error" ? " err" : isSyncing ? "" : sync?.lastSyncedAt ? " on" : ""}`}>
								{isSyncing ? t("同步中…", "Syncing…") : sync?.status === "error" ? t("同步异常", "Error") : sync?.lastSyncedAt ? t("已同步", "Synced") : t("待同步", "Pending")}
							</span>
							<button type="button" className="btn primary sm" disabled={isSyncing} onClick={() => void runManualSync(false)}>
								<Icon name="refresh" size="s" className={isSyncing ? "tk-spin" : undefined} />
								{isSyncing ? t("同步中…", "Syncing…") : t("立即同步", "Sync Now")}
							</button>
						</div>
					</Row>
				)}
				{auth && sync?.status === "error" && sync.lastError && (
					<div className="st-sync-err" role="alert">
						<Icon name="alert" size="s" />
						<span className="grow">{sync.lastError}</span>
					</div>
				)}
				<Row label={t("跨设备自动同步", "Automatic Cross-Device Sync")} hint={t("静默按最后修改时间（LWW）自动同步，不弹窗打断工作", "Silent Last-Write-Wins sync without blocking conflict popups")}>
					<button
						type="button"
						role="switch"
						aria-checked={sync?.autoSync !== false}
						aria-label={t("跨设备自动同步", "Automatic Cross-Device Sync")}
						className={`switch${sync?.autoSync !== false ? " on" : ""}`}
						onClick={() => void updateCloudSyncPrefs({ autoSync: !(sync?.autoSync !== false) })}
					/>
				</Row>
				<Row label={t("本机设备名称", "Device Name")} hint={t("用于区分云端历史快照由哪台设备上传（如：公司 Mac / 家里台式机）", "Shown in cloud snapshot history to identify which device uploaded it")}>
					<div className="row" style={{ gap: 8, width: "100%", maxWidth: 380 }}>
						<input
							className="inp grow"
							value={deviceName}
							maxLength={64}
							placeholder={t("例如：办公 Chrome", "e.g. Work Chrome")}
							onChange={(e) => setDeviceName(e.target.value)}
							onBlur={() => void saveDeviceName()}
							onKeyDown={(e) => {
								if (e.key === "Enter") void saveDeviceName();
							}}
						/>
						{deviceName.trim() !== (sync?.deviceName ?? "") && (
							<button type="button" className="btn sm" onClick={() => void saveDeviceName()}>
								{t("保存", "Save")}
							</button>
						)}
					</div>
				</Row>
				<details className="st-sync-adv">
					<summary>{t("高级设置：云同步服务地址", "Advanced: Sync Server URL")}</summary>
					<div className="st-sync-adv-body">
						<div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
							<input
								className="inp mono grow"
								value={serverUrl}
								placeholder={DEFAULT_CLOUD_SYNC_URL}
								spellCheck={false}
								onChange={(e) => setServerUrl(e.target.value)}
							/>
							<button type="button" className="btn sm" onClick={() => void saveServerUrl(serverUrl)}>
								{t("应用地址", "Apply")}
							</button>
							{serverUrl !== DEFAULT_CLOUD_SYNC_URL && (
								<button type="button" className="btn ghost sm" onClick={() => void saveServerUrl(DEFAULT_CLOUD_SYNC_URL)}>
									{t("恢复官方地址", "Reset Default")}
								</button>
							)}
						</div>
						<p className="meta" style={{ margin: "6px 0 0" }}>
							{t(
								"默认为 Tokeny 官方云同步节点（https://tab.tokeny-ai.com）；仅允许 https:// 或本地开发 http://127.0.0.1 / localhost。更换地址会自动退出当前会话。",
								"Defaults to Tokeny's official sync service (https://tab.tokeny-ai.com). Supports https:// or localhost for local dev. Changing servers signs out the current session.",
							)}
						</p>
					</div>
				</details>
			</Section>

			{auth && (
				<Section
					title={t(`云端历史快照（保留最近 ${maxHistory} 份）`, `Cloud History Snapshots (Latest ${maxHistory})`)}
					hint={t("每次同步自动保留历史版本。若某台设备误删或覆盖了数据，可一键回滚至任意历史快照并同步到全部设备。", "Up to 5 recent snapshots are kept in cloud storage. Roll back anytime and all devices will converge cleanly.")}
					actions={
						<div className="row" style={{ gap: 8 }}>
							<span className="meta">
								{t(`${snapshots.length}/${maxHistory} 份 · ${fileSize(usedBytes)}`, `${snapshots.length}/${maxHistory} · ${fileSize(usedBytes)}`)}
							</span>
							<button type="button" className="btn sm" disabled={snapshotsLoading} onClick={() => void refreshSnapshots()}>
								<Icon name="refresh" size="s" className={snapshotsLoading ? "tk-spin" : undefined} />
								{t("刷新", "Refresh")}
							</button>
						</div>
					}
				>
					{snapshotsError && (
						<div className="st-sync-err" role="alert">
							<Icon name="alert" size="s" />
							<span className="grow">{snapshotsError}</span>
						</div>
					)}
					{confirmRollback && (
						<div className="st-restore">
							<div className="st-restore-head">
								<Icon name="rotate-ccw" size="s" />
								<b className="grow ellipsis">
									{t(`确认回滚到版本 #${confirmRollback.revision}？`, `Roll back to Revision #${confirmRollback.revision}?`)}
								</b>
							</div>
							<div className="meta">
								{new Date(confirmRollback.createdAt).toLocaleString(dateFmt, { dateStyle: "medium", timeStyle: "short" })} · {confirmRollback.deviceName} · {fileSize(confirmRollback.sizeBytes)}
							</div>
							<div className="st-restore-counts">{countsText(confirmRollback.counts ?? {}, locale)}</div>
							<p className="st-note">
								<Icon name="shield" size="s" />
								{t(
									"确认后将从云端下载该版本并替换本机工作台数据，同时在云端生成新的最新版本号使其他设备自动收敛；本机已配置的 API Key、第三方 OAuth 与个人填表资料保持不变。",
									"Replaces your local workspace with this snapshot and promotes it as the new latest revision across devices. Local API keys, OAuth, and form profile stay intact.",
								)}
							</p>
							<div className="row st-restore-acts">
								<button type="button" className="btn sm ghost" disabled={rollbackAction.busy} onClick={() => setConfirmRollback(undefined)}>
									{t("取消", "Cancel")}
								</button>
								<button type="button" className="btn sm primary" disabled={rollbackAction.busy} onClick={() => void runRollback(confirmRollback)}>
									{rollbackAction.busy ? t("正在回滚…", "Rolling back…") : t(`确认恢复版本 #${confirmRollback.revision}`, `Restore Rev #${confirmRollback.revision}`)}
								</button>
							</div>
							<Status action={rollbackAction} label={t("正在下载并校验历史快照…", "Downloading and verifying snapshot…")} />
						</div>
					)}
					{snapshotsLoading && snapshots.length === 0 ? (
						<div className="st-empty small">{t("正在加载云端历史快照…", "Loading cloud snapshots…")}</div>
					) : snapshots.length === 0 ? (
						<div className="st-empty small">
							<div>{t("云端还没有历史快照，点击上方「立即同步」创建第一份云端备份。", "No cloud snapshots yet. Click Sync Now above to create your first snapshot.")}</div>
						</div>
					) : (
						<div className="st-models">
							{snapshots.map((snap, idx) => (
								<div key={snap.id} className={`st-model st-snap-row${idx === 0 ? " on" : ""}`}>
									<div className="grow min-w-0">
										<div className="st-model-name">
											<span className="mono">#{snap.revision}</span>
											{idx === 0 && <span className="tag ok">{t("当前最新", "Latest")}</span>}
											{snap.source === "rollback" && <span className="tag local">{t("回滚生成", "Rollback")}</span>}
											{snap.source === "manual" && <span className="tag">{t("手动同步", "Manual")}</span>}
											<span className="meta" style={{ fontWeight: 400 }}>
												{new Date(snap.createdAt).toLocaleString(dateFmt, { dateStyle: "short", timeStyle: "short" })}
											</span>
										</div>
										<div className="meta ellipsis">
											{snap.deviceName} · {fileSize(snap.sizeBytes)}
											{snap.appVersion ? ` · v${snap.appVersion}` : ""} · {countsText(snap.counts ?? {}, locale)}
										</div>
									</div>
									<button
										type="button"
										className="btn sm"
										disabled={rollbackAction.busy || isSyncing}
										onClick={() => setConfirmRollback(snap)}
									>
										<Icon name="rotate-ccw" size="s" />
										{t("恢复此版本", "Restore")}
									</button>
								</div>
							))}
						</div>
					)}
				</Section>
			)}

			{auth && (
				<Section
					title={t("云端数据清理", "Cloud Data Management")}
					hint={t("仅删除存储于阿里云 OSS 与云同步服务中的压缩包快照，不会删除你本机浏览器里的任何数据。", "Deletes only cloud archives and snapshot history; your local browser data remains untouched.")}
				>
					<Row label={t("清空云端全部快照", "Delete All Cloud Data")} hint={t("删除后可随时重新点击「立即同步」再次上传", "You can re-sync anytime afterward")}>
						{confirmWipe ? (
							<div className="row" style={{ gap: 8 }}>
								<button type="button" className="btn ghost sm" disabled={wipeAction.busy} onClick={() => setConfirmWipe(false)}>
									{t("取消", "Cancel")}
								</button>
								<button type="button" className="btn danger sm" disabled={wipeAction.busy} onClick={() => void runWipeCloud()}>
									<Icon name="trash" size="s" />
									{wipeAction.busy ? t("清理中…", "Deleting…") : t("确认永久清空", "Confirm Delete")}
								</button>
							</div>
						) : (
							<button type="button" className="btn ghost sm danger-text" onClick={() => setConfirmWipe(true)}>
								<Icon name="trash" size="s" />
								{t("清空云端数据", "Clear Cloud Data")}
							</button>
						)}
					</Row>
					<Status action={wipeAction} label={t("正在清空云端快照…", "Deleting cloud snapshots…")} />
				</Section>
			)}
		</>
	);
}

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
				hint={t("手动导出本地 zip 归档用于离线留档或换机迁移；如需跨设备自动同步，可使用 Tokeny 云同步。", "Export a local .zip archive for offline backup, or enable Tokeny Cloud Sync for automatic cross-device sync.")}
				actions={
					<button type="button" className="btn sm" onClick={() => requestSettingsSubpage("sync")}>
						<Icon name="cloud" size="s" />
						{t("前往云同步", "Cloud Sync")}
					</button>
				}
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

// ── 关于与更新 ──────────────────────────────────────────────────────

const fmtBytes = (n: number) =>
	n >= 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`;

function About() {
	const locale = useLocale();
	const t = useBi();
	const { toast } = useShell();
	const status = useUpdateStatus();
	const check = useAsyncAction();
	const quickBackup = useAsyncAction();
	const currentTag = formatTag(currentAppVersion());
	const dateFmt = locale === "en" ? "en-US" : "zh-CN";

	const runQuickBackup = () =>
		quickBackup.run(async () => {
			const { zip, manifest } = await exportBackup(true);
			const name = backupFileName(new Date(manifest.exportedAt));
			const url = URL.createObjectURL(zip);
			const a = document.createElement("a");
			a.href = url;
			a.download = name;
			a.click();
			setTimeout(() => URL.revokeObjectURL(url), 60_000);
			toast(t(`已导出升级备份 ${name}`, `Exported backup ${name}`));
		});

	const runCheck = () =>
		check.run(async (signal) => {
			const res = await checkLatestRelease({ signal });
			if (res.hasUpdate) {
				toast(t(`发现新版本 ${res.latestTag}`, `New version ${res.latestTag} available`));
			} else {
				toast(t(`当前已是最新版本（${res.latestTag}）`, `Already up to date (${res.latestTag})`));
			}
		});

	return (
		<>
			<PageHead
				icon={<span className="st-page-ico"><Icon name="refresh" /></span>}
				title={t("关于与更新", "About & Updates")}
				hint={t("通过 GitHub Releases 检测最新版本；每次打开新标签页时会自动静默检查。", "Checks GitHub Releases for new versions; automatically checks when a New Tab opens.")}
			/>
			<Section title={t("版本检测", "Version Status")}>
				<div className="st-about-hero">
					<img className="st-about-logo" src="/icons/icon.svg" alt="" draggable={false} />
					<div className="grow min-w-0">
						<div className="st-about-title">
							<b>TokenyTab</b>
							<span className="tag mono">{currentTag}</span>
							{status?.hasUpdate ? (
								<span className="st-update-badge">{t(`新版本 ${status.latestTag}`, `New ${status.latestTag}`)}</span>
							) : status ? (
								<span className="st-state on">{t(`已是最新（${status.latestTag}）`, `Up to date (${status.latestTag})`)}</span>
							) : (
								<span className="st-state">{t("尚未检查", "Not checked yet")}</span>
							)}
						</div>
						<div className="meta">
							{status?.checkedAt
								? t(
										`最近检测：${new Date(status.checkedAt).toLocaleString(dateFmt, { dateStyle: "medium", timeStyle: "short" })}`,
										`Last checked: ${new Date(status.checkedAt).toLocaleString(dateFmt, { dateStyle: "medium", timeStyle: "short" })}`,
									)
								: t("点击右侧按钮立即从 GitHub 获取最新版本", "Click Check for Updates to fetch the latest GitHub release")}
						</div>
					</div>
					<button type="button" className="btn primary sm" disabled={check.busy} onClick={() => void runCheck()}>
						<Icon name="refresh" size="s" />
						{check.busy ? t("检测中…", "Checking…") : t("检查更新", "Check for Updates")}
					</button>
				</div>
				<Status action={check} label={t("正在请求 GitHub Releases…", "Querying GitHub Releases…")} />
				<div className="st-note">
					<Icon name="clock" size="s" />
					<div>
						{t(
							"自动检测仅在打开新标签页时触发（同一浏览器会话内每 30 分钟最多自动请求一次），后台 Service Worker 不会轮询。",
							"Automatic checks run only when a New Tab page opens (throttled to once every 30 minutes per browser session), with zero background polling.",
						)}
					</div>
				</div>
			</Section>

			{status?.hasUpdate && (
				<Section
					title={t(`发现新版本 ${status.latestTag}`, `New Release ${status.latestTag}`)}
					hint={
						status.publishedAt
							? t(
									`发布于 ${new Date(status.publishedAt).toLocaleDateString(dateFmt, { dateStyle: "medium" })}${status.releaseName && status.releaseName !== status.latestTag ? ` · ${status.releaseName}` : ""}`,
									`Published ${new Date(status.publishedAt).toLocaleDateString(dateFmt, { dateStyle: "medium" })}${status.releaseName && status.releaseName !== status.latestTag ? ` · ${status.releaseName}` : ""}`,
								)
							: status.releaseName
					}
					actions={
						<div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
							<button type="button" className="btn sm" disabled={quickBackup.busy} onClick={() => void runQuickBackup()}>
								<Icon name="shield" size="s" />
								{quickBackup.busy ? t("备份中…", "Backing up…") : t("升级前导出备份", "Export Backup")}
							</button>
							{status.zipAsset && (
								<a className="btn primary sm st-ext-btn" href={status.zipAsset.downloadUrl} target="_blank" rel="noopener noreferrer">
									<Icon name="download" size="s" />
									{t(
										`下载更新包${status.zipAsset.size ? ` (${fmtBytes(status.zipAsset.size)})` : ""}`,
										`Download .zip${status.zipAsset.size ? ` (${fmtBytes(status.zipAsset.size)})` : ""}`,
									)}
								</a>
							)}
							<a className="btn sm st-ext-btn" href={status.releaseUrl} target="_blank" rel="noopener noreferrer">
								<Icon name="ext" size="s" />
								{t("前往 Release 页面", "View Release")}
							</a>
						</div>
					}
				>
					<div className="st-note">
						<Icon name="sparkles" size="s" />
						<div>
							{t(
								"升级提示：若通过应用商店安装会自动无感更新；若通过本地压缩包手动安装，请直接解压覆盖原扩展文件夹后在 chrome://extensions 点击「重新加载」——切勿先点「移除」旧扩展或从新文件夹路径加载，否则浏览器会分配全新扩展 ID 导致读不到旧数据（也可先点右上角「升级前导出备份」双保险）。",
								"How to upgrade: store installs update automatically. For unpacked .zip installs, extract directly over your existing extension folder and click Reload on chrome://extensions — do NOT remove the old extension or load from a new folder path, as browsers assign a new extension ID per path.",
							)}
						</div>
					</div>
					{status.notes && (
						<div className="st-release-notes">
							<Markdown text={status.notes} />
						</div>
					)}
				</Section>
			)}

			{status && !status.hasUpdate && status.notes && (
				<Section
					title={t(`当前版本说明（${status.latestTag}）`, `Release Notes (${status.latestTag})`)}
					actions={
						<a className="btn ghost sm st-ext-btn" href={status.releaseUrl} target="_blank" rel="noopener noreferrer">
							<Icon name="ext" size="s" />
							GitHub Release
						</a>
					}
				>
					<div className="st-release-notes">
						<Markdown text={status.notes} />
					</div>
				</Section>
			)}

			<Section title={t("上手练习", "Getting started")}>
				<details>
					<summary style={{ cursor: "pointer" }}>{t("比较三份报价 · 无需连接模型", "Compare three sample quotes without a model")}</summary>
					<QuoteDemo />
				</details>
			</Section>
			<Section title={t("开源仓库", "Open Source")}>
				<Row label={t("GitHub 仓库", "GitHub Repository")} hint="tokeny-ai/TokenyTab">
					<a className="btn sm st-ext-btn" href={GITHUB_REPO_URL} target="_blank" rel="noopener noreferrer">
						<Icon name="ext" size="s" />
						{t("打开仓库", "Open Repo")}
					</a>
				</Row>
				<Row label={t("历史版本与更新日志", "Releases & Changelog")} hint="github.com/tokeny-ai/TokenyTab/releases">
					<a className="btn sm st-ext-btn" href={GITHUB_RELEASES_URL} target="_blank" rel="noopener noreferrer">
						<Icon name="ext" size="s" />
						{t("查看全部版本", "All Releases")}
					</a>
				</Row>
			</Section>
		</>
	);
}

// ── shell ───────────────────────────────────────────────────────────

export type GeneralSubpage = "general" | "brief" | "focus" | "skills" | "automations" | "diagnostics" | "privacy" | "sync" | "backup" | "about";

type Page = { kind: "global" } | { kind: "channel"; id: string } | { kind: GeneralSubpage };

let pendingSettingsSubpage: GeneralSubpage | undefined;
const subpageListeners = new Set<(kind: GeneralSubpage) => void>();

/** Navigate SettingsView directly to a specific general subpage (e.g. "about") when opened or already mounted. */
export function requestSettingsSubpage(kind: GeneralSubpage): void {
	pendingSettingsSubpage = kind;
	for (const fn of subpageListeners) fn(kind);
}

function consumePendingSubpage(): GeneralSubpage | undefined {
	const next = pendingSettingsSubpage;
	pendingSettingsSubpage = undefined;
	return next;
}

const GENERAL_PAGES: { kind: GeneralSubpage; label: string; labelEn: string; icon: IconName }[] = [
	{ kind: "general", label: "个人与偏好", labelEn: "General & Language", icon: "pin" },
	{ kind: "brief", label: "每日简报", labelEn: "Daily Brief", icon: "news" },
	{ kind: "focus", label: "专注", labelEn: "Focus", icon: "target" },
	{ kind: "skills", label: "技能", labelEn: "Skills", icon: "wand" },
	{ kind: "automations", label: "定时任务", labelEn: "Automations", icon: "clock" },
	{ kind: "diagnostics", label: "运行诊断", labelEn: "Diagnostics", icon: "sparkles" },
	{ kind: "privacy", label: "隐私与权限", labelEn: "Privacy", icon: "shield" },
	{ kind: "sync", label: "云同步", labelEn: "Cloud Sync", icon: "cloud" },
	{ kind: "backup", label: "数据备份", labelEn: "Backup", icon: "download" },
	{ kind: "about", label: "关于与更新", labelEn: "About & Updates", icon: "refresh" },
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
	const { go, toast } = useShell();
	const locale = useLocale();
	const t = useBi();
	const { draft, set, saved } = useAutosave();
	const updateStatus = useUpdateStatus();
	const cloudAuth = useCloudAuth();
	const cloudSync = useCloudSyncState();
	const [page, setPage] = useState<Page>(() =>
		section === "models" ? { kind: "global" } : { kind: consumePendingSubpage() ?? "general" },
	);
	const prevSection = useRef(section);
	useEffect(() => {
		if (prevSection.current === section) return;
		prevSection.current = section;
		setPage(section === "models" ? { kind: "global" } : { kind: consumePendingSubpage() ?? "general" });
	}, [section]);
	useEffect(() => {
		const onRequest = (kind: GeneralSubpage) => {
			if (section === "settings") {
				pendingSettingsSubpage = undefined;
				setPage({ kind });
			}
		};
		subpageListeners.add(onRequest);
		return () => {
			subpageListeners.delete(onRequest);
		};
	}, [section]);
	const providers = useMemo(() => providerList(draft), [draft, locale]);
	const builtinProviders = useMemo(() => providers.filter((p) => !isCustomProvider(p.id)), [providers]);
	const customProviders = useMemo(() => providers.filter((p) => isCustomProvider(p.id)), [providers]);
	const key = page.kind === "channel" ? `channel:${page.id}` : page.kind;

	const addCustomChannel = () => {
		const created = createCustomChannel(undefined, (draft.customChannels?.length ?? 0) + 1, locale);
		set({ customChannels: [...(draft.customChannels ?? []), created] });
		setPage({ kind: "channel", id: created.id });
	};

	const deleteCustomChannel = (id: string) => {
		const removedName = providerDisplayName(draft, id, undefined, locale);
		const nextCustom = (draft.customChannels ?? []).filter((c) => c.id !== id);
		const nextNames = { ...draft.channelNames };
		delete nextNames[id];
		const nextDraft: Settings = { ...draft, customChannels: nextCustom, channelNames: nextNames };
		const patch: Partial<Settings> = { customChannels: nextCustom, channelNames: nextNames };
		if (draft.provider === id) {
			const fallback = providerList(nextDraft).find((p) => isConfigured(nextDraft, p.id))?.id ?? (locale === "en" ? "openrouter" : "deepseek");
			const fallbackModel = listModels(nextDraft, fallback)[0]?.id ?? (locale === "en" ? "~anthropic/claude-sonnet-latest" : "deepseek-flash");
			patch.provider = fallback;
			patch.modelId = fallbackModel;
		}
		if (draft.fastProvider === id) {
			patch.fastProvider = "";
			patch.fastModelId = "";
		}
		set(patch);
		setPage(nextCustom[0] ? { kind: "channel", id: nextCustom[0].id } : { kind: "global" });
		toast(t(`已删除渠道「${removedName}」`, `Deleted channel "${removedName}"`));
	};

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
						<div className="st-nav-sec">{t("内置渠道", "Built-in Providers")}</div>
						{builtinProviders.map((p) => {
							const label = providerDisplayName(draft, p.id, p.name, locale);
							return nav(
								`channel:${p.id}`,
								label,
								<ProviderIcon id={p.id} name={label} size={18} />,
								() => setPage({ kind: "channel", id: p.id }),
								isConfigured(draft, p.id) ? <span className="st-dot" title={t("已配置", "Configured")} /> : undefined,
							);
						})}
						<div className="st-nav-sec st-nav-sec-row">
							<span>{t("自定义渠道", "Custom Channels")}</span>
							<button type="button" className="st-nav-add" title={t("新增自定义渠道", "Add Custom Channel")} onClick={addCustomChannel}>
								<Icon name="plus" size="s" />
								{t("添加", "Add")}
							</button>
						</div>
						{customProviders.map((p) => {
							const label = providerDisplayName(draft, p.id, p.name, locale);
							return nav(
								`channel:${p.id}`,
								label,
								<ProviderIcon id={p.id} name={label} size={18} />,
								() => setPage({ kind: "channel", id: p.id }),
								isConfigured(draft, p.id) ? <span className="st-dot" title={t("已配置", "Configured")} /> : undefined,
							);
						})}
						{customProviders.length === 0 && (
							<button type="button" className="st-nav-item muted" onClick={addCustomChannel}>
								<Icon name="plus" size="s" />
								<span className="grow ellipsis">{t("新增自定义渠道…", "Add Custom Channel…")}</span>
							</button>
						)}
					</>
				) : (
					<>
						{GENERAL_PAGES.map((p) =>
							nav(
								p.kind,
								t(p.label, p.labelEn),
								<Icon name={p.icon} size="s" />,
								() => setPage({ kind: p.kind }),
								p.kind === "about" && updateStatus?.hasUpdate ? (
									<span className="st-update-badge">{updateStatus.latestTag}</span>
								) : p.kind === "sync" && (cloudAuth || cloudSync?.status === "needs_reauth") ? (
									<span
										className={`st-dot${cloudSync?.status === "error" || cloudSync?.status === "needs_reauth" ? " warn" : ""}`}
										title={cloudAuth ? t("已开启云同步", "Cloud sync connected") : t("需要重新登录", "Needs sign-in")}
									/>
								) : undefined,
							),
						)}
						<div className="st-nav-sec">{t("更多", "More")}</div>
						{LINKS.map((l) => nav(`link:${l.view}`, t(l.label, l.labelEn), <Icon name={l.icon} size="s" />, () => go(l.view), <Icon name="chevr" size="s" className="muted" />))}
					</>
				)}
				<div className="st-saved">{saved ? t("✓ 已自动保存到本机", "✓ Auto-saved locally") : t("保存中…", "Saving…")}</div>
			</aside>
			<div className="st-main" key={key}>
				{page.kind === "global" && <GlobalModel draft={draft} set={set} open={(id) => setPage({ kind: "channel", id })} onAddCustom={addCustomChannel} />}
				{page.kind === "channel" && <Channel id={page.id} draft={draft} set={set} onAddCustom={addCustomChannel} onDeleteCustom={deleteCustomChannel} />}
				{page.kind === "general" && <General draft={draft} set={set} />}
				{page.kind === "brief" && <Brief draft={draft} set={set} />}
				{page.kind === "focus" && <Focus draft={draft} set={set} />}
				{page.kind === "skills" && <Skills />}
				{page.kind === "automations" && <Automations />}
				{page.kind === "diagnostics" && <Diagnostics />}
				{page.kind === "privacy" && <Privacy />}
				{page.kind === "sync" && <CloudSync />}
				{page.kind === "backup" && <Backup />}
				{page.kind === "about" && <About />}
			</div>
		</div>
	);
}
