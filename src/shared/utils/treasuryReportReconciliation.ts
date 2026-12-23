import type { JournalEntry, Treasury, TreasuryTransaction, Voucher } from "@/shared/services/erpStore";

export const isTreasuryTxIncoming = (type?: string): boolean =>
  type === "deposit" || type === "sales" || type === "transfer_in";

export const HISTORICAL_REFERENCE_IMPORT_BATCHES = new Set<string>([
  "ssp-treasury-2026-hisham-v1",
  "usd-treasury-2026-hisham-v1",
]);

/**
 * Identifies read-only historical reference spreadsheet rows (SSP/USD 2026 logs)
 * that exist solely for search/history and MUST NEVER affect live treasury balances
 * or flood the incremental sync outbox.
 */
export function isHistoricalReferenceTreasuryTx(tx: any): boolean {
  if (!tx || typeof tx !== "object") return false;
  if (tx.is_historical_reference === true || tx.affects_balance === false) return true;
  const batch = typeof tx.import_batch === "string" ? tx.import_batch.trim() : "";
  return Boolean(batch && HISTORICAL_REFERENCE_IMPORT_BATCHES.has(batch));
}

export interface CombineTreasuryTransactionsOptions {
  baseTransactions: TreasuryTransaction[];
  journalEntries: JournalEntry[];
  treasuries: Treasury[];
  vouchers?: Voucher[];
  fallbackBranchId?: string;
}

/**
 * Combines direct treasuryTransactions with direct GL journal entries touching a treasury's account_code,
 * deduplicating vouchers and treasury postings whose journal reference differs from related_entity_id.
 */
export function combineTreasuryTransactionsWithJournals(
  options: CombineTreasuryTransactionsOptions,
): TreasuryTransaction[] {
  const {
    baseTransactions,
    journalEntries,
    treasuries,
    vouchers = [],
    fallbackBranchId = "branch-1",
  } = options;

  const existingRefs = new Set<string>();
  const addRef = (val?: unknown) => {
    const s = String(val || "").trim();
    if (s) existingRefs.add(s);
  };

  baseTransactions.forEach((tx) => {
    addRef(tx.id);
    addRef(tx.related_entity_id);
    addRef((tx as any).journal_reference);
    addRef((tx as any).journal_entry_id);
  });

  // Link vouchers (whose treasuryTransaction has related_entity_id = voucher.id,
  // while journalEntry has reference = voucher.journal_reference and id = voucher.journal_entry_id)
  const revertedVoucherRefs: string[] = [];
  vouchers.forEach((v) => {
    const keys = [
      v.id,
      v.reference_number,
      v.journal_reference,
      v.journal_entry_id,
      (v as any).reversal_journal_reference,
      (v as any).reversal_journal_entry_id,
    ];
    const hasLink = keys.some((k) => {
      const s = String(k || "").trim();
      return Boolean(s && existingRefs.has(s));
    });
    if (hasLink) {
      keys.forEach(addRef);
      if (v.reverted || v.deleted) {
        if (v.journal_reference) addRef(`REV-${v.journal_reference}`);
        if (v.reference_number) {
          addRef(`REV-${v.reference_number}`);
          revertedVoucherRefs.push(String(v.reference_number).trim());
        }
      }
    }
  });

  const treasuryByAccountCode = new Map<string, Treasury>();
  treasuries.forEach((tr) => {
    if (tr.deleted) return;
    const code = String(tr.account_code || (tr.id === "tr-1" ? "13010130" : "")).trim();
    if (code) treasuryByAccountCode.set(code, tr);
  });

  const syntheticFromJournals: TreasuryTransaction[] = [];
  journalEntries.forEach((entry) => {
    const refStr = String(entry.reference || "").trim();
    const idStr = String(entry.id || "").trim();
    if ((refStr && existingRefs.has(refStr)) || (idStr && existingRefs.has(idStr))) {
      return;
    }
    const descStr = String(entry.description || "");
    if (
      revertedVoucherRefs.length > 0 &&
      descStr.startsWith("قيد عكسي تسوية لإلغاء سند #") &&
      revertedVoucherRefs.some((vr) => descStr.includes(`#${vr}`))
    ) {
      return;
    }

    const ref = refStr || idStr;
    (entry.lines || []).forEach((line, lIdx) => {
      const accCode = String(line.account_code || "").trim();
      const matchedTr = treasuryByAccountCode.get(accCode);
      if (!matchedTr) return;

      const dr = Number(line.debit || 0);
      const cr = Number(line.credit || 0);
      if (dr <= 0 && cr <= 0) return;

      const synId = `gl-${idStr || ref}-${lIdx}`;
      if (existingRefs.has(synId)) return;

      syntheticFromJournals.push({
        id: synId,
        branch_id: matchedTr.branch_id || fallbackBranchId,
        treasury_id: matchedTr.id,
        type: dr > 0 ? "deposit" : "withdrawal",
        amount: dr > 0 ? dr : cr,
        currency: line.currency || entry.currency || matchedTr.currency || "EGP",
        exchange_rate:
          line.rate && Number(line.rate) > 0 ? Number(line.rate) : undefined,
        payment_method: "cash",
        note: line.description || entry.description || "قيد يومية مباشر على حساب الخزينة",
        related_entity_id: ref || idStr,
        created_at: entry.date ? `${entry.date}T12:00:00` : new Date().toISOString(),
        date: entry.date ? `${entry.date}T12:00:00` : undefined,
      } as any);
    });
  });

  return [...baseTransactions, ...syntheticFromJournals];
}

export interface AnchoredTreasuryPeriodSummary {
  treasury: Treasury;
  id: string;
  name_ar: string;
  account_code: string;
  type: Treasury["type"];
  typeLabel: string;
  currency: string;
  responsible_employee: string;
  is_open: boolean;
  rawOpeningBalance: number;
  prePeriodNet: number;
  openingBalance: number;
  totalInflow: number;
  totalOutflow: number;
  netMovement: number;
  closingBalance: number;
  currentLiveBalance: number;
  ledgerClosingAtPeriodEnd: number;
  reconciliationDiff: number;
  isReconciled: boolean;
  postPeriodNet: number;
  txCount: number;
}

/**
 * Computes a truthful, non-tampering treasury period summary directly from:
 *   openingBalance = tr.opening_balance + prePeriodNet (movements before startLimitMs)
 *   closingBalance = openingBalance + (totalInflow - totalOutflow)
 *
 * Also compares `closingBalance` against the GL-calculated live balance (`tr.balance - postPeriodNet`)
 * and exposes `reconciliationDiff` explicitly instead of masking discrepancies inside a fake opening balance.
 */
export function computeAnchoredTreasuryPeriodSummary(params: {
  treasury: Treasury;
  allTransactions: TreasuryTransaction[];
  startLimitMs: number | null;
  endLimitMs: number | null;
  convertAmount?: (
    amount: number,
    fromCurrency: string,
    toCurrency: string,
    customFromRate?: number,
  ) => number;
}): AnchoredTreasuryPeriodSummary {
  const { treasury: tr, allTransactions, startLimitMs, endLimitMs, convertAmount } = params;
  const targetCurr = String(tr.currency || "EGP").toUpperCase().trim() || "EGP";
  const reportingCurr = targetCurr === "MULTI" ? "USD" : targetCurr;

  let prePeriodNet = 0;
  let periodIn = 0;
  let periodOut = 0;
  let postPeriodNet = 0;
  let periodTxCount = 0;

  for (const tx of allTransactions) {
    if (tx.treasury_id !== tr.id) continue;
    if (isHistoricalReferenceTreasuryTx(tx)) continue;
    const rawDateStr = tx.date || tx.created_at || "";
    const parsedMs = rawDateStr ? new Date(rawDateStr).getTime() : 0;
    const txMs = Number.isFinite(parsedMs) ? parsedMs : 0;
    const rawAmt = Number(tx.amount || 0);
    const txCurr = String(tx.currency || reportingCurr).toUpperCase().trim() || reportingCurr;
    const txRate =
      (tx as any).exchange_rate && Number((tx as any).exchange_rate) > 0
        ? Number((tx as any).exchange_rate)
        : undefined;
    const amt =
      convertAmount && txCurr !== reportingCurr
        ? convertAmount(rawAmt, txCurr, reportingCurr, txRate)
        : rawAmt;
    const isInc = isTreasuryTxIncoming(tx.type);
    const signed = isInc ? amt : -amt;

    if (endLimitMs !== null && txMs > 0 && txMs > endLimitMs) {
      postPeriodNet += signed;
      continue;
    }
    if (startLimitMs !== null && txMs > 0 && txMs < startLimitMs) {
      prePeriodNet += signed;
      continue;
    }

    periodTxCount += 1;
    if (isInc) periodIn += amt;
    else periodOut += amt;
  }

  const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  const rawOpeningBalance = round2(Number(tr.opening_balance ?? 0));
  const roundedPrePeriodNet = round2(prePeriodNet);
  const roundedPostPeriodNet = round2(postPeriodNet);
  const openingBalance = round2(rawOpeningBalance + roundedPrePeriodNet);
  const periodNet = round2(periodIn - periodOut);
  const closingBalance = round2(openingBalance + periodNet);
  const liveBal = round2(Number(tr.balance ?? 0));
  const ledgerClosingAtPeriodEnd = round2(liveBal - roundedPostPeriodNet);
  const reconciliationDiff = round2(ledgerClosingAtPeriodEnd - closingBalance);

  return {
    treasury: tr,
    id: tr.id,
    name_ar: tr.name_ar,
    account_code: tr.account_code || (tr.id === "tr-1" ? "13010130" : "13010100"),
    type: tr.type,
    typeLabel: tr.type === "bank" ? "حساب بنكي" : "خزينة نقدية",
    currency: tr.currency || "EGP",
    responsible_employee: tr.responsible_employee || "غير محدد",
    is_open: Boolean(tr.is_open),
    rawOpeningBalance,
    prePeriodNet: roundedPrePeriodNet,
    openingBalance,
    totalInflow: round2(periodIn),
    totalOutflow: round2(periodOut),
    netMovement: periodNet,
    closingBalance,
    currentLiveBalance: liveBal,
    ledgerClosingAtPeriodEnd,
    reconciliationDiff,
    isReconciled: Math.abs(reconciliationDiff) < 0.01,
    postPeriodNet: roundedPostPeriodNet,
    txCount: periodTxCount,
  };
}
