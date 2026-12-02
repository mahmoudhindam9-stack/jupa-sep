import { describe, expect, it } from "vitest";
import {
  oklabToSrgb,
  oklchToSrgb,
  transformCssForLegacyBrowsers,
} from "./legacyCssCompat";
import { isInternalSyncShiftRecord } from "@/features/shifts/services/shiftAuditService";

describe("legacyCssCompat", () => {
  it("converts oklch and oklab colors accurately to sRGB hex/rgba", () => {
    const white = oklchToSrgb(1, 0, 0);
    expect(white).toMatchObject({ r: 255, g: 255, b: 255, css: "#ffffff" });

    const black = oklabToSrgb(0, 0, 0);
    expect(black).toMatchObject({ r: 0, g: 0, b: 0, css: "#000000" });

    const input = `
      :root {
        --color-emerald-500: oklch(69.6% .17 162.48);
        --color-slate-900: oklch(20.8% .042 265.755);
        --tint: oklab(69.6% -0.16 0.05 / .25);
      }
    `;
    const output = transformCssForLegacyBrowsers(input);
    expect(output).not.toContain("oklch(");
    expect(output).not.toContain("oklab(");
    expect(output).toMatch(/--color-emerald-500:\s*#[0-9a-f]{6}/i);
    expect(output).toMatch(/--color-emerald-500-rgb:\s*\d+,\s*\d+,\s*\d+/);
    expect(output).toMatch(/--color-slate-900:\s*#[0-9a-f]{6}/i);
    expect(output).toMatch(/--tint:\s*rgba\(\d+,\s*\d+,\s*\d+,\s*0\.25\)/);
  });

  it("injects semantic RGB triplet variables for hex tokens and var aliases across themes", () => {
    const input = `
      :root {
        --primary: #065f46;
        --destructive: #dc2626;
        --color-primary: var(--primary);
        --color-white: #fff;
      }
      [data-theme="dark"] {
        --primary: #10b981;
      }
    `;
    const output = transformCssForLegacyBrowsers(input);
    expect(output).toMatch(/--primary-rgb:\s*6, 95, 70;/);
    expect(output).toMatch(/--destructive-rgb:\s*220, 38, 38;/);
    expect(output).toMatch(/--color-primary-rgb:\s*var\(--primary-rgb\);/);
    expect(output).toMatch(/--color-white-rgb:\s*255, 255, 255;/);
    expect(output).toMatch(/--primary-rgb:\s*16, 185, 129;/);
  });

  it("lowers Tailwind v4 color-mix(in oklab, ...) and unwraps @supports blocks", () => {
    const input = `
      .bg-destructive\\/10 {
        background-color: var(--destructive);
        @supports (color: color-mix(in lab, red, red)) {
          background-color: color-mix(in oklab, var(--destructive) 10%, transparent);
        }
      }
      .bg-primary\\/15 {
        background-color: var(--primary);
        @supports (color: color-mix(in lab, red, red)) {
          background-color: color-mix(in oklab, var(--primary) 15%, transparent);
        }
      }
      .shadow-primary\\/25 {
        --tw-shadow-color: color-mix(in oklab, var(--primary) 25%, transparent);
        @supports (color: color-mix(in lab, red, red)) {
          --tw-shadow-color: color-mix(in oklab, color-mix(in oklab, var(--primary) 25%, transparent) var(--tw-shadow-alpha), transparent);
        }
      }
    `;
    const output = transformCssForLegacyBrowsers(input);
    expect(output).not.toContain("color-mix(");
    expect(output).not.toContain("@supports");
    expect(output).toContain("background-color: rgba(var(--destructive-rgb), 0.1);");
    expect(output).toContain("background-color: rgba(var(--primary-rgb), 0.15);");
    expect(output).toContain("--tw-shadow-color: rgba(var(--primary-rgb), 0.25);");
  });

  it("keeps currentcolor color-mix guarded inside @supports", () => {
    const input = `
      .border-current\\/20 {
        border-color: currentcolor;
        @supports (color: color-mix(in lab, red, red)) {
          border-color: color-mix(in oklab, currentcolor 20%, transparent);
        }
      }
    `;
    const output = transformCssForLegacyBrowsers(input);
    expect(output).toContain("@supports");
    expect(output).toContain("currentcolor");
  });

  it("strips 'in oklab' / 'in oklch' gradient interpolation modifiers for older Chrome", () => {
    const input = `
      .bg-gradient-to-r {
        --tw-gradient-position: to right in oklab;
        background-image: linear-gradient(to right in oklab, #065f46, #047857);
      }
    `;
    const output = transformCssForLegacyBrowsers(input);
    expect(output).not.toContain("in oklab");
    expect(output).toContain("--tw-gradient-position: to right;");
    expect(output).toContain("linear-gradient(to right, #065f46, #047857)");
  });
});

describe("shiftAuditService internal sync shift filtering", () => {
  it("recognizes USERS_DIRECTORY_SYNC / GLOBAL_USERS_DIRECTORY_SYNC_V1 as internal sync records", () => {
    expect(
      isInternalSyncShiftRecord({
        shift_id: "GLOBAL_USERS_DIRECTORY_SYNC_V1",
        shift_number: "USERS_DIRECTORY_SYNC",
        cashier_name: "UsersDirectorySync",
      }),
    ).toBe(true);

    expect(
      isInternalSyncShiftRecord({
        id: "GLOBAL_USERS_DIRECTORY_SYNC_V1",
      }),
    ).toBe(true);

    expect(
      isInternalSyncShiftRecord({
        shift_id: "rest_shift_12345",
        shift_number: "R-2026-001",
        cashier_name: "أحمد كاشير",
      }),
    ).toBe(false);
  });
});
