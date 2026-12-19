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

  it("deploys only main to Vercel to preserve the daily deployment quota", () => {
    const config = JSON.parse(fs.readFileSync("vercel.json", "utf8"));
    expect(config.git?.deploymentEnabled).toEqual({
      "**": false,
      main: true,
    });
  });
});
