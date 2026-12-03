// Cover images from Chinese content sites refuse hotlinking: doubanio.com answers 418 and others 403 unless the
// Referer is their own site. These rules add that Referer only to image requests made by TokenyTab's own pages
// (initiatorDomains = extension id), so the user's normal browsing is untouched.

const CDNS: [domains: string[], referer: string][] = [
	[["doubanio.com"], "https://www.douban.com/"],
	[["hdslb.com", "biliimg.com"], "https://www.bilibili.com/"],
	[["xhscdn.com", "xiaohongshu.com"], "https://www.xiaohongshu.com/"],
	[["sinaimg.cn"], "https://weibo.com/"],
	[["zhimg.com"], "https://www.zhihu.com/"],
	[["360buyimg.com"], "https://www.jd.com/"],
	[["alicdn.com"], "https://www.taobao.com/"],
	[["douyinpic.com"], "https://www.douyin.com/"],
];

/** Generated clips (即梦 vlabvod.com, 豆包 doubao.com) answer 403 to a foreign Referer and play without one. */
const NO_REFERER_MEDIA = ["vlabvod.com", "doubao.com", "wanx.aliyuncs.com"];

/** First id of this block; dynamic rule ids are global to the extension. */
const BASE_ID = 1000;
const OAUTH_BASE_ID = 1100;
const COPILOT_UA = "GitHubCopilotChat/0.35.0";

/** Serialize rule updates within the same JS context so overlapping startup/effect calls never race. */
let ruleUpdateChain: Promise<void> = Promise.resolve();
function serializeRuleUpdate(fn: () => Promise<void>): Promise<void> {
	const next = ruleUpdateChain.then(fn, fn);
	ruleUpdateChain = next.catch(() => {});
	return next;
}

async function applyOAuthHeaderRules(enterpriseDomain?: string): Promise<void> {
	if (typeof chrome === "undefined" || !chrome.declarativeNetRequest?.updateDynamicRules) return;
	const { MODIFY_HEADERS } = chrome.declarativeNetRequest.RuleActionType;
	const { SET, REMOVE } = chrome.declarativeNetRequest.HeaderOperation;
	const resourceTypes = [chrome.declarativeNetRequest.ResourceType.XMLHTTPREQUEST, chrome.declarativeNetRequest.ResourceType.OTHER];
	const initiatorDomains = [chrome.runtime.id];
	const copilotHeaders: chrome.declarativeNetRequest.ModifyHeaderInfo[] = [
		{ header: "user-agent", operation: SET, value: COPILOT_UA },
		{ header: "origin", operation: REMOVE },
		{ header: "cookie", operation: REMOVE },
	];
	const rules: chrome.declarativeNetRequest.Rule[] = [
		{
			id: OAUTH_BASE_ID,
			priority: 1,
			action: { type: MODIFY_HEADERS, requestHeaders: copilotHeaders },
			condition: { urlFilter: "||api.github.com/copilot_internal/", initiatorDomains, resourceTypes },
		},
		{
			id: OAUTH_BASE_ID + 1,
			priority: 1,
			action: { type: MODIFY_HEADERS, requestHeaders: copilotHeaders },
			condition: { requestDomains: ["githubcopilot.com"], initiatorDomains, resourceTypes },
		},
		{
			id: OAUTH_BASE_ID + 2,
			priority: 1,
			action: { type: MODIFY_HEADERS, requestHeaders: copilotHeaders },
			condition: { urlFilter: "||github.com/login/", initiatorDomains, resourceTypes },
		},
		{
			id: OAUTH_BASE_ID + 3,
			priority: 1,
			action: {
				type: MODIFY_HEADERS,
				requestHeaders: [
					{ header: "origin", operation: REMOVE },
					{ header: "cookie", operation: REMOVE },
				],
			},
			condition: { urlFilter: "||chatgpt.com/backend-api/", initiatorDomains, resourceTypes },
		},
	];
	if (enterpriseDomain) {
		rules.push({
			id: OAUTH_BASE_ID + 4,
			priority: 1,
			action: { type: MODIFY_HEADERS, requestHeaders: copilotHeaders },
			condition: { requestDomains: [enterpriseDomain], initiatorDomains, resourceTypes },
		});
	}
	const existing = await chrome.declarativeNetRequest.getDynamicRules();
	const ours = existing.filter((r) => r.id >= OAUTH_BASE_ID && r.id < OAUTH_BASE_ID + 50);
	const key = (r: chrome.declarativeNetRequest.Rule) => JSON.stringify([r.id, r.action.requestHeaders, r.condition]);
	if (ours.length === rules.length && rules.every((r) => ours.some((o) => key(o) === key(r)))) return;
	// Always include every target rule id (plus optional enterprise slot) in removeRuleIds so cross-context
	// concurrent updates (`background` vs `newtab`) atomically replace rather than colliding on id 1100.
	const removeRuleIds = Array.from(new Set([...ours.map((r) => r.id), ...rules.map((r) => r.id), OAUTH_BASE_ID + 4]));
	await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules: rules });
}

/**
 * Browser fetch() forbids overriding User-Agent and automatically attaches `Origin: chrome-extension://...`,
 * which causes GitHub Copilot's `/copilot_internal/v2/token` (and ChatGPT Codex backend) to reject extension
 * requests with HTTP 403 anti-scraping errors. Scope strictly to TokenyTab's own XHR/fetch requests.
 */
export function installOAuthHeaderRules(enterpriseDomain?: string): Promise<void> {
	return serializeRuleUpdate(() => applyOAuthHeaderRules(enterpriseDomain));
}

/** Idempotent: called by the service worker and by every TokenyTab page, writes only when the rules differ. */
export function installImageRefererRules(): Promise<void> {
	return serializeRuleUpdate(async () => {
		if (typeof chrome === "undefined" || !chrome.declarativeNetRequest?.updateDynamicRules) return;
		const { MODIFY_HEADERS } = chrome.declarativeNetRequest.RuleActionType;
		const { SET, REMOVE } = chrome.declarativeNetRequest.HeaderOperation;
		const { IMAGE, MEDIA, XMLHTTPREQUEST } = chrome.declarativeNetRequest.ResourceType;
		const initiatorDomains = [chrome.runtime.id];
		const rules: chrome.declarativeNetRequest.Rule[] = CDNS.map(([requestDomains, referer], i) => ({
			id: BASE_ID + i,
			priority: 1,
			action: { type: MODIFY_HEADERS, requestHeaders: [{ header: "referer", operation: SET, value: referer }] },
			condition: { requestDomains, initiatorDomains, resourceTypes: [IMAGE] },
		}));
		rules.push({
			id: BASE_ID + 50,
			priority: 1,
			action: { type: MODIFY_HEADERS, requestHeaders: [{ header: "referer", operation: REMOVE }] },
			condition: { requestDomains: NO_REFERER_MEDIA, initiatorDomains, resourceTypes: [MEDIA, XMLHTTPREQUEST] },
		});
		const existing = await chrome.declarativeNetRequest.getDynamicRules();
		const ours = existing.filter((r) => r.id >= BASE_ID && r.id < BASE_ID + 100);
		const key = (r: chrome.declarativeNetRequest.Rule) => JSON.stringify([r.id, r.action.requestHeaders?.[0]?.value, r.condition.requestDomains, r.condition.initiatorDomains]);
		if (!(ours.length === rules.length && rules.every((r) => ours.some((o) => key(o) === key(r))))) {
			const removeRuleIds = Array.from(new Set([...ours.map((r) => r.id), ...rules.map((r) => r.id)]));
			await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules: rules });
		}
		await applyOAuthHeaderRules();
	});
}
