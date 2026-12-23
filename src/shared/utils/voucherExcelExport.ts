import * as XLSX from "xlsx";

export const VOUCHER_EXCEL_HEADERS = [
  "السنة",
  "الشهر",
  "التاريخ",
  "البند",
  "رقم الحساب",
  "البيان",
  "وارد",
  "منصرف",
  "رصيد",
  "المعامل",
] as const;

export type VoucherExcelRow = {
  السنة: number;
  الشهر: number;
  التاريخ: string;
  البند: string;
  "رقم الحساب": string;
  البيان: string;
  وارد: number;
  منصرف: number;
  رصيد: number;
  المعامل: number;
};

export interface VoucherLike {
  created_at?: string | number | Date | null;
  date?: string | number | Date | null;
  type?: string | null;
  category?: string | null;
  account_code?: string | null;
  description?: string | null;
  amount?: number | string | null;
  exchange_rate?: number | string | null;
  deleted?: boolean | null;
  reverted?: boolean | null;
}

function parseVoucherDate(raw: string | number | Date | null | undefined): Date | null {
  if (!raw) return null;
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw;
  const s = String(raw).trim();
  const ymd = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymd) {
    const dt = new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  const dt = new Date(raw);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

/**
 * Formats a Date as DD/MM/YYYY (e.g. 23/12/2026) with leading zeroes.
 */
export function formatDateDDMMYYYY(date: Date): string {
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const yyyy = String(date.getFullYear());
  return `${dd}/${mm}/${yyyy}`;
}

/**
 * Maps vouchers into strictly ordered Arabic RTL Excel rows:
 *   السنة | الشهر | التاريخ | البند | رقم الحساب | البيان | وارد | منصرف | رصيد | المعامل
 *
 * Rows are sorted chronologically ascending so the running balance (`رصيد`) progresses
 * truthfully across active (non-deleted, non-reverted) vouchers.
 */
export function buildVoucherExcelRows(
  vouchers: VoucherLike[],
  extractStatement: (desc?: string | null) => string = (d) => String(d || "").trim(),
): VoucherExcelRow[] {
  const sorted = [...(vouchers || [])].sort((a, b) => {
    const da = parseVoucherDate(a?.created_at || a?.date)?.getTime() ?? 0;
    const db = parseVoucherDate(b?.created_at || b?.date)?.getTime() ?? 0;
    return da - db;
  });

  let runningBalance = 0;
  return sorted.map((v) => {
    const dt = parseVoucherDate(v?.created_at || v?.date);
    const year = dt ? dt.getFullYear() : new Date().getFullYear();
    const month = dt ? dt.getMonth() + 1 : new Date().getMonth() + 1;
    const fullDate = dt ? formatDateDDMMYYYY(dt) : "";

    const rawAmount = Number(v?.amount || 0);
    const amount = Number.isFinite(rawAmount) ? Math.abs(rawAmount) : 0;
    const isReceipt = String(v?.type || "").toLowerCase().trim() === "receipt";
    const isActive = !v?.deleted && !v?.reverted;

    const incoming = isReceipt ? amount : 0;
    const outgoing = !isReceipt ? amount : 0;
    if (isActive) {
      runningBalance = Math.round((runningBalance + incoming - outgoing) * 100) / 100;
    }

    const rateRaw = Number(v?.exchange_rate || 1);
    const exchangeRate = Number.isFinite(rateRaw) && rateRaw > 0 ? rateRaw : 1;

    return {
      السنة: year,
      الشهر: month,
      التاريخ: fullDate,
      البند: String(v?.category || "").trim(),
      "رقم الحساب": String(v?.account_code || "").trim(),
      البيان: String(extractStatement(v?.description) || "").trim(),
      وارد: incoming,
      منصرف: outgoing,
      رصيد: runningBalance,
      المعامل: exchangeRate,
    };
  });
}

/**
 * Builds an RTL `.xlsx` workbook for the vouchers ledger with the exact required column order.
 */
export function buildVouchersRtlWorkbook(
  vouchers: VoucherLike[],
  extractStatement?: (desc?: string | null) => string,
  sheetName = "سجل السندات",
): XLSX.WorkBook {
  const rows = buildVoucherExcelRows(vouchers, extractStatement);
  const workbook = XLSX.utils.book_new();
  workbook.Workbook = {
    Views: [{ RTL: true }],
  };

  const worksheet = XLSX.utils.json_to_sheet(rows, {
    header: [...VOUCHER_EXCEL_HEADERS],
  });
  (worksheet as any)["!views"] = [{ rightToLeft: true, RTL: true }];
  worksheet["!cols"] = [
    { wch: 9 }, // السنة
    { wch: 8 }, // الشهر
    { wch: 13 }, // التاريخ
    { wch: 24 }, // البند
    { wch: 14 }, // رقم الحساب
    { wch: 42 }, // البيان
    { wch: 14 }, // وارد
    { wch: 14 }, // منصرف
    { wch: 15 }, // رصيد
    { wch: 11 }, // المعامل
  ];

  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));
  return workbook;
}

/**
 * Triggers a browser download of the RTL `.xlsx` vouchers workbook.
 */
export function downloadVouchersRtlExcel(
  vouchers: VoucherLike[],
  extractStatement?: (desc?: string | null) => string,
  baseFilename?: string,
): void {
  const workbook = buildVouchersRtlWorkbook(vouchers, extractStatement);
  const safeBase =
    (baseFilename || `سجل_السندات_المالية_${new Date().toISOString().slice(0, 10)}`).replace(
      /\.(csv|xlsx)$/i,
      "",
    );
  XLSX.writeFile(workbook, `${safeBase}.xlsx`);
}
