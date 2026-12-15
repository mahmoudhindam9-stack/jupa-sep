export type RateCurrency = "EGP" | "SSP";

export interface LiveActualExchangeRates {
  USD: 1;
  EGP: number;
  SSP: number;
  SDG?: number;
  updatedAt: string;
  source: string;
}

export interface ManualRateOverrideEntry {
  enabled: boolean;
  rate: number;
  updatedAt: string;
}

export interface ManualExchangeRateOverrides {
  EGP?: ManualRateOverrideEntry;
  SSP?: ManualRateOverrideEntry;
}

export interface ExchangeRateDeviationInfo {
  currency: RateCurrency;
  enteredRate: number;
  actualRate: number;
  diffAmount: number;
  deviationRatio: number;
  deviationPercent: number;
  absDeviationPercent: number;
  isExceeding10Percent: boolean;
  direction: "higher" | "lower" | "equal";
  minAllowed10Percent: number;
  maxAllowed10Percent: number;
}

const LIVE_ACTUAL_RATES_KEY = "app_live_actual_exchange_rates_v1";
const MANUAL_RATE_OVERRIDES_KEY = "app_exchange_rate_manual_overrides_v1";
const APP_EXCHANGE_RATES_KEY = "app_exchange_rates";
const LIVE_INIT_FLAG_KEY = "app_live_rates_initialized_v1";

const DEFAULT_FALLBACK_ACTUAL_RATES: LiveActualExchangeRates = {
  USD: 1,
  EGP: 53.92,
  SSP: 6085.07,
  SDG: 600.2,
  updatedAt: new Date(0).toISOString(),
  source: "default-benchmark",
};

const LIVE_RATE_ENDPOINTS = [
  {
    name: "ExchangeRate-API (open.er-api)",
    url: "https://open.er-api.com/v6/latest/USD",
    extract: (data: any) => {
      const r = data?.rates;
      if (!r) return null;
      const egp = Number(r.EGP);
      const ssp = Number(r.SSP || r.SDG || 0);
      const sdg = Number(r.SDG || 0);
      if (egp > 1) {
        return {
          EGP: Number(egp.toFixed(2)),
          SSP: ssp > 1 ? Number(ssp.toFixed(2)) : DEFAULT_FALLBACK_ACTUAL_RATES.SSP,
          SDG: sdg > 1 ? Number(sdg.toFixed(2)) : undefined,
        };
      }
      return null;
    },
  },
  {
    name: "Currency-API CDN (jsdelivr)",
    url: "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json",
    extract: (data: any) => {
      const r = data?.usd;
      if (!r) return null;
      const egp = Number(r.egp);
      const ssp = Number(r.ssp || r.sdg || 0);
      const sdg = Number(r.sdg || 0);
      if (egp > 1) {
        return {
          EGP: Number(egp.toFixed(2)),
          SSP: ssp > 1 ? Number(ssp.toFixed(2)) : DEFAULT_FALLBACK_ACTUAL_RATES.SSP,
          SDG: sdg > 1 ? Number(sdg.toFixed(2)) : undefined,
        };
      }
      return null;
    },
  },
  {
    name: "Currency-API Mirror (Cloudflare)",
    url: "https://latest.currency-api.pages.dev/v1/currencies/usd.json",
    extract: (data: any) => {
      const r = data?.usd;
      if (!r) return null;
      const egp = Number(r.egp);
      const ssp = Number(r.ssp || r.sdg || 0);
      const sdg = Number(r.sdg || 0);
      if (egp > 1) {
        return {
          EGP: Number(egp.toFixed(2)),
          SSP: ssp > 1 ? Number(ssp.toFixed(2)) : DEFAULT_FALLBACK_ACTUAL_RATES.SSP,
          SDG: sdg > 1 ? Number(sdg.toFixed(2)) : undefined,
        };
      }
      return null;
    },
  },
];

export function getStoredActualExchangeRates(): LiveActualExchangeRates {
  if (typeof window === "undefined" || typeof localStorage === "undefined") {
    return { ...DEFAULT_FALLBACK_ACTUAL_RATES };
  }
  try {
    const raw = localStorage.getItem(LIVE_ACTUAL_RATES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (
        parsed &&
        typeof parsed.EGP === "number" &&
        parsed.EGP > 0 &&
        typeof parsed.SSP === "number" &&
        parsed.SSP > 0
      ) {
        return {
          USD: 1,
          EGP: Number(parsed.EGP),
          SSP: Number(parsed.SSP),
          SDG: parsed.SDG ? Number(parsed.SDG) : undefined,
          updatedAt: String(parsed.updatedAt || new Date().toISOString()),
          source: String(parsed.source || "cached"),
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_FALLBACK_ACTUAL_RATES };
}

export function getManualExchangeRateOverrides(): ManualExchangeRateOverrides {
  if (typeof window === "undefined" || typeof localStorage === "undefined") {
    return {};
  }
  try {
    const raw = localStorage.getItem(MANUAL_RATE_OVERRIDES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return {};
}

export function setManualExchangeRateOverride(
  currency: RateCurrency,
  rate: number | null,
): ManualExchangeRateOverrides {
  const current = getManualExchangeRateOverrides();
  const next: ManualExchangeRateOverrides = { ...current };

  if (rate === null || !(rate > 0)) {
    delete next[currency];
  } else {
    next[currency] = {
      enabled: true,
      rate: Number(rate),
      updatedAt: new Date().toISOString(),
    };
  }

  if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(MANUAL_RATE_OVERRIDES_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }
  return next;
}

export function checkExchangeRateDeviation(
  currency: RateCurrency,
  enteredRate: number,
  actualRatesInput?: Partial<LiveActualExchangeRates>,
): ExchangeRateDeviationInfo {
  const actuals = actualRatesInput || getStoredActualExchangeRates();
  const actualRate =
    Number(actuals[currency]) > 0
      ? Number(actuals[currency])
      : DEFAULT_FALLBACK_ACTUAL_RATES[currency];

  const cleanEntered = Number(enteredRate) || 0;
  const diffAmount = cleanEntered - actualRate;
  const deviationRatio = actualRate > 0 ? Math.abs(diffAmount) / actualRate : 0;
  const deviationPercent = actualRate > 0 ? (diffAmount / actualRate) * 100 : 0;
  const absDeviationPercent = Math.abs(deviationPercent);
  // Exceeds 10% threshold (using 10.0001 to avoid floating point boundary false positives at exact 10%)
  const isExceeding10Percent = cleanEntered > 0 && absDeviationPercent > 10.0001;

  const direction: "higher" | "lower" | "equal" =
    Math.abs(diffAmount) < 0.001 ? "equal" : diffAmount > 0 ? "higher" : "lower";

  return {
    currency,
    enteredRate: cleanEntered,
    actualRate,
    diffAmount: Number(diffAmount.toFixed(2)),
    deviationRatio,
    deviationPercent: Number(deviationPercent.toFixed(2)),
    absDeviationPercent: Number(absDeviationPercent.toFixed(2)),
    isExceeding10Percent,
    direction,
    minAllowed10Percent: Number((actualRate * 0.9).toFixed(2)),
    maxAllowed10Percent: Number((actualRate * 1.1).toFixed(2)),
  };
}

export function getFixedManualSspRate(): number {
  const overrides = getManualExchangeRateOverrides();
  if (overrides.SSP?.enabled && Number(overrides.SSP.rate) > 0) {
    return Number(overrides.SSP.rate);
  }
  if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
    try {
      const raw = localStorage.getItem(APP_EXCHANGE_RATES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const storedSsp = Number(parsed?.SSP);
        if (storedSsp > 0) {
          return storedSsp;
        }
      }
    } catch {
      // ignore storage errors
    }
  }
  return DEFAULT_FALLBACK_ACTUAL_RATES.SSP;
}

export function getEffectiveStoredExchangeRates(): { USD: 1; EGP: number; SSP: number } {
  const actuals = getStoredActualExchangeRates();
  const overrides = getManualExchangeRateOverrides();
  const manualSsp = getFixedManualSspRate();

  let storedEgp = 0;
  if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
    try {
      const raw = localStorage.getItem(APP_EXCHANGE_RATES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Number(parsed?.EGP) > 0) {
          storedEgp = Number(parsed.EGP);
        }
      }
    } catch {
      // ignore
    }
  }

  return {
    USD: 1,
    EGP:
      overrides.EGP?.enabled && Number(overrides.EGP.rate) > 0
        ? Number(overrides.EGP.rate)
        : Number(storedEgp || actuals.EGP || DEFAULT_FALLBACK_ACTUAL_RATES.EGP),
    SSP: manualSsp,
  };
}

let activeFetchPromise: Promise<LiveActualExchangeRates> | null = null;
let pollerStarted = false;

export async function syncLiveExchangeRates(options?: {
  forceResetOverrides?: boolean | RateCurrency;
}): Promise<LiveActualExchangeRates> {
  // Only EGP is auto-updated from live APIs; SSP stays strictly manual & fixed on the last entered value.
  if (options?.forceResetOverrides === true || options?.forceResetOverrides === "EGP") {
    setManualExchangeRateOverride("EGP", null);
  }

  if (!activeFetchPromise) {
    activeFetchPromise = (async () => {
      let fetched: LiveActualExchangeRates | null = null;

      for (const endpoint of LIVE_RATE_ENDPOINTS) {
        try {
          const controller =
            typeof AbortController !== "undefined" ? new AbortController() : null;
          const timer = controller ? setTimeout(() => controller.abort(), 6000) : null;
          const res = await fetch(endpoint.url, {
            method: "GET",
            headers: { Accept: "application/json" },
            signal: controller?.signal,
          });
          if (timer) clearTimeout(timer);
          if (!res.ok) continue;
          const json = await res.json();
          const extracted = endpoint.extract(json);
          if (extracted) {
            fetched = {
              USD: 1,
              EGP: extracted.EGP,
              SSP: extracted.SSP,
              SDG: extracted.SDG,
              updatedAt: new Date().toISOString(),
              source: endpoint.name,
            };
            break;
          }
        } catch {
          // Try next endpoint
        }
      }

      const resolvedActual = fetched || getStoredActualExchangeRates();

      if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
        try {
          localStorage.setItem(LIVE_ACTUAL_RATES_KEY, JSON.stringify(resolvedActual));
        } catch {
          // ignore
        }
      }

      return resolvedActual;
    })().finally(() => {
      activeFetchPromise = null;
    });
  }

  const actualRates = await activeFetchPromise;
  applyEffectiveRatesToAppStorage(actualRates);
  return actualRates;
}

export function applyEffectiveRatesToAppStorage(
  actualRatesInput?: LiveActualExchangeRates,
): { USD: number; EGP: number; SSP: number } {
  const actuals = actualRatesInput || getStoredActualExchangeRates();
  const overrides = getManualExchangeRateOverrides();

  if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
    try {
      const isInitialized = localStorage.getItem(LIVE_INIT_FLAG_KEY) === "1";
      if (!isInitialized) {
        localStorage.setItem(LIVE_INIT_FLAG_KEY, "1");
      }
    } catch {
      // ignore
    }
  }

  // EGP updates automatically from live actuals unless explicitly overridden.
  // SSP is strictly manual-only and permanently stays on the user's last entered value.
  const fixedManualSsp = getFixedManualSspRate();

  const nextEffective = {
    USD: 1,
    EGP:
      overrides.EGP?.enabled && overrides.EGP.rate > 0
        ? Number(overrides.EGP.rate)
        : Number(actuals.EGP),
    SSP: fixedManualSsp,
  };

  if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
    try {
      const prevRaw = localStorage.getItem(APP_EXCHANGE_RATES_KEY);
      const nextRaw = JSON.stringify(nextEffective);
      localStorage.setItem(APP_EXCHANGE_RATES_KEY, nextRaw);

      if (prevRaw !== nextRaw) {
        window.dispatchEvent(
          new CustomEvent("app_currency_changed", {
            detail: {
              ratesUpdated: true,
              liveSynced: true,
              exchangeRates: nextEffective,
              actualRates: actuals,
            },
          }),
        );
      }
      window.dispatchEvent(
        new CustomEvent("app_live_rates_updated", {
          detail: {
            exchangeRates: nextEffective,
            actualRates: actuals,
            overrides,
          },
        }),
      );
    } catch {
      // ignore
    }
  }

  return nextEffective;
}

export function startLiveExchangeRateAutoSync(): void {
  if (typeof window === "undefined" || pollerStarted) return;
  pollerStarted = true;

  // Immediate sync on startup
  void syncLiveExchangeRates();

  // Periodic background sync every 60 seconds
  window.setInterval(() => {
    if (typeof navigator === "undefined" || navigator.onLine !== false) {
      void syncLiveExchangeRates();
    }
  }, 60_000);

  // Instant sync when network reconnects or tab regains focus
  window.addEventListener("online", () => {
    void syncLiveExchangeRates();
  });
  window.addEventListener("focus", () => {
    void syncLiveExchangeRates();
  });
}
