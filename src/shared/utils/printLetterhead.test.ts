import { describe, expect, it } from "vitest";
import {
  applyDefaultLetterheadToHtml,
  DEFAULT_PRINT_LETTERHEAD_PATH,
} from "./printLetterhead";
import { buildOfficialMallLeaseContractHtml } from "../services/mallContractService";

describe("printLetterhead", () => {
  it("applies the official BICL BAHGAT letterhead paper by default to standard documents", () => {
    const input = `<!doctype html><html lang="ar"><head><title>سند قبض</title><style>@page{size:A4 portrait;margin:12mm}</style></head><body><h1>سند قبض</h1><table><tr><td>500 USD</td></tr></table></body></html>`;
    const result = applyDefaultLetterheadToHtml(input);

    expect(result).toContain('data-erp-letterhead-applied="true"');
    expect(result).toContain(DEFAULT_PRINT_LETTERHEAD_PATH);
    expect(result).toContain('class="erp-letterhead-bg"');
    expect(result).toContain('class="erp-letterhead-frame"');
    expect(result).toContain('class="erp-lh-top-spacer"');
    expect(result).toContain('class="erp-lh-bottom-spacer"');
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
    expect(result).not.toContain("erp-letterhead-bg");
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
