// Browser-native OAuth engine & chrome.storage-backed CredentialStore for TokenyTab.
// Supports 5 zero-Node OAuth flows inside MV3 Chrome Extensions:
//   1. openrouter     — OAuth PKCE (captures callback URL via chrome.tabs.onUpdated → permanent API key)
//   2. xai            — RFC 8628 Device Code (SuperGrok / X Premium subscription, auto-refresh)
//   3. github-copilot — GitHub Device Code + Copilot token & model catalog sync (auto-refresh)
//   4. openai-codex   — OpenAI Codex Device Code (ChatGPT Plus / Pro subscription, auto-refresh)
//   5. kimi-coding    — RFC 8628 Device Code (Kimi Code subscription, auto-refresh)
import type { AuthOperationOptions, Credential, CredentialInfo, CredentialStore, OAuthAuth, OAuthCredential } from "@earendil-works/pi-ai";
import { installOAuthHeaderRules } from "../imageReferers";
import { loadSettings, type Settings, saveSettings } from "../settings";

export type OAuthProviderId = "openrouter" | "xai" | "github-copilot" | "openai-codex" | "kimi-coding";

export interface OAuthProviderInfo {
	id: OAuthProviderId;
	kind: "pkce" | "device";
	/** Button label for starting OAuth login. */
	loginLabel: string;
	loginLabelEn: string;
	/** Short badge shown beside the button. */
	badge: string;
	badgeEn: string;
	/** One-line explanation shown in Settings / Onboarding. */
	description: string;
	descriptionEn: string;
	/** True when the provider only supports OAuth (hide manual API key input). */
	oauthOnly?: boolean;
	/** True when the provider accepts an optional enterprise domain (GitHub Enterprise). */
	supportsEnterprise?: boolean;
}

export const OAUTH_PROVIDERS: Record<OAuthProviderId, OAuthProviderInfo> = {
	openrouter: {
		id: "openrouter",
		kind: "pkce",
		loginLabel: "用 OpenRouter 一键登录",
		loginLabelEn: "Sign in with OpenRouter",
		badge: "OAuth PKCE",
		badgeEn: "OAuth PKCE",
		description: "在浏览器中授权后自动生成并保存永久 API Key，无需手动复制。",
		descriptionEn: "Authorize in your browser to automatically generate and save a permanent API key.",
	},
	xai: {
		id: "xai",
		kind: "device",
		loginLabel: "用 SuperGrok / X Premium 登录",
		loginLabelEn: "Sign in with SuperGrok / X",
		badge: "设备码 OAuth",
		badgeEn: "Device OAuth",
		description: "使用 SuperGrok 或 X Premium 订阅账号一键授权，Token 过期前自动续期。",
		descriptionEn: "Sign in with your SuperGrok or X Premium subscription. Tokens refresh automatically.",
	},
	"github-copilot": {
		id: "github-copilot",
		kind: "device",
		loginLabel: "用 GitHub Copilot 登录",
		loginLabelEn: "Sign in with GitHub Copilot",
		badge: "设备码 OAuth",
		badgeEn: "Device OAuth",
		description: "使用 GitHub Copilot 订阅账号授权，自动同步账号下可用的 Claude / GPT / Gemini 模型。",
		descriptionEn: "Use your GitHub Copilot subscription and auto-sync available Claude, GPT, and Gemini models.",
		supportsEnterprise: true,
	},
	"openai-codex": {
		id: "openai-codex",
		kind: "device",
		loginLabel: "用 ChatGPT Plus / Pro 登录",
		loginLabelEn: "Sign in with ChatGPT Plus / Pro",
		badge: "设备码 OAuth",
		badgeEn: "Device OAuth",
		description: "使用 ChatGPT 订阅账号授权（Codex 设备码流），无需单独购买 API 额度，自动续期。",
		descriptionEn: "Use your ChatGPT subscription via Codex Device OAuth — no separate API credits needed.",
		oauthOnly: true,
	},
	"kimi-coding": {
		id: "kimi-coding",
		kind: "device",
		loginLabel: "用 Kimi Code 登录",
		loginLabelEn: "Sign in with Kimi Code",
		badge: "设备码 OAuth",
		badgeEn: "Device OAuth",
		description: "使用 Kimi 会员 / Code 订阅账号授权，打开授权页点确认即可，自动续期。",
		descriptionEn: "Sign in with your Kimi membership or Kimi Code subscription. Auto-refreshes tokens.",
	},
};

export function isOAuthProvider(providerId: string): providerId is OAuthProviderId {
	return Object.hasOwn(OAUTH_PROVIDERS, providerId);
}

export function oauthProviderInfo(providerId: string): OAuthProviderInfo | undefined {
	return isOAuthProvider(providerId) ? OAUTH_PROVIDERS[providerId] : undefined;
}

export type OAuthStep =
	| { phase: "starting"; message: string }
	| { phase: "device_code"; userCode: string; verificationUri: string; autoFilled: boolean; copied: boolean; expiresAt: number; message: string }
	| { phase: "browser_redirect"; authUrl: string; callbackUrl: string; message: string }
	| { phase: "exchanging"; message: string };

export type OAuthLoginResult =
	| { type: "api_key"; apiKey: string }
	| { type: "oauth"; credential: OAuthCredential };

// ── shared utilities ────────────────────────────────────────────────

const REFRESH_SKEW_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 30_000;

function base64Url(bytes: Uint8Array): string {
	let bin = "";
	for (const b of bytes) bin += String.fromCharCode(b);
	return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function generatePKCE(): Promise<{ verifier: string; challenge: string }> {
	const raw = new Uint8Array(32);
	crypto.getRandomValues(raw);
	const verifier = base64Url(raw);
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
	return { verifier, challenge: base64Url(new Uint8Array(digest)) };
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
	if (signal?.aborted) return Promise.reject(new Error("已取消登录"));
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => {
			signal?.removeEventListener("abort", onAbort);
			resolve();
		}, ms);
		const onAbort = () => {
			clearTimeout(timer);
			reject(new Error("已取消登录"));
		};
		signal?.addEventListener("abort", onAbort, { once: true });
	});
}

function timeoutSignal(signal?: AbortSignal, ms = REQUEST_TIMEOUT_MS): AbortSignal {
	const timeout = AbortSignal.timeout(ms);
	return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

function trustedHttpsUrl(raw: unknown): string | undefined {
	if (typeof raw !== "string" || !raw.trim()) return undefined;
	try {
		const url = new URL(raw.trim());
		return url.protocol === "https:" ? url.href : undefined;
	} catch {
		return undefined;
	}
}

async function copyBestEffort(text: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		return false;
	}
}

async function openAuthTab(url: string): Promise<{ tabId?: number; openerTabId?: number; close: () => void }> {
	let openerTabId: number | undefined;
	let tabId: number | undefined;
	try {
		if (typeof chrome !== "undefined" && chrome.tabs?.create) {
			const [active] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
			openerTabId = active?.id;
			const created = await chrome.tabs.create({ url, active: true });
			tabId = created.id;
		} else {
			window.open(url, "_blank", "noopener,noreferrer");
		}
	} catch {
		window.open(url, "_blank", "noopener,noreferrer");
	}
	return {
		tabId,
		openerTabId,
		close: () => {
			if (tabId !== undefined && typeof chrome !== "undefined" && chrome.tabs?.remove) {
				void chrome.tabs.remove(tabId).catch(() => {});
				tabId = undefined;
			}
			if (openerTabId !== undefined && typeof chrome !== "undefined" && chrome.tabs?.update) {
				void chrome.tabs.update(openerTabId, { active: true }).catch(() => {});
			}
		},
	};
}

async function readJsonSafe(response: Response): Promise<Record<string, unknown>> {
	try {
		const parsed: unknown = await response.json();
		return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
	} catch {
		return {};
	}
}

function errorMessageOf(body: Record<string, unknown>, fallback: string): string {
	const details = body.error_details && typeof body.error_details === "object" ? (body.error_details as Record<string, unknown>) : undefined;
	const detailMsg = typeof details?.message === "string" ? details.message : undefined;
	const err = body.error;
	const desc = typeof body.error_description === "string" ? body.error_description : typeof body.message === "string" ? body.message : undefined;
	const code = typeof err === "string" ? err : err && typeof err === "object" && "message" in err && typeof (err as { message: unknown }).message === "string" ? (err as { message: string }).message : undefined;
	const parts = [detailMsg, code, desc].filter((x): x is string => !!x);
	return parts.length ? [...new Set(parts)].join(" — ") : fallback;
}

type PollOutcome<T> = { status: "complete"; value: T } | { status: "pending" } | { status: "slow_down"; intervalSeconds?: number } | { status: "failed"; message: string };

async function pollDeviceFlow<T>(opts: {
	intervalSeconds?: number;
	expiresInSeconds: number;
	waitBeforeFirstPoll?: boolean;
	signal?: AbortSignal;
	poll: () => Promise<PollOutcome<T>>;
}): Promise<T> {
	let intervalMs = Math.max(1, opts.intervalSeconds ?? 5) * 1000;
	const deadline = Date.now() + opts.expiresInSeconds * 1000;
	if (opts.waitBeforeFirstPoll) await abortableSleep(intervalMs, opts.signal);
	while (Date.now() < deadline) {
		if (opts.signal?.aborted) throw new Error("已取消登录");
		const result = await opts.poll();
		if (result.status === "complete") return result.value;
		if (result.status === "failed") throw new Error(result.message);
		if (result.status === "slow_down") {
			intervalMs = result.intervalSeconds ? Math.max(intervalMs + 2000, result.intervalSeconds * 1000) : intervalMs + 5000;
		}
		await abortableSleep(Math.min(intervalMs, Math.max(500, deadline - Date.now())), opts.signal);
	}
	throw new Error("设备授权超时，请重新点击登录");
}

// ── 1. OpenRouter (OAuth PKCE → permanent API key) ──────────────────

const OPENROUTER_AUTHORIZE_URL = "https://openrouter.ai/auth";
const OPENROUTER_TOKEN_URL = "https://openrouter.ai/api/v1/auth/keys";
const OPENROUTER_CALLBACK_BASE = "http://localhost/tokenytab-oauth/openrouter";

export function parseOpenRouterCode(input: string): string | undefined {
	const value = input.trim();
	if (!value) return undefined;
	try {
		return new URL(value).searchParams.get("code") ?? undefined;
	} catch {
		// not a full URL
	}
	if (value.includes("code=")) return new URLSearchParams(value).get("code") ?? undefined;
	return value;
}

async function exchangeOpenRouterCode(code: string, verifier: string, signal?: AbortSignal): Promise<string> {
	const res = await fetch(OPENROUTER_TOKEN_URL, {
		method: "POST",
		headers: { Accept: "application/json", "Content-Type": "application/json" },
		body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }),
		signal: timeoutSignal(signal),
	});
	const body = await readJsonSafe(res);
	if (!res.ok) throw new Error(`OpenRouter 换取密钥失败（HTTP ${res.status}）：${errorMessageOf(body, res.statusText)}`);
	if (typeof body.key !== "string" || !body.key) throw new Error("OpenRouter 响应未包含 API Key");
	return body.key;
}

async function loginOpenRouter(opts: {
	onStep: (step: OAuthStep) => void;
	signal?: AbortSignal;
	manualInput?: Promise<string>;
}): Promise<OAuthLoginResult> {
	opts.onStep({ phase: "starting", message: "正在准备 OpenRouter OAuth 授权…" });
	const { verifier, challenge } = await generatePKCE();
	const nonce = crypto.randomUUID();
	const callbackUrl = `${OPENROUTER_CALLBACK_BASE}/${nonce}`;
	const authUrl = `${OPENROUTER_AUTHORIZE_URL}?${new URLSearchParams({
		callback_url: callbackUrl,
		code_challenge: challenge,
		code_challenge_method: "S256",
	}).toString()}`;

	opts.onStep({
		phase: "browser_redirect",
		authUrl,
		callbackUrl,
		message: "请在新打开的 OpenRouter 页面中点击确认授权，授权后会自动返回并保存密钥。",
	});

	const tab = await openAuthTab(authUrl);
	let code: string | undefined;
	try {
		const tabPromise = new Promise<string>((resolve, reject) => {
			if (typeof chrome === "undefined" || !chrome.tabs?.onUpdated) {
				reject(new Error("无法自动监听授权回调，请手动粘贴回调地址"));
				return;
			}
			const cleanup = () => {
				chrome.tabs.onUpdated.removeListener(onUpdated);
				chrome.tabs.onRemoved.removeListener(onRemoved);
				opts.signal?.removeEventListener("abort", onAbort);
			};
			const onAbort = () => {
				cleanup();
				reject(new Error("已取消登录"));
			};
			const onUpdated = (id: number, changeInfo: { url?: string }, info: chrome.tabs.Tab) => {
				const url = changeInfo.url ?? info.url;
				if (!url || !url.startsWith(callbackUrl)) return;
				if (tab.tabId !== undefined && id !== tab.tabId) return;
				const parsed = parseOpenRouterCode(url);
				cleanup();
				if (parsed) resolve(parsed);
				else reject(new Error("OpenRouter 回调地址中缺少授权码"));
			};
			const onRemoved = (id: number) => {
				if (tab.tabId !== undefined && id === tab.tabId) {
					cleanup();
					reject(new Error("授权标签页已关闭，未完成登录"));
				}
			};
			chrome.tabs.onUpdated.addListener(onUpdated);
			chrome.tabs.onRemoved.addListener(onRemoved);
			opts.signal?.addEventListener("abort", onAbort, { once: true });
		});

		const manualPromise = opts.manualInput?.then((raw) => {
			const parsed = parseOpenRouterCode(raw);
			if (!parsed) throw new Error("未能从输入中解析出授权码");
			return parsed;
		});

		code = manualPromise ? await Promise.race([tabPromise, manualPromise]) : await tabPromise;
	} finally {
		tab.close();
	}

	opts.onStep({ phase: "exchanging", message: "正在向 OpenRouter 换取永久 API Key…" });
	const apiKey = await exchangeOpenRouterCode(code, verifier, opts.signal);
	return { type: "api_key", apiKey };
}

// ── 2. xAI (SuperGrok / X Premium Device Code) ──────────────────────

const XAI_CLIENT_ID = "b1a00492-073a-47ea-816f-4c329264a828";
const XAI_SCOPE = "openid profile email offline_access grok-cli:access api:access";
const XAI_DEVICE_CODE_URL = "https://auth.x.ai/oauth2/device/code";
const XAI_TOKEN_URL = "https://auth.x.ai/oauth2/token";

function parseXaiToken(body: Record<string, unknown>, prevRefresh?: string): OAuthCredential {
	const access = typeof body.access_token === "string" ? body.access_token : "";
	const refresh = typeof body.refresh_token === "string" && body.refresh_token ? body.refresh_token : (prevRefresh ?? "");
	if (!access || !refresh) throw new Error("xAI OAuth 响应缺少令牌字段");
	const expiresIn = typeof body.expires_in === "number" && body.expires_in > 0 ? body.expires_in : 3600;
	return {
		type: "oauth",
		access,
		refresh,
		expires: Date.now() + expiresIn * 1000 - REFRESH_SKEW_MS,
	};
}

async function refreshXaiCredential(cred: OAuthCredential, signal?: AbortSignal): Promise<OAuthCredential> {
	const res = await fetch(XAI_TOKEN_URL, {
		method: "POST",
		headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({ grant_type: "refresh_token", client_id: XAI_CLIENT_ID, refresh_token: cred.refresh }),
		signal: timeoutSignal(signal),
	});
	const body = await readJsonSafe(res);
	if (!res.ok) throw new Error(`xAI 令牌续期失败（HTTP ${res.status}）：${errorMessageOf(body, res.statusText)}`);
	return parseXaiToken(body, cred.refresh);
}

async function loginXai(opts: { onStep: (step: OAuthStep) => void; signal?: AbortSignal }): Promise<OAuthLoginResult> {
	opts.onStep({ phase: "starting", message: "正在向 xAI 请求设备授权码…" });
	const res = await fetch(XAI_DEVICE_CODE_URL, {
		method: "POST",
		headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({ client_id: XAI_CLIENT_ID, scope: XAI_SCOPE, referrer: "pi" }),
		signal: timeoutSignal(opts.signal),
	});
	const body = await readJsonSafe(res);
	if (!res.ok) throw new Error(`xAI 获取设备码失败（HTTP ${res.status}）：${errorMessageOf(body, res.statusText)}`);
	const deviceCode = typeof body.device_code === "string" ? body.device_code : "";
	const userCode = typeof body.user_code === "string" ? body.user_code : "";
	const uriComplete = trustedHttpsUrl(body.verification_uri_complete);
	const uriBase = trustedHttpsUrl(body.verification_uri);
	const verificationUri = uriComplete ?? uriBase;
	const expiresIn = typeof body.expires_in === "number" && body.expires_in > 0 ? body.expires_in : 600;
	const interval = typeof body.interval === "number" && body.interval > 0 ? body.interval : 5;
	if (!deviceCode || !userCode || !verificationUri) throw new Error("xAI 返回的设备授权数据不完整");

	const copied = await copyBestEffort(userCode);
	opts.onStep({
		phase: "device_code",
		userCode,
		verificationUri,
		autoFilled: !!uriComplete,
		copied,
		expiresAt: Date.now() + expiresIn * 1000,
		message: uriComplete ? "请在新打开的 xAI 页面确认授权，确认后将自动完成登录。" : "请在 xAI 页面粘贴验证码并确认授权。",
	});

	const tab = await openAuthTab(verificationUri);
	try {
		const credential = await pollDeviceFlow<OAuthCredential>({
			intervalSeconds: interval,
			expiresInSeconds: expiresIn,
			waitBeforeFirstPoll: true,
			signal: opts.signal,
			poll: async () => {
				const r = await fetch(XAI_TOKEN_URL, {
					method: "POST",
					headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
					body: new URLSearchParams({
						grant_type: "urn:ietf:params:oauth:grant-type:device_code",
						client_id: XAI_CLIENT_ID,
						device_code: deviceCode,
					}),
					signal: timeoutSignal(opts.signal),
				});
				const data = await readJsonSafe(r);
				if (r.ok) return { status: "complete", value: parseXaiToken(data) };
				const err = data.error;
				if (err === "authorization_pending") return { status: "pending" };
				if (err === "slow_down") return { status: "slow_down", intervalSeconds: typeof data.interval === "number" ? data.interval : undefined };
				if (err === "access_denied" || err === "authorization_denied") return { status: "failed", message: "xAI 授权已被拒绝" };
				if (err === "expired_token") return { status: "failed", message: "xAI 设备验证码已过期，请重试" };
				return { status: "failed", message: `xAI 授权失败（HTTP ${r.status}）：${errorMessageOf(data, r.statusText)}` };
			},
		});
		return { type: "oauth", credential };
	} finally {
		tab.close();
	}
}

// ── 3. GitHub Copilot (Device Code + Copilot token & model sync) ────

const COPILOT_CLIENT_ID = "Iv1.b507a08c87ecfe98";
const COPILOT_HEADERS: Record<string, string> = {
	"User-Agent": "GitHubCopilotChat/0.35.0",
	"Editor-Version": "vscode/1.107.0",
	"Editor-Plugin-Version": "copilot-chat/0.35.0",
	"Copilot-Integration-Id": "vscode-chat",
};
const COPILOT_API_VERSION = "2026-06-01";

function normalizeGitHubDomain(input?: string): string | undefined {
	const trimmed = input?.trim();
	if (!trimmed) return undefined;
	try {
		const url = trimmed.includes("://") ? new URL(trimmed) : new URL(`https://${trimmed}`);
		return url.hostname;
	} catch {
		return undefined;
	}
}

export function getGitHubCopilotBaseUrl(token?: string, enterpriseDomain?: string): string {
	if (token) {
		const match = token.match(/proxy-ep=([^;]+)/);
		if (match?.[1]) return `https://${match[1].replace(/^proxy\./, "api.")}`;
	}
	if (enterpriseDomain) return `https://copilot-api.${enterpriseDomain}`;
	return "https://api.individual.githubcopilot.com";
}

async function fetchCopilotAccessToken(githubToken: string, enterpriseDomain: string | undefined, signal?: AbortSignal): Promise<OAuthCredential> {
	await installOAuthHeaderRules(enterpriseDomain).catch(() => {});
	const domain = enterpriseDomain || "github.com";
	const res = await fetch(`https://api.${domain}/copilot_internal/v2/token`, {
		credentials: "omit",
		headers: { Accept: "application/json", Authorization: `Bearer ${githubToken}`, ...COPILOT_HEADERS },
		signal: timeoutSignal(signal),
	});
	const data = await readJsonSafe(res);
	if (!res.ok) {
		const msg = errorMessageOf(data, res.statusText);
		const hint = res.status === 403 ? "（请确认该 GitHub 账号已开通 GitHub Copilot Free / Pro / Business / Enterprise 订阅且未被组织禁用）" : "";
		throw new Error(`获取 GitHub Copilot 令牌失败（HTTP ${res.status}）：${msg}${hint}`);
	}
	if (typeof data.token !== "string" || typeof data.expires_at !== "number") {
		throw new Error("GitHub Copilot 令牌响应无效，请确认账号已订阅 Copilot");
	}
	return {
		type: "oauth",
		refresh: githubToken,
		access: data.token,
		expires: data.expires_at * 1000 - REFRESH_SKEW_MS,
		...(enterpriseDomain ? { enterpriseUrl: enterpriseDomain } : {}),
	};
}

async function syncCopilotModels(
	copilotToken: string,
	enterpriseDomain: string | undefined,
	enableUnconfigured: boolean,
	signal?: AbortSignal,
): Promise<{ availableModelIds: string[]; availableClassifierModelIds: string[] }> {
	const baseUrl = getGitHubCopilotBaseUrl(copilotToken, enterpriseDomain);
	const res = await fetch(`${baseUrl}/models`, {
		credentials: "omit",
		headers: {
			Accept: "application/json",
			Authorization: `Bearer ${copilotToken}`,
			...COPILOT_HEADERS,
			"X-GitHub-Api-Version": COPILOT_API_VERSION,
		},
		signal: timeoutSignal(signal, 10_000),
	});
	if (!res.ok) return { availableModelIds: [], availableClassifierModelIds: [] };
	const raw = await readJsonSafe(res);
	const list = Array.isArray(raw.data) ? raw.data : [];
	const allowPolicyFallback = baseUrl === "https://api.individual.githubcopilot.com";
	const parsed = list.flatMap((entry) => {
		if (!entry || typeof entry !== "object") return [];
		const item = entry as Record<string, unknown>;
		const id = typeof item.id === "string" ? item.id : "";
		if (!id) return [];
		const caps = item.capabilities && typeof item.capabilities === "object" ? (item.capabilities as Record<string, unknown>) : undefined;
		const supports = caps?.supports && typeof caps.supports === "object" ? (caps.supports as Record<string, unknown>) : undefined;
		if (supports?.tool_calls === false) return [];
		const policy = item.policy && typeof item.policy === "object" ? (item.policy as Record<string, unknown>) : undefined;
		return [{ id, type: caps?.type, pickerEnabled: item.model_picker_enabled === true, policyState: policy?.state }];
	});
	const classifierIds = parsed.filter((m) => m.type === "decisions" && m.policyState !== "disabled").map((m) => m.id);
	const pickerIds = parsed.filter((m) => m.pickerEnabled && m.policyState !== "disabled").map((m) => m.id);
	const useFallback = allowPolicyFallback && pickerIds.length === 0;
	const available = pickerIds.length > 0 || !allowPolicyFallback ? pickerIds : parsed.filter((m) => m.policyState === "enabled").map((m) => m.id);

	const enabled: string[] = [];
	if (enableUnconfigured) {
		const policyIds = parsed.filter((m) => m.policyState === "unconfigured" && (m.pickerEnabled || useFallback)).map((m) => m.id);
		for (const modelId of policyIds) {
			if (signal?.aborted) break;
			try {
				const r = await fetch(`${baseUrl}/models/${encodeURIComponent(modelId)}/policy`, {
					method: "POST",
					credentials: "omit",
					headers: {
						"Content-Type": "application/json",
						Authorization: `Bearer ${copilotToken}`,
						...COPILOT_HEADERS,
						"openai-intent": "chat-policy",
						"x-interaction-type": "chat-policy",
					},
					body: JSON.stringify({ state: "enabled" }),
					signal: timeoutSignal(signal, 5_000),
				});
				if (r.ok) enabled.push(modelId);
			} catch {
				// best-effort policy activation
			}
		}
	}
	return {
		availableModelIds: [...new Set([...available, ...enabled])],
		availableClassifierModelIds: classifierIds,
	};
}

async function refreshGitHubCopilotCredential(cred: OAuthCredential, signal?: AbortSignal): Promise<OAuthCredential> {
	const enterpriseDomain = typeof cred.enterpriseUrl === "string" ? normalizeGitHubDomain(cred.enterpriseUrl) : undefined;
	const next = await fetchCopilotAccessToken(cred.refresh, enterpriseDomain, signal);
	const synced = await syncCopilotModels(next.access, enterpriseDomain, false, signal).catch(() => ({
		availableModelIds: Array.isArray(cred.availableModelIds) ? (cred.availableModelIds as string[]) : [],
		availableClassifierModelIds: Array.isArray(cred.availableClassifierModelIds) ? (cred.availableClassifierModelIds as string[]) : [],
	}));
	return {
		...next,
		...(synced.availableModelIds.length ? { availableModelIds: synced.availableModelIds } : {}),
		...(synced.availableClassifierModelIds.length ? { availableClassifierModelIds: synced.availableClassifierModelIds } : {}),
	};
}

async function loginGitHubCopilot(opts: {
	enterpriseDomain?: string;
	onStep: (step: OAuthStep) => void;
	signal?: AbortSignal;
}): Promise<OAuthLoginResult> {
	const enterpriseDomain = normalizeGitHubDomain(opts.enterpriseDomain);
	if (opts.enterpriseDomain?.trim() && !enterpriseDomain) throw new Error("GitHub Enterprise 域名格式无效");
	const domain = enterpriseDomain || "github.com";
	await installOAuthHeaderRules(enterpriseDomain).catch(() => {});

	opts.onStep({ phase: "starting", message: `正在向 ${domain} 请求设备授权码…` });
	const res = await fetch(`https://${domain}/login/device/code`, {
		method: "POST",
		credentials: "omit",
		headers: {
			Accept: "application/json",
			"Content-Type": "application/x-www-form-urlencoded",
			"User-Agent": "GitHubCopilotChat/0.35.0",
		},
		body: new URLSearchParams({ client_id: COPILOT_CLIENT_ID, scope: "read:user" }),
		signal: timeoutSignal(opts.signal),
	});
	const data = await readJsonSafe(res);
	if (!res.ok) throw new Error(`GitHub 设备授权初始化失败（HTTP ${res.status}）：${errorMessageOf(data, res.statusText)}`);
	const deviceCode = typeof data.device_code === "string" ? data.device_code : "";
	const userCode = typeof data.user_code === "string" ? data.user_code : "";
	const verificationUri = trustedHttpsUrl(data.verification_uri);
	const interval = typeof data.interval === "number" && data.interval > 0 ? data.interval : 5;
	const expiresIn = typeof data.expires_in === "number" && data.expires_in > 0 ? data.expires_in : 900;
	if (!deviceCode || !userCode || !verificationUri) throw new Error("GitHub 返回的设备授权数据不完整");

	const copied = await copyBestEffort(userCode);
	opts.onStep({
		phase: "device_code",
		userCode,
		verificationUri,
		autoFilled: false,
		copied,
		expiresAt: Date.now() + expiresIn * 1000,
		message: copied ? "验证码已自动复制！请在新打开的 GitHub 页面粘贴并确认授权。" : "请复制下方验证码，在新打开的 GitHub 页面输入并确认授权。",
	});

	const tab = await openAuthTab(verificationUri);
	let githubToken = "";
	try {
		githubToken = await pollDeviceFlow<string>({
			intervalSeconds: interval,
			expiresInSeconds: expiresIn,
			waitBeforeFirstPoll: true,
			signal: opts.signal,
			poll: async () => {
				const r = await fetch(`https://${domain}/login/oauth/access_token`, {
					method: "POST",
					credentials: "omit",
					headers: {
						Accept: "application/json",
						"Content-Type": "application/x-www-form-urlencoded",
						"User-Agent": "GitHubCopilotChat/0.35.0",
					},
					body: new URLSearchParams({
						client_id: COPILOT_CLIENT_ID,
						device_code: deviceCode,
						grant_type: "urn:ietf:params:oauth:grant-type:device_code",
					}),
					signal: timeoutSignal(opts.signal),
				});
				const body = await readJsonSafe(r);
				if (typeof body.access_token === "string" && body.access_token) return { status: "complete", value: body.access_token };
				const err = body.error;
				if (err === "authorization_pending") return { status: "pending" };
				if (err === "slow_down") return { status: "slow_down", intervalSeconds: typeof body.interval === "number" ? body.interval : undefined };
				if (err === "access_denied") return { status: "failed", message: "GitHub 授权已被拒绝" };
				if (err === "expired_token") return { status: "failed", message: "GitHub 设备验证码已过期，请重试" };
				return { status: "failed", message: `GitHub 授权失败：${errorMessageOf(body, r.statusText)}` };
			},
		});
	} finally {
		tab.close();
	}

	opts.onStep({ phase: "exchanging", message: "正在换取 Copilot 令牌并同步可用模型…" });
	const baseCred = await fetchCopilotAccessToken(githubToken, enterpriseDomain, opts.signal);
	const synced = await syncCopilotModels(baseCred.access, enterpriseDomain, true, opts.signal).catch(() => ({
		availableModelIds: [] as string[],
		availableClassifierModelIds: [] as string[],
	}));
	return {
		type: "oauth",
		credential: {
			...baseCred,
			...(synced.availableModelIds.length ? { availableModelIds: synced.availableModelIds } : {}),
			...(synced.availableClassifierModelIds.length ? { availableClassifierModelIds: synced.availableClassifierModelIds } : {}),
		},
	};
}

// ── 4. OpenAI Codex (ChatGPT Plus / Pro Device Code) ────────────────

const CODEX_CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann";
const CODEX_AUTH_BASE = "https://auth.openai.com";
const CODEX_TOKEN_URL = `${CODEX_AUTH_BASE}/oauth/token`;
const CODEX_DEVICE_USERCODE_URL = `${CODEX_AUTH_BASE}/api/accounts/deviceauth/usercode`;
const CODEX_DEVICE_TOKEN_URL = `${CODEX_AUTH_BASE}/api/accounts/deviceauth/token`;
const CODEX_DEVICE_VERIFY_URL = `${CODEX_AUTH_BASE}/codex/device`;
const CODEX_DEVICE_REDIRECT_URI = `${CODEX_AUTH_BASE}/deviceauth/callback`;
const CODEX_JWT_CLAIM = "https://api.openai.com/auth";

function decodeJwtPayload(token: string): Record<string, unknown> | undefined {
	try {
		const parts = token.split(".");
		if (parts.length !== 3) return undefined;
		const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
		const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
		return JSON.parse(atob(padded)) as Record<string, unknown>;
	} catch {
		return undefined;
	}
}

function parseCodexCredential(data: Record<string, unknown>): OAuthCredential {
	const access = typeof data.access_token === "string" ? data.access_token : "";
	const refresh = typeof data.refresh_token === "string" ? data.refresh_token : "";
	const expiresIn = typeof data.expires_in === "number" ? data.expires_in : 0;
	if (!access || !refresh || expiresIn <= 0) throw new Error("OpenAI Codex 令牌响应不完整");
	const payload = decodeJwtPayload(access);
	const authClaim = payload?.[CODEX_JWT_CLAIM] as Record<string, unknown> | undefined;
	const accountId = typeof authClaim?.chatgpt_account_id === "string" ? authClaim.chatgpt_account_id : "";
	if (!accountId) throw new Error("无法从令牌中解析 ChatGPT Account ID，请确认账号已订阅 Plus / Pro");
	return {
		type: "oauth",
		access,
		refresh,
		expires: Date.now() + expiresIn * 1000 - REFRESH_SKEW_MS,
		accountId,
	};
}

async function refreshCodexCredential(cred: OAuthCredential, signal?: AbortSignal): Promise<OAuthCredential> {
	const res = await fetch(CODEX_TOKEN_URL, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
		body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: cred.refresh, client_id: CODEX_CLIENT_ID }),
		signal: timeoutSignal(signal),
	});
	const data = await readJsonSafe(res);
	if (!res.ok) throw new Error(`OpenAI Codex 令牌续期失败（HTTP ${res.status}）：${errorMessageOf(data, res.statusText)}`);
	return parseCodexCredential(data);
}

async function loginOpenAICodex(opts: { onStep: (step: OAuthStep) => void; signal?: AbortSignal }): Promise<OAuthLoginResult> {
	opts.onStep({ phase: "starting", message: "正在向 OpenAI 请求设备授权码…" });
	const res = await fetch(CODEX_DEVICE_USERCODE_URL, {
		method: "POST",
		headers: { "Content-Type": "application/json", Accept: "application/json" },
		body: JSON.stringify({ client_id: CODEX_CLIENT_ID }),
		signal: timeoutSignal(opts.signal),
	});
	const data = await readJsonSafe(res);
	if (!res.ok) throw new Error(`OpenAI 设备授权初始化失败（HTTP ${res.status}）：${errorMessageOf(data, res.statusText)}`);
	const deviceAuthId = typeof data.device_auth_id === "string" ? data.device_auth_id : "";
	const userCode = typeof data.user_code === "string" ? data.user_code : "";
	const intervalRaw = typeof data.interval === "string" ? Number(data.interval.trim()) : data.interval;
	const interval = typeof intervalRaw === "number" && Number.isFinite(intervalRaw) && intervalRaw > 0 ? intervalRaw : 5;
	if (!deviceAuthId || !userCode) throw new Error("OpenAI 返回的设备授权数据不完整");

	const expiresIn = 15 * 60;
	const copied = await copyBestEffort(userCode);
	opts.onStep({
		phase: "device_code",
		userCode,
		verificationUri: CODEX_DEVICE_VERIFY_URL,
		autoFilled: false,
		copied,
		expiresAt: Date.now() + expiresIn * 1000,
		message: copied ? "验证码已自动复制！请在新打开的 OpenAI 页面粘贴并确认授权。" : "请复制下方验证码，在新打开的 OpenAI 页面输入并确认授权。",
	});

	const tab = await openAuthTab(CODEX_DEVICE_VERIFY_URL);
	let exchanged: { authorizationCode: string; codeVerifier: string };
	try {
		exchanged = await pollDeviceFlow<{ authorizationCode: string; codeVerifier: string }>({
			intervalSeconds: interval,
			expiresInSeconds: expiresIn,
			waitBeforeFirstPoll: false,
			signal: opts.signal,
			poll: async () => {
				const r = await fetch(CODEX_DEVICE_TOKEN_URL, {
					method: "POST",
					headers: { "Content-Type": "application/json", Accept: "application/json" },
					body: JSON.stringify({ device_auth_id: deviceAuthId, user_code: userCode }),
					signal: timeoutSignal(opts.signal),
				});
				if (r.ok) {
					const body = await readJsonSafe(r);
					if (typeof body.authorization_code === "string" && typeof body.code_verifier === "string") {
						return { status: "complete", value: { authorizationCode: body.authorization_code, codeVerifier: body.code_verifier } };
					}
					return { status: "failed", message: "OpenAI 设备授权返回格式异常" };
				}
				if (r.status === 403 || r.status === 404) return { status: "pending" };
				const body = await readJsonSafe(r);
				const err = body.error;
				const errCode = typeof err === "object" && err && "code" in err ? (err as { code?: unknown }).code : err;
				if (errCode === "deviceauth_authorization_pending") return { status: "pending" };
				if (errCode === "slow_down") return { status: "slow_down" };
				return { status: "failed", message: `OpenAI 设备授权失败（HTTP ${r.status}）：${errorMessageOf(body, r.statusText)}` };
			},
		});
	} finally {
		tab.close();
	}

	opts.onStep({ phase: "exchanging", message: "正在换取 ChatGPT Codex 访问令牌…" });
	const tokenRes = await fetch(CODEX_TOKEN_URL, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
		body: new URLSearchParams({
			grant_type: "authorization_code",
			client_id: CODEX_CLIENT_ID,
			code: exchanged.authorizationCode,
			code_verifier: exchanged.codeVerifier,
			redirect_uri: CODEX_DEVICE_REDIRECT_URI,
		}),
		signal: timeoutSignal(opts.signal),
	});
	const tokenBody = await readJsonSafe(tokenRes);
	if (!tokenRes.ok) throw new Error(`OpenAI Codex 换取令牌失败（HTTP ${tokenRes.status}）：${errorMessageOf(tokenBody, tokenRes.statusText)}`);
	return { type: "oauth", credential: parseCodexCredential(tokenBody) };
}

// ── 5. Kimi Code (RFC 8628 Device Code) ─────────────────────────────

const KIMI_CLIENT_ID = "17e5f671-d194-4dfb-9706-5516cb48c098";
const KIMI_OAUTH_HOST = "https://auth.kimi.com";

function parseKimiToken(data: Record<string, unknown>): OAuthCredential {
	const access = typeof data.access_token === "string" ? data.access_token : "";
	const refresh = typeof data.refresh_token === "string" ? data.refresh_token : "";
	const expiresIn = typeof data.expires_in === "number" ? data.expires_in : 0;
	if (!access || !refresh || expiresIn <= 0) throw new Error("Kimi Code 令牌响应缺少字段");
	return {
		type: "oauth",
		access,
		refresh,
		expires: Date.now() + expiresIn * 1000 - REFRESH_SKEW_MS,
	};
}

async function refreshKimiCredential(cred: OAuthCredential, signal?: AbortSignal): Promise<OAuthCredential> {
	const res = await fetch(`${KIMI_OAUTH_HOST}/api/oauth/token`, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
		body: new URLSearchParams({ client_id: KIMI_CLIENT_ID, grant_type: "refresh_token", refresh_token: cred.refresh }),
		signal: timeoutSignal(signal),
	});
	const data = await readJsonSafe(res);
	if (!res.ok) throw new Error(`Kimi Code 令牌续期失败（HTTP ${res.status}）：${errorMessageOf(data, res.statusText)}`);
	return parseKimiToken(data);
}

async function loginKimiCoding(opts: { onStep: (step: OAuthStep) => void; signal?: AbortSignal }): Promise<OAuthLoginResult> {
	opts.onStep({ phase: "starting", message: "正在向 Kimi 请求设备授权码…" });
	const res = await fetch(`${KIMI_OAUTH_HOST}/api/oauth/device_authorization`, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
		body: new URLSearchParams({ client_id: KIMI_CLIENT_ID }),
		signal: timeoutSignal(opts.signal),
	});
	const data = await readJsonSafe(res);
	if (!res.ok) throw new Error(`Kimi 设备授权初始化失败（HTTP ${res.status}）：${errorMessageOf(data, res.statusText)}`);
	const deviceCode = typeof data.device_code === "string" ? data.device_code : "";
	const userCode = typeof data.user_code === "string" ? data.user_code : "";
	const uriComplete = trustedHttpsUrl(data.verification_uri_complete);
	const uriBase = trustedHttpsUrl(data.verification_uri);
	const verificationUri = uriComplete ?? uriBase;
	const interval = typeof data.interval === "number" && data.interval > 0 ? data.interval : 5;
	const expiresIn = typeof data.expires_in === "number" && data.expires_in > 0 ? data.expires_in : 900;
	if (!deviceCode || !userCode || !verificationUri) throw new Error("Kimi 返回的设备授权数据不完整");

	const copied = await copyBestEffort(userCode);
	opts.onStep({
		phase: "device_code",
		userCode,
		verificationUri,
		autoFilled: !!uriComplete,
		copied,
		expiresAt: Date.now() + expiresIn * 1000,
		message: uriComplete ? "请在新打开的 Kimi 页面确认授权，确认后将自动完成登录。" : "请在 Kimi 页面粘贴验证码并确认授权。",
	});

	const tab = await openAuthTab(verificationUri);
	try {
		const credential = await pollDeviceFlow<OAuthCredential>({
			intervalSeconds: interval,
			expiresInSeconds: expiresIn,
			waitBeforeFirstPoll: true,
			signal: opts.signal,
			poll: async () => {
				const r = await fetch(`${KIMI_OAUTH_HOST}/api/oauth/token`, {
					method: "POST",
					headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
					body: new URLSearchParams({
						client_id: KIMI_CLIENT_ID,
						device_code: deviceCode,
						grant_type: "urn:ietf:params:oauth:grant-type:device_code",
					}),
					signal: timeoutSignal(opts.signal),
				});
				const body = await readJsonSafe(r);
				if (r.ok && typeof body.access_token === "string") return { status: "complete", value: parseKimiToken(body) };
				const err = body.error;
				if (err === "authorization_pending") return { status: "pending" };
				if (err === "slow_down") return { status: "slow_down", intervalSeconds: typeof body.interval === "number" ? body.interval : undefined };
				if (err === "access_denied") return { status: "failed", message: "Kimi Code 授权已被拒绝" };
				if (err === "expired_token") return { status: "failed", message: "Kimi Code 设备验证码已过期，请重试" };
				return { status: "failed", message: `Kimi Code 授权失败（HTTP ${r.status}）：${errorMessageOf(body, r.statusText)}` };
			},
		});
		return { type: "oauth", credential };
	} finally {
		tab.close();
	}
}

// ── Unified entry point & pi-ai browser-safe OAuthAuth adapters ─────

export function startOAuthLogin(
	providerId: OAuthProviderId,
	opts: {
		enterpriseDomain?: string;
		onStep: (step: OAuthStep) => void;
		signal?: AbortSignal;
		manualInput?: Promise<string>;
	},
): Promise<OAuthLoginResult> {
	switch (providerId) {
		case "openrouter":
			return loginOpenRouter(opts);
		case "xai":
			return loginXai(opts);
		case "github-copilot":
			return loginGitHubCopilot(opts);
		case "openai-codex":
			return loginOpenAICodex(opts);
		case "kimi-coding":
			return loginKimiCoding(opts);
	}
}

/** Browser-safe OAuthAuth implementations injected into pi-ai providers so runtime never imports node:http. */
export function browserOAuthAuth(providerId: OAuthProviderId): OAuthAuth {
	const info = OAUTH_PROVIDERS[providerId];
	const unsupportedLogin = async (): Promise<OAuthCredential> => {
		throw new Error(`Use startOAuthLogin("${providerId}") in the browser UI`);
	};
	switch (providerId) {
		case "openrouter":
			return {
				name: "OpenRouter OAuth",
				loginLabel: info.loginLabel,
				login: unsupportedLogin,
				refresh: async (cred) => cred,
				toAuth: async (cred) => ({ apiKey: cred.access }),
			};
		case "xai":
			return {
				name: "xAI (SuperGrok / X Premium)",
				isSubscription: true,
				loginLabel: info.loginLabel,
				login: unsupportedLogin,
				refresh: (cred, signal) => refreshXaiCredential(cred, signal),
				toAuth: async (cred) => ({ apiKey: cred.access }),
			};
		case "github-copilot":
			return {
				name: "GitHub Copilot",
				isSubscription: true,
				loginLabel: info.loginLabel,
				login: unsupportedLogin,
				refresh: (cred, signal) => refreshGitHubCopilotCredential(cred, signal),
				toAuth: async (cred) => ({
					apiKey: cred.access,
					baseUrl: getGitHubCopilotBaseUrl(cred.access, typeof cred.enterpriseUrl === "string" ? normalizeGitHubDomain(cred.enterpriseUrl) : undefined),
				}),
			};
		case "openai-codex":
			return {
				name: "OpenAI (ChatGPT Plus/Pro)",
				isSubscription: true,
				loginLabel: info.loginLabel,
				login: unsupportedLogin,
				refresh: (cred, signal) => refreshCodexCredential(cred, signal),
				toAuth: async (cred) => ({ apiKey: cred.access }),
			};
		case "kimi-coding":
			return {
				name: "Kimi Code (subscription)",
				isSubscription: true,
				loginLabel: info.loginLabel,
				login: unsupportedLogin,
				refresh: (cred, signal) => refreshKimiCredential(cred, signal),
				toAuth: async (cred) => ({ headers: { Authorization: `Bearer ${cred.access}` } }),
			};
	}
}

// ── Chrome Storage-backed pi-ai CredentialStore ─────────────────────

/**
 * Persists OAuth credentials in `settings.oauth` (chrome.storage.local) with per-provider serialized
 * read-modify-write so concurrent token refreshes across requests never race or drop rotated refresh tokens.
 */
export function createChromeCredentialStore(getCurrentSettings: () => Settings | undefined): CredentialStore {
	const chains = new Map<string, Promise<unknown>>();

	const enqueue = <T>(providerId: string, task: () => Promise<T>): Promise<T> => {
		const prev = chains.get(providerId) ?? Promise.resolve();
		const next = prev.catch(() => {}).then(task);
		const tail = next.catch(() => {});
		chains.set(providerId, tail);
		void tail.then(() => {
			if (chains.get(providerId) === tail) chains.delete(providerId);
		});
		return next;
	};

	const readCurrent = async (providerId: string): Promise<OAuthCredential | undefined> => {
		const cached = getCurrentSettings()?.oauth?.[providerId];
		if (cached?.type === "oauth" && cached.access) return cached;
		if (typeof chrome !== "undefined" && (chrome.storage || typeof chrome.runtime?.sendMessage === "function")) {
			const stored = await loadSettings().catch(() => undefined);
			const found = stored?.oauth?.[providerId];
			if (found?.type === "oauth" && found.access) return found;
		}
		return undefined;
	};

	return {
		async read(providerId: string, options?: AuthOperationOptions): Promise<Credential | undefined> {
			options?.signal?.throwIfAborted();
			return readCurrent(providerId);
		},
		async list(options?: AuthOperationOptions): Promise<readonly CredentialInfo[]> {
			options?.signal?.throwIfAborted();
			const map = getCurrentSettings()?.oauth ?? {};
			return Object.entries(map)
				.filter(([, cred]) => cred?.type === "oauth" && !!cred.access)
				.map(([providerId]) => ({ providerId, type: "oauth" as const }));
		},
		modify(
			providerId: string,
			fn: (current: Credential | undefined) => Promise<Credential | undefined>,
			options?: AuthOperationOptions,
		): Promise<Credential | undefined> {
			return enqueue(providerId, async () => {
				options?.signal?.throwIfAborted();
				const current = await readCurrent(providerId);
				const updated = await fn(current);
				options?.signal?.throwIfAborted();
				if (updated && updated.type === "oauth") {
					const latest = getCurrentSettings();
					if (latest) latest.oauth = { ...latest.oauth, [providerId]: updated };
					if (typeof chrome !== "undefined" && chrome.storage) {
						const persisted = await loadSettings().catch(() => latest);
						if (persisted) await saveSettings({ oauth: { ...persisted.oauth, [providerId]: updated } });
					}
					return updated;
				}
				return current;
			});
		},
		async delete(providerId: string, options?: AuthOperationOptions): Promise<void> {
			await enqueue(providerId, async () => {
				options?.signal?.throwIfAborted();
				const latest = getCurrentSettings();
				if (latest?.oauth && providerId in latest.oauth) {
					const copy = { ...latest.oauth };
					delete copy[providerId];
					latest.oauth = copy;
				}
				if (typeof chrome !== "undefined" && chrome.storage) {
					const persisted = await loadSettings().catch(() => latest);
					if (persisted?.oauth && providerId in persisted.oauth) {
						const copy = { ...persisted.oauth };
						delete copy[providerId];
						await saveSettings({ oauth: copy });
					}
				}
			});
		},
	};
}
