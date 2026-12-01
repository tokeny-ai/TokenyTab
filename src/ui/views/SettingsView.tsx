// 设置: a sidebar of sections (模型 channels first, like Tokeny's model settings) and one section at a time.
// Changes save automatically.
import type { Api, Model } from "@earendil-works/pi-ai";
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { backupFileName, exportBackup, type ParsedBackup, readBackup, restoreBackup } from "../../shared/backup";
import { pingModel } from "../../shared/ai/complete";
import { CUSTOM_PROVIDER, hasOAuthCredential, hasProviderCredentials, listModels, listProviders } from "../../shared/ai/models";
import { isOAuthProvider, oauthProviderInfo } from "../../shared/ai/oauth";
import { PROVIDER_ORDER, providerMeta } from "../../shared/ai/providerMeta";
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
import { isSearchTemplate, SEARCH_ENGINES, type SearchEngineId } from "../../shared/search";
import { type Settings, saveSettings, type ThinkingLevel } from "../../shared/settings";
import type { Skill } from "../../shared/types";
import { Status } from "../cards/CardFrame";
import { useAsyncAction, usePermission, useSettings, useStoreQuery } from "../hooks";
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
	const [shown, setShown] = useState(false);
	return (
		<div className="st-secret">
			<input className="inp mono" type={shown ? "text" : "password"} value={value} placeholder={placeholder} spellCheck={false} autoComplete="off" onChange={(e) => onChange(e.target.value.trim())} />
			<button type="button" className="ib sm" title={shown ? "隐藏" : "显示"} aria-label={shown ? "隐藏" : "显示"} onClick={() => setShown(!shown)}>
				<Icon name={shown ? "eye-off" : "eye"} size="s" />
			</button>
		</div>
	);
}

function TestButton({ draft, provider, modelId }: { draft: Settings; provider: string; modelId: string }) {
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
				{test.busy ? "测试中…" : "测试连接"}
			</button>
			<Status action={test} label="正在请求模型…" />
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
	const providers = providerList(draft).filter((p) => isConfigured(draft, p.id));
	const value = `${draft.provider}::${draft.provider === CUSTOM_PROVIDER ? draft.custom.modelId : draft.modelId}`;
	const fastValue = draft.fastProvider ? `${draft.fastProvider}::${draft.fastProvider === CUSTOM_PROVIDER ? draft.custom.modelId : draft.fastModelId}` : "";
	return (
		<>
			<PageHead icon={<span className="st-page-ico"><Icon name="sliders" /></span>} title="全局设置" hint="选择对话默认使用的模型。渠道在左侧配置，登录账号或填写 API Key 后它的模型才会出现在这里。" />
			<Section title="默认模型" hint="对话默认使用这个模型；输入框里也可以临时切换。后台轻量任务可单独指定快模型以提速省费。">
				{providers.length === 0 ? (
					<div className="st-empty">
						<Icon name="sparkles" />
						<div>还没有可用的渠道</div>
						<button type="button" className="btn primary sm" onClick={() => open("deepseek")}>
							配置 DeepSeek
						</button>
					</div>
				) : (
					<>
						<Row label="对话模型" hint="渠道 / 模型">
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
									<optgroup key={p.id} label={providerMeta(p.id, p.name).name}>
										{listModels(draft, p.id).map((m) => (
											<option key={m.id} value={`${p.id}::${m.id}`}>
												{m.name}
											</option>
										))}
									</optgroup>
								))}
							</select>
						</Row>
						<Row label="轻量快模型" hint="起标题、简报、历史检索、标签分组与长对话压缩（可选）">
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
								<option value="">跟随默认模型</option>
								{providers.map((p) => (
									<optgroup key={p.id} label={providerMeta(p.id, p.name).name}>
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
					<Row label="连接测试" hint="用默认模型发一句话">
						<TestButton draft={draft} provider={draft.provider} modelId={draft.provider === CUSTOM_PROVIDER ? draft.custom.modelId : draft.modelId} />
					</Row>
				)}
			</Section>
			<Section title="推理" hint="支持思考的模型会先推理再回答；越高越慢、越贵。不支持的模型忽略此项。">
				<Row label="思考强度">
					<div className="choice">
						{THINKING.map((t) => (
							<button key={t.value} type="button" className={draft.thinkingLevel === t.value ? "on" : ""} onClick={() => set({ thinkingLevel: t.value })}>
								{t.label}
							</button>
						))}
					</div>
				</Row>
			</Section>
			<Section title="渠道" hint="点击进入渠道进行一键 OAuth 登录或配置 API Key。">
				<div className="st-chans">
					{providerList(draft).map((p) => {
						const on = isConfigured(draft, p.id);
						const viaOAuth = hasOAuthCredential(draft, p.id);
						return (
							<button key={p.id} type="button" className={`st-chan${on ? " on" : ""}`} onClick={() => open(p.id)}>
								<ProviderIcon id={p.id} size={22} />
								<span className="grow ellipsis">{providerMeta(p.id, p.name).name}</span>
								<span className={`st-state${on ? " on" : ""}`}>{viaOAuth ? "已登录" : on ? "已配置" : "未配置"}</span>
							</button>
						);
					})}
				</div>
			</Section>
		</>
	);
}

function ModelRow({ model, isDefault, canUse, onDefault }: { model: Model<Api>; isDefault: boolean; canUse: boolean; onDefault: () => void }) {
	return (
		<div className={`st-model${isDefault ? " on" : ""}`}>
			<div className="grow">
				<div className="st-model-name">
					<span className="ellipsis">{model.name}</span>
					{model.reasoning && <span className="tag local">推理</span>}
					{model.input.includes("image") && <span className="tag read">视觉</span>}
				</div>
				<div className="meta mono ellipsis">
					{model.id} · 上下文 {ctx(model.contextWindow)}
				</div>
			</div>
			{isDefault ? (
				<span className="tag ok">
					<Icon name="check" size="s" />
					默认
				</span>
			) : (
				<button type="button" className="btn ghost sm st-set-default" disabled={!canUse} title={canUse ? undefined : "先登录账号或填写 API Key"} onClick={onDefault}>
					设为默认
				</button>
			)}
		</div>
	);
}

/** One channel: header with status and key link, credentials, then its models. */
function Channel({ id, draft, set }: { id: string; draft: Settings; set: Patch }) {
	const { toast } = useShell();
	const meta = providerMeta(id);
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
						{models.length} 个模型
					</>
				}
				actions={
					<div className="row">
						<span className={`st-state${on ? " on" : ""}`}>{viaOAuth ? "已登录" : on ? "已配置" : "未配置"}</span>
						{meta.keyUrl && (
							<a className="btn sm" href={meta.keyUrl} target="_blank" rel="noreferrer">
								获取 API Key
								<Icon name="ext" size="s" />
							</a>
						)}
					</div>
				}
			/>

			{custom ? (
				<Section title="连接" hint="任何 OpenAI 兼容的接口：本地 Ollama / LM Studio / vLLM，或第三方中转。">
					<Row label="Base URL" hint="通常以 /v1 结尾">
						<input className="inp mono" value={draft.custom.baseUrl} placeholder="http://localhost:11434/v1" onChange={(e) => set({ custom: { ...draft.custom, baseUrl: e.target.value.trim() } })} />
					</Row>
					<Row label="模型 ID">
						<input className="inp mono" value={draft.custom.modelId} placeholder="qwen3:8b" onChange={(e) => set({ custom: { ...draft.custom, modelId: e.target.value.trim() } })} />
					</Row>
					<Row label="上下文窗口" hint="tokens">
						<input className="inp num" type="number" min={1024} step={1024} value={draft.custom.contextWindow} onChange={(e) => set({ custom: { ...draft.custom, contextWindow: Number(e.target.value) } })} />
					</Row>
					<Row label="API Key" hint="本地模型可留空">
						<SecretInput value={draft.custom.apiKey} placeholder="sk-…" onChange={(apiKey) => set({ custom: { ...draft.custom, apiKey } })} />
					</Row>
					<Row label="视觉能力（图片输入）" hint="中转站多模态模型或本地 VL 模型开启，用于看网页截图与修图">
						<div className="choice">
							<button type="button" className={draft.custom.vision !== false ? "on" : ""} onClick={() => set({ custom: { ...draft.custom, vision: true } })}>
								支持
							</button>
							<button type="button" className={draft.custom.vision === false ? "on" : ""} onClick={() => set({ custom: { ...draft.custom, vision: false } })}>
								纯文本
							</button>
						</div>
					</Row>
					<Row label="推理能力（思考模式）" hint="支持 reasoning_effort 的思考模型可开启">
						<div className="choice">
							<button type="button" className={draft.custom.reasoning ? "on" : ""} onClick={() => set({ custom: { ...draft.custom, reasoning: true } })}>
								支持
							</button>
							<button type="button" className={!draft.custom.reasoning ? "on" : ""} onClick={() => set({ custom: { ...draft.custom, reasoning: false } })}>
								不支持
							</button>
						</div>
					</Row>
					<Row label="连接测试">
						<TestButton draft={draft} provider={id} modelId={draft.custom.modelId} />
					</Row>
					<p className="st-note">
						<Icon name="shield" size="s" />
						Ollama 需允许扩展来源：设置环境变量 OLLAMA_ORIGINS=chrome-extension://* 后重启 Ollama。
					</p>
				</Section>
			) : (
				<Section
					title={oauthInfo ? (oauthInfo.oauthOnly ? "账号登录" : "账号登录与密钥") : "API Key"}
					hint="凭据只保存在本机（chrome.storage.local），请求直接从浏览器发往服务商。"
				>
					{isOAuthProvider(id) && (
						<OAuthLoginBox
							providerId={id}
							draft={draft}
							onAuthorized={(result) => {
								if (result.type === "api_key") {
									set({ apiKeys: { ...draft.apiKeys, [id]: result.apiKey } });
									toast(`已通过 OAuth 获取并保存 ${meta.name} API Key`);
								} else {
									set({ oauth: { ...draft.oauth, [id]: result.credential } });
									toast(`已登录 ${meta.name}`);
								}
							}}
							onLogout={() => {
								const next = { ...draft.oauth };
								delete next[id];
								set({ oauth: next });
								toast(`已退出 ${meta.name} 登录`);
							}}
						/>
					)}
					{!oauthInfo?.oauthOnly && (
						<Row label="密钥" hint={viaOAuth ? "已使用 OAuth 登录，密钥为可选备用" : undefined}>
							<SecretInput value={draft.apiKeys[id] ?? ""} placeholder="粘贴 API Key" onChange={(key) => set({ apiKeys: { ...draft.apiKeys, [id]: key } })} />
						</Row>
					)}
					<Row label="连接测试" hint={on ? `使用 ${testModel}` : oauthInfo?.oauthOnly ? "登录后可测试" : "登录或填写密钥后可测试"}>
						<TestButton draft={draft} provider={id} modelId={testModel} />
					</Row>
				</Section>
			)}

			<Section
				title="模型"
				hint={on ? "设为默认后，对话将使用该模型。" : oauthInfo?.oauthOnly ? "登录账号后即可使用这些模型。" : "登录账号或填写 API Key 后即可使用这些模型。"}
				actions={
					models.length > 8 ? (
						<div className="search st-filter">
							<Icon name="search" size="s" />
							<input value={query} placeholder="筛选模型" onChange={(e) => setQuery(e.target.value)} />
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
					{shown.length === 0 && <div className="st-empty small">{custom ? "填写模型 ID 后出现在这里" : "没有匹配的模型"}</div>}
				</div>
			</Section>
		</>
	);
}

function providerList(draft: Settings): { id: string; name: string }[] {
	const all = listProviders(draft);
	const rank = (id: string) => {
		const i = PROVIDER_ORDER.indexOf(id);
		return i < 0 ? PROVIDER_ORDER.length : i;
	};
	return all.toSorted((a, b) => rank(a.id) - rank(b.id));
}

// ── 通用 ────────────────────────────────────────────────────────────

const lines = (value: string) =>
	value
		.split("\n")
		.map((s) => s.trim())
		.filter(Boolean);

function MemorySection() {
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
			title="AI 长期记忆"
			hint="跨会话记住你的偏好、习惯与背景信息（对话里说「记住…」也会自动存到这里）。你可以随时查看、添加或删除。"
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
						清空全部
					</button>
				) : undefined
			}
		>
			<div className="row" style={{ gap: 8, marginBottom: items.length ? 12 : 0 }}>
				<select className="inp" style={{ width: 108, flex: "none" }} value={category} onChange={(e) => setCategory(e.target.value as MemoryCategory)}>
					{(Object.keys(MEMORY_CATEGORY_LABELS) as MemoryCategory[]).map((k) => (
						<option key={k} value={k}>
							{MEMORY_CATEGORY_LABELS[k]}
						</option>
					))}
				</select>
				<input
					className="inp grow"
					value={draftText}
					placeholder="例如：写周报时优先用简洁要点、回复不要太长"
					onChange={(e) => setDraftText(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === "Enter") {
							e.preventDefault();
							void onAdd();
						}
					}}
				/>
				<button type="button" className="btn sm" disabled={!draftText.trim()} onClick={() => void onAdd()}>
					添加
				</button>
			</div>
			{items.length > 0 && (
				<div className="st-models">
					{items.map((m) => (
						<div key={m.id} className="st-model">
							<div className="grow">
								<div className="st-model-name">
									<span className="tag local">{MEMORY_CATEGORY_LABELS[m.category] ?? "偏好"}</span>
									<span>{m.text}</span>
								</div>
							</div>
							<button
								type="button"
								className="btn ghost sm"
								title="删除这条记忆"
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
	return (
		<>
			<PageHead icon={<span className="st-page-ico"><Icon name="pin" /></span>} title="个人与偏好" hint="让 AI 更了解你：称呼、所在城市、长期记忆和关注的领域。" />
			<Section title="个人">
				<Row label="称呼" hint="问候语与 AI 对你的称呼">
					<input className="inp" value={draft.userName} placeholder="例如：Tokeny" onChange={(e) => set({ userName: e.target.value })} />
				</Row>
				<Row label="所在城市" hint="天气卡片与天气工具">
					<input className="inp" value={draft.city} placeholder="例如：北京" onChange={(e) => set({ city: e.target.value })} />
				</Row>
				<Row label="关注领域" hint="影响简报筛选与建议" stack>
					<textarea className="inp" rows={2} value={draft.interests} onChange={(e) => set({ interests: e.target.value })} />
				</Row>
			</Section>
			<MemorySection />
			<Section title="搜索" hint="输入框的「搜索」模式、Shift+Enter 和下拉里的「用 … 搜索」都使用这个搜索引擎。">
				<Row label="默认搜索引擎">
					<select className="inp" value={draft.searchEngine} onChange={(e) => set({ searchEngine: e.target.value as SearchEngineId })}>
						{SEARCH_ENGINES.map((e) => (
							<option key={e.id} value={e.id}>
								{e.name}
							</option>
						))}
						<option value="custom">自定义…</option>
					</select>
				</Row>
				{draft.searchEngine === "custom" && (
					<Row
						label="搜索网址"
						hint={
							!draft.customSearchUrl.trim() || isSearchTemplate(draft.customSearchUrl) ? (
								"用 %s 代表搜索词"
							) : (
								<span className="st-bad">需要以 http(s):// 开头并包含 %s；填好前使用 Google</span>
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
			<Section title="表单资料" hint="AI 替你填写网页表单时使用。只有在填表时 AI 主动调用「读取表单资料」才会读到，提交前总会先请你确认。">
				<Row label="资料" hint="每行一项，写法随意" stack>
					<textarea
						className="inp"
						rows={6}
						value={draft.formProfile}
						placeholder={"姓名：张三\n邮箱：zhangsan@example.com\n电话：138 0000 0000\n地址：北京市海淀区…\n公司：…　职位：…"}
						onChange={(e) => set({ formProfile: e.target.value })}
					/>
				</Row>
			</Section>
		</>
	);
}

function Brief({ draft, set }: { draft: Settings; set: Patch }) {
	return (
		<>
			<PageHead icon={<span className="st-page-ico"><Icon name="news" /></span>} title="每日简报" hint="按设定时间读取订阅源，按你的关注领域挑出最值得读的 5 条。" />
			<Section title="生成">
				<Row label="生成时间" hint="每天几点（0–23）">
					<input className="inp num" type="number" min={0} max={23} value={draft.briefHour} onChange={(e) => set({ briefHour: Number(e.target.value) })} />
				</Row>
				<Row label="订阅源" hint="RSS / Atom，每行一个" stack>
					<textarea className="inp mono" rows={6} value={draft.feeds.join("\n")} onChange={(e) => set({ feeds: lines(e.target.value) })} />
				</Row>
			</Section>
		</>
	);
}

function Focus({ draft, set }: { draft: Settings; set: Patch }) {
	return (
		<>
			<PageHead icon={<span className="st-page-ico"><Icon name="target" /></span>} title="专注" hint="专注期间打开分心网站时，会收到温和的提醒。" />
			<Section title="分心网站">
				<Row label="域名列表" hint="每行一个，子域名同样生效" stack>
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
	const [folder, setFolder] = useState<FolderStatus>();
	const action = useAsyncAction();
	useEffect(() => void getFolderStatus().then(setFolder), []);
	const access = folder ? (folder.writable ? "可读写" : folder.readable ? "只读：生成的文件保存前会请你授权" : "需重新授权") : undefined;
	return (
		<>
			<PageHead icon={<span className="st-page-ico"><Icon name="shield" /></span>} title="隐私与权限" hint="数据全部保存在本机。只有你发起的 AI 请求，会把完成任务所需的片段发给你配置的模型服务商。" />
			<Section title="浏览器权限" hint="按需授权，随时可以撤销。">
				<PermissionRow permission="history" label="浏览历史" hint="工作现场推荐、找回浏览记忆、周报" />
				<PermissionRow permission="bookmarks" label="书签" hint="在对话中搜索书签" />
			</Section>
			<Section title="本地文件夹" hint="AI 只能访问你选的这一个文件夹：搜索和读取其中的文本文件；AI 生成的文件会存进这里（同名文件不会被覆盖）。">
				<Row label="文件夹" hint={folder ? `${folder.name} · ${access}` : "还没有选择；不选也能生成文件，在对话里下载"}>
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
								授权读写
							</button>
						)}
						<button type="button" className="btn sm" onClick={() => action.run(async () => setFolder(await pickFolder()))}>
							<Icon name="folder" size="s" />
							{folder ? "更换" : "选择文件夹"}
						</button>
					</div>
				</Row>
				<Status action={action} />
			</Section>
		</>
	);
}

// ── 数据备份 ────────────────────────────────────────────────────────

const STORE_LABELS: [key: string, label: string][] = [
	["conversations", "对话"],
	["notes", "笔记"],
	["tasks", "任务"],
	["workspaces", "工作区"],
	["briefs", "简报"],
	["board", "首页卡片"],
	["siteTools", "自建网站工具"],
	["skills", "技能"],
	["focusSessions", "专注记录"],
	["widgets", "小组件"],
	["files", "图片文件"],
];

const countsText = (counts: Record<string, number>) =>
	STORE_LABELS.filter(([k]) => counts[k])
		.map(([k, label]) => `${label} ${counts[k]}`)
		.join(" · ") || "没有记录";

const fileSize = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

function Backup() {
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
			setExported(`已导出 ${name}（${fileSize(zip.size)}）：${countsText(manifest.counts)}`);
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
				title="数据备份"
				hint="TokenyTab 的数据只保存在这个浏览器里。导出成一个 zip 包留作备份，换电脑、重装浏览器或误删后可以从它恢复。"
			/>
			<Section title="导出" hint="包含对话、笔记、任务、工作区、简报、技能、首页卡片与导航网站、自建网站工具、设置和外观（含自定义壁纸）。">
				<Row label="包含 API Key" hint={secrets ? "备份文件没有加密：请妥善保管，不要发给别人" : "恢复时保留那台电脑上已有的 API Key"}>
					<button type="button" role="switch" aria-checked={secrets} aria-label="包含 API Key" className={`switch${secrets ? " on" : ""}`} onClick={() => setSecrets(!secrets)} />
				</Row>
				<Row label="导出备份" hint={exported ?? "生成 zip 包并下载"}>
					<button type="button" className="btn sm" disabled={exporting.busy} onClick={download}>
						<Icon name="download" size="s" />
						{exporting.busy ? "导出中…" : "导出 zip"}
					</button>
				</Row>
				<Status action={exporting} label="正在打包…" />
			</Section>
			<Section title="恢复" hint="用备份里的数据替换当前的全部数据。本地文件夹授权和浏览器权限不在备份里，恢复后保持不变。">
				<Row label="备份文件" hint="选择之前导出的 tokenytab-backup-….zip，确认后才会恢复">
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
						选择文件
					</button>
				</Row>
				{pending && m && (
					<div className="st-restore">
						<div className="st-restore-head">
							<Icon name="file" size="s" />
							<b className="grow ellipsis">{pending.name}</b>
						</div>
						<div className="meta">
							导出于 {new Date(m.exportedAt).toLocaleString("zh-CN", { dateStyle: "medium", timeStyle: "short" })} · TokenyTab {m.appVersion} · {m.secrets ? "包含 API Key" : "不含 API Key"}
						</div>
						<div className="st-restore-counts">{countsText(m.counts)}</div>
						<p className="st-note">
							<Icon name="shield" size="s" />
							恢复后，当前所有的对话、笔记、任务、设置等都会被这个备份替换，无法撤销。需要的话，先在上面导出一份当前数据。
						</p>
						<div className="row st-restore-acts">
							<button type="button" className="btn sm ghost" disabled={restoring.busy} onClick={() => setPending(undefined)}>
								取消
							</button>
							<button type="button" className="btn sm danger" disabled={restoring.busy} onClick={() => restore(pending.backup)}>
								{restoring.busy ? "恢复中…" : "替换为备份数据"}
							</button>
						</div>
					</div>
				)}
				<Status action={restoring} label="正在读取备份…" />
			</Section>
		</>
	);
}

function SkillEditor({ skill }: { skill: Skill }) {
	const [draft, setDraft] = useState(skill);
	useEffect(() => setDraft(skill), [skill]);
	const dirty = JSON.stringify(draft) !== JSON.stringify(skill);
	return (
		<div className="st-skill">
			<div className="row">
				<span className="skill-slash">/</span>
				<input className="inp st-skill-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value.replace(/\s/g, "") })} />
				<input className="inp grow" value={draft.description} placeholder="一句话描述" onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
			</div>
			<textarea className="inp" rows={3} value={draft.instruction} onChange={(e) => setDraft({ ...draft, instruction: e.target.value })} />
			<div className="row">
				<span className="grow" />
				<button type="button" className="btn ghost sm danger-text" onClick={() => confirm(`删除技能 /${skill.name}？`) && remove("skills", skill.id)}>
					删除
				</button>
				<button type="button" className="btn sm" disabled={!dirty || !draft.name} onClick={() => put("skills", draft)}>
					保存
				</button>
			</div>
		</div>
	);
}

function Skills() {
	const skills = useStoreQuery(["skills"], listSkills, []);
	return (
		<>
			<PageHead
				icon={<span className="st-page-ico"><Icon name="wand" /></span>}
				title="技能"
				hint="在输入框输入 /技能名 + 内容即可调用。技能是一段交给 AI 的指令，它可以使用全部工具。"
				actions={
					<button
						type="button"
						className="btn primary sm"
						onClick={() =>
							put("skills", {
								id: newId(),
								name: `技能${skills.length + 1}`,
								description: "",
								instruction: "描述 AI 要执行的步骤，可以点名要用的工具，如 search_history、read_tabs、list_tasks。",
							})
						}
					>
						<Icon name="plus" size="s" />
						新技能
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

const AUTOMATION_TEMPLATES: { name: string; schedule: AutomationSchedule; hour: number; minute: number; weekday?: number; prompt: string }[] = [
	{
		name: "每日科技速递",
		schedule: "daily",
		hour: 8,
		minute: 30,
		prompt: "结合我的关注领域，调用 GitHub 热门或科技资讯工具获取今日最值得关注的 5 条 AI 与工程动态，按「一句话总览 + 5 条精选（含链接与看点）」输出 Markdown。",
	},
	{
		name: "每周五自动周报",
		schedule: "weekly",
		hour: 17,
		minute: 0,
		weekday: 5,
		prompt: "按周报技能执行：查看近 7 天工作相关浏览记录、已完成任务与知识库收藏，输出「本周完成 / 进行中 / 下周计划 / 风险」周报草稿。",
	},
];

const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

function Automations() {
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
				title="定时任务"
				hint="让 AI 按计划在后台自主运行（安全模式：不会自动提交表单或执行不可撤销操作），完成后自动存入对话与知识库并通知你。"
			/>
			<Section title="新建定时任务" hint="也可以在对话里直接让 AI 帮你创建（如「每周五 17:00 自动写周报」）。">
				<div className="row" style={{ gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
					{AUTOMATION_TEMPLATES.map((tpl) => (
						<button
							key={tpl.name}
							type="button"
							className="btn ghost sm"
							onClick={() => {
								setName(tpl.name);
								setPrompt(tpl.prompt);
								setSchedule(tpl.schedule);
								setHour(tpl.hour);
								setMinute(tpl.minute);
								if (tpl.weekday !== undefined) setWeekday(tpl.weekday);
							}}
						>
							<Icon name="plus" size="s" />
							模板：{tpl.name}
						</button>
					))}
				</div>
				<Row label="任务名称">
					<input className="inp" value={name} placeholder="例如：每日科技速递" onChange={(e) => setName(e.target.value)} />
				</Row>
				<Row label="执行周期">
					<div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
						<select className="inp" style={{ width: 110 }} value={schedule} onChange={(e) => setSchedule(e.target.value as AutomationSchedule)}>
							<option value="daily">每天</option>
							<option value="weekly">每周</option>
							<option value="interval">每隔几小时</option>
						</select>
						{schedule === "weekly" && (
							<select className="inp" style={{ width: 88 }} value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>
								{WEEKDAYS.map((w, i) => (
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
				<Row label="AI 指令" hint="到点时自动交给 AI 执行" stack>
					<textarea className="inp" rows={3} value={prompt} placeholder="描述要 AI 自动完成的工作…" onChange={(e) => setPrompt(e.target.value)} />
				</Row>
				<div className="row" style={{ justifyContent: "flex-end", marginTop: 8 }}>
					<button type="button" className="btn primary sm" disabled={!name.trim() || !prompt.trim()} onClick={() => void addRule()}>
						<Icon name="plus" size="s" />
						添加定时任务
					</button>
				</div>
			</Section>
			<Section title={`已配置任务（${rules.length}）`} hint="开启后每分钟自动检查到点任务；也可点击「立即运行」马上测试。">
				{rules.length === 0 ? (
					<div className="st-empty small">还没有定时任务，点击上方模板快速创建一个。</div>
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
											{r.lastStatus === "ok" && <span className="tag ok">上次成功</span>}
											{r.lastStatus === "error" && <span className="tag">上次失败</span>}
										</div>
										<div className="meta ellipsis" title={r.prompt}>
											{r.prompt}
										</div>
										{r.lastRunAt && (
											<div className="meta" style={{ marginTop: 2 }}>
												最近运行：{new Date(r.lastRunAt).toLocaleString("zh-CN", { dateStyle: "short", timeStyle: "short" })}
												{r.lastError ? ` · 错误：${r.lastError}` : r.lastSummary ? ` · ${r.lastSummary.slice(0, 60)}` : ""}
											</div>
										)}
									</div>
									<div className="row" style={{ gap: 6, flexShrink: 0 }}>
										<button type="button" className="btn sm" disabled={busy} onClick={() => void runNow(r.id)}>
											<Icon name="play" size="s" />
											{busy ? "运行中…" : "立即运行"}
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
											title="删除任务"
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
	const [summary, setSummary] = useState<TelemetrySummary>();
	const reload = () => void loadTelemetry().then((d) => setSummary(summarizeTelemetry(d)));
	useEffect(() => {
		reload();
	}, []);

	return (
		<>
			<PageHead
				icon={<span className="st-page-ico"><Icon name="sparkles" /></span>}
				title="运行诊断"
				hint="全部统计仅保存在本机，帮助你掌握 Token 消耗、缓存命中率、响应耗时与工具健康度。"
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
							清空统计
						</button>
					) : undefined
				}
			/>
			<Section title="Token 与成本概览">
				{!summary || summary.totalTurns === 0 ? (
					<div className="st-empty small">还没有记录到对话统计，发起几次对话后这里会自动更新。</div>
				) : (
					<>
						<Row label="今日用量" hint={`${summary.todayTurns} 轮模型请求`}>
							<span className="mono">
								{fmtTokens(summary.todayTokens)} tokens · {fmtCost(summary.todayCost)}
							</span>
						</Row>
						<Row label="累计用量" hint={`${summary.totalTurns} 轮模型请求 · 输入 ${fmtTokens(summary.totalInput)} / 输出 ${fmtTokens(summary.totalOutput)}`}>
							<span className="mono">
								{fmtTokens(summary.totalTokens)} tokens · {fmtCost(summary.totalCost)}
							</span>
						</Row>
						<Row label="Prompt Cache 命中率" hint={`累计命中缓存 ${fmtTokens(summary.totalCacheRead)} tokens`}>
							<span className="mono">{`${Math.round(summary.cacheHitRate * 100)}%`}</span>
						</Row>
						<Row label="平均单轮耗时" hint="近 120 轮请求均值">
							<span className="mono">{summary.avgDurationMs > 0 ? fmtDur(summary.avgDurationMs) : "—"}</span>
						</Row>
					</>
				)}
			</Section>
			{summary && summary.byModel.length > 0 && (
				<Section title="模型分布" hint="最近 120 轮请求的模型 Token 占比。">
					<div className="st-models">
						{summary.byModel.map((m) => (
							<div key={m.key} className="st-model">
								<div className="grow">
									<div className="st-model-name mono">{m.key}</div>
									<div className="meta">{m.turns} 轮</div>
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
				<Section title="工具健康度排行" hint="按调用次数排序，方便识别慢工具或高失败率工具。">
					<div className="st-models">
						{summary.topTools.map((t) => (
							<div key={t.name} className="st-model">
								<div className="grow">
									<div className="st-model-name">
										<span>{describeToolCall(t.name, {})}</span>
										<span className={`tag ${t.errors === 0 ? "ok" : "local"}`}>成功率 {Math.round(t.successRate * 100)}%</span>
									</div>
									<div className="meta mono ellipsis">
										{t.name} · {t.calls} 次{t.errors ? `（失败 ${t.errors} 次）` : ""} · 均耗时 {fmtDur(t.avgMs)}
										{t.lastError ? ` · 最近报错：${t.lastError}` : ""}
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

const GENERAL_PAGES: { kind: Exclude<Page["kind"], "global" | "channel">; label: string; icon: IconName }[] = [
	{ kind: "general", label: "个人与偏好", icon: "pin" },
	{ kind: "brief", label: "每日简报", icon: "news" },
	{ kind: "focus", label: "专注", icon: "target" },
	{ kind: "skills", label: "技能", icon: "wand" },
	{ kind: "automations", label: "定时任务", icon: "clock" },
	{ kind: "diagnostics", label: "运行诊断", icon: "sparkles" },
	{ kind: "privacy", label: "隐私与权限", icon: "shield" },
	{ kind: "backup", label: "数据备份", icon: "download" },
];

const LINKS: { view: "tools" | "appearance" | "customize"; label: string; icon: IconName }[] = [
	{ view: "tools", label: "网站工具", icon: "zap" },
	{ view: "appearance", label: "外观", icon: "sliders" },
	{ view: "customize", label: "定制首页", icon: "layout" },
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
	const { draft, set, saved } = useAutosave();
	const [page, setPage] = useState<Page>(section === "models" ? { kind: "global" } : { kind: "general" });
	useEffect(() => setPage(section === "models" ? { kind: "global" } : { kind: "general" }), [section]);
	const providers = useMemo(() => providerList(draft), [draft]);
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
						{nav("global", "全局设置", <Icon name="sliders" size="s" />, () => setPage({ kind: "global" }))}
						<div className="st-nav-sec">渠道</div>
						{providers.map((p) =>
							nav(
								`channel:${p.id}`,
								providerMeta(p.id, p.name).name,
								<ProviderIcon id={p.id} size={18} />,
								() => setPage({ kind: "channel", id: p.id }),
								isConfigured(draft, p.id) ? <span className="st-dot" title="已配置" /> : undefined,
							),
						)}
					</>
				) : (
					<>
						{GENERAL_PAGES.map((p) => nav(p.kind, p.label, <Icon name={p.icon} size="s" />, () => setPage({ kind: p.kind })))}
						<div className="st-nav-sec">更多</div>
						{LINKS.map((l) => nav(`link:${l.view}`, l.label, <Icon name={l.icon} size="s" />, () => go(l.view), <Icon name="chevr" size="s" className="muted" />))}
					</>
				)}
				<div className="st-saved">{saved ? "✓ 已自动保存到本机" : "保存中…"}</div>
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
