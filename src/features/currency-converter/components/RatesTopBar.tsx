import { Plus, RefreshCw, Trash2, WifiOff, AlertCircle, X } from 'lucide-react';
import { formatCanonicalWithCommas, isPositiveRate } from '../utils/numberFormat';
import {
  CurrencyRateConfig,
  formatLastUpdated,
  getEffectiveRate,
  getRateMode,
} from '../utils/ratesApi';

interface RatesTopBarProps {
  activeCodes: string[];
  configs: Record<string, CurrencyRateConfig>;
  autoRates: Record<string, string>;
  updatedAt: string | null;
  isFetching: boolean;
  isOffline: boolean;
  fetchError: boolean;
  hasAnyAmount: boolean;
  canAddMore: boolean;
  onEditCurrency: (code: string) => void;
  onOpenAdd: () => void;
  onRefreshRates: () => void;
  onClearAllAmounts: () => void;
  onClose: () => void;
}

export function RatesTopBar({
  activeCodes,
  configs,
  autoRates,
  updatedAt,
  isFetching,
  isOffline,
  fetchError,
  hasAnyAmount,
  canAddMore,
  onEditCurrency,
  onOpenAdd,
  onRefreshRates,
  onClearAllAmounts,
  onClose,
}: RatesTopBarProps) {
  const rateCodes = activeCodes.filter((code) => code !== 'USD');
  const formattedTime = formatLastUpdated(updatedAt);

  return (
    <header className="shrink-0 z-20 w-full select-none">
      {/* Main emerald top bar */}
      <div
        className="w-full px-3 sm:px-5 py-2.5 sm:py-3"
        style={{ backgroundColor: 'var(--bg-header)', color: 'var(--text-header)' }}
      >
        <div className="max-w-5xl mx-auto flex items-center gap-2 sm:gap-2.5 min-w-0">
          {/* Tappable rate pills for active currencies */}
          <div className="flex-1 min-w-0 flex items-center gap-2 overflow-x-auto no-scrollbar">
            {rateCodes.map((code) => {
              const mode = getRateMode(code, configs);
              const rate = getEffectiveRate(code, configs, autoRates);
              const hasRate = isPositiveRate(rate);

              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => onEditCurrency(code)}
                  style={{
                    backgroundColor: 'var(--bg-header-field)',
                    borderColor:
                      !hasRate || mode === 'manual'
                        ? 'rgba(200, 155, 60, 0.55)'
                        : 'var(--border-header-field)',
                  }}
                  className="focus-ring shrink-0 flex-1 min-w-[116px] max-w-[260px] h-11 sm:h-12 px-2.5 sm:px-3 rounded-xl border flex flex-col justify-center gap-0.5 text-left hover:bg-white/15 active:scale-[0.98] transition-all cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2 w-full min-w-0">
                    <span className="font-num text-[10px] sm:text-[11px] font-semibold text-[var(--text-header-muted)] whitespace-nowrap">
                      USD → {code}
                    </span>
                    <span
                      className={`text-[10px] font-semibold px-1.5 py-px rounded whitespace-nowrap shrink-0 leading-tight ${
                        mode === 'manual'
                          ? 'bg-[#C89B3C]/25 text-[#F4D99B]'
                          : 'bg-white/14 text-[#DCEFE7]'
                      }`}
                    >
                      {mode === 'manual' ? 'Manual' : 'Auto'}
                    </span>
                  </div>
                  <div className="font-num text-sm sm:text-base font-semibold leading-none text-white truncate">
                    {hasRate ? formatCanonicalWithCommas(rate) : '—'}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Primary top bar actions */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onRefreshRates}
              disabled={isFetching}
              aria-label="Refresh rates"
              style={{
                backgroundColor: 'var(--bg-header-field)',
                borderColor: 'var(--border-header-field)',
              }}
              className="focus-ring inline-flex items-center justify-center w-10 h-11 sm:w-11 sm:h-12 rounded-xl border text-white/90 hover:text-white hover:bg-white/16 active:scale-95 transition-all disabled:opacity-55 cursor-pointer"
            >
              <RefreshCw
                className={`w-4 h-4 ${isFetching ? 'animate-spin' : ''}`}
              />
            </button>

            <button
              type="button"
              onClick={onOpenAdd}
              disabled={!canAddMore}
              aria-label="Add currency"
              className="focus-ring inline-flex items-center justify-center gap-1 h-11 sm:h-12 px-3 sm:px-3.5 rounded-xl bg-[#C89B3C] hover:bg-[#b88d32] text-[#09211A] font-bold text-xs sm:text-sm whitespace-nowrap active:scale-95 transition-all disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span className="hidden sm:inline">Add</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close converter"
              title="Close converter"
              style={{
                backgroundColor: 'var(--bg-header-field)',
                borderColor: 'var(--border-header-field)',
              }}
              className="focus-ring inline-flex items-center justify-center w-10 h-11 sm:w-11 sm:h-12 rounded-xl border text-white/90 hover:text-white hover:bg-white/16 active:scale-95 transition-all cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Minimal status strip */}
      <div
        className="w-full px-3 sm:px-5 h-8 sm:h-9 flex items-center border-b"
        style={{
          backgroundColor: 'var(--bg-status)',
          borderColor: 'var(--border-status)',
        }}
      >
        <div className="max-w-5xl mx-auto w-full flex items-center justify-between gap-2 min-w-0 text-[11px] sm:text-xs">
          <div className="min-w-0 flex items-center gap-1.5 truncate">
            {isOffline ? (
              <span className="inline-flex items-center gap-1 text-[var(--accent-gold-text)] font-medium truncate">
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
                <span>Offline</span>
                {formattedTime ? <span className="font-num opacity-80">· {formattedTime}</span> : null}
              </span>
            ) : fetchError ? (
              <span className="inline-flex items-center gap-1 text-[var(--accent-gold-text)] font-medium truncate">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>Error</span>
                {formattedTime ? <span className="font-num opacity-80">· {formattedTime}</span> : null}
              </span>
            ) : formattedTime ? (
              <span className="font-num text-[var(--text-secondary)] truncate">
                {formattedTime}
              </span>
            ) : (
              <span className="text-[var(--text-muted)] truncate">—</span>
            )}
          </div>

          <button
            type="button"
            onClick={onClearAllAmounts}
            disabled={!hasAnyAmount}
            aria-label="Clear all"
            className="focus-ring shrink-0 inline-flex items-center gap-1 px-2.5 h-6 rounded-md font-semibold whitespace-nowrap transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed text-[var(--btn-text)] hover:bg-black/6 dark:hover:bg-white/8"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>
        </div>
      </div>
    </header>
  );
}
