import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { erpStore } from "./erpStore";
import { translator } from "./translationService";
import { applyIncomingErpPayload, buildCompactErpPayload } from "./appSync";
import { getDefaultPermissionsForRole } from "./userAuthorization";
import {
  DREAM_PARK_FACEBOOK_URL,
  DREAM_PARK_LOGO_URL,
  buildA4FourPartReservationPassHtml,
  buildReservationInviteLink,
  buildReservationPassPayload,
  buildReservationQrToken,
  decodeReservationPassPayload,
  encodeReservationPassPayload,
  validateGatePassScan,
} from "./reservationPassService";

function loginAsManager() {
  const managerUser = {
    id: "usr-mgr-qr-1",
    username: "manager_qr_test",
    full_name: "مدير الحجوزات والأمن",
    role: "manager",
    permissions: getDefaultPermissionsForRole("manager"),
    is_active: true,
  };
  localStorage.setItem("local_system_users", JSON.stringify([managerUser]));
  localStorage.setItem("restocash_auth_user", managerUser.username);
  localStorage.setItem("restocash_user_role", "manager");
  erpStore.setCurrentUser(managerUser.username);
}

describe("Dream Park Juba Reservation QR Pass, A4 4-Part Print, Issued-Language Gate Scanner & Sync", () => {
  beforeEach(() => {
    localStorage.clear();
    translator.setLanguage("ar");
    const state = erpStore.getState();
    state.reservations = [];
    state.gateScanLogs = [];
    state.treasuryTransactions = [];
    state.journalEntries = [];
    state.treasuries?.forEach((t: any) => {
      t.balance = 0;
      t.available_balance = 0;
    });
  });

  afterEach(() => {
    translator.setLanguage("ar");
  });

  it("encodes/decodes Arabic and English reservation invite links and preserves issued_lang and welcome lines", () => {
    loginAsManager();
    const treasury = erpStore.getTreasuries()[0];

    const arRes = erpStore.createReservation({
      customer_name: "أسرة محمد علي",
      customer_phone: "+211912000111",
      currency: "USD",
      treasury_id: treasury.id,
      park_tickets_amount: 50,
      restaurant_amount: 30,
      total_amount: 80,
      start_datetime: "2026-12-20T14:00",
      end_datetime: "2026-12-20T22:00",
      statement: "حفل عيد ميلاد خاص",
      issued_lang: "ar",
      welcome_lines: [
        "أهلاً بكم في حفل أسرة محمد علي",
        "نتمنى لكم أمسية رائعة في Dream Park Juba",
      ],
    });

    const inviteUrl = buildReservationInviteLink(arRes, "http://192.168.1.50:4174");
    expect(inviteUrl).toContain("http://192.168.1.50:4174/invite?p=");
    const encodedParam = new URL(inviteUrl).searchParams.get("p") || "";
    const decoded = decodeReservationPassPayload(encodedParam);
    expect(decoded).not.toBeNull();
    expect(decoded?.lang).toBe("ar");
    expect(decoded?.name).toBe("أسرة محمد علي");
    expect(decoded?.lines).toEqual([
      "أهلاً بكم في حفل أسرة محمد علي",
      "نتمنى لكم أمسية رائعة في Dream Park Juba",
    ]);

    const enPayload = buildReservationPassPayload({
      ...arRes,
      issued_lang: "en",
      customer_name: "Juba VIP Gala",
      welcome_lines: ["Welcome to Juba VIP Gala!", "Enjoy your evening at Dream Park Juba."],
    });
    const roundTrippedEn = decodeReservationPassPayload(encodeReservationPassPayload(enPayload));
    expect(roundTrippedEn?.lang).toBe("en");
    expect(roundTrippedEn?.lines[0]).toBe("Welcome to Juba VIP Gala!");
  });

  it("rejects early scans before event start time and accepts during event window strictly in the reservation issued language", () => {
    loginAsManager();
    const treasury = erpStore.getTreasuries()[0];

    const arRes = erpStore.createReservation({
      customer_name: "ضيوف الحفل العربي",
      customer_phone: "0911000222",
      currency: "USD",
      treasury_id: treasury.id,
      park_tickets_amount: 40,
      restaurant_amount: 0,
      total_amount: 40,
      start_datetime: "2026-12-25T15:00:00",
      end_datetime: "2026-12-25T21:00:00",
      statement: "إيفنت مسائي",
      issued_lang: "ar",
      welcome_lines: ["مرحباً بكم في Dream Park Juba"],
    });

    const enRes = erpStore.createReservation({
      customer_name: "Global Summit Guests",
      customer_phone: "0911000333",
      currency: "USD",
      treasury_id: treasury.id,
      park_tickets_amount: 60,
      restaurant_amount: 40,
      total_amount: 100,
      start_datetime: "2026-12-25T15:00:00",
      end_datetime: "2026-12-25T21:00:00",
      statement: "Evening Summit Dinner",
      issued_lang: "en",
      welcome_lines: ["Welcome Summit Guests!"],
    });

    const all = erpStore.getReservations({ includeSettled: true });
    const arToken = buildReservationQrToken(arRes);
    const enInviteUrl = buildReservationInviteLink(enRes, "http://192.168.1.50:4174");

    // 1. Before start time (13:00 < 15:00) -> MUST REJECT in reservation's issued language
    const beforeTime = new Date("2026-12-25T13:00:00");
    const arEarly = validateGatePassScan(arToken, all, beforeTime, "en");
    expect(arEarly.accepted).toBe(false);
    expect(arEarly.reason_code).toBe("NOT_STARTED");
    expect(arEarly.issued_lang).toBe("ar");
    expect(arEarly.reason_message).toContain("تم رفض الدخول");

    const enEarly = validateGatePassScan(enInviteUrl, all, beforeTime, "ar");
    expect(enEarly.accepted).toBe(false);
    expect(enEarly.reason_code).toBe("NOT_STARTED");
    expect(enEarly.issued_lang).toBe("en");
    expect(enEarly.reason_message).toContain("Entry Rejected");
    expect(enEarly.reason_message).toContain("not started yet");

    // 2. Inside event window (17:00) -> MUST ACCEPT in reservation's issued language
    const insideTime = new Date("2026-12-25T17:00:00");
    const arValid = validateGatePassScan(arToken, all, insideTime, "en");
    expect(arValid.accepted).toBe(true);
    expect(arValid.reason_code).toBe("VALID");
    expect(arValid.issued_lang).toBe("ar");
    expect(arValid.reason_message).toContain("تم قبول الدخول بنجاح");

    const enValid = validateGatePassScan(enInviteUrl, all, insideTime, "ar");
    expect(enValid.accepted).toBe(true);
    expect(enValid.reason_code).toBe("VALID");
    expect(enValid.issued_lang).toBe("en");
    expect(enValid.reason_message).toContain("Entry Approved");

    // 3. After end time (22:30 > 21:00) -> MUST REJECT (EXPIRED) in reservation's issued language
    const afterTime = new Date("2026-12-25T22:30:00");
    const enExpired = validateGatePassScan(enRes.reservation_number, all, afterTime, "ar");
    expect(enExpired.accepted).toBe(false);
    expect(enExpired.reason_code).toBe("EXPIRED");
    expect(enExpired.issued_lang).toBe("en");
    expect(enExpired.reason_message).toContain("ended");
  });

  it("renders A4 4-part (2x2) reservation pass HTML in issued_lang with Dream Park Juba logo, welcome lines, and Facebook link", () => {
    loginAsManager();
    const treasury = erpStore.getTreasuries()[0];

    const enRes = erpStore.createReservation({
      customer_name: "Sarah Deng",
      customer_phone: "0912345678",
      currency: "USD",
      treasury_id: treasury.id,
      park_tickets_amount: 50,
      restaurant_amount: 50,
      total_amount: 100,
      start_datetime: "2026-12-28T10:00",
      end_datetime: "2026-12-28T19:00",
      statement: "Family Reunion",
      issued_lang: "en",
      welcome_lines: ["Welcome Deng Family!", "Enjoy your special day!"],
    });

    const htmlEn = buildA4FourPartReservationPassHtml(enRes, "data:image/png;base64,AAAA");
    expect(htmlEn).toContain('dir="ltr" lang="en"');
    expect(htmlEn).toContain("size: A4 portrait;");
    expect(htmlEn).toContain("grid-template-columns: 1fr 1fr;");
    expect(htmlEn).toContain("grid-template-rows: 1fr 1fr;");
    expect(htmlEn.match(/class="quadrant"/g)?.length).toBe(4);
    expect(htmlEn).toContain(DREAM_PARK_LOGO_URL);
    expect(htmlEn).toContain("Welcome Deng Family!");
    expect(htmlEn).toContain("southsudanofficial");
    expect(DREAM_PARK_FACEBOOK_URL).toBe("https://www.facebook.com/southsudanofficial");

    const arRes = { ...enRes, issued_lang: "ar" as const, welcome_lines: ["أهلاً بكم في دريم بارك جوبا"] };
    const htmlAr = buildA4FourPartReservationPassHtml(arRes, "data:image/png;base64,AAAA");
    expect(htmlAr).toContain('dir="rtl" lang="ar"');
    expect(htmlAr).toContain("أهلاً بكم في دريم بارك جوبا");
    expect(htmlAr.match(/class="quadrant"/g)?.length).toBe(4);
  });

  it("tracks gate scan counts (total, accepted, rejected) and syncs gateScanLogs across devices without affecting HR", () => {
    loginAsManager();
    const treasury = erpStore.getTreasuries()[0];
    const employeesBefore = [...(erpStore.getState().employees || [])];

    const res = erpStore.createReservation({
      customer_name: "Gate Sync Guest",
      customer_phone: "0922000111",
      currency: "USD",
      treasury_id: treasury.id,
      park_tickets_amount: 25,
      restaurant_amount: 0,
      total_amount: 25,
      start_datetime: "2026-12-26T10:00",
      end_datetime: "2026-12-26T18:00",
      statement: "Gate Sync Check",
      issued_lang: "en",
    });

    erpStore.recordGateScan({
      raw_code: res.reservation_number,
      reservation_id: res.id,
      reservation_number: res.reservation_number,
      customer_name: res.customer_name,
      issued_lang: "en",
      accepted: true,
      reason_code: "VALID",
      reason_message: "Entry Approved",
    });
    erpStore.recordGateScan({
      raw_code: res.reservation_number,
      reservation_id: res.id,
      reservation_number: res.reservation_number,
      customer_name: res.customer_name,
      issued_lang: "en",
      accepted: false,
      reason_code: "NOT_STARTED",
      reason_message: "Entry Rejected — Event has not started yet.",
    });

    const logs = erpStore.getGateScanLogs();
    expect(logs).toHaveLength(2);
    expect(logs.filter((l) => l.accepted)).toHaveLength(1);
    expect(logs.filter((l) => !l.accepted)).toHaveLength(1);

    const updatedRes = erpStore.getReservations({ includeSettled: true }).find((r) => r.id === res.id);
    expect(updatedRes?.gate_scan_count).toBe(1);

    // Sync roundtrip
    const compact = buildCompactErpPayload();
    expect(compact.gateScanLogs).toHaveLength(2);

    erpStore.getState().gateScanLogs = [];
    applyIncomingErpPayload(compact);
    expect(erpStore.getGateScanLogs()).toHaveLength(2);
    expect(erpStore.getState().employees).toEqual(employeesBefore);
  });
});
