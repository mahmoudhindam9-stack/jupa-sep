export type CurrencyCode = string;

const ARABIC_INDIC_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
  '٫': '.',
};

const MAX_CANONICAL_LENGTH = 26;

export function normalizeNumericInput(raw: string): string {
  if (!raw) return '';

  let converted = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch in ARABIC_INDIC_MAP) {
      converted += ARABIC_INDIC_MAP[ch];
    } else if (ch >= '0' && ch <= '9') {
      converted += ch;
    } else if (ch === '.') {
      converted += '.';
    }
  }

  if (!converted) return '';

  const dotIndex = converted.indexOf('.');
  let intPart = dotIndex === -1 ? converted : converted.slice(0, dotIndex);
  const hasDot = dotIndex !== -1;
  const fracPart =
    dotIndex === -1 ? '' : converted.slice(dotIndex + 1).replace(/\./g, '');

  if (intPart === '' && hasDot) {
    intPart = '0';
  } else {
    intPart = intPart.replace(/^0+(?=\d)/, '');
  }

  const combined = hasDot ? `${intPart}.${fracPart}` : intPart;
  return combined.slice(0, MAX_CANONICAL_LENGTH);
}

export function formatCanonicalWithCommas(canonical: string): string {
  if (!canonical) return '';

  const dotIndex = canonical.indexOf('.');
  const intPart = dotIndex === -1 ? canonical : canonical.slice(0, dotIndex);
  const fracPart = dotIndex === -1 ? null : canonical.slice(dotIndex + 1);

  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fracPart !== null ? `${formattedInt}.${fracPart}` : formattedInt;
}

export function countNumericCharsBefore(text: string, cursorPos: number): number {
  let count = 0;
  const limit = Math.min(cursorPos, text.length);
  for (let i = 0; i < limit; i++) {
    const ch = text[i];
    if (
      (ch >= '0' && ch <= '9') ||
      (ch >= '٠' && ch <= '٩') ||
      (ch >= '۰' && ch <= '۹') ||
      ch === '.' ||
      ch === '٫'
    ) {
      count++;
    }
  }
  return count;
}

export function findCursorForNumericCount(
  formatted: string,
  targetCount: number
): number {
  if (targetCount <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < formatted.length; i++) {
    const ch = formatted[i];
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      seen++;
      if (seen === targetCount) {
        return i + 1;
      }
    }
  }
  return formatted.length;
}

interface ExactDecimal {
  coef: bigint;
  scale: number;
}

function parseDecimal(raw: string): ExactDecimal | null {
  const clean = normalizeNumericInput(raw);
  if (!clean || clean === '.') return null;

  const dotIndex = clean.indexOf('.');
  if (dotIndex === -1) {
    return { coef: BigInt(clean), scale: 0 };
  }

  const intPart = clean.slice(0, dotIndex) || '0';
  const fracPart = clean.slice(dotIndex + 1);
  if (!fracPart) {
    return { coef: BigInt(intPart), scale: 0 };
  }

  return {
    coef: BigInt(intPart + fracPart),
    scale: fracPart.length,
  };
}

export function isPositiveRate(raw: string): boolean {
  const dec = parseDecimal(raw);
  return dec !== null && dec.coef > 0n;
}

function pow10(n: number): bigint {
  return 10n ** BigInt(n);
}

function mulDivFormat(
  numA: ExactDecimal,
  numB: ExactDecimal,
  den: ExactDecimal
): string {
  if (den.coef === 0n) return '';
  if (numA.coef === 0n || numB.coef === 0n) return '0';

  const numeratorCoef = numA.coef * numB.coef;
  const netScale = numA.scale + numB.scale - den.scale;

  const WORK_DECIMALS = 10;
  const shift = WORK_DECIMALS - netScale;

  let scaledNumerator = numeratorCoef;
  let scaledDenominator = den.coef;

  if (shift >= 0) {
    scaledNumerator *= pow10(shift);
  } else {
    scaledDenominator *= pow10(-shift);
  }

  const quotient = scaledNumerator / scaledDenominator;
  const remainder = scaledNumerator % scaledDenominator;
  const rounded =
    remainder * 2n >= scaledDenominator ? quotient + 1n : quotient;

  if (rounded === 0n) return '0';

  const factor = pow10(WORK_DECIMALS);
  const intPart = rounded / factor;
  const fracBig = rounded % factor;

  let targetDecimals = 2;
  if (intPart >= 1000n) {
    targetDecimals = 2;
  } else if (intPart >= 1n) {
    targetDecimals = 4;
  } else {
    const fracStrFull = fracBig.toString().padStart(WORK_DECIMALS, '0');
    const firstNonZero = fracStrFull.search(/[1-9]/);
    if (firstNonZero === -1) {
      targetDecimals = 2;
    } else {
      targetDecimals = Math.min(8, firstNonZero + 4);
    }
  }

  const trimShift = WORK_DECIMALS - targetDecimals;
  const trimFactor = pow10(trimShift);
  const finalScaled =
    (rounded % trimFactor) * 2n >= trimFactor
      ? rounded / trimFactor + 1n
      : rounded / trimFactor;

  const finalFactor = pow10(targetDecimals);
  const finalInt = finalScaled / finalFactor;
  const finalFrac = finalScaled % finalFactor;

  if (finalFrac === 0n) {
    return finalInt.toString();
  }

  const fracStr = finalFrac
    .toString()
    .padStart(targetDecimals, '0')
    .replace(/0+$/, '');

  return fracStr ? `${finalInt.toString()}.${fracStr}` : finalInt.toString();
}

/**
 * Converts an active amount across any list of currencies using per-USD rates.
 * Works seamlessly for 2, 3, or N currencies—even when USD itself is removed.
 */
export function convertCurrencyValues(
  activeCurrency: string | null,
  activeCanonical: string,
  currencyCodes: string[],
  effectiveRatesPerUsd: Record<string, string>
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const code of currencyCodes) {
    result[code] = '';
  }

  if (!activeCurrency || !activeCanonical || activeCanonical === '.') {
    return result;
  }

  result[activeCurrency] = activeCanonical;

  const amount = parseDecimal(activeCanonical);
  if (!amount) return result;

  const activeRateStr = activeCurrency === 'USD' ? '1' : effectiveRatesPerUsd[activeCurrency] ?? '';
  const activeRate = parseDecimal(activeRateStr);
  if (!activeRate || activeRate.coef === 0n) {
    return result;
  }

  for (const targetCode of currencyCodes) {
    if (targetCode === activeCurrency) continue;
    const targetRateStr = targetCode === 'USD' ? '1' : effectiveRatesPerUsd[targetCode] ?? '';
    const targetRate = parseDecimal(targetRateStr);
    if (!targetRate || targetRate.coef === 0n) {
      result[targetCode] = '';
      continue;
    }
    result[targetCode] = mulDivFormat(amount, targetRate, activeRate);
  }

  return result;
}

export function formatFetchedRate(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '';
  if (value >= 100) return value.toFixed(2).replace(/\.?0+$/, '');
  if (value >= 1) return value.toFixed(4).replace(/\.?0+$/, '');
  return value.toFixed(6).replace(/\.?0+$/, '');
}
