import React, { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { createPortal } from "react-dom";
import { Search, X, Check, Landmark, ChevronDown } from "lucide-react";
import { Account, isLevel4Account } from "@/shared/services/erpStore";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

const ACCOUNT_TYPE_LABELS: Record<Account["type"], string> = {
  asset: "أصول",
  liability: "التزامات",
  equity: "حقوق ملكية",
  revenue: "إيرادات",
  expense: "مصروفات",
};

const ACCOUNT_TYPE_LABELS_EN: Record<Account["type"], string> = {
  asset: "Asset",
  liability: "Liability",
  equity: "Equity",
  revenue: "Revenue",
  expense: "Expense",
};

const ACCOUNT_TYPE_COLORS: Record<Account["type"], string> = {
  asset: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300",
  liability: "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300",
  equity: "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300",
  revenue: "bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300",
  expense: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
};

/**
 * Normalize Arabic letters & Eastern/Persian numerals so searching by code or name
 * always matches accurately regardless of keyboard layout or spelling variations.
 */
export function normalizeAccountSearchText(input: string): string {
  if (!input) return "";
  return String(input)
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[#\-_/\\()[\]]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Smart multi-token account search matching account code, Arabic name, English name,
 * account type, or Level 4 keyword.
 */
export function matchesAccountSearchQuery(acc: Account, rawQuery: string): boolean {
  const normalizedQuery = normalizeAccountSearchText(rawQuery);
  if (!normalizedQuery) return true;

  const tokens = normalizedQuery.split(" ").filter(Boolean);
  if (tokens.length === 0) return true;

  const codeNorm = normalizeAccountSearchText(acc.code || "");
  const nameArNorm = normalizeAccountSearchText(acc.name_ar || "");
  const nameEnNorm = normalizeAccountSearchText(acc.name_en || "");
  const typeArNorm = normalizeAccountSearchText(ACCOUNT_TYPE_LABELS[acc.type] || "");
  const typeEnNorm = normalizeAccountSearchText(ACCOUNT_TYPE_LABELS_EN[acc.type] || "");
  const levelTag = isLevel4Account(acc) ? "4 رابع رابعه تشغيلي level4" : "";

  const combined = `${codeNorm} ${nameArNorm} ${nameEnNorm} ${typeArNorm} ${typeEnNorm} ${levelTag}`;
  return tokens.every((tok) => combined.includes(tok));
}

interface AccountSearchSelectProps {
  value: string;
  onChange: (accountCode: string, account?: Account) => void;
  accounts: Account[];
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  level4Only?: boolean;
  compact?: boolean;
  ariaLabel?: string;
}

interface DropdownLayout {
  portalTarget: HTMLElement;
  positionMode: "fixed" | "absolute";
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

export function AccountSearchSelect({
  value,
  onChange,
  accounts,
  placeholder = "ابحث باسم أو رقم الحساب...",
  className = "",
  disabled = false,
  level4Only = false,
  compact = false,
  ariaLabel,
}: AccountSearchSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [dropdownLayout, setDropdownLayout] = useState<DropdownLayout | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const baseAccounts = useMemo(() => {
    if (!level4Only) return accounts;
    return accounts.filter((a) => isLevel4Account(a));
  }, [accounts, level4Only]);

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.code === value),
    [accounts, value],
  );

  const filteredAccounts = useMemo(() => {
    const query = searchQuery.trim();
    const list = baseAccounts.filter((acc) => matchesAccountSearchQuery(acc, query));
    if (!query) return list;

    const normQ = normalizeAccountSearchText(query);
    return [...list].sort((a, b) => {
      const aCodeExact = normalizeAccountSearchText(a.code) === normQ ? 0 : 1;
      const bCodeExact = normalizeAccountSearchText(b.code) === normQ ? 0 : 1;
      if (aCodeExact !== bCodeExact) return aCodeExact - bCodeExact;

      const aCodeStarts = normalizeAccountSearchText(a.code).startsWith(normQ) ? 0 : 1;
      const bCodeStarts = normalizeAccountSearchText(b.code).startsWith(normQ) ? 0 : 1;
      if (aCodeStarts !== bCodeStarts) return aCodeStarts - bCodeStarts;

      const aNameStarts = normalizeAccountSearchText(a.name_ar).startsWith(normQ) ? 0 : 1;
      const bNameStarts = normalizeAccountSearchText(b.name_ar).startsWith(normQ) ? 0 : 1;
      return aNameStarts - bNameStarts;
    });
  }, [baseAccounts, searchQuery]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [searchQuery, isOpen]);

  const computeDropdownPosition = useCallback(() => {
    const triggerEl = triggerRef.current;
    if (!triggerEl || typeof window === "undefined") return;

    const triggerRect = triggerEl.getBoundingClientRect();
    const dialogHost = triggerEl.closest('[role="dialog"]') as HTMLElement | null;
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const margin = 12;

    const desiredWidth = Math.min(
      Math.max(triggerRect.width, 430),
      viewportW - margin * 2,
    );

    const isRtl =
      getComputedStyle(triggerEl).direction === "rtl" ||
      document.documentElement.dir === "rtl";

    let viewportLeft = isRtl
      ? triggerRect.right - desiredWidth
      : triggerRect.left;

    if (viewportLeft + desiredWidth > viewportW - margin) {
      viewportLeft = viewportW - margin - desiredWidth;
    }
    if (viewportLeft < margin) {
      viewportLeft = margin;
    }

    const spaceBelow = viewportH - triggerRect.bottom - margin;
    const spaceAbove = triggerRect.top - margin;
    const estimatedPanelHeight = 360;
    const openUpward = spaceBelow < 240 && spaceAbove > spaceBelow;
    const availableHeight = Math.max(
      180,
      Math.min(estimatedPanelHeight, openUpward ? spaceAbove - 8 : spaceBelow - 8),
    );

    if (dialogHost) {
      const hostRect = dialogHost.getBoundingClientRect();
      const topInHost = openUpward
        ? triggerRect.top - hostRect.top - dialogHost.clientTop + dialogHost.scrollTop - availableHeight - 6
        : triggerRect.bottom - hostRect.top - dialogHost.clientTop + dialogHost.scrollTop + 6;
      const leftInHost =
        viewportLeft - hostRect.left - dialogHost.clientLeft + dialogHost.scrollLeft;

      setDropdownLayout({
        portalTarget: dialogHost,
        positionMode: "absolute",
        top: Math.max(8, topInHost),
        left: leftInHost,
        width: desiredWidth,
        maxHeight: availableHeight,
      });
    } else {
      const topInViewport = openUpward
        ? Math.max(margin, triggerRect.top - availableHeight - 6)
        : triggerRect.bottom + 6;

      setDropdownLayout({
        portalTarget: document.body,
        positionMode: "fixed",
        top: topInViewport,
        left: viewportLeft,
        width: desiredWidth,
        maxHeight: availableHeight,
      });
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    computeDropdownPosition();
    const handleReposition = () => computeDropdownPosition();
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);
    return () => {
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
    };
  }, [isOpen, computeDropdownPosition]);

  useEffect(() => {
    if (!isOpen) return;
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      if (
        containerRef.current?.contains(target) ||
        dropdownRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      const timer = window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 30);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen]);

  const handleSelect = (acc: Account) => {
    onChange(acc.code, acc);
    setIsOpen(false);
    setSearchQuery("");
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange("");
    setSearchQuery("");
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        filteredAccounts.length === 0 ? 0 : (prev + 1) % filteredAccounts.length,
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        filteredAccounts.length === 0
          ? 0
          : (prev - 1 + filteredAccounts.length) % filteredAccounts.length,
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = filteredAccounts[highlightedIndex] || filteredAccounts[0];
      if (target) handleSelect(target);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setIsOpen(false);
    }
  };

  const dropdownContent =
    isOpen && dropdownLayout ? (
      <div
        ref={dropdownRef}
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          position: dropdownLayout.positionMode,
          top: `${dropdownLayout.top}px`,
          left: `${dropdownLayout.left}px`,
          width: `${dropdownLayout.width}px`,
          maxHeight: `${dropdownLayout.maxHeight}px`,
        }}
        className="z-[9998] pointer-events-auto bg-popover text-popover-foreground border border-border rounded-xl shadow-2xl overflow-hidden flex flex-col animate-in fade-in-50 zoom-in-95"
      >
        {level4Only && (
          <div className="bg-primary/10 border-b border-primary/20 px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] text-primary font-bold shrink-0">
            <span className="flex items-center gap-1.5">
              <Landmark className="h-3.5 w-3.5 shrink-0" />
              <span>حسابات الدرجة الرابعة (بحث بالاسم أو الرقم)</span>
            </span>
            <Badge variant="outline" className="text-[10px] bg-background border-primary/30 shrink-0">
              درجة 4
            </Badge>
          </div>
        )}

        {/* Search Box */}
        <div className="p-2 border-b bg-muted/40 relative flex items-center gap-2 shrink-0">
          <Search className="h-4 w-4 text-muted-foreground shrink-0 absolute right-4 pointer-events-none" />
          <Input
            ref={searchInputRef}
            type="text"
            placeholder="ابحث بالاسم أو برقم الحساب (مثال: 43010100 أو إيجارات أو أجور)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            className="pr-9 pl-8 h-9 text-xs bg-background border-input font-medium"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute left-4 p-1 text-muted-foreground hover:text-foreground cursor-pointer"
              aria-label="مسح البحث"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Account List — FULL Account Names, Zero Clipping */}
        <div className="overflow-y-auto p-1.5 divide-y divide-border/40 flex-1 min-h-0">
          {filteredAccounts.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted-foreground">
              {level4Only
                ? `لا يوجد حساب من الدرجة الرابعة مطابق للبحث "${searchQuery}"`
                : `لا يوجد حساب مطابق للبحث "${searchQuery}"`}
            </div>
          ) : (
            filteredAccounts.map((acc, idx) => {
              const isSelected = acc.code === value;
              const isHighlighted = idx === highlightedIndex;
              const currency = acc.name_ar.includes("دولار")
                ? "USD"
                : acc.currency || "USD";
              const isAccLevel4 = isLevel4Account(acc);

              return (
                <button
                  type="button"
                  key={acc.code}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onClick={() => handleSelect(acc)}
                  className={`w-full text-right flex items-start justify-between gap-2.5 p-2.5 rounded-lg cursor-pointer text-xs transition ${
                    isSelected
                      ? "bg-primary/15 text-primary font-bold"
                      : isHighlighted
                        ? "bg-muted text-foreground"
                        : "hover:bg-muted/70 text-foreground"
                  }`}
                >
                  <div className="flex items-start gap-2.5 flex-1 min-w-0">
                    <Badge
                      variant="outline"
                      className="font-mono font-bold text-[11px] shrink-0 mt-0.5 bg-background"
                    >
                      {acc.code}
                    </Badge>
                    <div className="flex flex-col flex-1 min-w-0 gap-0.5">
                      <span className="font-bold text-xs sm:text-sm whitespace-normal break-words leading-snug text-foreground">
                        {acc.name_ar}
                      </span>
                      {acc.name_en && (
                        <span
                          dir="ltr"
                          className="text-[11px] text-muted-foreground whitespace-normal break-words leading-snug text-left"
                        >
                          {acc.name_en}
                        </span>
                      )}
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground mt-0.5">
                        <span className={`px-1.5 py-0.5 rounded ${ACCOUNT_TYPE_COLORS[acc.type]}`}>
                          {ACCOUNT_TYPE_LABELS[acc.type]}
                        </span>
                        {isAccLevel4 && (
                          <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 font-bold">
                            درجة 4
                          </span>
                        )}
                        {acc.balance !== undefined && (
                          <span className="font-mono font-medium">
                            الرصيد: {Number(acc.balance || 0).toLocaleString()} {currency}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {isSelected && <Check className="h-4 w-4 text-primary shrink-0 mt-1" />}
                </button>
              );
            })
          )}
        </div>

        {/* Footer stats */}
        <div className="p-2 border-t bg-muted/20 text-[10px] text-muted-foreground flex justify-between items-center px-3 shrink-0">
          <span>
            {level4Only
              ? `حسابات الدرجة الرابعة المتاحة: ${filteredAccounts.length}`
              : `عدد الحسابات المتاحة: ${filteredAccounts.length}`}
          </span>
          <span>بحث فوري بالرقم أو الاسم الكامل</span>
        </div>
      </div>
    ) : null;

  return (
    <div ref={containerRef} className={`relative w-full ${className}`}>
      {/* Trigger Button — Always displays FULL account name cleanly with wrapping */}
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel || placeholder}
        title={
          selectedAccount
            ? `#${selectedAccount.code} - ${selectedAccount.name_ar}${selectedAccount.name_en ? ` (${selectedAccount.name_en})` : ""}`
            : placeholder
        }
        onClick={() => setIsOpen((prev) => !prev)}
        className={`w-full min-h-[38px] h-auto flex items-center justify-between gap-2 ${
          compact ? "px-2.5 py-1.5 rounded-xl" : "px-3 py-2 rounded-lg"
        } text-xs md:text-sm border bg-background text-right transition shadow-xs hover:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 ${
          disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
        } ${isOpen ? "border-primary ring-2 ring-primary/20" : "border-input"}`}
      >
        {selectedAccount ? (
          <div className="flex items-start gap-2 flex-1 min-w-0 text-right">
            <Badge
              variant="outline"
              className="font-mono font-bold shrink-0 text-[11px] bg-muted mt-0.5"
            >
              {selectedAccount.code}
            </Badge>
            <div className="flex flex-col flex-1 min-w-0">
              <span className="font-bold text-foreground whitespace-normal break-words leading-snug text-xs sm:text-[13px]">
                {selectedAccount.name_ar}
              </span>
              {!compact && (
                <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                  <span
                    className={`text-[10px] px-1.5 py-0 rounded font-bold ${
                      ACCOUNT_TYPE_COLORS[selectedAccount.type]
                    }`}
                  >
                    {ACCOUNT_TYPE_LABELS[selectedAccount.type]}
                  </span>
                  {selectedAccount.name_en && (
                    <span className="text-[10px] text-muted-foreground whitespace-normal break-words">
                      {selectedAccount.name_en}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : (
          <span className="text-muted-foreground text-xs whitespace-normal break-words text-right flex-1">
            {placeholder}
          </span>
        )}

        <div className="flex items-center gap-1 shrink-0">
          {selectedAccount && !disabled && (
            <span
              onClick={handleClear}
              className="p-1 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground transition"
              title="مسح الاختيار"
            >
              <X className="h-3.5 w-3.5" />
            </span>
          )}
          <ChevronDown
            className={`h-4 w-4 text-muted-foreground transition-transform ${
              isOpen ? "rotate-180" : ""
            }`}
          />
        </div>
      </button>

      {dropdownContent && createPortal(dropdownContent, dropdownLayout!.portalTarget)}
    </div>
  );
}
