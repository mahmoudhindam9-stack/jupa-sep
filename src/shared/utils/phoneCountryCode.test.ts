import { describe, expect, it } from "vitest";
import {
  buildVoucherWhatsAppMessage,
  combineCountryCodeAndLocalPhone,
  normalizeCountryCode,
  normalizeWhatsAppPhone,
  parsePhoneWithCountryCode,
  stripLeadingZerosFromLocalNumber,
} from "./phoneCountryCode";

describe("phoneCountryCode utilities", () => {
  describe("normalizeCountryCode", () => {
    it("normalizes +, bare digits, 00 prefix, and Arabic-Indic numerals into 00XX format", () => {
      expect(normalizeCountryCode("0020")).toBe("0020");
      expect(normalizeCountryCode("+20")).toBe("0020");
      expect(normalizeCountryCode("20")).toBe("0020");
      expect(normalizeCountryCode("٠٠٢٠")).toBe("0020");
      expect(normalizeCountryCode("+211")).toBe("00211");
      expect(normalizeCountryCode("00966")).toBe("00966");
      expect(normalizeCountryCode("")).toBe("");
    });
  });

  describe("stripLeadingZerosFromLocalNumber", () => {
    it("strips leading zeros, spaces, dashes, and converts Arabic-Indic digits", () => {
      expect(stripLeadingZerosFromLocalNumber("01000000161")).toBe("1000000161");
      expect(stripLeadingZerosFromLocalNumber("1000000161")).toBe("1000000161");
      expect(stripLeadingZerosFromLocalNumber("0010-0000-0161")).toBe("1000000161");
      expect(stripLeadingZerosFromLocalNumber("٠١٠٠٠٠٠٠١٦١")).toBe("1000000161");
      expect(stripLeadingZerosFromLocalNumber("000")).toBe("");
    });
  });

  describe("combineCountryCodeAndLocalPhone", () => {
    it("combines country code 0020 and local number without leading zero", () => {
      expect(combineCountryCodeAndLocalPhone("0020", "01000000161")).toBe("00201000000161");
      expect(combineCountryCodeAndLocalPhone("0020", "1000000161")).toBe("00201000000161");
      expect(combineCountryCodeAndLocalPhone("+211", "0912345678")).toBe("00211912345678");
      expect(combineCountryCodeAndLocalPhone("0020", "")).toBe("");
    });
  });

  describe("parsePhoneWithCountryCode", () => {
    it("parses 0020, +20 with accidental trunk zero, local Egyptian, and +211 numbers", () => {
      expect(parsePhoneWithCountryCode("00201000000161")).toEqual({
        countryCode: "0020",
        localNumber: "1000000161",
      });
      expect(parsePhoneWithCountryCode("+2001000000161")).toEqual({
        countryCode: "0020",
        localNumber: "1000000161",
      });
      expect(parsePhoneWithCountryCode("01000000161")).toEqual({
        countryCode: "0020",
        localNumber: "1000000161",
      });
      expect(parsePhoneWithCountryCode("+211912345678")).toEqual({
        countryCode: "00211",
        localNumber: "912345678",
      });
      expect(parsePhoneWithCountryCode("-")).toEqual({
        countryCode: "0020",
        localNumber: "",
      });
    });
  });

  describe("normalizeWhatsAppPhone", () => {
    it("produces clean wa.me digits without leading 00 or trunk zero", () => {
      expect(normalizeWhatsAppPhone("00201000000161")).toBe("201000000161");
      expect(normalizeWhatsAppPhone("002001000000161")).toBe("201000000161");
      expect(normalizeWhatsAppPhone("+20 010-0000-0161")).toBe("201000000161");
      expect(normalizeWhatsAppPhone("00211912345678")).toBe("211912345678");
      expect(normalizeWhatsAppPhone("01000000161", "20")).toBe("201000000161");
      expect(normalizeWhatsAppPhone("0000000000")).toBeNull();
      expect(normalizeWhatsAppPhone("-")).toBeNull();
    });
  });

  describe("buildVoucherWhatsAppMessage", () => {
    it("formats warm Arabic receipt voucher messages without category or treasury details", () => {
      const msg = buildVoucherWhatsAppMessage({
        voucherType: "receipt",
        language: "ar",
        referenceNumber: "RCV-101",
        entityTitle: "جوبا مول",
        partyName: "أحمد علي",
        amount: 500,
        currency: "USD",
        invoiceTotal: 800,
        remainingCredit: 300,
        category: "إيراد إيجارات المول",
        treasuryName: "الخزينة الرئيسية",
        description: "دفعة شهر أبريل",
        date: "2026-04-15T10:00:00.000Z",
      });

      expect(msg).toContain("مرحباً أحمد علي");
      expect(msg).toContain("يسعدنا تأكيد استلام دفعتكم");
      expect(msg).toContain("#RCV-101");
      expect(msg).toContain("500 USD");
      expect(msg).toContain("المتبقي: 300 USD");
      expect(msg).toContain("دفعة شهر أبريل");
      expect(msg).toContain("الرد على هذه الرسالة");
      expect(msg).not.toContain("البند:");
      expect(msg).not.toContain("الخزينة:");
      expect(msg).not.toContain("إيراد إيجارات المول");
      expect(msg).not.toContain("الخزينة الرئيسية");
    });

    it("formats warm Arabic payment voucher messages and strips internal accounting narrative", () => {
      const msg = buildVoucherWhatsAppMessage({
        voucherType: "payment",
        language: "ar",
        referenceNumber: "PAY-202",
        entityTitle: "مطعم جوبا",
        partyName: "شركة النور للتوريدات",
        amount: 1200,
        currency: "USD",
        category: "شراء خامات ومواد",
        treasuryName: "خزينة المطعم",
        description:
          "دفعنا نحن مطعم جوبا مبلغ 1,200 USD من خزينة خزينة المطعم بمعامل 1 لـ شركة النور للتوريدات حساب #31010100 — سداد فاتورة خامات",
        date: "2026-04-15T10:00:00.000Z",
      });

      expect(msg).toContain("مرحباً شركة النور للتوريدات");
      expect(msg).toContain("تم صرف دفعة مالية لكم");
      expect(msg).toContain("#PAY-202");
      expect(msg).toContain("1,200 USD");
      expect(msg).toContain("سداد فاتورة خامات");
      expect(msg).not.toContain("خزينة المطعم");
      expect(msg).not.toContain("#31010100");
      expect(msg).not.toContain("شراء خامات ومواد");
      expect(msg).not.toContain("المتبقي:");
    });

    it("formats warm English receipt and payment messages when voucher language is en", () => {
      const receiptMsg = buildVoucherWhatsAppMessage({
        voucherType: "receipt",
        language: "en",
        referenceNumber: "RCV-305",
        entityTitle: "جوبا مول",
        partyName: "John Deng",
        amount: 1500,
        currency: "USD",
        invoiceTotal: 2000,
        remainingCredit: 500,
        category: "إيراد إيجارات المول",
        treasuryName: "Main Safe USD",
        description: "Shop #B1 — August 2026",
        date: "2026-08-06T10:00:00.000Z",
      });

      expect(receiptMsg).toContain("Hello John Deng");
      expect(receiptMsg).toContain("Juba Mall");
      expect(receiptMsg).toContain("Amount Received: *1,500 USD*");
      expect(receiptMsg).toContain("Reference No.: *#RCV-305*");
      expect(receiptMsg).toContain("Remaining Balance: 500 USD");
      expect(receiptMsg).toContain("Note: Shop #B1 — August 2026");
      expect(receiptMsg).toContain("reply to this message anytime");
      expect(receiptMsg).not.toContain("Main Safe USD");
      expect(receiptMsg).not.toContain("إيراد إيجارات المول");
      expect(receiptMsg).not.toContain("مرحباً");

      const paymentMsg = buildVoucherWhatsAppMessage({
        voucherType: "payment",
        language: "en",
        referenceNumber: "PAY-410",
        entityTitle: "حديقة جوبا",
        partyName: "Grace Wani",
        amount: 450,
        currency: "USD",
        category: "رواتب وأجور الموظفين",
        treasuryName: "HR Cashbox",
        description:
          "دفعنا نحن حديقة جوبا مبلغ 450 USD من خزينة HR Cashbox بمعامل 1 لـ Grace Wani حساب #31010110",
        date: "2026-08-06T10:00:00.000Z",
      });

      expect(paymentMsg).toContain("Hello Grace Wani");
      expect(paymentMsg).toContain("Dream Park Juba");
      expect(paymentMsg).toContain("Amount Paid: *450 USD*");
      expect(paymentMsg).not.toContain("HR Cashbox");
      expect(paymentMsg).not.toContain("#31010110");
      expect(paymentMsg).not.toContain("رواتب وأجور الموظفين");
      expect(paymentMsg).not.toContain("Note:");
    });
  });
});
