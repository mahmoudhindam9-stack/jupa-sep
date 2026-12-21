import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Briefcase,
  CheckCircle2,
  Edit3,
  FileText,
  Paperclip,
  Plus,
  Printer,
  Receipt,
  Scale,
  ShoppingBag,
  Trash2,
  Upload,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { erpStore, isLevel4Account } from "@/shared/services/erpStore";
import { AccountSearchSelect } from "@/components/AccountSearchSelect";
import type {
  EmployeeCustody,
  EmployeeCustodyAttachment,
  EmployeeCustodyPurchaseLine,
  TreasuryAccount,
  Account,
} from "@/shared/services/erpTypes";
import { printEmployeeCustodyDocument } from "@/shared/utils/printAccountingDocument";
import { ScannerTriggerButton } from "@/components/shared/ScannerTriggerButton";
import { ScannedDocumentsStrip } from "@/components/shared/ScannedDocumentsStrip";
import { inventoryService } from "@/features/inventory/services/inventoryService";
import type { InventoryItem, Warehouse } from "@/shared/types";

interface EmployeeCustodiesPanelProps {
  onOpenDisburseVoucher?: () => void;
}

const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024; // 2 MB per receipt image/PDF

function formatMoney(val: number, currency: string) {
  return `${Number(val || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`;
}

function createEmptyPurchaseLine(
  lineNumber: number,
  accountCode = "31010165",
): EmployeeCustodyPurchaseLine {
  return {
    id: `cpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    line_number: lineNumber,
    description: "",
    account_code: accountCode,
    quantity: 1,
    unit_price: 0,
    total: 0,
    receipt_number: "",
    purchase_date: new Date().toISOString().slice(0, 10),
    notes: "",
  };
}

export function EmployeeCustodiesPanel({
  onOpenDisburseVoucher,
}: EmployeeCustodiesPanelProps) {
  const [custodies, setCustodies] = useState<EmployeeCustody[]>([]);
  const [treasuries, setTreasuries] = useState<TreasuryAccount[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [statusFilter, setStatusFilter] = useState<"open" | "settled" | "all">("open");

  // Purchases & Edit Modal State
  const [activeCustody, setActiveCustody] = useState<EmployeeCustody | null>(null);
  const [modalMode, setModalMode] = useState<"purchases" | "edit" | null>(null);
  const [editPurpose, setEditPurpose] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [draftLines, setDraftLines] = useState<EmployeeCustodyPurchaseLine[]>([]);
  const [draftAttachments, setDraftAttachments] = useState<EmployeeCustodyAttachment[]>([]);
  const [showNewInventoryItem, setShowNewInventoryItem] = useState(false);
  const [creatingInventoryItem, setCreatingInventoryItem] = useState(false);
  const [newInventoryItemForm, setNewInventoryItemForm] = useState({
    name_ar: "",
    unit: "كيلو",
    warehouse_id: "",
  });
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Settlement Approval Modal State
  const [settlingCustody, setSettlingCustody] = useState<EmployeeCustody | null>(null);
  const [settlementTreasuryId, setSettlementTreasuryId] = useState("");
  const [settlementExpenseAccountCode, setSettlementExpenseAccountCode] = useState("31010165");
  const [settlementInventoryAccountCode, setSettlementInventoryAccountCode] = useState("");
  const [settlementNotes, setSettlementNotes] = useState("");
  const [isReceivingCustodyStock, setIsReceivingCustodyStock] = useState(false);

  const refreshData = () => {
    setCustodies(erpStore.getEmployeeCustodies());
    setTreasuries((erpStore.getState().treasuries || []).filter((t) => !t.deleted));
    setAccounts(erpStore.getState().accounts || []);
  };

  const refreshInventoryCatalog = async () => {
    try {
      const [items, warehouseList] = await Promise.all([
        inventoryService.getInventory(),
        inventoryService.getWarehouses(),
      ]);
      setInventoryItems(items || []);
      setWarehouses((warehouseList || []).filter((w) => w.is_active !== false));
      return { items: items || [], warehouses: (warehouseList || []).filter((w) => w.is_active !== false) };
    } catch {
      toast.error("تعذر تحميل أصناف المخزن والمستودعات.");
      return { items: [], warehouses: [] };
    }
  };

  useEffect(() => {
    refreshData();
    const unsub = erpStore.subscribe(refreshData);
    return () => {
      unsub();
    };
  }, []);

  useEffect(() => {
    void refreshInventoryCatalog();
  }, []);

  const openCustodies = useMemo(
    () => custodies.filter((c) => c.status === "open"),
    [custodies],
  );
  const settledCustodies = useMemo(
    () => custodies.filter((c) => c.status === "settled"),
    [custodies],
  );

  const visibleCustodies = useMemo(() => {
    const selected =
      statusFilter === "open"
        ? openCustodies
        : statusFilter === "settled"
          ? settledCustodies
          : custodies;
    return [...selected].sort((a, b) => {
      const timeA = Date.parse(String(a.created_at || a.date || a.updated_at || "")) || 0;
      const timeB = Date.parse(String(b.created_at || b.date || b.updated_at || "")) || 0;
      if (timeA !== timeB) return timeB - timeA;
      return String(b.id || "").localeCompare(String(a.id || ""));
    });
  }, [custodies, openCustodies, settledCustodies, statusFilter]);

  const expenseAccounts = useMemo(
    () =>
      accounts.filter(
        (account) =>
          account.type === "expense" &&
          account.status === "active" &&
          isLevel4Account(account),
      ),
    [accounts],
  );

  const inventoryAssetAccounts = useMemo(
    () =>
      accounts.filter(
        (account) =>
          account.type === "asset" &&
          account.status === "active" &&
          isLevel4Account(account),
      ),
    [accounts],
  );

  const openTotalsByCurrency = useMemo(() => {
    const map: Record<string, number> = {};
    for (const c of openCustodies) {
      const curr = (c.currency || "EGP").toUpperCase();
      map[curr] = (map[curr] || 0) + Number(c.amount || 0);
    }
    return Object.entries(map);
  }, [openCustodies]);

  const openPurchasesOrEditModal = (
    custody: EmployeeCustody,
    mode: "purchases" | "edit",
  ) => {
    void refreshInventoryCatalog();
    setShowNewInventoryItem(false);
    setNewInventoryItemForm({
      name_ar: "",
      unit: "كيلو",
      warehouse_id: warehouses.find((w) => w.is_default)?.id || warehouses[0]?.id || "",
    });
    setActiveCustody(custody);
    setModalMode(mode);
    setEditPurpose(custody.purpose || "");
    setEditNotes(custody.notes || "");
    const defaultExpenseAccount =
      custody.expense_account_code || erpStore.ensureEmployeeCustodyAccounts().expenseCode;
    setAccounts(erpStore.getState().accounts || []);
    const existingLines = Array.isArray(custody.purchase_lines)
      ? custody.purchase_lines.map((l, idx) => ({
          ...l,
          line_number: idx + 1,
          account_code: l.account_code || defaultExpenseAccount,
        }))
      : [];
    setDraftLines(
      existingLines.length > 0
        ? existingLines
        : [createEmptyPurchaseLine(1, defaultExpenseAccount)],
    );
    setDraftAttachments(Array.isArray(custody.attachments) ? [...custody.attachments] : []);
  };

  const closePurchasesModal = () => {
    setActiveCustody(null);
    setModalMode(null);
  };

  const handleAddRow = () => {
    const defaultExpenseAccount =
      activeCustody?.expense_account_code || erpStore.ensureEmployeeCustodyAccounts().expenseCode;
    setDraftLines((prev) => [
      ...prev,
      { ...createEmptyPurchaseLine(prev.length + 1, defaultExpenseAccount), line_type: "expense" },
    ]);
  };

  const handleAddInventoryRow = () => {
    const defaultExpenseAccount =
      activeCustody?.expense_account_code || erpStore.ensureEmployeeCustodyAccounts().expenseCode;
    const defaultWarehouseId = warehouses.find((w) => w.is_default)?.id || warehouses[0]?.id || "";
    setDraftLines((prev) => [
      ...prev,
      {
        ...createEmptyPurchaseLine(prev.length + 1, defaultExpenseAccount),
        line_type: "inventory",
        warehouse_id: defaultWarehouseId,
        unit: "",
      },
    ]);
  };

  const handleChangePurchaseLineType = (lineId: string, lineType: "expense" | "inventory") => {
    const defaultExpenseAccount =
      activeCustody?.expense_account_code || erpStore.ensureEmployeeCustodyAccounts().expenseCode;
    const defaultWarehouseId = warehouses.find((w) => w.is_default)?.id || warehouses[0]?.id || "";
    setDraftLines((prev) =>
      prev.map((line) =>
        line.id === lineId
          ? {
              ...line,
              line_type: lineType,
              account_code: lineType === "expense" ? defaultExpenseAccount : undefined,
              inventory_id: undefined,
              warehouse_id: lineType === "inventory" ? defaultWarehouseId : undefined,
              unit: undefined,
              description: "",
            }
          : line,
      ),
    );
  };

  const handleSelectInventoryItem = (lineId: string, inventoryId: string) => {
    const selectedItem = inventoryItems.find((item) => item.id === inventoryId);
    setDraftLines((prev) =>
      prev.map((line) =>
        line.id === lineId
          ? {
              ...line,
              line_type: "inventory",
              inventory_id: selectedItem?.id || undefined,
              description: selectedItem?.name_ar || "",
              unit: selectedItem?.unit || "",
            }
          : line,
      ),
    );
  };

  const handleCreateInventoryItem = async () => {
    const name = newInventoryItemForm.name_ar.trim();
    const warehouseId =
      newInventoryItemForm.warehouse_id ||
      warehouses.find((w) => w.is_default)?.id ||
      warehouses[0]?.id ||
      "";
    if (!name) {
      toast.error("أدخل اسم الصنف المخزني الجديد.");
      return;
    }
    if (!warehouseId) {
      toast.error("لا يوجد مستودع متاح لاستلام الصنف الجديد.");
      return;
    }
    const duplicate = inventoryItems.find(
      (item) => item.name_ar.trim().toLowerCase() === name.toLowerCase(),
    );
    if (duplicate) {
      toast.error("هذا الصنف موجود بالفعل. اختره من قائمة الأصناف بدل إنشاء نسخة مكررة.");
      return;
    }

    setCreatingInventoryItem(true);
    try {
      const created = await inventoryService.upsertInventoryItem(
        {
          name_ar: name,
          unit: newInventoryItemForm.unit,
          quantity: 0,
          min_level: 0,
          cost: 0,
        },
        undefined,
        warehouseId,
      );
      const refreshed = await inventoryService.getInventory();
      setInventoryItems(refreshed || []);
      const defaultExpenseAccount =
        activeCustody?.expense_account_code || erpStore.ensureEmployeeCustodyAccounts().expenseCode;
      const newLine = {
        ...createEmptyPurchaseLine(draftLines.length + 1, defaultExpenseAccount),
        line_type: "inventory" as const,
        inventory_id: created.id,
        warehouse_id: warehouseId,
        description: created.name_ar,
        unit: created.unit,
      };
      setDraftLines((prev) => [...prev, newLine]);
      setShowNewInventoryItem(false);
      setNewInventoryItemForm({ name_ar: "", unit: "كيلو", warehouse_id: warehouseId });
      toast.success(`تم إنشاء الصنف «${created.name_ar}» بوحدة ${created.unit} وإضافته إلى مشتريات العهدة. ستُضاف الكمية عند اعتماد سند الاستلام.`);
    } catch (err: any) {
      toast.error(err?.message || "تعذر إنشاء الصنف المخزني.");
    } finally {
      setCreatingInventoryItem(false);
    }
  };

  const handleRemoveRow = (lineId: string) => {
    setDraftLines((prev) =>
      prev
        .filter((l) => l.id !== lineId)
        .map((l, idx) => ({ ...l, line_number: idx + 1 })),
    );
  };

  const handleUpdateRow = (
    lineId: string,
    field: keyof EmployeeCustodyPurchaseLine,
    rawValue: string,
  ) => {
    setDraftLines((prev) =>
      prev.map((line) => {
        if (line.id !== lineId) return line;
        if (field === "quantity" || field === "unit_price") {
          const num = Math.max(0, Number(rawValue) || 0);
          const nextQty = field === "quantity" ? num : line.quantity;
          const nextPrice = field === "unit_price" ? num : line.unit_price;
          return {
            ...line,
            [field]: num,
            total: Number((nextQty * nextPrice).toFixed(2)),
          };
        }
        return { ...line, [field]: rawValue };
      }),
    );
  };

  const handleUploadAttachments = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    files.forEach((file) => {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        toast.error(`الملف "${file.name}" يتجاوز الحد المسموح (2 ميجابايت).`);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === "string" ? reader.result : "";
        if (!result) return;
        setDraftAttachments((prev) => [
          ...prev,
          {
            id: `catt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: file.name,
            mime_type: file.type || "application/octet-stream",
            data_url: result,
            size: file.size,
            uploaded_at: new Date().toISOString(),
          },
        ]);
      };
      reader.readAsDataURL(file);
    });

    e.target.value = "";
  };

  const handleRemoveAttachment = (attId: string) => {
    setDraftAttachments((prev) => prev.filter((a) => a.id !== attId));
  };

  const draftPurchasesTotal = useMemo(
    () =>
      Number(
        draftLines.reduce((sum, l) => sum + Number(l.total || 0), 0).toFixed(2),
      ),
    [draftLines],
  );

  const draftDifference = useMemo(() => {
    if (!activeCustody) return 0;
    return Number((Number(activeCustody.amount || 0) - draftPurchasesTotal).toFixed(2));
  }, [activeCustody, draftPurchasesTotal]);

  const handleSavePurchasesIntoCustody = (proceedToSettle = false) => {
    if (!activeCustody) return;
    try {
      const cleanedLines = draftLines.filter(
        (l) => l.description.trim().length > 0 || Number(l.total || 0) > 0,
      );
      const invalidInventoryLine = cleanedLines.find(
        (line) =>
          line.line_type === "inventory" &&
          (!line.inventory_id ||
            !line.warehouse_id ||
            !line.unit ||
            Number(line.quantity || 0) <= 0 ||
            Number(line.unit_price || 0) <= 0),
      );
      if (invalidInventoryLine) {
        throw new Error(
          `أكمل الصنف المخزني والمستودع والوحدة والكمية وسعر الوحدة للسطر رقم ${invalidInventoryLine.line_number || 1}.`,
        );
      }
      const invalidAccountLine = cleanedLines.find(
        (line) =>
          line.line_type !== "inventory" &&
          !expenseAccounts.some(
            (account) => account.code === line.account_code && account.status === "active",
          ),
      );
      if (invalidAccountLine) {
        throw new Error(
          `اختر حساب مصروفات نشطاً للسطر رقم ${invalidAccountLine.line_number || 1} قبل حفظ مشتريات العهدة.`,
        );
      }
      const updated = erpStore.updateEmployeeCustody(activeCustody.id, {
        purpose: editPurpose.trim() || activeCustody.purpose,
        notes: editNotes.trim() || undefined,
        purchase_lines: cleanedLines,
        attachments: draftAttachments,
      });
      toast.success(
        `تم حفظ بيانات ومشتريات العهدة #${updated.custody_number} (${cleanedLines.length} بنود، ${draftAttachments.length} مرفقات) بنجاح`,
      );
      closePurchasesModal();
      if (proceedToSettle) {
        openSettlementModal(updated);
      }
    } catch (err: any) {
      toast.error(err?.message || "تعذر حفظ بيانات العهدة");
    }
  };

  const openSettlementModal = (custody: EmployeeCustody) => {
    setSettlingCustody(custody);
    const preferredTreasury =
      treasuries.find((t) => t.id === custody.treasury_id) ||
      treasuries.find(
        (t) => (t.currency || "").toUpperCase() === (custody.currency || "").toUpperCase(),
      ) ||
      treasuries[0];
    setSettlementTreasuryId(preferredTreasury?.id || custody.treasury_id || "");
    setSettlementExpenseAccountCode(
      custody.expense_account_code || erpStore.ensureEmployeeCustodyAccounts().expenseCode,
    );
    const assetAccounts = (erpStore.getState().accounts || []).filter(
      (account) =>
        account.type === "asset" &&
        account.status === "active" &&
        (Number(account.level) === 4 || (!account.level && account.code.length >= 6)),
    );
    const inventoryAccount =
      assetAccounts.find((account) => account.system_binding === "warehouse_main_value") ||
      assetAccounts.find((account) => account.system_binding === "warehouse_kitchen_value") ||
      assetAccounts.find((account) => /مخزون|مخازن|inventory/i.test(account.name_ar || account.name_en || "")) ||
      assetAccounts.find((account) => String(account.code || "").startsWith("1201")) ||
      assetAccounts[0];
    setSettlementInventoryAccountCode(inventoryAccount?.code || "");
    setAccounts(erpStore.getState().accounts || []);
    setSettlementNotes(custody.settlement_notes || "");
  };

  const ensureCustodyStockReceipt = async (custody: EmployeeCustody): Promise<EmployeeCustody> => {
    const stockLines = (custody.purchase_lines || []).filter(
      (line) => line.line_type === "inventory",
    );
    if (stockLines.length === 0 || custody.inventory_receipt_document_id) return custody;

    const existingDocument = (erpStore.getState().inventoryDocuments || []).find(
      (doc) => String((doc as any).source_custody_id || "") === custody.id,
    );
    if (existingDocument && existingDocument.status === "approved") {
      const updatedExisting = erpStore.updateEmployeeCustody(custody.id, {
        inventory_receipt_document_id: existingDocument.id,
        inventory_receipt_reference: existingDocument.doc_number,
        inventory_received_at: new Date().toISOString(),
      });
      setSettlingCustody(updatedExisting);
      return updatedExisting;
    }

    for (const [index, line] of stockLines.entries()) {
      if (!line.inventory_id || !line.warehouse_id || !line.unit || Number(line.quantity) <= 0) {
        throw new Error(`بيانات الصنف المخزني غير مكتملة في السطر رقم ${line.line_number || index + 1}.`);
      }
      await inventoryService.receiveCustodyStockLine({
        custody_id: custody.id,
        custody_number: custody.custody_number,
        line_id: line.id,
        inventory_id: line.inventory_id,
        warehouse_id: line.warehouse_id,
        quantity: Number(line.quantity),
      });
    }

    const stockItems = await inventoryService.getInventory();
    const receivedByInventory = new Map<string, { quantity: number; totalCost: number; lastPrice: number }>();
    for (const line of stockLines) {
      const inventoryId = String(line.inventory_id || "");
      if (!inventoryId) continue;
      const current = receivedByInventory.get(inventoryId) || {
        quantity: 0,
        totalCost: 0,
        lastPrice: 0,
      };
      const quantity = Number(line.quantity || 0);
      const unitPrice = Number(line.unit_price || 0);
      current.quantity += quantity;
      current.totalCost += quantity * unitPrice;
      current.lastPrice = unitPrice;
      receivedByInventory.set(inventoryId, current);
    }
    for (const [inventoryId, receipt] of receivedByInventory) {
      const item = stockItems.find((entry) => entry.id === inventoryId);
      if (!item) continue;
      const ext = erpStore.getExtendedItem(item.id, undefined);
      const previousAverage = Number(ext.average_cost || item.cost || 0);
      const previousQuantity = Math.max(0, Number(item.quantity || 0) - receipt.quantity);
      const newAverage =
        previousQuantity + receipt.quantity > 0
          ? (previousQuantity * previousAverage + receipt.totalCost) /
            (previousQuantity + receipt.quantity)
          : receipt.lastPrice;
      erpStore.saveExtendedItem(item.id, {
        average_cost: Number(newAverage.toFixed(4)),
        last_purchase_price: receipt.lastPrice,
      });
    }

    const state = erpStore.getState();
    const receiptDoc = erpStore.addInventoryDocument({
      type: "goods_receipt",
      date: new Date().toISOString(),
      branch_id: state.currentBranchId,
      items: stockLines.map((line) => ({
        inventory_id: String(line.inventory_id),
        quantity: Number(line.quantity || 0),
        unit_cost: Number(line.unit_price || 0),
      })),
      notes: `سند استلام مشتريات عهدة #${custody.custody_number} — الموظف: ${custody.employee_name}`,
      status: "approved",
      source_custody_id: custody.id,
    } as any);

    const updated = erpStore.updateEmployeeCustody(custody.id, {
      inventory_receipt_document_id: receiptDoc.id,
      inventory_receipt_reference: receiptDoc.doc_number,
      inventory_received_at: new Date().toISOString(),
    });
    setSettlingCustody(updated);
    const refreshedItems = await inventoryService.getInventory();
    setInventoryItems(refreshedItems || []);
    return updated;
  };

  const handleIssueCustodyPurchaseDocument = async () => {
    if (!settlingCustody) return;
    setIsReceivingCustodyStock(true);
    try {
      const updated = await ensureCustodyStockReceipt(settlingCustody);
      if (updated.inventory_receipt_document_id) {
        toast.success(
          `تم إصدار سند الاستلام المخزني #${updated.inventory_receipt_reference || updated.inventory_receipt_document_id} وتحديث الكميات. لن تُضاف هذه الأصناف مرة أخرى عند التسوية.`,
        );
      } else {
        toast.error("لا توجد أصناف مخزنية في هذه العهدة لإصدار سند استلام.");
      }
    } catch (err: any) {
      toast.error(err?.message || "تعذر إصدار سند مشتريات مخزني للعهدة.");
    } finally {
      setIsReceivingCustodyStock(false);
    }
  };

  const handleApproveAndSettleCustody = async () => {
    if (!settlingCustody || isReceivingCustodyStock) return;
    setIsReceivingCustodyStock(true);
    try {
      const expenseLines = (settlingCustody.purchase_lines || []).filter(
        (line) => line.line_type !== "inventory",
      );
      const stockLines = (settlingCustody.purchase_lines || []).filter(
        (line) => line.line_type === "inventory",
      );
      if (
        expenseLines.length > 0 &&
        !expenseAccounts.some(
          (account) => account.code === settlementExpenseAccountCode && account.status === "active",
        )
      ) {
        throw new Error("اختر حساب مصروفات صحيحاً من دليل الحسابات قبل التسوية.");
      }
      if (stockLines.length > 0) {
        const validInventoryAccount = (erpStore.getState().accounts || []).some(
          (account) =>
            account.code === settlementInventoryAccountCode &&
            account.type === "asset" &&
            account.status === "active",
        );
        if (!validInventoryAccount) {
          throw new Error("اختر حساب أصل نشطاً للمخزون قبل تسوية الأصناف المخزنية.");
        }
      }

      const custodyForSettlement =
        stockLines.length > 0
          ? await ensureCustodyStockReceipt(settlingCustody)
          : settlingCustody;
      const settled = erpStore.settleEmployeeCustody(custodyForSettlement.id, {
        settlement_treasury_id: settlementTreasuryId || custodyForSettlement.treasury_id,
        expense_account_code: settlementExpenseAccountCode,
        inventory_asset_account_code: settlementInventoryAccountCode || undefined,
        settlement_notes: settlementNotes.trim() || undefined,
      });
      toast.success(
        `تمت تسوية العهدة #${settled.custody_number} وترحيل القيد المحاسبي #${settled.settlement_journal_reference || ""} بنجاح`,
      );
      setSettlingCustody(null);
      printEmployeeCustodyDocument(settled);
    } catch (err: any) {
      toast.error(err?.message || "تعذر إتمام تسوية العهدة");
    } finally {
      setIsReceivingCustodyStock(false);
    }
  };

  const selectedSettlementTreasury = treasuries.find((t) => t.id === settlementTreasuryId);
  const settlingDiff = settlingCustody
    ? Number(
        (
          Number(settlingCustody.amount || 0) -
          Number(settlingCustody.total_purchases || 0)
        ).toFixed(2),
      )
    : 0;
  const settlingAbsDiff = Math.abs(settlingDiff);

  return (
    <Card className="rounded-2xl border border-amber-500/30 bg-card p-4 sm:p-5 shadow-xs print:hidden">
      {/* Header matching the Open Shifts display box */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border/70">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400">
            <Wallet className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base sm:text-lg font-black text-foreground">
                العهد المسلّمة للموظفين (Employee Custodies)
              </h3>
              <span className="text-[11px] font-black px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 tabular-nums">
                {openCustodies.length} مفتوحة
              </span>
              {settledCustodies.length > 0 && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 tabular-nums">
                  {settledCustodies.length} مُسوّاة
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              متابعة العهد النقدية المسلّمة، تسجيل المشتريات والمستندات بنفس عملة العهدة، والتسوية والترحيل المحاسبي التلقائي
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {openTotalsByCurrency.length > 0 && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-muted/60 border border-border text-xs font-black tabular-nums">
              <span className="text-muted-foreground font-bold">إجمالي العهد المفتوحة:</span>
              {openTotalsByCurrency.map(([curr, total]) => (
                <span key={curr} className="text-amber-700 dark:text-amber-300">
                  {formatMoney(total, curr)}
                </span>
              ))}
            </div>
          )}

          {onOpenDisburseVoucher && (
            <Button
              type="button"
              size="sm"
              onClick={onOpenDisburseVoucher}
              className="gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black text-xs h-9"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>صرف عهدة جديدة (سند صرف)</span>
            </Button>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex items-center justify-between gap-2 flex-wrap py-3">
        <div className="inline-flex items-center rounded-xl border border-border bg-muted/40 p-1 gap-1">
          {[
            { key: "open" as const, label: `العهد المفتوحة (${openCustodies.length})` },
            { key: "settled" as const, label: `العهد المُسوّاة (${settledCustodies.length})` },
            { key: "all" as const, label: `الكل (${custodies.length})` },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`px-3 py-1 rounded-lg text-xs font-black transition-all cursor-pointer ${
                statusFilter === tab.key
                  ? "bg-background text-foreground shadow-xs border border-border/60"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Custodies Cards Grid */}
      {visibleCustodies.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-muted/20 py-8 px-4 text-center">
          <Briefcase className="w-8 h-8 text-muted-foreground/50 mx-auto mb-2" />
          <p className="text-sm font-black text-foreground">
            {statusFilter === "open"
              ? "لا توجد عهد مفتوحة حالياً"
              : statusFilter === "settled"
                ? "لا توجد عهد مُسوّاة بعد"
                : "لم يتم صرف أي عهد موظفين بعد"}
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            لصرف عهدة جديدة، افتح «إصدار سند مالي ← سند صرف»، اختر الموظف ثم حدّد خيار «صرف عهدة موظف».
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {visibleCustodies.map((custody) => {
            const isSettled = custody.status === "settled";
            const diff = Number(
              (Number(custody.amount || 0) - Number(custody.total_purchases || 0)).toFixed(2),
            );
            const absDiff = Math.abs(diff);

            return (
              <div
                key={custody.id}
                className={`rounded-xl border p-4 transition-all ${
                  isSettled
                    ? "border-emerald-500/30 bg-emerald-500/5"
                    : "border-border bg-background hover:border-amber-500/50"
                }`}
              >
                {/* Top row: Employee & Status */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-mono font-black text-amber-700 dark:text-amber-300 bg-amber-500/10 px-2 py-0.5 rounded-md border border-amber-500/20">
                        {custody.custody_number}
                      </span>
                      <span
                        className={`text-[11px] font-black px-2 py-0.5 rounded-md border ${
                          isSettled
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                            : "bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/25"
                        }`}
                      >
                        {isSettled ? "مُسوّاة ومُرحّلة" : "مفتوحة قيد التنفيذ"}
                      </span>
                    </div>
                    <h4 className="text-sm font-black text-foreground mt-1.5 truncate">
                      {custody.employee_name}
                    </h4>
                    <p className="text-xs text-muted-foreground truncate mt-0.5">
                      {custody.purpose}
                    </p>
                  </div>
                  <div className="text-left shrink-0">
                    <div className="text-[10px] font-bold text-muted-foreground">
                      تاريخ الصرف
                    </div>
                    <div className="text-xs font-bold text-foreground tabular-nums">
                      {new Date(custody.created_at).toLocaleDateString("ar-EG")}
                    </div>
                    {custody.voucher_reference && (
                      <div className="text-[10px] font-mono text-muted-foreground mt-0.5">
                        سند #{custody.voucher_reference}
                      </div>
                    )}
                  </div>
                </div>

                {/* Financial Figures Strip */}
                <div className="grid grid-cols-3 gap-2 mt-3 p-2.5 rounded-xl bg-muted/40 border border-border/60 text-center">
                  <div>
                    <div className="text-[10px] font-bold text-muted-foreground">مبلغ العهدة</div>
                    <div className="text-xs sm:text-sm font-black text-foreground tabular-nums mt-0.5">
                      {formatMoney(custody.amount, custody.currency)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold text-muted-foreground">
                      المشتريات ({custody.purchase_lines?.length || 0})
                    </div>
                    <div className="text-xs sm:text-sm font-black text-blue-600 dark:text-blue-400 tabular-nums mt-0.5">
                      {formatMoney(custody.total_purchases || 0, custody.currency)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold text-muted-foreground">
                      {diff > 0.005
                        ? "متبقي للخزينة"
                        : diff < -0.005
                          ? "مستحق للموظف"
                          : "الفرق"}
                    </div>
                    <div
                      className={`text-xs sm:text-sm font-black tabular-nums mt-0.5 ${
                        diff > 0.005
                          ? "text-emerald-600 dark:text-emerald-400"
                          : diff < -0.005
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-foreground"
                      }`}
                    >
                      {formatMoney(absDiff, custody.currency)}
                    </div>
                  </div>
                </div>

                {/* Metadata Chips */}
                <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] text-muted-foreground mt-2.5">
                  <div className="flex items-center gap-3 flex-wrap">
                    <span>الخزينة: {custody.treasury_name}</span>
                    <span className="inline-flex items-center gap-1">
                      <Paperclip className="w-3 h-3" />
                      {custody.attachments?.length || 0} مستندات
                    </span>
                    {custody.inventory_receipt_reference && (
                      <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                        سند استلام مخزني #{custody.inventory_receipt_reference}
                      </span>
                    )}
                    {custody.settlement_journal_reference && (
                      <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                        قيد #{custody.settlement_journal_reference}
                      </span>
                    )}
                  </div>
                </div>

                {/* Action Buttons: Record Purchases, Edit, Settle, Print */}
                <div className="flex items-center gap-2 flex-wrap mt-3 pt-3 border-t border-border/60">
                  {!isSettled && (
                    <>
                      {!custody.inventory_receipt_document_id && (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="default"
                            onClick={() => openPurchasesOrEditModal(custody, "purchases")}
                            className="gap-1.5 text-xs font-black h-8 rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
                          >
                            <ShoppingBag className="w-3.5 h-3.5" />
                            <span>تسجيل المشتريات</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => openPurchasesOrEditModal(custody, "edit")}
                            className="gap-1 text-xs font-bold h-8 rounded-lg"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>تعديل</span>
                          </Button>
                        </>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => openSettlementModal(custody)}
                        className="gap-1.5 text-xs font-black h-8 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>تسوية العهدة</span>
                      </Button>
                    </>
                  )}

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => printEmployeeCustodyDocument(custody)}
                    className="gap-1 text-xs font-bold h-8 rounded-lg mr-auto"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>طباعة المستند</span>
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 1: RECORD PURCHASES (NUMBERED INVOICE ROWS) & ATTACHMENTS / EDIT */}
      {/* ===================================================================== */}
      {activeCustody && modalMode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-3 sm:p-5 overflow-y-auto"
          dir="rtl"
        >
          <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-border bg-muted/30 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-mono font-black px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                    {activeCustody.custody_number}
                  </span>
                  <h3 className="text-base sm:text-lg font-black text-foreground">
                    {modalMode === "purchases"
                      ? `تسجيل مشتريات ومستندات العهدة — ${activeCustody.employee_name}`
                      : `تعديل بيانات العهدة — ${activeCustody.employee_name}`}
                  </h3>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  قيمة العهدة: <strong className="text-foreground tabular-nums">{formatMoney(activeCustody.amount, activeCustody.currency)}</strong> — جميع بنود المشتريات تُسجّل بنفس عملة العهدة ({activeCustody.currency})
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={closePurchasesModal}
                className="rounded-xl shrink-0"
              >
                <X className="w-5 h-5" />
              </Button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Custody Purpose & Notes */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-black text-foreground">بيان / غرض العهدة</label>
                  <Input
                    value={editPurpose}
                    onChange={(e) => setEditPurpose(e.target.value)}
                    placeholder="مثال: مشتريات طوارئ للمطبخ / مستلزمات صيانة..."
                    className="h-9 text-xs font-bold rounded-xl"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-black text-foreground">ملاحظات إضافية على العهدة</label>
                  <Input
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    placeholder="أي ملاحظات توثيقية..."
                    className="h-9 text-xs rounded-xl"
                  />
                </div>
              </div>

              {/* Numbered Invoice-Style Purchase Rows */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <h4 className="text-sm font-black text-foreground flex items-center gap-1.5">
                      <Receipt className="w-4 h-4 text-blue-600" />
                      <span>كشف المشتريات (أسطر مرقمة كفاتورة بعملة {activeCustody.currency})</span>
                    </h4>
                    <p className="text-[11px] text-muted-foreground">
                      أضف المصروفات أو الأصناف المخزنية؛ وستُضاف كميات المخزون عند إصدار سند الاستلام أو اعتماد التسوية.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleAddRow}
                      className="gap-1.5 h-8 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>سطر مصروف</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleAddInventoryRow}
                      className="gap-1.5 h-8 rounded-xl text-xs font-black"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>صنف مخزني</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setShowNewInventoryItem((value) => !value)}
                      className="gap-1.5 h-8 rounded-xl text-xs font-black"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>إضافة صنف جديد</span>
                    </Button>
                  </div>
                </div>

                {showNewInventoryItem && (
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-3">
                    <div className="text-xs font-black text-foreground">تعريف صنف مخزني جديد</div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-muted-foreground">اسم الصنف</label>
                        <Input
                          value={newInventoryItemForm.name_ar}
                          onChange={(e) =>
                            setNewInventoryItemForm((prev) => ({ ...prev, name_ar: e.target.value }))
                          }
                          placeholder="مثال: زيت طهي"
                          className="h-9 text-xs rounded-lg"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-muted-foreground">وحدة القياس</label>
                        <select
                          value={newInventoryItemForm.unit}
                          onChange={(e) =>
                            setNewInventoryItemForm((prev) => ({ ...prev, unit: e.target.value }))
                          }
                          className="w-full h-9 px-2 rounded-lg border border-input bg-background text-xs font-bold"
                        >
                          {["كيلو", "جرام", "لتر", "مل", "زجاجة", "قطعة", "عبوة", "كرتونة", "كيس", "جالون", "صندوق", "حبة", "متر", "رول", "طبق", "زوج", "ربطة"].map((unit) => (
                            <option key={unit} value={unit}>{unit}</option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-muted-foreground">المخزن المستلم</label>
                        <select
                          value={newInventoryItemForm.warehouse_id}
                          onChange={(e) =>
                            setNewInventoryItemForm((prev) => ({ ...prev, warehouse_id: e.target.value }))
                          }
                          className="w-full h-9 px-2 rounded-lg border border-input bg-background text-xs font-bold"
                        >
                          <option value="">اختر المخزن...</option>
                          {warehouses.map((warehouse) => (
                            <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 justify-end">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setShowNewInventoryItem(false)}
                        className="h-8 rounded-lg text-xs"
                      >
                        إلغاء
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleCreateInventoryItem}
                        disabled={creatingInventoryItem}
                        className="h-8 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black"
                      >
                        {creatingInventoryItem ? "جارٍ الحفظ..." : "حفظ الصنف وإضافته للمشتريات"}
                      </Button>
                    </div>
                  </div>
                )}

                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-muted/60 text-muted-foreground border-b border-border">
                        <th className="p-2 text-center font-black w-10">#</th>
                        <th className="p-2 text-right font-black min-w-[230px]">نوع البند / الصنف أو المصروف</th>
                        <th className="p-2 text-right font-black min-w-[210px]">الحساب أو المخزن</th>
                        <th className="p-2 text-center font-black w-28">رقم الفاتورة</th>
                        <th className="p-2 text-center font-black w-32">التاريخ</th>
                        <th className="p-2 text-center font-black w-20">الوحدة</th>
                        <th className="p-2 text-center font-black w-20">الكمية</th>
                        <th className="p-2 text-center font-black w-28">
                          السعر ({activeCustody.currency})
                        </th>
                        <th className="p-2 text-center font-black w-28">
                          الإجمالي ({activeCustody.currency})
                        </th>
                        <th className="p-2 text-center font-black w-10"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {draftLines.map((line, index) => (
                        <tr key={line.id} className="hover:bg-muted/20">
                          <td className="p-2 text-center font-mono font-black text-muted-foreground">
                            {index + 1}
                          </td>
                          <td className="p-1.5 min-w-[230px]">
                            <div className="space-y-1">
                              <select
                                value={line.line_type || "expense"}
                                onChange={(e) =>
                                  handleChangePurchaseLineType(line.id, e.target.value as "expense" | "inventory")
                                }
                                className="w-full h-7 px-2 rounded-lg border border-input bg-background text-[10px] font-black"
                              >
                                <option value="expense">مصروف / مشتريات عادية</option>
                                <option value="inventory">صنف مخزني</option>
                              </select>
                              {line.line_type === "inventory" ? (
                                <select
                                  value={line.inventory_id || ""}
                                  onChange={(e) => handleSelectInventoryItem(line.id, e.target.value)}
                                  className="w-full h-8 px-2 rounded-lg border border-input bg-background text-xs font-bold"
                                >
                                  <option value="">اختر الصنف المخزني...</option>
                                  {inventoryItems.map((item) => (
                                    <option key={item.id} value={item.id}>{item.name_ar} — {item.unit}</option>
                                  ))}
                                </select>
                              ) : (
                                <Input
                                  value={line.description}
                                  onChange={(e) =>
                                    handleUpdateRow(line.id, "description", e.target.value)
                                  }
                                  placeholder={`وصف البند رقم ${index + 1}...`}
                                  className="h-8 text-xs font-bold rounded-lg"
                                />
                              )}
                            </div>
                          </td>
                          <td className="p-1.5 min-w-[210px]">
                            {line.line_type === "inventory" ? (
                              <select
                                value={line.warehouse_id || ""}
                                onChange={(e) =>
                                  setDraftLines((prev) =>
                                    prev.map((draftLine) =>
                                      draftLine.id === line.id
                                        ? { ...draftLine, warehouse_id: e.target.value }
                                        : draftLine,
                                    ),
                                  )
                                }
                                className="w-full h-8 px-2 rounded-lg border border-input bg-background text-xs font-bold"
                              >
                                <option value="">اختر المخزن...</option>
                                {warehouses.map((warehouse) => (
                                  <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>
                                ))}
                              </select>
                            ) : (
                              <AccountSearchSelect
                                value={line.account_code || activeCustody.expense_account_code || "31010165"}
                                onChange={(code) => handleUpdateRow(line.id, "account_code", code)}
                                accounts={expenseAccounts}
                                level4Only={true}
                                compact={true}
                                ariaLabel={`حساب المصروف للسطر ${index + 1}`}
                                placeholder="اختر حساب المصروف..."
                              />
                            )}
                          </td>
                          <td className="p-1.5">
                            <Input
                              value={line.receipt_number || ""}
                              onChange={(e) =>
                                handleUpdateRow(line.id, "receipt_number", e.target.value)
                              }
                              placeholder="INV-001"
                              className="h-8 text-xs font-mono text-center rounded-lg"
                            />
                          </td>
                          <td className="p-1.5">
                            <Input
                              type="date"
                              value={line.purchase_date || ""}
                              onChange={(e) =>
                                handleUpdateRow(line.id, "purchase_date", e.target.value)
                              }
                              className="h-8 text-xs rounded-lg"
                            />
                          </td>
                          <td className="p-2 text-center">
                            {line.line_type === "inventory" ? (
                              <span className="inline-flex min-w-12 justify-center rounded-md bg-emerald-500/10 px-2 py-1 text-[11px] font-black text-emerald-700 dark:text-emerald-300">
                                {line.unit || "—"}
                              </span>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="p-1.5">
                            <Input
                              type="number"
                              min="0"
                              step="0.01"
                              value={line.quantity}
                              onChange={(e) =>
                                handleUpdateRow(line.id, "quantity", e.target.value)
                              }
                              className="h-8 text-xs font-mono text-center font-bold rounded-lg"
                            />
                          </td>
                          <td className="p-1.5">
                            <Input
                              type="number"
                              min="0"
                              step="0.01"
                              value={line.unit_price}
                              onChange={(e) =>
                                handleUpdateRow(line.id, "unit_price", e.target.value)
                              }
                              className="h-8 text-xs font-mono text-center font-bold rounded-lg"
                            />
                          </td>
                          <td className="p-2 text-center font-mono font-black text-foreground tabular-nums">
                            {Number(line.total || 0).toLocaleString("en-US", {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </td>
                          <td className="p-1.5 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveRow(line.id)}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-500/10 cursor-pointer"
                              title="حذف السطر"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Supporting Documents / Receipts Upload */}
              <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <h4 className="text-sm font-black text-foreground flex items-center gap-1.5">
                      <Paperclip className="w-4 h-4 text-amber-600" />
                      <span>مستندات وفواتير المشتريات ({draftAttachments.length})</span>
                    </h4>
                    <p className="text-[11px] text-muted-foreground">
                      ارفع صور الفواتير أو ملفات PDF ليتم حفظها داخل العهدة وطباعتها مع مستند التسوية
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept="image/*,.pdf"
                      onChange={handleUploadAttachments}
                      className="hidden"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => fileInputRef.current?.click()}
                      className="gap-1.5 h-8 rounded-xl text-xs font-black"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>رفع مستندات / صور فواتير</span>
                    </Button>
                    <ScannerTriggerButton
                      compact
                      documentContextLabel="فواتير ومستندات العهدة"
                      onScannedPages={(pages) => {
                        const mapped: EmployeeCustodyAttachment[] = pages.map((p) => ({
                          id: p.id,
                          name: p.name,
                          mime_type: p.mimeType,
                          data_url: p.dataUrl,
                          size: p.size,
                          uploaded_at: p.scannedAt,
                        }));
                        setDraftAttachments((prev) => [...prev, ...mapped]);
                        toast.success(`تمت إضافة ${mapped.length} ورقة ممسوحة من السكانر`);
                      }}
                    />
                  </div>
                </div>

                {draftAttachments.length > 0 && (
                  <ScannedDocumentsStrip
                    documentContextLabel="فواتير ومستندات العهدة"
                    items={draftAttachments.map((att) => ({
                      id: att.id,
                      name: att.name,
                      dataUrl: att.data_url,
                      mimeType: att.mime_type,
                    }))}
                    onChangeItems={(nextItems) => {
                      setDraftAttachments(
                        nextItems.map((ni) => ({
                          id: ni.id,
                          name: ni.name,
                          mime_type: ni.mimeType || "image/png",
                          data_url: ni.dataUrl,
                          size: Math.round((ni.dataUrl.length * 3) / 4),
                          uploaded_at: new Date().toISOString(),
                        })),
                      );
                    }}
                  />
                )}
              </div>

              {/* Live Financial Reconciliation Summary */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl border border-border bg-background p-3">
                  <div className="text-[11px] font-bold text-muted-foreground">مبلغ العهدة المنصرف</div>
                  <div className="text-base font-black text-foreground tabular-nums mt-0.5">
                    {formatMoney(activeCustody.amount, activeCustody.currency)}
                  </div>
                </div>
                <div className="rounded-xl border border-blue-500/30 bg-blue-500/5 p-3">
                  <div className="text-[11px] font-bold text-blue-700 dark:text-blue-300">
                    إجمالي المشتريات المسجلة
                  </div>
                  <div className="text-base font-black text-blue-700 dark:text-blue-300 tabular-nums mt-0.5">
                    {formatMoney(draftPurchasesTotal, activeCustody.currency)}
                  </div>
                </div>
                <div
                  className={`rounded-xl border p-3 ${
                    draftDifference > 0.005
                      ? "border-emerald-500/40 bg-emerald-500/10"
                      : draftDifference < -0.005
                        ? "border-rose-500/40 bg-rose-500/10"
                        : "border-border bg-muted/40"
                  }`}
                >
                  <div className="text-[11px] font-bold text-foreground">
                    {draftDifference > 0.005
                      ? "المتبقي (يرد إلى الخزينة عند التسوية)"
                      : draftDifference < -0.005
                        ? "الفرق (يُصرف للموظف عند التسوية)"
                        : "متطابق تماماً بدون فرق"}
                  </div>
                  <div className="text-base font-black text-foreground tabular-nums mt-0.5">
                    {formatMoney(Math.abs(draftDifference), activeCustody.currency)}
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-between gap-2 flex-wrap px-5 py-3.5 border-t border-border bg-muted/30 shrink-0">
              <Button
                type="button"
                variant="outline"
                onClick={closePurchasesModal}
                className="rounded-xl font-bold text-xs"
              >
                إلغاء
              </Button>
              <div className="flex items-center gap-2 flex-wrap">
                <Button
                  type="button"
                  onClick={() => handleSavePurchasesIntoCustody(false)}
                  className="gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>حفظ المشتريات والمستندات في العهدة</span>
                </Button>
                <Button
                  type="button"
                  onClick={() => handleSavePurchasesIntoCustody(true)}
                  className="gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs"
                >
                  <Scale className="w-4 h-4" />
                  <span>حفظ والانتقال لتسوية العهدة</span>
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 2: CUSTODY SETTLEMENT CONFIRMATION & AUTOMATIC ACCOUNTING       */}
      {/* ===================================================================== */}
      {settlingCustody && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-3 sm:p-5 overflow-y-auto"
          dir="rtl"
        >
          <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-border bg-muted/30 shrink-0">
              <div>
                <h3 className="text-base sm:text-lg font-black text-foreground flex items-center gap-2">
                  <Scale className="w-5 h-5 text-emerald-600" />
                  <span>تسوية وإقفال العهدة #{settlingCustody.custody_number}</span>
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  الموظف: <strong className="text-foreground">{settlingCustody.employee_name}</strong>
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setSettlingCustody(null)}
                className="rounded-xl"
              >
                <X className="w-5 h-5" />
              </Button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Auto-Calculated Breakdown */}
              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="rounded-xl border border-border bg-muted/30 p-3">
                  <div className="text-[11px] font-bold text-muted-foreground">قيمة العهدة</div>
                  <div className="text-sm font-black text-foreground tabular-nums mt-1">
                    {formatMoney(settlingCustody.amount, settlingCustody.currency)}
                  </div>
                </div>
                <div className="rounded-xl border border-blue-500/30 bg-blue-500/5 p-3">
                  <div className="text-[11px] font-bold text-blue-700 dark:text-blue-300">
                    إجمالي المشتريات
                  </div>
                  <div className="text-sm font-black text-blue-700 dark:text-blue-300 tabular-nums mt-1">
                    {formatMoney(settlingCustody.total_purchases || 0, settlingCustody.currency)}
                  </div>
                </div>
                <div className="rounded-xl border border-border bg-muted/30 p-3">
                  <div className="text-[11px] font-bold text-muted-foreground">صافي الفرق</div>
                  <div className="text-sm font-black text-foreground tabular-nums mt-1">
                    {formatMoney(settlingAbsDiff, settlingCustody.currency)}
                  </div>
                </div>
              </div>

              {/* Clear Financial Decision Explanation for Explicit Approval */}
              <div
                className={`rounded-xl border-2 p-4 space-y-1.5 ${
                  settlingDiff > 0.005
                    ? "border-emerald-500/60 bg-emerald-500/10 text-emerald-950 dark:text-emerald-100"
                    : settlingDiff < -0.005
                      ? "border-amber-500/60 bg-amber-500/10 text-amber-950 dark:text-amber-100"
                      : "border-sky-500/50 bg-sky-500/10 text-sky-950 dark:text-sky-100"
                }`}
              >
                <div className="text-xs font-black uppercase tracking-wide">
                  إجراء التسوية المالية المطلوب الموافقة عليه:
                </div>
                <p className="text-sm font-black leading-relaxed">
                  {settlingDiff > 0.005
                    ? `سيتم توريد / إيداع المبلغ المتبقي وقدره (${formatMoney(settlingAbsDiff, settlingCustody.currency)}) أوتوماتيكياً إلى خزينة «${selectedSettlementTreasury?.name_ar || settlingCustody.treasury_name}».`
                    : settlingDiff < -0.005
                      ? `المشتريات تتجاوز مبلغ العهدة — سيتم صرف الفرق المستحق للموظف «${settlingCustody.employee_name}» وقدره (${formatMoney(settlingAbsDiff, settlingCustody.currency)}) أوتوماتيكياً من خزينة «${selectedSettlementTreasury?.name_ar || settlingCustody.treasury_name}».`
                      : `إجمالي المشتريات مطابق تماماً لقيمة العهدة (0.00 ${settlingCustody.currency}) — سيتم إقفال العهدة دون أي حركة نقدية إضافية.`}
                </p>
                <p className="text-[11px] opacity-85">
                  البنود العادية تُرحّل إلى حساب المصروف المحدد، أما الأصناف المخزنية فتُرحّل إلى حساب أصل المخزون بعد إصدار سند الاستلام. تُضاف الكميات مرة واحدة فقط، ويظل قيد تسوية العهدة متزنًا.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-black text-foreground">
                  الحساب الافتراضي لبنود المشتريات القديمة أو غير المحددة
                </label>
                <AccountSearchSelect
                  value={settlementExpenseAccountCode}
                  onChange={setSettlementExpenseAccountCode}
                  accounts={expenseAccounts}
                  level4Only={true}
                  compact={true}
                  ariaLabel="حساب المصروفات الافتراضي لتسوية العهدة"
                  placeholder="ابحث برقم أو اسم حساب المصروف..."
                />
              </div>

              {(settlingCustody.purchase_lines || []).some((line) => line.line_type === "inventory") && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="space-y-0.5">
                      <div className="text-xs font-black text-foreground">استلام الأصناف المخزنية من مشتريات العهدة</div>
                      <p className="text-[11px] text-muted-foreground">
                        {settlingCustody.inventory_receipt_reference
                          ? `تم إصدار سند الاستلام #${settlingCustody.inventory_receipt_reference} وتسجيل الكميات.`
                          : "سيتم إنشاء سند استلام مخزني وزيادة الكميات عند الضغط على زر الإصدار أو اعتماد التسوية."}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleIssueCustodyPurchaseDocument}
                      disabled={isReceivingCustodyStock || Boolean(settlingCustody.inventory_receipt_document_id)}
                      className="h-8 rounded-lg text-xs font-black"
                    >
                      {isReceivingCustodyStock
                        ? "جارٍ تسجيل الاستلام..."
                        : settlingCustody.inventory_receipt_reference
                          ? "تم إصدار سند الاستلام"
                          : "إصدار سند مشتريات مخزني"}
                    </Button>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-black text-foreground">حساب أصل المخزون</label>
                    <AccountSearchSelect
                      value={settlementInventoryAccountCode}
                      onChange={setSettlementInventoryAccountCode}
                      accounts={inventoryAssetAccounts}
                      level4Only={true}
                      compact={true}
                      ariaLabel="حساب أصل المخزون لتسوية العهدة"
                      placeholder="اختر حساب أصل المخزون..."
                    />
                  </div>
                </div>
              )}

              {/* Settlement Treasury Selector */}
              {settlingAbsDiff > 0.005 && (
                <div className="space-y-1.5">
                  <label className="text-xs font-black text-foreground">
                    {settlingDiff > 0.005
                      ? "الخزينة المستلمة لباقي العهدة"
                      : "الخزينة التي سيتم صرف الفرق منها للموظف"}
                  </label>
                  <select
                    value={settlementTreasuryId}
                    onChange={(e) => setSettlementTreasuryId(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-input bg-background text-xs font-bold text-foreground"
                  >
                    {treasuries.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name_ar} ({t.currency}) — الرصيد:{" "}
                        {Number(t.balance || 0).toLocaleString("en-US")}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Settlement Notes */}
              <div className="space-y-1.5">
                <label className="text-xs font-black text-foreground">
                  ملاحظات التسوية (اختياري)
                </label>
                <Input
                  value={settlementNotes}
                  onChange={(e) => setSettlementNotes(e.target.value)}
                  placeholder="مثال: تم استلام الفواتير الأصلية ومطابقة النقدية..."
                  className="h-9 text-xs rounded-xl"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-t border-border bg-muted/30 shrink-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setSettlingCustody(null)}
                className="rounded-xl font-bold text-xs"
              >
                إلغاء
              </Button>
              <Button
                type="button"
                onClick={handleApproveAndSettleCustody}
                disabled={isReceivingCustodyStock}
                className="gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs"
              >
                <Printer className="w-4 h-4" />
                <span>{isReceivingCustodyStock ? "جارٍ اعتماد الاستلام والتسوية..." : "موافقة وتسوية العهدة وطباعة المستند"}</span>
              </Button>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
