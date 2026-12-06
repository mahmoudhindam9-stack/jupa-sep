import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearTempRolePreview,
  ENABLE_TEMP_ROLE_PREVIEW_SWITCHER,
  getTempRolePreviewId,
  getTempRolePreviewPreset,
  setTempRolePreview,
  TEMP_PREVIEW_ROLE_PRESETS,
} from "./tempRolePreview";

describe("Temporary Role Perspective Preview Switcher (Disabled)", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  afterEach(() => {
    clearTempRolePreview();
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  it("keeps the temporary preview switcher permanently disabled while retaining role presets for permission tiers", () => {
    expect(ENABLE_TEMP_ROLE_PREVIEW_SWITCHER).toBe(false);
    expect(TEMP_PREVIEW_ROLE_PRESETS.length).toBeGreaterThanOrEqual(8);

    setTempRolePreview("cashier");
    expect(getTempRolePreviewId()).toBeNull();
    expect(getTempRolePreviewPreset()).toBeNull();
  });
});
