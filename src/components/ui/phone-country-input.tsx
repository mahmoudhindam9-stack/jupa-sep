import React, { useEffect, useMemo, useState } from "react";
import { Globe, MessageCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  COUNTRY_CODE_OPTIONS,
  DEFAULT_COUNTRY_CODE,
  combineCountryCodeAndLocalPhone,
  normalizeCountryCode,
  normalizeWhatsAppPhone,
  parsePhoneWithCountryCode,
  stripLeadingZerosFromLocalNumber,
  toAsciiDigits,
} from "@/shared/utils/phoneCountryCode";

export interface PhoneWithCountryCodeInputProps {
  value: string;
  onChange: (combinedValue: string) => void;
  defaultCountryCode?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  compact?: boolean;
  showPreview?: boolean;
  className?: string;
  id?: string;
  "data-testid"?: string;
}

export const PhoneWithCountryCodeInput: React.FC<PhoneWithCountryCodeInputProps> = ({
  value,
  onChange,
  defaultCountryCode = DEFAULT_COUNTRY_CODE,
  placeholder,
  disabled = false,
  required = false,
  compact = false,
  showPreview = true,
  className,
  id,
  "data-testid": dataTestId,
}) => {
  const parsed = useMemo(
    () => parsePhoneWithCountryCode(value, defaultCountryCode),
    [value, defaultCountryCode],
  );

  const [countryCode, setCountryCode] = useState<string>(parsed.countryCode);
  const [localNumber, setLocalNumber] = useState<string>(parsed.localNumber);

  // Sync when parent value changes externally (e.g., opening Edit modal for another record)
  useEffect(() => {
    const currentCombined = combineCountryCodeAndLocalPhone(countryCode, localNumber);
    const trimmedVal = String(value || "").trim();
    if (!trimmedVal) {
      if (localNumber !== "") {
        setLocalNumber("");
      }
      return;
    }
    if (trimmedVal !== currentCombined) {
      const next = parsePhoneWithCountryCode(trimmedVal, countryCode || defaultCountryCode);
      setCountryCode(next.countryCode);
      setLocalNumber(next.localNumber);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const activePreset = useMemo(
    () => COUNTRY_CODE_OPTIONS.find((opt) => opt.code === countryCode),
    [countryCode],
  );

  const combinedValue = useMemo(
    () => combineCountryCodeAndLocalPhone(countryCode, localNumber),
    [countryCode, localNumber],
  );

  const whatsAppDigits = useMemo(
    () => (combinedValue ? normalizeWhatsAppPhone(combinedValue) : null),
    [combinedValue],
  );

  const handleCountryCodeSelect = (selectedCode: string) => {
    const cleanCode = normalizeCountryCode(selectedCode) || DEFAULT_COUNTRY_CODE;
    setCountryCode(cleanCode);
    onChange(combineCountryCodeAndLocalPhone(cleanCode, localNumber));
  };

  const handleCountryCodeInput = (raw: string) => {
    const ascii = toAsciiDigits(raw).replace(/[^0-9+]/g, "");
    const nextCode = ascii.startsWith("+") ? `00${ascii.slice(1).replace(/\D/g, "")}` : ascii;
    setCountryCode(nextCode);
    if (localNumber) {
      onChange(combineCountryCodeAndLocalPhone(nextCode, localNumber));
    }
  };

  const handleCountryCodeBlur = () => {
    const normalized = normalizeCountryCode(countryCode) || defaultCountryCode;
    if (normalized !== countryCode) {
      setCountryCode(normalized);
      if (localNumber) {
        onChange(combineCountryCodeAndLocalPhone(normalized, localNumber));
      }
    }
  };

  const handleLocalChange = (raw: string) => {
    const stripped = stripLeadingZerosFromLocalNumber(raw);
    setLocalNumber(stripped);
    onChange(combineCountryCodeAndLocalPhone(countryCode, stripped));
  };

  const heightCls = compact ? "h-8 text-xs" : "h-9 text-xs sm:text-sm";
  const resolvedPlaceholder =
    placeholder || activePreset?.exampleLocal || "1000000161";

  return (
    <div className={cn("space-y-1", className)} data-testid={dataTestId}>
      <div className="flex items-stretch gap-1.5" dir="ltr">
        {/* Quick Country Code Selector + Editable Code */}
        <div className="relative flex items-center shrink-0">
          <select
            aria-label="اختيار كود الدولة"
            disabled={disabled}
            value={activePreset ? activePreset.code : "__custom__"}
            onChange={(e) => {
              if (e.target.value !== "__custom__") {
                handleCountryCodeSelect(e.target.value);
              }
            }}
            className={cn(
              "rounded-s-xl border border-e-0 border-input bg-muted/60 px-1.5 font-bold text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60 cursor-pointer",
              compact ? "h-8 text-[11px] max-w-[78px]" : "h-9 text-[11px] max-w-[92px]",
            )}
            title="اختر الدولة"
          >
            {COUNTRY_CODE_OPTIONS.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.labelAr}
              </option>
            ))}
            {!activePreset && <option value="__custom__">أخرى</option>}
          </select>
          <input
            type="text"
            inputMode="numeric"
            disabled={disabled}
            value={countryCode}
            onChange={(e) => handleCountryCodeInput(e.target.value)}
            onBlur={handleCountryCodeBlur}
            placeholder="0020"
            aria-label="كود الدولة"
            title="كود الدولة (مثال: 0020 لمصر أو 00211 لجنوب السودان)"
            className={cn(
              "border border-input bg-background px-1.5 text-center font-mono font-black text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60 rounded-e-xl",
              compact ? "h-8 w-[62px] text-xs" : "h-9 w-[68px] text-xs",
            )}
          />
        </div>

        {/* Local Phone Number (auto-strips leading zero) */}
        <input
          id={id}
          type="tel"
          inputMode="numeric"
          disabled={disabled}
          required={required}
          value={localNumber}
          onChange={(e) => handleLocalChange(e.target.value)}
          placeholder={resolvedPlaceholder}
          dir="ltr"
          className={cn(
            "flex-1 min-w-0 rounded-xl border border-input bg-background px-2.5 font-mono font-bold text-left text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60",
            heightCls,
          )}
        />
      </div>

      {showPreview && (
        <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] px-0.5">
          <span className="text-muted-foreground flex items-center gap-1">
            <Globe className="w-3 h-3 shrink-0 text-primary/70" />
            <span>أدخل الرقم بدون أول صفر (مثال: {resolvedPlaceholder})</span>
          </span>
          {whatsAppDigits ? (
            <span
              dir="ltr"
              className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 border border-emerald-500/25 px-1.5 py-0.5 font-mono font-bold text-emerald-700 dark:text-emerald-400"
            >
              <MessageCircle className="w-2.5 h-2.5" />
              {combinedValue}
            </span>
          ) : localNumber ? (
            <span className="text-amber-600 dark:text-amber-400 font-bold">
              أكمل رقم الهاتف للواتساب
            </span>
          ) : null}
        </div>
      )}
    </div>
  );
};
