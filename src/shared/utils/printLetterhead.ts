/**
 * Default Official Print Letterhead Engine (BICL BAHGAT Investment Company Limited)
 *
 * Applies the official A4 letterhead image as the default paper background for all printed
 * documents, reports, vouchers, receipts, and contracts across the application.
 *
 * Key guarantees:
 * - Renders via a fixed full-page <img> in @media print so it prints on EVERY page even when
 *   browser "Background graphics" is unchecked.
 * - Reserves top (logo) and bottom (footer) safe zones on EVERY printed page using repeating
 *   <thead> / <tfoot> layout spacers so multi-page content never overlaps the letterhead header/footer.
 * - Caches a data: URI copy lazily so preview iframes, popups, and downloaded HTML reports work
 *   instantaneously and offline.
 */

export const DEFAULT_PRINT_LETTERHEAD_PATH = "/assets/aistudio/default_letterhead.jpg";

let cachedLetterheadDataUrl: string | null = null;
let preloadPromise: Promise<string | null> | null = null;

function escapeAttr(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Resolves the default letterhead image URL (prefers cached base64 data URI when ready,
 * otherwise returns an absolute URL safe for about:blank preview iframes and popups).
 */
export function resolveDefaultLetterheadUrl(
  customPath: string = DEFAULT_PRINT_LETTERHEAD_PATH,
): string {
  if (customPath === DEFAULT_PRINT_LETTERHEAD_PATH && cachedLetterheadDataUrl) {
    return cachedLetterheadDataUrl;
  }
  const trimmed = String(customPath || DEFAULT_PRINT_LETTERHEAD_PATH).trim();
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

/**
 * Lazily fetches and caches the default letterhead image as a base64 data URI.
 * Safe to call repeatedly; silently ignores errors in test/offline environments.
 */
export function preloadDefaultLetterheadDataUrl(): Promise<string | null> {
  if (cachedLetterheadDataUrl) {
    return Promise.resolve(cachedLetterheadDataUrl);
  }
  if (preloadPromise) {
    return preloadPromise;
  }
  if (typeof window === "undefined" || typeof fetch !== "function") {
    return Promise.resolve(null);
  }

  const absoluteUrl = resolveDefaultLetterheadUrl(DEFAULT_PRINT_LETTERHEAD_PATH);
  preloadPromise = fetch(absoluteUrl)
    .then((res) => {
      if (!res.ok) return null;
      return res.blob();
    })
    .then((blob) => {
      if (!blob) return null;
      return new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const result = typeof reader.result === "string" ? reader.result : null;
          if (result && result.startsWith("data:image/")) {
            cachedLetterheadDataUrl = result;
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

  return preloadPromise;
}

export interface ApplyLetterheadOptions {
  enabled?: boolean;
  letterheadUrl?: string;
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

/**
 * Injects the official BICL BAHGAT default letterhead paper into any printable HTML document.
 */
export function applyDefaultLetterheadToHtml(
  htmlContent: string,
  options: ApplyLetterheadOptions = {},
): string {
  const rawHtml = String(htmlContent || "");
  if (!rawHtml.trim()) return rawHtml;

  const enabled = options.enabled !== false;
  const hasNativeLetterhead = /data-erp-letterhead-applied\s*=\s*["']true["']/i.test(rawHtml);

  if (!enabled) {
    if (!hasNativeLetterhead) return rawHtml;
    const disableCss = `<style id="erp-letterhead-disabled-override">
.erp-letterhead-bg, .erp-letterhead-page-img { display: none !important; }
.contract-page { background: #ffffff !important; background-image: none !important; }
</style>`;
    if (/<\/head>/i.test(rawHtml)) {
      return rawHtml.replace(/<\/head>/i, `${disableCss}\n</head>`);
    }
    return `${disableCss}\n${rawHtml}`;
  }

  const letterheadUrl = escapeAttr(
    options.letterheadUrl || resolveDefaultLetterheadUrl(DEFAULT_PRINT_LETTERHEAD_PATH),
  );

  // If the document natively renders per-page letterhead (e.g. 4-page official Rent Agreement),
  // refresh its placeholder/relative src with the resolved (possibly data: URI) URL and return.
  if (hasNativeLetterhead) {
    return rawHtml.replace(
      new RegExp(
        `(${DEFAULT_PRINT_LETTERHEAD_PATH.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`,
        "g",
      ),
      letterheadUrl,
    );
  }

  const isLandscape = /@page\s*\{[^}]*\blandscape\b/i.test(rawHtml);
  const pageWidthMm = isLandscape ? "297mm" : "210mm";
  const pageHeightMm = isLandscape ? "210mm" : "297mm";
  const topSafeMm = isLandscape ? "30mm" : "41mm";
  const bottomSafeMm = isLandscape ? "18mm" : "24mm";
  const sideSafeMm = isLandscape ? "12mm" : "13mm";

  const letterheadStyle = `<style id="erp-default-letterhead-style">
@page {
  size: A4 ${isLandscape ? "landscape" : "portrait"};
  margin: 0 !important;
}
html, body {
  margin: 0 !important;
  padding: 0 !important;
  background: #e2e8f0 !important;
  -webkit-print-color-adjust: exact !important;
  print-color-adjust: exact !important;
}
.erp-letterhead-bg {
  display: none;
}
.erp-letterhead-sheet {
  width: ${pageWidthMm};
  max-width: 100%;
  min-height: ${pageHeightMm};
  margin: 0 auto;
  position: relative;
  background-color: #fffdf6;
  background-image: url("${letterheadUrl}");
  background-repeat: repeat-y;
  background-position: top center;
  background-size: 100% ${pageHeightMm};
  box-shadow: 0 10px 32px rgba(15, 23, 42, 0.16);
}
table.erp-letterhead-frame {
  width: 100% !important;
  border-collapse: collapse !important;
  border: none !important;
  margin: 0 !important;
  padding: 0 !important;
  background: transparent !important;
  table-layout: fixed !important;
}
table.erp-letterhead-frame > thead,
table.erp-letterhead-frame > tbody,
table.erp-letterhead-frame > tfoot,
table.erp-letterhead-frame > thead > tr,
table.erp-letterhead-frame > tbody > tr,
table.erp-letterhead-frame > tfoot > tr {
  border: none !important;
  background: transparent !important;
}
td.erp-lh-spacer-cell,
td.erp-lh-body-cell {
  border: none !important;
  padding: 0 !important;
  margin: 0 !important;
  background: transparent !important;
  vertical-align: top !important;
}
.erp-lh-top-spacer {
  height: ${topSafeMm} !important;
  line-height: 0 !important;
  font-size: 0 !important;
}
.erp-lh-bottom-spacer {
  height: ${bottomSafeMm} !important;
  line-height: 0 !important;
  font-size: 0 !important;
}
.erp-lh-content {
  padding: 0 ${sideSafeMm} !important;
  position: relative !important;
  z-index: 1 !important;
  background: transparent !important;
  box-sizing: border-box !important;
}
.erp-lh-content .half-a4-top-slot {
  height: auto !important;
  min-height: 0 !important;
  padding: 0 !important;
}
.erp-lh-content .voucher-sheet {
  height: auto !important;
  background: rgba(255, 255, 255, 0.9) !important;
}
.erp-lh-content .a4-grid {
  width: 100% !important;
  height: auto !important;
  min-height: 215mm !important;
  padding: 0 !important;
  background: transparent !important;
}
@media print {
  html, body {
    background: transparent !important;
    background-image: none !important;
  }
  .erp-letterhead-bg {
    display: block !important;
    position: fixed !important;
    top: 0 !important;
    left: 0 !important;
    right: 0 !important;
    bottom: 0 !important;
    width: 100vw !important;
    height: 100vh !important;
    z-index: -1 !important;
    pointer-events: none !important;
    overflow: hidden !important;
  }
  .erp-letterhead-bg img {
    width: 100% !important;
    height: 100% !important;
    object-fit: fill !important;
    display: block !important;
  }
  .erp-letterhead-sheet {
    width: 100% !important;
    max-width: none !important;
    min-height: 0 !important;
    margin: 0 !important;
    background: transparent !important;
    background-image: none !important;
    box-shadow: none !important;
  }
}
</style>`;

  const bgMarkup = `<div class="erp-letterhead-bg" aria-hidden="true"><img src="${letterheadUrl}" alt="" /></div>`;
  const wrapperOpen = `<div class="erp-letterhead-sheet"><table class="erp-letterhead-frame"><thead><tr><td class="erp-lh-spacer-cell"><div class="erp-lh-top-spacer"></div></td></tr></thead><tbody><tr><td class="erp-lh-body-cell"><div class="erp-lh-content">`;
  const wrapperClose = `</div></td></tr></tbody><tfoot><tr><td class="erp-lh-spacer-cell"><div class="erp-lh-bottom-spacer"></div></td></tr></tfoot></table></div>`;

  let output = rawHtml;

  // Mark document as letterhead-applied
  if (/<html([^>]*)>/i.test(output)) {
    output = output.replace(/<html([^>]*)>/i, `<html$1 data-erp-letterhead-applied="true">`);
  }

  // Inject CSS at end of <head> so it cleanly overrides page/body margins
  if (/<\/head>/i.test(output)) {
    output = output.replace(/<\/head>/i, `${letterheadStyle}\n</head>`);
  } else {
    output = `${letterheadStyle}\n${output}`;
  }

  // Wrap body contents inside the letterhead sheet + repeating margin table
  const bodyOpenMatch = output.match(/<body[^>]*>/i);
  const bodyCloseIdx = output.toLowerCase().lastIndexOf("</body>");
  if (bodyOpenMatch && bodyOpenMatch.index !== undefined && bodyCloseIdx !== -1) {
    const bodyStart = bodyOpenMatch.index + bodyOpenMatch[0].length;
    const beforeBody = output.slice(0, bodyStart);
    const innerBody = output.slice(bodyStart, bodyCloseIdx);
    const afterBody = output.slice(bodyCloseIdx);
    return `${beforeBody}\n${bgMarkup}\n${wrapperOpen}\n${innerBody}\n${wrapperClose}\n${afterBody}`;
  }

  return `${bgMarkup}\n${wrapperOpen}\n${output}\n${wrapperClose}`;
}
