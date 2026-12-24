import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CURRENCY_CATALOG, getCurrencyInfo } from './data/currencies';
import { convertCurrencyValues, isPositiveRate } from './utils/numberFormat';
import {
  CurrencyRateConfig,
  RateMode,
  fetchAllUsdRates,
  getEffectiveRate,
  loadPersistedState,
  savePersistedState,
} from './utils/ratesApi';
import { RatesTopBar } from './components/RatesTopBar';
import { CurrencyCard } from './components/CurrencyCard';
import { CurrencyModal, ModalState } from './components/CurrencyModal';
import './currency-converter.css';

export function CurrencyConverterApp({ onClose }: { onClose: () => void }) {
  const initial = useMemo(() => loadPersistedState(), []);

  const [activeCodes, setActiveCodes] = useState<string[]>(initial.activeCodes);
  const [configs, setConfigs] = useState<Record<string, CurrencyRateConfig>>(
    initial.configs
  );
  const [autoRates, setAutoRates] = useState<Record<string, string>>(
    initial.autoRates
  );
  const [updatedAt, setUpdatedAt] = useState<string | null>(initial.updatedAt);

  const [isFetching, setIsFetching] = useState<boolean>(false);
  const [fetchError, setFetchError] = useState<boolean>(false);
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const [activeCurrency, setActiveCurrency] = useState<string>(
    initial.activeCodes[0] ?? 'USD'
  );
  const [activeCanonical, setActiveCanonical] = useState<string>('');
  const [modal, setModal] = useState<ModalState>({ type: 'closed' });

  const isMountedRef = useRef<boolean>(true);
  const requestSeqRef = useRef<number>(0);

  // Persist currency list, per-currency modes/manual rates, and cached live rates
  useEffect(() => {
    savePersistedState({
      activeCodes,
      configs,
      autoRates,
      updatedAt,
    });
  }, [activeCodes, configs, autoRates, updatedAt]);

  const runFetchRates = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      setIsFetching(false);
      return;
    }

    setIsFetching(true);
    setFetchError(false);

    try {
      const result = await fetchAllUsdRates();
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;

      setAutoRates(result.rates);
      setUpdatedAt(result.fetchedAt);
      setFetchError(false);
      setIsOffline(false);
    } catch {
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;
      setFetchError(true);
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setIsOffline(true);
      }
    } finally {
      if (isMountedRef.current && seq === requestSeqRef.current) {
        setIsFetching(false);
      }
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    void runFetchRates();

    const handleOnline = () => {
      setIsOffline(false);
      void runFetchRates();
    };
    const handleOffline = () => {
      setIsOffline(true);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      isMountedRef.current = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [runFetchRates]);

  const effectiveRates = useMemo(() => {
    const map: Record<string, string> = { USD: '1' };
    for (const code of activeCodes) {
      if (code === 'USD') continue;
      map[code] = getEffectiveRate(code, configs, autoRates);
    }
    return map;
  }, [activeCodes, configs, autoRates]);

  const values = useMemo(
    () =>
      convertCurrencyValues(
        activeCurrency,
        activeCanonical,
        activeCodes,
        effectiveRates
      ),
    [activeCurrency, activeCanonical, activeCodes, effectiveRates]
  );

  const hasAnyAmount = useMemo(
    () => activeCodes.some((code) => (values[code] ?? '').length > 0),
    [activeCodes, values]
  );

  const canRemove = activeCodes.length > 2;
  const canAddMore = activeCodes.length < CURRENCY_CATALOG.length;

  const handleCurrencyChange = useCallback(
    (code: string, canonical: string) => {
      setActiveCurrency(code);
      setActiveCanonical(canonical);
    },
    []
  );

  const handleCurrencyFocus = useCallback(
    (code: string) => {
      if (code === activeCurrency) return;
      setActiveCurrency(code);
      setActiveCanonical(values[code] ?? '');
    },
    [activeCurrency, values]
  );

  const handleClearAll = useCallback(() => {
    setActiveCanonical('');
  }, []);

  const handleAddCurrency = useCallback(
    (code: string, mode: RateMode, manualRate: string) => {
      setActiveCodes((prev) => (prev.includes(code) ? prev : [...prev, code]));
      if (code !== 'USD') {
        setConfigs((prev) => ({
          ...prev,
          [code]: {
            mode,
            manualRate:
              mode === 'manual'
                ? manualRate
                : prev[code]?.manualRate ?? '',
          },
        }));
      }
    },
    []
  );

  const handleSaveCurrency = useCallback(
    (code: string, mode: RateMode, manualRate: string) => {
      if (code === 'USD') return;
      setConfigs((prev) => ({
        ...prev,
        [code]: {
          mode,
          manualRate:
            mode === 'manual'
              ? manualRate
              : prev[code]?.manualRate ?? '',
        },
      }));
    },
    []
  );

  const handleRemoveCurrency = useCallback(
    (code: string) => {
      if (activeCodes.length <= 2) return;
      const next = activeCodes.filter((item) => item !== code);
      setActiveCodes(next);
      if (activeCurrency === code) {
        const fallback = next[0];
        setActiveCurrency(fallback);
        setActiveCanonical(values[fallback] ?? '');
      }
    },
    [activeCodes, activeCurrency, values]
  );

  const handleRefreshRates = useCallback(() => {
    void runFetchRates();
  }, [runFetchRates]);

  return (
    <div
      className="currency-converter-shell h-full min-h-0 w-full overflow-hidden flex flex-col rounded-xl"
      style={{ backgroundColor: 'var(--bg-canvas)' }}
    >
      <RatesTopBar
        activeCodes={activeCodes}
        configs={configs}
        autoRates={autoRates}
        updatedAt={updatedAt}
        isFetching={isFetching}
        isOffline={isOffline}
        fetchError={fetchError}
        hasAnyAmount={hasAnyAmount}
        canAddMore={canAddMore}
        onEditCurrency={(code) => setModal({ type: 'edit', code })}
        onOpenAdd={() => setModal({ type: 'add' })}
        onRefreshRates={handleRefreshRates}
        onClearAllAmounts={handleClearAll}
        onClose={onClose}
      />

      <main className="flex-1 min-h-0 w-full px-3 sm:px-5 pt-2.5 sm:pt-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-5 flex flex-col overflow-hidden">
        <div className="max-w-5xl mx-auto w-full flex-1 min-h-0 flex flex-col gap-2.5 sm:gap-3.5 overflow-y-auto no-scrollbar">
          {activeCodes.map((code) => {
            const info = getCurrencyInfo(code);
            const missingRate =
              code !== 'USD' && !isPositiveRate(effectiveRates[code] ?? '');
            return (
              <CurrencyCard
                key={code}
                currency={code}
                name={info.name}
                symbol={info.symbol}
                canonicalValue={values[code] ?? ''}
                isActive={activeCurrency === code}
                canRemove={canRemove}
                missingRate={missingRate}
                onEdit={() => setModal({ type: 'edit', code })}
                onRemove={() => handleRemoveCurrency(code)}
                onFocus={() => handleCurrencyFocus(code)}
                onChangeCanonical={(canonical) =>
                  handleCurrencyChange(code, canonical)
                }
              />
            );
          })}
        </div>
      </main>

      <CurrencyModal
        modal={modal}
        activeCodes={activeCodes}
        configs={configs}
        autoRates={autoRates}
        isFetching={isFetching}
        onClose={() => setModal({ type: 'closed' })}
        onRefreshRates={handleRefreshRates}
        onAddCurrency={handleAddCurrency}
        onSaveCurrency={handleSaveCurrency}
        onRemoveCurrency={handleRemoveCurrency}
      />
    </div>
  );
}
