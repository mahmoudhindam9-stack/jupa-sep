import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import {
  checkExchangeRateDeviation,
  setManualExchangeRateOverride,
  getManualExchangeRateOverrides,
  applyEffectiveRatesToAppStorage,
  getEffectiveStoredExchangeRates,
  syncLiveExchangeRates,
} from "./liveExchangeRateService";

describe("liveExchangeRateService", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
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

  it("updates USD->EGP automatically from live rates unless manually overridden", () => {
    const liveActuals = {
      USD: 1 as const,
      EGP: 53.92,
      SSP: 130.5,
      updatedAt: new Date().toISOString(),
      source: "test",
    };

    const synced = applyEffectiveRatesToAppStorage(liveActuals);
    expect(synced.EGP).toBe(53.92);

    // Next live update automatically updates EGP
    const nextLive = {
      ...liveActuals,
      EGP: 51.45,
      SSP: 140.0,
    };
    const autoUpdated = applyEffectiveRatesToAppStorage(nextLive);
    expect(autoUpdated.EGP).toBe(51.45);

    // Apply manual override to EGP
    setManualExchangeRateOverride("EGP", 60);
    expect(getManualExchangeRateOverrides().EGP?.rate).toBe(60);

    const withOverride = applyEffectiveRatesToAppStorage(nextLive);
    expect(withOverride.EGP).toBe(60);

    // Clear EGP override -> returns to live auto-updated rate
    setManualExchangeRateOverride("EGP", null);
    const restored = applyEffectiveRatesToAppStorage(nextLive);
    expect(restored.EGP).toBe(51.45);
  });

  it("keeps USD->SSP strictly manual and permanently fixed on the last entered value across live syncs", async () => {
    // User enters SSP manually
    setManualExchangeRateOverride("SSP", 4750);

    // Simulate live API returning completely different SSP & updated EGP
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          rates: { EGP: 50.85, SSP: 130.25 },
        }),
      }),
    );

    await syncLiveExchangeRates();
    const afterAutoSync = getEffectiveStoredExchangeRates();
    expect(afterAutoSync.EGP).toBe(50.85);
    expect(afterAutoSync.SSP).toBe(4750);

    // Even when forceResetOverrides: true is invoked (e.g. clicking refresh), EGP resets to live while SSP stays fixed
    setManualExchangeRateOverride("EGP", 70);
    await syncLiveExchangeRates({ forceResetOverrides: true });
    const afterForceRefresh = getEffectiveStoredExchangeRates();
    expect(afterForceRefresh.EGP).toBe(50.85);
    expect(afterForceRefresh.SSP).toBe(4750);

    // User updates SSP manually again to a new value -> stays fixed on the new value
    setManualExchangeRateOverride("SSP", 5200);
    applyEffectiveRatesToAppStorage({
      USD: 1,
      EGP: 52.1,
      SSP: 999,
      updatedAt: new Date().toISOString(),
      source: "test-api",
    });
    const afterSecondEdit = getEffectiveStoredExchangeRates();
    expect(afterSecondEdit.EGP).toBe(52.1);
    expect(afterSecondEdit.SSP).toBe(5200);
  });

  it("preserves previously stored SSP in app_exchange_rates even without an explicit override record", () => {
    localStorage.setItem("app_exchange_rates", JSON.stringify({ USD: 1, EGP: 49, SSP: 4600 }));

    const effective = applyEffectiveRatesToAppStorage({
      USD: 1,
      EGP: 51.2,
      SSP: 130,
      updatedAt: new Date().toISOString(),
      source: "test-api",
    });

    expect(effective.EGP).toBe(51.2);
    expect(effective.SSP).toBe(4600);
  });
});
