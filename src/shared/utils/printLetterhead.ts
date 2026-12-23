/**
 * Default Official Print Letterhead Engine (BICL BAHGAT Investment Company Limited)
 *
 * Uses exact cropped header (BICL BAHGAT logo) and footer (Plot 64 Hai Malakal gold bar)
 * image strips so every printed page has:
 * - Clean, crisp header at the top and gold footer at the bottom on EVERY printed page
 * - Pure uninterrupted paper body in the middle (never repeating footer/logo through tables)
 * - Safe responsive widths so vouchers, cashier receipts, landscape reports, and contracts
 *   never clip horizontally or break pagination.
 */

export const DEFAULT_PRINT_LETTERHEAD_PATH = "/assets/aistudio/default_letterhead.jpg";
export const DEFAULT_LETTERHEAD_HEADER_PATH = "/assets/aistudio/letterhead_header.jpg";
export const DEFAULT_LETTERHEAD_FOOTER_PATH = "/assets/aistudio/letterhead_footer.jpg";

const dataUrlCache: Record<string, string | undefined> = {};
const preloadPromises: Record<string, Promise<string | null> | undefined> = {};

function escapeAttr(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Resolves a letterhead asset URL (prefers cached base64 data URI when ready,
 * otherwise returns an absolute URL safe for about:blank preview iframes and popups).
 */
export function resolveDefaultLetterheadUrl(
  customPath: string = DEFAULT_PRINT_LETTERHEAD_PATH,
): string {
  const trimmed = String(customPath || DEFAULT_PRINT_LETTERHEAD_PATH).trim();
  if (dataUrlCache[trimmed]) {
    return dataUrlCache[trimmed];
  }
  if (/^(data:|https?:|file:|blob:)/i.test(trimmed)) {
    return trimmed;
  }
  if (typeof window !== "undefined" && window.location) {
    try {
      if (window.location.origin && window.location.origin !== "null") {
        return new URL(trimmed, `${window.location.origin}/`).href;
      }
      if (window.location.href && !window.location.href.startsWith("about:")) {
        return new URL(trimmed.replace(/^\//, ""), window.location.href).href;
      }
    } catch {
      // Fallback to raw path
    }
  }
  return trimmed;
}

function preloadAssetAsDataUrl(assetPath: string): Promise<string | null> {
  if (dataUrlCache[assetPath]) return Promise.resolve(dataUrlCache[assetPath]);
  if (preloadPromises[assetPath]) return preloadPromises[assetPath];
  if (typeof window === "undefined" || typeof fetch !== "function") {
    return Promise.resolve(null);
  }

  const absoluteUrl = resolveDefaultLetterheadUrl(assetPath);
  preloadPromises[assetPath] = fetch(absoluteUrl)
    .then((res) => (res.ok ? res.blob() : null))
    .then((blob) => {
      if (!blob) return null;
      return new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const result = typeof reader.result === "string" ? reader.result : null;
          if (result && result.startsWith("data:image/")) {
            dataUrlCache[assetPath] = result;
            resolve(result);
          } else {
            resolve(null);
          }
        };
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    })
    .catch(() => null);

  return preloadPromises[assetPath];
}

/**
 * Lazily fetches and caches the default letterhead assets as base64 data URIs.
 */
export function preloadDefaultLetterheadDataUrl(): Promise<string | null> {
  void preloadAssetAsDataUrl(DEFAULT_LETTERHEAD_HEADER_PATH);
  void preloadAssetAsDataUrl(DEFAULT_LETTERHEAD_FOOTER_PATH);
  return preloadAssetAsDataUrl(DEFAULT_PRINT_LETTERHEAD_PATH);
}

export interface ApplyLetterheadOptions {
  enabled?: boolean;
  /** When false, preserves full colors (e.g. Premium Color contract printing). Defaults to true (B&W). */
  monochrome?: boolean;
  letterheadUrl?: string;
  headerUrl?: string;
  footerUrl?: string;
}

/**
 * Waits until all <img> elements in a target print document have finished loading (or until timeout).
 */
export function waitForDocumentImages(
  doc: Document | null | undefined,
  maxWaitMs = 900,
): Promise<void> {
  if (!doc) return Promise.resolve();
  const imgs = Array.from(doc.querySelectorAll("img"));
  const pending = imgs.filter((img) => !img.complete || img.naturalWidth === 0);
  if (pending.length === 0) return Promise.resolve();

  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const timer = globalThis.setTimeout(finish, maxWaitMs);
    let remaining = pending.length;
    const onOneDone = () => {
      remaining -= 1;
      if (remaining <= 0) {
        globalThis.clearTimeout(timer);
        finish();
      }
    };
    pending.forEach((img) => {
      img.addEventListener("load", onOneDone, { once: true });
      img.addEventListener("error", onOneDone, { once: true });
    });
  });
}

export function isContractDocumentHtml(htmlContent: string): boolean {
  const raw = String(htmlContent || "");
  if (!raw.trim()) return false;
  if (/data-erp-contract\s*=\s*["']true["']/i.test(raw)) return true;
  return (
    /class\s*=\s*["'][^"']*\bcontract-page\b/i.test(raw) &&
    /RENT AGREEMENT OF SHOP/i.test(raw)
  );
}

/**
 * Enforces pure Black & White printing (monochrome ink/borders on white paper + grayscale images)
 * across reports, vouchers, cashier receipts, and contracts.
 */
export function applyMonochromePrintStyleToHtml(htmlContent: string): string {
  const rawHtml = String(htmlContent || "");
  if (!rawHtml.trim() || /id\s*=\s*["']erp-monochrome-print-style["']/i.test(rawHtml)) {
    return rawHtml;
  }

  const monochromeStyle = `<style id="erp-monochrome-print-style">
html {
  filter: grayscale(100%) contrast(1.06) !important;
  background: #ffffff !important;
  -webkit-print-color-adjust: exact !important;
  print-color-adjust: exact !important;
}
body {
  background: #ffffff !important;
  color: #000000 !important;
}
html:not([data-erp-contract="true"]) * {
  color: #000000 !important;
  border-color: #000000 !important;
  box-shadow: none !important;
  text-shadow: none !important;
}
html:not([data-erp-contract="true"]) th {
  background: #eeeeee !important;
  color: #000000 !important;
  border-color: #000000 !important;
}
html:not([data-erp-contract="true"]) .card,
html:not([data-erp-contract="true"]) .meta-grid,
html:not([data-erp-contract="true"]) .info-grid,
html:not([data-erp-contract="true"]) .info-bar,
html:not([data-erp-contract="true"]) .kpi-card,
html:not([data-erp-contract="true"]) .total,
html:not([data-erp-contract="true"]) .tot-card,
html:not([data-erp-contract="true"]) .total-box,
html:not([data-erp-contract="true"]) .amount-banner,
html:not([data-erp-contract="true"]) .amount-bar,
html:not([data-erp-contract="true"]) .summary-card,
html:not([data-erp-contract="true"]) .summary-section,
html:not([data-erp-contract="true"]) .instructions-banner,
html:not([data-erp-contract="true"]) .outcome-box,
html:not([data-erp-contract="true"]) .currencies-bar,
html:not([data-erp-contract="true"]) .type-badge,
html:not([data-erp-contract="true"]) .badge,
html:not([data-erp-contract="true"]) .receipt-badge,
html:not([data-erp-contract="true"]) .low-badge,
html:not([data-erp-contract="true"]) .doc-subtitle,
html:not([data-erp-contract="true"]) .fb-strip {
  background: #ffffff !important;
  color: #000000 !important;
  border-color: #000000 !important;
}
html:not([data-erp-contract="true"]) tr:nth-child(even),
html:not([data-erp-contract="true"]) tr:nth-child(even) td {
  background: #fafafa !important;
}
html:not([data-erp-contract="true"]) img,
html:not([data-erp-contract="true"]) svg {
  filter: grayscale(100%) contrast(1.1) !important;
}
@media print {
  html, body {
    filter: grayscale(100%) contrast(1.06) !important;
    background: #ffffff !important;
  }
}
</style>`;

  if (/<\/head>/i.test(rawHtml)) {
    return rawHtml.replace(/<\/head>/i, `${monochromeStyle}\n</head>`);
  }
  return `${monochromeStyle}\n${rawHtml}`;
}

/**
 * Injects the official BICL BAHGAT default letterhead paper ONLY on contract documents
 * (unless explicitly enabled/disabled via options) and applies Black & White print styling everywhere.
 */
export function applyDefaultLetterheadToHtml(
  htmlContent: string,
  options: ApplyLetterheadOptions = {},
): string {
  const rawHtml = String(htmlContent || "");
  if (!rawHtml.trim()) return rawHtml;

  const isContract = isContractDocumentHtml(rawHtml);
  const enabled = options.enabled !== undefined ? options.enabled : isContract;
  const monochrome = options.monochrome !== undefined ? options.monochrome : true;
  const hasNativeLetterhead = /data-erp-letterhead-applied\s*=\s*["']true["']/i.test(rawHtml);

  const setColorModeAttr = (html: string): string => {
    const modeValue = monochrome ? "bw" : "color";
    if (/data-erp-color-mode\s*=\s*["'][^"']*["']/i.test(html)) {
      return html.replace(
        /data-erp-color-mode\s*=\s*["'][^"']*["']/i,
        `data-erp-color-mode="${modeValue}"`,
      );
    }
    if (/<html([^>]*)>/i.test(html)) {
      return html.replace(/<html([^>]*)>/i, `<html$1 data-erp-color-mode="${modeValue}">`);
    }
    return html;
  };

  const finalizeColorMode = (html: string): string => {
    const withAttr = setColorModeAttr(html);
    return monochrome ? applyMonochromePrintStyleToHtml(withAttr) : withAttr;
  };

  if (!enabled) {
    let output = rawHtml;
    if (hasNativeLetterhead || /erp-lh-|erp-letterhead-/i.test(rawHtml)) {
      const disableCss = `<style id="erp-letterhead-disabled-override">
.erp-letterhead-bg, .erp-letterhead-page-img, .erp-letterhead-footer-img, .erp-lh-print-header, .erp-lh-print-footer, .erp-lh-screen-header, .erp-lh-screen-footer { display: none !important; }
.contract-page { background: #ffffff !important; background-image: none !important; }
</style>`;
      output = /<\/head>/i.test(output)
        ? output.replace(/<\/head>/i, `${disableCss}\n</head>`)
        : `${disableCss}\n${output}`;
    }
    return finalizeColorMode(output);
  }

  const fullPageUrl = escapeAttr(
    options.letterheadUrl || resolveDefaultLetterheadUrl(DEFAULT_PRINT_LETTERHEAD_PATH),
  );
  const headerUrl = escapeAttr(
    options.headerUrl || resolveDefaultLetterheadUrl(DEFAULT_LETTERHEAD_HEADER_PATH),
  );
  const footerUrl = escapeAttr(
    options.footerUrl || resolveDefaultLetterheadUrl(DEFAULT_LETTERHEAD_FOOTER_PATH),
  );

  // If the document natively renders per-page letterhead (e.g. 4-page official Rent Agreement),
  // refresh its relative src URLs with resolved (possibly data: URI) URLs and apply color mode.
  if (hasNativeLetterhead) {
    const refreshed = rawHtml
      .replace(
        new RegExp(
          `(${DEFAULT_PRINT_LETTERHEAD_PATH.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`,
          "g",
        ),
        fullPageUrl,
      )
      .replace(
        new RegExp(
          `(${DEFAULT_LETTERHEAD_HEADER_PATH.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`,
          "g",
        ),
        headerUrl,
      )
      .replace(
        new RegExp(
          `(${DEFAULT_LETTERHEAD_FOOTER_PATH.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`,
          "g",
        ),
        footerUrl,
      );
    return finalizeColorMode(refreshed);
  }

  const isLandscape = /@page\s*\{[^}]*\blandscape\b/i.test(rawHtml);
  const pageWidthMm = isLandscape ? "297mm" : "210mm";
  const pageMinHeightMm = isLandscape ? "210mm" : "297mm";
  const printHeaderHeightMm = isLandscape ? "24mm" : "33mm";
  const printFooterHeightMm = isLandscape ? "17mm" : "25mm";
  const printTopSpacerMm = isLandscape ? "26mm" : "35.5mm";
  const printBottomSpacerMm = isLandscape ? "19mm" : "27mm";
  const sidePadMm = isLandscape ? "10mm" : "11mm";

  const letterheadStyle = `<style id="erp-default-letterhead-style">
@page {
  size: A4 ${isLandscape ? "landscape" : "portrait"};
  margin: 0 !important;
}
html {
  margin: 0 !important;
  padding: 0 !important;
  width: 100% !important;
  background: #e2e8f0 !important;
  -webkit-print-color-adjust: exact !important;
  print-color-adjust: exact !important;
}
body {
  margin: 0 !important;
  padding: 12px 0 !important;
  width: 100% !important;
  min-height: 100vh !important;
  background: #e2e8f0 !important;
  -webkit-print-color-adjust: exact !important;
  print-color-adjust: exact !important;
}
.erp-lh-print-header,
.erp-lh-print-footer {
  display: none;
}
.erp-letterhead-sheet {
  width: ${pageWidthMm};
  max-width: calc(100% - 16px);
  min-height: ${pageMinHeightMm};
  margin: 0 auto !important;
  background: #fffef9 !important;
  box-shadow: 0 10px 32px rgba(15, 23, 42, 0.16);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  overflow: hidden;
  box-sizing: border-box;
}
.erp-lh-screen-header,
.erp-lh-screen-footer {
  width: 100%;
  flex-shrink: 0;
  line-height: 0;
  background: #fffef9;
}
.erp-lh-screen-header img {
  width: 100%;
  height: auto;
  max-height: ${isLandscape ? "30mm" : "40mm"};
  object-fit: cover;
  object-position: top right;
  display: block;
}
.erp-lh-screen-footer img {
  width: 100%;
  height: auto;
  max-height: ${isLandscape ? "18mm" : "23mm"};
  object-fit: cover;
  object-position: bottom left;
  display: block;
}
body table.erp-letterhead-frame {
  width: 100% !important;
  border-collapse: collapse !important;
  border: 0 !important;
  margin: 0 !important;
  padding: 0 !important;
  background: transparent !important;
  table-layout: auto !important;
  flex: 1 0 auto;
}
body table.erp-letterhead-frame > thead,
body table.erp-letterhead-frame > tbody,
body table.erp-letterhead-frame > tfoot,
body table.erp-letterhead-frame > thead > tr,
body table.erp-letterhead-frame > tbody > tr,
body table.erp-letterhead-frame > tfoot > tr {
  border: 0 !important;
  background: transparent !important;
}
body table.erp-letterhead-frame > thead > tr > td.erp-lh-spacer-cell,
body table.erp-letterhead-frame > tfoot > tr > td.erp-lh-spacer-cell,
body table.erp-letterhead-frame > tbody > tr > td.erp-lh-body-cell {
  border: 0 !important;
  padding: 0 !important;
  margin: 0 !important;
  background: transparent !important;
  vertical-align: top !important;
}
/* On screen preview, header and footer are normal flow blocks so spacers stay 0 */
.erp-lh-top-spacer,
.erp-lh-bottom-spacer {
  height: 0 !important;
  line-height: 0 !important;
  font-size: 0 !important;
}
.erp-lh-content {
  padding: 4mm ${sidePadMm} 6mm ${sidePadMm} !important;
  width: 100% !important;
  max-width: 100% !important;
  box-sizing: border-box !important;
  background: transparent !important;
}
/* Ensure Half-A4 vouchers, receipts, and fixed-width sheets never overflow right or clip */
.erp-lh-content .half-a4-top-slot {
  width: 100% !important;
  max-width: 100% !important;
  height: auto !important;
  max-height: none !important;
  min-height: 0 !important;
  padding: 0 !important;
  margin: 0 !important;
  overflow: visible !important;
}
.erp-lh-content .voucher-sheet,
.erp-lh-content .receipt-sheet {
  width: 100% !important;
  max-width: 100% !important;
  height: auto !important;
  max-height: none !important;
  background: #ffffff !important;
}
.erp-lh-content .a4-grid {
  width: 100% !important;
  max-width: 100% !important;
  height: auto !important;
  min-height: 210mm !important;
  padding: 0 !important;
  background: transparent !important;
}
.erp-lh-content img {
  max-width: 100%;
}
@media print {
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    width: 100% !important;
    min-height: 0 !important;
    background: #fffef9 !important;
    background-image: none !important;
  }
  .erp-lh-screen-header,
  .erp-lh-screen-footer {
    display: none !important;
  }
  .erp-lh-print-header {
    display: block !important;
    position: fixed !important;
    top: 0 !important;
    left: 0 !important;
    right: 0 !important;
    width: 100% !important;
    height: ${printHeaderHeightMm} !important;
    z-index: 9999 !important;
    pointer-events: none !important;
    background: #fffef9 !important;
    overflow: hidden !important;
  }
  .erp-lh-print-header img {
    width: 100% !important;
    height: 100% !important;
    object-fit: cover !important;
    object-position: top right !important;
    display: block !important;
  }
  .erp-lh-print-footer {
    display: block !important;
    position: fixed !important;
    bottom: 0 !important;
    left: 0 !important;
    right: 0 !important;
    width: 100% !important;
    height: ${printFooterHeightMm} !important;
    z-index: 9999 !important;
    pointer-events: none !important;
    background: #fffef9 !important;
    overflow: hidden !important;
  }
  .erp-lh-print-footer img {
    width: 100% !important;
    height: 100% !important;
    object-fit: contain !important;
    object-position: bottom center !important;
    display: block !important;
  }
  .erp-letterhead-sheet {
    display: block !important;
    width: 100% !important;
    max-width: none !important;
    min-height: 0 !important;
    margin: 0 !important;
    background: transparent !important;
    box-shadow: none !important;
    overflow: visible !important;
  }
  .erp-lh-top-spacer {
    height: ${printTopSpacerMm} !important;
  }
  .erp-lh-bottom-spacer {
    height: ${printBottomSpacerMm} !important;
  }
  .erp-lh-content {
    padding: 0 ${sidePadMm} !important;
  }
}
</style>`;

  const fixedPrintMarkup =
    `<div class="erp-lh-print-header" aria-hidden="true"><img src="${headerUrl}" alt="" /></div>` +
    `<div class="erp-lh-print-footer" aria-hidden="true"><img src="${footerUrl}" alt="" /></div>`;
  const sheetOpen =
    `<div class="erp-letterhead-sheet">` +
    `<div class="erp-lh-screen-header" aria-hidden="true"><img src="${headerUrl}" alt="" /></div>` +
    `<table class="erp-letterhead-frame"><thead><tr><td class="erp-lh-spacer-cell"><div class="erp-lh-top-spacer"></div></td></tr></thead><tbody><tr><td class="erp-lh-body-cell"><div class="erp-lh-content">`;
  const sheetClose =
    `</div></td></tr></tbody><tfoot><tr><td class="erp-lh-spacer-cell"><div class="erp-lh-bottom-spacer"></div></td></tr></tfoot></table>` +
    `<div class="erp-lh-screen-footer" aria-hidden="true"><img src="${footerUrl}" alt="" /></div>` +
    `</div>`;

  let output = rawHtml;

  if (/<html([^>]*)>/i.test(output)) {
    output = output.replace(/<html([^>]*)>/i, `<html$1 data-erp-letterhead-applied="true">`);
  }

  if (/<\/head>/i.test(output)) {
    output = output.replace(/<\/head>/i, `${letterheadStyle}\n</head>`);
  } else {
    output = `${letterheadStyle}\n${output}`;
  }

  const bodyOpenMatch = output.match(/<body[^>]*>/i);
  const bodyCloseIdx = output.toLowerCase().lastIndexOf("</body>");
  if (bodyOpenMatch && bodyOpenMatch.index !== undefined && bodyCloseIdx !== -1) {
    const bodyStart = bodyOpenMatch.index + bodyOpenMatch[0].length;
    const beforeBody = output.slice(0, bodyStart);
    const innerBody = output.slice(bodyStart, bodyCloseIdx);
    const afterBody = output.slice(bodyCloseIdx);
    return finalizeColorMode(
      `${beforeBody}\n${fixedPrintMarkup}\n${sheetOpen}\n${innerBody}\n${sheetClose}\n${afterBody}`,
    );
  }

  return finalizeColorMode(`${fixedPrintMarkup}\n${sheetOpen}\n${output}\n${sheetClose}`);
}
