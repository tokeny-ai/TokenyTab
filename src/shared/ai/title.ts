// Conversation titles: after the first answer the model names the conversation, so the history list reads like topics
// ("新标签页的历史") instead of the first message ("写一篇大约 600 字的短文，介绍…").
import { completeText } from "./complete";

const MAX_TITLE = 20;

/** A short topic for a conversation from its first question and answer; undefined when the model gives nothing usable. */
export async function suggestTitle(question: string, answer: string, signal?: AbortSignal): Promise<string | undefined> {
	const reply = await completeText({
		signal,
		maxTokens: 60,
		tier: "fast",
		system: "你为一段对话起标题：说出用户想问或想做的事，像文件名一样的短语，不超过 12 个字，用用户的语言，例如「天空为什么是蓝色」「新标签页的发展史」「周报草稿」。不要写结论，不加引号、书名号或句号。只输出标题本身。",
		prompt: `用户：${question.slice(0, 600)}\n\n助手：${answer.slice(0, 800)}`,
	});
	const title = reply
		.split("\n")
		.map((l) => l.trim())
		.find(Boolean)
		?.replace(/^(标题|题目)\s*[:：]\s*/, "")
		.replace(/^[\s"'“”‘’「」『』《》#*]+|[\s"'“”‘’「」『』《》*。．.!！]+$/g, "")
		.slice(0, MAX_TITLE);
	return title || undefined;
}
