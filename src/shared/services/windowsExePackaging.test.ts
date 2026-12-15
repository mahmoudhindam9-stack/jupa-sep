import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

describe("Windows standalone EXE packaging integrity", () => {
  it("configures electron-builder with NSIS Setup and Portable x64 EXE targets", () => {
    const shellPkgPath = path.join(ROOT, "installer", "desktop-shell", "package.json");
    const rootPkgPath = path.join(ROOT, "package.json");

    expect(fs.existsSync(shellPkgPath)).toBe(true);
    const shellPkg = JSON.parse(fs.readFileSync(shellPkgPath, "utf8"));
    const rootPkg = JSON.parse(fs.readFileSync(rootPkgPath, "utf8"));

    expect(shellPkg.main).toBe("main.cjs");
    expect(shellPkg.version).toBe(rootPkg.version);
    expect(rootPkg.scripts["build:win-exe"]).toBe("node installer/build-windows-exe.mjs");
    expect(shellPkg.devDependencies?.electron).toBeTruthy();
    expect(shellPkg.devDependencies?.["electron-builder"]).toBeTruthy();

    const winTargets = shellPkg.build?.win?.target?.map((t: { target: string }) => t.target) || [];
    expect(winTargets).toContain("nsis");
    expect(winTargets).toContain("portable");

    const iconFile = path.resolve(
      path.join(ROOT, "installer", "desktop-shell"),
      shellPkg.build.win.icon,
    );
    expect(fs.existsSync(iconFile)).toBe(true);
    expect(shellPkg.build?.nsis?.createDesktopShortcut).toBe(true);
    expect(shellPkg.build?.nsis?.createStartMenuShortcut).toBe(true);
  });

  it("includes required extraResources and valid entrypoint scripts", () => {
    const shellPkg = JSON.parse(
      fs.readFileSync(path.join(ROOT, "installer", "desktop-shell", "package.json"), "utf8"),
    );
    const resources: Array<{ from: string; to: string }> = shellPkg.build?.extraResources || [];
    const resourceTargets = resources.map((r) => r.to);

    expect(resourceTargets).toContain("dist");
    expect(resourceTargets).toContain("public");
    expect(resourceTargets).toContain("installer/run-local-server.mjs");
    expect(resourceTargets).toContain("installer/assets");
    expect(resourceTargets).toContain("package.json");

    for (const res of resources) {
      if (res.to === "dist") continue; // generated during npm run build
      const resolved = path.resolve(path.join(ROOT, "installer", "desktop-shell"), res.from);
      expect(fs.existsSync(resolved)).toBe(true);
    }
  });

  it("runs local server inside packaged EXE without external Node.js or Program Files writes", () => {
    const mainCjs = fs.readFileSync(
      path.join(ROOT, "installer", "desktop-shell", "main.cjs"),
      "utf8",
    );
    const serverMjs = fs.readFileSync(
      path.join(ROOT, "installer", "run-local-server.mjs"),
      "utf8",
    );

    expect(mainCjs).toContain("app.isPackaged");
    expect(mainCjs).toContain('ELECTRON_RUN_AS_NODE: "1"');
    expect(mainCjs).toContain("process.execPath");
    expect(mainCjs).toContain("stopManagedServer()");

    expect(serverMjs).toContain('process.env.RESTOCASH_PACKAGED === "1"');
    expect(serverMjs).toContain('IS_PACKAGED ? path.join(VAULT_DIR, "updater.log")');
    expect(serverMjs).toContain("packaged_exe_release_available");
    expect(serverMjs).toContain("/api/scanner/scan");
    expect(serverMjs).toContain("/api/lan/status");
    expect(serverMjs).toContain("/api/local-vault");
  });

  it("provides one-click Windows EXE batch builder and GitHub Actions workflow", () => {
    const batPath = path.join(ROOT, "Build Windows EXE.bat");
    const wfPath = path.join(ROOT, ".github", "workflows", "build-windows-exe.yml");

    expect(fs.existsSync(batPath)).toBe(true);
    expect(fs.existsSync(wfPath)).toBe(true);

    const wfContent = fs.readFileSync(wfPath, "utf8");
    expect(wfContent).toContain("windows-latest");
    expect(wfContent).toContain("node installer/build-windows-exe.mjs --skip-build");
    expect(wfContent).toContain("Restocash-ERP-Windows-EXE");
  });
});
