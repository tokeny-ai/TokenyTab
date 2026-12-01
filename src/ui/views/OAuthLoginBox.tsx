import { useEffect, useRef, useState } from "react";
import { hasOAuthCredential } from "../../shared/ai/models";
import {
	OAUTH_PROVIDERS,
	type OAuthLoginResult,
	type OAuthProviderId,
	type OAuthStep,
	startOAuthLogin,
} from "../../shared/ai/oauth";
import type { Settings } from "../../shared/settings";
import { Icon } from "../shell/Icon";

export function OAuthLoginBox({
	providerId,
	draft,
	onAuthorized,
	onLogout,
	compact,
}: {
	providerId: OAuthProviderId;
	draft: Settings;
	onAuthorized: (result: OAuthLoginResult) => void;
	onLogout: () => void;
	compact?: boolean;
}) {
	const info = OAUTH_PROVIDERS[providerId];
	const cred = draft.oauth?.[providerId];
	const loggedIn = hasOAuthCredential(draft, providerId);
	const [busy, setBusy] = useState(false);
	const [step, setStep] = useState<OAuthStep>();
	const [error, setError] = useState<string>();
	const [copied, setCopied] = useState(false);
	const [enterprise, setEnterprise] = useState(() => (typeof cred?.enterpriseUrl === "string" ? cred.enterpriseUrl : ""));
	const [manualInput, setManualInput] = useState("");
	const abortRef = useRef<AbortController | undefined>(undefined);
	const manualResolveRef = useRef<((value: string) => void) | undefined>(undefined);

	// Cancel any in-flight login when switching provider or unmounting.
	useEffect(() => {
		setBusy(false);
		setStep(undefined);
		setError(undefined);
		setManualInput("");
		setEnterprise(typeof draft.oauth?.[providerId]?.enterpriseUrl === "string" ? String(draft.oauth[providerId].enterpriseUrl) : "");
		return () => {
			abortRef.current?.abort();
			abortRef.current = undefined;
			manualResolveRef.current = undefined;
		};
	}, [providerId]);

	const cancel = () => {
		abortRef.current?.abort();
		abortRef.current = undefined;
		manualResolveRef.current = undefined;
		setBusy(false);
		setStep(undefined);
	};

	const start = async () => {
		abortRef.current?.abort();
		const controller = new AbortController();
		abortRef.current = controller;
		setBusy(true);
		setError(undefined);
		setStep({ phase: "starting", message: "正在初始化授权…" });
		setManualInput("");

		const manualPromise =
			info.kind === "pkce"
				? new Promise<string>((resolve) => {
						manualResolveRef.current = resolve;
					})
				: undefined;

		try {
			const result = await startOAuthLogin(providerId, {
				enterpriseDomain: info.supportsEnterprise ? enterprise : undefined,
				onStep: (next) => {
					if (!controller.signal.aborted) setStep(next);
				},
				signal: controller.signal,
				manualInput: manualPromise,
			});
			if (controller.signal.aborted) return;
			setStep(undefined);
			onAuthorized(result);
		} catch (err) {
			if (!controller.signal.aborted) {
				setError((err as Error).message || "OAuth 登录失败");
			}
		} finally {
			if (abortRef.current === controller) {
				abortRef.current = undefined;
				manualResolveRef.current = undefined;
				setBusy(false);
			}
		}
	};

	const copyCode = async (code: string) => {
		try {
			await navigator.clipboard.writeText(code);
			setCopied(true);
			setTimeout(() => setCopied(false), 1600);
		} catch {
			/* clipboard blocked */
		}
	};

	const syncedCount = Array.isArray(cred?.availableModelIds) ? cred.availableModelIds.length : 0;

	return (
		<div className={`st-oauth${compact ? " compact" : ""}`}>
			<div className="st-oauth-top">
				<div className="grow">
					<div className="st-oauth-title">
						<span>一键 OAuth 登录</span>
						<span className="tag api">{info.badge}</span>
						{loggedIn && (
							<span className="tag ok">
								<Icon name="check" size="s" />
								已登录
							</span>
						)}
					</div>
					<p className="st-oauth-desc">
						{loggedIn
							? syncedCount > 0
								? `已授权并同步 ${syncedCount} 个账号可用模型，令牌到期前自动续期。`
								: "已通过 OAuth 授权登录，令牌到期前自动续期。"
							: info.description}
					</p>
				</div>
				<div className="st-oauth-acts">
					{busy ? (
						<button type="button" className="btn sm" onClick={cancel}>
							取消登录
						</button>
					) : loggedIn ? (
						<>
							<button type="button" className="btn sm" onClick={() => void start()}>
								<Icon name="refresh" size="s" />
								重新登录
							</button>
							<button type="button" className="btn ghost sm" onClick={onLogout}>
								退出登录
							</button>
						</>
					) : (
						<button type="button" className="btn primary sm" onClick={() => void start()}>
							<Icon name="sparkles" size="s" />
							{info.loginLabel}
						</button>
					)}
				</div>
			</div>

			{info.supportsEnterprise && !busy && (
				<label className="st-oauth-ent">
					<span>GitHub Enterprise 域名（可选，个人版留空）</span>
					<input
						className="inp mono"
						value={enterprise}
						placeholder="company.ghe.com"
						spellCheck={false}
						onChange={(e) => setEnterprise(e.target.value.trim())}
					/>
				</label>
			)}

			{busy && step && (
				<div className="st-oauth-flow">
					<div className="st-oauth-msg">{step.message}</div>
					{step.phase === "device_code" && (
						<div className="st-oauth-code-row">
							<code className="st-oauth-code">{step.userCode}</code>
							<button type="button" className="btn sm" onClick={() => void copyCode(step.userCode)}>
								<Icon name={copied ? "check" : "copy"} size="s" />
								{copied ? "已复制" : step.copied ? "已自动复制" : "复制验证码"}
							</button>
							<a className="btn ghost sm" href={step.verificationUri} target="_blank" rel="noreferrer">
								打开授权页
								<Icon name="ext" size="s" />
							</a>
						</div>
					)}
					{step.phase === "browser_redirect" && (
						<div className="st-oauth-pkce">
							<div className="row">
								<a className="btn sm" href={step.authUrl} target="_blank" rel="noreferrer">
									重新打开 OpenRouter 授权页
									<Icon name="ext" size="s" />
								</a>
							</div>
							<div className="st-oauth-manual">
								<input
									className="inp mono"
									value={manualInput}
									placeholder="若未自动跳回，可粘贴回调地址或授权码"
									onChange={(e) => setManualInput(e.target.value)}
								/>
								<button
									type="button"
									className="btn sm"
									disabled={!manualInput.trim()}
									onClick={() => manualResolveRef.current?.(manualInput.trim())}
								>
									提交
								</button>
							</div>
						</div>
					)}
				</div>
			)}

			{error && !busy && <div className="st-oauth-err">{error}</div>}
		</div>
	);
}
