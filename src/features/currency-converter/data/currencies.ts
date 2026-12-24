export interface CurrencyInfo {
  code: string;
  name: string;
  symbol: string;
  defaultMode: 'auto' | 'manual';
}

export const DEFAULT_CURRENCY_CODES = ['USD', 'SSP', 'EGP'] as const;

export const CURRENCY_CATALOG: CurrencyInfo[] = [
  { code: 'USD', name: 'US Dollar', symbol: '$', defaultMode: 'auto' },
  { code: 'EGP', name: 'Egyptian Pound', symbol: 'E£', defaultMode: 'auto' },
  { code: 'SSP', name: 'South Sudanese Pound', symbol: 'SSP', defaultMode: 'manual' },
  { code: 'SDG', name: 'Sudanese Pound', symbol: 'SDG', defaultMode: 'auto' },
  { code: 'SAR', name: 'Saudi Riyal', symbol: 'SAR', defaultMode: 'auto' },
  { code: 'AED', name: 'UAE Dirham', symbol: 'AED', defaultMode: 'auto' },
  { code: 'EUR', name: 'Euro', symbol: '€', defaultMode: 'auto' },
  { code: 'GBP', name: 'British Pound', symbol: '£', defaultMode: 'auto' },
  { code: 'KWD', name: 'Kuwaiti Dinar', symbol: 'KWD', defaultMode: 'auto' },
  { code: 'QAR', name: 'Qatari Riyal', symbol: 'QAR', defaultMode: 'auto' },
  { code: 'BHD', name: 'Bahraini Dinar', symbol: 'BHD', defaultMode: 'auto' },
  { code: 'OMR', name: 'Omani Rial', symbol: 'OMR', defaultMode: 'auto' },
  { code: 'JOD', name: 'Jordanian Dinar', symbol: 'JOD', defaultMode: 'auto' },
  { code: 'LYD', name: 'Libyan Dinar', symbol: 'LYD', defaultMode: 'auto' },
  { code: 'TND', name: 'Tunisian Dinar', symbol: 'TND', defaultMode: 'auto' },
  { code: 'MAD', name: 'Moroccan Dirham', symbol: 'MAD', defaultMode: 'auto' },
  { code: 'IQD', name: 'Iraqi Dinar', symbol: 'IQD', defaultMode: 'auto' },
  { code: 'LBP', name: 'Lebanese Pound', symbol: 'LBP', defaultMode: 'auto' },
  { code: 'TRY', name: 'Turkish Lira', symbol: '₺', defaultMode: 'auto' },
  { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF', defaultMode: 'auto' },
  { code: 'CAD', name: 'Canadian Dollar', symbol: 'C$', defaultMode: 'auto' },
  { code: 'AUD', name: 'Australian Dollar', symbol: 'A$', defaultMode: 'auto' },
  { code: 'JPY', name: 'Japanese Yen', symbol: '¥', defaultMode: 'auto' },
  { code: 'CNY', name: 'Chinese Yuan', symbol: '¥', defaultMode: 'auto' },
  { code: 'INR', name: 'Indian Rupee', symbol: '₹', defaultMode: 'auto' },
  { code: 'ZAR', name: 'South African Rand', symbol: 'R', defaultMode: 'auto' },
  { code: 'KES', name: 'Kenyan Shilling', symbol: 'KES', defaultMode: 'auto' },
  { code: 'UGX', name: 'Ugandan Shilling', symbol: 'UGX', defaultMode: 'auto' },
  { code: 'ETB', name: 'Ethiopian Birr', symbol: 'ETB', defaultMode: 'auto' },
  { code: 'NGN', name: 'Nigerian Naira', symbol: '₦', defaultMode: 'auto' },
  { code: 'BRL', name: 'Brazilian Real', symbol: 'R$', defaultMode: 'auto' },
  { code: 'RUB', name: 'Russian Ruble', symbol: '₽', defaultMode: 'auto' },
];

export const CURRENCY_MAP: Record<string, CurrencyInfo> = Object.fromEntries(
  CURRENCY_CATALOG.map((item) => [item.code, item])
);

export function getCurrencyInfo(code: string): CurrencyInfo {
  return (
    CURRENCY_MAP[code] ?? {
      code,
      name: code,
      symbol: code,
      defaultMode: 'auto',
    }
  );
}
