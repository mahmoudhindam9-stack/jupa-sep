import QRCode from "qrcode";
import type { FinancialReservation, GateScanLogEntry } from "./erpTypes";
import { printRawHtml } from "../utils/printAccountingDocument";

export const DREAM_PARK_FACEBOOK_URL = "https://www.facebook.com/southsudanofficial";
export const DREAM_PARK_LOGO_URL = "/assets/dream-park-juba-logo.jpg";

export interface ReservationPassPayload {
  v: 1;
  id: string;
  no: string;
  code: string;
  name: string;
  start: string;
  end: string;
  lang: "ar" | "en";
  lines: string[];
  stmt?: string;
}

export function getDefaultWelcomeLines(lang: "ar" | "en"): string[] {
  if (lang === "en") {
    return [
      "Welcome to Dream Park Juba!",
      "We are delighted to host you for an unforgettable experience.",
    ];
  }
  return [
    "أهلاً ومرحباً بكم في Dream Park Juba!",
    "يسعدنا استقبالكم ونتمنى لكم أوقاتاً مليئة بالفرح والذكريات الجميلة.",
  ];
}

export function normalizeWelcomeLines(lines?: string[], lang: "ar" | "en" = "ar"): string[] {
  const cleaned = (Array.isArray(lines) ? lines : [])
    .map((line) => String(line || "").trim())
    .filter(Boolean)
    .slice(0, 4);
  return cleaned.length > 0 ? cleaned : getDefaultWelcomeLines(lang);
}

export function generateReservationPassCode(reservationNumber: string): string {
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  const safeNum = String(reservationNumber || `RES-${Date.now().toString().slice(-4)}`)
    .replace(/[^A-Za-z0-9-]/g, "")
    .toUpperCase();
  return `DPJ-${safeNum}-${suffix}`;
}

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 =
    typeof btoa === "function"
      ? btoa(binary)
      : Buffer.from(bytes).toString("base64");
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(encoded: string): string {
  const normalized = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  if (typeof atob === "function") {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  }
  return Buffer.from(padded, "base64").toString("utf8");
}

export function buildReservationPassPayload(res: FinancialReservation): ReservationPassPayload {
  const lang: "ar" | "en" = res.issued_lang === "en" ? "en" : "ar";
  return {
    v: 1,
    id: res.id,
    no: res.reservation_number,
    code: res.qr_pass_code || `DPJ-${res.reservation_number}`,
    name: res.customer_name,
    start: res.start_datetime,
    end: res.end_datetime,
    lang,
    lines: normalizeWelcomeLines(res.welcome_lines, lang),
    stmt: (res.statement || "").trim().slice(0, 140) || undefined,
  };
}

export function encodeReservationPassPayload(payload: ReservationPassPayload): string {
  return toBase64Url(JSON.stringify(payload));
}

export function decodeReservationPassPayload(encoded: string): ReservationPassPayload | null {
  try {
    const json = fromBase64Url(String(encoded || "").trim());
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== "object" || !parsed.no || !parsed.start) {
      return null;
    }
    return {
      v: 1,
      id: String(parsed.id || parsed.no),
      no: String(parsed.no),
      code: String(parsed.code || `DPJ-${parsed.no}`),
      name: String(parsed.name || ""),
      start: String(parsed.start),
      end: String(parsed.end || parsed.start),
      lang: parsed.lang === "en" ? "en" : "ar",
      lines: Array.isArray(parsed.lines)
        ? parsed.lines.map((l: unknown) => String(l || "").trim()).filter(Boolean).slice(0, 4)
        : [],
      stmt: parsed.stmt ? String(parsed.stmt) : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Compact scannable QR token embedded into QR codes for fast gate camera scanning.
 */
export function buildReservationQrTokenFromPayload(payload: ReservationPassPayload): string {
  const compact = {
    v: 1,
    id: payload.id,
    no: payload.no,
    code: payload.code || `DPJ-${payload.no}`,
    name: payload.name,
    start: payload.start,
    end: payload.end,
    lang: payload.lang === "en" ? "en" : "ar",
  };
  return `DPJ1:${toBase64Url(JSON.stringify(compact))}`;
}

export function buildReservationQrToken(res: FinancialReservation): string {
  const lang: "ar" | "en" = res.issued_lang === "en" ? "en" : "ar";
  return buildReservationQrTokenFromPayload({
    v: 1,
    id: res.id,
    no: res.reservation_number,
    code: res.qr_pass_code || `DPJ-${res.reservation_number}`,
    name: res.customer_name,
    start: res.start_datetime,
    end: res.end_datetime,
    lang,
    lines: [],
  });
}

export function buildReservationInviteLink(
  res: FinancialReservation,
  baseOrigin?: string,
): string {
  const origin =
    baseOrigin ||
    (typeof window !== "undefined" ? window.location.origin : "http://127.0.0.1:4173");
  const payload = buildReservationPassPayload(res);
  const token = encodeReservationPassPayload(payload);
  return `${origin.replace(/\/+$/, "")}/invite?p=${encodeURIComponent(token)}`;
}

export function formatPassDateTime(dt: string, lang: "ar" | "en"): string {
  if (!dt) return "—";
  const d = new Date(dt);
  if (Number.isNaN(d.getTime())) return dt;
  return d.toLocaleString(lang === "en" ? "en-US" : "ar-EG", {
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export interface GateValidationResult {
  accepted: boolean;
  reason_code: GateScanLogEntry["reason_code"];
  reason_message: string;
  issued_lang: "ar" | "en";
  reservation?: FinancialReservation;
  payload?: ReservationPassPayload;
  customer_name?: string;
  reservation_number?: string;
  start_datetime?: string;
  end_datetime?: string;
}

/**
 * Validates any scanned QR code / Invite Link / Reservation Code at the Security Gate.
 * All returned messages strictly use the language in which the reservation was issued.
 */
export function validateGatePassScan(
  rawInput: string,
  reservations: FinancialReservation[],
  now: Date = new Date(),
  fallbackLang: "ar" | "en" = "ar",
): GateValidationResult {
  const clean = String(rawInput || "").trim();
  if (!clean) {
    return {
      accepted: false,
      reason_code: "INVALID_CODE",
      issued_lang: fallbackLang,
      reason_message:
        fallbackLang === "en"
          ? "Empty or unreadable QR code."
          : "الباركود فارغ أو غير مقروء.",
    };
  }

  let parsedPayload: ReservationPassPayload | null = null;

  // 1. Compact Gate QR Token (DPJ1:<base64url>)
  if (clean.startsWith("DPJ1:")) {
    parsedPayload = decodeReservationPassPayload(clean.slice(5));
  }
  // 2. Full Shareable Invite URL (?p=<base64url>)
  else if (clean.includes("/invite") && clean.includes("p=")) {
    try {
      const url = new URL(clean.startsWith("http") ? clean : `http://local${clean.startsWith("/") ? "" : "/"}${clean}`);
      const p = url.searchParams.get("p");
      if (p) {
        parsedPayload = decodeReservationPassPayload(p);
      }
    } catch {
      // ignore invalid URL
    }
  }

  // Match against live store reservations (source of truth for updated dates or edits)
  const lowerClean = clean.toLowerCase();
  const matchedReservation = reservations.find((r) => {
    if (parsedPayload) {
      if (r.id === parsedPayload.id) return true;
      if (r.reservation_number.toLowerCase() === parsedPayload.no.toLowerCase()) return true;
      if (r.qr_pass_code && r.qr_pass_code.toLowerCase() === parsedPayload.code.toLowerCase()) return true;
    }
    if (r.reservation_number.toLowerCase() === lowerClean) return true;
    if (r.qr_pass_code && r.qr_pass_code.toLowerCase() === lowerClean) return true;
    if (r.id.toLowerCase() === lowerClean) return true;
    return false;
  });

  if (!matchedReservation && !parsedPayload) {
    return {
      accepted: false,
      reason_code: "INVALID_CODE",
      issued_lang: fallbackLang,
      reason_message:
        fallbackLang === "en"
          ? "Invalid QR code — No matching Dream Park Juba reservation found."
          : "كود غير صالح — لا يوجد حجز مطابق في نظام Dream Park Juba.",
    };
  }

  const effectiveLang: "ar" | "en" =
    matchedReservation?.issued_lang === "en"
      ? "en"
      : matchedReservation?.issued_lang === "ar"
        ? "ar"
        : parsedPayload?.lang === "en"
          ? "en"
          : "ar";

  const startStr = matchedReservation?.start_datetime || parsedPayload?.start || "";
  const endStr = matchedReservation?.end_datetime || parsedPayload?.end || "";
  const customerName = matchedReservation?.customer_name || parsedPayload?.name || "";
  const reservationNumber = matchedReservation?.reservation_number || parsedPayload?.no || "";

  const startDate = new Date(startStr);
  const endDate = new Date(endStr);
  const nowMs = now.getTime();

  // Reject if event has NOT started yet
  if (!Number.isNaN(startDate.getTime()) && nowMs < startDate.getTime()) {
    const startFmt = formatPassDateTime(startStr, effectiveLang);
    return {
      accepted: false,
      reason_code: "NOT_STARTED",
      issued_lang: effectiveLang,
      reservation: matchedReservation,
      payload: parsedPayload || undefined,
      customer_name: customerName,
      reservation_number: reservationNumber,
      start_datetime: startStr,
      end_datetime: endStr,
      reason_message:
        effectiveLang === "en"
          ? `Entry Rejected — Event has not started yet. Scheduled start: ${startFmt}`
          : `تم رفض الدخول — لم يحن موعد الإيفنت بعد. موعد البدء المحدد: ${startFmt}`,
    };
  }

  // Reject if event window has already ended
  if (!Number.isNaN(endDate.getTime()) && nowMs > endDate.getTime()) {
    const endFmt = formatPassDateTime(endStr, effectiveLang);
    return {
      accepted: false,
      reason_code: "EXPIRED",
      issued_lang: effectiveLang,
      reservation: matchedReservation,
      payload: parsedPayload || undefined,
      customer_name: customerName,
      reservation_number: reservationNumber,
      start_datetime: startStr,
      end_datetime: endStr,
      reason_message:
        effectiveLang === "en"
          ? `Entry Rejected — Event reservation has ended at ${endFmt}.`
          : `تم رفض الدخول — انتهى موعد الحجز والإيفنت في ${endFmt}.`,
    };
  }

  return {
    accepted: true,
    reason_code: "VALID",
    issued_lang: effectiveLang,
    reservation: matchedReservation,
    payload: parsedPayload || undefined,
    customer_name: customerName,
    reservation_number: reservationNumber,
    start_datetime: startStr,
    end_datetime: endStr,
    reason_message:
      effectiveLang === "en"
        ? `Entry Approved — Welcome ${customerName} to Dream Park Juba!`
        : `تم قبول الدخول بنجاح — أهلاً بكم ${customerName} في Dream Park Juba!`,
  };
}

const escapeHtml = (value: unknown) =>
  String(value ?? "").replace(/[&<>"]/g, (ch) =>
    ch === "&" ? "&amp;" : ch === "<" ? "&lt;" : ch === ">" ? "&gt;" : "&quot;",
  );

/**
 * Generates an A4 print document divided cleanly into 4 equal pass cards (2x2 grid),
 * rendered strictly in the language the reservation was issued in.
 */
export function buildA4FourPartReservationPassHtml(
  reservation: FinancialReservation,
  qrDataUrl: string,
  options?: { logoUrl?: string },
): string {
  const lang: "ar" | "en" = reservation.issued_lang === "en" ? "en" : "ar";
  const isEn = lang === "en";
  const dir = isEn ? "ltr" : "rtl";
  const welcomeLines = normalizeWelcomeLines(reservation.welcome_lines, lang);
  const startFmt = formatPassDateTime(reservation.start_datetime, lang);
  const endFmt = formatPassDateTime(reservation.end_datetime, lang);
  const passCode = reservation.qr_pass_code || `DPJ-${reservation.reservation_number}`;
  const logoSrc = options?.logoUrl || DREAM_PARK_LOGO_URL;

  const welcomeHtml = welcomeLines
    .map((line, i) =>
      i === 0
        ? `<div class="welcome-primary">${escapeHtml(line)}</div>`
        : `<div class="welcome-sub">${escapeHtml(line)}</div>`,
    )
    .join("");

  const singleCardHtml = `
    <article class="pass-card">
      <div class="card-top">
        <div class="brand-lockup">
          <img src="${escapeHtml(logoSrc)}" alt="Dream Park Juba" class="brand-logo" onerror="this.style.display='none'" />
          <div>
            <div class="brand-name">Dream Park Juba</div>
            <div class="brand-tag">${isEn ? "Official Event & Entry Pass" : "بطاقة دعوة ودخول رسمية"}</div>
          </div>
        </div>
        <div class="res-ref">${escapeHtml(reservation.reservation_number)}</div>
      </div>

      <div class="welcome-box">
        ${welcomeHtml}
      </div>

      <div class="qr-stage">
        <div class="qr-frame">
          <img src="${escapeHtml(qrDataUrl)}" alt="QR Code" class="qr-img" />
        </div>
        <div class="pass-code">${escapeHtml(passCode)}</div>
        <div class="scan-note">${
          isEn
            ? "Present this QR code at the Dream Park Juba Gate"
            : "يرجى إبراز هذا الكود لمسحه عند بوابة دخول Dream Park Juba"
        }</div>
      </div>

      <div class="details-box">
        <div class="detail-row">
          <span class="detail-lbl">${isEn ? "Guest / Booking:" : "الاسم / الحجز:"}</span>
          <span class="detail-val">${escapeHtml(reservation.customer_name)}</span>
        </div>
        <div class="detail-row">
          <span class="detail-lbl">${isEn ? "Starts:" : "بداية الموعد:"}</span>
          <span class="detail-val mono">${escapeHtml(startFmt)}</span>
        </div>
        <div class="detail-row">
          <span class="detail-lbl">${isEn ? "Ends:" : "نهاية الموعد:"}</span>
          <span class="detail-val mono">${escapeHtml(endFmt)}</span>
        </div>
      </div>

      <div class="fb-strip">
        <span class="fb-arrow">${isEn ? "➜" : "⬅"}</span>
        <span>${
          isEn
            ? "Follow & Share your moments:"
            : "تابعونا وشاركوا أجمل لحظاتكم:"
        } <strong>fb.com/southsudanofficial</strong></span>
      </div>
    </article>`;

  return `<!DOCTYPE html>
<html dir="${dir}" lang="${lang}">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(isEn ? `Dream Park Juba Pass - ${reservation.reservation_number}` : `بطاقة حجز Dream Park Juba - ${reservation.reservation_number}`)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 6mm;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 100%;
      height: 100%;
      background: #ffffff;
      color: #0f172a;
      font-family: ${isEn ? "'Plus Jakarta Sans', 'Segoe UI', Arial, sans-serif" : "'Cairo', Tahoma, 'Segoe UI', Arial, sans-serif"};
      direction: ${dir};
    }
    .a4-grid {
      width: 198mm;
      height: 285mm;
      margin: 0 auto;
      display: grid;
      grid-template-columns: 1fr 1fr;
      grid-template-rows: 1fr 1fr;
      gap: 0;
    }
    .quadrant {
      padding: 4.5mm;
      border: 1px dashed #94a3b8;
      display: flex;
      align-items: stretch;
      justify-content: stretch;
      position: relative;
      page-break-inside: avoid;
    }
    .pass-card {
      width: 100%;
      height: 100%;
      border: 2px solid #0f5132;
      border-radius: 10px;
      padding: 4mm 4.5mm;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      background: #ffffff;
    }
    .card-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      border-bottom: 1.5px solid #d4af37;
      padding-bottom: 3mm;
    }
    .brand-lockup {
      display: flex;
      align-items: center;
      gap: 7px;
    }
    .brand-logo {
      width: 38px;
      height: 38px;
      border-radius: 50%;
      object-fit: cover;
      border: 1.5px solid #d4af37;
      background: #fff;
    }
    .brand-name {
      font-size: 13px;
      font-weight: 900;
      color: #064e3b;
      letter-spacing: 0.2px;
    }
    .brand-tag {
      font-size: 9px;
      color: #475569;
      font-weight: 700;
    }
    .res-ref {
      font-family: monospace;
      font-size: 9.5px;
      font-weight: 800;
      color: #064e3b;
      background: #ecfdf5;
      border: 1px solid #a7f3d0;
      padding: 2px 6px;
      border-radius: 5px;
      white-space: nowrap;
    }
    .welcome-box {
      text-align: center;
      padding: 2mm 1.5mm;
      background: #f8fafc;
      border-radius: 6px;
      border: 1px solid #e2e8f0;
    }
    .welcome-primary {
      font-size: 11.5px;
      font-weight: 900;
      color: #0f172a;
      line-height: 1.35;
    }
    .welcome-sub {
      font-size: 9.5px;
      color: #334155;
      margin-top: 2px;
      line-height: 1.35;
    }
    .qr-stage {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 1.5mm 0;
    }
    .qr-frame {
      padding: 5px;
      border: 2px solid #064e3b;
      border-radius: 8px;
      background: #ffffff;
    }
    .qr-img {
      width: 112px;
      height: 112px;
      display: block;
    }
    .pass-code {
      font-family: monospace;
      font-size: 9px;
      font-weight: 800;
      color: #0f172a;
      margin-top: 4px;
      letter-spacing: 0.4px;
    }
    .scan-note {
      font-size: 8.5px;
      color: #475569;
      text-align: center;
      margin-top: 2px;
    }
    .details-box {
      border-top: 1px solid #e2e8f0;
      border-bottom: 1px solid #e2e8f0;
      padding: 2.2mm 0;
      display: flex;
      flex-direction: column;
      gap: 3px;
      font-size: 9.5px;
    }
    .detail-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 6px;
    }
    .detail-lbl {
      color: #64748b;
      font-weight: 700;
      white-space: nowrap;
    }
    .detail-val {
      color: #0f172a;
      font-weight: 800;
      text-align: ${isEn ? "right" : "left"};
    }
    .mono {
      font-family: monospace;
      font-size: 9px;
    }
    .fb-strip {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      background: #eff6ff;
      border: 1px solid #bfdbfe;
      color: #1d4ed8;
      border-radius: 6px;
      padding: 3.5px 6px;
      font-size: 8.5px;
      font-weight: 700;
    }
    .fb-arrow {
      font-size: 11px;
      font-weight: 900;
    }
    @media print {
      body { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
    }
  </style>
</head>
<body>
  <div class="a4-grid">
    <div class="quadrant">${singleCardHtml}</div>
    <div class="quadrant">${singleCardHtml}</div>
    <div class="quadrant">${singleCardHtml}</div>
    <div class="quadrant">${singleCardHtml}</div>
  </div>
</body>
</html>`;
}

export async function printA4FourPartReservationPass(
  reservation: FinancialReservation,
): Promise<boolean> {
  const qrToken = buildReservationQrToken(reservation);
  const qrDataUrl = await QRCode.toDataURL(qrToken, {
    width: 320,
    margin: 1,
    errorCorrectionLevel: "M",
    color: { dark: "#0f172a", light: "#ffffff" },
  });
  const lang: "ar" | "en" = reservation.issued_lang === "en" ? "en" : "ar";
  const html = buildA4FourPartReservationPassHtml(reservation, qrDataUrl);
  return printRawHtml(html, {
    title:
      lang === "en"
        ? `Dream Park Juba A4 4-Part Pass (${reservation.reservation_number})`
        : `طباعة بطاقات الحجز A4 (4 أجزاء) - ${reservation.reservation_number}`,
    forceLang: lang,
  });
}
