import { translateToEnglish } from "@/shared/services/translationService";

function escapeHtml(raw: unknown): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export type RestaurantTableLike = {
  id: string;
  number: number;
  name: string | null;
  capacity?: number;
  status: "available" | "occupied" | "reserved" | "cleaning";
  status_updated_at?: number;
};

export const TARGET_RESTAURANT_TABLE_COUNT = 30;

/**
 * Ensures restaurant tables cover numbers 1..30 inclusive while preserving ALL existing tables
 * (IDs, custom names, capacities, statuses, and timestamps).
 */
export function ensureThirtyRestaurantTables<T extends RestaurantTableLike>(
  existingTables: T[],
  targetCount: number = TARGET_RESTAURANT_TABLE_COUNT,
): { tables: T[]; missingTables: T[] } {
  const byNumber = new Map<number, T>();
  const usedIds = new Set<string>();
  const extras: T[] = [];

  for (const tbl of existingTables || []) {
    if (!tbl) continue;
    const num = Number(tbl.number);
    if (tbl.id) usedIds.add(String(tbl.id));
    if (Number.isInteger(num) && num > 0) {
      if (!byNumber.has(num)) {
        byNumber.set(num, { ...tbl, number: num });
      }
    } else {
      extras.push({ ...tbl });
    }
  }

  const missingTables: T[] = [];
  for (let num = 1; num <= targetCount; num++) {
    if (!byNumber.has(num)) {
      let candidateId = `tbl-${num}`;
      if (usedIds.has(candidateId)) {
        candidateId = `tbl-auto-${num}`;
      }
      usedIds.add(candidateId);

      const created = {
        id: candidateId,
        number: num,
        name: `طاولة ${num}`,
        capacity: 4,
        status: "available",
      } as T;

      byNumber.set(num, created);
      missingTables.push(created);
    }
  }

  const sortedNumbered = Array.from(byNumber.values()).sort(
    (a, b) => Number(a.number) - Number(b.number),
  );

  return {
    tables: [...sortedNumbered, ...extras],
    missingTables,
  };
}

export type TableQrCardPrintInput = {
  tableNumber: number;
  tableName?: string | null;
  qrSvgMarkup: string;
  orderUrl: string;
};

/**
 * Builds A4 portrait print HTML laying out 6 table QR cards per page (2 columns x 3 rows).
 * Each card includes: Welcome to Dream Park Juba, QR code SVG, large table number, and Scan to Order.
 */
export function buildAllTablesQrPrintHtml(
  cards: TableQrCardPrintInput[],
  options?: {
    brandTitle?: string;
    ctaText?: string;
    cardsPerPage?: number;
  },
): string {
  const brandTitle = options?.brandTitle || "Welcome to Dream Park Juba";
  const ctaText = options?.ctaText || "Scan to Order";
  const cardsPerPage = Math.max(1, options?.cardsPerPage || 6);

  const sortedCards = [...(cards || [])].sort(
    (a, b) => Number(a.tableNumber) - Number(b.tableNumber),
  );

  const pages: TableQrCardPrintInput[][] = [];
  for (let i = 0; i < sortedCards.length; i += cardsPerPage) {
    pages.push(sortedCards.slice(i, i + cardsPerPage));
  }

  const pagesHtml = pages
    .map((pageCards, pageIndex) => {
      const isLast = pageIndex === pages.length - 1;
      const cardsHtml = pageCards
        .map((card) => {
          const tableNum = Number(card.tableNumber || 0);
          const safeBrand = escapeHtml(brandTitle);
          const safeCta = escapeHtml(ctaText);
          const rawTableName =
            card.tableName && card.tableName.trim()
              ? card.tableName.trim()
              : `Table ${tableNum}`;
          const englishTableName = /[\u0600-\u06FF]/.test(rawTableName)
            ? translateToEnglish(rawTableName)
            : rawTableName;
          const safeName = escapeHtml(englishTableName || `Table ${tableNum}`);
          const safeTableLabel = escapeHtml(`TABLE ${tableNum}`);

          return `
            <div class="qr-card" data-table-number="${tableNum}">
              <div class="welcome-banner">${safeBrand}</div>
              <div class="table-number-badge">
                <span class="table-label">${safeTableLabel}</span>
                <span class="table-num">${tableNum}</span>
                <span class="table-subname">${safeName}</span>
              </div>
              <div class="qr-box">
                ${card.qrSvgMarkup}
              </div>
              <div class="scan-cta">${safeCta}</div>
            </div>
          `;
        })
        .join("");

      return `
        <section class="qr-page ${isLast ? "last-page" : ""}" data-page-index="${pageIndex + 1}">
          ${cardsHtml}
        </section>
      `;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="UTF-8" />
  <title>Dream Park Juba — All Tables QR Codes (${sortedCards.length})</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 8mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: 'Segoe UI', 'Cairo', 'Tajawal', Arial, sans-serif;
    }
    .qr-page {
      width: 194mm;
      height: 281mm;
      margin: 0 auto;
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      grid-template-rows: repeat(3, 1fr);
      gap: 5.5mm;
      page-break-after: always;
      break-after: page;
    }
    .qr-page.last-page {
      page-break-after: auto;
      break-after: auto;
    }
    .qr-card {
      border: 2px solid #0f172a;
      border-radius: 14px;
      padding: 4mm 5mm;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      text-align: center;
      background: #ffffff;
      overflow: hidden;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .welcome-banner {
      width: 100%;
      background: #0f172a;
      color: #ffffff;
      font-size: 11.5pt;
      font-weight: 800;
      letter-spacing: 0.3px;
      padding: 5px 8px;
      border-radius: 8px;
      line-height: 1.25;
    }
    .table-number-badge {
      display: flex;
      flex-direction: column;
      align-items: center;
      line-height: 1.05;
      margin: 2px 0;
    }
    .table-label {
      font-size: 9pt;
      font-weight: 800;
      letter-spacing: 1.5px;
      color: #475569;
      text-transform: uppercase;
    }
    .table-num {
      font-size: 30pt;
      font-weight: 900;
      color: #0f172a;
      font-family: 'Segoe UI', Arial, sans-serif;
      line-height: 1;
      margin-top: 1px;
    }
    .table-subname {
      font-size: 9pt;
      font-weight: 700;
      color: #64748b;
      margin-top: 2px;
    }
    .qr-box {
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 6px;
      border: 1.5px solid #cbd5e1;
      border-radius: 12px;
      background: #ffffff;
    }
    .qr-box svg {
      width: 34mm !important;
      height: 34mm !important;
      display: block;
    }
    .scan-cta {
      width: 100%;
      background: #ecfdf5;
      color: #065f46;
      border: 1.5px solid #10b981;
      border-radius: 8px;
      padding: 4px 10px;
      font-size: 12pt;
      font-weight: 900;
      letter-spacing: 0.4px;
      text-transform: uppercase;
    }
    @media screen {
      body {
        background: #f1f5f9;
        padding: 12px 0;
      }
      .qr-page {
        background: #ffffff;
        padding: 8mm;
        margin-bottom: 16px;
        box-shadow: 0 4px 16px rgba(15, 23, 42, 0.08);
      }
    }
  </style>
</head>
<body>
  ${pagesHtml}
</body>
</html>`;
}
