import { describe, expect, it } from "vitest";
import fs from "node:fs";
import {
  getVercelDeploymentUpdateState,
  isVercelHostedHostname,
} from "./githubUpdateService";

describe("Vercel browser updater deployment verification", () => {
  it("recognizes Vercel production and preview hostnames", () => {
    expect(isVercelHostedHostname("jupa-sep.vercel.app")).toBe(true);
    expect(isVercelHostedHostname("juba-git-main-team.vercel.app")).toBe(true);
    expect(isVercelHostedHostname("VERCEL.APP")).toBe(true);
    expect(isVercelHostedHostname("localhost")).toBe(false);
    expect(isVercelHostedHostname("github.com")).toBe(false);
    expect(isVercelHostedHostname("notvercel.app.example.com")).toBe(false);
  });

  it("waits when GitHub has a newer release than the deployed Vercel build", () => {
    expect(getVercelDeploymentUpdateState("1.3.69", "1.3.70", "1.3.69")).toEqual({
      latestVersion: "1.3.70",
      hasUpdate: true,
      deploymentPending: true,
    });
  });

  it("allows refresh only after the deployed Vercel build contains the GitHub release", () => {
    expect(getVercelDeploymentUpdateState("1.3.69", "1.3.70", "1.3.70")).toEqual({
      latestVersion: "1.3.70",
      hasUpdate: true,
      deploymentPending: false,
    });
  });

  it("does not offer a refresh when the deployed site is still the current release", () => {
    expect(getVercelDeploymentUpdateState("1.3.69", "1.3.69", "1.3.69")).toEqual({
      latestVersion: "1.3.69",
      hasUpdate: false,
      deploymentPending: false,
    });
  });

  it("routes browser and local builds through the correct Jupa Sep project", () => {
    const viteConfig = fs.readFileSync("config/vite.config.ts", "utf8");
    expect(viteConfig).toContain('const VERCEL_SUPABASE_PROXY_URL = "https://jupa-sep.vercel.app";');
    expect(viteConfig).not.toContain("https://juba-aug.vercel.app");
  });

  it("keeps the data-sync button on the Vercel gateway only and removes the global update banner", () => {
    const navbar = fs.readFileSync("src/components/navigation/AppMainNavbar.tsx", "utf8");
    const adminShell = fs.readFileSync("src/routes/admin.tsx", "utf8");
    expect(navbar).toContain("syncNowWithCloud({ manual: true })");
    expect(navbar).not.toContain("githubUpdateService.checkForUpdates(true)");
    expect(navbar).not.toContain("githubUpdateService.performUpdate()");
    expect(navbar).toContain('<span>{isAr ? "مزامنة" : "Sync"}</span>');
    expect(adminShell).not.toContain("GitHubUpdateBanner");
  });

  it("shows a manual cash drawer control in restaurant and park cashiers", () => {
    const restaurantPos = fs.readFileSync("src/routes/pos.tsx", "utf8");
    const parkPos = fs.readFileSync("src/components/mall/ParkTicketsPOS.tsx", "utf8");
    expect(restaurantPos).toContain('data-testid="restaurant-open-cash-drawer"');
    expect(restaurantPos).toContain("openNetworkCashDrawerManually()");
    expect(parkPos).toContain('data-testid="park-open-cash-drawer"');
    expect(parkPos).toContain("openNetworkCashDrawerManually()");
  });

  it("uses Jupa Sep for the default restaurant QR menu URL", () => {
    const captainRoute = fs.readFileSync("src/routes/captain.tsx", "utf8");
    expect(captainRoute).toContain('const DEFAULT_CUSTOMER_MENU_URL = "https://jupa-sep.vercel.app";');
    expect(captainRoute).toContain('placeholder="https://jupa-sep.vercel.app"');
    expect(captainRoute).not.toContain("https://juba-aug.vercel.app");
  });

  it("deploys only main to Vercel to preserve the daily deployment quota", () => {
    const config = JSON.parse(fs.readFileSync("vercel.json", "utf8"));
    expect(config.git?.deploymentEnabled).toEqual({
      "**": false,
      main: true,
    });
  });

  it("uses Vercel Build Output API v3 with bundled Node 22 API functions and excludes /api/* and /server/* from SPA fallback", () => {
    const config = JSON.parse(fs.readFileSync("vercel.json", "utf8"));
    expect(config.framework).toBeNull();
    expect(config.outputDirectory).toBe(".vercel/output");

    const buildScript = fs.readFileSync("scripts/build-vercel-output.mjs", "utf8");
    expect(buildScript).toContain('"api/sync.ts"');
    expect(buildScript).toContain('"api/updates.ts"');
    expect(buildScript).toContain('"api/update/manifest.ts"');
    expect(buildScript).toContain('"api/update/publish.ts"');
    expect(buildScript).toContain('shouldAddHelpers: false');
    expect(buildScript).toContain('runtime: "nodejs22.x"');
    expect(buildScript).toContain('new Set(["server", "_redirects"])');
    expect(buildScript).toContain('src: "^/api(?:/.*)?$"');
    expect(buildScript).toContain('https://myqtvbfibvgxkqwxvuru.supabase.co');
  });
  it("declares Vercel output bundler dependencies and approves only esbuild's reviewed install script", () => {
    const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
    expect(pkg.dependencies?.esbuild).toBeTruthy();
    expect(pkg.allowScripts?.esbuild).toBe(true);
    expect(pkg.engines?.node).toBe(">=22.0.0 <25.0.0");
    expect(pkg.dependencies?.esbuild).not.toBe(pkg.devDependencies?.esbuild);
  });

});
