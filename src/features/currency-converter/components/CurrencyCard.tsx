import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, SlidersHorizontal, Trash2 } from 'lucide-react';
import { CurrencyCode, formatCanonicalWithCommas } from '../utils/numberFormat';
import { CurrencyFlag } from './CurrencyFlags';
import { AutoFitNumberInput } from './AutoFitNumberInput';

interface CurrencyCardProps {
  currency: CurrencyCode;
  name: string;
  symbol: string;
  canonicalValue: string;
  isActive: boolean;
  canRemove: boolean;
  missingRate: boolean;
  onEdit: () => void;
  onRemove: () => void;
  onFocus: () => void;
  onChangeCanonical: (canonical: string) => void;
}

export function CurrencyCard({
  currency,
  name,
  symbol,
  canonicalValue,
  isActive,
  canRemove,
  missingRate,
  onEdit,
  onRemove,
  onFocus,
  onChangeCanonical,
}: CurrencyCardProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const hasValue = canonicalValue.length > 0;

  const handleCardClick = (e: React.MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('button')) return;
    inputRef.current?.focus();
  };

  const handleCopy = async () => {
    if (!hasValue) return;
    const textToCopy = formatCanonicalWithCommas(canonicalValue);
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(textToCopy);
      } else {
        const helper = document.createElement('textarea');
        helper.value = textToCopy;
        helper.style.position = 'fixed';
        helper.style.opacity = '0';
        document.body.appendChild(helper);
        helper.select();
        document.execCommand('copy');
        document.body.removeChild(helper);
      }
      setCopied(true);
      if (copyTimerRef.current) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard blocked silently
    }
  };

  return (
    <section
      onClick={handleCardClick}
      aria-label={name}
      style={{
        backgroundColor: isActive ? 'var(--bg-card-active)' : 'var(--bg-card)',
        boxShadow: isActive ? 'var(--shadow-card-active)' : 'var(--shadow-card)',
        borderColor: isActive ? 'transparent' : 'var(--border-card)',
      }}
      className="flex-1 min-h-[82px] w-full rounded-2xl border px-3.5 sm:px-6 py-2.5 sm:py-4 flex flex-col justify-between gap-1.5 sm:gap-2 cursor-text transition-[box-shadow,background-color,border-color] duration-150"
    >
      {/* Top Row */}
      <div className="flex items-center justify-between gap-2 shrink-0 min-w-0">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <CurrencyFlag
            currency={currency}
            className="w-8 h-8 sm:w-10 sm:h-10"
          />
          <div className="min-w-0 flex flex-col sm:flex-row sm:items-baseline sm:gap-2">
            <h2 className="text-[15px] sm:text-lg font-bold leading-tight truncate text-[var(--text-primary)]">
              {name}
            </h2>
            <span className="font-num text-[11px] sm:text-xs font-semibold tracking-wide text-[var(--text-muted)] whitespace-nowrap leading-tight">
              {currency} · {symbol}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onEdit}
            aria-label={`Edit ${currency}`}
            style={{
              backgroundColor: 'var(--btn-surface)',
              color: 'var(--text-secondary)',
            }}
            className="focus-ring inline-flex items-center justify-center w-9 h-9 rounded-xl hover:bg-[var(--btn-surface-hover)] active:scale-95 transition-all cursor-pointer"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={handleCopy}
            disabled={!hasValue}
            aria-label={copied ? 'Copied' : `Copy ${currency}`}
            style={{
              backgroundColor: copied
                ? 'var(--accent-emerald-soft)'
                : 'var(--btn-surface)',
              color: copied ? 'var(--accent-emerald)' : 'var(--btn-text)',
            }}
            className="focus-ring inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl text-xs font-semibold whitespace-nowrap transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed hover:brightness-[0.97] cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 shrink-0" />
                <span>Copy</span>
              </>
            )}
          </button>

          {canRemove && (
            <button
              type="button"
              onClick={onRemove}
              aria-label={`Remove ${currency}`}
              style={{
                backgroundColor: 'var(--btn-surface)',
                color: 'var(--text-secondary)',
              }}
              className="focus-ring inline-flex items-center justify-center w-9 h-9 rounded-xl hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 active:scale-95 transition-all cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Value Row */}
      <div className="flex-1 min-h-0 flex flex-col justify-center gap-1">
        <AutoFitNumberInput
          id={`amount-${currency.toLowerCase()}`}
          inputRef={inputRef}
          canonicalValue={canonicalValue}
          onChangeCanonical={onChangeCanonical}
          onFocus={onFocus}
          placeholder="0"
          ariaLabel={name}
          isActive={isActive}
        />

        {missingRate && (
          <button
            type="button"
            onClick={onEdit}
            className="focus-ring self-start text-[11px] sm:text-xs font-semibold text-[var(--accent-gold-text)] hover:underline text-left leading-tight cursor-pointer"
          >
            Set rate
          </button>
        )}
      </div>
    </section>
  );
}
