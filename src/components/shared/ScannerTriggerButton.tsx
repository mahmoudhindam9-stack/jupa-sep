import React, { useEffect, useState } from "react";
import { ScanLine } from "lucide-react";
import { translator } from "@/shared/services/translationService";
import type { ScannedPageItem } from "@/shared/services/documentScannerService";
import { DocumentScannerModal } from "./DocumentScannerModal";

export interface ScannerTriggerButtonProps {
  onScannedPages: (pages: ScannedPageItem[]) => void;
  documentContextLabel?: string;
  allowMultiPage?: boolean;
  label?: string;
  compact?: boolean;
  iconOnly?: boolean;
  className?: string;
  disabled?: boolean;
}

/**
 * Drop-in button placed beside Camera / Upload inputs across all ERP modules
 * to trigger automatic physical scanner capture with full-page multi-sheet review studio.
 */
export const ScannerTriggerButton: React.FC<ScannerTriggerButtonProps> = ({
  onScannedPages,
  documentContextLabel,
  allowMultiPage = true,
  label,
  compact = false,
  iconOnly = false,
  className = "",
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const [isEn, setIsEn] = useState(() => translator.getLanguage() === "en");

  useEffect(() => {
    return translator.subscribe((nextLang) => {
      setIsEn(nextLang === "en");
    });
  }, []);

  const resolvedLabel = label || (isEn ? "Scan from Scanner" : "مسح من السكانر");

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
        title={resolvedLabel}
        className={
          className ||
          `inline-flex items-center justify-center gap-1.5 rounded-xl border border-teal-600/40 bg-teal-500/10 text-teal-800 dark:text-teal-300 font-black transition-colors hover:bg-teal-500/20 disabled:opacity-50 cursor-pointer shrink-0 whitespace-nowrap ${
            iconOnly
              ? "h-9 w-9 p-0"
              : compact
                ? "h-8 px-2.5 text-xs"
                : "h-9 px-3 text-xs"
          }`
        }
      >
        <ScanLine className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} aria-hidden="true" />
        {!iconOnly && <span>{resolvedLabel}</span>}
      </button>

      <DocumentScannerModal
        open={open}
        onClose={() => setOpen(false)}
        onFinish={onScannedPages}
        documentContextLabel={documentContextLabel}
        allowMultiPage={allowMultiPage}
        autoScanOnOpen
      />
    </>
  );
};
