// Right-click menu of a site tile (导航 grid, 网站 card): open it in different ways, copy its link, hand its AI tools
// to the composer, edit / remove it where the list is editable.
import { bi, getLocale } from "../../shared/i18n";
import { hostname } from "../../shared/nav";
import { toolDisplay } from "../../shared/sitetools/i18n";
import type { SiteTool } from "../../shared/sitetools/types";
import { toolReference } from "../chat/references";
import { copyText, type MenuSection } from "../shell/ContextMenu";
import { Icon } from "../shell/Icon";
import type { Reference } from "../thread/session";

export interface SiteMenuContext {
	/** 打开 replaces this tab (the new tab board) instead of opening a new one. */
	sameTab: boolean;
	toast: (text: string) => void;
	/** Enabled AI tools for this site. */
	tools: SiteTool[];
	/** Attach references to the composer. */
	mention: (refs: Reference[]) => void;
	edit?: () => void;
	remove?: () => void;
}

export function siteMenu(site: { title: string; url: string }, ctx: SiteMenuContext): MenuSection[] {
	const { url } = site;
	const locale = getLocale();
	const sections: MenuSection[] = [
		{
			title: `${site.title} · ${hostname(url)}`,
			link: true,
			items: [
				{ label: bi("打开", "Open", locale), icon: <Icon name="globe" size="s" />, run: () => void (ctx.sameTab ? chrome.tabs.update({ url }) : chrome.tabs.create({ url })) },
				{ label: bi("在新标签页打开", "Open in new tab", locale), icon: <Icon name="ext" size="s" />, run: () => void chrome.tabs.create({ url, active: false }) },
				{ label: bi("在新窗口打开", "Open in new window", locale), icon: <Icon name="monitor" size="s" />, run: () => void chrome.windows.create({ url }) },
				{ label: bi("复制链接", "Copy link", locale), icon: <Icon name="link" size="s" />, run: () => copyText(url, ctx.toast, bi("已复制链接", "Link copied", locale)) },
			],
		},
	];
	if (ctx.tools.length) {
		const first = toolDisplay(ctx.tools[0], locale);
		sections.push({
			items: [
				{
					label: bi(`让 AI 用 ${first.site}`, `Ask AI with ${first.site}`, locale),
					icon: <Icon name="zap" size="s" />,
					hint: ctx.tools.length > 1 ? bi(`${ctx.tools.length} 个工具`, `${ctx.tools.length} tools`, locale) : first.action,
					run: () => {
						ctx.mention(ctx.tools.map(toolReference));
						ctx.toast(bi(`已在输入框引用「${first.site}」，接着说要它做什么`, `Mentioned "${first.site}" — tell AI what to do`, locale));
					},
				},
			],
		});
	}
	const manage = [
		...(ctx.edit ? [{ label: bi("编辑", "Edit", locale), icon: <Icon name="pencil" size="s" />, run: ctx.edit }] : []),
		...(ctx.remove ? [{ label: bi("删除", "Remove", locale), icon: <Icon name="trash" size="s" />, danger: true, run: ctx.remove }] : []),
	];
	if (manage.length) sections.push({ items: manage });
	return sections;
}
