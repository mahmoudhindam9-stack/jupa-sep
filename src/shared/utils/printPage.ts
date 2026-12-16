import { printRawHtml } from "./printAccountingDocument";
import { translator } from "../services/translationService";

export function printCurrentPage(customTitle?: string) {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const isEn = translator.getLanguage() === "en";
  const dir = isEn ? "ltr" : "rtl";

  // Locate the most specific printable area currently visible on screen
  const targetEl =
    (document.querySelector('[role="dialog"] .printable-area') as HTMLElement) ||
    (document.querySelector(".printable-area") as HTMLElement) ||
    (document.getElementById("invoice") as HTMLElement) ||
    (document.getElementById("print-qr-area") as HTMLElement) ||
    (document.querySelector('[role="dialog"]') as HTMLElement) ||
    (document.querySelector("main") as HTMLElement) ||
    document.body;

  const clone = targetEl.cloneNode(true) as HTMLElement;
  // Remove scripts, overlays, non-printable buttons, and hidden elements
  clone
    .querySelectorAll(
      "script, #erp-print-preview-overlay, .no-print, .print\\:hidden, nav, aside, input[type='file']",
    )
    .forEach((el) => el.remove());

  // Also remove action buttons unless they are explicitly marked print-visible
  clone.querySelectorAll("button:not(.print-visible)").forEach((el) => el.remove());

  const headStyles = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'))
    .map((el) => el.outerHTML)
    .join("\n");

  const rawTitle = customTitle || document.title || (isEn ? "System Document Print" : "طباعة مستند النظام");
  const docTitle = isEn ? translator.t(rawTitle, "en") : rawTitle;

  const htmlContent = `<!DOCTYPE html>
<html dir="${dir}" lang="${isEn ? "en" : "ar"}">
<head>
  <meta charset="utf-8" />
  <title>${docTitle}</title>
  ${headStyles}
  <style>
    @page { size: A4; margin: 10mm; }
    html, body {
      background: #ffffff !important;
      color: #000000 !important;
      font-family: ${isEn ? "'Inter', 'Segoe UI', Arial, sans-serif" : "'Cairo', 'Tajawal', 'Segoe UI', Tahoma, sans-serif"} !important;
      direction: ${dir};
      margin: 0;
      padding: 0;
      height: auto !important;
      overflow: visible !important;
      filter: grayscale(100%) contrast(1.06);
    }
    .no-print, .print\\:hidden { display: none !important; }
    .erp-printed-body table { width: 100% !important; border-collapse: collapse !important; }
    .erp-printed-body th, .erp-printed-body td { border: 1px solid #000000 !important; padding: 6px 8px !important; color: #000000 !important; }
    .erp-printed-body th { background: #eeeeee !important; font-weight: 800 !important; }
  </style>
</head>
<body>
  <div class="erp-printed-body">${clone.innerHTML}</div>
</body>
</html>`;

  printRawHtml(htmlContent);
}

