// Single source of truth: package.json "version".
//   node scripts/version.mjs          sync package-lock.json + public/manifest.json from package.json
//   node scripts/version.mjs --check  fail if any of them disagree
// `npm version <x>` runs the sync automatically through the "version" lifecycle script.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pkgPath = resolve(rootDir, "package.json");
const lockPath = resolve(rootDir, "package-lock.json");
const manifestPath = resolve(rootDir, "public/manifest.json");

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const MANIFEST_VERSION_LINE = /^(\t"version":\s*")[^"]*(")/m;

export function versionMismatches() {
	const pkg = readJson(pkgPath);
	const lock = readJson(lockPath);
	const manifest = readJson(manifestPath);
	const expected = pkg.version;
	const found = {
		"package-lock.json": lock.version,
		'package-lock.json packages[""]': lock.packages?.[""]?.version,
		"public/manifest.json": manifest.version,
	};
	const mismatches = Object.entries(found)
		.filter(([, version]) => version !== expected)
		.map(([file, version]) => `${file} (${version}) !== package.json (${expected})`);
	return { version: expected, mismatches };
}

function sync() {
	const version = readJson(pkgPath).version;
	if (!/^\d+\.\d+\.\d+$/.test(version)) {
		throw new Error(`package.json version "${version}" is not a Chrome-compatible X.Y.Z version`);
	}

	const lock = readJson(lockPath);
	lock.version = version;
	lock.packages[""].version = version;
	writeFileSync(lockPath, `${JSON.stringify(lock, null, "\t")}\n`, "utf8");

	const manifest = readFileSync(manifestPath, "utf8");
	if (!MANIFEST_VERSION_LINE.test(manifest)) throw new Error("public/manifest.json has no top-level version line");
	writeFileSync(manifestPath, manifest.replace(MANIFEST_VERSION_LINE, `$1${version}$2`), "utf8");

	console.log(`Synced version ${version} to package-lock.json and public/manifest.json`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	if (process.argv.includes("--check")) {
		const { version, mismatches } = versionMismatches();
		if (mismatches.length) {
			for (const line of mismatches) console.error(`Version mismatch: ${line}`);
			console.error("Run `node scripts/version.mjs` to sync from package.json.");
			process.exit(1);
		}
		console.log(`Version ${version} is in sync`);
	} else {
		sync();
	}
}
