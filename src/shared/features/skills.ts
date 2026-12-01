import { CARD_DESIGNER_SKILL_INSTRUCTION } from "../cardDsl";
import { getAll, newId, seedOnce } from "../db";
import type { Skill } from "../types";

const BUILTIN_SKILLS: Omit<Skill, "id">[] = [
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

let skillsSeeding: Promise<void> | undefined;

/** Built-in skills are seeded atomically once via seedOnce; new v2 built-ins are appended once for existing installs. */
export async function listSkills(): Promise<Skill[]> {
	skillsSeeding ??= (async () => {
		await seedOnce("skills-seeded", "skills", (existing) =>
			existing.length === 0 ? BUILTIN_SKILLS.map((s) => ({ ...s, id: newId() })) : [],
		);
		await seedOnce("skills-seeded-v4", "skills", (existing) => {
			const cardSkill = BUILTIN_SKILLS.find((s) => s.name === "桌面卡片");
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
	return `【技能：${skill.name}】\n${skill.instruction}${args ? `\n\n输入：\n${args}` : ""}`;
}

/** Compact skill directory injected into the system prompt so natural language also triggers user skills. */
export function formatSkillsForPrompt(skills: Skill[], maxChars = 1800): string {
	if (!skills.length) return "";
	const lines: string[] = [];
	let chars = 0;
	for (const s of skills) {
		const instr = s.instruction.replace(/\s+/g, " ").trim().slice(0, 140);
		const line = `- /${s.name}（${s.description}）：${instr}`;
		if (chars + line.length > maxChars) {
			lines.push(`- （其余 ${skills.length - lines.length} 个技能可通过「/技能名」调用）`);
			break;
		}
		lines.push(line);
		chars += line.length + 1;
	}
	return `用户已配置的技能（用户既可以用「/技能名」调用，也可以用自然语言提出同类需求，匹配时直接按对应技能流程执行）：\n${lines.join("\n")}`;
}
