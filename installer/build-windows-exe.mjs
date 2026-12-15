#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const SHELL_DIR = path.join(__dirname, "desktop-shell");
const RELEASE_DIR = path.join(ROOT_DIR, "release");

const args = new Set(process.argv.slice(2));
const skipBuild = args.has("--skip-build");
const unpackedOnly = args.has("--dir");
const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";

function runOrExit(command, cmdArgs, cwd) {
  const result = spawnSync(command, cmdArgs, {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.status !== 0) {
    process.exit(result.status || 1);
  }
}

const rootPkgPath = path.join(ROOT_DIR, "package.json");
const shellPkgPath = path.join(SHELL_DIR, "package.json");
const rootPkg = JSON.parse(fs.readFileSync(rootPkgPath, "utf8"));
const shellPkg = JSON.parse(fs.readFileSync(shellPkgPath, "utf8"));

if (rootPkg?.version && shellPkg.version !== rootPkg.version) {
  shellPkg.version = rootPkg.version;
  fs.writeFileSync(shellPkgPath, JSON.stringify(shellPkg, null, 2) + "\n", "utf8");
  console.log(`[build-windows-exe] Synced desktop-shell version to ${rootPkg.version}`);
}

if (!skipBuild) {
  if (!fs.existsSync(path.join(ROOT_DIR, "node_modules"))) {
    console.log("[build-windows-exe] Installing root dependencies...");
    runOrExit(npmCmd, ["install", "--no-audit", "--no-fund"], ROOT_DIR);
  }
  console.log("[build-windows-exe] Building production SPA into dist/...");
  runOrExit(npmCmd, ["run", "build"], ROOT_DIR);
}

const distIndex = path.join(ROOT_DIR, "dist", "index.html");
if (!fs.existsSync(distIndex)) {
  console.error("[build-windows-exe] dist/index.html missing. Run `npm run build` first.");
  process.exit(1);
}

const hasBuilder = fs.existsSync(path.join(SHELL_DIR, "node_modules", "electron-builder"));
const hasElectron = fs.existsSync(path.join(SHELL_DIR, "node_modules", "electron"));
if (!hasBuilder || !hasElectron) {
  console.log("[build-windows-exe] Installing Electron & electron-builder inside desktop-shell...");
  runOrExit(npmCmd, ["install", "--no-audit", "--no-fund"], SHELL_DIR);
}

fs.mkdirSync(RELEASE_DIR, { recursive: true });

console.log(
  unpackedOnly
    ? "[build-windows-exe] Packaging unpacked Windows directory in release/..."
    : "[build-windows-exe] Building Windows Installer (.exe) and Portable (.exe) in release/...",
);

const builderArgs = unpackedOnly
  ? ["electron-builder", "--win", "--dir"]
  : ["electron-builder", "--win", "nsis", "portable"];
runOrExit(npxCmd, builderArgs, SHELL_DIR);

const exeFiles = fs
  .readdirSync(RELEASE_DIR)
  .filter((name) => name.toLowerCase().endsWith(".exe"))
  .map((name) => path.join(RELEASE_DIR, name));

if (exeFiles.length > 0) {
  console.log("[build-windows-exe] Generated Windows .exe artifacts:");
  for (const file of exeFiles) {
    console.log(`  - ${file}`);
  }
}
