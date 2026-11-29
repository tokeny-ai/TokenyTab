import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const distDir = resolve(rootDir, "dist");
const releaseDir = resolve(rootDir, "release");

const pkg = JSON.parse(readFileSync(resolve(rootDir, "package.json"), "utf8"));
const publicManifest = JSON.parse(readFileSync(resolve(rootDir, "public/manifest.json"), "utf8"));

if (!pkg.version || pkg.version !== publicManifest.version) {
	console.error(
		`Version mismatch: package.json (${pkg.version}) !== public/manifest.json (${publicManifest.version})`,
	);
	process.exit(1);
}

const distManifestPath = resolve(distDir, "manifest.json");
if (!existsSync(distManifestPath)) {
	console.error("dist/manifest.json not found. Run `npm run build` first.");
	process.exit(1);
}

const distManifest = JSON.parse(readFileSync(distManifestPath, "utf8"));
if (distManifest.version !== pkg.version) {
	console.error(`Version mismatch: dist/manifest.json (${distManifest.version}) !== package.json (${pkg.version})`);
	process.exit(1);
}

mkdirSync(releaseDir, { recursive: true });

const zipName = `tokenytab-${pkg.version}.zip`;
const zipPath = resolve(releaseDir, zipName);
const checksumPath = resolve(releaseDir, "SHA256SUMS.txt");

rmSync(zipPath, { force: true });

if (process.platform === "win32") {
	const psScript = `Compress-Archive -Path '${distDir}\\*' -DestinationPath '${zipPath}' -Force`;
	execFileSync("powershell", ["-NoProfile", "-Command", psScript], { stdio: "inherit" });
} else {
	execFileSync("zip", ["-r", "-9", "-q", zipPath, "."], { cwd: distDir, stdio: "inherit" });
}

const zipBuffer = readFileSync(zipPath);
const sha256 = createHash("sha256").update(zipBuffer).digest("hex");
writeFileSync(checksumPath, `${sha256}  ${zipName}\n`, "utf8");

const sizeKB = (statSync(zipPath).size / 1024).toFixed(1);
console.log(`Packaged release/${zipName} (${sizeKB} KB)`);
console.log(`SHA-256: ${sha256}`);
