import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

/**
 * Parses a version string such as "1.3.2", "v1.3.2", or "v1.3.2-beta" into [major, minor, patch].
 */
export function parseSemver(raw) {
  if (!raw || typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/^[vV]/, "").split("-")[0];
  const match = cleaned.match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function normalizeSemver(raw) {
  const parts = parseSemver(raw);
  if (!parts) return null;
  return `${parts[0]}.${parts[1]}.${parts[2]}`;
}

/**
 * Compares two semver strings. Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareSemver(a, b) {
  const pa = parseSemver(a) || [0, 0, 0];
  const pb = parseSemver(b) || [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    if (pa[i] > pb[i]) return 1;
    if (pa[i] < pb[i]) return -1;
  }
  return 0;
}

/**
 * Increments a semantic version string.
 */
export function incrementVersion(raw, part = "patch") {
  const parts = parseSemver(raw) || [1, 0, 0];
  if (part === "major") {
    return `${parts[0] + 1}.0.0`;
  }
  if (part === "minor") {
    return `${parts[0]}.${parts[1] + 1}.0`;
  }
  return `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
}

/**
 * Finds the highest valid semantic version from an array of tags or version strings.
 */
export function findHighestVersion(versions = []) {
  let highest = null;
  for (const raw of versions) {
    const norm = normalizeSemver(raw);
    if (!norm) continue;
    if (!highest || compareSemver(norm, highest) > 0) {
      highest = norm;
    }
  }
  return highest;
}

/**
 * Resolves the next release version given the local package.json version and existing Git tags.
 * If the current package.json version has not been tagged/released yet and forceBump is false,
 * keeps it so pre-bumped releases aren't skipped; otherwise increments from the highest known version.
 */
export function pickNextReleaseVersion({
  currentVersion,
  existingTags = [],
  part = "patch",
  forceBump = false,
}) {
  const normCurrent = normalizeSemver(currentVersion) || "1.0.0";
  const highestTag = findHighestVersion(existingTags);

  if (!highestTag) {
    const nextVersion = forceBump ? incrementVersion(normCurrent, part) : normCurrent;
    return {
      nextVersion,
      tagName: `v${nextVersion}`,
      bumped: nextVersion !== normCurrent,
      highestExistingTag: null,
    };
  }

  const cmp = compareSemver(normCurrent, highestTag);
  if (cmp > 0 && !forceBump) {
    return {
      nextVersion: normCurrent,
      tagName: `v${normCurrent}`,
      bumped: false,
      highestExistingTag: highestTag,
    };
  }

  const base = cmp >= 0 ? normCurrent : highestTag;
  const nextVersion = incrementVersion(base, part);
  return {
    nextVersion,
    tagName: `v${nextVersion}`,
    bumped: nextVersion !== normCurrent,
    highestExistingTag: highestTag,
  };
}

/**
 * Writes the target version consistently across package.json, installer/desktop-shell/package.json,
 * src/shared/config/version.ts, and scripts/build-complete.js.
 */
export function applyVersionBumpToFiles(rootDir, targetVersion, buildDate) {
  const norm = normalizeSemver(targetVersion);
  if (!norm) {
    throw new Error(`Invalid target semver version: "${targetVersion}"`);
  }
  const dateStr = buildDate || new Date().toISOString().slice(0, 10);
  const updatedFiles = [];

  // 1. Root package.json
  const rootPkgPath = path.join(rootDir, "package.json");
  if (fs.existsSync(rootPkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(rootPkgPath, "utf8"));
    pkg.version = norm;
    fs.writeFileSync(rootPkgPath, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");
    updatedFiles.push("package.json");
  }

  // 2. Desktop Electron packager package.json
  const desktopPkgPath = path.join(rootDir, "installer", "desktop-shell", "package.json");
  if (fs.existsSync(desktopPkgPath)) {
    const desktopPkg = JSON.parse(fs.readFileSync(desktopPkgPath, "utf8"));
    desktopPkg.version = norm;
    fs.writeFileSync(desktopPkgPath, `${JSON.stringify(desktopPkg, null, 2)}\n`, "utf8");
    updatedFiles.push("installer/desktop-shell/package.json");
  }

  // 3. Single source of truth version.ts
  const versionTsPath = path.join(rootDir, "src", "shared", "config", "version.ts");
  if (fs.existsSync(versionTsPath)) {
    let content = fs.readFileSync(versionTsPath, "utf8");
    content = content
      .replace(/export const CURRENT_VERSION = "[^"]+";/, `export const CURRENT_VERSION = "${norm}";`)
      .replace(
        /export const APP_RELEASE_NAME = "[^"]+";/,
        `export const APP_RELEASE_NAME = "Restocash ERP v${norm}";`,
      )
      .replace(/export const BUILD_DATE = "[^"]+";/, `export const BUILD_DATE = "${dateStr}";`);
    fs.writeFileSync(versionTsPath, content, "utf8");
    updatedFiles.push("src/shared/config/version.ts");
  }

  // 4. scripts/build-complete.js fallback version
  const buildCompletePath = path.join(rootDir, "scripts", "build-complete.js");
  if (fs.existsSync(buildCompletePath)) {
    let content = fs.readFileSync(buildCompletePath, "utf8");
    content = content.replace(/let pkgVersion = "[^"]+";/, `let pkgVersion = "${norm}";`);
    fs.writeFileSync(buildCompletePath, content, "utf8");
    updatedFiles.push("scripts/build-complete.js");
  }

  return {
    version: norm,
    tagName: `v${norm}`,
    buildDate: dateStr,
    updatedFiles,
  };
}

function runCli() {
  const args = process.argv.slice(2);
  let explicitVersion = "";
  let part = "patch";
  let forceBump = false;
  let buildDate = new Date().toISOString().slice(0, 10);
  let rootDir = process.cwd();

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--version" && args[i + 1]) {
      explicitVersion = args[++i];
    } else if (a === "--part" && args[i + 1]) {
      part = args[++i];
    } else if (a === "--force-bump") {
      forceBump = true;
    } else if (a === "--build-date" && args[i + 1]) {
      buildDate = args[++i];
    } else if (a === "--root" && args[i + 1]) {
      rootDir = path.resolve(args[++i]);
    }
  }

  const rootPkgPath = path.join(rootDir, "package.json");
  const currentPkg = fs.existsSync(rootPkgPath)
    ? JSON.parse(fs.readFileSync(rootPkgPath, "utf8"))
    : { version: "1.0.0" };

  let existingTags = [];
  if (fs.existsSync(path.join(rootDir, ".git"))) {
    try {
      const tagOut = execFileSync("git", ["tag", "-l", "v*"], {
        cwd: rootDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
      existingTags = tagOut
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
    } catch {
      existingTags = [];
    }
  }

  const resolved = explicitVersion
    ? {
        nextVersion: normalizeSemver(explicitVersion),
        tagName: `v${normalizeSemver(explicitVersion)}`,
        bumped: normalizeSemver(explicitVersion) !== normalizeSemver(currentPkg.version),
        highestExistingTag: findHighestVersion(existingTags),
      }
    : pickNextReleaseVersion({
        currentVersion: currentPkg.version,
        existingTags,
        part,
        forceBump,
      });

  const applied = applyVersionBumpToFiles(rootDir, resolved.nextVersion, buildDate);
  console.log(
    JSON.stringify({
      previousVersion: currentPkg.version,
      ...resolved,
      ...applied,
    }),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli();
}
