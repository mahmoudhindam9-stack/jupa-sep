import { describe, it, expect, beforeEach } from "vitest";
import {
  checkExchangeRateDeviation,
  setManualExchangeRateOverride,
  getManualExchangeRateOverrides,
  applyEffectiveRatesToAppStorage,
} from "./liveExchangeRateService";

describe("liveExchangeRateService", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("flags a warning when edited rate exceeds +10% or -10% of actual live rate", () => {
    const actuals = { USD: 1 as const, EGP: 50, SSP: 6000 };

    // Within 10% (+8%)
    const within = checkExchangeRateDeviation("EGP", 54, actuals);
    expect(within.isExceeding10Percent).toBe(false);
    expect(within.absDeviationPercent).toBe(8);

    // Exactly 10% (+10%)
    const exact10 = checkExchangeRateDeviation("EGP", 55, actuals);
    expect(exact10.isExceeding10Percent).toBe(false);

    // Above 10% (+14%)
    const above10 = checkExchangeRateDeviation("EGP", 57, actuals);
    expect(above10.isExceeding10Percent).toBe(true);
    expect(above10.direction).toBe("higher");
    expect(above10.absDeviationPercent).toBe(14);

    // Below 10% (-15%) for SSP
    const below10Ssp = checkExchangeRateDeviation("SSP", 5100, actuals);
    expect(below10Ssp.isExceeding10Percent).toBe(true);
    expect(below10Ssp.direction).toBe("lower");
    expect(below10Ssp.absDeviationPercent).toBe(15);
  });

  it("applies live actual rates automatically unless manually overridden", () => {
    const liveActuals = {
      USD: 1 as const,
      EGP: 53.92,
      SSP: 6085.07,
      updatedAt: new Date().toISOString(),
      source: "test",
    };

    const synced = applyEffectiveRatesToAppStorage(liveActuals);
    expect(synced.EGP).toBe(53.92);
    expect(synced.SSP).toBe(6085.07);

    // Apply manual override to EGP
    setManualExchangeRateOverride("EGP", 60);
    expect(getManualExchangeRateOverrides().EGP?.rate).toBe(60);

    const withOverride = applyEffectiveRatesToAppStorage(liveActuals);
    expect(withOverride.EGP).toBe(60);
    expect(withOverride.SSP).toBe(6085.07);

    // Clear manual override -> returns to live actual rate
    setManualExchangeRateOverride("EGP", null);
    const restored = applyEffectiveRatesToAppStorage(liveActuals);
    expect(restored.EGP).toBe(53.92);
  });
});
