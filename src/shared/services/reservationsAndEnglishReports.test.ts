import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { erpStore } from "./erpStore";
import { translator } from "./translationService";
import { printerService } from "./printerService";
import {
  buildHalfA4ReservationReceiptHtml,
  buildSmartStocktakingSheetHtml,
} from "../utils/printAccountingDocument";
import { buildExcelWorkbook } from "../utils/financialReportDates";
import { applyIncomingErpPayload, buildCompactErpPayload } from "./appSync";
import { getDefaultPermissionsForRole } from "./userAuthorization";

function loginAsManager() {
  const managerUser = {
    id: "usr-mgr-res-1",
    username: "manager_res_test",
    full_name: "مدير الحجوزات",
    role: "manager",
    permissions: getDefaultPermissionsForRole("manager"),
    is_active: true,
  };
  localStorage.setItem("local_system_users", JSON.stringify([managerUser]));
  localStorage.setItem("restocash_auth_user", managerUser.username);
  localStorage.setItem("restocash_user_role", "manager");
  erpStore.setCurrentUser(managerUser.username);
}

describe("Financial Reservations, Shift Settlement (No Double Treasury Deposit), Half-A4 Top Receipts & English Reports", () => {
  beforeEach(() => {
    localStorage.clear();
    translator.setLanguage("ar");
    const state = erpStore.getState();
    state.reservations = [];
    state.parkShifts = [];
    state.parkActiveShift = null;
    state.parkTicketTransactions = [];
    state.restaurantShifts = [];
    state.restaurantActiveShift = null;
    state.restaurantRefundRecords = [];
    state.treasuryTransactions = [];
    state.journalEntries = [];
    state.parkOperationalTreasuries?.forEach((t: any) => {
      t.balance = 0;
    });
    state.treasuries?.forEach((t: any) => {
      t.balance = 0;
      t.available_balance = 0;
    });
  });

  afterEach(() => {
    translator.setLanguage("ar");
  });

  it("auto-saves customer, deposits reservation into treasury once, edits cleanly, and prints bilingual Top-Aligned Half-A4 receipts", () => {
    loginAsManager();
    const treasury = erpStore.getTreasuries()[0];
    const initialBal = Number(treasury.balance || 0);

    const res = erpStore.createReservation({
      customer_name: "عميل حجز VIP جديد",
      customer_phone: "+211912345678",
      currency: "USD",
      treasury_id: treasury.id,
      park_tickets_amount: 60,
      restaurant_amount: 40,
      total_amount: 100,
      start_datetime: "2026-12-15T10:00",
      end_datetime: "2026-12-15T18:00",
      statement: "حجز عائلي للحديقة والمطعم",
    });

    // Auto-saved into Customer database
    const savedCustomer = erpStore
      .getParkCustomers()
      .find((c) => c.phone === "+211912345678");
    expect(savedCustomer).toBeDefined();
    expect(savedCustomer?.name_ar).toBe("عميل حجز VIP جديد");

    // Deposited into treasury immediately
    expect(Number(treasury.balance)).toBe(initialBal + 100);
    expect(res.status).toBe("active");
    expect(res.remaining_amount).toBe(100);

    // Edit increases reservation by $25 -> treasury increases by exact $25 delta
    const edited = erpStore.updateReservation(res.id, {
      restaurant_amount: 65,
      total_amount: 125,
      statement: "تعديل حجز عائلي + عشاء",
    });
    expect(edited.total_amount).toBe(125);
    expect(edited.remaining_amount).toBe(125);
    expect(Number(treasury.balance)).toBe(initialBal + 125);

    // Bilingual Top-Aligned Half-A4 receipt HTML (Arabic and English)
    const arReceipt = buildHalfA4ReservationReceiptHtml({
      referenceNumber: edited.reservation_number,
      customerName: edited.customer_name,
      customerPhone: edited.customer_phone,
      currency: edited.currency,
      treasuryName: edited.treasury_name,
      totalAmount: edited.total_amount,
      parkAmount: edited.park_tickets_amount,
      restaurantAmount: edited.restaurant_amount,
      remainingAmount: edited.remaining_amount,
      startDatetime: edited.start_datetime,
      endDatetime: edited.end_datetime,
      description: edited.statement,
      lang: "ar",
    });
    expect(arReceipt).toContain("size: A5 landscape;");
    expect(arReceipt).toContain("min-height: 136mm;");
    expect(arReceipt).toContain('dir="rtl"');
    expect(arReceipt).toContain("إيصال استلام حجز");

    const enReceipt = buildHalfA4ReservationReceiptHtml({
      referenceNumber: edited.reservation_number,
      customerName: edited.customer_name,
      customerPhone: edited.customer_phone,
      currency: edited.currency,
      treasuryName: edited.treasury_name,
      totalAmount: edited.total_amount,
      parkAmount: edited.park_tickets_amount,
      restaurantAmount: edited.restaurant_amount,
      remainingAmount: edited.remaining_amount,
      startDatetime: edited.start_datetime,
      endDatetime: edited.end_datetime,
      description: edited.statement,
      lang: "en",
    });
    expect(enReceipt).toContain("size: A5 landscape;");
    expect(enReceipt).toContain("min-height: 136mm;");
    expect(enReceipt).toContain('dir="ltr"');
    expect(enReceipt).toContain("Reservation Receipt");
  });

  it("settles reservations on Park & Restaurant shift close without double-depositing reservation cash into treasury", () => {
    loginAsManager();
    const realTreasury = erpStore.getTreasuries()[0];
    // Point Park cash op treasury to the same real treasury for exact balance verification
    const cashOpTr = erpStore
      .getParkOperationalTreasuries()
      .find((t) => t.payment_method === "cash" && t.currency === "USD");
    if (cashOpTr) cashOpTr.linked_real_treasury_id = realTreasury.id;

    // 1. Create a $100 reservation ($40 Park + $60 Restaurant) -> enters treasury ONCE (+$100)
    const reservation = erpStore.createReservation({
      customer_name: "أحمد محمود",
      customer_phone: "0911112222",
      currency: "USD",
      treasury_id: realTreasury.id,
      park_tickets_amount: 40,
      restaurant_amount: 60,
      total_amount: 100,
      start_datetime: "2026-12-16T09:00",
      end_datetime: "2026-12-16T21:00",
      statement: "حجز كامل حديقة ومطعم",
    });
    expect(Number(realTreasury.balance)).toBe(100);

    // 2. Open Park shift & sell $100 cash tickets
    const parkShift = erpStore.startNewParkShift({
      shift_number: "وردية حديقة حجز",
      currency: "USD",
      ssp_exchange_rate: 3000,
    });
    erpStore.processParkTicketSale({
      items: [{ ticket_id: "t-1", name_ar: "تذكرة دخول", price_usd: 100, quantity: 1 }],
      currency: "USD",
      exchange_rate: 1,
      payment_method: "cash",
    });

    // Close Park shift with Actual Received = $60 and Reservation Applied = $40
    const closedPark = erpStore.closeParkShift(parkShift.id, {
      expected_amount: 100,
      actual_received_amount: 60,
      reservation_id: reservation.id,
      reservation_amount: 40,
    });
    expect(closedPark.actual_received_amount).toBe(60);
    expect(closedPark.reservation_settlement_amount).toBe(40);
    expect(closedPark.grand_total_amount).toBe(100);
    expect(closedPark.cash_variance).toBe(0);

    // CRITICAL: Treasury must be $100 (reservation) + $60 (actual shift cash) = $160 — NOT $200!
    expect(Number(realTreasury.balance)).toBe(160);

    // Reservation still visible in active list with $60 remaining
    const afterParkActive = erpStore.getReservations({ includeSettled: false });
    expect(afterParkActive).toHaveLength(1);
    expect(afterParkActive[0].remaining_amount).toBe(60);
    expect(afterParkActive[0].status).toBe("partially_settled");

    // 3. Open Restaurant shift with $100 POS sale (already credited to linked restaurant treasury)
    const restShift = erpStore.startNewRestaurantShift({
      shift_number: "وردية مطعم حجز",
      currency: "USD",
      ssp_exchange_rate: 3000,
    });
    const linkedRestTr =
      erpStore.getTreasuries().find((t: any) => t.linked_to_restaurant && !t.deleted) || realTreasury;
    const beforeRestTrBal = Number(linkedRestTr.balance || 0);
    restShift.total_sales = 100;
    restShift.net_total = 100;
    restShift.payment_breakdown = { cash: 100, card: 0, wallet: 0 };
    erpStore.addTreasuryTransaction(
      linkedRestTr.id,
      "sales",
      100,
      "USD",
      "مبيعات مطعم طلب #500",
      "INV-500",
      "cash",
      undefined,
      true,
    );

    // Close Restaurant shift with Actual Received = $40 + remaining $60 from Reservation
    const closedRest = erpStore.closeRestaurantShift(restShift.id, "تسليم مع تصفية حجز", {
      expected_amount: 100,
      actual_received_amount: 40,
      reservation_id: reservation.id,
      reservation_amount: 60,
    });
    expect(closedRest.actual_received_amount).toBe(40);
    expect(closedRest.reservation_settlement_amount).toBe(60);
    expect(closedRest.grand_total_amount).toBe(100);
    expect(closedRest.cash_variance).toBe(0);

    // CRITICAL: Restaurant treasury net increase for this shift must be ONLY $40 (not $100)!
    expect(Number(linkedRestTr.balance)).toBe(beforeRestTrBal + 40);

    // Reservation is now fully settled and removed from Current Reservations list
    expect(erpStore.getReservations({ includeSettled: false })).toHaveLength(0);
    const allRes = erpStore.getReservations({ includeSettled: true });
    expect(allRes[0].status).toBe("settled");
    expect(allRes[0].remaining_amount).toBe(0);
  });

  it("prints Restaurant and Park receipts in Top-Aligned Half-A4 format and translates Stocktake + Excel reports to English", () => {
    translator.setLanguage("en");

    // 1. Restaurant/Park receipt uses Top-Aligned Half-A4 (210mm x 148mm on A4 portrait)
    const receiptHtml = printerService.buildHalfA4ReceiptHtml({
      orderNumber: "ORD-778",
      storeName: "مطعم جوبا",
      date: "2026-12-12 14:30",
      cashierName: "Ahmed",
      orderType: "تيك أواي",
      paymentMethod: "نقدي",
      items: [{ name: "Grilled Chicken", quantity: 2, price: 15 }],
      subtotal: 30,
      tax: 0,
      discount: 0,
      total: 30,
      currency: "USD",
    });
    expect(receiptHtml).toContain("size: A5 landscape;");
    expect(receiptHtml).toContain("min-height: 136mm;");
    expect(receiptHtml).toContain("half-a4-top-slot");
    expect(receiptHtml).toContain('dir="ltr"');
    expect(receiptHtml).toContain("Grand Total");

    // 2. Stocktake (الجرد) HTML prints completely in English LTR
    const stocktakeHtml = buildSmartStocktakingSheetHtml({
      warehouseName: "المخزن الرئيسي",
      branchName: "الفرع الرئيسي",
      items: [
        {
          code: "ITM-01",
          name_ar: "دقيق فاخر",
          category: "خامات ومواد أولية",
          unit: "كيلو",
          bookQuantity: 25,
          minLevel: 10,
          unitCost: 2,
        },
      ],
    });
    expect(stocktakeHtml).toContain('dir="ltr" lang="en"');
    expect(stocktakeHtml).toContain("Smart Inventory Stocktaking Sheet");
    expect(stocktakeHtml).toContain("Book Balance");
    expect(stocktakeHtml).toContain("Actual Counted Qty");
    expect(stocktakeHtml).toContain("Warehouse Keeper");

    // 3. Excel workbook automatically flips to LTR and translates headers/sheet names to English
    const wb = buildExcelWorkbook([
      {
        name: "المبيعات",
        rows: [
          {
            التاريخ: "2026-12-12",
            البيان: "نقدي",
            الكمية: 5,
            الإجمالي: 120,
          },
        ],
      },
    ]);
    expect(wb.Workbook?.Views?.[0]?.RTL).toBe(false);
    expect(wb.SheetNames[0]).toBe("Sales");
    const sheet = wb.Sheets["Sales"];
    expect(sheet["A1"]?.v).toBe("Date");
    expect(String(sheet["B1"]?.v)).toContain("Description");
    expect(sheet["B2"]?.v).toBe("Cash");
    expect(sheet["C1"]?.v).toBe("Quantity");
    expect(sheet["D1"]?.v).toBe("Total");
  });

  it("synchronizes reservations bidirectionally via appSync without touching HR employees", () => {
    loginAsManager();
    const treasury = erpStore.getTreasuries()[0];
    const employeesBefore = [...(erpStore.getState().employees || [])];

    const res = erpStore.createReservation({
      customer_name: "Sync Guest",
      customer_phone: "0922334455",
      currency: "USD",
      treasury_id: treasury.id,
      park_tickets_amount: 50,
      restaurant_amount: 0,
      total_amount: 50,
      start_datetime: "2026-12-20T10:00",
      end_datetime: "2026-12-20T16:00",
      statement: "Multi-device sync test",
    });

    const compact = buildCompactErpPayload();
    expect(compact.reservations).toHaveLength(1);
    expect(compact.reservations[0].id).toBe(res.id);

    // Simulate another device receiving this payload
    erpStore.getState().reservations = [];
    applyIncomingErpPayload(compact);
    expect(erpStore.getReservations({ includeSettled: true })).toHaveLength(1);
    expect(erpStore.getReservations({ includeSettled: true })[0].customer_name).toBe("Sync Guest");
    expect(erpStore.getState().employees).toEqual(employeesBefore);
  });
});
