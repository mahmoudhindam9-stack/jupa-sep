import * as XLSX from "xlsx";
import type { SupplierCategory } from "@/shared/services/erpTypes";
import { translator } from "@/shared/services/translationService";

export type FinancialDatePresetKey =
  | "today"
  | "yesterday"
  | "this_week"
  | "this_month"
  | "last_month"
  | "ytd"
  | "custom";

export interface FinancialDateRange {
  from: string;
  to: string;
  preset: FinancialDatePresetKey;
  labelAr: string;
}

export interface SupplierCategoryOption {
  value: SupplierCategory;
  labelAr: string;
  labelEn: string;
  badgeClass: string;
}

export const SUPPLIER_CATEGORY_OPTIONS: SupplierCategoryOption[] = [
  {
    value: "restaurant",
    labelAr: "المطعم",
    labelEn: "Restaurant",
    badgeClass: "bg-orange-500/10 text-orange-700 dark:text-orange-300 border-orange-500/30",
  },
  {
    value: "park",
    labelAr: "الحديقة",
    labelEn: "Park",
    badgeClass: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
  },
  {
    value: "maintenance",
    labelAr: "الصيانة",
    labelEn: "Maintenance",
    badgeClass: "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30",
  },
  {
    value: "other",
    labelAr: "أخرى",
    labelEn: "Other",
    badgeClass: "bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/30",
  },
];

export function getSupplierCategoryMeta(category?: string): SupplierCategoryOption {
  const normalized = String(category || "").trim().toLowerCase();
  return (
    SUPPLIER_CATEGORY_OPTIONS.find((opt) => opt.value === normalized) ||
    SUPPLIER_CATEGORY_OPTIONS[3]
  );
}

export function formatIsoDateLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export const REPORT_DATE_PRESETS: Array<{
  key: Exclude<FinancialDatePresetKey, "custom">;
  labelAr: string;
  labelEn: string;
}> = [
  { key: "today", labelAr: "اليوم", labelEn: "Today" },
  { key: "yesterday", labelAr: "أمس", labelEn: "Yesterday" },
  { key: "this_week", labelAr: "هذا الأسبوع", labelEn: "This Week" },
  { key: "this_month", labelAr: "هذا الشهر", labelEn: "This Month" },
  { key: "last_month", labelAr: "الشهر الماضي", labelEn: "Last Month" },
  { key: "ytd", labelAr: "من بداية السنة", labelEn: "Year to Date" },
];

export function resolveFinancialDatePreset(
  preset: Exclude<FinancialDatePresetKey, "custom">,
  referenceDate: Date = new Date(),
): FinancialDateRange {
  const now = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
  );
  const todayIso = formatIsoDateLocal(now);

  switch (preset) {
    case "today":
      return { from: todayIso, to: todayIso, preset: "today", labelAr: "اليوم" };

    case "yesterday": {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      const yIso = formatIsoDateLocal(y);
      return { from: yIso, to: yIso, preset: "yesterday", labelAr: "أمس" };
    }

    case "this_week": {
      // Week starts on Saturday (6) in Arabic financial calendars
      const dayOfWeek = now.getDay(); // 0=Sun..6=Sat
      const diffFromSaturday = (dayOfWeek + 1) % 7;
      const start = new Date(now);
      start.setDate(start.getDate() - diffFromSaturday);
      return {
        from: formatIsoDateLocal(start),
        to: todayIso,
        preset: "this_week",
        labelAr: "هذا الأسبوع",
      };
    }

    case "this_month": {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      return {
        from: formatIsoDateLocal(start),
        to: todayIso,
        preset: "this_month",
        labelAr: "هذا الشهر",
      };
    }

    case "last_month": {
      const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const end = new Date(now.getFullYear(), now.getMonth(), 0);
      return {
        from: formatIsoDateLocal(start),
        to: formatIsoDateLocal(end),
        preset: "last_month",
        labelAr: "الشهر الماضي",
      };
    }

    case "ytd": {
      const start = new Date(now.getFullYear(), 0, 1);
      return {
        from: formatIsoDateLocal(start),
        to: todayIso,
        preset: "ytd",
        labelAr: "من بداية السنة",
      };
    }
  }
}

export function normalizeDateString(raw?: string | null): string {
  if (!raw) return "";
  const str = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.slice(0, 10);
  }
  const d = new Date(str);
  if (!Number.isNaN(d.getTime())) {
    return formatIsoDateLocal(d);
  }
  return "";
}

export function isDateInRange(
  rawDate?: string | null,
  from?: string,
  to?: string,
): boolean {
  const normalized = normalizeDateString(rawDate);
  if (!normalized) return !from && !to;
  if (from && normalized < from) return false;
  if (to && normalized > to) return false;
  return true;
}

export function sanitizeExcelSheetName(name: string, fallback = "Report"): string {
  const cleaned = String(name || fallback)
    .replace(/[\\/?*[\]:]/g, " ")
    .trim();
  return (cleaned || fallback).slice(0, 31);
}

export interface ExcelSheetDefinition {
  name: string;
  rows: Record<string, string | number | boolean | null | undefined>[];
}

export function localizeExcelRowsIfEnglish(
  rows: Record<string, string | number | boolean | null | undefined>[],
): Record<string, string | number | boolean | null | undefined>[] {
  if (translator.getLanguage() !== "en") return rows;
  return rows.map((row) => {
    const out: Record<string, string | number | boolean | null | undefined> = {};
    for (const [k, v] of Object.entries(row)) {
      const nextKey = /[\u0600-\u06FF]/.test(k) ? translator.t(k, "en") : k;
      const nextVal =
        typeof v === "string" && /[\u0600-\u06FF]/.test(v) ? translator.t(v, "en") : v;
      out[nextKey] = nextVal;
    }
    return out;
  });
}

export function buildExcelWorkbook(sheets: ExcelSheetDefinition[]): XLSX.WorkBook {
  const isEn = translator.getLanguage() === "en";
  const workbook = XLSX.utils.book_new();
  workbook.Workbook = {
    Views: [{ RTL: !isEn }],
  };

  sheets.forEach((sheet, idx) => {
    const emptyRow = isEn
      ? { Note: "No data available in the selected period" }
      : { ملاحظة: "لا توجد بيانات ضمن الفترة المحددة" };
    const safeRows =
      sheet.rows.length > 0 ? localizeExcelRowsIfEnglish(sheet.rows) : [emptyRow];
    const worksheet = XLSX.utils.json_to_sheet(safeRows);
    // Auto-size columns gently for readable Excel output
    const keys = Object.keys(safeRows[0] || {});
    worksheet["!cols"] = keys.map((key) => {
      const maxLen = Math.max(
        key.length,
        ...safeRows.slice(0, 200).map((r) => String(r[key] ?? "").length),
      );
      return { wch: Math.min(Math.max(maxLen + 4, 12), 45) };
    });
    const rawName = isEn ? translator.t(sheet.name, "en") : sheet.name;
    const sheetName = sanitizeExcelSheetName(rawName, `Sheet${idx + 1}`);
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  });

  return workbook;
}

export function localizeXlsxWorkbookIfEnglish(workbook: XLSX.WorkBook): XLSX.WorkBook {
  if (translator.getLanguage() !== "en") return workbook;
  workbook.Workbook = {
    ...(workbook.Workbook || {}),
    Views: [{ RTL: false }],
  };
  const nextNames: string[] = [];
  const nextSheets: Record<string, XLSX.WorkSheet> = {};
  (workbook.SheetNames || []).forEach((oldName, idx) => {
    const ws = workbook.Sheets[oldName];
    if (ws) {
      Object.keys(ws).forEach((addr) => {
        if (addr.startsWith("!")) return;
        const cell = ws[addr];
        if (cell && cell.t === "s" && typeof cell.v === "string" && /[\u0600-\u06FF]/.test(cell.v)) {
          const translated = translator.t(cell.v, "en");
          cell.v = translated;
          if (typeof cell.w === "string") cell.w = translated;
        }
      });
      if (Array.isArray((ws as any)["!views"])) {
        (ws as any)["!views"] = [{ RTL: false }];
      }
    }
    const rawNewName = /[\u0600-\u06FF]/.test(oldName) ? translator.t(oldName, "en") : oldName;
    const safeName = sanitizeExcelSheetName(rawNewName, `Sheet${idx + 1}`);
    const uniqueName = nextNames.includes(safeName) ? `${safeName.slice(0, 28)}_${idx + 1}` : safeName;
    nextNames.push(uniqueName);
    nextSheets[uniqueName] = ws;
  });
  workbook.SheetNames = nextNames;
  workbook.Sheets = nextSheets;
  return workbook;
}

export function writeLocalizedXlsxWorkbook(workbook: XLSX.WorkBook, filename: string): XLSX.WorkBook {
  const isEn = translator.getLanguage() === "en";
  localizeXlsxWorkbookIfEnglish(workbook);
  const localizedName =
    isEn && /[\u0600-\u06FF]/.test(filename)
      ? translator.t(filename.replace(/\.xlsx$/i, "").replace(/_/g, " "), "en").replace(/\s+/g, "_")
      : filename.replace(/\.xlsx$/i, "");
  const safeFilename = `${localizedName}.xlsx`;
  XLSX.writeFile(workbook, safeFilename);
  return workbook;
}

export function exportSheetsToXlsx(
  filenameBase: string,
  sheets: ExcelSheetDefinition[],
): XLSX.WorkBook {
  const isEn = translator.getLanguage() === "en";
  const workbook = buildExcelWorkbook(sheets);
  const localizedBase =
    isEn && /[\u0600-\u06FF]/.test(filenameBase)
      ? translator.t(filenameBase.replace(/_/g, " "), "en").replace(/\s+/g, "_")
      : filenameBase;
  const safeFilename = localizedBase.endsWith(".xlsx")
    ? localizedBase
    : `${localizedBase}.xlsx`;
  XLSX.writeFile(workbook, safeFilename);
  return workbook;
}
