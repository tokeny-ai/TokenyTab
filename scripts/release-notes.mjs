import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(resolve(rootDir, "package.json"), "utf8"));

const SCOPE_LABELS = {
	cards: "卡片",
	card: "卡片",
	ai: "AI 模型",
	agent: "AI 智能体",
	ui: "界面",
	nav: "网站导航",
	tools: "网站工具",
	sitetools: "网站工具",
	docs: "文档",
	readme: "文档",
	ci: "构建与发布",
	release: "构建与发布",
	backup: "数据备份",
	sync: "云同步",
	settings: "设置",
	oauth: "OAuth 登录",
	weather: "天气",
};

function parseArgs(argv) {
	const args = {};
	for (let i = 0; i < argv.length; i++) {
		const token = argv[i];
		if (!token.startsWith("--")) continue;
		const key = token.slice(2);
		const next = argv[i + 1];
		if (next !== undefined && !next.startsWith("--")) {
			args[key] = next;
			i++;
		} else {
			args[key] = true;
		}
	}
	return args;
}

function git(args, allowFailure = false) {
	try {
		return execFileSync("git", args, { cwd: rootDir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
	} catch (err) {
		if (allowFailure) return "";
		throw err;
	}
}

function resolveRepo(cliRepo) {
	if (cliRepo) return cliRepo;
	if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
	const repoUrl = typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url ?? "";
	const match = repoUrl.match(/github\.com[:/]([^/]+\/[^/.]+?)(?:\.git)?$/);
	return match ? match[1] : "tokeny-ai/TokenyTab";
}

function resolveSha256(cliSha, zipName) {
	if (cliSha) return cliSha;
	const checksumPath = resolve(rootDir, "release/SHA256SUMS.txt");
	if (!existsSync(checksumPath)) return "";
	const lines = readFileSync(checksumPath, "utf8").split(/\r?\n/).filter(Boolean);
	const matched = lines.find((line) => line.includes(zipName)) ?? lines[0];
	return matched ? matched.trim().split(/\s+/)[0] : "";
}

function tagExists(tag) {
	return Boolean(git(["rev-parse", "--verify", "--quiet", `refs/tags/${tag}`], true));
}

function resolvePrevTag(ref, currentTag, cliPrevTag) {
	if (cliPrevTag) return cliPrevTag;
	const found = git(["describe", "--tags", "--abbrev=0", "--match", "v*", `${ref}^`], true);
	if (found && found !== currentTag) return found;
	return "";
}

const TRIVIAL_TAG_LINE = /^(?:(?:tokenytab|release)\s+)?v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/i;

function readCuratedNotes(tag) {
	// 1. Committed release notes file: release/notes/<tag>.md
	const filePath = resolve(rootDir, "release", "notes", `${tag}.md`);
	if (existsSync(filePath)) {
		const content = readFileSync(filePath, "utf8").trim();
		if (content) return { full: content, summary: "" };
	}

	// 2. Annotated git tag message:
	//    - If it contains markdown sections (e.g. `## 新增功能`), use it as full release notes (sub2api style).
	//    - If it is a short summary (e.g. `v0.6.5: ...`), keep it as the intro summary and still auto-generate sections.
	if (tagExists(tag)) {
		const objType = git(["cat-file", "-t", `refs/tags/${tag}`], true);
		if (objType === "tag") {
			const raw = git(["for-each-ref", "--format=%(contents)", `refs/tags/${tag}`], true).trim();
			const subject = git(["for-each-ref", "--format=%(contents:subject)", `refs/tags/${tag}`], true).trim();
			const bodyOnly = git(["for-each-ref", "--format=%(contents:body)", `refs/tags/${tag}`], true).trim();
			const effective = bodyOnly && TRIVIAL_TAG_LINE.test(subject) ? bodyOnly : raw;
			const nonEmptyLines = effective.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
			const isTrivial = nonEmptyLines.length === 0 || (nonEmptyLines.length === 1 && TRIVIAL_TAG_LINE.test(nonEmptyLines[0]));

			if (!isTrivial) {
				if (/^##\s+/m.test(effective)) {
					return { full: effective, summary: "" };
				}
				const cleanedSummary = effective.replace(/^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\s*[:：\-—]\s*/i, "").trim();
				return { full: "", summary: cleanedSummary };
			}
		}
	}

	return { full: "", summary: "" };
}

function cleanSubject(text) {
	return text
		.replace(/;\s*v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\s*$/i, "")
		.replace(/^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\s+/i, "")
		.trim();
}

function isPureReleaseCommit(subject) {
	return /^(?:chore(?:\(release\))?:\s*(?:bump version|release\b|v?\d+\.\d+\.\d+)|release\s+v?\d+\.\d+\.\d+)/i.test(
		subject.trim(),
	);
}

function parseCommit(raw) {
	const [hash, shortHash, subject = "", body = ""] = raw.split("\x1f");
	const cleanSub = subject.trim();
	const conv = cleanSub.match(/^([a-zA-Z]+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/);

	let type = "";
	let scope = "";
	let breaking = false;
	let description = cleanSub;

	if (conv) {
		type = conv[1].toLowerCase();
		scope = (conv[2] ?? "").trim();
		breaking = Boolean(conv[3]) || type === "breaking";
		description = cleanSubject(conv[4]);
	} else {
		description = cleanSubject(cleanSub);
		if (/^(?:breaking|破坏性变更|不兼容变更)\s*[:：]/i.test(description)) {
			breaking = true;
			description = description.replace(/^(?:breaking|破坏性变更|不兼容变更)\s*[:：]\s*/i, "").trim();
		}
	}

	const breakingNotes = [];
	const bullets = [];
	for (const line of body.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed) continue;
		const bcMatch = trimmed.match(/^(?:BREAKING(?:[ -]CHANGE)?|破坏性变更|不兼容变更|兼容性(?:变更|说明)?)\s*[:：]\s*(.+)$/i);
		if (bcMatch) {
			breaking = true;
			breakingNotes.push(bcMatch[1].trim());
			continue;
		}
		if (/^(?:Co-authored-by|Signed-off-by|Reviewed-by|Acked-by):/i.test(trimmed)) continue;
		const bulletMatch = trimmed.match(/^[-*]\s+(.+)$/);
		if (bulletMatch) {
			bullets.push(bulletMatch[1].trim());
		}
	}

	let category = "improvements";
	if (type === "breaking") {
		category = "breaking";
	} else if (type === "feat" || type === "feature") {
		category = "features";
	} else if (type === "fix" || type === "bugfix" || type === "hotfix") {
		category = "fixes";
	} else if (!type) {
		if (/^(?:fix|修复)/i.test(description)) category = "fixes";
		else if (/^(?:feat|add|新增)/i.test(description)) category = "features";
	}

	return {
		hash: hash?.trim() ?? "",
		shortHash: shortHash?.trim() ?? "",
		rawSubject: cleanSub,
		type,
		scope,
		description,
		bullets,
		breaking,
		breakingNotes,
		category,
	};
}

function readJsonAtRef(ref, filePath) {
	const content = git(["show", `${ref}:${filePath}`], true);
	if (!content) return null;
	try {
		return JSON.parse(content);
	} catch {
		return null;
	}
}

function detectCompatibilityChanges(prevTag, ref) {
	if (!prevTag) return [];
	const notes = [];
	const prevManifest = readJsonAtRef(prevTag, "public/manifest.json");
	const currManifest = readJsonAtRef(ref, "public/manifest.json");

	if (prevManifest && currManifest) {
		const prevMin = String(prevManifest.minimum_chrome_version ?? "");
		const currMin = String(currManifest.minimum_chrome_version ?? "");
		if (currMin && currMin !== prevMin) {
			notes.push(`**最低浏览器版本变更**：\`minimum_chrome_version\` 由 \`${prevMin || "未指定"}\` 调整为 \`${currMin}\``);
		}

		const prevPerms = new Set(prevManifest.permissions ?? []);
		const addedPerms = (currManifest.permissions ?? []).filter((p) => !prevPerms.has(p));
		if (addedPerms.length > 0) {
			notes.push(
				`**扩展权限变更**：新增必填权限 ${addedPerms.map((p) => `\`${p}\``).join("、")}（升级时浏览器可能会要求重新确认权限）`,
			);
		}

		const prevHosts = new Set(prevManifest.host_permissions ?? []);
		const addedHosts = (currManifest.host_permissions ?? []).filter((h) => !prevHosts.has(h));
		if (addedHosts.length > 0) {
			notes.push(
				`**站点访问权限变更**：新增 \`host_permissions\` ${addedHosts.map((h) => `\`${h}\``).join("、")}`,
			);
		}
	}

	const prevDb = git(["show", `${prevTag}:src/shared/db.ts`], true);
	const currDb = git(["show", `${ref}:src/shared/db.ts`], true);
	const prevDbVer = prevDb.match(/openDB<[^>]+>\(\s*["'][^"']+["']\s*,\s*(\d+)/)?.[1];
	const currDbVer = currDb.match(/openDB<[^>]+>\(\s*["'][^"']+["']\s*,\s*(\d+)/)?.[1];
	if (prevDbVer && currDbVer && Number(currDbVer) > Number(prevDbVer)) {
		notes.push(
			`**本地数据结构升级**：IndexedDB schema 由 v${prevDbVer} 升级为 v${currDbVer}（自动向前迁移，升级前建议先导出备份，不建议直接降级回旧版本）`,
		);
	}

	return notes;
}

function formatEntry(commit) {
	const scopeLabel = commit.scope ? (SCOPE_LABELS[commit.scope.toLowerCase()] ?? commit.scope) : "";
	const prefix = scopeLabel ? `**${scopeLabel}**：` : "";
	const mainLine = `- ${prefix}${commit.description} (\`${commit.shortHash}\`)`;
	if (commit.bullets.length === 0) return mainLine;
	const subLines = commit.bullets.map((b) => `  - ${b}`);
	return [mainLine, ...subLines].join("\n");
}

function buildChangelogFromGit(ref, prevTag) {
	const range = prevTag ? `${prevTag}..${ref}` : ref;
	let rawLog = git(["log", range, "--no-merges", "--format=%H%x1f%h%x1f%s%x1f%b%x1e"], true);
	if (!rawLog) {
		rawLog = git(["log", range, "--format=%H%x1f%h%x1f%s%x1f%b%x1e"], true);
	}

	const allCommits = rawLog
		.split("\x1e")
		.map((chunk) => chunk.trim())
		.filter(Boolean)
		.map(parseCommit);

	const meaningful = allCommits.filter((c) => !isPureReleaseCommit(c.rawSubject));
	const commits = meaningful.length > 0 ? meaningful : allCommits;

	const features = [];
	const improvements = [];
	const fixes = [];
	const breaking = [];

	for (const c of commits) {
		if (c.category === "features") features.push(formatEntry(c));
		else if (c.category === "fixes") fixes.push(formatEntry(c));
		else if (c.category === "improvements") improvements.push(formatEntry(c));

		if (c.breaking) {
			if (c.breakingNotes.length > 0) {
				for (const note of c.breakingNotes) breaking.push(`- ${note} (\`${c.shortHash}\`)`);
			} else {
				breaking.push(formatEntry(c));
			}
		}
	}

	for (const compatNote of detectCompatibilityChanges(prevTag, ref)) {
		breaking.push(`- ${compatNote}`);
	}

	const sections = [];
	if (features.length > 0) sections.push(`## 新增功能\n\n${features.join("\n")}`);
	if (improvements.length > 0) sections.push(`## 优化改进\n\n${improvements.join("\n")}`);
	if (fixes.length > 0) sections.push(`## Bug 修复\n\n${fixes.join("\n")}`);
	if (breaking.length > 0) sections.push(`## 破坏性变更\n\n${breaking.join("\n")}`);

	return sections.join("\n\n");
}

function main() {
	const args = parseArgs(process.argv.slice(2));
	const tag = String(args.tag || `v${pkg.version}`);
	const version = tag.replace(/^v/, "").split("-")[0];
	const zipName = String(args.zip || `tokenytab-${version}.zip`);
	const repo = resolveRepo(args.repo ? String(args.repo) : undefined);
	const sha256 = resolveSha256(args.sha256 ? String(args.sha256) : undefined, zipName);
	const ref = String(args.ref || (tagExists(tag) ? tag : "HEAD"));
	const prevTag = resolvePrevTag(ref, tag, args["prev-tag"] ? String(args["prev-tag"]) : undefined);

	const curated = readCuratedNotes(tag);
	const changelog = curated.full || buildChangelogFromGit(ref, prevTag);

	const parts = ["> AI 原生的新标签页个人工作台"];
	if (curated.summary) parts.push(curated.summary);
	if (changelog) parts.push(changelog);

	const installBlock = [
		"---",
		"",
		"## 安装方式（Chrome / Edge）",
		"",
		`1. 下载下方附件 \`${zipName}\` 并解压到本地目录。`,
		"2. 打开 `chrome://extensions`（Edge 打开 `edge://extensions`）并开启右上角 **开发者模式**。",
		"3. 点击 **加载已解压的扩展程序**，选择解压后的目录即可使用。",
	].join("\n");
	parts.push(installBlock);

	if (sha256) {
		parts.push(["## 校验信息", "", `- 文件：\`${zipName}\``, `- SHA-256：\`${sha256}\``].join("\n"));
	}

	if (prevTag) {
		parts.push(`**完整变更对比**：https://github.com/${repo}/compare/${prevTag}...${tag}`);
	}

	const output = `${parts.join("\n\n")}\n`;
	if (args.out) {
		writeFileSync(resolve(rootDir, String(args.out)), output, "utf8");
	} else {
		process.stdout.write(output);
	}
}

main();
