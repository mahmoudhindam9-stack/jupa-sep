import { translator, type AppLanguage } from "@/shared/services/translationService";
import type { VoucherSplitLine } from "@/shared/services/erpTypes";
import { isSafeImageSrc } from "@/shared/utils/imageUpload";
import { extractManualVoucherStatement } from "@/shared/utils/phoneCountryCode";
import {
  applyDefaultLetterheadToHtml,
  applyMonochromePrintStyleToHtml,
  isContractDocumentHtml,
  preloadDefaultLetterheadDataUrl,
  waitForDocumentImages,
} from "@/shared/utils/printLetterhead";

if (typeof window !== "undefined") {
  void preloadDefaultLetterheadDataUrl();
}

export type PrintColumn = { key: string; label: string; align?: "left" | "center" | "right" };

const escapeHtml = (value: unknown) => {
  const entities: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
  };
  return String(value ?? "").replace(/[&<>"]/g, (char) => entities[char] || char);
};

export function printAccountingDocument(options: {
  title: string;
  subtitle?: string;
  columns: PrintColumn[];
  rows: Record<string, unknown>[];
  totals?: { label: string; value: string }[];
  documentNo?: string;
  topSummaryHtml?: string;
  summaryHtml?: string;
  metaItems?: { label: string; value: string }[];
  noTranslateColumns?: string[];
  landscape?: boolean;
}) {
  if (typeof window === "undefined") return false;

  const noTranslateSet = new Set(options.noTranslateColumns || []);

  const head = options.columns
    .map(
      (column) =>
        `<th style="text-align:${column.align || "right"}">${escapeHtml(column.label)}</th>`,
    )
    .join("");

  const body = options.rows
    .map(
      (row) =>
        `<tr>${options.columns
          .map((column) => {
            const isVerbatim = noTranslateSet.has(column.key);
            const attrs = isVerbatim
              ? ` class="no-translate" dir="auto" style="text-align:${column.align || "right"};white-space:pre-wrap;word-break:break-word"`
              : ` style="text-align:${column.align || "right"}"`;
            return `<td${attrs}>${escapeHtml(row[column.key])}</td>`;
          })
          .join("")}</tr>`,
    )
    .join("");

  const totals = (options.totals || [])
    .map(
      (item) =>
        `<div class="total"><span>${escapeHtml(item.label)}</span><strong>${escapeHtml(item.value)}</strong></div>`,
    )
    .join("");

  const metaGrid = (options.metaItems || [])
    .map(
      (item) =>
        `<div class="meta-item"><span class="meta-label">${escapeHtml(item.label)}:</span> <strong>${escapeHtml(item.value)}</strong></div>`,
    )
    .join("");

  const pageOrientation = options.landscape ? "landscape" : "portrait";

  const htmlContent = `<!doctype html><html lang="ar"><head><meta charset="utf-8"/><title>${escapeHtml(options.title)}</title><style>
  @page{size:A4 ${pageOrientation};margin:8mm}
  *{box-sizing:border-box}
  html,body{width:100%;min-height:0;margin:0;padding:0;background:#ffffff;color:#000000}
  body{font-family:Tahoma,Arial,sans-serif;direction:rtl;text-align:right;filter:grayscale(100%)}
  h1{font-size:20px;margin:0 0 4px;color:#000000;text-align:center}
  .sub{color:#000000;font-size:12px;margin-bottom:14px;text-align:center}
  .meta{display:flex;justify-content:space-between;font-size:12px;margin-bottom:12px;border-bottom:2px solid #000000;padding-bottom:8px;font-weight:bold}
  .meta-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px;background:#f5f5f5;border:1px solid #000000;border-radius:8px;padding:10px;margin-bottom:12px;font-size:11px}
  .meta-item{display:flex;justify-content:space-between;gap:6px}
  .meta-label{color:#000000}
  table{width:100%;border-collapse:collapse;font-size:11px;margin-top:10px}
  th{background:#eeeeee;color:#000000;font-weight:bold;padding:8px;border:1px solid #000000}
  td{border:1px solid #000000;padding:8px;vertical-align:top;color:#000000}
  .totals{margin-top:16px;display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
  .total{border:1px solid #000000;border-radius:6px;padding:10px;background:#ffffff;display:flex;justify-content:space-between;font-size:12px}
  .signatures{margin-top:40px;display:grid;grid-template-columns:repeat(3,1fr);gap:20px;text-align:center;font-size:12px;color:#000000}
  .sig-line{border-top:1px dashed #000000;margin-top:35px;padding-top:6px;font-weight:bold}
  @media print{
    body{print-color-adjust:exact;-webkit-print-color-adjust:exact}
  }
  </style></head><body>
  <div class="meta">
    <span>مستند رقم: ${escapeHtml(options.documentNo || `DOC-${Date.now().toString().slice(-6)}`)}</span>
    <span>تاريخ الطباعة: ${escapeHtml(new Date().toLocaleDateString("ar-EG") + " " + new Date().toLocaleTimeString("ar-EG"))}</span>
  </div>
  <h1>${escapeHtml(options.title)}</h1>
  ${options.subtitle ? `<div class="sub">${escapeHtml(options.subtitle)}</div>` : ""}
  ${options.topSummaryHtml ? options.topSummaryHtml : ""}
  ${metaGrid ? `<div class="meta-grid">${metaGrid}</div>` : ""}
  <table><thead><tr>${head}</tr></thead><tbody>${body || `<tr><td colspan="${options.columns.length}" style="text-align:center">لا توجد بيانات</td></tr>`}</tbody></table>
  ${totals ? `<div class="totals">${totals}</div>` : ""}
  ${options.summaryHtml ? `<div class="summary-section" style="margin-top:16px; border:1px solid #000000; padding:10px; border-radius:6px; background-color:#ffffff;">${options.summaryHtml}</div>` : ""}
  <div class="signatures">
    <div><div class="sig-line">إعداد المحاسب / المسؤول</div></div>
    <div><div class="sig-line">المراجعة والتدقيق</div></div>
    <div><div class="sig-line">اعتماد الإدارة المالية</div></div>
  </div>
  </body></html>`;

  return printRawHtml(htmlContent);
}

export interface HalfA4VoucherPrintOptions {
  voucherType: "receipt" | "payment" | "transfer";
  title: string;
  entityTitle: string;
  departmentLabel?: string;
  documentNo: string;
  dateText: string;
  statusLabel?: string;
  amount: number;
  currency: string;
  exchangeRate?: number;
  invoiceTotal?: number;
  remainingCredit?: number;
  treasuryName: string;
  accountName: string;
  journalReference?: string;
  partyLabel?: string;
  partyName?: string;
  category: string;
  description: string;
  purchaseItems?: Array<{
    name_ar: string;
    unit: string;
    quantity: number;
    unit_price: number;
    total: number;
  }>;
  splitLines?: VoucherSplitLine[];
  lang?: AppLanguage;
}

export function buildHalfA4VoucherHtml(options: HalfA4VoucherPrintOptions): string {
  const isReceipt = options.voucherType === "receipt";
  const accentColor = "#000000";
  const accentBg = "#ffffff";
  const accentBorder = "#000000";
  const typeBadgeText = isReceipt ? "سند قبض" : "سند صرف";
  const amountFormatted = Number(options.amount || 0).toLocaleString("en-US", {
    maximumFractionDigits: 2,
  });
  const hasPurchaseItems = Array.isArray(options.purchaseItems) && options.purchaseItems.length > 0;
  const hasSplitLines = Array.isArray(options.splitLines) && options.splitLines.length > 0;
  const hasCredit = Number(options.remainingCredit || 0) > 0;

  const detailsSectionHtml = hasPurchaseItems
    ? `<table>
        <thead>
          <tr>
            <th style="width:24px;text-align:center">#</th>
            <th>الصنف المخزني</th>
            <th style="width:52px;text-align:center">الوحدة</th>
            <th style="width:48px;text-align:center">الكمية</th>
            <th style="width:72px;text-align:left">سعر الوحدة</th>
            <th style="width:82px;text-align:left">الإجمالي (${escapeHtml(options.currency)})</th>
          </tr>
        </thead>
        <tbody>
          ${options.purchaseItems!
            .map(
              (item, idx) => `<tr>
                <td style="text-align:center;font-weight:bold">${idx + 1}</td>
                <td style="font-weight:bold">${escapeHtml(item.name_ar)}</td>
                <td style="text-align:center">${escapeHtml(item.unit)}</td>
                <td style="text-align:center;font-family:monospace">${Number(item.quantity || 0).toLocaleString("en-US")}</td>
                <td style="text-align:left;font-family:monospace">${Number(item.unit_price || 0).toLocaleString("en-US")}</td>
                <td style="text-align:left;font-family:monospace;font-weight:bold">${Number(item.total || 0).toLocaleString("en-US")}</td>
              </tr>`,
            )
            .join("")}
        </tbody>
      </table>`
    : hasSplitLines
      ? `<table>
          <thead>
            <tr>
              <th style="width:26px;text-align:center">#</th>
              <th style="width:20%">البند / التصنيف</th>
              <th style="width:24%">الحساب المحاسبي</th>
              <th>البيان والتفاصيل</th>
              <th style="width:18%;text-align:left">المبلغ (${escapeHtml(options.currency)})</th>
            </tr>
          </thead>
          <tbody>
            ${options.splitLines!
              .map(
                (line, idx) => `<tr>
                  <td style="text-align:center;font-weight:bold">${idx + 1}</td>
                  <td style="font-weight:bold">${escapeHtml(line.category || options.category)}</td>
                  <td>${escapeHtml(line.account_name ? `${line.account_name} (${line.account_code})` : line.account_code || options.accountName)}</td>
                  <td class="no-translate" dir="auto" style="white-space:pre-wrap;word-break:break-word">${escapeHtml(line.description || extractManualVoucherStatement(options.description) || "—")}</td>
                  <td style="text-align:left;font-family:monospace;font-weight:900;color:${accentColor}">
                    ${Number(line.amount || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${escapeHtml(options.currency)}
                  </td>
                </tr>`,
              )
              .join("")}
          </tbody>
        </table>`
      : `<table>
        <thead>
          <tr>
            <th style="width:22%">البند / التصنيف</th>
            <th style="width:22%">الحساب المحاسبي</th>
            <th>البيان والتفاصيل</th>
            <th style="width:18%;text-align:left">المبلغ</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style="font-weight:bold">${escapeHtml(options.category)}</td>
            <td>${escapeHtml(options.accountName)}</td>
            <td class="no-translate" dir="auto" style="white-space:pre-wrap;word-break:break-word">${escapeHtml(extractManualVoucherStatement(options.description) || "—")}</td>
            <td style="text-align:left;font-family:monospace;font-weight:900;color:${accentColor}">
              ${amountFormatted} ${escapeHtml(options.currency)}
            </td>
          </tr>
        </tbody>
      </table>`;

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(options.title)}</title>
  <style>
    @page {
      size: A5 landscape;
      margin: 5mm;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      width: 100%;
      min-height: 0;
      background: #ffffff;
      color: #000000;
      font-family: Tahoma, 'Segoe UI', Arial, sans-serif;
      direction: rtl;
      text-align: right;
      filter: grayscale(100%);
    }
    .half-a4-top-slot {
      position: relative;
      width: 100%;
      min-height: 136mm;
      padding: 0;
      margin: 0;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .voucher-sheet {
      width: 100%;
      min-height: 136mm;
      border: 2.2px solid #000000;
      border-radius: 8px;
      padding: 12px 18px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      page-break-inside: avoid;
      background: #ffffff;
    }
    .voucher-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 2.5px solid #000000;
      padding-bottom: 8px;
      margin-bottom: 10px;
      gap: 10px;
    }
    .brand-title {
      font-size: 20px;
      font-weight: 900;
      color: #000000;
      line-height: 1.25;
    }
    .brand-sub {
      font-size: 12px;
      color: #000000;
      margin-top: 2px;
      font-weight: bold;
    }
    .type-center {
      text-align: center;
    }
    .type-badge {
      display: inline-block;
      background: ${accentBg};
      color: ${accentColor};
      border: 2px solid ${accentBorder};
      border-radius: 8px;
      padding: 5px 22px;
      font-size: 22px;
      font-weight: 900;
    }
    .status-sub {
      font-size: 12px;
      color: #000000;
      margin-top: 3px;
      font-weight: bold;
    }
    .doc-meta {
      text-align: left;
      font-size: 13px;
      line-height: 1.55;
      color: #000000;
    }
    .amount-banner {
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: ${accentBg};
      border: 2px solid ${accentBorder};
      border-radius: 8px;
      padding: 9px 14px;
      margin-bottom: 10px;
      gap: 10px;
    }
    .amount-main {
      font-size: 28px;
      font-weight: 900;
      font-family: monospace;
      color: ${accentColor};
      line-height: 1.15;
    }
    .amount-meta {
      font-size: 12.5px;
      color: #000000;
      font-weight: bold;
      display: flex;
      gap: 12px;
      flex-wrap: wrap;
    }
    .info-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
      background: #f5f5f5;
      border: 1.5px solid #000000;
      border-radius: 6px;
      padding: 8px 12px;
      margin-bottom: 10px;
      font-size: 13.5px;
    }
    .info-cell .lbl {
      display: block;
      font-size: 11.5px;
      color: #000000;
      margin-bottom: 2px;
      font-weight: bold;
    }
    .info-cell .val {
      font-weight: 900;
      color: #000000;
      word-break: break-word;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 14px;
      margin-bottom: 8px;
    }
    th {
      background: #eeeeee;
      color: #000000;
      font-weight: 900;
      padding: 7px 9px;
      border: 1.5px solid #000000;
      text-align: right;
      font-size: 13px;
    }
    td {
      border: 1.5px solid #000000;
      padding: 8px 10px;
      vertical-align: top;
      color: #000000;
      line-height: 1.45;
    }
    .signatures {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 18px;
      text-align: center;
      font-size: 13.5px;
      color: #000000;
      margin-top: 10px;
    }
    .sig-line {
      border-top: 1.5px dashed #000000;
      margin-top: 26px;
      padding-top: 5px;
      font-weight: 900;
    }
    @media print {
      body {
        print-color-adjust: exact;
        -webkit-print-color-adjust: exact;
      }
    }
  </style>
</head>
<body>
  <div class="half-a4-top-slot">
  <div class="voucher-sheet">
    <div>
      <div class="voucher-header">
        <div>
          <div class="brand-title">${escapeHtml(options.entityTitle)}</div>
          ${options.departmentLabel ? `<div class="brand-sub">${escapeHtml(options.departmentLabel)}</div>` : ""}
        </div>
        <div class="type-center">
          <div class="type-badge">${typeBadgeText}</div>
          <div class="status-sub">${escapeHtml(options.statusLabel || "معتمد ومرحّل محاسبياً")}</div>
        </div>
        <div class="doc-meta">
          <div><strong>رقم السند:</strong> <span style="font-family:monospace">#${escapeHtml(options.documentNo)}</span></div>
          <div><strong>التاريخ:</strong> ${escapeHtml(options.dateText)}</div>
        </div>
      </div>

      <div class="amount-banner">
        <div>
          <div style="font-size:12.5px;color:#000000;font-weight:bold">${isReceipt ? "المبلغ المقبوض:" : "المبلغ المصروف:"}</div>
          <div class="amount-main">${amountFormatted} ${escapeHtml(options.currency)}</div>
        </div>
        <div class="amount-meta">
          ${
            options.exchangeRate && Number(options.exchangeRate) > 0 && options.currency !== "USD"
              ? `<span>معامل الصرف: $1 = ${Number(options.exchangeRate).toLocaleString("en-US")} ${escapeHtml(options.currency)}</span>`
              : ""
          }
          ${
            hasCredit
              ? `<span>إجمالي الفاتورة: ${Number(options.invoiceTotal || options.amount).toLocaleString("en-US")} ${escapeHtml(options.currency)} | متبقي آجل: ${Number(options.remainingCredit).toLocaleString("en-US")} ${escapeHtml(options.currency)}</span>`
              : ""
          }
        </div>
      </div>

      <div class="info-grid">
        <div class="info-cell">
          <span class="lbl">الخزينة</span>
          <span class="val">${escapeHtml(options.treasuryName)}</span>
        </div>
        <div class="info-cell">
          <span class="lbl">الحساب المحاسبي</span>
          <span class="val">${escapeHtml(options.accountName)}</span>
        </div>
        <div class="info-cell">
          <span class="lbl">${escapeHtml(options.partyLabel || (isReceipt ? "استلمنا من" : "يصرف إلى"))}</span>
          <span class="val">${escapeHtml(options.partyName || "—")}</span>
        </div>
        <div class="info-cell">
          <span class="lbl">رقم القيد المحاسبي</span>
          <span class="val" style="font-family:monospace">${escapeHtml(options.journalReference || "مرحّل")}</span>
        </div>
      </div>

      ${detailsSectionHtml}
    </div>

    <div>
      <div class="signatures">
        <div><div class="sig-line">${isReceipt ? "المودِع / الدافع" : "المستلم"}</div></div>
        <div><div class="sig-line">أمين الخزينة / المحاسب</div></div>
        <div><div class="sig-line">اعتماد الإدارة</div></div>
      </div>
    </div>
  </div>
  </div>
</body>
</html>`;
}

export function printHalfA4VoucherDocument(options: HalfA4VoucherPrintOptions): boolean {
  if (typeof window === "undefined") return false;
  return printRawHtml(buildHalfA4VoucherHtml(options), options.lang);
}

export interface ReservationReceiptPrintOptions {
  referenceNumber: string;
  customerName: string;
  customerPhone: string;
  currency: string;
  exchangeRate?: number;
  treasuryName: string;
  totalAmount: number;
  parkAmount: number;
  restaurantAmount: number;
  settledAmount?: number;
  remainingAmount?: number;
  startDatetime: string;
  endDatetime: string;
  description?: string;
  status?: string;
  createdBy?: string;
  createdAt?: string;
  lang?: AppLanguage;
}

export function buildHalfA4ReservationReceiptHtml(
  options: ReservationReceiptPrintOptions,
): string {
  const lang: AppLanguage = options.lang || translator.getLanguage() || "ar";
  const isEn = lang === "en";
  const dir = isEn ? "ltr" : "rtl";
  const alignStart = isEn ? "left" : "right";
  const alignEnd = isEn ? "right" : "left";

  const fmtAmt = (n: number) =>
    Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const fmtDt = (iso: string) => {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(isEn ? "en-US" : "ar-EG", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const title = isEn
    ? `Reservation Receipt #${options.referenceNumber}`
    : `إيصال استلام حجز #${options.referenceNumber}`;

  const statusText =
    options.status === "settled"
      ? isEn
        ? "Fully Settled"
        : "تمت التصفية بالكامل"
      : options.status === "partially_settled"
        ? isEn
          ? "Partially Settled"
          : "تصفية جزئية"
        : isEn
          ? "Active — Deposited in Treasury"
          : "حجز نشط — مودَع بالخزينة";

  const remaining =
    options.remainingAmount !== undefined
      ? options.remainingAmount
      : Math.max(0, Number(options.totalAmount || 0) - Number(options.settledAmount || 0));

  return `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page {
      size: A5 landscape;
      margin: 5mm;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      width: 100%;
      min-height: 0;
      background: #ffffff;
      color: #000000;
      font-family: Tahoma, 'Segoe UI', Arial, sans-serif;
      direction: ${dir};
      text-align: ${alignStart};
      filter: grayscale(100%);
    }
    .half-a4-top-slot {
      position: relative;
      width: 100%;
      min-height: 136mm;
      padding: 0;
      margin: 0;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .receipt-sheet {
      width: 100%;
      min-height: 136mm;
      border: 2.2px solid #000000;
      border-radius: 8px;
      padding: 12px 16px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      background: #ffffff;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 2.5px solid #000000;
      padding-bottom: 8px;
      margin-bottom: 9px;
      gap: 10px;
    }
    .brand { font-size: 20px; font-weight: 900; color: #000000; }
    .brand-sub { font-size: 12px; color: #000000; margin-top: 2px; font-weight: bold; }
    .badge {
      display: inline-block;
      background: #ffffff;
      color: #000000;
      border: 2px solid #000000;
      border-radius: 8px;
      padding: 5px 18px;
      font-size: 19px;
      font-weight: 900;
    }
    .status-line { font-size: 12px; color: #000000; margin-top: 3px; font-weight: bold; }
    .doc-meta { text-align: ${alignEnd}; font-size: 12.5px; line-height: 1.5; color: #000000; }
    .amount-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: #ffffff;
      border: 2px solid #000000;
      border-radius: 8px;
      padding: 8px 14px;
      margin-bottom: 9px;
    }
    .amount-big { font-size: 26px; font-weight: 900; font-family: monospace; color: #000000; }
    .info-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
      background: #f5f5f5;
      border: 1.5px solid #000000;
      border-radius: 6px;
      padding: 8px 11px;
      margin-bottom: 9px;
      font-size: 13px;
    }
    .info-cell .lbl { display: block; font-size: 11px; color: #000000; margin-bottom: 2px; font-weight: bold; }
    .info-cell .val { font-weight: 900; color: #000000; }
    table { width: 100%; border-collapse: collapse; font-size: 13.5px; margin-bottom: 8px; }
    th {
      background: #eeeeee;
      color: #000000;
      font-weight: 900;
      padding: 7px 9px;
      border: 1.5px solid #000000;
      text-align: ${alignStart};
      font-size: 12.5px;
    }
    td { border: 1.5px solid #000000; padding: 7px 9px; color: #000000; line-height: 1.4; }
    .signatures {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 16px;
      text-align: center;
      font-size: 13px;
      color: #000000;
      margin-top: 8px;
    }
    .sig-line {
      border-top: 1.5px dashed #000000;
      margin-top: 24px;
      padding-top: 5px;
      font-weight: 900;
    }
    @media print {
      body { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
    }
  </style>
</head>
<body>
  <div class="half-a4-top-slot">
    <div class="receipt-sheet">
      <div>
        <div class="header">
          <div>
            <div class="brand">Dream Park Juba</div>
            <div class="brand-sub">${isEn ? "Financial Management — Reservations Desk" : "الإدارة المالية — قسم الحجوزات"}</div>
          </div>
          <div style="text-align:center">
            <div class="badge">${isEn ? "Reservation Deposit Receipt" : "إيصال استلام حجز"}</div>
            <div class="status-line">${escapeHtml(statusText)}</div>
          </div>
          <div class="doc-meta">
            <div><strong>${isEn ? "Ref No.:" : "رقم الحجز:"}</strong> <span style="font-family:monospace">#${escapeHtml(options.referenceNumber)}</span></div>
            <div><strong>${isEn ? "Issued:" : "تاريخ الإصدار:"}</strong> ${escapeHtml(fmtDt(options.createdAt || new Date().toISOString()))}</div>
          </div>
        </div>

        <div class="amount-bar">
          <div>
            <div style="font-size:12px;color:#000000;font-weight:bold">${isEn ? "Total Reservation Deposit Received:" : "إجمالي مبلغ الحجز المستلم:"}</div>
            <div class="amount-big">${fmtAmt(options.totalAmount)} ${escapeHtml(options.currency)}</div>
          </div>
          <div style="font-size:12px;color:#000000;font-weight:bold;text-align:${alignEnd}">
            <div>${isEn ? "Treasury:" : "الخزينة:"} ${escapeHtml(options.treasuryName)}</div>
            <div>${isEn ? `Remaining: ${fmtAmt(remaining)} ${escapeHtml(options.currency)}` : `المتبقي للتصفية: ${fmtAmt(remaining)} ${escapeHtml(options.currency)}`}</div>
            ${
              options.exchangeRate && Number(options.exchangeRate) > 0 && options.currency !== "USD"
                ? `<div>${isEn ? "Rate:" : "المعامل:"} $1 = ${Number(options.exchangeRate).toLocaleString("en-US")} ${escapeHtml(options.currency)}</div>`
                : ""
            }
          </div>
        </div>

        <div class="info-grid">
          <div class="info-cell">
            <span class="lbl">${isEn ? "Customer Name" : "اسم العميل"}</span>
            <span class="val">${escapeHtml(options.customerName)}</span>
          </div>
          <div class="info-cell">
            <span class="lbl">${isEn ? "Phone Number" : "رقم التليفون"}</span>
            <span class="val" style="font-family:monospace">${escapeHtml(options.customerPhone || "—")}</span>
          </div>
          <div class="info-cell">
            <span class="lbl">${isEn ? "Reservation Start" : "بداية الحجز"}</span>
            <span class="val">${escapeHtml(fmtDt(options.startDatetime))}</span>
          </div>
          <div class="info-cell">
            <span class="lbl">${isEn ? "Reservation End" : "نهاية الحجز"}</span>
            <span class="val">${escapeHtml(fmtDt(options.endDatetime))}</span>
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th style="width:32%">${isEn ? "Department Allocation" : "توزيع مبلغ الحجز"}</th>
              <th style="width:22%;text-align:${alignEnd}">${isEn ? "Allocated Amount" : "المبلغ المخصص"}</th>
              <th>${isEn ? "Statement / Notes" : "البيان والملاحظات"}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style="font-weight:bold">${isEn ? "Park Entry Tickets (Park Shift)" : "حجز تذاكر الدخول (وردية الحديقة)"}</td>
              <td style="text-align:${alignEnd};font-family:monospace;font-weight:bold;color:#000000">${fmtAmt(options.parkAmount)} ${escapeHtml(options.currency)}</td>
              <td rowspan="2" class="no-translate" dir="auto" style="vertical-align:top;white-space:pre-wrap;word-break:break-word">${escapeHtml(options.description || "—")}</td>
            </tr>
            <tr>
              <td style="font-weight:bold">${isEn ? "Restaurant Booking (Restaurant Shift)" : "حجز المطعم (وردية المطعم)"}</td>
              <td style="text-align:${alignEnd};font-family:monospace;font-weight:bold;color:#000000">${fmtAmt(options.restaurantAmount)} ${escapeHtml(options.currency)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div>
        <div class="signatures">
          <div><div class="sig-line">${isEn ? "Customer Signature" : "توقيع العميل"}</div></div>
          <div><div class="sig-line">${isEn ? "Treasury / Accountant" : "أمين الخزينة / المحاسب"}</div></div>
          <div><div class="sig-line">${isEn ? "Management Approval" : "اعتماد الإدارة"}</div></div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

export function printHalfA4ReservationReceipt(
  options: ReservationReceiptPrintOptions,
): boolean {
  if (typeof window === "undefined") return false;
  const targetLang: AppLanguage = options.lang || translator.getLanguage() || "ar";
  return printRawHtml(buildHalfA4ReservationReceiptHtml({ ...options, lang: targetLang }), {
    forceLang: targetLang,
  });
}

export function printEmployeeCustodyDocument(custody: {
  custody_number: string;
  voucher_reference?: string;
  employee_name: string;
  employee_phone?: string;
  treasury_name: string;
  settlement_treasury_name?: string;
  amount: number;
  currency: string;
  purpose: string;
  cost_center?: string;
  status: "open" | "settled";
  purchase_lines: Array<{
    line_number: number;
    description: string;
    account_code?: string;
    quantity: number;
    unit_price: number;
    total: number;
    receipt_number?: string;
    purchase_date?: string;
    notes?: string;
  }>;
  attachments: Array<{
    name: string;
    mime_type: string;
    data_url: string;
  }>;
  total_purchases: number;
  difference_amount: number;
  settlement_action?: "return_to_treasury" | "pay_employee" | "exact_match";
  settlement_notes?: string;
  settlement_journal_reference?: string;
  settled_at?: string;
  settled_by?: string;
  notes?: string;
  created_at: string;
  created_by?: string;
}): boolean {
  if (typeof window === "undefined") return false;

  const isSettled = custody.status === "settled";
  const fmt = (n: number) =>
    Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const curr = escapeHtml(custody.currency || "EGP");
  const diff = Number((Number(custody.amount || 0) - Number(custody.total_purchases || 0)).toFixed(2));
  const absDiff = Math.abs(diff);

  const outcomeText =
    diff > 0.005
      ? `رد المتبقي إلى الخزينة (${escapeHtml(custody.settlement_treasury_name || custody.treasury_name)}): ${fmt(absDiff)} ${curr}`
      : diff < -0.005
        ? `صرف الفرق المستحق للموظف من الخزينة (${escapeHtml(custody.settlement_treasury_name || custody.treasury_name)}): ${fmt(absDiff)} ${curr}`
        : `تطابق تام — لا يوجد فرق نقدي (0.00 ${curr})`;

  const outcomeBg = "#ffffff";
  const outcomeBorder = "#000000";
  const outcomeColor = "#000000";

  const lines = Array.isArray(custody.purchase_lines) ? custody.purchase_lines : [];
  const rowsHtml = lines
    .map(
      (line, idx) => `
      <tr>
        <td style="text-align:center;font-weight:bold;">${line.line_number || idx + 1}</td>
        <td>
          <div style="font-weight:700;color:#000000;">${escapeHtml(line.description)}</div>
          <div style="font-size:10px;color:#000000;margin-top:2px;">الحساب: ${escapeHtml(line.account_code || "الحساب الافتراضي")}</div>
          ${line.notes ? `<div style="font-size:10px;color:#000000;margin-top:2px;">${escapeHtml(line.notes)}</div>` : ""}
        </td>
        <td style="text-align:center;">${escapeHtml(line.receipt_number || "—")}</td>
        <td style="text-align:center;">${escapeHtml(line.purchase_date || "—")}</td>
        <td style="text-align:center;font-family:monospace;">${Number(line.quantity || 0).toLocaleString("en-US")}</td>
        <td style="text-align:center;font-family:monospace;">${fmt(line.unit_price)} ${curr}</td>
        <td style="text-align:left;font-family:monospace;font-weight:800;">${fmt(line.total)} ${curr}</td>
      </tr>`,
    )
    .join("");

  const attachments = Array.isArray(custody.attachments) ? custody.attachments : [];
  const imageAttachments = attachments.filter((a) => String(a.mime_type || "").startsWith("image/"));
  const otherAttachments = attachments.filter((a) => !String(a.mime_type || "").startsWith("image/"));

  const attachmentsHtml =
    attachments.length > 0
      ? `
    <div style="margin-top:16px;border:1px solid #000000;border-radius:8px;padding:12px;background:#ffffff;">
      <div style="font-size:12px;font-weight:800;color:#000000;margin-bottom:8px;">
        المستندات والفواتير المرفقة بالعهدة (${attachments.length} مرفق)
      </div>
      ${
        otherAttachments.length > 0
          ? `<ul style="margin:0 0 8px 0;padding-right:18px;font-size:11px;color:#000000;">
              ${otherAttachments.map((a) => `<li>${escapeHtml(a.name)}</li>`).join("")}
            </ul>`
          : ""
      }
      ${
        imageAttachments.length > 0
          ? `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:8px;">
              ${imageAttachments
                .slice(0, 6)
                .map(
                  (img) => `
                  <div style="border:1px solid #000000;border-radius:6px;padding:4px;background:#fff;text-align:center;">
                    <img src="${img.data_url}" alt="${escapeHtml(img.name)}" style="max-height:110px;max-width:100%;object-fit:contain;border-radius:4px;filter:grayscale(100%);" />
                    <div style="font-size:9px;color:#000000;margin-top:3px;word-break:break-all;">${escapeHtml(img.name)}</div>
                  </div>`,
                )
                .join("")}
            </div>`
          : ""
      }
    </div>`
      : "";

  const htmlContent = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"/>
  <title>${isSettled ? "مستند تسوية عهدة موظف" : "بيان عهدة موظف"} - ${escapeHtml(custody.custody_number)}</title>
  <style>
    @page{size:A4 portrait;margin:12mm}
    body{font-family:Tahoma,Arial,sans-serif;color:#000000;margin:0;padding:14px;background:#fff;direction:rtl;text-align:right;filter:grayscale(100%)}
    .header{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #000000;padding-bottom:10px;margin-bottom:14px}
    .brand{font-size:18px;font-weight:900;color:#000000}
    .badge{display:inline-block;padding:4px 12px;border-radius:6px;font-size:11px;font-weight:800;background:#ffffff;color:#000000;border:1px solid #000000}
    .meta-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;background:#f5f5f5;border:1px solid #000000;border-radius:8px;padding:10px;margin-bottom:14px;font-size:11px}
    .meta-cell .lbl{color:#000000;display:block;font-size:10px;margin-bottom:2px}
    .meta-cell .val{font-weight:800;color:#000000}
    table{width:100%;border-collapse:collapse;font-size:11px;margin-top:8px}
    th{background:#eeeeee;color:#000000;font-weight:700;padding:8px 6px;border:1px solid #000000}
    td{border:1px solid #000000;padding:7px 6px;vertical-align:top;color:#000000}
    tr:nth-child(even) td{background:#fafafa}
    .totals-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:14px}
    .tot-card{border:1px solid #000000;border-radius:8px;padding:10px;background:#ffffff}
    .tot-card .lbl{font-size:10px;color:#000000;display:block;margin-bottom:4px}
    .tot-card .val{font-size:15px;font-weight:900;font-family:monospace;color:#000000}
    .outcome-box{margin-top:12px;padding:12px;border-radius:8px;background:${outcomeBg};border:1.5px solid ${outcomeBorder};color:${outcomeColor};font-size:12px;font-weight:800;display:flex;justify-content:space-between;align-items:center}
    .signatures{margin-top:34px;display:grid;grid-template-columns:repeat(4,1fr);gap:14px;text-align:center;font-size:11px;color:#000000}
    .sig-line{border-top:1.5px dashed #000000;margin-top:38px;padding-top:6px;font-weight:800}
    @media print{body{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
  </style></head><body>
    <div class="header">
      <div>
        <div class="brand">الإدارة المالية — عهد الموظفين</div>
        <div style="font-size:13px;font-weight:800;color:#000000;margin-top:2px;">
          ${isSettled ? "مستند تسوية وإقفال عهدة موظف رسمي" : "بيان عهدة موظف ومشتريات قيد التسوية"}
        </div>
      </div>
      <div style="text-align:left;">
        <div class="badge">${isSettled ? "مُسوّاة ومُرحّلة محاسبياً" : "عهدة مفتوحة قيد التنفيذ"}</div>
        <div style="font-size:11px;font-weight:800;margin-top:4px;font-family:monospace;">${escapeHtml(custody.custody_number)}</div>
        <div style="font-size:10px;color:#000000;">تاريخ الطباعة: ${escapeHtml(new Date().toLocaleDateString("ar-EG"))}</div>
      </div>
    </div>

    <div class="meta-grid">
      <div class="meta-cell"><span class="lbl">الموظف مستلم العهدة</span><span class="val">${escapeHtml(custody.employee_name)}</span></div>
      <div class="meta-cell"><span class="lbl">رقم سند الصرف المرجعي</span><span class="val">${escapeHtml(custody.voucher_reference || "—")}</span></div>
      <div class="meta-cell"><span class="lbl">تاريخ صرف العهدة</span><span class="val">${escapeHtml(new Date(custody.created_at).toLocaleDateString("ar-EG"))}</span></div>
      <div class="meta-cell"><span class="lbl">خزينة الصرف</span><span class="val">${escapeHtml(custody.treasury_name)}</span></div>
      <div class="meta-cell"><span class="lbl">عملة العهدة</span><span class="val">${curr}</span></div>
      <div class="meta-cell"><span class="lbl">مركز التكلفة / البيان</span><span class="val">${escapeHtml(custody.purpose)}</span></div>
      ${
        isSettled
          ? `
        <div class="meta-cell"><span class="lbl">تاريخ التسوية</span><span class="val">${escapeHtml(custody.settled_at ? new Date(custody.settled_at).toLocaleDateString("ar-EG") : "—")}</span></div>
        <div class="meta-cell"><span class="lbl">رقم القيد المحاسبي الآلي</span><span class="val" style="font-family:monospace;">${escapeHtml(custody.settlement_journal_reference || "—")}</span></div>
        <div class="meta-cell"><span class="lbl">خزينة التسوية</span><span class="val">${escapeHtml(custody.settlement_treasury_name || custody.treasury_name)}</span></div>
      `
          : ""
      }
    </div>

    <div style="font-size:12px;font-weight:800;margin-bottom:4px;color:#000000;">
      كشف فواتير ومشتريات العهدة (بنفس عملة العهدة: ${curr})
    </div>
    <table>
      <thead>
        <tr>
          <th style="width:36px;text-align:center;">م</th>
          <th>البيان / وصف الصنف أو المصروف والحساب المحاسبي</th>
          <th style="width:85px;text-align:center;">رقم الفاتورة</th>
          <th style="width:85px;text-align:center;">التاريخ</th>
          <th style="width:60px;text-align:center;">الكمية</th>
          <th style="width:95px;text-align:center;">سعر الوحدة</th>
          <th style="width:105px;text-align:left;">الإجمالي (${curr})</th>
        </tr>
      </thead>
      <tbody>
        ${
          rowsHtml ||
          `<tr><td colspan="7" style="text-align:center;padding:18px;color:#000000;">لم يتم تسجيل بنود مشتريات على هذه العهدة</td></tr>`
        }
      </tbody>
    </table>

    <div class="totals-grid">
      <div class="tot-card">
        <span class="lbl">مبلغ العهدة المنصرف</span>
        <span class="val">${fmt(custody.amount)} ${curr}</span>
      </div>
      <div class="tot-card">
        <span class="lbl">إجمالي المشتريات والمصروفات</span>
        <span class="val">${fmt(custody.total_purchases)} ${curr}</span>
      </div>
      <div class="tot-card">
        <span class="lbl">صافي الفرق (العهدة - المشتريات)</span>
        <span class="val">${diff >= 0 ? "+" : "-"}${fmt(absDiff)} ${curr}</span>
      </div>
    </div>

    <div class="outcome-box">
      <span>نتيجة التسوية المالية: ${outcomeText}</span>
      ${custody.settlement_journal_reference ? `<span style="font-family:monospace;">قيد #${escapeHtml(custody.settlement_journal_reference)}</span>` : ""}
    </div>

    ${
      custody.settlement_notes || custody.notes
        ? `<div style="margin-top:10px;padding:8px 10px;border:1px solid #000000;border-radius:6px;font-size:11px;background:#fff;">
            <strong>ملاحظات:</strong> ${escapeHtml(custody.settlement_notes || custody.notes)}
          </div>`
        : ""
    }

    ${attachmentsHtml}

    <div class="signatures">
      <div><div class="sig-line">الموظف مستلم العهدة</div><div style="font-size:9.5px;color:#000000;margin-top:2px;">${escapeHtml(custody.employee_name)}</div></div>
      <div><div class="sig-line">أمين الخزينة</div><div style="font-size:9.5px;color:#000000;margin-top:2px;">الاسم والتوقيع</div></div>
      <div><div class="sig-line">المحاسب المسؤول</div><div style="font-size:9.5px;color:#000000;margin-top:2px;">المراجعة والترحيل</div></div>
      <div><div class="sig-line">اعتماد المدير المالي</div><div style="font-size:9.5px;color:#000000;margin-top:2px;">التوقيع والختم</div></div>
    </div>
  </body></html>`;

  return printRawHtml(htmlContent);
}


export function printRawHtml(
  htmlContent: string,
  titleOrOptions?:
    | string
    | {
        title?: string;
        forceLang?: AppLanguage;
        disableLetterhead?: boolean;
        colorMode?: "bw" | "color";
      },
): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;

  try {
    const customTitle = typeof titleOrOptions === "string" ? titleOrOptions : titleOrOptions?.title;
    const forceLang = typeof titleOrOptions === "object" ? titleOrOptions?.forceLang : undefined;
    const disableLetterhead =
      typeof titleOrOptions === "object" ? Boolean(titleOrOptions?.disableLetterhead) : false;
    const initialColorMode =
      typeof titleOrOptions === "object" ? titleOrOptions?.colorMode : undefined;
    const effectiveLang: AppLanguage = forceLang || translator.getLanguage() || "ar";
    const isEn = effectiveLang === "en";

    const localizedBaseHtml = isEn
      ? translator.translateHtmlDocument(htmlContent, "en")
      : htmlContent;

    const isContract = isContractDocumentHtml(localizedBaseHtml);
    let letterheadEnabled = isContract && !disableLetterhead;
    let colorModeEnabled = isContract && initialColorMode === "color";
    const buildRenderedHtml = () => {
      const withLetterhead = applyDefaultLetterheadToHtml(localizedBaseHtml, {
        enabled: letterheadEnabled,
        monochrome: !colorModeEnabled,
      });
      return colorModeEnabled ? withLetterhead : applyMonochromePrintStyleToHtml(withLetterhead);
    };

    let renderedHtml = buildRenderedHtml();

    // Remove any existing preview overlay
    const existingOverlay = document.getElementById("erp-print-preview-overlay");
    if (existingOverlay) {
      existingOverlay.remove();
    }

    // Extract title from HTML if available
    const titleMatch = localizedBaseHtml.match(/<title>(.*?)<\/title>/i);
    const rawDocTitle =
      customTitle ||
      titleMatch?.[1]?.trim() ||
      (isEn ? "Document Print Preview" : "معاينة وطباعة المستند المالي");
    const docTitle = isEn ? translator.t(rawDocTitle, "en") : rawDocTitle;

    const overlay = document.createElement("div");
    overlay.id = "erp-print-preview-overlay";
    overlay.dir = isEn ? "ltr" : "rtl";
    overlay.style.cssText =
      "position:fixed;inset:0;z-index:99999;background:rgba(15,23,42,0.82);backdrop-filter:blur(4px);display:flex;flex-direction:column;font-family:'Cairo','Tajawal',system-ui,sans-serif;";

    // Top control bar
    const toolbar = document.createElement("div");
    toolbar.id = "erp-print-preview-toolbar";
    toolbar.style.cssText =
      "display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:12px 20px;background:#0f172a;color:#f8fafc;border-bottom:1px solid #334155;box-shadow:0 4px 12px rgba(0,0,0,0.25);";

    const getSubtitleText = () => {
      if (isContract) {
        if (colorModeEnabled) {
          return isEn
            ? letterheadEnabled
              ? "Live Contract Preview — Premium Color Edition with Official Letterhead"
              : "Live Contract Preview — Premium Color Edition (No Letterhead)"
            : letterheadEnabled
              ? "معاينة حية للعقد — ألوان رسمية فاخرة بالورقة الرسمية للعقود"
              : "معاينة حية للعقد — ألوان رسمية فاخرة (بدون ترويسة)";
        }
        return isEn
          ? letterheadEnabled
            ? "Live Contract Preview — B&W Official Letterhead Ready"
            : "Live Contract Preview — B&W Plain Paper (No Letterhead)"
          : letterheadEnabled
            ? "معاينة حية للعقد — أبيض وأسود بالورقة الرسمية للعقود"
            : "معاينة حية للعقد — أبيض وأسود (بدون ترويسة)";
      }
      return isEn
        ? "Live B&W Print Preview — Clean Paper Without Header/Footer"
        : "معاينة حية للطباعة أبيض وأسود — بدون هيدر أو فوتر";
    };

    const titleWrap = document.createElement("div");
    titleWrap.style.cssText = "display:flex;align-items:center;gap:10px;";
    titleWrap.innerHTML = `
      <span style="display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:10px;background:#10b981;color:#fff;font-size:18px;font-weight:900;">🖨️</span>
      <div>
        <div style="font-size:14px;font-weight:800;color:#fff;">${escapeHtml(docTitle)}</div>
        <div id="erp-print-preview-subtitle" style="font-size:11px;color:#94a3b8;">${escapeHtml(getSubtitleText())}</div>
      </div>
    `;
    const syncSubtitle = () => {
      const sub = titleWrap.querySelector("#erp-print-preview-subtitle");
      if (sub) sub.textContent = getSubtitleText();
    };

    const actionsWrap = document.createElement("div");
    actionsWrap.style.cssText = "display:flex;align-items:center;gap:8px;flex-wrap:wrap;";

    const btnStyleBase =
      "display:inline-flex;align-items:center;gap:6px;padding:8px 14px;border-radius:10px;font-size:12px;font-weight:800;cursor:pointer;border:none;transition:all 0.15s ease;font-family:inherit;";

    const letterheadBtn = document.createElement("button");
    letterheadBtn.type = "button";
    const syncLetterheadBtn = () => {
      letterheadBtn.style.cssText = letterheadEnabled
        ? `${btnStyleBase}background:#b45309;color:#ffffff;border:1px solid #f59e0b;`
        : `${btnStyleBase}background:#1e293b;color:#cbd5e1;border:1px solid #475569;`;
      letterheadBtn.innerHTML = letterheadEnabled
        ? isEn
          ? "📄 Contract Letterhead: ON"
          : "📄 ترويسة العقد الرسمية: مفعّلة"
        : isEn
          ? "📄 Contract Letterhead: OFF"
          : "📄 ترويسة العقد الرسمية: معطّلة";
    };
    syncLetterheadBtn();

    const colorModeBtn = document.createElement("button");
    colorModeBtn.type = "button";
    colorModeBtn.id = "erp-contract-color-toggle-btn";
    const syncColorModeBtn = () => {
      colorModeBtn.style.cssText = colorModeEnabled
        ? `${btnStyleBase}background:#0e2744;color:#fef3c7;border:1.5px solid #c5a048;box-shadow:0 2px 10px rgba(197,160,72,0.35);`
        : `${btnStyleBase}background:#1e293b;color:#cbd5e1;border:1px solid #475569;`;
      colorModeBtn.innerHTML = colorModeEnabled
        ? isEn
          ? "🎨 Style: Premium Color"
          : "🎨 الطباعة: ألوان رسمية فاخرة"
        : isEn
          ? "🎨 Style: Black & White"
          : "🎨 الطباعة: أبيض وأسود";
    };
    syncColorModeBtn();

    const printBtn = document.createElement("button");
    printBtn.type = "button";
    printBtn.style.cssText = `${btnStyleBase}background:#10b981;color:#ffffff;box-shadow:0 2px 8px rgba(16,185,129,0.35);`;
    printBtn.innerHTML = isEn ? "🖨️ Print Now / Save PDF" : "🖨️ طباعة التقرير الآن / حفظ PDF";

    const popupBtn = document.createElement("button");
    popupBtn.type = "button";
    popupBtn.style.cssText = `${btnStyleBase}background:#2563eb;color:#ffffff;`;
    popupBtn.innerHTML = isEn ? "🗔 Open in New Window" : "🗔 فتح في نافذة مستقلة";

    const downloadBtn = document.createElement("button");
    downloadBtn.type = "button";
    downloadBtn.style.cssText = `${btnStyleBase}background:#334155;color:#f8fafc;border:1px solid #475569;`;
    downloadBtn.innerHTML = isEn ? "📥 Download Report" : "📥 تنزيل التقرير";

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.style.cssText = `${btnStyleBase}background:#e11d48;color:#ffffff;`;
    closeBtn.innerHTML = isEn ? "✕ Close Preview" : "✕ إغلاق المعاينة";

    if (isContract) {
      actionsWrap.appendChild(letterheadBtn);
      actionsWrap.appendChild(colorModeBtn);
    }
    actionsWrap.appendChild(printBtn);
    actionsWrap.appendChild(popupBtn);
    actionsWrap.appendChild(downloadBtn);
    actionsWrap.appendChild(closeBtn);

    toolbar.appendChild(titleWrap);
    toolbar.appendChild(actionsWrap);

    // Preview container & iframe
    const previewContainer = document.createElement("div");
    previewContainer.style.cssText =
      "flex:1;overflow:auto;padding:20px;display:flex;justify-content:center;align-items:flex-start;";

    const iframe = document.createElement("iframe");
    iframe.id = "erp-print-preview-iframe";
    iframe.style.cssText =
      "width:100%;max-width:1050px;min-height:calc(100vh - 105px);background:#ffffff;border:none;border-radius:12px;box-shadow:0 20px 50px rgba(0,0,0,0.45);";

    previewContainer.appendChild(iframe);
    overlay.appendChild(toolbar);
    overlay.appendChild(previewContainer);
    document.body.appendChild(overlay);
    document.body.classList.add("erp-print-modal-open");

    const closeOverlay = () => {
      document.body.classList.remove("erp-print-modal-open");
      window.removeEventListener("keydown", onEscKey);
      overlay.remove();
    };

    const onEscKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeOverlay();
    };
    window.addEventListener("keydown", onEscKey);

    closeBtn.onclick = closeOverlay;
    overlay.onclick = (e) => {
      if (e.target === previewContainer) closeOverlay();
    };

    const writeIframeContent = () => {
      renderedHtml = buildRenderedHtml();
      const doc = iframe.contentWindow?.document || iframe.contentDocument;
      if (doc) {
        doc.open();
        doc.write(renderedHtml);
        doc.close();
      }
      return doc;
    };

    // Write HTML into the preview iframe
    const initialDoc = writeIframeContent();

    letterheadBtn.onclick = () => {
      letterheadEnabled = !letterheadEnabled;
      syncLetterheadBtn();
      syncSubtitle();
      writeIframeContent();
    };

    colorModeBtn.onclick = () => {
      colorModeEnabled = !colorModeEnabled;
      syncColorModeBtn();
      syncSubtitle();
      writeIframeContent();
    };

    const triggerIframePrint = async () => {
      try {
        const doc = iframe.contentWindow?.document || iframe.contentDocument;
        await waitForDocumentImages(doc, 900);
        if (iframe.contentWindow) {
          iframe.contentWindow.focus();
          iframe.contentWindow.print();
          return;
        }
      } catch (err) {
        console.warn("[Print Preview] iframe print fallback:", err);
      }
      // Fallback if iframe print is restricted
      const w = window.open("", "_blank", "width=1100,height=850");
      if (w) {
        w.document.write(renderedHtml);
        w.document.close();
        w.focus();
        void waitForDocumentImages(w.document, 900).then(() => w.print());
      }
    };

    printBtn.onclick = () => {
      void triggerIframePrint();
    };

    popupBtn.onclick = () => {
      const w = window.open("", "_blank", "width=1100,height=850");
      if (w) {
        w.document.write(renderedHtml);
        w.document.close();
        w.focus();
        void waitForDocumentImages(w.document, 900).then(() => w.print());
      } else {
        void triggerIframePrint();
      }
    };

    downloadBtn.onclick = () => {
      const blob = new Blob([renderedHtml], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const safeName = docTitle.replace(/[^\u0600-\u06FFa-zA-Z0-9_-]+/g, "_");
      a.download = `${safeName || "financial_report"}_${new Date().toISOString().slice(0, 10)}.html`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    };

    // Automatically trigger browser print dialog once the letterhead image finishes rendering
    void waitForDocumentImages(initialDoc, 900).then(() => {
      setTimeout(() => {
        try {
          if (!document.body.contains(overlay)) return;
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch {
          // User still sees the full interactive preview modal and can click Print/Download
        }
      }, 220);
    });

    return true;
  } catch (err) {
    console.error("[Print Engine Error]", err);
    return false;
  }
}

export function printImportReportDocument(reportData: any) {
  if (!reportData || typeof window === "undefined") return false;

  const savedEntries = reportData.savedEntries || [];
  const newlyCreatedAccounts = reportData.newlyCreatedAccounts || [];

  const entriesRowsHtml = savedEntries
    .map((je: any, i: number) => {
      const totalDebit = (je.lines || []).reduce(
        (s: number, l: any) => s + (Number(l.debit) || 0),
        0,
      );
      const totalCredit = (je.lines || []).reduce(
        (s: number, l: any) => s + (Number(l.credit) || 0),
        0,
      );
      const isB = Math.abs(totalDebit - totalCredit) < 0.05;
      const currList = Array.from(
        new Set((je.lines || []).map((l: any) => l.currency || je.currency || "USD")),
      ).join(", ");

      const baseTotal = (je.lines || []).reduce((s: number, l: any) => {
        const debit = Number(l.debit || 0);
        const rate = Number(l.rate || 1);
        return s + (rate > 0 ? debit / rate : debit);
      }, 0);

      return `<tr>
      <td style="text-align:center">${i + 1}</td>
      <td style="font-weight:bold;color:#000000">${escapeHtml(je.reference || je.id || "-")}</td>
      <td>${escapeHtml(je.date || "-")}</td>
      <td>${escapeHtml(je.description || "-")}</td>
      <td style="text-align:center">${escapeHtml(currList)}</td>
      <td style="text-align:left;font-weight:bold">$${baseTotal.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
      <td style="text-align:center;font-weight:bold;color:#000000">${isB ? "متزن ✓" : "غير متزن ⚠️"}</td>
    </tr>`;
    })
    .join("");

  const accountsRowsHtml = newlyCreatedAccounts
    .map((acc: any) => {
      return `<tr>
      <td style="font-weight:bold;color:#000000">${escapeHtml(acc.code)}</td>
      <td>${escapeHtml(acc.name_ar || acc.name)}</td>
      <td>${escapeHtml(acc.type || "-")}</td>
      <td style="text-align:center">${escapeHtml(acc.currency || "USD")}</td>
    </tr>`;
    })
    .join("");

  const htmlContent = `<!doctype html><html lang="ar"><head><meta charset="utf-8"/><title>تقرير استيراد القيود المحاسبية</title><style>
  @page{size:A4 portrait;margin:12mm}
  body{font-family:Tahoma,Arial,sans-serif;color:#000000;margin:0;padding:16px;background:#fff;direction:rtl;text-align:right;filter:grayscale(100%)}
  h1{font-size:20px;margin:0 0 4px;color:#000000;text-align:center}
  .sub{color:#000000;font-size:12px;margin-bottom:18px;text-align:center}
  .summary-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:20px}
  .summary-card{border:1px solid #000000;border-radius:6px;padding:10px;background:#ffffff;text-align:center}
  .summary-card .val{font-size:16px;font-weight:bold;color:#000000;margin-top:4px}
  .summary-card .lbl{font-size:11px;color:#000000}
  .section-title{font-size:13px;font-weight:bold;margin-top:16px;margin-bottom:8px;color:#000000;border-bottom:2px solid #000000;padding-bottom:4px}
  table{width:100%;border-collapse:collapse;font-size:11px;margin-top:8px}
  th{background:#eeeeee;color:#000000;font-weight:bold;padding:8px;border:1px solid #000000;text-align:right}
  td{border:1px solid #000000;padding:8px;vertical-align:top;color:#000000}
  @media print{
    body{print-color-adjust:exact;-webkit-print-color-adjust:exact}
  }
  </style></head><body>
  <h1>تقرير نتائج استيراد وحفظ القيود المحاسبية</h1>
  <div class="sub">تاريخ الطباعة: ${new Date().toLocaleDateString("ar-EG")} ${new Date().toLocaleTimeString("ar-EG")}</div>
  
  <div class="summary-grid">
    <div class="summary-card"><div class="lbl">إجمالي القيود المحفوظة</div><div class="val">${reportData.savedEntriesCount || 0}</div></div>
    <div class="summary-card"><div class="lbl">القيود المتزنة</div><div class="val">${reportData.balancedEntriesCount || 0}</div></div>
    <div class="summary-card"><div class="lbl">الحسابات المضافة حديثاً</div><div class="val">${reportData.newAccountsCreated || 0}</div></div>
    <div class="summary-card"><div class="lbl">إجمالي القيمة المقومة (USD)</div><div class="val">$${(reportData.totalBaseUSD || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div></div>
  </div>

  <div class="section-title">قائمة القيود المستوردة والمستقرة في اليومية (${savedEntries.length})</div>
  <table>
    <thead>
      <tr>
        <th style="text-align:center">#</th>
        <th>رقم القيد / المرجع</th>
        <th>التاريخ</th>
        <th>شرح القيد المحاسبي</th>
        <th style="text-align:center">العملات</th>
        <th style="text-align:left">الإجمالي (USD)</th>
        <th style="text-align:center">حالة الاتزان</th>
      </tr>
    </thead>
    <tbody>
      ${entriesRowsHtml || '<tr><td colspan="7" style="text-align:center">لا توجد قيود</td></tr>'}
    </tbody>
  </table>

  ${
    newlyCreatedAccounts.length > 0
      ? `
  <div class="section-title" style="margin-top:24px">الحسابات الجديدة المضافة تلقائياً لدليل الحسابات (${newlyCreatedAccounts.length})</div>
  <table>
    <thead>
      <tr>
        <th>كود الحساب</th>
        <th>اسم الحساب</th>
        <th>نوع وتصنيف الحساب</th>
        <th style="text-align:center">العملة</th>
      </tr>
    </thead>
    <tbody>
      ${accountsRowsHtml}
    </tbody>
  </table>
  `
      : ""
  }
  </body></html>`;

  return printRawHtml(htmlContent);
}

export function printJournalEntryDocument(
  entry: any,
  accounts: any[] = [],
  formatCurrencyFn?: (val: number, curr?: string) => string,
) {
  if (!entry) return;
  const accountsMap = new Map((accounts || []).map((a: any) => [a.code, a.name_ar || a.name]));

  const rows = (entry.lines || []).map((line: any, idx: number) => {
    const accName = accountsMap.get(line.account_code) || line.account_name || "حساب محاسبي";
    const debit = Number(line.debit || 0);
    const credit = Number(line.credit || 0);
    const curr = line.currency || entry.currency || "USD";
    const fmt = formatCurrencyFn
      ? (v: number) => formatCurrencyFn(v, curr)
      : (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 2 });

    return {
      index: idx + 1,
      account: `${line.account_code} - ${accName}`,
      description: line.description || entry.description || "-",
      currency: curr,
      debit: debit > 0 ? `${fmt(debit)} ${curr}` : "-",
      credit: credit > 0 ? `${fmt(credit)} ${curr}` : "-",
    };
  });

  const totalDebit = (entry.lines || []).reduce(
    (s: number, l: any) => s + (Number(l.debit) || 0),
    0,
  );
  const totalCredit = (entry.lines || []).reduce(
    (s: number, l: any) => s + (Number(l.credit) || 0),
    0,
  );
  const mainCurr = entry.currency || "USD";
  const fmt = formatCurrencyFn
    ? (v: number) => formatCurrencyFn(v, mainCurr)
    : (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 2 });

  return printAccountingDocument({
    title: `سند قيد يومية عامة - رقم ${entry.reference || entry.id}`,
    subtitle: `التاريخ: ${entry.date || "-"} | البيان العام: ${entry.description || "بدون بيان"} | عملة القيد: ${mainCurr}`,
    documentNo: entry.reference || entry.id,
    columns: [
      { key: "index", label: "#", align: "center" },
      { key: "account", label: "الحساب / الدليل المحاسبي", align: "right" },
      { key: "description", label: "شرح الحركة / البيان الفرعي", align: "right" },
      { key: "currency", label: "العملة", align: "center" },
      { key: "debit", label: "جانب مدين", align: "left" },
      { key: "credit", label: "جانب دائن", align: "left" },
    ],
    rows,
    totals: [
      { label: "إجمالي الجانب المدين:", value: `${fmt(totalDebit)}` },
      { label: "إجمالي الجانب الدائن:", value: `${fmt(totalCredit)}` },
      {
        label: "حالة اتزان القيد:",
        value: Math.abs(totalDebit - totalCredit) < 0.05 ? "متزن ✓" : "غير متزن ⚠️",
      },
    ],
  });
}

export interface TreasuryMovementReportData {
  documentNo?: string;
  treasuryName: string;
  treasuryCode?: string;
  treasuryType?: string;
  treasuryCurrency?: string;
  responsibleEmployee?: string;
  branchName?: string;
  periodLabel?: string;
  startDate?: string;
  endDate?: string;
  startTime?: string;
  endTime?: string;
  openingBalance?: number;
  totalInflow?: number;
  totalOutflow?: number;
  netMovement?: number;
  closingBalance?: number;
  glClosingBalance?: number;
  reconciliationDiff?: number;
  currencyBreakdown?: {
    cashEGP: number;
    cashUSD: number;
    cashSSP: number;
    cardUSD: number;
    walletSSP: number;
  };
  transactions: {
    id: string;
    index: number;
    date: string;
    typeLabel: string;
    typeColor?: string;
    analyticalAccount: string;
    paymentMethodLabel: string;
    currency: string;
    balanceBefore?: number;
    inflow: number;
    outflow: number;
    runningBalance: number;
    note: string;
    reference: string;
    user: string;
  }[];
}

export function printTreasuryMovementDocument(data: TreasuryMovementReportData) {
  if (!data || typeof window === "undefined") return false;

  const docNo =
    data.documentNo ||
    `TR-DOC-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.floor(1000 + Math.random() * 9000)}`;
  const printTime = new Date().toLocaleString("ar-EG", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

  const txRowsHtml = (data.transactions || [])
    .map((tx) => {
      const beforeVal =
        typeof tx.balanceBefore === "number"
          ? tx.balanceBefore
          : Number((tx.runningBalance - tx.inflow + tx.outflow).toFixed(2));
      return `<tr>
        <td style="text-align:center;font-weight:bold;color:#000000">${tx.index}</td>
        <td style="font-family:monospace;font-weight:bold;color:#000000">${escapeHtml(tx.id || "-")}</td>
        <td style="font-size:10px;white-space:nowrap">${escapeHtml(tx.date || "-")}</td>
        <td style="text-align:center"><span style="display:inline-block;white-space:nowrap;background:#ffffff;color:#000000;border:1px solid #000000;padding:2px 6px;border-radius:4px;font-size:10px;font-weight:bold">${escapeHtml(tx.typeLabel)}</span></td>
        <td style="font-size:10px">${escapeHtml(tx.analyticalAccount || "-")}</td>
        <td style="text-align:center;font-size:10px">${escapeHtml(tx.paymentMethodLabel)} (${escapeHtml(tx.currency)})</td>
        <td style="text-align:left;font-family:monospace;color:#000000">${beforeVal.toLocaleString("en-US", { minimumFractionDigits: 2 })}</td>
        <td style="text-align:left;font-family:monospace;font-weight:bold;color:#000000">${tx.inflow > 0 ? `+${tx.inflow.toLocaleString("en-US", { minimumFractionDigits: 2 })}` : "-"}</td>
        <td style="text-align:left;font-family:monospace;font-weight:bold;color:#000000">${tx.outflow > 0 ? `-${tx.outflow.toLocaleString("en-US", { minimumFractionDigits: 2 })}` : "-"}</td>
        <td style="text-align:left;font-family:monospace;font-weight:bold;color:#000000">${tx.runningBalance.toLocaleString("en-US", { minimumFractionDigits: 2 })}</td>
        <td style="font-size:10px">${escapeHtml(tx.note || "-")}</td>
        <td style="font-family:monospace;font-size:10px">${escapeHtml(tx.reference || "-")}</td>
        <td style="font-size:10px;text-align:center">${escapeHtml(tx.user || "-")}</td>
      </tr>`;
    })
    .join("");

  const bd = data.currencyBreakdown;

  const htmlContent = `<!doctype html><html lang="ar"><head><meta charset="utf-8"/><title>سند حركة ومقبوضات الخزينة - ${escapeHtml(data.treasuryName)}</title><style>
  @page{size:A4 landscape;margin:8mm}
  body{font-family:Tahoma,Arial,sans-serif;color:#000000;margin:0;padding:12px;background:#fff;direction:rtl;text-align:right;filter:grayscale(100%)}
  .header-box{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #000000;padding-bottom:10px;margin-bottom:12px}
  .header-box .brand{font-size:18px;font-weight:bold;color:#000000}
  .header-box .doc-title{font-size:16px;font-weight:bold;color:#000000;text-align:center}
  .header-box .meta-right{font-size:11px;color:#000000;text-align:left}
  .info-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;background:#f5f5f5;border:1px solid #000000;border-radius:6px;padding:8px;margin-bottom:10px;font-size:11px}
  .info-item{display:flex;flex-direction:column}
  .info-item .lbl{color:#000000;font-size:10px}
  .info-item .val{font-weight:bold;color:#000000}
  .kpi-grid{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin-bottom:10px}
  .kpi-card{border:1px solid #000000;border-radius:6px;padding:8px;background:#fff;text-align:center}
  .kpi-card .lbl{font-size:10px;color:#000000;font-weight:bold}
  .kpi-card .val{font-size:14px;font-weight:bold;font-family:monospace;margin-top:2px;color:#000000}
  .currencies-bar{display:flex;gap:10px;background:#ffffff;border:1px solid #000000;border-radius:6px;padding:6px 12px;font-size:11px;margin-bottom:10px;align-items:center;flex-wrap:wrap}
  .currencies-bar strong{color:#000000}
  table{width:100%;border-collapse:collapse;font-size:10.5px;margin-top:6px}
  th{background:#eeeeee;color:#000000;font-weight:bold;padding:6px;border:1px solid #000000;text-align:right;font-size:10px}
  td{border:1px solid #000000;padding:5px;vertical-align:middle;color:#000000}
  tr:nth-child(even){background:#fafafa}
  .totals-row{background:#eeeeee;font-weight:bold;font-family:monospace}
  .signatures{margin-top:25px;display:grid;grid-template-columns:repeat(4,1fr);gap:15px;text-align:center;font-size:11px;color:#000000}
  .sig-line{border-top:1px dashed #000000;margin-top:30px;padding-top:4px;font-weight:bold}
  @media print{
    body{print-color-adjust:exact;-webkit-print-color-adjust:exact}
    th{background:#eeeeee !important;color:#000000 !important}
  }
  </style></head><body>
  <div class="header-box">
    <div class="brand">
      كشف حركة الخزينة
    </div>
    <div>
      <div class="doc-title">سند كشف حركة ومقبوضات الخزينة</div>
      <div style="font-size:11px;color:#000000;font-weight:bold;text-align:center">${escapeHtml(data.treasuryName)} (${escapeHtml(data.treasuryCode || "حساب نقدي")})</div>
    </div>
    <div class="meta-right">
      <div><strong>رقم المستند:</strong> ${escapeHtml(docNo)}</div>
      <div><strong>تاريخ الطباعة:</strong> ${escapeHtml(printTime)}</div>
      <div><strong>الفرع:</strong> ${escapeHtml(data.branchName || "الفرع الرئيسي")}</div>
    </div>
  </div>

  <div class="info-grid">
    <div class="info-item"><span class="lbl">الخزينة / الحساب:</span><span class="val">${escapeHtml(data.treasuryName)} (${escapeHtml(data.treasuryCurrency || "MULTI")})</span></div>
    <div class="info-item"><span class="lbl">أمين الصندوق المسؤول:</span><span class="val">${escapeHtml(data.responsibleEmployee || "غير محدد")}</span></div>
    <div class="info-item"><span class="lbl">الفترة المحددة:</span><span class="val">${escapeHtml(data.periodLabel || "كامل السجل")}</span></div>
    <div class="info-item"><span class="lbl">النطاق الزمني:</span><span class="val">${data.startDate ? `${data.startDate} ${data.startTime || ""}` : "من البداية"} إلى ${data.endDate ? `${data.endDate} ${data.endTime || ""}` : "الآن"}</span></div>
  </div>

  <div class="kpi-grid">
    <div class="kpi-card"><div class="lbl">الرصيد الافتتاحي (بداية المدة)</div><div class="val">${(data.openingBalance || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}</div></div>
    <div class="kpi-card"><div class="lbl">إجمالي المقبوضات / الوارد (+)</div><div class="val">+${(data.totalInflow || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}</div></div>
    <div class="kpi-card"><div class="lbl">إجمالي المدفوعات / الصادر (-)</div><div class="val">-${(data.totalOutflow || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}</div></div>
    <div class="kpi-card"><div class="lbl">صافي التغير المالي</div><div class="val">${(data.netMovement || 0) >= 0 ? "+" : ""}${(data.netMovement || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}</div></div>
    <div class="kpi-card"><div class="lbl">الرصيد الختامي الدفتري</div><div class="val">${(data.closingBalance || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}</div></div>
  </div>

  ${
    typeof data.reconciliationDiff === "number" && Math.abs(data.reconciliationDiff) >= 0.01
      ? `<div style="border:2px solid #000000;background:#f5f5f5;padding:8px 12px;margin-bottom:10px;font-size:11px;font-weight:bold">
          تنبيه مطابقة: الرصيد المحسوب من دفتر الأستاذ العام (${(data.glClosingBalance || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}) يختلف عن صافي سجل الحركات (${(data.closingBalance || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}) بفارق قدره ${(data.reconciliationDiff || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })} — تم الحفاظ على الرصيد الافتتاحي الحقيقي دون تعديل.
        </div>`
      : ""
  }

  ${
    bd
      ? `<div class="currencies-bar">
      <span><strong>أرصدة العملات الحالية:</strong></span>
      <span>نقدي (EGP): <strong>${(bd.cashEGP || 0).toLocaleString()} EGP</strong></span>
      <span>|</span>
      <span>نقدي (USD): <strong>${(bd.cashUSD || 0).toLocaleString()} USD</strong></span>
      <span>|</span>
      <span>نقدي (SSP): <strong>${(bd.cashSSP || 0).toLocaleString()} SSP</strong></span>
      <span>|</span>
      <span>فيزا (USD): <strong>${(bd.cardUSD || 0).toLocaleString()} USD</strong></span>
      <span>|</span>
      <span>محفظة (SSP): <strong>${(bd.walletSSP || 0).toLocaleString()} SSP</strong></span>
    </div>`
      : ""
  }

  <table>
    <thead>
      <tr>
        <th style="width:25px;text-align:center">#</th>
        <th style="width:75px">رقم الحركة</th>
        <th style="width:110px">التاريخ والتوقيت</th>
        <th style="width:75px;text-align:center">نوع الحركة</th>
        <th>الحساب التحليلي المقابل</th>
        <th style="width:90px;text-align:center">الدفع / العملة</th>
        <th style="width:82px;text-align:left">الرصيد قبل</th>
        <th style="width:80px;text-align:left">الوارد (+)</th>
        <th style="width:80px;text-align:left">الصادر (-)</th>
        <th style="width:85px;text-align:left">الرصيد بعد</th>
        <th>البيان والملاحظات</th>
        <th style="width:75px">المرجع</th>
        <th style="width:65px;text-align:center">المسؤول</th>
      </tr>
    </thead>
    <tbody>
      ${txRowsHtml || '<tr><td colspan="13" style="text-align:center;padding:20px;font-weight:bold;color:#000000">لا توجد حركات مسجلة خلال الفترة المحددة</td></tr>'}
    </tbody>
    ${
      data.transactions && data.transactions.length > 0
        ? `<tfoot>
      <tr class="totals-row">
        <td colspan="7" style="text-align:left;font-family:Tahoma,sans-serif;padding:6px">الإجماليات الكلية للحركات (${data.transactions.length} حركة):</td>
        <td style="text-align:left">+${(data.totalInflow || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}</td>
        <td style="text-align:left">-${(data.totalOutflow || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}</td>
        <td style="text-align:left">${(data.closingBalance || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}</td>
        <td colspan="3" style="text-align:center;font-size:10px;font-family:Tahoma,sans-serif">صافي التدفق: ${(data.netMovement || 0) >= 0 ? "+" : ""}${(data.netMovement || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}</td>
      </tr>
    </tfoot>`
        : ""
    }
  </table>

  <div class="signatures">
    <div><div class="sig-line">أمين الصندوق / الكاشير</div></div>
    <div><div class="sig-line">إعداد المحاسب المسؤول</div></div>
    <div><div class="sig-line">المراجعة والتدقيق الداخلي</div></div>
    <div><div class="sig-line">اعتماد المدير المالي العام</div></div>
  </div>
  </body></html>`;

  return printRawHtml(htmlContent);
}

export interface SmartStocktakingItemRow {
  code?: string;
  barcode?: string;
  name_ar: string;
  name_en?: string;
  image_url?: string;
  category?: string;
  unit: string;
  bookQuantity: number;
  minLevel?: number;
  unitCost?: number;
  warehouseName?: string;
}

export interface SmartStocktakingSheetOptions {
  warehouseName?: string;
  branchName?: string;
  blindCount?: boolean;
  reportTitle?: string;
  responsiblePerson?: string;
  items: SmartStocktakingItemRow[];
}

export function buildSmartStocktakingSheetHtml(options: SmartStocktakingSheetOptions): string {
  const isEn = translator.getLanguage() === "en";
  const dir = isEn ? "ltr" : "rtl";
  const alignStart = isEn ? "left" : "right";
  const alignEnd = isEn ? "right" : "left";
  const resizeEdge = isEn ? "right" : "left";
  const tr = (val?: string | null, fallback = "") => {
    const raw = String(val || fallback);
    return isEn ? translator.t(raw, "en") : raw;
  };

  const printTime = new Date().toLocaleString(isEn ? "en-US" : "ar-EG", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const docNo = `STK-CNT-${Date.now().toString().slice(-6)}`;
  const blind = Boolean(options.blindCount);
  const items = options.items || [];
  const lowStockCount = items.filter((i) => i.bookQuantity <= (i.minLevel ?? 0)).length;
  const totalBookValue = items.reduce(
    (sum, i) => sum + Number(i.bookQuantity || 0) * Number(i.unitCost || 0),
    0,
  );

  const rowsHtml = items
    .map((item, idx) => {
      const isLow = item.bookQuantity <= (item.minLevel ?? 0);
      const displayItemName = isEn
        ? (item.name_en && item.name_en.trim()) || tr(item.name_ar)
        : item.name_ar;
      const thumbHtml = isSafeImageSrc(item.image_url)
        ? `<img class="item-thumb" src="${escapeHtml(item.image_url)}" alt="" />`
        : "";
      return `
      <tr>
        <td style="text-align:center;width:36px">
          <div class="check-box-main" title="${isEn ? "Check box" : "مربع علامة الفحص"}"></div>
        </td>
        <td style="text-align:center;font-family:monospace;font-weight:bold;width:26px">${idx + 1}</td>
        <td style="font-family:monospace;font-size:10px;width:72px;font-weight:bold;color:#334155;white-space:nowrap">
          ${escapeHtml(item.code || item.barcode || `ITM-${idx + 1}`)}
        </td>
        <td class="col-item-name">
          <div class="item-name-cell">
            ${thumbHtml}
            <span class="item-name-text">${escapeHtml(displayItemName)}</span>
            ${
              isLow && !blind
                ? `<span class="low-badge">${isEn ? "Low" : "نقص"}</span>`
                : ""
            }
          </div>
        </td>
        <td style="font-size:10px;color:#475569;width:88px">
          ${escapeHtml(tr(item.category, isEn ? "Raw Materials" : "خامات ومواد أولية"))}
        </td>
        <td style="text-align:center;font-weight:bold;width:48px;background:#f8fafc;white-space:nowrap">
          ${escapeHtml(tr(item.unit, isEn ? "Unit" : "وحدة"))}
        </td>
        ${
          blind
            ? ""
            : `<td style="text-align:center;font-family:monospace;font-weight:bold;font-size:11.5px;width:68px;background:#f1f5f9;color:${isLow ? "#dc2626" : "#0f172a"};white-space:nowrap">
                ${Number(item.bookQuantity || 0).toFixed(2)}
              </td>`
        }
        <td style="width:88px;padding:4px 5px">
          <div class="write-field"></div>
        </td>
        <td style="width:76px;padding:4px 5px">
          <div class="write-field"></div>
        </td>
        <td style="width:138px;font-size:9.5px;color:#334155;white-space:nowrap">
          <div class="cond-row">
            <span class="cond-item"><span class="mini-box"></span> ${isEn ? "Good" : "سليم"}</span>
            <span class="cond-item"><span class="mini-box"></span> ${isEn ? "Damaged" : "تالف"}</span>
            <span class="cond-item"><span class="mini-box"></span> ${isEn ? "Expired" : "منتهي"}</span>
          </div>
        </td>
      </tr>`;
    })
    .join("");

  const titleText = options.reportTitle
    ? tr(options.reportTitle)
    : isEn
      ? "Smart Inventory Stocktaking Sheet"
      : "استمارة ومحضر الجرد الذكي للمخزون";

  return `<!DOCTYPE html>
<html dir="${dir}" lang="${isEn ? "en" : "ar"}">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(isEn ? "Smart Inventory Stocktaking Sheet" : "قائمة الجرد الذكي للمخزون")} - ${escapeHtml(docNo)}</title>
  <style id="dynamic-page-style">@page { size: A4 portrait; margin: 10mm; }</style>
  <style>
    :root {
      --item-name-width: 240px;
    }
    * { box-sizing: border-box; }
    body {
      font-family: ${isEn ? "'Inter', 'Segoe UI', Arial, sans-serif" : "Tahoma, 'Segoe UI', Arial, sans-serif"};
      color: #000000;
      margin: 0;
      padding: 8px;
      background: #ffffff;
      direction: ${dir};
      text-align: ${alignStart};
      filter: grayscale(100%);
    }
    .header-box {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 2px solid #000000;
      padding-bottom: 10px;
      margin-bottom: 12px;
    }
    .brand { font-size: 19px; font-weight: 900; color: #000000; }
    .brand-sub { font-size: 10px; color: #000000; margin-top: 2px; }
    .doc-title { font-size: 17px; font-weight: 900; color: #000000; text-align: center; }
    .doc-subtitle {
      font-size: 11px;
      font-weight: bold;
      color: #000000;
      text-align: center;
      margin-top: 3px;
      background: #ffffff;
      border: 1px solid #000000;
      padding: 2px 10px;
      border-radius: 999px;
      display: inline-block;
    }
    .meta-box { font-size: 10.5px; color: #000000; text-align: ${alignEnd}; line-height: 1.5; }
    .info-bar {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
      background: #f5f5f5;
      border: 1.5px solid #000000;
      border-radius: 8px;
      padding: 8px 10px;
      margin-bottom: 10px;
      font-size: 11px;
    }
    .info-cell .lbl { font-size: 9.5px; color: #000000; display: block; }
    .info-cell .val { font-weight: bold; color: #000000; font-size: 11.5px; }
    .instructions-banner {
      background: #ffffff;
      border: 1px dashed #000000;
      border-radius: 6px;
      padding: 6px 10px;
      margin-bottom: 10px;
      font-size: 10.5px;
      color: #000000;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }
    .resize-toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      background: #f5f5f5;
      border: 1.5px solid #000000;
      border-radius: 8px;
      padding: 7px 12px;
      margin-bottom: 10px;
      font-size: 11px;
      color: #000000;
    }
    .resize-controls {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
    }
    .resize-btn {
      background: #ffffff;
      color: #000000;
      border: 1px solid #000000;
      border-radius: 6px;
      padding: 4px 9px;
      font-size: 11px;
      font-weight: bold;
      cursor: pointer;
      font-family: inherit;
    }
    .resize-btn:hover { background: #eeeeee; }
    .resize-btn.primary {
      background: #000000;
      color: #ffffff;
      border-color: #000000;
    }
    .resize-btn.primary:hover { background: #333333; }
    .resize-range {
      width: 150px;
      accent-color: #000000;
      cursor: ew-resize;
    }
    .resize-readout {
      font-family: monospace;
      font-weight: bold;
      background: #ffffff;
      border: 1px solid #000000;
      border-radius: 5px;
      padding: 2px 7px;
      min-width: 52px;
      text-align: center;
      color: #000000;
    }
    .table-wrap {
      width: 100%;
      overflow-x: auto;
    }
    table.stocktake-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 11px;
      table-layout: auto;
    }
    th {
      background: #eeeeee;
      color: #000000;
      font-weight: bold;
      padding: 7px 5px;
      border: 1px solid #000000;
      font-size: 10px;
      text-align: ${alignStart};
    }
    td {
      border: 1px solid #000000;
      padding: 5px 5px;
      vertical-align: middle;
      color: #000000;
    }
    th.col-item-name {
      position: relative;
      width: var(--item-name-width);
      min-width: var(--item-name-width);
      white-space: nowrap;
      padding-${resizeEdge}: 14px;
    }
    td.col-item-name {
      width: var(--item-name-width);
      min-width: var(--item-name-width);
      white-space: nowrap;
    }
    .item-name-cell {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      white-space: nowrap;
    }
    .item-name-text {
      font-weight: bold;
      font-size: 11.5px;
      color: #000000;
      white-space: nowrap;
    }
    .item-thumb {
      width: 20px;
      height: 20px;
      border-radius: 4px;
      object-fit: cover;
      border: 1px solid #000000;
      flex-shrink: 0;
      background: #ffffff;
      filter: grayscale(100%);
    }
    .col-resize-handle {
      position: absolute;
      top: 0;
      bottom: 0;
      ${resizeEdge}: 0;
      width: 10px;
      cursor: col-resize;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(0, 0, 0, 0.1);
      border-${alignStart}: 2px solid #000000;
      user-select: none;
      touch-action: none;
    }
    .col-resize-handle:hover,
    .col-resize-handle.active {
      background: rgba(0, 0, 0, 0.25);
    }
    .col-resize-handle::after {
      content: "";
      width: 2px;
      height: 14px;
      background: #000000;
      border-radius: 2px;
    }
    tr:nth-child(even) { background: #fafafa; }
    tr { page-break-inside: avoid; }
    .check-box-main {
      width: 18px;
      height: 18px;
      border: 2px solid #000000;
      border-radius: 4px;
      margin: 0 auto;
      background: #ffffff;
    }
    .write-field {
      height: 22px;
      border: 1.5px dashed #000000;
      border-radius: 4px;
      background: #ffffff;
    }
    .cond-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
    }
    .cond-item {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      font-weight: bold;
      font-size: 9px;
    }
    .mini-box {
      display: inline-block;
      width: 11px;
      height: 11px;
      border: 1.5px solid #000000;
      border-radius: 2px;
      background: #ffffff;
    }
    .low-badge {
      display: inline-block;
      padding: 1px 5px;
      font-size: 8.5px;
      background: #ffffff;
      color: #000000;
      border: 1px solid #000000;
      border-radius: 4px;
      white-space: nowrap;
    }
    .summary-notes {
      margin-top: 12px;
      border: 1.5px solid #000000;
      border-radius: 8px;
      padding: 8px 12px;
      min-height: 58px;
      font-size: 10.5px;
      color: #000000;
    }
    .signatures {
      margin-top: 22px;
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 20px;
      text-align: center;
      font-size: 11px;
      page-break-inside: avoid;
    }
    .sig-line {
      border-top: 1.5px dashed #000000;
      margin-top: 34px;
      padding-top: 5px;
      font-weight: bold;
      color: #000000;
    }
    @media print {
      body { print-color-adjust: exact; -webkit-print-color-adjust: exact; padding: 0; }
      th { background: #eeeeee !important; color: #000000 !important; }
      .no-print { display: none !important; }
      .table-wrap { overflow: visible !important; }
      th.col-item-name, td.col-item-name {
        width: var(--item-name-width) !important;
        min-width: var(--item-name-width) !important;
        white-space: nowrap !important;
      }
      th.col-item-name { padding-${resizeEdge}: 5px !important; }
    }
  </style>
</head>
<body>
  <div class="header-box">
    <div>
      <div class="brand">${isEn ? "Inventory Control" : "الرقابة المخزنية"}</div>
      <div class="brand-sub">${isEn ? "Smart Warehouse & Inventory Control System" : "نظام إدارة المستودعات والرقابة المخزنية الذكية"}</div>
    </div>
    <div style="text-align:center">
      <div class="doc-title">${escapeHtml(titleText)}</div>
      <div class="doc-subtitle">${
        blind
          ? isEn
            ? "Blind Field Stocktake Form (Book Balance Hidden)"
            : "نموذج جرد أعمى للمطابقة الميدانية (بدون إظهار الرصيد الدفتري)"
          : isEn
            ? "Detailed Stocktake Form Compared Against Book Balance"
            : "نموذج جرد تفصيلي بالمقارنة مع الرصيد الدفتري"
      }</div>
    </div>
    <div class="meta-box">
      <div><strong>${isEn ? "Stocktake Ref:" : "رقم محضر الجرد:"}</strong> ${escapeHtml(docNo)}</div>
      <div><strong>${isEn ? "Issue Date & Time:" : "تاريخ وتوقيت الإصدار:"}</strong> ${escapeHtml(printTime)}</div>
      <div><strong>${isEn ? "Branch:" : "الفرع:"}</strong> ${escapeHtml(tr(options.branchName, isEn ? "Main Branch" : "الفرع الرئيسي"))}</div>
    </div>
  </div>

  <div class="info-bar">
    <div class="info-cell">
      <span class="lbl">${isEn ? "Target Warehouse:" : "المستودع / المخزن المستهدف:"}</span>
      <span class="val">${escapeHtml(tr(options.warehouseName, isEn ? "All Warehouses (Full Count)" : "جميع المخازن (جرد شامل)"))}</span>
    </div>
    <div class="info-cell">
      <span class="lbl">${isEn ? "Total Items Listed:" : "إجمالي عدد الأصناف بالقائمة:"}</span>
      <span class="val">${items.length} ${isEn ? "items" : "صنف مخزني"}</span>
    </div>
    <div class="info-cell">
      <span class="lbl">${isEn ? "Below Minimum Stock:" : "أصناف دون الحد الأدنى:"}</span>
      <span class="val">${lowStockCount} ${isEn ? "items" : "صنف"}</span>
    </div>
    <div class="info-cell">
      <span class="lbl">${
        blind
          ? isEn
            ? "Field Count Officer:"
            : "مسؤول الجرد الميداني:"
          : isEn
            ? "Total Book Value:"
            : "إجمالي القيمة الدفترية:"
      }</span>
      <span class="val">${
        blind
          ? escapeHtml(tr(options.responsiblePerson, isEn ? "Stocktaking Committee" : "لجنة الجرد"))
          : `${totalBookValue.toLocaleString("en-US", { minimumFractionDigits: 2 })}`
      }</span>
    </div>
  </div>

  <div class="instructions-banner">
    <span><strong>${isEn ? "Smart Stocktake Instructions:" : "تعليمات الجرد الذكي:"}</strong> ${
      isEn
        ? "Mark (✓) in the check box <strong>[ ☐ ]</strong> next to each item once counted, then record the actual quantity and expiry condition accurately."
        : "ضع علامة (✓) في مربع الفحص <strong>[ ☐ ]</strong> بجانب كل صنف فور عده، واكتب الكمية الفعلية وحالة الصلاحية بدقة."
    }</span>
    <span><strong>${isEn ? "Actual Count Date:" : "تاريخ الجرد الفعلي:"}</strong> ____ / ____ / 2026</span>
  </div>

  <div class="resize-toolbar no-print">
    <div>
      <strong>${isEn ? "Resize Item Name Column (Single Line):" : "تعديل عرض خانة اسم الصنف (سطر واحد):"}</strong>
      <span style="margin-inline-start:6px">${isEn ? "Drag the column edge or use the slider before printing" : "اسحب حافة العمود أو استخدم شريط التحكم قبل الطباعة"}</span>
    </div>
    <div class="resize-controls">
      <button type="button" class="resize-btn" id="btn-dec-width" title="-20px">-</button>
      <input type="range" class="resize-range" id="name-col-range" min="140" max="500" step="5" value="240" />
      <button type="button" class="resize-btn" id="btn-inc-width" title="+20px">+</button>
      <span class="resize-readout" id="width-readout">240px</span>
      <button type="button" class="resize-btn primary" id="btn-autofit-name">
        ${isEn ? "Auto-Fit Single Line" : "توسيع تلقائي لسطر واحد"}
      </button>
      <button
        type="button"
        class="resize-btn"
        id="btn-toggle-orientation"
        data-portrait-label="${isEn ? "Switch to Landscape (A4)" : "تحويل لطباعة عرضية (A4)"}"
        data-landscape-label="${isEn ? "Switch to Portrait (A4)" : "تحويل لطباعة طولية (A4)"}"
      >
        ${isEn ? "Switch to Landscape (A4)" : "تحويل لطباعة عرضية (A4)"}
      </button>
    </div>
  </div>

  <div class="table-wrap">
    <table class="stocktake-table">
      <thead>
        <tr>
          <th style="text-align:center;width:36px">${isEn ? "☐" : "☐"}</th>
          <th style="text-align:center;width:26px">${isEn ? "#" : "م"}</th>
          <th style="width:72px">${isEn ? "Code" : "كود الصنف"}</th>
          <th class="col-item-name" id="item-name-th">
            <span>${isEn ? "Inventory Item Name" : "اسم الصنف المخزني"}</span>
            <span class="col-resize-handle no-print" id="item-name-resizer" title="${isEn ? "Drag to resize item name column" : "اسحب لتغيير عرض خانة اسم الصنف"}"></span>
          </th>
          <th style="width:88px">${isEn ? "Category" : "التصنيف"}</th>
          <th style="text-align:center;width:48px">${isEn ? "Unit" : "الوحدة"}</th>
          ${
            blind
              ? ""
              : `<th style="text-align:center;width:72px">${isEn ? "Book Balance" : "الرصيد الدفتري"}</th>`
          }
          <th style="text-align:center;width:92px">${isEn ? "Actual Counted Qty" : "الكمية الفعلية المعدودة"}</th>
          <th style="text-align:center;width:80px">${isEn ? "Variance (-/+)" : "الفرق (عجز / +زيادة)"}</th>
          <th style="text-align:center;width:138px">${isEn ? "Condition & Expiry" : "الحالة والصلاحية"}</th>
        </tr>
      </thead>
      <tbody>
        ${
          rowsHtml ||
          `<tr><td colspan="${blind ? 9 : 10}" style="text-align:center;padding:24px;font-weight:bold;color:#000000">${
            isEn
              ? "No inventory items registered within this scope"
              : "لا توجد أصناف مخزنية مسجلة في هذا النطاق"
          }</td></tr>`
        }
      </tbody>
    </table>
  </div>

  <div class="summary-notes">
    <strong>${
      isEn
        ? "Stocktaking Committee Notes & Proposed Adjustments (Damage / Shortage / Surplus):"
        : "ملاحظات لجنة الجرد والتسويات المقترحة (تلف / عجز / زيادة):"
    }</strong>
  </div>

  <div class="signatures">
    <div>
      <div class="sig-line">${isEn ? "Warehouse Keeper" : "أمين المستودع المسؤول"}</div>
      <div style="font-size:9.5px;color:#000000;margin-top:3px">${isEn ? "Name & Signature" : "الاسم والتوقيع"}</div>
    </div>
    <div>
      <div class="sig-line">${isEn ? "Field Stocktake Committee Head" : "عضو / رئيس لجنة الجرد الميداني"}</div>
      <div style="font-size:9.5px;color:#000000;margin-top:3px">${isEn ? "Name & Signature" : "الاسم والتوقيع"}</div>
    </div>
    <div>
      <div class="sig-line">${isEn ? "Financial Manager Review & Approval" : "مراجعة واعتماد المدير المالي"}</div>
      <div style="font-size:9.5px;color:#000000;margin-top:3px">${isEn ? "Name, Signature & Stamp" : "الاسم والتوقيع والختم"}</div>
    </div>
  </div>

  <script>
    (function () {
      var STORAGE_KEY = "restocash_stocktake_name_col_width";
      var MIN_W = 140;
      var MAX_W = 500;
      var isRtl = document.documentElement.dir === "rtl";
      var root = document.documentElement;
      var range = document.getElementById("name-col-range");
      var readout = document.getElementById("width-readout");
      var decBtn = document.getElementById("btn-dec-width");
      var incBtn = document.getElementById("btn-inc-width");
      var autofitBtn = document.getElementById("btn-autofit-name");
      var orientBtn = document.getElementById("btn-toggle-orientation");
      var resizer = document.getElementById("item-name-resizer");
      var pageStyle = document.getElementById("dynamic-page-style");
      var currentWidth = 240;
      var isLandscape = false;

      function applyWidth(w, persist) {
        var clamped = Math.max(MIN_W, Math.min(MAX_W, Math.round(w)));
        currentWidth = clamped;
        root.style.setProperty("--item-name-width", clamped + "px");
        if (range) range.value = String(clamped);
        if (readout) readout.textContent = clamped + "px";
        if (persist) {
          try {
            window.localStorage.setItem(STORAGE_KEY, String(clamped));
          } catch (e) {}
        }
      }

      function computeAutoFitWidth() {
        var cells = document.querySelectorAll(".item-name-cell");
        var maxContent = 170;
        for (var i = 0; i < cells.length; i++) {
          var el = cells[i];
          var measured = el.scrollWidth + 18;
          if (measured > maxContent) maxContent = measured;
        }
        return Math.max(MIN_W, Math.min(MAX_W, Math.ceil(maxContent)));
      }

      var saved = null;
      try {
        saved = window.localStorage.getItem(STORAGE_KEY);
      } catch (e) {}
      if (saved && Number(saved) >= MIN_W) {
        applyWidth(Number(saved), false);
      } else {
        applyWidth(computeAutoFitWidth(), false);
      }

      if (range) {
        range.addEventListener("input", function () {
          applyWidth(Number(range.value), true);
        });
      }
      if (decBtn) {
        decBtn.addEventListener("click", function () {
          applyWidth(currentWidth - 20, true);
        });
      }
      if (incBtn) {
        incBtn.addEventListener("click", function () {
          applyWidth(currentWidth + 20, true);
        });
      }
      if (autofitBtn) {
        autofitBtn.addEventListener("click", function () {
          applyWidth(computeAutoFitWidth(), true);
        });
      }
      if (orientBtn && pageStyle) {
        orientBtn.addEventListener("click", function () {
          isLandscape = !isLandscape;
          pageStyle.textContent = isLandscape
            ? "@page { size: A4 landscape; margin: 8mm; }"
            : "@page { size: A4 portrait; margin: 10mm; }";
          orientBtn.textContent = isLandscape
            ? orientBtn.getAttribute("data-landscape-label") || "Portrait (A4)"
            : orientBtn.getAttribute("data-portrait-label") || "Landscape (A4)";
        });
      }
      if (resizer) {
        var dragging = false;
        var startX = 0;
        var startW = currentWidth;
        resizer.addEventListener("pointerdown", function (ev) {
          dragging = true;
          startX = ev.clientX;
          startW = currentWidth;
          resizer.classList.add("active");
          if (resizer.setPointerCapture) {
            try { resizer.setPointerCapture(ev.pointerId); } catch (e) {}
          }
          ev.preventDefault();
        });
        window.addEventListener("pointermove", function (ev) {
          if (!dragging) return;
          var delta = ev.clientX - startX;
          var nextW = isRtl ? startW - delta : startW + delta;
          applyWidth(nextW, false);
        });
        window.addEventListener("pointerup", function () {
          if (!dragging) return;
          dragging = false;
          resizer.classList.remove("active");
          applyWidth(currentWidth, true);
        });
      }
    })();
  </script>
</body>
</html>`;
}

export function printSmartStocktakingSheet(options: SmartStocktakingSheetOptions): boolean {
  const htmlContent = buildSmartStocktakingSheetHtml(options);
  return printRawHtml(htmlContent);
}


