import React, { useState, useMemo, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Lock,
  Printer,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  FileText,
  RotateCcw,
  ShoppingBag,
  Clock,
  UserCheck,
  Building,
  DollarSign,
  Landmark,
  ArrowRight,
  TrendingUp,
  Edit,
  User,
} from "lucide-react";
import {
  erpStore,
  ParkShift,
  ParkTicketTransaction,
  JournalEntry,
  type FinancialReservation,
} from "@/shared/services/erpStore";
import { canCurrentUserCloseShift } from "@/shared/services/userAuthorization";
import { printRawHtml } from "@/shared/utils/printAccountingDocument";
import { translator } from "@/shared/services/translationService";
import { toast } from "sonner";

interface ParkShiftClosingReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onShiftClosed?: () => void; // Triggered to navigate back to Garden revenue page
  shiftToClose?: ParkShift | null; // If passed, we close this specific shift, otherwise active shift
  viewOnlyShift?: ParkShift | null; // If passed, view report of an already closed shift
}

export function ParkShiftClosingReportModal({
  isOpen,
  onClose,
  onShiftClosed,
  shiftToClose,
  viewOnlyShift,
}: ParkShiftClosingReportModalProps) {
  const [closedResult, setClosedResult] = useState<ParkShift | null>(viewOnlyShift || null);
  const [actualReceivedInput, setActualReceivedInput] = useState("");
  const [selectedReservationId, setSelectedReservationId] = useState("");
  const [reservationAmountInput, setReservationAmountInput] = useState("");
  const [activeTab, setActiveTab] = useState<
    "summary" | "transactions" | "journal_entries" | "treasuries"
  >("summary");
  const isEn = translator.getLanguage() === "en";
  const [editFieldDialog, setEditFieldDialog] = useState<{
    field: "shift_number" | "cashier_name" | "manual_tx";
    label: string;
    value: string;
    txId?: string;
  } | null>(null);
  const canCloseShift = canCurrentUserCloseShift();

  const closedResultKey = closedResult ? `${closedResult.id}:${closedResult.status}` : "";
  const allShifts = useMemo(() => {
    return erpStore.getParkShifts() || [];
  }, [isOpen, closedResultKey]);

  const [selectedShiftId, setSelectedShiftId] = useState<string | null>(null);

  useEffect(() => {
    let nextId: string | null = null;
    let nextClosed: ParkShift | null = null;
    if (viewOnlyShift) {
      nextId = viewOnlyShift.id;
      nextClosed = viewOnlyShift;
    } else if (shiftToClose) {
      nextId = shiftToClose.id;
      nextClosed = shiftToClose.status === "closed" ? shiftToClose : null;
    } else {
      const active = erpStore.getActiveParkShift();
      if (active) {
        nextId = active.id;
        nextClosed = null;
      } else if (allShifts.length > 0) {
        nextId = allShifts[0].id;
        nextClosed = allShifts[0].status === "closed" ? allShifts[0] : null;
      }
    }
    setSelectedShiftId((prev) => (prev === nextId ? prev : nextId));
    setClosedResult((prev) => {
      if (prev === nextClosed) return prev;
      if (prev && nextClosed && prev.id === nextClosed.id && prev.status === nextClosed.status) {
        return prev;
      }
      return nextClosed;
    });
    if (isOpen) {
      setActualReceivedInput("");
      setSelectedReservationId("");
      setReservationAmountInput("");
    }
  }, [viewOnlyShift, shiftToClose, isOpen, allShifts]);

  const currentShift = useMemo(() => {
    if (selectedShiftId) {
      const found = allShifts.find((s) => s.id === selectedShiftId);
      if (found) return found;
    }
    return (
      viewOnlyShift ||
      closedResult ||
      shiftToClose ||
      erpStore.getActiveParkShift() ||
      allShifts[0] ||
      null
    );
  }, [selectedShiftId, allShifts, viewOnlyShift, closedResult, shiftToClose]);

  const opTreasuries = erpStore.getParkOperationalTreasuries();

  // Shift Transactions (both completed sales and refunds)
  const shiftTransactions: ParkTicketTransaction[] = useMemo(() => {
    if (!currentShift) return [];
    const allTxs = erpStore.getParkTicketTransactions();
    return allTxs.filter(
      (t) =>
        t.shift_id === currentShift.id ||
        t.shift_number === currentShift.shift_number ||
        (currentShift.status === "open" &&
          (!t.journal_entry_ref || t.journal_entry_ref.includes("معلقة"))),
    );
  }, [currentShift, isOpen, closedResult]);

  // Financial Stats
  const completedTxs = useMemo(
    () => shiftTransactions.filter((t) => t.status === "completed"),
    [shiftTransactions],
  );
  const refundedTxs = useMemo(
    () => shiftTransactions.filter((t) => t.status === "refunded"),
    [shiftTransactions],
  );

  const grossSalesUsd = useMemo(
    () => completedTxs.reduce((s, t) => s + t.total_usd, 0),
    [completedTxs],
  );
  const refundsUsd = useMemo(() => refundedTxs.reduce((s, t) => s + t.total_usd, 0), [refundedTxs]);
  const netRevenueUsd = grossSalesUsd - refundsUsd;

  const grossSalesSsp = useMemo(
    () =>
      completedTxs.reduce((s, t) => {
        if (t.cash_settlement) return s + Number(t.cash_settlement.netSsp || 0);
        return t.currency === "SSP" ? s + t.total_paid_in_currency : s;
      }, 0),
    [completedTxs],
  );
  const refundsSsp = useMemo(
    () =>
      refundedTxs.reduce((s, t) => {
        if (t.cash_settlement) return s + Number(t.cash_settlement.netSsp || 0);
        return t.currency === "SSP" ? s + t.total_paid_in_currency : s;
      }, 0),
    [refundedTxs],
  );
  const netRevenueSsp = grossSalesSsp - refundsSsp;
  const currentShiftAmountUsd = Math.max(0, Number(netRevenueUsd.toFixed(2)));

  const activeReservations: FinancialReservation[] = useMemo(
    () => erpStore.getActiveReservationsForDepartment("park"),
    [isOpen, closedResult],
  );

  const selectedReservation = useMemo(
    () => activeReservations.find((r) => r.id === selectedReservationId) || null,
    [activeReservations, selectedReservationId],
  );

  const parsedActualReceived =
    actualReceivedInput.trim() === "" ? null : Number(actualReceivedInput);
  const hasValidActualReceived =
    parsedActualReceived !== null &&
    Number.isFinite(parsedActualReceived) &&
    parsedActualReceived >= 0;
  const shiftDeficit =
    hasValidActualReceived && parsedActualReceived! < currentShiftAmountUsd
      ? Number((currentShiftAmountUsd - parsedActualReceived!).toFixed(2))
      : 0;
  const appliedReservationAmount =
    shiftDeficit > 0 && selectedReservation
      ? Math.max(0, Number(reservationAmountInput || 0))
      : 0;
  const computedGrandTotal = hasValidActualReceived
    ? Number((parsedActualReceived! + appliedReservationAmount).toFixed(2))
    : 0;
  const computedVariance = hasValidActualReceived
    ? Number((computedGrandTotal - currentShiftAmountUsd).toFixed(2))
    : 0;

  // Generated Journal Entries for this Shift (consolidated GL entry + detailed shift ticket entries)
  const linkedJournalEntries: JournalEntry[] = useMemo(() => {
    if (!currentShift) return [];
    const allJEs = erpStore.getJournalEntries();
    const refs = currentShift.generated_journal_refs || [];
    const transferRefs = (currentShift.destination_transfers || [])
      .map((tr) => tr.journal_ref)
      .filter(Boolean);

    const allTargetRefs = Array.from(new Set([...refs, ...transferRefs]));

    const matchedGL = allJEs.filter((je) => {
      if (allTargetRefs.includes(je.reference || je.id)) return true;
      if (je.description) {
        if (currentShift.shift_number && je.description.includes(currentShift.shift_number))
          return true;
        if (
          currentShift.auto_shift_number &&
          je.description.includes(currentShift.auto_shift_number)
        )
          return true;
        if (currentShift.id && je.description.includes(currentShift.id)) return true;
      }
      return false;
    });

    const shiftEntryList: JournalEntry[] = [...matchedGL];

    // Synthesize detailed shift ticket entries for the shift closing report only
    shiftTransactions.forEach((tx) => {
      const refCode = tx.journal_entry_ref || tx.tx_number;
      if (shiftEntryList.some((e) => e.reference === refCode)) return;
      const amt = Number(tx.total_usd || 0);
      if (amt <= 0) return;
      const isRefund = tx.status === "refunded";
      const itemsText = (tx.items || []).map((i) => `${i.name_ar} (×${i.quantity})`).join("، ");
      shiftEntryList.push({
        id: `SHIFT-TX-${tx.id}`,
        date: tx.transaction_date || (currentShift.opened_at || new Date().toISOString()).split("T")[0],
        description: `${isRefund ? "مرتجع تذاكر الحديقة" : "مبيعات تذاكر الحديقة"} - إيصال ${tx.manual_tx_number || tx.tx_number} (${itemsText || "تذاكر"}) - الكاشير: ${tx.created_by || currentShift.cashier_name}`,
        reference: refCode,
        total_debit: amt,
        total_credit: amt,
        status: "posted",
        created_by: tx.created_by || currentShift.cashier_name,
        lines: isRefund
          ? [
              {
                id: `PTL1-${tx.id}`,
                account_code: "4103",
                account_name: "إيرادات تذاكر وألعاب الحديقة (مرتجع)",
                debit: amt,
                credit: 0,
              },
              {
                id: `PTL2-${tx.id}`,
                account_code: "1101",
                account_name: `خزينة كاشير الحديقة (${tx.currency})`,
                debit: 0,
                credit: amt,
              },
            ]
          : [
              {
                id: `PTL1-${tx.id}`,
                account_code: "1101",
                account_name: `خزينة كاشير الحديقة (${tx.currency})`,
                debit: amt,
                credit: 0,
              },
              {
                id: `PTL2-${tx.id}`,
                account_code: "4103",
                account_name: "إيرادات تذاكر وألعاب الحديقة",
                debit: 0,
                credit: amt,
              },
            ],
      });
    });

    return shiftEntryList;
  }, [currentShift, closedResult, isOpen, shiftTransactions]);

  // Execute Close Shift
  const handleConfirmClose = () => {
    if (!canCurrentUserCloseShift()) {
      toast.error("غير مصرح لحساب الكاشير بإغلاق الوردية. يتم إغلاق الوردية بواسطة المدير أو المشرف فقط.");
      return;
    }
    if (!currentShift || currentShift.status !== "open") {
      toast.error("يرجى اختيار وردية مفتوحة لإغلاقها!");
      return;
    }
    if (!hasValidActualReceived) {
      toast.error(
        isEn
          ? "Entering the Actual Cash Received is mandatory before closing the shift."
          : "إدخال المبلغ الفعلي المستلم إجباري قبل إغلاق الوردية.",
      );
      return;
    }
    if (appliedReservationAmount > 0 && !selectedReservation) {
      toast.error(
        isEn
          ? "Please select an active reservation to cover the deficit."
          : "يرجى اختيار أحد الحجوزات الحالية لتغطية عجز الوردية.",
      );
      return;
    }
    if (
      selectedReservation &&
      appliedReservationAmount > Number(selectedReservation.remaining_amount_usd || 0) + 0.02
    ) {
      toast.error(
        isEn
          ? "Applied reservation amount exceeds the remaining reservation balance."
          : "مبلغ الحجز المدخل يتجاوز الرصيد المتبقي من الحجز المختار.",
      );
      return;
    }
    try {
      const closed = erpStore.closeParkShift(currentShift.id, {
        expected_amount: currentShiftAmountUsd,
        actual_received_amount: parsedActualReceived!,
        reservation_id:
          shiftDeficit > 0 && selectedReservation && appliedReservationAmount > 0
            ? selectedReservation.id
            : undefined,
        reservation_amount:
          shiftDeficit > 0 && selectedReservation && appliedReservationAmount > 0
            ? appliedReservationAmount
            : 0,
      });
      setTimeout(() => {
        setClosedResult(closed);
        setSelectedShiftId(closed.id);
        if (onShiftClosed) onShiftClosed();
      }, 0);
      toast.success("تم إغلاق الوردية وتوليد قيود الإقفال المحاسبية وترحيل الخزائن بنجاح!");
    } catch (err: any) {
      toast.error(err.message || "حدث خطأ أثناء إغلاق الوردية");
    }
  };

  // Professional Printable A4 HTML Report Generator
  const handlePrintFullReport = () => {
    const shift = currentShift;
    if (!shift) return;
    const sspRate = erpStore.getExchangeRate("SSP") || 3000;

    const txRowsHtml = shiftTransactions
      .map((t, idx) => {
        const itemsSummary = (t.items || []).map((i) => `${i.name_ar} (×${i.quantity})`).join(", ");
        const isRefund = t.status === "refunded";
        const manualNum = t.manual_tx_number || t.reference_number || t.tx_number;
        const cashier = t.created_by || shift.cashier_name;
        const rateStr =
          t.currency !== "USD"
            ? `1$ = ${Number(t.exchange_rate || sspRate).toLocaleString()} ${t.currency}`
            : "-";
        return `
          <tr style="background-color: ${isRefund ? "#fff1f2" : idx % 2 === 0 ? "#f8fafc" : "#ffffff"};">
            <td style="padding: 5px; border: 1px solid #cbd5e1; font-family: monospace; font-weight: bold; color: #0f766e;">${t.tx_number}</td>
            <td style="padding: 5px; border: 1px solid #cbd5e1; font-family: monospace; font-weight: bold; color: #1e293b;">${manualNum}</td>
            <td style="padding: 5px; border: 1px solid #cbd5e1; font-size: 10px;">${t.transaction_date || "-"} ${t.transaction_time || "-"}</td>
            <td style="padding: 5px; border: 1px solid #cbd5e1; font-size: 11px; font-weight: bold;">${cashier}</td>
            <td style="padding: 5px; border: 1px solid #cbd5e1; font-size: 10px; font-weight: bold; color: #b45309;">${rateStr}</td>
            <td style="padding: 5px; border: 1px solid #cbd5e1; font-weight: bold; color: ${isRefund ? "#e11d48" : "#059669"};">
              ${isRefund ? "مرتجع / استرداد" : "مبيعات"}
            </td>
            <td style="padding: 5px; border: 1px solid #cbd5e1; font-size: 11px;">${itemsSummary || "-"}</td>
            <td style="padding: 5px; border: 1px solid #cbd5e1; font-size: 11px;">${t.customer_name || "عميل نقدي"}</td>
            <td style="padding: 5px; border: 1px solid #cbd5e1; font-size: 10px; font-weight: bold;">
              ${t.payment_method === "cash" ? "نقدي" : t.payment_method === "visa" ? "فيزا" : t.payment_method === "bank_transfer" ? "تحويل" : "آجل"}
            </td>
            <td style="padding: 5px; border: 1px solid #cbd5e1; text-align: left; font-weight: bold; color: ${isRefund ? "#e11d48" : "#0d9488"};">
              ${isRefund ? "-" : ""}$${t.total_usd} (${t.total_paid_in_currency.toLocaleString()} ${t.currency})
            </td>
            <td style="padding: 5px; border: 1px solid #cbd5e1; font-family: monospace; font-size: 10px; color: #2563eb; font-weight: bold;">${t.journal_entry_ref || "-"}</td>
            <td style="padding: 5px; border: 1px solid #cbd5e1; font-size: 10px; color: #64748b;">${isRefund ? t.refund_reason || "استرداد" : t.notes || "-"}</td>
          </tr>
        `;
      })
      .join("");

    const jeRowsHtml = linkedJournalEntries
      .map((je) => {
        const linesHtml = (je.lines || [])
          .map(
            (l) => `
            <tr>
              <td style="padding: 4px 6px; border: 1px solid #e2e8f0; font-family: monospace;">${l.account_code}</td>
              <td style="padding: 4px 6px; border: 1px solid #e2e8f0;">${l.description || "-"}</td>
              <td style="padding: 4px 6px; border: 1px solid #e2e8f0; text-align: left; font-weight: bold; color: #059669;">${l.debit > 0 ? l.debit.toLocaleString() : "-"}</td>
              <td style="padding: 4px 6px; border: 1px solid #e2e8f0; text-align: left; font-weight: bold; color: #e11d48;">${l.credit > 0 ? l.credit.toLocaleString() : "-"}</td>
              <td style="padding: 4px 6px; border: 1px solid #e2e8f0; font-size: 10px;">${l.currency || je.currency || "USD"} (Rate: ${l.rate || 1})</td>
            </tr>
          `,
          )
          .join("");

        const totalDebit = (je.lines || []).reduce((s, l) => s + (l.debit || 0), 0);
        const totalCredit = (je.lines || []).reduce((s, l) => s + (l.credit || 0), 0);

        return `
          <div style="margin-bottom: 14px; border: 1px solid #cbd5e1; border-radius: 8px; overflow: hidden; background: #fff;">
            <div style="background: #f1f5f9; padding: 6px 10px; border-bottom: 1px solid #cbd5e1; display: flex; justify-content: space-between; font-size: 11px; font-weight: bold;">
              <span>قيد رقم: <strong style="color: #2563eb; font-family: monospace;">${je.reference || je.id}</strong> — ${je.date || je.created_at?.split("T")[0]}</span>
              <span>البيان: ${je.description}</span>
            </div>
            <table style="width: 100%; border-collapse: collapse; font-size: 11px; text-align: right;">
              <thead>
                <tr style="background: #fafafa; color: #475569; font-weight: bold;">
                  <th style="padding: 4px 6px; border: 1px solid #e2e8f0; width: 15%;">رقم الحساب</th>
                  <th style="padding: 4px 6px; border: 1px solid #e2e8f0; width: 50%;">اسم الحساب / الشرح</th>
                  <th style="padding: 4px 6px; border: 1px solid #e2e8f0; text-align: left; width: 15%;">مدين (Debit)</th>
                  <th style="padding: 4px 6px; border: 1px solid #e2e8f0; text-align: left; width: 15%;">دائن (Credit)</th>
                  <th style="padding: 4px 6px; border: 1px solid #e2e8f0; width: 15%;">العملة والمعامل</th>
                </tr>
              </thead>
              <tbody>
                ${linesHtml}
                <tr style="background: #f8fafc; font-weight: bold; border-top: 2px solid #cbd5e1;">
                  <td colspan="2" style="padding: 4px 6px; border: 1px solid #e2e8f0; text-align: center;">إجمالي توازن القيد</td>
                  <td style="padding: 4px 6px; border: 1px solid #e2e8f0; text-align: left; color: #059669;">${totalDebit.toLocaleString()}</td>
                  <td style="padding: 4px 6px; border: 1px solid #e2e8f0; text-align: left; color: #e11d48;">${totalCredit.toLocaleString()}</td>
                  <td style="padding: 4px 6px; border: 1px solid #e2e8f0; text-align: center; color: #0d9488;">متزن ✓</td>
                </tr>
              </tbody>
            </table>
          </div>
        `;
      })
      .join("");

    const transfersRowsHtml = (shift.destination_transfers || [])
      .map(
        (tr) => `
        <tr>
          <td style="padding: 6px; border: 1px solid #cbd5e1; font-weight: bold;">${tr.op_treasury_name}</td>
          <td style="padding: 6px; border: 1px solid #cbd5e1;">${tr.real_treasury_name}</td>
          <td style="padding: 6px; border: 1px solid #cbd5e1; font-weight: bold; color: #0d9488; text-align: left;">
            ${tr.currency === "USD" ? `$${tr.amount}` : `${tr.amount.toLocaleString()} SSP`}
          </td>
          <td style="padding: 6px; border: 1px solid #cbd5e1; font-family: monospace; color: #2563eb; font-weight: bold;">${tr.journal_ref || "-"}</td>
        </tr>
      `,
      )
      .join("");

    const fullHtml = `<!doctype html>
<html lang="ar">
<head>
  <meta charset="utf-8"/>
  <title>تقرير إغلاق وردية تذاكر الحديقة - ${shift.shift_number}</title>
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    body { font-family: 'Cairo', Tahoma, Arial, sans-serif; color: #0f172a; margin: 0; padding: 12px; background: #fff; direction: rtl; text-align: right; }
    .header { border-bottom: 3px double #0d9488; padding-bottom: 10px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: center; }
    .header h1 { font-size: 18px; margin: 0 0 4px; color: #0f766e; }
    .header .subtitle { font-size: 11px; color: #64748b; }
    .meta-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 12px; background: #f8fafc; padding: 10px; border-radius: 8px; border: 1px solid #cbd5e1; font-size: 11px; }
    .meta-item { display: flex; flex-direction: column; }
    .meta-item span { color: #64748b; font-size: 10px; }
    .meta-item strong { color: #0f172a; font-size: 12px; margin-top: 2px; }
    .kpi-cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 10px; background: #fff; }
    .kpi-title { font-size: 10px; color: #64748b; font-weight: bold; }
    .kpi-val { font-size: 14px; font-weight: 900; margin-top: 4px; color: #0d9488; }
    .section-title { font-size: 13px; font-weight: bold; color: #0f766e; border-right: 3px solid #0d9488; padding-right: 6px; margin: 16px 0 8px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 12px; }
    th { background: #f1f5f9; color: #1e293b; font-weight: bold; padding: 6px; border: 1px solid #cbd5e1; text-align: right; }
    td { border: 1px solid #cbd5e1; padding: 6px; vertical-align: middle; }
    .signatures { margin-top: 25px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; text-align: center; font-size: 11px; color: #475569; }
    .sig-line { border-top: 1px dashed #94a3b8; margin-top: 30px; padding-top: 4px; font-weight: bold; }
    .footer { margin-top: 20px; font-size: 9px; color: #94a3b8; display: flex; justify-content: space-between; border-top: 1px solid #e2e8f0; padding-top: 6px; }
    @media print { body { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>Restocash ERP — تقرير إغلاق وردية تذاكر ومرافق الحديقة</h1>
      <div class="subtitle">وثيقة محاسبية رسمية معتمدة ومرفق بها قيود الإقفال وحركات المبيعات والمرتجع</div>
    </div>
    <div style="text-align: left; font-size: 11px; font-weight: bold; color: #0d9488;">
      <div>الرقم الآخر (الوردية): ${shift.shift_number}</div>
      <div style="font-family: monospace; color: #64748b; font-size: 10px;">الرقم الفعلي (النظام): ${shift.auto_shift_number || shift.id}</div>
    </div>
  </div>

  <div class="meta-grid" style="grid-template-columns: repeat(3, 1fr);">
    <div class="meta-item"><span>الرقم الفعلي (رقم النظام)</span><strong style="font-family: monospace; color: #0f766e;">${shift.auto_shift_number || shift.id}</strong></div>
    <div class="meta-item"><span>الرقم الآخر (قابل للتعديل)</span><strong>${shift.shift_number}</strong></div>
    <div class="meta-item"><span>أمين الصندوق (الكاشير)</span><strong>${shift.cashier_name}</strong></div>
    <div class="meta-item"><span>توقيت وتاريخ بدء الوردية</span><strong>${new Date(shift.start_at).toLocaleString("ar-EG")}</strong></div>
    <div class="meta-item"><span>توقيت وتاريخ إغلاق الوردية</span><strong>${shift.end_at ? new Date(shift.end_at).toLocaleString("ar-EG") : "قيد الإغلاق"}</strong></div>
    <div class="meta-item"><span>معامل العملة (غير الدولار)</span><strong style="font-family: monospace; color: #b45309;">1 USD = ${sspRate.toLocaleString()} SSP</strong></div>
    <div class="meta-item"><span>الرصيد الافتتاحي (عهدة الدرج)</span><strong style="font-family: monospace; color: #c2410c;">$${Number(shift.opening_balance_usd ?? (shift.currency === "SSP" ? 0 : shift.opening_balance || 0)).toLocaleString()} USD${Number(shift.opening_balance_ssp ?? (shift.currency === "SSP" ? shift.opening_balance || 0 : 0)) > 0 ? ` + ${Number(shift.opening_balance_ssp ?? (shift.currency === "SSP" ? shift.opening_balance || 0 : 0)).toLocaleString()} SSP` : ""}</strong></div>
  </div>

  <div class="kpi-cards">
    <div class="kpi">
      <div class="kpi-title">إجمالي المبيعات (Gross Sales)</div>
      <div class="kpi-val">$${grossSalesUsd} ${grossSalesSsp > 0 ? `+ ${grossSalesSsp.toLocaleString()} SSP` : ""}</div>
    </div>
    <div class="kpi">
      <div class="kpi-title">إجمالي المرتجعات (Refunds)</div>
      <div class="kpi-val" style="color: #e11d48;">$${refundsUsd} ${refundsSsp > 0 ? `+ ${refundsSsp.toLocaleString()} SSP` : ""}</div>
    </div>
    <div class="kpi">
      <div class="kpi-title">صافي التحصيل والإيراد (Net)</div>
      <div class="kpi-val" style="color: #059669;">$${netRevenueUsd} ${netRevenueSsp > 0 ? `+ ${netRevenueSsp.toLocaleString()} SSP` : ""}</div>
    </div>
    <div class="kpi">
      <div class="kpi-title">عدد العمليات والتذاكر</div>
      <div class="kpi-val" style="color: #2563eb;">${completedTxs.length} مبيعات / ${refundedTxs.length} مرتجع</div>
    </div>
  </div>

  ${
    shift.actual_received_amount !== undefined
      ? `
  <div class="kpi-cards" style="margin-top: -6px;">
    <div class="kpi">
      <div class="kpi-title">مبلغ الوردية الحالي</div>
      <div class="kpi-val" style="color: #0f172a;">$${Number(shift.expected_shift_amount ?? netRevenueUsd).toFixed(2)}</div>
    </div>
    <div class="kpi">
      <div class="kpi-title">المبلغ الفعلي المستلم</div>
      <div class="kpi-val" style="color: #059669;">$${Number(shift.actual_received_amount || 0).toFixed(2)}</div>
    </div>
    <div class="kpi">
      <div class="kpi-title">تغطية الحجز (دون تكرار بالخزينة)</div>
      <div class="kpi-val" style="color: #0f766e;">$${Number(shift.reservation_settlement_amount || 0).toFixed(2)}${shift.reservation_settlement_ref ? ` (${shift.reservation_settlement_ref})` : ""}</div>
    </div>
    <div class="kpi" style="background: #f0fdf4; border-color: #86efac;">
      <div class="kpi-title">الإجمالي العام للوردية</div>
      <div class="kpi-val" style="color: #166534;">$${Number(shift.grand_total_amount ?? shift.actual_received_amount ?? 0).toFixed(2)}</div>
    </div>
  </div>`
      : ""
  }

  <div class="section-title">أولاً: كشف حركات التذاكر المنفذة خلال الوردية (المبيعات والمرتجع):</div>
  <table>
    <thead>
      <tr>
        <th style="width: 7%;">الرقم الفعلي</th>
        <th style="width: 7%;">الرقم الآخر</th>
        <th style="width: 8%;">التاريخ والوقت</th>
        <th style="width: 7%;">اسم الكاشير</th>
        <th style="width: 5%;">المعامل</th>
        <th style="width: 5%;">نوع الحركة</th>
        <th style="width: 25%;">الأصناف والتذاكر</th>
        <th style="width: 5%;">العميل</th>
        <th style="width: 7%;">طريقة الدفع</th>
        <th style="width: 9%; text-align: left;">المبلغ</th>
        <th style="width: 6%;">رقم القيد</th>
        <th>ملاحظات</th>
      </tr>
    </thead>
    <tbody>
      ${txRowsHtml || `<tr><td colspan="12" style="text-align: center; color: #94a3b8;">لا توجد حركات مسجلة في هذه الوردية</td></tr>`}
    </tbody>
  </table>

  ${
    shift.destination_transfers && shift.destination_transfers.length > 0
      ? `
    <div class="section-title">ثانياً: ترحيل أرصدة الخزائن التشغيلية إلى الخزائن الرئيسية:</div>
    <table>
      <thead>
        <tr>
          <th>الخزينة التشغيلية المؤقتة</th>
          <th>الخزينة الرئيسية المرتبطة</th>
          <th style="text-align: left;">المبلغ المرحل</th>
          <th>رقم قيد الترحيل (MM/NN)</th>
        </tr>
      </thead>
      <tbody>
        ${transfersRowsHtml}
      </tbody>
    </table>
  `
      : ""
  }

  <div class="section-title">ثالثاً: كشف القيود المحاسبية المنشأة آلياً عند إغلاق الوردية:</div>
  ${jeRowsHtml || `<p style="font-size: 11px; color: #94a3b8; text-align: center; padding: 10px;">لا توجد قيود محاسبية مربوطة</p>`}

  <div class="signatures">
    <div><div class="sig-line">أمين الصندوق (الكاشير)<br/><small>${shift.cashier_name}</small></div></div>
    <div><div class="sig-line">المحاسب المراجع<br/><small>قسم الحسابات العامة</small></div></div>
    <div><div class="sig-line">اعتماد المدير المالي والتشغيلي<br/><small>Restocash Administration</small></div></div>
  </div>

  <div class="footer">
    <span>نظام Restocash لإدارة إيرادات ومرافق الحديقة والمول</span>
    <span>وثيقة محاسبية رسمية — صفحة 1 من 1</span>
  </div>
</body>
</html>`;

    printRawHtml(fullHtml);
    toast.success("تم إرسال تقرير الإغلاق المحاسبي للطباعة بنجاح!");
  };

  // Close flow finisher
  const handleFinalizeAndExit = () => {
    onClose();
    if (onShiftClosed) {
      onShiftClosed();
    }
  };

  if (!isOpen) return null;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-4xl rounded-3xl font-sans antialiased text-right p-4 sm:p-5 space-y-3">
        <DialogHeader className="text-right border-b border-border pb-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <DialogTitle className="text-base font-black text-foreground flex items-center gap-2">
              <Lock
                size={18}
                className={currentShift?.status === "closed" ? "text-emerald-600" : "text-rose-600"}
              />
              <span>إغلاق وترحيل وردية الحديقة</span>
              {currentShift && (
                <span className="font-mono text-xs text-muted-foreground">
                  ({currentShift.shift_number})
                </span>
              )}
            </DialogTitle>

            <div className="flex items-center gap-2">
              {allShifts.length > 1 && (
                <select
                  value={currentShift?.id || ""}
                  onChange={(e) => {
                    setSelectedShiftId(e.target.value);
                    const found = allShifts.find((s) => s.id === e.target.value);
                    setClosedResult(found && found.status === "closed" ? found : null);
                  }}
                  className="bg-card border border-border text-foreground text-xs rounded-xl px-2.5 py-1 font-bold cursor-pointer max-w-[240px]"
                >
                  {allShifts.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.status === "open" ? "🟢 " : "🔒 "}
                      {s.shift_number} - {s.cashier_name}
                    </option>
                  ))}
                </select>
              )}
              <Badge
                variant="outline"
                className={
                  currentShift?.status === "closed"
                    ? "bg-emerald-50 text-emerald-700 border-emerald-300"
                    : "bg-amber-50 text-amber-700 border-amber-300"
                }
              >
                {currentShift?.status === "closed" ? "مغلقة" : "مفتوحة"}
              </Badge>
            </div>
          </div>
        </DialogHeader>

        {!currentShift ? (
          <div className="py-6 text-center space-y-3">
            <p className="font-bold text-sm text-foreground">لا توجد ورديات مسجلة</p>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="rounded-xl text-xs font-bold cursor-pointer"
            >
              إغلاق
            </Button>
          </div>
        ) : (
          <div className="space-y-3 text-xs">
            {/* Compact KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="px-3 py-2 rounded-xl bg-card border border-border flex items-center justify-between">
                <span className="text-[11px] font-bold text-muted-foreground">المبيعات</span>
                <span className="text-xs font-black text-teal-600 font-mono">
                  ${grossSalesUsd} {grossSalesSsp > 0 ? `+ ${grossSalesSsp.toLocaleString()} SSP` : ""}
                </span>
              </div>

              <div className="px-3 py-2 rounded-xl bg-card border border-border flex items-center justify-between">
                <span className="text-[11px] font-bold text-muted-foreground">المرتجعات</span>
                <span className="text-xs font-black text-rose-600 font-mono">
                  ${refundsUsd} {refundsSsp > 0 ? `+ ${refundsSsp.toLocaleString()} SSP` : ""}
                </span>
              </div>

              <div className="px-3 py-2 rounded-xl bg-card border border-border flex items-center justify-between">
                <span className="text-[11px] font-bold text-muted-foreground">الصافي</span>
                <span className="text-xs font-black text-emerald-600 font-mono">
                  ${netRevenueUsd} {netRevenueSsp > 0 ? `+ ${netRevenueSsp.toLocaleString()} SSP` : ""}
                </span>
              </div>

              <div className="px-3 py-2 rounded-xl bg-card border border-border flex items-center justify-between">
                <span className="text-[11px] font-bold text-muted-foreground">القيود</span>
                <span className="text-xs font-black text-primary font-mono">
                  {linkedJournalEntries.length}
                </span>
              </div>
            </div>

            {/* Navigation Tabs */}
            <div className="flex items-center gap-1.5 border-b border-border pb-2 overflow-x-auto">
              <button
                type="button"
                onClick={() => setActiveTab("summary")}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                  activeTab === "summary"
                    ? "bg-teal-600 text-white shadow-xs"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                }`}
              >
                <TrendingUp size={13} />
                ملخص الوردية والخزائن
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("transactions")}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                  activeTab === "transactions"
                    ? "bg-teal-600 text-white shadow-xs"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                }`}
              >
                <ShoppingBag size={13} />
                الحركات ({shiftTransactions.length})
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("journal_entries")}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                  activeTab === "journal_entries"
                    ? "bg-teal-600 text-white shadow-xs"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                }`}
              >
                <FileText size={13} />
                القيود ({linkedJournalEntries.length})
              </button>
            </div>

            {/* TAB CONTENT: SUMMARY & TREASURIES */}
            {activeTab === "summary" && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 px-3 py-2 rounded-xl bg-muted/40 border border-border">
                  <div className="flex items-center justify-between sm:block">
                    <span className="text-[10px] text-muted-foreground block font-bold">النظام:</span>
                    <span className="font-mono font-bold text-xs text-teal-700 dark:text-teal-400">
                      {currentShift?.auto_shift_number || currentShift?.id}
                    </span>
                  </div>
                  <div className="flex items-center justify-between sm:block">
                    <span className="text-[10px] text-muted-foreground block font-bold">الوردية:</span>
                    <div className="flex items-center gap-1">
                      <span className="font-black text-xs text-foreground">
                        {currentShift?.shift_number}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (!currentShift) return;
                          setEditFieldDialog({
                            field: "shift_number",
                            label: "تعديل رقم الوردية",
                            value: currentShift.shift_number || "",
                          });
                        }}
                        className="text-muted-foreground hover:text-teal-600 p-0.5 cursor-pointer"
                      >
                        <Edit size={11} />
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between sm:block">
                    <span className="text-[10px] text-muted-foreground block font-bold">الكاشير:</span>
                    <div className="flex items-center gap-1">
                      <span className="font-bold text-xs text-foreground">
                        {currentShift?.cashier_name}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (!currentShift) return;
                          setEditFieldDialog({
                            field: "cashier_name",
                            label: "تعديل اسم الكاشير",
                            value: currentShift.cashier_name || "",
                          });
                        }}
                        className="text-muted-foreground hover:text-teal-600 p-0.5 cursor-pointer"
                      >
                        <Edit size={11} />
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between sm:block">
                    <span className="text-[10px] text-muted-foreground block font-bold">المعامل:</span>
                    <span className="font-mono text-xs font-bold text-amber-700 dark:text-amber-400">
                      1$ = {(erpStore.getActiveParkShiftSspRate(currentShift) || 3000).toLocaleString()} SSP
                    </span>
                  </div>
                </div>

                {(Number(currentShift?.opening_balance_usd || 0) > 0 ||
                  Number(currentShift?.opening_balance_ssp || 0) > 0 ||
                  Number(currentShift?.opening_balance || 0) > 0) && (
                  <div className="px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between text-xs">
                    <span className="font-bold text-amber-800 dark:text-amber-300">
                      الرصيد الافتتاحي للوردية (مخصوم من الخزينة المرتبطة):
                    </span>
                    <span className="font-mono font-black text-amber-900 dark:text-amber-200">
                      $
                      {Number(
                        currentShift?.opening_balance_usd ??
                          (currentShift?.currency === "SSP"
                            ? 0
                            : currentShift?.opening_balance || 0),
                      ).toLocaleString()}{" "}
                      USD
                      {Number(
                        currentShift?.opening_balance_ssp ??
                          (currentShift?.currency === "SSP"
                            ? currentShift?.opening_balance || 0
                            : 0),
                      ) > 0
                        ? ` + ${Number(
                            currentShift?.opening_balance_ssp ??
                              (currentShift?.currency === "SSP"
                                ? currentShift?.opening_balance || 0
                                : 0),
                          ).toLocaleString()} SSP`
                        : ""}
                    </span>
                  </div>
                )}

                {currentShift?.status === "open" && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {opTreasuries.map((t) => (
                        <div
                          key={t.id}
                          className="px-2.5 py-2 rounded-xl border border-border bg-card flex items-center justify-between gap-1.5"
                        >
                          <span className="font-bold text-[11px] truncate">{t.name_ar}</span>
                          <span className="font-black text-teal-600 font-mono text-[11px] shrink-0">
                            {t.currency === "USD"
                              ? `$${t.balance}`
                              : `${(t.balance || 0).toLocaleString()} SSP`}
                          </span>
                        </div>
                      ))}
                    </div>

                    {/* Mandatory Actual Cash Received + Conditional Reservation Deficit Settlement */}
                    <div className="rounded-2xl border border-teal-600/30 bg-teal-500/5 p-3 space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="rounded-xl border border-border bg-card px-3 py-2 flex items-center justify-between">
                          <span className="text-xs font-bold text-muted-foreground">
                            {isEn ? "Current Shift Amount:" : "مبلغ الوردية الحالي:"}
                          </span>
                          <span className="font-mono font-black text-base text-foreground tabular-nums">
                            ${currentShiftAmountUsd.toFixed(2)}
                          </span>
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-black text-foreground block">
                            {isEn
                              ? "Actual Cash Received (USD — Mandatory) *"
                              : "المبلغ الفعلي المستلم بالدولار (إلزامي) *"}
                          </label>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            required
                            value={actualReceivedInput}
                            onChange={(e) => setActualReceivedInput(e.target.value)}
                            placeholder={
                              isEn
                                ? `Enter actual cash received (e.g. ${currentShiftAmountUsd})`
                                : `أدخل المبلغ الفعلي المستلم (مثال: ${currentShiftAmountUsd})`
                            }
                            className="w-full h-9 px-3 rounded-xl bg-background border border-teal-500/60 text-sm font-mono font-black focus:outline-none focus:ring-2 focus:ring-teal-500"
                          />
                        </div>
                      </div>

                      {shiftDeficit > 0 && (
                        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-black text-amber-800 dark:text-amber-300">
                              {isEn
                                ? `Shift Deficit Detected: $${shiftDeficit.toFixed(2)} — Apply Existing Reservation`
                                : `يوجد عجز بالوردية بقيمة $${shiftDeficit.toFixed(2)} — يمكنك إضافة مبلغ من الحجوزات الحالية`}
                            </span>
                            <span className="text-[11px] font-bold text-amber-700 dark:text-amber-400">
                              {isEn
                                ? "Reservation cash is NOT deposited to treasury again"
                                : "مبلغ الحجز لا يدخل الخزينة مرة أخرى (أُودع مسبقاً عند الحجز)"}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div className="space-y-1">
                              <label className="text-[11px] font-bold text-foreground block">
                                {isEn ? "Select Existing Reservation:" : "اختر أحد الحجوزات الحالية:"}
                              </label>
                              <select
                                value={selectedReservationId}
                                onChange={(e) => {
                                  const nextId = e.target.value;
                                  setSelectedReservationId(nextId);
                                  const found = activeReservations.find((r) => r.id === nextId);
                                  if (found) {
                                    const suggested = Math.min(
                                      shiftDeficit,
                                      Number(found.remaining_amount_usd || 0),
                                    );
                                    setReservationAmountInput(String(Number(suggested.toFixed(2))));
                                  } else {
                                    setReservationAmountInput("");
                                  }
                                }}
                                className="w-full h-9 px-2.5 rounded-xl bg-background border border-border text-xs font-bold"
                              >
                                <option value="">
                                  {activeReservations.length === 0
                                    ? isEn
                                      ? "No active reservations available"
                                      : "لا توجد حجوزات حالية متاحة"
                                    : isEn
                                      ? "-- Choose a reservation --"
                                      : "-- اختر حجزاً لتغطية العجز --"}
                                </option>
                                {activeReservations.map((r) => (
                                  <option key={r.id} value={r.id}>
                                    {r.reservation_number} — {r.customer_name} (
                                    {isEn ? "Rem" : "متبقي"}: $
                                    {Number(r.remaining_amount_usd || 0).toFixed(2)}
                                    {Number(r.park_tickets_amount || 0) > 0
                                      ? ` | ${isEn ? "Park" : "تذاكر"}: ${r.park_tickets_amount} ${r.currency}`
                                      : ""}
                                    )
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="space-y-1">
                              <label className="text-[11px] font-bold text-foreground block">
                                {isEn ? "Applied Reservation Amount (USD):" : "مبلغ الحجز المضاف ($):"}
                              </label>
                              <input
                                type="number"
                                step="any"
                                min="0"
                                max={
                                  selectedReservation
                                    ? selectedReservation.remaining_amount_usd
                                    : undefined
                                }
                                disabled={!selectedReservation}
                                value={reservationAmountInput}
                                onChange={(e) => setReservationAmountInput(e.target.value)}
                                placeholder="0.00"
                                className="w-full h-9 px-3 rounded-xl bg-background border border-border text-sm font-mono font-black disabled:opacity-50"
                              />
                            </div>
                          </div>
                        </div>
                      )}

                      {hasValidActualReceived && (
                        <div className="grid grid-cols-3 gap-2 pt-1 border-t border-border/60 text-xs">
                          <div className="rounded-lg bg-card border border-border px-2.5 py-1.5 flex items-center justify-between">
                            <span className="text-muted-foreground font-bold">
                              {isEn ? "Cash to Treasury" : "الفعلي المستلم"}
                            </span>
                            <span className="font-mono font-black text-emerald-700 dark:text-emerald-400">
                              ${parsedActualReceived!.toFixed(2)}
                            </span>
                          </div>
                          <div className="rounded-lg bg-card border border-border px-2.5 py-1.5 flex items-center justify-between">
                            <span className="text-muted-foreground font-bold">
                              {isEn ? "Reservation Cover" : "مبلغ الحجز"}
                            </span>
                            <span className="font-mono font-black text-teal-700 dark:text-teal-400">
                              ${appliedReservationAmount.toFixed(2)}
                            </span>
                          </div>
                          <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1.5 flex items-center justify-between">
                            <span className="text-emerald-800 dark:text-emerald-300 font-black">
                              {isEn ? "Grand Total" : "الإجمالي العام"}
                            </span>
                            <span className="font-mono font-black text-emerald-800 dark:text-emerald-200">
                              ${computedGrandTotal.toFixed(2)}
                              {Math.abs(computedVariance) > 0.01 && (
                                <span className="text-[10px] mx-1 text-rose-600">
                                  ({computedVariance > 0 ? "+" : ""}
                                  {computedVariance.toFixed(2)})
                                </span>
                              )}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {currentShift?.status === "closed" &&
                  currentShift.actual_received_amount !== undefined && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs">
                      <div>
                        <span className="text-muted-foreground block text-[11px]">
                          {isEn ? "Shift Amount" : "مبلغ الوردية"}
                        </span>
                        <strong className="font-mono font-black">
                          ${Number(currentShift.expected_shift_amount ?? netRevenueUsd).toFixed(2)}
                        </strong>
                      </div>
                      <div>
                        <span className="text-muted-foreground block text-[11px]">
                          {isEn ? "Actual Received" : "الفعلي المستلم"}
                        </span>
                        <strong className="font-mono font-black text-emerald-700">
                          ${Number(currentShift.actual_received_amount || 0).toFixed(2)}
                        </strong>
                      </div>
                      <div>
                        <span className="text-muted-foreground block text-[11px]">
                          {isEn ? "Reservation Applied" : "تغطية الحجز"}
                        </span>
                        <strong className="font-mono font-black text-teal-700">
                          ${Number(currentShift.reservation_settlement_amount || 0).toFixed(2)}
                          {currentShift.reservation_settlement_ref
                            ? ` (${currentShift.reservation_settlement_ref})`
                            : ""}
                        </strong>
                      </div>
                      <div>
                        <span className="text-muted-foreground block text-[11px]">
                          {isEn ? "Grand Total" : "الإجمالي العام"}
                        </span>
                        <strong className="font-mono font-black text-foreground">
                          $
                          {Number(
                            currentShift.grand_total_amount ??
                              currentShift.actual_received_amount ??
                              0,
                          ).toFixed(2)}
                        </strong>
                      </div>
                    </div>
                  )}

                {currentShift?.status === "closed" &&
                  currentShift?.destination_transfers &&
                  currentShift.destination_transfers.length > 0 && (
                    <div className="border border-border rounded-xl overflow-hidden max-h-44 overflow-y-auto">
                      <table className="w-full text-right text-xs border-collapse">
                        <thead>
                          <tr className="bg-muted/50 border-b border-border font-black text-muted-foreground">
                            <th className="p-2">الخزينة التشغيلية</th>
                            <th className="p-2">الخزينة الرئيسية</th>
                            <th className="p-2">المبلغ</th>
                            <th className="p-2">رقم القيد</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {currentShift.destination_transfers.map((tr, idx) => (
                            <tr key={idx} className="hover:bg-muted/20">
                              <td className="p-2 font-bold">{tr.op_treasury_name}</td>
                              <td className="p-2">{tr.real_treasury_name}</td>
                              <td className="p-2 font-black text-teal-600 font-mono">
                                {tr.currency === "USD"
                                  ? `$${tr.amount}`
                                  : `${tr.amount.toLocaleString()} SSP`}
                              </td>
                              <td className="p-2 font-mono font-bold text-primary">
                                {tr.journal_ref}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
              </div>
            )}

            {/* TAB CONTENT: TRANSACTIONS & REFUNDS BREAKDOWN */}
            {activeTab === "transactions" && (
              <div className="border border-border rounded-xl overflow-x-auto max-h-56">
                <table className="w-full text-right text-xs border-collapse">
                  <thead>
                    <tr className="bg-muted/50 border-b border-border font-black text-muted-foreground sticky top-0">
                      <th className="p-2">الرقم الفعلي</th>
                      <th className="p-2">الرقم الآخر</th>
                      <th className="p-2">الوقت</th>
                      <th className="p-2">العملة</th>
                      <th className="p-2">النوع</th>
                      <th className="p-2">التذاكر</th>
                      <th className="p-2">الدفع</th>
                      <th className="p-2 text-left">المبلغ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {shiftTransactions.map((tx) => {
                      const isRefund = tx.status === "refunded";
                      const itemsSummary = (tx.items || [])
                        .map((i) => `${i.name_ar} (×${i.quantity})`)
                        .join("، ");
                      const manualNum =
                        tx.manual_tx_number || tx.reference_number || tx.tx_number;
                      return (
                        <tr
                          key={tx.id}
                          className={
                            isRefund ? "bg-rose-500/5 hover:bg-rose-500/10" : "hover:bg-muted/20"
                          }
                        >
                          <td className="p-2 font-mono font-bold text-teal-600">{tx.tx_number}</td>
                          <td className="p-2">
                            <div className="flex items-center gap-1">
                              <span className="font-mono font-bold text-foreground bg-muted/60 px-1.5 py-0.5 rounded border border-border text-[11px]">
                                {manualNum}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setEditFieldDialog({
                                    field: "manual_tx",
                                    label: "تعديل الرقم اليدوي",
                                    value: String(manualNum || ""),
                                    txId: tx.id,
                                  })
                                }
                                className="text-muted-foreground hover:text-teal-600 p-0.5 cursor-pointer"
                              >
                                <Edit size={11} />
                              </button>
                            </div>
                          </td>
                          <td className="p-2 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                            {tx.transaction_time || tx.transaction_date || "-"}
                          </td>
                          <td className="p-2 font-mono text-[11px] font-bold">{tx.currency}</td>
                          <td className="p-2">
                            <Badge
                              variant="outline"
                              className={
                                isRefund
                                  ? "bg-rose-500/10 text-rose-700 border-rose-300 text-[10px]"
                                  : "bg-emerald-500/10 text-emerald-700 border-emerald-300 text-[10px]"
                              }
                            >
                              {isRefund ? "مرتجع" : "مبيعات"}
                            </Badge>
                          </td>
                          <td className="p-2 max-w-[160px] truncate" title={itemsSummary}>
                            {itemsSummary || "-"}
                          </td>
                          <td className="p-2">
                            {tx.payment_method === "cash"
                              ? "نقدي"
                              : tx.payment_method === "visa"
                                ? "فيزا"
                                : tx.payment_method === "bank_transfer"
                                  ? "تحويل"
                                  : "آجل"}
                          </td>
                          <td className="p-2 text-left font-black text-teal-600 font-mono">
                            {isRefund ? "-" : ""}${tx.total_usd}
                          </td>
                        </tr>
                      );
                    })}
                    {shiftTransactions.length === 0 && (
                      <tr>
                        <td colSpan={8} className="p-4 text-center text-muted-foreground">
                          لا توجد حركات مسجلة
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* TAB CONTENT: JOURNAL ENTRIES BREAKDOWN */}
            {activeTab === "journal_entries" && (
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {linkedJournalEntries.length === 0 ? (
                  <div className="p-4 rounded-xl border border-dashed border-border text-center font-bold text-xs text-muted-foreground">
                    لا توجد قيود مسجلة
                  </div>
                ) : (
                  linkedJournalEntries.map((je) => {
                    const totalDebit = (je.lines || []).reduce((s, l) => s + (l.debit || 0), 0);
                    const totalCredit = (je.lines || []).reduce((s, l) => s + (l.credit || 0), 0);
                    return (
                      <div
                        key={je.id}
                        className="border border-border rounded-xl overflow-hidden bg-card px-3 py-2 flex items-center justify-between text-xs"
                      >
                        <span className="font-bold">
                          <span className="font-mono font-black text-primary ml-2">
                            {je.reference || je.id}
                          </span>
                          {je.description}
                        </span>
                        <span className="font-mono text-emerald-600 font-bold">
                          ${totalDebit.toLocaleString()} / ${totalCredit.toLocaleString()}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* Footer with Print, Confirm Close, and Exit */}
            <DialogFooter className="gap-2 sm:justify-between pt-2.5 border-t border-border">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleFinalizeAndExit}
                className="rounded-xl text-xs font-bold h-9 cursor-pointer"
              >
                إغلاق
              </Button>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handlePrintFullReport}
                  className="rounded-xl gap-1.5 text-xs font-bold h-9 cursor-pointer"
                >
                  <Printer size={14} className="text-teal-600" />
                  طباعة التقرير
                </Button>

                {currentShift?.status === "open" && canCloseShift && (
                  <Button
                    type="button"
                    onClick={handleConfirmClose}
                    className="bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-black gap-1.5 px-4 text-xs h-9 cursor-pointer shadow-sm"
                  >
                    <Lock size={14} />
                    تأكيد إغلاق الوردية والترحيل
                  </Button>
                )}
              </div>
            </DialogFooter>
          </div>
        )}
      </DialogContent>

      <Dialog open={Boolean(editFieldDialog)} onOpenChange={(open) => !open && setEditFieldDialog(null)}>
        <DialogContent className="sm:max-w-sm rounded-2xl" dir="rtl">
          <DialogHeader>
            <DialogTitle className="text-base font-black">{editFieldDialog?.label}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label className="text-xs font-bold">القيمة الجديدة</Label>
            <Input
              value={editFieldDialog?.value ?? ""}
              onChange={(e) =>
                editFieldDialog &&
                setEditFieldDialog({ ...editFieldDialog, value: e.target.value })
              }
            />
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setEditFieldDialog(null)}>
              إلغاء
            </Button>
            <Button
              onClick={() => {
                if (!editFieldDialog) return;
                const trimmed = editFieldDialog.value.trim();
                if (!trimmed) {
                  toast.error("يرجى إدخال قيمة صحيحة");
                  return;
                }
                if (editFieldDialog.field === "shift_number" && currentShift) {
                  erpStore.updateParkShift(currentShift.id, { shift_number: trimmed });
                  toast.success("تم تحديث رقم الوردية بنجاح");
                  setClosedResult({ ...currentShift, shift_number: trimmed });
                } else if (editFieldDialog.field === "cashier_name" && currentShift) {
                  erpStore.updateParkShift(currentShift.id, { cashier_name: trimmed });
                  toast.success("تم تحديث اسم الكاشير بنجاح");
                  setClosedResult({ ...currentShift, cashier_name: trimmed });
                } else if (editFieldDialog.field === "manual_tx" && editFieldDialog.txId) {
                  erpStore.updateParkTicketTransaction(editFieldDialog.txId, {
                    manual_tx_number: trimmed,
                  });
                  toast.success("تم التحديث");
                  setClosedResult(currentShift ? { ...currentShift } : null);
                }
                setEditFieldDialog(null);
              }}
            >
              حفظ
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}
