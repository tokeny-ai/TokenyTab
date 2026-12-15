import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { uiZoom } from "../../shared/appearance";
import {
	type CloudLoginStep,
	logoutCloud,
	startTokenyLogin,
	syncNow,
} from "../../shared/cloudSync";
import { useBi, useCloudAuth, useCloudSyncState, useLocale } from "../hooks";
import { requestSettingsSubpage } from "../views/SettingsView";
import { useShell } from "../shell/context";
import { Icon } from "../shell/Icon";

function formatSyncTime(ts: number, locale: "zh-CN" | "en"): string {
	if (!ts) return "";
	const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
	if (diffSec < 60) return locale === "en" ? "Just now" : "刚刚";
	if (diffSec < 3600) {
		const m = Math.floor(diffSec / 60);
		return locale === "en" ? `${m}m ago` : `${m} 分钟前`;
	}
	return new Date(ts).toLocaleString(locale === "en" ? "en-US" : "zh-CN", {
		month: "numeric",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
	});
}

export function TokenyPopover({
	anchor,
	onClose,
}: {
	anchor: RefObject<HTMLButtonElement | null>;
	onClose: () => void;
}) {
	const { go, toast } = useShell();
	const locale = useLocale();
	const t = useBi();
	const auth = useCloudAuth();
	const sync = useCloudSyncState();
	const [right, setRight] = useState(24);
	const [loggingIn, setLoggingIn] = useState(false);
	const [loginStep, setLoginStep] = useState<CloudLoginStep>();
	const [loginError, setLoginError] = useState<string>();
	const [syncBusy, setSyncBusy] = useState(false);
	const abortRef = useRef<AbortController | undefined>(undefined);

	useLayoutEffect(() => {
		const update = () => {
			const rect = anchor.current?.getBoundingClientRect();
			if (rect) setRight(Math.max(16, Math.round((window.innerWidth - rect.right) / uiZoom())));
		};
		update();
		window.addEventListener("resize", update);
		return () => window.removeEventListener("resize", update);
	}, [anchor]);

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape") return;
			e.preventDefault();
			e.stopPropagation();
			onClose();
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [onClose]);

	useEffect(() => {
		return () => {
			abortRef.current?.abort();
		};
	}, []);

	const openCloudSettings = () => {
		onClose();
		requestSettingsSubpage("sync");
		go("settings");
	};

	const handleLogin = async () => {
		abortRef.current?.abort();
		const controller = new AbortController();
		abortRef.current = controller;
		setLoggingIn(true);
		setLoginError(undefined);
		try {
			const res = await startTokenyLogin({
				signal: controller.signal,
				onStep: (s) => {
					if (!controller.signal.aborted) setLoginStep(s);
				},
			});
			if (controller.signal.aborted) return;
			setLoginStep(undefined);
			if (res.syncError) {
				toast(t(`已登录 ${res.auth.user.nickname || "Tokeny"}，首次同步失败：${res.syncError}`, `Signed in, initial sync failed: ${res.syncError}`));
			} else if (res.sync?.outcome === "pulled") {
				toast(t("已登录并拉取云端工作台数据", "Signed in and restored cloud workspace"));
			} else {
				toast(t("已登录 Tokeny 并完成云同步", "Signed in to Tokeny and synced"));
			}
		} catch (err) {
			if (!controller.signal.aborted) {
				setLoginError((err as Error).message || t("登录失败，请稍后重试", "Sign-in failed"));
			}
		} finally {
			if (abortRef.current === controller) {
				abortRef.current = undefined;
				setLoggingIn(false);
			}
		}
	};

	const handleSyncNow = async () => {
		if (syncBusy) return;
		setSyncBusy(true);
		try {
			const res = await syncNow({ source: "manual" });
			if (res.outcome === "pushed") {
				toast(t(`已同步至云端（版本 #${res.revision ?? 1}）`, `Synced to cloud (Rev #${res.revision ?? 1})`));
			} else if (res.outcome === "pulled") {
				toast(t(`已拉取云端最新数据（版本 #${res.revision ?? 1}）`, `Pulled latest cloud data (Rev #${res.revision ?? 1})`));
			} else if (res.outcome === "noop") {
				toast(t("本地与云端已是最新一致", "Already up to date with cloud"));
			}
		} catch (err) {
			toast((err as Error).message || t("云同步失败", "Cloud sync failed"));
		} finally {
			setSyncBusy(false);
		}
	};

	const handleLogout = async () => {
		await logoutCloud();
		toast(t("已退出 Tokeny 云同步登录（本机数据已保留）", "Signed out of Tokeny Cloud Sync (local data kept)"));
	};

	const displayName = auth?.user.nickname || auth?.user.mobileMasked || "Tokeny";
	const initial = Array.from(displayName.trim())[0]?.toUpperCase() || "T";
	const isSyncing = syncBusy || sync?.status === "syncing";
	const needsReauth = !auth && sync?.status === "needs_reauth";

	const statusText = isSyncing
		? t("正在同步云端数据…", "Syncing with cloud…")
		: sync?.status === "error"
			? sync.lastError || t("最近同步遇到错误", "Last sync failed")
			: sync?.lastSyncedAt
				? t(
						`已同步${sync.lastSyncedRevision ? ` #${sync.lastSyncedRevision}` : ""} · ${formatSyncTime(sync.lastSyncedAt, locale)}`,
						`Synced${sync.lastSyncedRevision ? ` #${sync.lastSyncedRevision}` : ""} · ${formatSyncTime(sync.lastSyncedAt, locale)}`,
					)
				: t("已就绪，点击立即同步", "Ready to sync");

	return (
		<>
			<div className="pop-catch" onClick={onClose} />
			<div className="popover v-tokeny" role="dialog" aria-label={t("Tokeny 云同步", "Tokeny Cloud Sync")} style={{ right }}>
				<div className="pop-head">
					<span className="pop-ico tk-pop-ico">
						<Icon name="cloud" />
					</span>
					<b>{t("Tokeny 云同步", "Tokeny Cloud")}</b>
					<span className="grow" />
					<button type="button" className="ib sm" title={t("关闭", "Close")} aria-label={t("关闭", "Close")} onClick={onClose}>
						<Icon name="x" size="s" />
					</button>
				</div>

				{auth ? (
					<div className="tk-account-card">
						<div className="tk-user-row">
							{auth.user.avatarUrl ? (
								<img className="tk-avatar" src={auth.user.avatarUrl} alt="" />
							) : (
								<span className="tk-avatar fallback" aria-hidden="true">
									{initial}
								</span>
							)}
							<div className="grow min-w-0">
								<div className="tk-name ellipsis">{displayName}</div>
								<div className="meta ellipsis">
									{auth.user.mobileMasked || `ID ${auth.user.memberId}`} · {sync?.deviceName || auth.deviceName}
								</div>
							</div>
							<span className={`tk-badge${sync?.status === "error" ? " err" : isSyncing ? " busy" : " ok"}`}>
								{isSyncing ? t("同步中", "Syncing") : sync?.status === "error" ? t("异常", "Error") : t("已同步", "Synced")}
							</span>
						</div>

						<div className={`tk-sync-line${sync?.status === "error" ? " err" : ""}`} aria-live="polite" role={sync?.status === "error" ? "alert" : undefined}>
							<Icon name={sync?.status === "error" ? "alert" : "cloud"} size="s" className={isSyncing ? "tk-spin" : undefined} />
							<span className="grow ellipsis" title={statusText}>
								{statusText}
							</span>
						</div>

						<div className="tk-priv-hint">
							<Icon name="shield" size="s" />
							<span>{t("不同步 API Key、OAuth 与个人填表资料", "API keys, OAuth & form profile stay local")}</span>
						</div>

						<div className="pop-actions">
							<button type="button" className="btn primary sm grow" disabled={isSyncing} onClick={() => void handleSyncNow()}>
								<Icon name="refresh" size="s" className={isSyncing ? "tk-spin" : undefined} />
								{isSyncing ? t("同步中…", "Syncing…") : t("立即同步", "Sync Now")}
							</button>
							<button type="button" className="btn sm" onClick={openCloudSettings}>
								<Icon name="rotate-ccw" size="s" />
								{t("版本与设置", "Settings")}
							</button>
							<button
								type="button"
								className="btn ghost sm"
								title={t("退出登录", "Sign out")}
								aria-label={t("退出登录", "Sign out")}
								onClick={() => void handleLogout()}
							>
								<Icon name="log-out" size="s" />
							</button>
						</div>
					</div>
				) : (
					<div className="tk-guest-card">
						<p className="pop-lead">
							{needsReauth
								? t("Tokeny 登录已过期，重新登录后继续跨设备自动同步。", "Your Tokeny session expired. Sign in again to resume auto-sync.")
								: t("登录 Tokeny 统一账号，自动将工作台数据压缩同步至云端，支持保留最近 5 份历史快照回滚。", "Sign in with your Tokeny account to auto-sync your workspace across devices with 5-snapshot rollback.")}
						</p>
						<div className="tk-priv-hint">
							<Icon name="shield" size="s" />
							<span>{t("API Key、OAuth 与个人填表资料永不上传", "API keys, OAuth & form profile are never uploaded")}</span>
						</div>
						{loggingIn && loginStep && (
							<div className="tk-login-msg" aria-live="polite">
								<span>{loginStep.message}</span>
							</div>
						)}
						{loginError && !loggingIn && (
							<div className="tk-login-err" role="alert">
								{loginError}
							</div>
						)}
						<div className="pop-actions">
							{loggingIn ? (
								<button
									type="button"
									className="btn sm grow"
									onClick={() => {
										abortRef.current?.abort();
										setLoggingIn(false);
										setLoginStep(undefined);
									}}
								>
									{t("取消登录", "Cancel")}
								</button>
							) : (
								<button type="button" className="btn primary sm grow" onClick={() => void handleLogin()}>
									<Icon name="cloud" size="s" />
									{needsReauth ? t("重新登录 Tokeny", "Re-sign in to Tokeny") : t("登录 Tokeny 开启云同步", "Sign in with Tokeny")}
								</button>
							)}
							<button type="button" className="btn sm" onClick={openCloudSettings}>
								{t("同步设置", "Settings")}
							</button>
						</div>
					</div>
				)}
			</div>
		</>
	);
}
