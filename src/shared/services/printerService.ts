// Thermal Printer Service (Web Serial & ESC/POS + Fallback to Browser Print Preview)
import { toast } from "sonner";
import { getReceiptDesignSettings } from "./receiptSettings";
import { printRawHtml } from "@/shared/utils/printAccountingDocument";
import {
  applyDefaultLetterheadToHtml,
  waitForDocumentImages,
} from "@/shared/utils/printLetterhead";
import { buildDreamParkJubaLogoSvg } from "@/shared/utils/dreamParkLogo";
import { translator } from "./translationService";

export interface PrintableReceiptData {
  storeName?: string;
  storeSubtitle?: string;
  taxNumber?: string;
  commercialRegister?: string;
  logoUrl?: string;
  branchName?: string;
  address?: string;
  phone?: string;
  orderNumber?: string | number;
  orderType?: string;
  paymentMethod?: string;
  referenceNumber?: string;
  customerName?: string;
  cashierName?: string;
  date?: string;
  time?: string;
  systemTimestamp?: string;
  journalEntryRef?: string;
  items: Array<{
    name: string;
    quantity: number;
    price: number;
    notes?: string;
    note?: string;
    selectedAdditions?: any[];
  }>;
  subtotal: number;
  discount?: number;
  serviceFee?: number;
  deliveryFee?: number;
  tax?: number;
  taxRate?: number;
  total: number;
  totalPaidInCurrency?: number;
  currency?: string;
  exchangeRate?: number;
  thankYouMessage?: string;
  footerNotes?: string;
  wifiInfo?: string;
}

class ThermalPrinterService {
  private port: any = null;
  private writer: any = null;
  private isConnected: boolean = false;

  constructor() {
    this.checkSavedPrinter();
  }

  private checkSavedPrinter() {
    if (typeof window !== "undefined" && "serial" in navigator) {
      (navigator as any).serial
        ?.getPorts()
        .then((ports: any[]) => {
          if (ports.length > 0) {
            this.port = ports[0];
            this.isConnected = true;
            this.notifyStatus();
          }
        })
        .catch(() => {});
    }
  }

  public isPrinterConnected(): boolean {
    return this.isConnected;
  }

  public async connectThermalPrinter(): Promise<boolean> {
    if (typeof window === "undefined" || !("serial" in navigator)) {
      toast.info("متصفحك لا يدعم الاتصال المباشر عبر Web Serial. يمكنك استخدام طباعة المتصفح العادية.");
      return false;
    }

    try {
      this.port = await (navigator as any).serial.requestPort();
      await this.port.open({ baudRate: 9600 });
      this.isConnected = true;
      this.notifyStatus();
      return true;
    } catch (err: any) {
      console.warn("Failed to connect thermal printer via Web Serial:", err);
      this.isConnected = false;
      this.notifyStatus();
      return false;
    }
  }

  public async disconnectPrinter() {
    try {
      if (this.writer) {
        await this.writer.close();
        this.writer = null;
      }
      if (this.port) {
        await this.port.close();
        this.port = null;
      }
    } catch (e) {
      console.error(e);
    }
    this.isConnected = false;
    this.notifyStatus();
  }

  private notifyStatus() {
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("thermal_printer_status_changed", {
          detail: { isConnected: this.isConnected },
        }),
      );
    }
  }

  /**
   * Main Smart Print Method:
   * - If Thermal Printer is CONNECTED -> Direct ESC/POS Print immediately!
   * - If Thermal Printer is NOT CONNECTED -> Fallback to window.print() + printHtmlWindow if needed
   */
  public async printReceipt(
    data?: PrintableReceiptData,
  ): Promise<{ method: "direct" | "browser"; success: boolean }> {
    if (this.isConnected && this.port) {
      console.log("PrinterService: Attempting direct print...");
      try {
        const success = await this.sendEscPosToPrinter(data);
        console.log("PrinterService: Direct print success:", success);
        if (success) {
          return { method: "direct", success: true };
        }
      } catch (err) {
        console.error("PrinterService: Direct thermal print error:", err);
        this.isConnected = false;
        this.notifyStatus();
      }
    }
    console.log("PrinterService: Falling back to browser print...");
    // Fallback: Open Browser Print Preview directly
    if (typeof window !== "undefined") {
      if (data) {
        this.printHtmlWindow(data);
      } else {
        window.print();
      }
      return { method: "browser", success: true };
    }

    return { method: "browser", success: false };
  }

  /**
   * Builds a Top-Aligned Half-A4 (210mm x 148mm on top of A4 Portrait) receipt HTML
   * for Restaurant & Park POS receipts when a thermal printer is not available.
   */
  public buildHalfA4ReceiptHtml(data: PrintableReceiptData): string {
    const settings = getReceiptDesignSettings();
    const lang = translator.getLanguage();
    const isEn = lang === "en";
    const dir = isEn ? "ltr" : "rtl";
    const alignStart = isEn ? "left" : "right";
    const alignEnd = isEn ? "right" : "left";

    const resolveEnglishText = (text: string, fallback: string) => {
      if (!text) return "";
      if (!isEn) return text;
      const translated = translator.t(text, "en");
      return /[\u0600-\u06FF]/.test(translated) ? fallback : translated;
    };

    const storeName = resolveEnglishText(
      data.storeName || settings.storeName || "Dream Park Juba",
      "Dream Park Juba",
    );
    const storeSubtitle = resolveEnglishText(
      data.storeSubtitle || settings.storeSubtitle,
      "Main Branch - Direct Sales",
    );
    const taxNumber = settings.showTaxNumber ? data.taxNumber || settings.taxNumber : "";
    const commercialRegister = settings.showCommercialRegister
      ? data.commercialRegister || settings.commercialRegister
      : "";
    const logoUrl = settings.showLogo ? data.logoUrl || settings.logoUrl : "";
    const logoMarkup = settings.showLogo
      ? logoUrl
        ? `<img src="${logoUrl}" alt="Dream Park Juba" style="max-height: 40px; object-fit: contain;" />`
        : buildDreamParkJubaLogoSvg({ height: 42 })
      : "";
    const accentColor = settings.accentColor || "#0f766e";
    const thankYouMessage = settings.showThankYouMsg
      ? resolveEnglishText(
          data.thankYouMessage || settings.thankYouMessage,
          "Thank you for your visit! We wish you a wonderful day.",
        )
      : "";
    const footerNotes = settings.showFooterNotes
      ? resolveEnglishText(data.footerNotes || settings.footerNotesText, "Restocash ERP")
      : "";
    const wifiInfo = settings.showWifiPass ? data.wifiInfo || settings.wifiPasswordText : "";
    const showNotes = settings.showItemNotes;
    const currency = data.currency || "USD";

    const itemsRows = (data.items || [])
      .map(
        (it, idx) => `
      <tr>
        <td style="text-align: center; font-weight: bold;">${idx + 1}</td>
        <td style="text-align: ${alignStart};">
          <div style="font-weight: bold; color: #0f172a;">${isEn ? translator.t(it.name, "en") : it.name}</div>
          ${
            showNotes && (it.notes || it.note)
              ? `<div style="font-size: 9px; color: #64748b; margin-top: 1px;">• ${
                  it.notes || it.note
                }</div>`
              : ""
          }
        </td>
        <td style="text-align: center; font-family: monospace; font-weight: bold;">x${it.quantity}</td>
        <td style="text-align: ${alignEnd}; font-family: monospace;">${Number(it.price || 0).toFixed(2)}</td>
        <td style="text-align: ${alignEnd}; font-family: monospace; font-weight: 900; color: #0f172a;">
          ${(Number(it.price || 0) * Number(it.quantity || 0)).toFixed(2)} ${currency}
        </td>
      </tr>
    `,
      )
      .join("");

    const rawHtml = `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
  <meta charset="utf-8" />
  <title>${isEn ? "Receipt" : "إيصال مبيعات / تذاكر"} #${data.orderNumber || ""}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 0;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      width: 210mm;
      min-height: 148mm;
      background: #ffffff;
      color: #0f172a;
      font-family: '${settings.fontFamily || "Tajawal"}', Tahoma, 'Segoe UI', Arial, sans-serif;
      direction: ${dir};
      text-align: ${alignStart};
      font-size: 10px;
      line-height: 1.35;
    }
    .half-a4-top-slot {
      position: relative;
      top: 0;
      left: 0;
      width: 210mm;
      height: 148mm;
      max-height: 148mm;
      padding: 4mm 5mm;
      margin: 0;
      overflow: hidden;
      page-break-inside: avoid;
      page-break-after: avoid;
    }
    .receipt-sheet {
      width: 100%;
      height: 140mm;
      max-height: 140mm;
      border: 1.6px solid #0f172a;
      border-radius: 6px;
      padding: 7px 11px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 2px solid ${accentColor};
      padding-bottom: 5px;
      margin-bottom: 5px;
      gap: 8px;
    }
    .store-title { font-size: 14px; font-weight: 900; color: ${accentColor}; margin: 0; }
    .store-sub { font-size: 9px; color: #475569; font-weight: 600; }
    .receipt-badge {
      display: inline-block;
      background: #f0fdfa;
      color: ${accentColor};
      border: 1.5px solid ${accentColor};
      border-radius: 6px;
      padding: 2px 12px;
      font-size: 12px;
      font-weight: 900;
      font-family: monospace;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 4px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 5px;
      padding: 5px 8px;
      margin-bottom: 5px;
      font-size: 9px;
    }
    .meta-cell .lbl { display: block; color: #64748b; font-size: 8px; }
    .meta-cell .val { font-weight: bold; color: #0f172a; }
    table { width: 100%; border-collapse: collapse; font-size: 9.5px; margin-bottom: 5px; }
    th {
      background: #f1f5f9;
      color: #0f172a;
      font-weight: bold;
      padding: 4px 5px;
      border: 1px solid #cbd5e1;
      text-align: ${alignStart};
      font-size: 9px;
    }
    td { border: 1px solid #cbd5e1; padding: 3.5px 5px; }
    .totals-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 10px;
      border-top: 1.5px solid #cbd5e1;
      padding-top: 5px;
    }
    .totals-breakdown { font-size: 9.5px; color: #334155; display: flex; flex-wrap: wrap; gap: 10px; }
    .total-box {
      font-size: 14px;
      font-weight: 900;
      border: 1.8px solid ${accentColor};
      color: ${accentColor};
      padding: 4px 12px;
      border-radius: 6px;
      background: #f8fafc;
      font-family: monospace;
      white-space: nowrap;
    }
    .footer {
      margin-top: 4px;
      padding-top: 4px;
      border-top: 1px solid #e2e8f0;
      display: flex;
      justify-content: space-between;
      font-size: 8.5px;
      color: #64748b;
    }
    @media print {
      .no-print { display: none !important; }
      body { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
    }
  </style>
</head>
<body>
  <div class="half-a4-top-slot">
    <div class="receipt-sheet">
      <div>
        <div class="header">
          <div style="display:flex;align-items:center;gap:8px;">
            ${logoMarkup}
            <div>
              <h2 class="store-title">${isEn ? translator.t(storeName, "en") : storeName}</h2>
              ${storeSubtitle ? `<div class="store-sub">${isEn ? translator.t(storeSubtitle, "en") : storeSubtitle}</div>` : ""}
              ${taxNumber || commercialRegister ? `<div style="font-size:8px;color:#64748b;">${taxNumber ? `${isEn ? "Tax ID" : "الرقم الضريبي"}: ${taxNumber}` : ""} ${commercialRegister ? `| ${isEn ? "CR" : "س.ت"}: ${commercialRegister}` : ""}</div>` : ""}
            </div>
          </div>
          <div style="text-align:center;">
            ${data.orderNumber ? `<div class="receipt-badge">${isEn ? "Receipt" : "إيصال"} #${data.orderNumber}</div>` : ""}
            ${data.journalEntryRef ? `<div style="font-size:8.5px;color:#475569;margin-top:2px;">${isEn ? "Journal" : "القيد"}: ${data.journalEntryRef}</div>` : ""}
          </div>
          <div style="text-align:${alignEnd};font-size:9px;color:#334155;">
            ${data.date ? `<div><strong>${isEn ? "Date:" : "التاريخ:"}</strong> ${data.date} ${data.time || ""}</div>` : ""}
            ${settings.showBranchName && settings.branchName ? `<div>${isEn ? translator.t(settings.branchName, "en") : settings.branchName}</div>` : ""}
          </div>
        </div>

        <div class="meta-grid">
          <div class="meta-cell">
            <span class="lbl">${isEn ? "Type / Category" : "النوع / الفئة"}</span>
            <span class="val">${data.orderType ? (isEn ? translator.t(data.orderType, "en") : data.orderType) : "—"}</span>
          </div>
          <div class="meta-cell">
            <span class="lbl">${isEn ? "Payment Method" : "طريقة الدفع"}</span>
            <span class="val">${data.paymentMethod ? (isEn ? translator.t(data.paymentMethod, "en") : data.paymentMethod) : "—"}</span>
          </div>
          <div class="meta-cell">
            <span class="lbl">${isEn ? "Customer" : "العميل"}</span>
            <span class="val">${data.customerName || (isEn ? "Walk-in Customer" : "عميل نقدي")}</span>
          </div>
          <div class="meta-cell">
            <span class="lbl">${isEn ? "Cashier" : "أمين الصندوق"}</span>
            <span class="val">${data.cashierName || "—"}</span>
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th style="width:26px;text-align:center">#</th>
              <th>${isEn ? "Item / Ticket" : "الصنف / التذكرة"}</th>
              <th style="width:48px;text-align:center">${isEn ? "Qty" : "العدد"}</th>
              <th style="width:74px;text-align:${alignEnd}">${isEn ? "Unit Price" : "سعر الوحدة"}</th>
              <th style="width:92px;text-align:${alignEnd}">${isEn ? "Total" : "الإجمالي"}</th>
            </tr>
          </thead>
          <tbody>
            ${itemsRows}
          </tbody>
        </table>
      </div>

      <div>
        <div class="totals-row">
          <div class="totals-breakdown">
            <span><strong>${isEn ? "Subtotal:" : "المجموع الفرعي:"}</strong> ${Number(data.subtotal || 0).toFixed(2)} ${currency}</span>
            ${
              data.discount && data.discount > 0
                ? `<span style="color:#be123c;"><strong>${isEn ? "Discount:" : "الخصم:"}</strong> -${data.discount.toFixed(2)} ${currency}</span>`
                : ""
            }
            ${
              data.serviceFee && data.serviceFee > 0
                ? `<span><strong>${isEn ? "Service:" : "الخدمة:"}</strong> +${data.serviceFee.toFixed(2)} ${currency}</span>`
                : ""
            }
            ${
              data.deliveryFee && data.deliveryFee > 0
                ? `<span><strong>${isEn ? "Delivery:" : "التوصيل:"}</strong> +${data.deliveryFee.toFixed(2)} ${currency}</span>`
                : ""
            }
            ${
              data.tax && data.tax > 0
                ? `<span><strong>${isEn ? "Tax" : "الضريبة"}${data.taxRate ? ` (${data.taxRate}%)` : ""}:</strong> ${data.tax.toFixed(2)} ${currency}</span>`
                : ""
            }
          </div>
          <div class="total-box">
            ${isEn ? "Grand Total:" : "الإجمالي:"} ${Number(data.total || 0).toFixed(2)} ${currency}
            ${
              data.totalPaidInCurrency && currency === "SSP"
                ? `<div style="font-size:9px;font-weight:normal;color:#334155;">(${data.totalPaidInCurrency.toLocaleString("en-US")} SSP @ ${data.exchangeRate || 1})</div>`
                : ""
            }
          </div>
        </div>

        <div class="footer">
          <span>${thankYouMessage || (isEn ? "Thank you for your visit — Top Half-A4 Receipt (210×148mm)" : "شكراً لزيارتكم — نموذج نصف ورقة A4 علوي (210×148mm)")}</span>
          <span>${wifiInfo ? `WiFi: ${wifiInfo}` : footerNotes || "Restocash ERP"}</span>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;

    return isEn ? translator.translateHtmlDocument(rawHtml, "en") : rawHtml;
  }

  /**
   * Dedicated Print Window / Hidden Iframe (Top-Aligned Half-A4 layout for standard A4 printers)
   */
  public printHtmlWindow(data: PrintableReceiptData) {
    if (typeof window === "undefined") return;
    const rawHtml = this.buildHalfA4ReceiptHtml(data);
    const html = applyDefaultLetterheadToHtml(rawHtml);

    // Print via hidden A4 iframe with a single print trigger once letterhead image is ready
    let iframe = document.getElementById("thermal-print-iframe") as HTMLIFrameElement;
    if (!iframe) {
      iframe = document.createElement("iframe");
      iframe.id = "thermal-print-iframe";
      iframe.style.position = "fixed";
      iframe.style.right = "0";
      iframe.style.bottom = "0";
      iframe.style.width = "210mm";
      iframe.style.height = "297mm";
      iframe.style.zIndex = "-9999";
      iframe.style.opacity = "0";
      iframe.style.pointerEvents = "none";
      iframe.style.border = "0";
      document.body.appendChild(iframe);
    }

    let printed = false;
    const triggerSinglePrint = () => {
      if (printed) return;
      printed = true;
      const targetDoc = iframe.contentWindow?.document || iframe.contentDocument;
      void waitForDocumentImages(targetDoc, 800).then(() => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch {
          printRawHtml(rawHtml);
        }
      });
    };

    iframe.onload = triggerSinglePrint;
    const doc = iframe.contentWindow?.document || iframe.contentDocument;
    if (doc) {
      doc.open();
      doc.write(html);
      doc.close();
      setTimeout(triggerSinglePrint, 60);
    } else {
      printRawHtml(rawHtml);
    }
  }

  /**
   * Generate ESC/POS commands and send to serial port writer
   */
  private async sendEscPosToPrinter(data?: PrintableReceiptData): Promise<boolean> {
    if (!this.port) return false;

    if (!this.writer) {
      const writableStreamClosed = this.port.writable;
      this.writer = writableStreamClosed.getWriter();
    }

    const encoder = new TextEncoder();
    const bytes: number[] = [];

    // ESC/POS Commands
    const ESC = 0x1b;
    const GS = 0x1d;

    // Initialize Printer
    bytes.push(ESC, 0x40);

    // Center Align
    bytes.push(ESC, 0x61, 1);

    if (data) {
      const storeName = data.storeName || "مطعم ومقهى ريستوكاش";
      const subtitle = data.storeSubtitle || "إيصال مبيعات";
      const orderNum = data.orderNumber ? `#${data.orderNumber}` : "";
      const curr = data.currency || "ج.م";

      // Big Title
      bytes.push(GS, 0x21, 0x11); // Double size
      this.appendUtf8Bytes(bytes, storeName + "\n", encoder);

      bytes.push(GS, 0x21, 0x00); // Normal size
      this.appendUtf8Bytes(bytes, subtitle + "\n", encoder);

      if (data.taxNumber) {
        this.appendUtf8Bytes(bytes, `الرقم الضريبي: ${data.taxNumber}\n`, encoder);
      }

      this.appendUtf8Bytes(bytes, "--------------------------------\n", encoder);

      if (orderNum) {
        bytes.push(ESC, 0x45, 1); // Bold
        this.appendUtf8Bytes(bytes, `رقم الطلب: ${orderNum}\n`, encoder);
        bytes.push(ESC, 0x45, 0); // Bold off
      }

      if (data.date) {
        this.appendUtf8Bytes(bytes, `التاريخ: ${data.date}\n`, encoder);
      }
      if (data.orderType) {
        this.appendUtf8Bytes(bytes, `نوع الطلب: ${data.orderType}\n`, encoder);
      }
      if (data.paymentMethod) {
        this.appendUtf8Bytes(bytes, `طريقة الدفع: ${data.paymentMethod}\n`, encoder);
      }

      this.appendUtf8Bytes(bytes, "--------------------------------\n", encoder);

      // Left align items
      bytes.push(ESC, 0x61, 0);
      data.items.forEach((item) => {
        const line = `${item.name} x${item.quantity} = ${(item.price * item.quantity).toFixed(2)} ${curr}\n`;
        this.appendUtf8Bytes(bytes, line, encoder);
      });

      bytes.push(ESC, 0x61, 1); // Center align
      this.appendUtf8Bytes(bytes, "--------------------------------\n", encoder);

      // Totals
      this.appendUtf8Bytes(bytes, `المجموع الفرعي: ${data.subtotal.toFixed(2)} ${curr}\n`, encoder);
      if (data.discount && data.discount > 0) {
        this.appendUtf8Bytes(bytes, `الخصم: -${data.discount.toFixed(2)} ${curr}\n`, encoder);
      }
      if (data.serviceFee && data.serviceFee > 0) {
        this.appendUtf8Bytes(
          bytes,
          `خدمة الصالة: +${data.serviceFee.toFixed(2)} ${curr}\n`,
          encoder,
        );
      }
      if (data.deliveryFee && data.deliveryFee > 0) {
        this.appendUtf8Bytes(
          bytes,
          `خدمة التوصيل: +${data.deliveryFee.toFixed(2)} ${curr}\n`,
          encoder,
        );
      }
      if (typeof data.tax === "number" && data.tax > 0) {
        const taxRateLabel = data.taxRate ? ` (${data.taxRate}%)` : "";
        this.appendUtf8Bytes(
          bytes,
          `الضريبة${taxRateLabel}: ${data.tax.toFixed(2)} ${curr}\n`,
          encoder,
        );
      }

      bytes.push(ESC, 0x45, 1); // Bold
      bytes.push(GS, 0x21, 0x01); // Double height
      this.appendUtf8Bytes(bytes, `الإجمالي: ${data.total.toFixed(2)} ${curr}\n`, encoder);
      bytes.push(GS, 0x21, 0x00);
      bytes.push(ESC, 0x45, 0);

      this.appendUtf8Bytes(bytes, "--------------------------------\n", encoder);

      if (data.thankYouMessage) {
        this.appendUtf8Bytes(bytes, `${data.thankYouMessage}\n`, encoder);
      }
      if (data.footerNotes) {
        this.appendUtf8Bytes(bytes, `${data.footerNotes}\n`, encoder);
      }
    } else {
      this.appendUtf8Bytes(bytes, "إيصال مبيعات - طباعة حرارية مباشرة\n", encoder);
    }

    // Feed lines & Cut Paper
    bytes.push(ESC, 0x64, 0x04); // Feed 4 lines
    bytes.push(GS, 0x56, 0x41, 0x03); // Full Cut

    const uint8Array = new Uint8Array(bytes);
    await this.writer.write(uint8Array);
    return true;
  }

  private appendUtf8Bytes(targetArray: number[], str: string, encoder: TextEncoder) {
    const encoded = encoder.encode(str);
    encoded.forEach((b) => targetArray.push(b));
  }
}

export const printerService = new ThermalPrinterService();
