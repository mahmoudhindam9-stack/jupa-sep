/**
 * Restocash System Version & Configuration
 * Provides single source of truth for app version and GitHub repo metadata
 */

export const CURRENT_VERSION = "1.3.120";
export const APP_RELEASE_NAME = "Restocash ERP v1.3.120";
export const BUILD_DATE = "2026-12-21";
export const DEFAULT_GITHUB_REPO = "mahmoudhindam9-stack/jupa-sep";
export const DEFAULT_GITHUB_REPO_URL = "https://github.com/mahmoudhindam9-stack/jupa-sep.git";

/**
 * Normalizes version strings by trimming and stripping leading 'v'
 * e.g., "v1.2.1" -> "1.2.1"
 */
export function normalizeVersion(v: string | undefined | null): string {
  if (!v) return "0.0.0";
  return v.trim().replace(/^[vV]/, "").split("-")[0];
}

/**
 * Parses user input which can be a full GitHub clone URL or owner/repo format
 * e.g.:
 *  "https://github.com/mahmoudhindam9-stack/jupa-se.git" -> "mahmoudhindam9-stack/jupa-se"
 *  "github.com/mahmoudhindam9-stack/jupa-se" -> "mahmoudhindam9-stack/jupa-se"
 *  "mahmoudhindam9-stack/jupa-se" -> "mahmoudhindam9-stack/jupa-se"
 */
export function parseGitHubRepo(input: string | undefined | null): string {
  if (!input) return DEFAULT_GITHUB_REPO;
  let trimmed = input.trim();
  trimmed = trimmed.replace(/\.git$/i, "");
  trimmed = trimmed.replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, "");
  trimmed = trimmed.replace(/^git@github\.com:/i, "");
  trimmed = trimmed.replace(/^\/+|\/+$/g, "");
  return trimmed || DEFAULT_GITHUB_REPO;
}

/**
 * Compares two semantic version strings
 * Returns:
 *   1 if v1 > v2 (v1 is newer)
 *  -1 if v1 < v2 (v2 is newer)
 *   0 if equal
 */
export function compareVersions(v1: string, v2: string): number {
  const norm1 = normalizeVersion(v1);
  const norm2 = normalizeVersion(v2);

  const parts1 = norm1.split(".").map((n) => parseInt(n, 10) || 0);
  const parts2 = norm2.split(".").map((n) => parseInt(n, 10) || 0);

  const maxLen = Math.max(parts1.length, parts2.length, 3);
  for (let i = 0; i < maxLen; i++) {
    const p1 = parts1[i] ?? 0;
    const p2 = parts2[i] ?? 0;
    if (p1 > p2) return 1;
    if (p1 < p2) return -1;
  }
  return 0;
}

/**
 * Checks whether remote version is strictly newer than current version
 */
export function isNewerVersion(remoteVersion: string, current: string = CURRENT_VERSION): boolean {
  return compareVersions(remoteVersion, current) > 0;
}

export type VersionBumpPart = "patch" | "minor" | "major";

export function parseSemver(raw: string | undefined | null): [number, number, number] | null {
  if (!raw || typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/^[vV]/, "").split("-")[0];
  const match = cleaned.match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function normalizeSemver(raw: string | undefined | null): string | null {
  const parts = parseSemver(raw);
  if (!parts) return null;
  return `${parts[0]}.${parts[1]}.${parts[2]}`;
}

export function incrementVersion(
  raw: string | undefined | null,
  part: VersionBumpPart = "patch",
): string {
  const parts = parseSemver(raw) || [1, 0, 0];
  if (part === "major") return `${parts[0] + 1}.0.0`;
  if (part === "minor") return `${parts[0]}.${parts[1] + 1}.0`;
  return `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
}

export function findHighestVersion(versions: Array<string | undefined | null> = []): string | null {
  let highest: string | null = null;
  for (const raw of versions) {
    const norm = normalizeSemver(raw);
    if (!norm) continue;
    if (!highest || compareVersions(norm, highest) > 0) {
      highest = norm;
    }
  }
  return highest;
}

export function pickNextReleaseVersion(params: {
  currentVersion: string;
  existingTags?: string[];
  part?: VersionBumpPart;
  forceBump?: boolean;
}): {
  nextVersion: string;
  tagName: string;
  bumped: boolean;
  highestExistingTag: string | null;
} {
  const part: VersionBumpPart =
    params.part === "major" || params.part === "minor" ? params.part : "patch";
  const normCurrent = normalizeSemver(params.currentVersion) || "1.0.0";
  const highestTag = findHighestVersion(params.existingTags || []);

  if (!highestTag) {
    const nextVersion = params.forceBump ? incrementVersion(normCurrent, part) : normCurrent;
    return {
      nextVersion,
      tagName: `v${nextVersion}`,
      bumped: nextVersion !== normCurrent,
      highestExistingTag: null,
    };
  }

  const cmp = compareVersions(normCurrent, highestTag);
  if (cmp > 0 && !params.forceBump) {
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

