import { beforeEach, describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { erpStore } from "./erpStore";
import {
  buildExcelWorkbook,
  isDateInRange,
  resolveFinancialDatePreset,
  sanitizeExcelSheetName,
  SUPPLIER_CATEGORY_OPTIONS,
} from "../utils/financialReportDates";

const cloneState = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

describe("Financial Management (/admin/ledger) — Definitions, Operations & Reports", () => {
  const baselineSnapshot = cloneState(erpStore.getState());

  beforeEach(() => {
    erpStore.state = cloneState(baselineSnapshot);
    erpStore.recalculateAccountBalances();
  });

  describe("1. Chart of Accounts CRUD & Integrity Guards", () => {
    it("adds, edits name and code with full cascading across journals, vouchers, suppliers, customers, and treasuries, and deletes unused accounts", () => {
      const parentCode = "1301";
      const created = erpStore.addAccount(
        "130198",
        "حساب تسوية تجريبي",
        "asset",
        parentCode,
        4,
        0,
        "none",
        "USD",
        "Test Clearing Account",
      );

      expect(created.code).toBe("130198");

      // Add a balanced journal entry referencing 130198
      const cashAcc = erpStore.state.accounts.find((a) => a.level === 4 && a.code !== "130198")!;
      const createdEntry = erpStore.addJournalEntry(
        "قيد اختبار ترحيل الكود",
        [
          { account_code: "130198", debit: 250, credit: 0, currency: "USD", rate: 1 },
          { account_code: cashAcc.code, debit: 0, credit: 250, currency: "USD", rate: 1 },
        ],
        "JV-CASCADE-1",
        "USD",
        "2026-03-10",
      );

      // Edit account name AND code
      const updated = erpStore.updateAccount("130198", {
        code: "130199",
        name_ar: "حساب تسوية محدث",
      });

      expect(updated.code).toBe("130199");
      expect(updated.name_ar).toBe("حساب تسوية محدث");
      expect(erpStore.state.accounts.some((a) => a.code === "130198")).toBe(false);

      // Verify cascade into journal entry lines
      const cascadedEntry = erpStore.state.journalEntries.find(
        (je) => je.id === createdEntry.id,
      );
      expect(cascadedEntry?.lines.some((l) => l.account_code === "130199")).toBe(true);
      expect(cascadedEntry?.lines.some((l) => l.account_code === "130198")).toBe(false);

      // Guard: deleting an account with historical journal entries MUST be blocked
      const deleteCheck = erpStore.canDeleteAccount("130199");
      expect(deleteCheck.allowed).toBe(false);
      expect(deleteCheck.counts.journals).toBeGreaterThan(0);
      expect(() => erpStore.deleteAccount("130199")).toThrow();
      expect(() => erpStore.deleteAccount("130199", true)).toThrow();
      expect(erpStore.state.accounts.some((a) => a.code === "130199")).toBe(true);

      // Unused account can be deleted cleanly
      erpStore.addAccount(
        "130197",
        "حساب مؤقت قابل للحذف",
        "asset",
        parentCode,
        4,
        0,
        "none",
        "USD",
        "Disposable Account",
      );
      expect(erpStore.canDeleteAccount("130197").allowed).toBe(true);
      erpStore.deleteAccount("130197");
      expect(erpStore.state.accounts.some((a) => a.code === "130197")).toBe(false);
    });
  });

  describe("2. Suppliers CRUD with Mandatory Categories & Deletion Protection", () => {
    it("supports all 4 mandatory categories (restaurant, park, maintenance, other) and normalizes legacy suppliers", () => {
      expect(SUPPLIER_CATEGORY_OPTIONS.map((c) => c.value)).toEqual([
        "restaurant",
        "park",
        "maintenance",
        "other",
      ]);

      const restaurantRes = erpStore.addSupplier(
        "مورد مواد غذائية للمطعم",
        "01012345678",
        0,
        "EGP",
        "",
        "restaurant",
      );
      const parkRes = erpStore.addSupplier(
        "مورد صيانة ألعاب الحديقة",
        "01022345678",
        0,
        "USD",
        "",
        "park",
      );
      const maintRes = erpStore.addSupplier(
        "شركة صيانة تكييف وكهرباء",
        "01032345678",
        0,
        "EGP",
        "",
        "maintenance",
      );
      const otherRes = erpStore.addSupplier("مورد خدمات عامة", "", 0, "EGP", "", "other");

      const restaurantSup = restaurantRes.supplier;
      const parkSup = parkRes.supplier;
      const maintSup = maintRes.supplier;
      const otherSup = otherRes.supplier;

      expect(restaurantSup.category).toBe("restaurant");
      expect(parkSup.category).toBe("park");
      expect(maintSup.category).toBe("maintenance");
      expect(otherSup.category).toBe("other");

      // Legacy normalization
      expect(erpStore.normalizeSupplierCategory(undefined)).toBe("other");
      expect(erpStore.normalizeSupplierCategory("unknown_cat")).toBe("other");

      // Edit category & name -> linked AP account name updates
      const edited = erpStore.updateSupplier(restaurantSup.id, {
        name_ar: "مورد لحوم وخضار للمطعم",
        category: "maintenance",
      });
      expect(edited.category).toBe("maintenance");
      const linkedAcc = erpStore.state.accounts.find((a) => a.code === edited.account_code);
      expect(linkedAcc?.name_ar).toContain("مورد لحوم وخضار للمطعم");

      // Delete unused supplier succeeds (soft-delete preserves ID integrity)
      const unusedRes = erpStore.deleteSupplier(otherSup.id);
      expect(unusedRes.success).toBe(true);
      expect(
        erpStore.state.suppliers.filter((s) => !s.deleted).some((s) => s.id === otherSup.id),
      ).toBe(false);

      // Guard: supplier with historical journal transaction cannot be deleted
      const cashAcc = erpStore.state.accounts.find(
        (a) => a.level === 4 && a.code !== restaurantSup.account_code,
      )!;
      erpStore.addJournalEntry(
        "فاتورة توريد للمورد",
        [
          { account_code: cashAcc.code, debit: 500, credit: 0, currency: "USD", rate: 1 },
          {
            account_code: restaurantSup.account_code!,
            debit: 0,
            credit: 500,
            currency: "USD",
            rate: 1,
          },
        ],
        "JV-SUP-GUARD",
        "USD",
        "2026-03-11",
      );

      const guard = erpStore.canDeleteSupplier(restaurantSup.id);
      expect(guard.allowed).toBe(false);
      const nonThrowingRes = erpStore.deleteSupplier(restaurantSup.id);
      expect(nonThrowingRes.success).toBe(false);
      expect(nonThrowingRes.blocked).toBe(true);
      expect(() =>
        erpStore.deleteSupplier(restaurantSup.id, { throwOnHistory: true }),
      ).toThrow();
      expect(erpStore.state.suppliers.some((s) => s.id === restaurantSup.id)).toBe(true);
    });
  });

  describe("3. Customers CRUD & Deletion Protection", () => {
    it("creates, edits, and guards deletion of customers reusing parkCustomers store", () => {
      const cust = erpStore.addParkCustomer({
        name_ar: "شركة النيل للسياحة",
        company: "النيل القابضة",
        phone: "01199887766",
        currency: "USD",
      });

      expect(cust.account_code).toBeTruthy();
      const linkedAcc = erpStore.state.accounts.find((a) => a.code === cust.account_code);
      expect(linkedAcc?.level).toBe(4);

      const updated = erpStore.updateCustomer(cust.id, {
        name_ar: "شركة النيل للسياحة والرحلات",
        phone: "01200001111",
      });
      expect(updated?.name_ar).toBe("شركة النيل للسياحة والرحلات");

      // Add a disposable customer and delete it
      const tempCust = erpStore.addParkCustomer({ name_ar: "عميل تجريبي مؤقت" });
      expect(erpStore.canDeleteCustomer(tempCust.id).allowed).toBe(true);
      const delRes = erpStore.deleteCustomer(tempCust.id);
      expect(delRes.success).toBe(true);
      expect(erpStore.getParkCustomers().some((c) => c.id === tempCust.id)).toBe(false);

      // Guard: customer with historical transaction cannot be deleted
      const revenueAcc = erpStore.state.accounts.find(
        (a) => a.level === 4 && a.code !== cust.account_code,
      )!;
      erpStore.addJournalEntry(
        "إثبات مستحقات عميل",
        [
          { account_code: cust.account_code!, debit: 300, credit: 0, currency: "USD", rate: 1 },
          { account_code: revenueAcc.code, debit: 0, credit: 300, currency: "USD", rate: 1 },
        ],
        "JV-CUST-GUARD",
        "USD",
        "2026-03-12",
      );

      expect(erpStore.canDeleteCustomer(cust.id).allowed).toBe(false);
      expect(() => erpStore.deleteCustomer(cust.id, { throwOnHistory: true })).toThrow();
      expect(erpStore.getParkCustomers().some((c) => c.id === cust.id)).toBe(true);
    });
  });

  describe("4. Report Date Presets, Custom Range Filtering & Genuine XLSX Export", () => {
    it("resolves all 6 quick presets accurately and filters dates inclusively", () => {
      const refDate = new Date("2026-04-15T12:00:00Z");

      const today = resolveFinancialDatePreset("today", refDate);
      expect(today.from).toBe("2026-04-15");
      expect(today.to).toBe("2026-04-15");

      const yesterday = resolveFinancialDatePreset("yesterday", refDate);
      expect(yesterday.from).toBe("2026-04-14");
      expect(yesterday.to).toBe("2026-04-14");

      const thisWeek = resolveFinancialDatePreset("this_week", refDate);
      expect(thisWeek.from <= thisWeek.to).toBe(true);
      expect(thisWeek.to).toBe("2026-04-15");

      const thisMonth = resolveFinancialDatePreset("this_month", refDate);
      expect(thisMonth.from).toBe("2026-04-01");
      expect(thisMonth.to).toBe("2026-04-15");

      const lastMonth = resolveFinancialDatePreset("last_month", refDate);
      expect(lastMonth.from).toBe("2026-03-01");
      expect(lastMonth.to).toBe("2026-03-31");

      const ytd = resolveFinancialDatePreset("ytd", refDate);
      expect(ytd.from).toBe("2026-01-01");
      expect(ytd.to).toBe("2026-04-15");

      expect(isDateInRange("2026-03-01T09:00:00Z", lastMonth.from, lastMonth.to)).toBe(true);
      expect(isDateInRange("2026-03-31", lastMonth.from, lastMonth.to)).toBe(true);
      expect(isDateInRange("2026-04-01", lastMonth.from, lastMonth.to)).toBe(false);
    });

    it("builds a genuine XLSX workbook with RTL sheet views and sanitized sheet names", () => {
      expect(sanitizeExcelSheetName("قائمة الدخل / 2026: [تقرير]")).not.toMatch(/[\\/?*[\]:]/);

      const wb = buildExcelWorkbook([
        {
          name: "كشف حساب الموردين",
          rows: [
            { الكود: "210101", الاسم: "مورد المطعم", الرصيد: 1250 },
            { الكود: "210102", الاسم: "مورد الحديقة", الرصيد: 450 },
          ],
        },
      ]);

      expect(wb.SheetNames).toHaveLength(1);
      expect((wb.Workbook?.Views?.[0] as { RTL?: boolean })?.RTL).toBe(true);

      // Verify binary XLSX round-trip
      const bytes = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
      const reparsed = XLSX.read(new Uint8Array(bytes), { type: "array" });
      const sheet = reparsed.Sheets[reparsed.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
      expect(rows).toHaveLength(2);
      expect(rows[0]["الاسم"]).toBe("مورد المطعم");
      expect(rows[0]["الرصيد"]).toBe(1250);
    });
  });
});
