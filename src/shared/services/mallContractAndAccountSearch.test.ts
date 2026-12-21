import { describe, expect, it } from "vitest";
import {
  buildOfficialMallLeaseContractHtml,
  canSaveMallContract,
  computeRentStartDate,
  DEFAULT_MALL_LESSOR_DEFAULTS,
  deleteMallContractDraft,
  getDueMonthlyRentPeriods,
  isDateInFreeGracePeriod,
  loadMallContractDrafts,
  loadSavedMallLessorDefaults,
  numberToEnglishWords,
  saveMallContractDraft,
  saveMallLessorDefaults,
} from "./mallContractService";
import { matchesAccountSearchQuery } from "@/components/AccountSearchSelect";
import type { Account } from "./erpTypes";

describe("Mall Official Lease Contract, Grace Period & Advance Rent Accrual", () => {
  it("allows creating and editing a contract without scanned contract or ID attachments", () => {
    expect(canSaveMallContract({ shop_id: "shop-b1", tenant_name: "Tenant" })).toBe(true);
    expect(canSaveMallContract({ shop_id: "shop-b1", tenant_name: " Tenant " })).toBe(true);
    expect(canSaveMallContract({ shop_id: "shop-b1", tenant_name: "" })).toBe(false);
    expect(canSaveMallContract({ shop_id: "", tenant_name: "Tenant" })).toBe(false);
  });

  it("computes rent start date strictly after free fit-out grace period days", () => {
    expect(computeRentStartDate("2026-07-01", 0)).toBe("2026-07-01");
    expect(computeRentStartDate("2026-07-01", 30)).toBe("2026-07-31");
    expect(isDateInFreeGracePeriod("2026-07-01", 30, "2026-07-15")).toBe(true);
    expect(isDateInFreeGracePeriod("2026-07-01", 30, "2026-07-31")).toBe(false);

    // Zero periods due while still inside free grace period
    expect(getDueMonthlyRentPeriods("2026-07-31", "2029-07-30", "2026-07-20")).toHaveLength(0);
    // 1 period due on rent start date
    expect(getDueMonthlyRentPeriods("2026-07-31", "2029-07-30", "2026-07-31")).toHaveLength(1);
    // 3 periods due two months after rent start date
    const threePeriods = getDueMonthlyRentPeriods("2026-07-31", "2029-07-30", "2026-10-05");
    expect(threePeriods).toHaveLength(3);
    expect(threePeriods.map((p) => p.period_key)).toEqual(["2026-07", "2026-08", "2026-09"]);
  });

  it("renders official 4-page South Sudan Shop Rent Agreement with dynamic fields and zero hardcoded sample names", () => {
    const html = buildOfficialMallLeaseContractHtml(
      {
        agreement_date: "2026-08-10",
        lessor_company_name: "Dream Park Holdings Ltd",
        lessor_reg_no: "REG-998877",
        lessor_rep_name: "Tariq Mansour",
        lessor_rep_nationality: "South Sudanese",
        lessor_rep_id: "P-554433",
        lessor_rep_capacity: "Managing Director",
        mall_name: "Dream Park Mall",
        mall_address: "Juba, South Sudan",
        tenant_name: "Nile Coffee Roasters Ltd",
        tenant_reg_no: "COY-123456",
        tenant_address: "Shop C4, Dream Park Mall, Juba",
        tenant_rep_name: "Grace Lado",
        tenant_rep_capacity: "General Manager",
        shop_number: "C4",
        custom_activity: "Specialty Coffee Shop",
        floor: "Ground Floor",
        indoor_area: "60",
        outdoor_area: "40",
        start_date: "2026-08-10",
        grace_period_days: 45,
        end_date: "2029-09-23",
        monthly_rent: 1500,
        currency: "USD",
        advance_months: 6,
        advance_payment: 9000,
      },
      "C4",
    );

    expect(html).toContain("THE REPUBLIC OF SOUTH SUDAN");
    expect(html).toContain("RENT AGREEMENT OF SHOP");
    expect(html).toContain("Dream Park Holdings Ltd");
    expect(html).toContain("Nile Coffee Roasters Ltd");
    expect(html).toContain("Free Fit-Out / Grace Period");
    expect(html).toContain("45 (Forty-Five) days");
    expect(html).toContain("One Thousand Five Hundred United States Dollars");
    expect(html).toContain("Nine Thousand United States Dollars");
    expect(html).toContain("PERIOD OF THE RENT");
    expect(html).toContain("SUBJECT OF RENT AGREEMENT");
    expect(html).toContain("MODE OF PAYMENT");
    expect(html).toContain("PURPOSE OF THE RENT");
    expect(html).toContain("OBLIGATION OF THE SECOND PARTY");
    expect(html).toContain("OBLIGATION OF THE FIRST PARTY");
    expect(html).toContain("PENALTIES");
    expect(html).toContain("NOTICES");
    expect(html).toContain("FORCE MAJEURE");
    expect(html).toContain("AMENDMENT");
    expect(html).toContain("WARRANTIES AND FURTHER RESPONSIBILITY");
    expect(html).toContain("Witnesses");

    expect(html).toContain('class="contract-page contract-page-first"');
    expect(html).toContain('class="contract-page contract-page-last"');
    expect(html).toContain(".contract-page-first {");
    expect(html).toContain(".contract-page-last {");
    expect(html.match(/class="contract-page"/g)?.length).toBe(2);

    // Must NOT leak any sample names/IDs from the attached reference contract
    expect(html).not.toContain("BAHGAT");
    expect(html).not.toContain("Rhumba House");
    expect(html).not.toContain("JEFFREY");
    expect(html).not.toContain("A36986589");

    expect(numberToEnglishWords(18000)).toBe("Eighteen Thousand");
  });

  it("pre-fills default lessor details only and migrates empty or legacy Ahmed lessor values", () => {
    window.localStorage.setItem(
      "dream_park_mall_lessor_defaults_v1",
      JSON.stringify({
        lessor_company_name: "",
        lessor_reg_no: "",
        lessor_rep_name: "Mr. Ahmed Hossam Ibrahim",
        lessor_rep_nationality: "",
        lessor_rep_id: "A36986589",
        lessor_rep_capacity: "General Manager",
      }),
    );

    const defaults = loadSavedMallLessorDefaults();
    expect(defaults).toEqual(DEFAULT_MALL_LESSOR_DEFAULTS);
    expect(defaults.lessor_company_name).toBe("(BICL) BAHGAT INVESTMENT CO. LTD");
    expect(defaults.lessor_reg_no).toBe("10090");
    expect(defaults.lessor_rep_name).toBe("Mr. Gamal Mohamed Ali Attaala");
    expect(defaults.lessor_rep_nationality).toBe("Egyptian");
    expect(defaults.lessor_rep_id).toBe("A43371534");
    expect(defaults.lessor_rep_capacity).toBe("General Manager");
    expect(defaults.mall_name).toBe("Juba Mall");

    // Saving a custom non-empty override still persists
    saveMallLessorDefaults({ lessor_rep_name: "Custom Rep Name" });
    expect(loadSavedMallLessorDefaults().lessor_rep_name).toBe("Custom Rep Name");
    window.localStorage.removeItem("dream_park_mall_lessor_defaults_v1");
  });

  it("saves, updates, resumes, and deletes mall lease contract drafts without requiring scanned attachments", () => {
    window.localStorage.removeItem("dream_park_mall_contract_drafts_v1");
    expect(loadMallContractDrafts()).toHaveLength(0);

    const first = saveMallContractDraft({
      shop_id: "shop-b1",
      shop_number: "B1",
      shop_name: "Restaurant Unit",
      tenant_name: "Nile Hospitality Ltd",
      monthly_rent: 1500,
      currency: "USD",
      data: {
        shop_id: "shop-b1",
        tenant_name: "Nile Hospitality Ltd",
        grace_period_days: 30,
        contract_image: "",
        id_image: "",
      },
    });
    expect(first.drafts).toHaveLength(1);
    expect(loadMallContractDrafts()[0].tenant_name).toBe("Nile Hospitality Ltd");

    // Updating the same draft ID updates in-place instead of duplicating
    const updated = saveMallContractDraft({
      id: first.draft.id,
      shop_id: "shop-b1",
      shop_number: "B1",
      shop_name: "Restaurant Unit",
      tenant_name: "Nile Hospitality Group",
      monthly_rent: 1800,
      currency: "USD",
      data: {
        shop_id: "shop-b1",
        tenant_name: "Nile Hospitality Group",
        grace_period_days: 45,
      },
    });
    expect(updated.drafts).toHaveLength(1);
    expect(loadMallContractDrafts()[0].monthly_rent).toBe(1800);

    // Deleting removes the draft cleanly
    const afterDelete = deleteMallContractDraft(first.draft.id);
    expect(afterDelete).toHaveLength(0);
    expect(loadMallContractDrafts()).toHaveLength(0);
  });

  it("accrues monthly rent strictly after grace period, auto-deducts from advance payment, posts balanced journals, and stays idempotent", async () => {
    const { erpStore } = await import("./erpStore");
    if (!erpStore.getState().mallShops || erpStore.getState().mallShops.length === 0) {
      erpStore.resetMallData();
    }

    const shop = erpStore.getState().mallShops[1] || erpStore.getState().mallShops[0];
    expect(shop).toBeDefined();

    // Handover on 2026-01-01 with 30 free fit-out grace days => rent starts 2026-01-31
    // Monthly rent = 1000, Advance paid = 2500 (covers 2 full months + 500 partial on month 3)
    erpStore.createMallContract(shop.id, {
      tenant_name: "مستأجر اختبار فترة السماح والمقدم",
      phone: "+211911000111",
      monthly_rent: 1000,
      status: "rented",
      contract: {
        agreement_date: "2026-01-01",
        start_date: "2026-01-01",
        grace_period_days: 30,
        end_date: "2027-01-30",
        deposit_amount: 0,
        advance_months: 2.5,
        advance_payment: 2500,
        auto_deduct_advance: true,
        currency: "USD",
        language: "en",
        created_at: new Date().toISOString(),
      },
    });

    // 1. Inside free grace period (2026-01-15) => ZERO accrual, advance untouched
    const duringGrace = erpStore.syncMallAdvanceRentAccruals("2026-01-15");
    expect(duringGrace.processedCount).toBe(0);
    let updatedShop = erpStore.getState().mallShops.find((s) => s.id === shop.id);
    expect(updatedShop?.contract?.rent_start_date).toBe("2026-01-31");
    expect(updatedShop?.contract?.advance_payment_remaining).toBe(2500);

    // 2. After 3 monthly billing dates (2026-01-31, 2026-02-28, 2026-03-31) as of 2026-04-05
    const afterThreeMonths = erpStore.syncMallAdvanceRentAccruals("2026-04-05");
    expect(afterThreeMonths.processedCount).toBe(3);
    expect(afterThreeMonths.totalDeductedFromAdvance).toBe(2500);
    expect(afterThreeMonths.totalReceivableAccrued).toBe(500);
    expect(afterThreeMonths.createdJournalIds).toHaveLength(3);

    updatedShop = erpStore.getState().mallShops.find((s) => s.id === shop.id);
    expect(updatedShop?.contract?.advance_payment_remaining).toBe(0);
    expect(updatedShop?.contract?.accrued_rent_periods).toHaveLength(3);

    // Verify balanced journal entries (Dr. 201200 / Dr. 120100 = Cr. 43010100)
    const entries = erpStore
      .getState()
      .journalEntries.filter((je) => afterThreeMonths.createdJournalIds.includes(je.id));
    expect(entries).toHaveLength(3);
    for (const je of entries) {
      const totalDebit = je.lines.reduce((sum, l) => sum + Number(l.debit || 0), 0);
      const totalCredit = je.lines.reduce((sum, l) => sum + Number(l.credit || 0), 0);
      expect(totalDebit).toBe(1000);
      expect(totalCredit).toBe(1000);
      expect(je.lines.some((l) => l.account_code === "43010100" && l.credit === 1000)).toBe(true);
    }

    // 3. Idempotency: re-running sync for same date creates ZERO duplicate entries
    const rerun = erpStore.syncMallAdvanceRentAccruals("2026-04-05");
    expect(rerun.processedCount).toBe(0);
  });

  it("matches GL accounts manually by code, Arabic digits, Arabic name, English name, or combined tokens", () => {
    const sampleAccount: Account = {
      code: "43010100",
      name_ar: "إيراد إيجارات المول التجاري والمحلات",
      name_en: "Mall Commercial Shop Rental Revenue",
      type: "revenue",
      level: 4,
      balance: 0,
      initial_balance: 0,
      status: "active",
    };

    expect(matchesAccountSearchQuery(sampleAccount, "43010100")).toBe(true);
    expect(matchesAccountSearchQuery(sampleAccount, "٤٣٠١٠١٠٠")).toBe(true); // Eastern Arabic digits
    expect(matchesAccountSearchQuery(sampleAccount, "ايراد ايجارات المول")).toBe(true); // Alef normalization
    expect(matchesAccountSearchQuery(sampleAccount, "Rental Revenue")).toBe(true); // English name
    expect(matchesAccountSearchQuery(sampleAccount, "4301 محلات")).toBe(true); // Combined code + name tokens
    expect(matchesAccountSearchQuery(sampleAccount, "رواتب الموظفين")).toBe(false);
  });
});
