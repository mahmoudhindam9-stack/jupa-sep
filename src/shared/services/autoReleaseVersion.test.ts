import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect } from "vitest";
import {
  CURRENT_VERSION,
  incrementVersion,
  isNewerVersion,
  pickNextReleaseVersion,
} from "../config/version";
import { applyVersionBumpToFiles } from "../../../scripts/bump-version.mjs";

describe("Automatic Version Bump & GitHub Release Pipeline", () => {
  it("synchronizes the current release version across all app and desktop packager manifests", () => {
    const rootDir = process.cwd();
    const rootPkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
    const desktopPkg = JSON.parse(
      fs.readFileSync(path.join(rootDir, "installer", "desktop-shell", "package.json"), "utf8"),
    );
    const buildComplete = fs.readFileSync(
      path.join(rootDir, "scripts", "build-complete.js"),
      "utf8",
    );

    expect(CURRENT_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(rootPkg.version).toBe(CURRENT_VERSION);
    expect(desktopPkg.version).toBe(CURRENT_VERSION);
    expect(buildComplete).toContain(`let pkgVersion = "${CURRENT_VERSION}";`);
    expect(isNewerVersion("1.3.3", "1.3.2")).toBe(true);
  });

  it("keeps pre-bumped unreleased version or increments automatically past the highest GitHub tag", () => {
    // Case A: current 1.3.3 is not released yet (latest GitHub tag is v1.3.2) -> releases v1.3.3
    const firstPush = pickNextReleaseVersion({
      currentVersion: "1.3.3",
      existingTags: ["v1.3.0", "v1.3.1", "v1.3.2"],
    });
    expect(firstPush.nextVersion).toBe("1.3.3");
    expect(firstPush.tagName).toBe("v1.3.3");

    // Case B: v1.3.3 already exists on GitHub -> next push bumps to v1.3.4 automatically
    const secondPush = pickNextReleaseVersion({
      currentVersion: "1.3.3",
      existingTags: ["v1.3.1", "v1.3.2", "v1.3.3"],
    });
    expect(secondPush.nextVersion).toBe("1.3.4");
    expect(secondPush.tagName).toBe("v1.3.4");

    // Case C: remote GitHub tags moved ahead to v1.3.9 -> bumps to v1.3.10
    const behindLocal = pickNextReleaseVersion({
      currentVersion: "1.3.3",
      existingTags: ["v1.3.9", "v1.3.8"],
    });
    expect(behindLocal.nextVersion).toBe("1.3.10");
    expect(behindLocal.tagName).toBe("v1.3.10");

    expect(incrementVersion("1.3.9", "minor")).toBe("1.4.0");
    expect(incrementVersion("1.3.9", "major")).toBe("2.0.0");
  });

  it("updates package.json, desktop-shell/package.json, version.ts, and build-complete.js atomically", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "restocash-bump-test-"));
    try {
      fs.mkdirSync(path.join(tmp, "installer", "desktop-shell"), { recursive: true });
      fs.mkdirSync(path.join(tmp, "src", "shared", "config"), { recursive: true });
      fs.mkdirSync(path.join(tmp, "scripts"), { recursive: true });

      fs.writeFileSync(path.join(tmp, "package.json"), JSON.stringify({ version: "1.3.3" }));
      fs.writeFileSync(
        path.join(tmp, "installer", "desktop-shell", "package.json"),
        JSON.stringify({ version: "1.3.3" }),
      );
      fs.writeFileSync(
        path.join(tmp, "src", "shared", "config", "version.ts"),
        `export const CURRENT_VERSION = "1.3.3";\nexport const APP_RELEASE_NAME = "Restocash ERP v1.3.3";\nexport const BUILD_DATE = "2026-12-16";\n`,
      );
      fs.writeFileSync(
        path.join(tmp, "scripts", "build-complete.js"),
        `let pkgVersion = "1.3.3";\n`,
      );

      const res = applyVersionBumpToFiles(tmp, "1.3.4", "2026-12-17");
      expect(res.version).toBe("1.3.4");
      expect(res.updatedFiles).toEqual([
        "package.json",
        "installer/desktop-shell/package.json",
        "src/shared/config/version.ts",
        "scripts/build-complete.js",
      ]);

      expect(JSON.parse(fs.readFileSync(path.join(tmp, "package.json"), "utf8")).version).toBe(
        "1.3.4",
      );
      expect(
        JSON.parse(
          fs.readFileSync(path.join(tmp, "installer", "desktop-shell", "package.json"), "utf8"),
        ).version,
      ).toBe("1.3.4");
      const versionTs = fs.readFileSync(
        path.join(tmp, "src", "shared", "config", "version.ts"),
        "utf8",
      );
      expect(versionTs).toContain('CURRENT_VERSION = "1.3.4"');
      expect(versionTs).toContain('APP_RELEASE_NAME = "Restocash ERP v1.3.4"');
      expect(versionTs).toContain('BUILD_DATE = "2026-12-17"');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
