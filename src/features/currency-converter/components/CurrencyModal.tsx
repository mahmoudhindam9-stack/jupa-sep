import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { CURRENCY_CATALOG, getCurrencyInfo } from '../data/currencies';
import {
  formatCanonicalWithCommas,
  isPositiveRate,
  normalizeNumericInput,
} from '../utils/numberFormat';
import { CurrencyRateConfig, RateMode } from '../utils/ratesApi';
import { CurrencyFlag } from './CurrencyFlags';

export type ModalState =
  | { type: 'closed' }
  | { type: 'add' }
  | { type: 'edit'; code: string };

interface CurrencyModalProps {
  modal: ModalState;
  activeCodes: string[];
  configs: Record<string, CurrencyRateConfig>;
  autoRates: Record<string, string>;
  isFetching: boolean;
  onClose: () => void;
  onRefreshRates: () => void;
  onAddCurrency: (code: string, mode: RateMode, manualRate: string) => void;
  onSaveCurrency: (code: string, mode: RateMode, manualRate: string) => void;
  onRemoveCurrency: (code: string) => void;
}

export function CurrencyModal({
  modal,
  activeCodes,
  configs,
  autoRates,
  isFetching,
  onClose,
  onRefreshRates,
  onAddCurrency,
  onSaveCurrency,
  onRemoveCurrency,
}: CurrencyModalProps) {
  const [search, setSearch] = useState('');
  const [selectedAddCode, setSelectedAddCode] = useState<string | null>(null);
  const [draftMode, setDraftMode] = useState<RateMode>('auto');
  const [draftRate, setDraftRate] = useState('');
  const rateInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const canRemove = activeCodes.length > 2;

  useEffect(() => {
    if (modal.type === 'add') {
      setSearch('');
      setSelectedAddCode(null);
      setDraftMode('auto');
      setDraftRate('');
      const t = window.setTimeout(() => searchInputRef.current?.focus(), 40);
      return () => window.clearTimeout(t);
    }

    if (modal.type === 'edit') {
      const code = modal.code;
      const cfg = configs[code];
      const mode: RateMode = code === 'USD' ? 'auto' : cfg?.mode ?? 'auto';
      setDraftMode(mode);
      setDraftRate(
        code === 'USD'
          ? '1'
          : mode === 'manual'
            ? cfg?.manualRate ?? ''
            : autoRates[code] ?? ''
      );
      if (code !== 'USD') {
        const t = window.setTimeout(() => rateInputRef.current?.focus(), 40);
        return () => window.clearTimeout(t);
      }
    }
  }, [modal, configs, autoRates]);

  // Keep draft synced when live auto rate arrives while editing in Auto mode
  useEffect(() => {
    if (modal.type === 'edit' && modal.code !== 'USD' && draftMode === 'auto') {
      setDraftRate(autoRates[modal.code] ?? '');
    } else if (modal.type === 'add' && selectedAddCode && selectedAddCode !== 'USD' && draftMode === 'auto') {
      setDraftRate(autoRates[selectedAddCode] ?? '');
    }
  }, [autoRates, draftMode, modal, selectedAddCode]);

  // Close on Escape
  useEffect(() => {
    if (modal.type === 'closed') return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [modal.type, onClose]);

  const availableCurrencies = useMemo(() => {
    const q = search.trim().toLowerCase();
    return CURRENCY_CATALOG.filter((item) => {
      if (activeCodes.includes(item.code)) return false;
      if (!q) return true;
      return (
        item.code.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q)
      );
    });
  }, [activeCodes, search]);

  if (modal.type === 'closed') return null;

  const currentCode = modal.type === 'edit' ? modal.code : selectedAddCode;
  const currentInfo = currentCode ? getCurrencyInfo(currentCode) : null;
  const isBaseUsd = currentCode === 'USD';
  const hasAutoRate = currentCode ? isPositiveRate(autoRates[currentCode] ?? '') : false;

  const handleSelectForAdd = (code: string) => {
    setSelectedAddCode(code);
    if (code === 'USD') {
      setDraftMode('auto');
      setDraftRate('1');
      return;
    }
    const autoVal = autoRates[code] ?? '';
    if (isPositiveRate(autoVal)) {
      setDraftMode('auto');
      setDraftRate(autoVal);
    } else {
      setDraftMode('manual');
      setDraftRate('');
    }
    window.setTimeout(() => rateInputRef.current?.focus(), 40);
  };

  const handleSwitchMode = (nextMode: RateMode) => {
    if (!currentCode || isBaseUsd) return;
    setDraftMode(nextMode);
    if (nextMode === 'auto') {
      setDraftRate(autoRates[currentCode] ?? '');
    } else {
      const existingManual = configs[currentCode]?.manualRate ?? '';
      setDraftRate(existingManual || autoRates[currentCode] || '');
      window.setTimeout(() => {
        rateInputRef.current?.focus();
        rateInputRef.current?.select();
      }, 20);
    }
  };

  const handleRateInputChange = (raw: string) => {
    const normalized = normalizeNumericInput(raw);
    setDraftMode('manual');
    setDraftRate(normalized);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentCode) return;

    if (modal.type === 'add') {
      onAddCurrency(currentCode, draftMode, draftRate);
    } else {
      onSaveCurrency(currentCode, draftMode, draftRate);
    }
    onClose();
  };

  const handleRemove = () => {
    if (!currentCode || !canRemove) return;
    onRemoveCurrency(currentCode);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
    >
      <div
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-card)',
          color: 'var(--text-primary)',
        }}
        className="w-full max-w-md max-h-[82dvh] rounded-2xl border shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div
          className="flex items-center justify-between gap-2 px-4 py-3 border-b shrink-0"
          style={{ borderColor: 'var(--border-card)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {modal.type === 'add' && selectedAddCode && (
              <button
                type="button"
                onClick={() => setSelectedAddCode(null)}
                aria-label="Back"
                className="focus-ring inline-flex items-center justify-center w-8 h-8 rounded-lg hover:bg-black/6 dark:hover:bg-white/8 cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            {modal.type === 'edit' && currentInfo ? (
              <div className="flex items-center gap-2.5 min-w-0">
                <CurrencyFlag currency={currentInfo.code} className="w-7 h-7" />
                <div className="min-w-0">
                  <h2 className="text-base font-bold leading-tight truncate">
                    {currentInfo.name}
                  </h2>
                </div>
                <span className="font-num text-xs font-semibold text-[var(--text-muted)] shrink-0">
                  {currentInfo.code}
                </span>
              </div>
            ) : (
              <h2 className="text-base font-bold truncate">
                {selectedAddCode && currentInfo ? currentInfo.code : 'Add currency'}
              </h2>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="focus-ring inline-flex items-center justify-center w-8 h-8 rounded-lg text-[var(--text-secondary)] hover:bg-black/6 dark:hover:bg-white/8 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Add Picker View */}
        {modal.type === 'add' && !selectedAddCode && (
          <div className="flex flex-col min-h-0 flex-1">
            <div className="p-3 border-b shrink-0" style={{ borderColor: 'var(--border-card)' }}>
              <div
                className="flex items-center gap-2 h-10 px-3 rounded-xl border focus-within:border-[var(--accent-emerald)]"
                style={{
                  backgroundColor: 'var(--btn-surface)',
                  borderColor: 'var(--border-card)',
                }}
              >
                <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search..."
                  aria-label="Search currency"
                  className="w-full min-w-0 bg-transparent border-0 outline-none text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                />
              </div>
            </div>

            <div className="overflow-y-auto flex-1 min-h-0 p-2 flex flex-col gap-0.5">
              {availableCurrencies.length === 0 ? (
                <div className="py-10 text-center text-sm text-[var(--text-muted)]">
                  No results
                </div>
              ) : (
                availableCurrencies.map((item) => {
                  const previewRate = item.code === 'USD' ? '1' : autoRates[item.code];
                  return (
                    <button
                      key={item.code}
                      type="button"
                      onClick={() => handleSelectForAdd(item.code)}
                      className="focus-ring w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left hover:bg-[var(--btn-surface)] active:scale-[0.99] transition-all cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <CurrencyFlag currency={item.code} className="w-8 h-8" />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                            {item.name}
                          </div>
                          <div className="font-num text-xs text-[var(--text-muted)]">
                            {item.code}
                          </div>
                        </div>
                      </div>
                      {previewRate && (
                        <span className="font-num text-xs font-medium text-[var(--text-secondary)] shrink-0">
                          {formatCanonicalWithCommas(previewRate)}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Configure / Edit View */}
        {currentCode && currentInfo && (modal.type === 'edit' || selectedAddCode) && (
          <form onSubmit={handleSubmit} className="p-4 flex flex-col gap-4">
            {modal.type === 'add' && (
              <div className="flex items-center gap-3">
                <CurrencyFlag currency={currentInfo.code} className="w-9 h-9" />
                <div className="min-w-0">
                  <div className="text-sm font-bold truncate">{currentInfo.name}</div>
                  <div className="font-num text-xs text-[var(--text-muted)]">
                    {currentInfo.code} · {currentInfo.symbol}
                  </div>
                </div>
              </div>
            )}

            {isBaseUsd ? (
              <div
                className="flex items-center justify-between px-3.5 h-12 rounded-xl border font-num text-base font-semibold"
                style={{
                  backgroundColor: 'var(--btn-surface)',
                  borderColor: 'var(--border-card)',
                }}
              >
                <span className="text-[var(--text-secondary)] text-sm">1 USD =</span>
                <span>1 USD</span>
              </div>
            ) : (
              <>
                {/* Auto / Manual Segmented Toggle */}
                <div
                  className="grid grid-cols-2 gap-1 p-1 rounded-xl"
                  style={{ backgroundColor: 'var(--btn-surface)' }}
                >
                  <button
                    type="button"
                    onClick={() => handleSwitchMode('auto')}
                    className={`focus-ring h-9 rounded-lg text-sm font-semibold transition-all cursor-pointer ${
                      draftMode === 'auto'
                        ? 'bg-[var(--bg-card)] text-[var(--accent-emerald)] shadow-sm'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Auto
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchMode('manual')}
                    className={`focus-ring h-9 rounded-lg text-sm font-semibold transition-all cursor-pointer ${
                      draftMode === 'manual'
                        ? 'bg-[var(--bg-card)] text-[var(--accent-gold-text)] shadow-sm'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Manual
                  </button>
                </div>

                {/* Rate Input */}
                <div
                  className="flex items-center gap-2 h-12 px-3.5 rounded-xl border focus-within:border-[var(--accent-emerald)]"
                  style={{
                    backgroundColor: 'var(--bg-card-active)',
                    borderColor:
                      draftMode === 'manual'
                        ? 'var(--accent-gold)'
                        : 'var(--border-card)',
                  }}
                >
                  <span className="font-num text-sm font-semibold text-[var(--text-muted)] whitespace-nowrap shrink-0">
                    1 USD =
                  </span>
                  <input
                    ref={rateInputRef}
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    spellCheck={false}
                    dir="ltr"
                    value={formatCanonicalWithCommas(draftRate)}
                    onChange={(e) => handleRateInputChange(e.target.value)}
                    placeholder={draftMode === 'auto' && !hasAutoRate ? '—' : '0.00'}
                    aria-label={`${currentInfo.code} rate per 1 USD`}
                    className="font-num w-full min-w-0 bg-transparent border-0 outline-none text-lg font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                  />
                  <span className="font-num text-xs font-semibold text-[var(--text-muted)] shrink-0">
                    {currentInfo.code}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftMode('auto');
                      onRefreshRates();
                    }}
                    disabled={isFetching}
                    aria-label="Refresh rate"
                    className="focus-ring inline-flex items-center justify-center w-8 h-8 -mr-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-black/6 dark:hover:bg-white/8 cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    <RefreshCw
                      className={`w-4 h-4 ${isFetching ? 'animate-spin' : ''}`}
                    />
                  </button>
                </div>
              </>
            )}

            {/* Action Buttons */}
            <div className="flex items-center justify-between gap-2 pt-1">
              {modal.type === 'edit' && canRemove ? (
                <button
                  type="button"
                  onClick={handleRemove}
                  className="focus-ring inline-flex items-center gap-1.5 h-10 px-3 rounded-xl text-sm font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Remove</span>
                </button>
              ) : (
                <div />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  style={{
                    backgroundColor: 'var(--btn-surface)',
                    color: 'var(--btn-text)',
                  }}
                  className="focus-ring h-10 px-4 rounded-xl text-sm font-semibold hover:brightness-[0.96] cursor-pointer transition-all"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="focus-ring h-10 px-5 rounded-xl text-sm font-semibold text-white bg-[#0B4F3F] hover:bg-[#083e31] active:scale-[0.98] cursor-pointer transition-all"
                >
                  {modal.type === 'add' ? 'Add' : 'Save'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
