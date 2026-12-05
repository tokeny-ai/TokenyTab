import { CARD_DESIGNER_SKILL_INSTRUCTION } from "../cardDsl";
import { getAll, newId, seedOnce } from "../db";
import { isEn } from "../i18n";
import type { Skill } from "../types";

const BUILTIN_SKILLS_ZH: Omit<Skill, "id">[] = [
	{
		name: "桌面卡片",
		description: "按组件规范设计高颜值、可交互、多尺寸自适应的桌面卡片并放到首页",
		instruction: CARD_DESIGNER_SKILL_INSTRUCTION,
	},
	{
		name: "周报",
		description: "根据本周浏览记录、完成的任务和收藏生成周报草稿",
		instruction:
			"生成本周周报草稿。步骤：1) search_history 查看近 7 天的工作相关页面；2) list_tasks(includeDone=true) 查看本周完成的任务；3) search_notes 查看本周收藏。输出 Markdown：本周完成 / 进行中 / 下周计划 / 风险。",
	},
	{
		name: "总结",
		description: "总结当前标签页",
		instruction: "调用 get_active_tab 读取当前页面，用 5 条要点总结，并给出 1 条我可以采取的行动。",
	},
	{
		name: "对比",
		description: "对比当前窗口所有标签页的方案/产品",
		instruction: "调用 list_tabs 找出当前窗口相关的页面，用 read_tabs 读取，输出对比表（维度自行判断，含价格/优缺点），最后给出推荐。",
	},
	{
		name: "翻译",
		description: "中英互译，保留术语",
		instruction: "把输入内容翻译成另一种语言（中文↔英文），保留专业术语原文，语气自然。",
	},
	{
		name: "邮件",
		description: "把要点写成得体的邮件",
		instruction: "把输入的要点写成一封简洁得体的邮件，给出主题行和正文。",
	},
];

const BUILTIN_SKILLS_EN: Omit<Skill, "id">[] = [
	{
		name: "Card",
		description: "Design a rich, interactive, responsive desktop card and pin it to Home",
		instruction: `${CARD_DESIGNER_SKILL_INSTRUCTION}\n\nIMPORTANT: Write the card title, subtitle, and all UI labels in clear, natural English matching the user's request.`,
	},
	{
		name: "Weekly",
		description: "Draft a weekly status report from history, completed tasks, and notes",
		instruction:
			"Draft a concise weekly report. Steps: 1) search_history for work-related pages over the past 7 days; 2) list_tasks(includeDone=true) for completed tasks; 3) search_notes for saved notes. Output Markdown with sections: Completed / In Progress / Next Week / Risks.",
	},
	{
		name: "Summarize",
		description: "Summarize the active browser tab into 5 key takeaways",
		instruction: "Call get_active_tab to read the active page, summarize it in 5 crisp bullet points, and suggest 1 concrete next action.",
	},
	{
		name: "Compare",
		description: "Compare products or options across open tabs in the current window",
		instruction: "Call list_tabs to find relevant tabs in the current window, read them with read_tabs, present a comparison table card (including pricing and pros/cons), and end with a clear recommendation.",
	},
	{
		name: "Translate",
		description: "Translate text naturally while preserving domain terminology",
		instruction: "Translate the input naturally into the requested language (or English if unspecified), keeping technical terms accurate.",
	},
	{
		name: "Email",
		description: "Turn bullet points into a crisp, well-toned email",
		instruction: "Turn the user's bullet points into a clear, polished email with a Subject line and concise body.",
	},
];

let skillsSeeding: Promise<void> | undefined;

/** Built-in skills are seeded atomically once via seedOnce; new v2 built-ins are appended once for existing installs. */
export async function listSkills(): Promise<Skill[]> {
	skillsSeeding ??= (async () => {
		const builtins = isEn() ? BUILTIN_SKILLS_EN : BUILTIN_SKILLS_ZH;
		await seedOnce("skills-seeded", "skills", (existing) =>
			existing.length === 0 ? builtins.map((s) => ({ ...s, id: newId() })) : [],
		);
		await seedOnce("skills-seeded-v14", "skills", (existing) => {
			const cardSkill = isEn()
				? BUILTIN_SKILLS_EN.find((s) => s.name === "Card")
				: BUILTIN_SKILLS_ZH.find((s) => s.name === "桌面卡片");
			if (!cardSkill) return [];
			const cur = existing.find((s) => s.name === cardSkill.name);
			if (!cur) return [{ ...cardSkill, id: newId() }];
			if (cur.instruction === cardSkill.instruction) return [];
			return [{ ...cur, description: cardSkill.description, instruction: cardSkill.instruction }];
		});
	})().catch((err: unknown) => {
		skillsSeeding = undefined;
		throw err;
	});
	await skillsSeeding;
	const skills = await getAll("skills");
	return skills.sort((a, b) => a.name.localeCompare(b.name));
}

/** The instruction for "/name args": a user skill or a built-in command. */
export function skillPrompt(skill: Pick<Skill, "name" | "instruction">, args: string): string {
	if (isEn()) return `[Skill: ${skill.name}]\n${skill.instruction}${args ? `\n\nInput:\n${args}` : ""}`;
	return `【技能：${skill.name}】\n${skill.instruction}${args ? `\n\n输入：\n${args}` : ""}`;
}

/** Compact skill directory injected into the system prompt so natural language also triggers user skills. */
export function formatSkillsForPrompt(skills: Skill[], maxChars = 1800): string {
	if (!skills.length) return "";
	const en = isEn();
	const lines: string[] = [];
	let chars = 0;
	for (const s of skills) {
		const instr = s.instruction.replace(/\s+/g, " ").trim().slice(0, 140);
		const line = en ? `- /${s.name} (${s.description}): ${instr}` : `- /${s.name}（${s.description}）：${instr}`;
		if (chars + line.length > maxChars) {
			lines.push(en ? `- (${skills.length - lines.length} more skills available via "/name")` : `- （其余 ${skills.length - lines.length} 个技能可通过「/技能名」调用）`);
			break;
		}
		lines.push(line);
		chars += line.length + 1;
	}
	return en
		? `Configured user skills (trigger via "/name" or matching natural language):\n${lines.join("\n")}`
		: `用户已配置的技能（用户既可以用「/技能名」调用，也可以用自然语言提出同类需求，匹配时直接按对应技能流程执行）：\n${lines.join("\n")}`;
}
