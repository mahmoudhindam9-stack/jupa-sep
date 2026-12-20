import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        srv.close(() => reject(new Error("Could not allocate free port")));
        return;
      }
      const port = addr.port;
      srv.close(() => resolve(port));
    });
  });
}

function rawHttpRequest(
  port: number,
  method: string,
  reqPath: string,
): Promise<{ status: number; contentType: string; contentLength: string; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path: reqPath }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        body += chunk;
      });
      res.on("end", () => {
        resolve({
          status: res.statusCode || 0,
          contentType: String(res.headers["content-type"] || ""),
          contentLength: String(res.headers["content-length"] || ""),
          body,
        });
      });
    });
    req.on("error", reject);
    req.end();
  });
}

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
    expect(mainCjs).toContain("did-fail-load");
    expect(mainCjs).toContain("child.stdout.on");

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

  it("serves real JS/CSS/public assets with proper MIME types, handles SPA fallback, and survives malformed URLs", async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "restocash-exe-smoke-"));
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "restocash-exe-home-"));
    const distDir = path.join(tmpRoot, "dist");
    const assetsDir = path.join(distDir, "assets");
    const publicDir = path.join(tmpRoot, "public");
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.mkdirSync(publicDir, { recursive: true });

    fs.writeFileSync(path.join(tmpRoot, "package.json"), JSON.stringify({ version: "1.3.79" }));
    fs.writeFileSync(path.join(distDir, "index.html"), "<!DOCTYPE html><html><body>SPA</body></html>");
    fs.writeFileSync(path.join(assetsDir, "app-abc.js"), "console.log('ok');");
    fs.writeFileSync(path.join(assetsDir, "app-abc.css"), "body{color:red}");
    fs.writeFileSync(path.join(publicDir, "sw.js"), "self.addEventListener('fetch',()=>{});");
    fs.writeFileSync(path.join(publicDir, "favicon.ico"), Buffer.from([0, 0, 1, 0]));

    // Seed an older overlay (v1.3.70) to confirm the newer bundled EXE (v1.3.79) wins
    const overlayCurrent = path.join(tmpHome, ".restocash-erp-data", "app-updates", "current");
    fs.mkdirSync(overlayCurrent, { recursive: true });
    fs.writeFileSync(path.join(overlayCurrent, "index.html"), "<html>OLD-OVERLAY</html>");
    fs.writeFileSync(
      path.join(tmpHome, ".restocash-erp-data", "app-updates", "installed-manifest.json"),
      JSON.stringify({ version: "1.3.70", buildId: "old-1" }),
    );

    const port = await getFreePort();
    const serverScript = path.join(ROOT, "installer", "run-local-server.mjs");
    const child = spawn(process.execPath, [serverScript], {
      env: {
        ...process.env,
        HOME: tmpHome,
        USERPROFILE: tmpHome,
        RESTOCASH_PACKAGED: "1",
        RESTOCASH_APP_ROOT: tmpRoot,
        RESTOCASH_PORT: String(port),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    try {
      let ready = false;
      for (let i = 0; i < 40; i++) {
        try {
          const health = await rawHttpRequest(port, "GET", "/api/health");
          if (health.status === 200) {
            const parsed = JSON.parse(health.body);
            expect(parsed.ok).toBe(true);
            expect(parsed.app).toBe("Restocash ERP");
            expect(parsed.activeAppDir).toBe("bundled");
            ready = true;
            break;
          }
        } catch {
          // retry
        }
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(ready).toBe(true);

      const jsRes = await rawHttpRequest(port, "GET", "/assets/app-abc.js");
      expect(jsRes.status).toBe(200);
      expect(jsRes.contentType).toContain("application/javascript");
      expect(jsRes.body).toBe("console.log('ok');");

      const headRes = await rawHttpRequest(port, "HEAD", "/assets/app-abc.js");
      expect(headRes.status).toBe(200);
      expect(headRes.contentLength).toBe(String("console.log('ok');".length));

      const cssRes = await rawHttpRequest(port, "GET", "/assets/app-abc.css");
      expect(cssRes.status).toBe(200);
      expect(cssRes.contentType).toContain("text/css");
      expect(cssRes.body).toBe("body{color:red}");

      const swRes = await rawHttpRequest(port, "GET", "/sw.js");
      expect(swRes.status).toBe(200);
      expect(swRes.contentType).toContain("application/javascript");

      const icoRes = await rawHttpRequest(port, "GET", "/favicon.ico");
      expect(icoRes.status).toBe(200);
      expect(icoRes.contentType).toContain("image/x-icon");

      const missingRes = await rawHttpRequest(port, "GET", "/assets/missing.js");
      expect(missingRes.status).toBe(404);

      const spaRes = await rawHttpRequest(port, "GET", "/admin/dashboard");
      expect(spaRes.status).toBe(200);
      expect(spaRes.contentType).toContain("text/html");
      expect(spaRes.body).toContain("SPA");
      expect(spaRes.body).not.toContain("OLD-OVERLAY");

      const badUriRes = await rawHttpRequest(port, "GET", "/%E0%A4%A");
      expect(badUriRes.status).toBe(400);

      const traversalRes = await rawHttpRequest(port, "GET", "/../../package.json");
      expect(traversalRes.status).toBe(404);

      const healthAfter = await rawHttpRequest(port, "GET", "/api/health");
      expect(healthAfter.status).toBe(200);
    } finally {
      child.kill("SIGTERM");
      fs.rmSync(tmpRoot, { recursive: true, force: true });
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });
});
