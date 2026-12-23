import { describe, it, expect, beforeEach } from "vitest";
import { erpStore } from "./erpStore";
import {
  canCurrentUserEditExchangeRate,
  getDefaultPermissionsForRole,
} from "./userAuthorization";
import { buildHalfA4VoucherHtml } from "../utils/printAccountingDocument";

function setupUsersAndLogin(role: "cashier" | "manager", username: string, fullName: string) {
  const cashierUser = {
    id: "usr-cashier-rate-1",
    username: "cashier_rate_test",
    full_name: "كاشير اختبار المعامل",
    role: "cashier",
    permissions: getDefaultPermissionsForRole("cashier"),
    is_active: true,
  };
  const managerUser = {
    id: "usr-manager-rate-1",
    username: "manager_rate_test",
    full_name: "مدير اختبار المعامل",
    role: "manager",
    permissions: getDefaultPermissionsForRole("manager"),
    is_active: true,
  };
  localStorage.setItem("local_system_users", JSON.stringify([cashierUser, managerUser]));
  localStorage.setItem("restocash_auth_user", username);
  localStorage.setItem("restocash_user_role", role);
  erpStore.setCurrentUser(username);
  return { role, username, fullName };
}

describe("Shift mandatory exchange rate, USD/SSP checkout switching, manager-only edits & Half-A4 vouchers", () => {
  beforeEach(() => {
    localStorage.clear();
    const state = erpStore.getState();
    state.restaurantShifts = [];
    state.restaurantActiveShift = null;
    state.parkShifts = [];
    state.parkActiveShift = null;
    state.parkTicketTransactions = [];
  });

  it("adopts main header SSP rate when exchange rate is blank, and rejects explicit <= 0", () => {
    setupUsersAndLogin("cashier", "cashier_rate_test", "كاشير اختبار المعامل");
    const mainSspRate = erpStore.getExchangeRate("SSP");

    // Explicit zero or negative exchange rate must still be rejected
    expect(() =>
      erpStore.startNewRestaurantShift({
        shift_number: "وردية مطعم بمعامل صفر",
        currency: "USD",
        exchange_rate: 0,
        require_exchange_rate: true,
      }),
    ).toThrow(/معامل الصرف/);

    // Omitting exchange rate adopts the main header SSP rate seamlessly
    const fallbackRestShift = erpStore.startNewRestaurantShift({
      shift_number: "وردية مطعم بمعامل افتراضي",
      currency: "USD",
      require_exchange_rate: true,
    });
    expect(fallbackRestShift.ssp_exchange_rate).toBe(mainSspRate);
    // Reset active shift before testing explicit rate
    erpStore.getState().restaurantShifts = [];
    erpStore.getState().restaurantActiveShift = null;

    const fallbackParkShift = erpStore.startNewParkShift({
      shift_number: "وردية حديقة بمعامل افتراضي",
      currency: "USD",
      require_exchange_rate: true,
    });
    expect(fallbackParkShift.ssp_exchange_rate).toBe(mainSspRate);
    erpStore.getState().parkShifts = [];
    erpStore.getState().parkActiveShift = null;

    const restShift = erpStore.startNewRestaurantShift({
      shift_number: "وردية مطعم بمعامل 4500",
      currency: "USD",
      exchange_rate: 4500,
      ssp_exchange_rate: 4500,
      require_exchange_rate: true,
      opening_balance: 100,
    });
    expect(restShift.exchange_rate).toBe(4500);
    expect(restShift.ssp_exchange_rate).toBe(4500);
    expect(erpStore.getActiveRestaurantShiftSspRate()).toBe(4500);

    const parkShift = erpStore.startNewParkShift({
      shift_number: "وردية حديقة بمعامل 4600",
      currency: "USD",
      exchange_rate: 4600,
      ssp_exchange_rate: 4600,
      require_exchange_rate: true,
      opening_balance: 50,
    });
    expect(parkShift.exchange_rate).toBe(4600);
    expect(parkShift.ssp_exchange_rate).toBe(4600);
    expect(erpStore.getActiveParkShiftSspRate()).toBe(4600);
  });

  it("restricts shift and order exchange rate modifications strictly to managers/admins", () => {
    setupUsersAndLogin("cashier", "cashier_rate_test", "كاشير اختبار المعامل");
    expect(canCurrentUserEditExchangeRate()).toBe(false);

    const restShift = erpStore.startNewRestaurantShift({
      shift_number: "وردية مطعم 1",
      currency: "USD",
      exchange_rate: 4500,
      ssp_exchange_rate: 4500,
      require_exchange_rate: true,
    });

    const parkShift = erpStore.startNewParkShift({
      shift_number: "وردية حديقة 1",
      currency: "USD",
      exchange_rate: 4500,
      ssp_exchange_rate: 4500,
      require_exchange_rate: true,
    });

    // Cashier cannot edit shift exchange rate
    expect(() =>
      erpStore.updateRestaurantShift(restShift.id, { exchange_rate: 5000 }),
    ).toThrow(/غير مصرح للكاشير/);
    expect(() =>
      erpStore.updateParkShift(parkShift.id, { exchange_rate: 5000 }),
    ).toThrow(/غير مصرح للكاشير/);

    // Cashier can switch between USD and SSP at Park checkout, using the shift's 4500 SSP rate
    const usdSale = erpStore.processParkTicketSale({
      items: [{ ticket_id: "t-1", name_ar: "تذكرة فردية", price_usd: 10, quantity: 1 }],
      currency: "USD",
      exchange_rate: 1,
      payment_method: "cash",
    });
    expect(usdSale.transaction.currency).toBe("USD");
    expect(usdSale.transaction.total_paid_in_currency).toBe(10);

    // Even if a cashier passes a tampered SSP rate (9999), the store enforces the shift's 4500 rate
    const sspCashierSale = erpStore.processParkTicketSale({
      items: [{ ticket_id: "t-1", name_ar: "تذكرة فردية", price_usd: 10, quantity: 1 }],
      currency: "SSP",
      exchange_rate: 9999,
      payment_method: "cash",
    });
    expect(sspCashierSale.transaction.currency).toBe("SSP");
    expect(sspCashierSale.transaction.exchange_rate).toBe(4500);
    expect(sspCashierSale.transaction.total_paid_in_currency).toBe(45000);

    // Manager logs in: CAN edit shift exchange rate AND CAN override order exchange rate
    setupUsersAndLogin("manager", "manager_rate_test", "مدير اختبار المعامل");
    expect(canCurrentUserEditExchangeRate()).toBe(true);

    const updatedRest = erpStore.updateRestaurantShift(restShift.id, { exchange_rate: 4700 });
    expect(updatedRest.exchange_rate).toBe(4700);
    expect(erpStore.getActiveRestaurantShiftSspRate(updatedRest)).toBe(4700);

    const updatedPark = erpStore.updateParkShift(parkShift.id, { exchange_rate: 4800 });
    expect(updatedPark.exchange_rate).toBe(4800);
    erpStore.setActiveParkShift(parkShift.id);
    expect(erpStore.getActiveParkShiftSspRate()).toBe(4800);

    const sspManagerOverrideSale = erpStore.processParkTicketSale({
      items: [{ ticket_id: "t-1", name_ar: "تذكرة فردية", price_usd: 10, quantity: 1 }],
      currency: "SSP",
      exchange_rate: 4950,
      payment_method: "cash",
    });
    expect(sspManagerOverrideSale.transaction.exchange_rate).toBe(4950);
    expect(sspManagerOverrideSale.transaction.total_paid_in_currency).toBe(49500);
  });

  it("applies a fixed park POS discount to the amount collected and garden revenue", () => {
    setupUsersAndLogin("cashier", "cashier_rate_test", "كاشير اختبار المعامل");
    erpStore.startNewParkShift({
      shift_number: "وردية اختبار خصم الحديقة",
      currency: "USD",
      exchange_rate: 4500,
      ssp_exchange_rate: 4500,
      require_exchange_rate: true,
    });

    const sale = erpStore.processParkTicketSale({
      items: [{ ticket_id: "t-1", name_ar: "تذكرة فردية", price_usd: 10, quantity: 2 }],
      currency: "USD",
      payment_method: "cash",
      discount_usd: 3,
      discount_type: "fixed",
      discount_value: 3,
    });

    expect(sale.transaction.subtotal_usd).toBe(20);
    expect(sale.transaction.discount_usd).toBe(3);
    expect(sale.transaction.total_usd).toBe(17);
    expect(sale.transaction.total_paid_in_currency).toBe(17);
    const gardenRevenue = erpStore
      .getState()
      .mallGardenRevenues.find((revenue) => revenue.receipt_number === sale.transaction.tx_number);
    expect(gardenRevenue?.amount).toBe(17);
  });

  it("generates A5 landscape voucher print HTML with enlarged fonts for receipt and payment vouchers", () => {
    const receiptHtml = buildHalfA4VoucherHtml({
      voucherType: "receipt",
      title: "سند قبض — مطعم جوبا #RV-101",
      entityTitle: "مطعم جوبا",
      departmentLabel: "المطعم",
      documentNo: "RV-101",
      dateText: "2026/12/08",
      amount: 250000,
      currency: "SSP",
      exchangeRate: 4500,
      treasuryName: "خزينة المطعم",
      accountName: "إيراد مبيعات المطعم",
      journalReference: "JE-501",
      partyLabel: "استلمنا من",
      partyName: "عميل نقدي",
      category: "إيراد مبيعات المطعم",
      description: "توريد مبيعات الوردية الصباحية",
    });

    expect(receiptHtml).toContain("size: A5 landscape;");
    expect(receiptHtml).toContain("min-height: 136mm;");
    expect(receiptHtml).toContain("margin: 5mm;");
    expect(receiptHtml).toContain("font-size: 28px;");
    expect(receiptHtml).toContain("half-a4-top-slot");
    expect(receiptHtml).toContain("سند قبض");
    expect(receiptHtml).toContain("RV-101");
    expect(receiptHtml).toContain("4,500");

    const paymentHtml = buildHalfA4VoucherHtml({
      voucherType: "payment",
      title: "سند صرف — حديقة جوبا #PV-202",
      entityTitle: "حديقة جوبا",
      departmentLabel: "الحديقة والملاهي",
      documentNo: "PV-202",
      dateText: "2026/12/08",
      amount: 120,
      currency: "USD",
      treasuryName: "الخزينة الرئيسية",
      accountName: "صيانة وتشغيل ومعدات",
      journalReference: "JE-502",
      partyLabel: "يصرف إلى",
      partyName: "فني الصيانة",
      category: "صيانة وتشغيل ومعدات",
      description: "صيانة ألعاب الحديقة",
    });

    expect(paymentHtml).toContain("size: A5 landscape;");
    expect(paymentHtml).toContain("min-height: 136mm;");
    expect(paymentHtml).toContain("سند صرف");
    expect(paymentHtml).toContain("PV-202");
  });
});
