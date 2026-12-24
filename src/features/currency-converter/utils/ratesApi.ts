import { DEFAULT_CURRENCY_CODES } from '../data/currencies';
import { formatFetchedRate, isPositiveRate, normalizeNumericInput } from './numberFormat';

export type RateMode = 'auto' | 'manual';

export interface CurrencyRateConfig {
  mode: RateMode;
  manualRate: string;
}

export interface PersistedAppState {
  activeCodes: string[];
  configs: Record<string, CurrencyRateConfig>;
  autoRates: Record<string, string>;
  updatedAt: string | null;
}

const STORAGE_KEY_V2 = 'currency_converter_state_v2';

// Legacy v1 keys for seamless migration
const LEGACY_KEYS = {
  EGP_RATE: 'currency_conv_usd_egp_rate',
  EGP_MODE: 'currency_conv_usd_egp_mode',
  EGP_AUTO_RATE: 'currency_conv_usd_egp_auto_rate',
  EGP_UPDATED_AT: 'currency_conv_usd_egp_updated_at',
  SSP_RATE: 'currency_conv_usd_ssp_rate',
} as const;

const PRIMARY_URL = 'https://open.er-api.com/v6/latest/USD';
const FALLBACK_URL =
  'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json';

function createDefaultState(): PersistedAppState {
  const autoRates: Record<string, string> = { USD: '1' };
  const configs: Record<string, CurrencyRateConfig> = {
    USD: { mode: 'auto', manualRate: '1' },
    SSP: { mode: 'manual', manualRate: '' },
    EGP: { mode: 'auto', manualRate: '' },
  };
  let updatedAt: string | null = null;

  // Migrate v1 saved rates if present
  try {
    const legacyEgpRate = normalizeNumericInput(localStorage.getItem(LEGACY_KEYS.EGP_RATE) ?? '');
    const legacyEgpAuto = normalizeNumericInput(localStorage.getItem(LEGACY_KEYS.EGP_AUTO_RATE) ?? '');
    const legacyEgpMode = localStorage.getItem(LEGACY_KEYS.EGP_MODE);
    const legacySspRate = normalizeNumericInput(localStorage.getItem(LEGACY_KEYS.SSP_RATE) ?? '');
    const legacyUpdated = localStorage.getItem(LEGACY_KEYS.EGP_UPDATED_AT);

    if (isPositiveRate(legacyEgpAuto)) {
      autoRates.EGP = legacyEgpAuto;
    } else if (isPositiveRate(legacyEgpRate) && legacyEgpMode !== 'manual') {
      autoRates.EGP = legacyEgpRate;
    }

    if (legacyEgpMode === 'manual' && isPositiveRate(legacyEgpRate)) {
      configs.EGP = { mode: 'manual', manualRate: legacyEgpRate };
    }

    if (legacySspRate) {
      configs.SSP = { mode: 'manual', manualRate: legacySspRate };
    }

    if (legacyUpdated) {
      updatedAt = legacyUpdated;
    }
  } catch {
    // Storage unavailable
  }

  return {
    activeCodes: [...DEFAULT_CURRENCY_CODES],
    configs,
    autoRates,
    updatedAt,
  };
}

export function loadPersistedState(): PersistedAppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_V2);
    if (!raw) {
      return createDefaultState();
    }

    const parsed = JSON.parse(raw) as Partial<PersistedAppState>;
    const activeCodes =
      Array.isArray(parsed.activeCodes) && parsed.activeCodes.length >= 2
        ? Array.from(new Set(parsed.activeCodes.filter((c): c is string => typeof c === 'string')))
        : [...DEFAULT_CURRENCY_CODES];

    const configs: Record<string, CurrencyRateConfig> = {};
    if (parsed.configs && typeof parsed.configs === 'object') {
      for (const [code, cfg] of Object.entries(parsed.configs)) {
        if (cfg && typeof cfg === 'object') {
          configs[code] = {
            mode: cfg.mode === 'manual' ? 'manual' : 'auto',
            manualRate: typeof cfg.manualRate === 'string' ? normalizeNumericInput(cfg.manualRate) : '',
          };
        }
      }
    }

    const autoRates: Record<string, string> = { USD: '1' };
    if (parsed.autoRates && typeof parsed.autoRates === 'object') {
      for (const [code, val] of Object.entries(parsed.autoRates)) {
        if (typeof val === 'string' && isPositiveRate(val)) {
          autoRates[code] = val;
        }
      }
    }

    return {
      activeCodes: activeCodes.length >= 2 ? activeCodes : [...DEFAULT_CURRENCY_CODES],
      configs,
      autoRates,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
    };
  } catch {
    return createDefaultState();
  }
}

export function savePersistedState(state: PersistedAppState): void {
  try {
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 7000): Promise<unknown> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return await response.json();
  } finally {
    window.clearTimeout(timer);
  }
}

export interface FetchAllRatesResult {
  rates: Record<string, string>;
  source: 'primary' | 'fallback';
  fetchedAt: string;
}

/**
 * Fetches all live rates relative to 1 USD from primary API with jsDelivr CDN fallback.
 */
export async function fetchAllUsdRates(): Promise<FetchAllRatesResult> {
  // Primary: open.er-api.com
  try {
    const data = (await fetchJsonWithTimeout(PRIMARY_URL)) as {
      rates?: Record<string, number>;
    };
    if (data?.rates && typeof data.rates === 'object') {
      const normalized: Record<string, string> = { USD: '1' };
      for (const [code, value] of Object.entries(data.rates)) {
        if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
          normalized[code.toUpperCase()] = formatFetchedRate(value);
        }
      }
      if (Object.keys(normalized).length > 10) {
        return {
          rates: normalized,
          source: 'primary',
          fetchedAt: new Date().toISOString(),
        };
      }
    }
  } catch {
    // Fall back to CDN source
  }

  // Fallback: @fawazahmed0/currency-api
  const fallbackData = (await fetchJsonWithTimeout(FALLBACK_URL)) as {
    usd?: Record<string, number>;
  };
  if (fallbackData?.usd && typeof fallbackData.usd === 'object') {
    const normalized: Record<string, string> = { USD: '1' };
    for (const [code, value] of Object.entries(fallbackData.usd)) {
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        normalized[code.toUpperCase()] = formatFetchedRate(value);
      }
    }
    if (Object.keys(normalized).length > 10) {
      return {
        rates: normalized,
        source: 'fallback',
        fetchedAt: new Date().toISOString(),
      };
    }
  }

  throw new Error('Failed to fetch exchange rates');
}

export function getEffectiveRate(
  code: string,
  configs: Record<string, CurrencyRateConfig>,
  autoRates: Record<string, string>
): string {
  if (code === 'USD') return '1';
  const cfg = configs[code];
  if (cfg?.mode === 'manual') {
    return cfg.manualRate;
  }
  return autoRates[code] ?? '';
}

export function getRateMode(
  code: string,
  configs: Record<string, CurrencyRateConfig>
): RateMode {
  if (code === 'USD') return 'auto';
  return configs[code]?.mode ?? 'auto';
}

export function formatLastUpdated(isoString: string | null): string {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';

  const now = new Date();
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  const timeStr = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);

  if (isToday) {
    return timeStr;
  }

  const dateStr = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
  }).format(date);

  return `${dateStr} · ${timeStr}`;
}
