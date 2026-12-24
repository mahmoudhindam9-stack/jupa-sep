import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  countNumericCharsBefore,
  findCursorForNumericCount,
  formatCanonicalWithCommas,
  normalizeNumericInput,
} from '../utils/numberFormat';

interface AutoFitNumberInputProps {
  id: string;
  canonicalValue: string;
  onChangeCanonical: (canonical: string) => void;
  onFocus?: () => void;
  placeholder?: string;
  ariaLabel: string;
  isActive: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}

const MIN_FONT_PX = 13;
const MAX_FONT_PX_DESKTOP = 68;
const MAX_FONT_PX_MOBILE = 48;

let measureCanvas: HTMLCanvasElement | null = null;

function measureTextWidth(text: string, fontSizePx: number, fontWeight = 600): number {
  if (typeof document === 'undefined') return text.length * fontSizePx * 0.6;
  if (!measureCanvas) {
    measureCanvas = document.createElement('canvas');
  }
  const ctx = measureCanvas.getContext('2d');
  if (!ctx) return text.length * fontSizePx * 0.6;
  ctx.font = `${fontWeight} ${fontSizePx}px "IBM Plex Sans", system-ui, sans-serif`;
  // Add small safety cushion for tabular-nums spacing across browsers
  return ctx.measureText(text).width * 1.035;
}

export function AutoFitNumberInput({
  id,
  canonicalValue,
  onChangeCanonical,
  onFocus,
  placeholder = '0',
  ariaLabel,
  isActive,
  inputRef,
}: AutoFitNumberInputProps) {
  const internalRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pendingCursorCountRef = useRef<number | null>(null);
  const [fontSize, setFontSize] = useState<number>(MAX_FONT_PX_MOBILE);

  const formattedValue = formatCanonicalWithCommas(canonicalValue);

  const setRefs = useCallback(
    (el: HTMLInputElement | null) => {
      internalRef.current = el;
      if (inputRef) {
        (inputRef as React.MutableRefObject<HTMLInputElement | null>).current = el;
      }
    },
    [inputRef]
  );

  const recomputeFontSize = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width <= 0) return;

    const isWide = width >= 460;
    const heightCap = height > 0 ? Math.max(MIN_FONT_PX, Math.min(height * 0.78, MAX_FONT_PX_DESKTOP)) : MAX_FONT_PX_DESKTOP;
    const maxPx = Math.min(isWide ? MAX_FONT_PX_DESKTOP : MAX_FONT_PX_MOBILE, heightCap);

    const textToMeasure = formattedValue || placeholder;
    if (!textToMeasure || textToMeasure === placeholder) {
      setFontSize(Math.round(maxPx));
      return;
    }

    const availableWidth = Math.max(80, width - 6);
    const widthAtMax = measureTextWidth(textToMeasure, maxPx, 600);
    if (widthAtMax <= availableWidth) {
      setFontSize(Math.round(maxPx));
      return;
    }

    const scaled = Math.floor((availableWidth / widthAtMax) * maxPx);
    const clamped = Math.max(MIN_FONT_PX, Math.min(Math.round(maxPx), scaled));
    setFontSize(clamped);
  }, [formattedValue, placeholder]);

  useLayoutEffect(() => {
    recomputeFontSize();
  }, [recomputeFontSize]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const observer = new ResizeObserver(() => {
      recomputeFontSize();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [recomputeFontSize]);

  // Re-measure once custom webfonts finish loading
  useEffect(() => {
    if (typeof document !== 'undefined' && 'fonts' in document) {
      document.fonts.ready.then(() => {
        recomputeFontSize();
      });
    }
  }, [recomputeFontSize]);

  // Restore caret position after auto-formatting commas or converting Arabic digits
  useLayoutEffect(() => {
    const el = internalRef.current;
    if (!el || pendingCursorCountRef.current === null) return;
    if (document.activeElement !== el) {
      pendingCursorCountRef.current = null;
      return;
    }
    const nextPos = findCursorForNumericCount(
      formattedValue,
      pendingCursorCountRef.current
    );
    pendingCursorCountRef.current = null;
    try {
      el.setSelectionRange(nextPos, nextPos);
    } catch {
      // Some input modes ignore setSelectionRange
    }
  }, [formattedValue]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const caret = e.target.selectionStart ?? raw.length;
    pendingCursorCountRef.current = countNumericCharsBefore(raw, caret);
    const normalized = normalizeNumericInput(raw);
    onChangeCanonical(normalized);
  };

  return (
    <div
      ref={containerRef}
      className="w-full min-w-0 flex-1 flex items-center justify-start overflow-hidden"
    >
      <input
        ref={setRefs}
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        dir="ltr"
        value={formattedValue}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onFocus={onFocus}
        onChange={handleChange}
        style={{ fontSize: `${fontSize}px` }}
        className={`font-num w-full min-w-0 bg-transparent border-0 outline-none text-left font-semibold leading-none tracking-[-0.02em] whitespace-nowrap overflow-hidden transition-[color] duration-150 placeholder:opacity-30 select-all ${
          isActive
            ? 'text-[var(--text-primary)]'
            : 'text-[var(--text-primary)]/90'
        }`}
      />
    </div>
  );
}
