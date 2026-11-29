// Website tools the AI saves from its own work (save_site_tool): after finding how to get something done on a site, it
// keeps the way as a tool for next time — a page URL that leads straight to the result ("url"), a JSON endpoint behind
// the page ("api"), or the steps it took in the page ("steps", replayed by the agent with browser_* tools). This turns
// its spec into a custom SiteTool.
import { siteColor } from "../nav";
import { BUILTIN_TOOLS } from "./catalog";
import { agentToolName, toolsForUrl } from "./store";
import type { SiteTool, SiteToolItems, SiteToolParam } from "./types";

export interface LearnedToolSpec {
	site: string;
	action: string;
	description: string;
	example?: string;
	how: "url" | "api" | "steps";
	/** url: the result page with {param} placeholders; api: the JSON endpoint; steps: the page to start from. */
	url: string;
	params?: SiteToolParam[];
	/** api: which part of the JSON to list and how (else the whole response, compacted). */
	items?: Partial<SiteToolItems>;
	/** url: regex a result link must match. */
	linkPattern?: string;
	/** url: CSS selector to wait for before reading. */
	waitFor?: string;
	/** steps: what to do in the page, one step each. */
	steps?: string[];
	/** steps: the tool changes something on the site (posts, orders, submits): ask the user before it runs. */
	changes?: boolean;
	/** Update this custom tool (its site_* name or id) instead of adding one. */
	replace?: string;
}

const PARAM_RE = /\{(\w+)\}/g;

function hostOf(template: string): string {
	try {
		const u = new URL(template.replace(PARAM_RE, "x"));
		return /^https?:$/.test(u.protocol) ? u.hostname : "";
	} catch {
		return "";
	}
}

/** "1. 打开…" → "打开…": steps are numbered when saved, so drop numbering the model already wrote. */
const stepText = (s: string) => s.trim().replace(/^(\d+[.、)）]|[-*•])\s*/, "");

/** The steps of a learned (or hand-written) app tool, as saved in `instructions`. */
export function toolSteps(tool: Pick<SiteTool, "instructions">): string[] {
	return (tool.instructions ?? "")
		.split("\n")
		.map((l) => l.trim())
		.filter((l) => /^\d+[.、]/.test(l))
		.map(stepText);
}

/** Validate the AI's spec and build the tool (an update keeps the old tool's id and creation time). */
export function learnedTool(spec: LearnedToolSpec, existing: SiteTool[]): SiteTool {
	const site = spec.site?.trim().slice(0, 20);
	const action = spec.action?.trim().slice(0, 20);
	const description = spec.description?.trim();
	if (!site || !action || !description) throw new Error("site、action、description 都要填写");
	const url = spec.url?.trim() ?? "";
	const domain = hostOf(url);
	if (!domain) throw new Error(`网址无效：${url || "（空）"}，需要 http/https 网址，参数写成 {参数名}`);

	// every {placeholder} in the URL is a parameter; declared ones keep their descriptions
	const params: SiteToolParam[] = (spec.params ?? [])
		.filter((p) => p?.name && /^\w+$/.test(p.name))
		.map((p) => ({ name: p.name, description: p.description?.trim() || p.name, required: p.required ?? true, ...(p.default ? { default: p.default } : {}) }));
	for (const [, name] of url.matchAll(PARAM_RE)) if (!params.some((p) => p.name === name)) params.push({ name, description: name, required: true });

	let linkPattern: string | undefined;
	if (spec.how === "url" && spec.linkPattern?.trim()) {
		try {
			new RegExp(spec.linkPattern);
			linkPattern = spec.linkPattern.trim();
		} catch {
			throw new Error(`linkPattern 不是有效的正则：${spec.linkPattern}`);
		}
	}

	let instructions: string | undefined;
	if (spec.how === "steps") {
		const steps = (spec.steps ?? []).map(stepText).filter(Boolean);
		if (!steps.length) throw new Error("how=steps 时要写 steps：在页面里一步步怎么做");
		instructions = [
			"按上次总结的步骤操作（页面和步骤对不上时以实际快照为准，做完后用 save_site_tool 的 replace 更新步骤）：",
			...steps.map((s, i) => `${i + 1}. ${s}`),
		].join("\n");
	} else if (!url.match(PARAM_RE) && !params.length) {
		throw new Error(`how=${spec.how} 的网址里要有 {参数}（如 {query}），否则就是一个固定地址，用不着存成工具`);
	}

	let items: SiteToolItems | undefined;
	if (spec.how === "api" && spec.items?.title?.trim()) {
		items = { path: spec.items.path?.trim() ?? "", title: spec.items.title.trim() };
		for (const key of ["url", "snippet", "image", "badge"] as const) {
			const value = spec.items[key]?.trim();
			if (value) items[key] = value;
		}
		const meta = spec.items.meta?.map((m) => m.trim()).filter(Boolean);
		if (meta?.length) items.meta = meta;
	}

	const target = spec.replace?.trim();
	const custom = existing.filter((t) => t.custom);
	let previous: SiteTool | undefined;
	if (target) {
		previous = custom.find((t) => t.id === target || agentToolName(t) === target);
		if (!previous) {
			const builtin = existing.find((t) => !t.custom && (t.id === target || agentToolName(t) === target));
			throw new Error(builtin ? `「${builtin.site} · ${builtin.action}」是内置工具，不能改写；请不带 replace 另存一个` : `没有名为 ${target} 的自建工具`);
		}
	} else {
		// the same site and action again: an update, not a second copy
		previous = custom.find((t) => t.domain === domain && t.action === action);
	}

	const brand = toolsForUrl(BUILTIN_TOOLS, `https://${domain}/`)[0];
	const changes = spec.how === "steps" && !!spec.changes;
	return {
		id: previous?.id ?? `custom-${domain.replace(/[^a-z0-9]/gi, "-")}-${Date.now().toString(36)}`,
		site,
		action,
		category: "我创建的",
		icon: brand?.icon ?? ([...site][0] ?? "?").toUpperCase(),
		color: brand?.color ?? siteColor(`https://${domain}/`),
		domain,
		description,
		example: spec.example?.trim() || `${site}${action}`,
		mode: spec.how === "steps" ? "app" : spec.how === "api" ? "api" : "tab",
		kind: changes ? "act" : spec.how === "steps" ? "app" : "read",
		url,
		params,
		items,
		linkPattern,
		waitFor: spec.how === "url" ? spec.waitFor?.trim() || undefined : undefined,
		instructions,
		confirm: changes || undefined,
		custom: true,
		learned: true,
		createdAt: previous?.createdAt,
	};
}
