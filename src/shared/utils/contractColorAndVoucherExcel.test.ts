import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { buildOfficialMallLeaseContractHtml } from "../services/mallContractService";
import {
  applyDefaultLetterheadToHtml,
  DEFAULT_LETTERHEAD_FOOTER_PATH,
} from "./printLetterhead";
import {
  buildVouchersRtlWorkbook,
  VOUCHER_EXCEL_HEADERS,
} from "./voucherExcelExport";

describe("Contract color toggle and unclipped footer layout", () => {
  const sampleContract = buildOfficialMallLeaseContractHtml({
    tenant_name: "Juba Trading Ltd",
    shop_number: "B1",
    start_date: "2026-08-06",
    grace_period_days: 30,
    end_date: "2028-09-05",
    monthly_rent: 1500,
    currency: "USD",
  });

  it("anchors the full footer strip inside safe printable bounds on fixed 296mm A4 pages", () => {
    const footerImgs = sampleContract.match(/class="erp-letterhead-footer-img"/g) || [];
    expect(footerImgs.length).toBe(4);
    expect(sampleContract).toContain(DEFAULT_LETTERHEAD_FOOTER_PATH);
    expect(sampleContract).toContain("height: 296mm;");
    expect(sampleContract).toContain("bottom: 6mm;");
    expect(sampleContract).toContain("object-fit: contain;");
    // Premium Royal Navy & Antique Gold executive styles included
    expect(sampleContract).toContain('html[data-erp-color-mode="color"]');
    expect(sampleContract).toContain("#0e2744");
    expect(sampleContract).toContain("#b08d3c");
  });

  it("switches cleanly between monochrome B&W and Premium Color mode", () => {
    const bw = applyDefaultLetterheadToHtml(sampleContract, {
      enabled: true,
      monochrome: true,
    });
    expect(bw).toContain('data-erp-color-mode="bw"');
    expect(bw).toContain("erp-monochrome-print-style");

    const color = applyDefaultLetterheadToHtml(sampleContract, {
      enabled: true,
      monochrome: false,
    });
    expect(color).toContain('data-erp-color-mode="color"');
    expect(color).not.toContain("erp-monochrome-print-style");

    const colorNoLetterhead = applyDefaultLetterheadToHtml(sampleContract, {
      enabled: false,
      monochrome: false,
    });
    expect(colorNoLetterhead).toContain('data-erp-color-mode="color"');
    expect(colorNoLetterhead).toContain("erp-letterhead-disabled-override");
    expect(colorNoLetterhead).not.toContain("erp-monochrome-print-style");
  });
});

describe("Vouchers RTL Excel export", () => {
  it("exports an RTL workbook with the exact requested Arabic column order, numeric month, DD/MM/YYYY date, and account code only", () => {
    const workbook = buildVouchersRtlWorkbook(
      [
        {
          created_at: "2026-12-23T14:30:00",
          type: "payment",
          category: "مصروف كهرباء",
          account_code: "52010100",
          description: "سداد فاتورة كهرباء ديسمبر",
          amount: 250,
          exchange_rate: 5600,
        },
        {
          created_at: "2026-12-05T09:00:00",
          type: "receipt",
          category: "إيجار محلات",
          account_code: "41010200",
          description: "تحصيل إيجار محل B1",
          amount: 1000,
          exchange_rate: 1,
        },
        {
          created_at: "2026-12-10T11:00:00",
          type: "payment",
          category: "سند ملغى",
          account_code: "52019999",
          description: "لا يؤثر على الرصيد",
          amount: 999,
          exchange_rate: 1,
          deleted: true,
        },
      ],
      (d) => String(d || ""),
    );

    expect(workbook.Workbook?.Views?.[0]?.RTL).toBe(true);
    const sheetName = workbook.SheetNames[0];
    const ws = workbook.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1 });

    // Exact RTL column headers order
    expect(matrix[0]).toEqual([...VOUCHER_EXCEL_HEADERS]);
    expect(matrix[0]).toEqual([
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
    ]);

    // Chronologically sorted: Dec 5 receipt -> Dec 10 deleted payment -> Dec 23 payment
    expect(matrix[1]).toEqual([
      2026,
      12,
      "05/12/2026",
      "إيجار محلات",
      "41010200",
      "تحصيل إيجار محل B1",
      1000,
      0,
      1000,
      1,
    ]);
    // Deleted voucher does NOT change running balance (stays 1000)
    expect(matrix[2]).toEqual([
      2026,
      12,
      "10/12/2026",
      "سند ملغى",
      "52019999",
      "لا يؤثر على الرصيد",
      0,
      999,
      1000,
      1,
    ]);
    expect(matrix[3]).toEqual([
      2026,
      12,
      "23/12/2026",
      "مصروف كهرباء",
      "52010100",
      "سداد فاتورة كهرباء ديسمبر",
      0,
      250,
      750,
      5600,
    ]);
  });
});
