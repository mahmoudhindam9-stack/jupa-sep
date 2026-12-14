import { describe, expect, it } from "vitest";
import {
  applyDefaultLetterheadToHtml,
  DEFAULT_LETTERHEAD_FOOTER_PATH,
  DEFAULT_LETTERHEAD_HEADER_PATH,
  DEFAULT_PRINT_LETTERHEAD_PATH,
} from "./printLetterhead";
import { buildDreamParkJubaLogoSvg } from "./dreamParkLogo";
import { printerService } from "../services/printerService";
import { erpStore } from "../services/erpStore";
import { buildOfficialMallLeaseContractHtml } from "../services/mallContractService";

describe("printLetterhead", () => {
  it("applies the cropped BICL BAHGAT header & footer letterhead cleanly without repeating background overlaps", () => {
    const input = `<!doctype html><html lang="ar"><head><title>سند قبض</title><style>@page{size:A4 portrait;margin:12mm}</style></head><body><h1>سند قبض</h1><table><tr><td>500 USD</td></tr></table></body></html>`;
    const result = applyDefaultLetterheadToHtml(input);

    expect(result).toContain('data-erp-letterhead-applied="true"');
    expect(result).toContain(DEFAULT_LETTERHEAD_HEADER_PATH);
    expect(result).toContain(DEFAULT_LETTERHEAD_FOOTER_PATH);
    expect(result).toContain('class="erp-lh-print-header"');
    expect(result).toContain('class="erp-lh-print-footer"');
    expect(result).toContain('class="erp-letterhead-frame"');
    expect(result).not.toContain("background-repeat: repeat-y");
    expect(result).toContain("<h1>سند قبض</h1>");
  });

  it("preserves landscape orientation when the source document uses A4 landscape", () => {
    const input = `<!doctype html><html><head><style>@page { size: A4 landscape; margin: 10mm; }</style></head><body><p>Wide Table</p></body></html>`;
    const result = applyDefaultLetterheadToHtml(input);

    expect(result).toContain("size: A4 landscape;");
    expect(result).toContain("width: 297mm;");
  });

  it("returns original HTML unchanged when enabled is false", () => {
    const input = `<!doctype html><html><head><title>Plain</title></head><body><p>Body</p></body></html>`;
    const result = applyDefaultLetterheadToHtml(input, { enabled: false });

    expect(result).toBe(input);
    expect(result).not.toContain("erp-lh-print-header");
  });

  it("embeds the official letterhead across all 4 pages of the Mall Rent Agreement and supports toggling off", () => {
    const contractHtml = buildOfficialMallLeaseContractHtml({
      tenant_name: "Juba Trading Ltd",
      shop_number: "B1",
      start_date: "2026-08-06",
      grace_period_days: 30,
      end_date: "2028-09-05",
      monthly_rent: 1500,
      currency: "USD",
    });

    expect(contractHtml).toContain('data-erp-letterhead-applied="true"');
    const imgMatches = contractHtml.match(/class="erp-letterhead-page-img"/g) || [];
    expect(imgMatches.length).toBe(4);
    expect(contractHtml).toContain(DEFAULT_PRINT_LETTERHEAD_PATH);

    const toggledOff = applyDefaultLetterheadToHtml(contractHtml, { enabled: false });
    expect(toggledOff).toContain("erp-letterhead-disabled-override");
  });
});

describe("Dream Park Juba POS receipt logo", () => {
  it("builds a crisp Dream Park Juba vector SVG emblem and embeds it in cashier receipts", () => {
    const svg = buildDreamParkJubaLogoSvg({ height: 44 });
    expect(svg).toContain("<svg");
    expect(svg).toContain("Dream Park");
    expect(svg).toContain("J U B A");

    const receiptHtml = printerService.buildHalfA4ReceiptHtml({
      orderNumber: "POS-1001",
      items: [{ name: "Park Entry Ticket", quantity: 2, price: 15 }],
      subtotal: 30,
      total: 30,
      currency: "USD",
    });

    expect(receiptHtml).toContain("Dream Park");
    expect(receiptHtml).toContain("J U B A");

    const wrappedReceipt = applyDefaultLetterheadToHtml(receiptHtml);
    expect(wrappedReceipt).toContain('data-erp-letterhead-applied="true"');
    expect(wrappedReceipt).toContain(".erp-lh-content .half-a4-top-slot");
  });
});

describe("Park Event Reservation voucher & Events income separation", () => {
  it("posts Park event receipt voucher to 43020400 and registers event in Current Reservations without double treasury posting", () => {
    const treasuries = erpStore.getTreasuries().filter((t) => !t.deleted);
    const treasury = treasuries[0];
    expect(treasury).toBeTruthy();

    const beforeBalance = Number(treasury.balance || 0);
    const beforeTxCount = (erpStore.getState().treasuryTransactions || []).length;

    const eventsAccountCode = erpStore.ensureEventsRevenueAccount();
    expect(eventsAccountCode).toBe("43020400");

    const voucher = erpStore.createVoucher(
      "receipt",
      "حجز إيفنت / حفلة",
      250,
      treasury.id,
      "حجز حفلة تخرج بالحديقة",
      "الحديقة والملاهي (Garden & Park)",
      undefined,
      "USD",
      1,
      eventsAccountCode,
      {
        department: "park",
        beneficiary: "شركة النيل للاحتفالات",
        is_event_reservation: true,
        event_start_datetime: "2026-12-20T16:00",
        event_end_datetime: "2026-12-20T22:00",
      },
    );

    expect(voucher.account_code).toBe("43020400");
    const afterVoucherTxCount = (erpStore.getState().treasuryTransactions || []).length;
    expect(afterVoucherTxCount).toBe(beforeTxCount + 1);

    const reservation = erpStore.createReservation({
      customer_name: "شركة النيل للاحتفالات",
      customer_phone: "—",
      currency: "USD",
      exchange_rate: 1,
      treasury_id: treasury.id,
      park_tickets_amount: 250,
      restaurant_amount: 0,
      total_amount: 250,
      start_datetime: "2026-12-20T16:00",
      end_datetime: "2026-12-20T22:00",
      statement: "حفلة تخرج بالحديقة",
      reservation_type: "event",
      linked_voucher_id: voucher.id,
      linked_voucher_ref: voucher.reference_number,
      linked_journal_ref: voucher.journal_reference,
      skipFinancialPosting: true,
    });

    expect(reservation.reservation_type).toBe("event");
    expect(reservation.reservation_number.startsWith("EVT-")).toBe(true);
    expect(reservation.linked_voucher_id).toBe(voucher.id);

    // Must appear in Current Reservations Panel source list
    const activeReservations = erpStore.getReservations({ includeSettled: false });
    expect(activeReservations.some((r) => r.id === reservation.id)).toBe(true);

    // Zero duplicate treasury transactions!
    const finalTxCount = (erpStore.getState().treasuryTransactions || []).length;
    expect(finalTxCount).toBe(afterVoucherTxCount);

    // Dedicated Events & Parties GL account exists with proper Arabic/English names
    const eventsAcc = (erpStore.getState().accounts || []).find((a) => a.code === "43020400");
    expect(eventsAcc).toBeTruthy();
    expect(eventsAcc?.name_ar).toContain("الإيفنتات والحفلات");
    expect(
      Number(erpStore.getTreasuries().find((t) => t.id === treasury.id)?.balance || 0),
    ).toBeGreaterThanOrEqual(beforeBalance);
  });
});
