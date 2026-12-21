import React, { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  erpStore,
  Voucher,
  Account,
  Treasury,
  Supplier,
  ParkCustomer,
  Employee,
  MallShop,
  VoucherPurchaseItem,
  VoucherSplitLine,
  isLevel4Account,
} from "../../shared/services/erpStore";
import { localWarehouseStore } from "../../features/inventory/services/warehouseStore";
import { inventoryService } from "../../features/inventory/services/inventoryService";
import { InventoryItem } from "../../shared/types";
import { AccountSearchSelect } from "../AccountSearchSelect";
import { DailyExpenseBatchModal } from "./DailyExpenseBatchModal";
import {
  Receipt,
  Plus,
  Search,
  ArrowUpRight,
  ArrowDownLeft,
  ArrowLeftRight,
  CheckCircle2,
  XCircle,
  Clock,
  Wallet,
  Building2,
  FileText,
  FileSpreadsheet,
  Trash2,
  Printer,
  Filter,
  DollarSign,
  TrendingUp,
  TrendingDown,
  AlertCircle,
  RotateCcw,
  BookOpen,
  Tag,
  Landmark,
  Edit3,
  History,
  Package,
  Truck,
  UserPlus,
  Users,
  PackagePlus,
  ShoppingBag,
  Sparkles,
  Utensils,
  Camera,
  Loader2,
  MessageCircle,
  Briefcase,
  Paperclip,
  Upload,
  Store,
  Banknote,
} from "lucide-react";
import { toast } from "sonner";
import { DenominationBreakdownGrid } from "./DenominationBreakdownGrid";
import {
  DenominationCounts,
  createEmptyDenominationCounts,
  formatDenominationsSummaryAr,
  getDenominationBreakdown,
  hasAnyDenominations,
  normalizeDenominationCounts,
} from "../../shared/utils/cashDenominations";
import { ScannerTriggerButton } from "../shared/ScannerTriggerButton";
import { ScannedDocumentsStrip } from "../shared/ScannedDocumentsStrip";
import {
  parseAttachmentFieldToList,
  serializeAttachmentListToField,
} from "../../shared/services/documentScannerService";
import {
  printAccountingDocument,
  printHalfA4VoucherDocument,
} from "../../shared/utils/printAccountingDocument";
import { ViewModeToggle, useViewMode } from "../ui/view-mode-toggle";
import { PhoneWithCountryCodeInput } from "../ui/phone-country-input";
import {
  buildVoucherWhatsAppMessage,
  extractManualVoucherStatement,
  normalizeWhatsAppPhone,
} from "../../shared/utils/phoneCountryCode";
import { openWhatsAppConversation } from "../../shared/utils/mallWhatsApp";
import { translator } from "../../shared/services/translationService";
import { postAiEndpoint } from "../../shared/services/aiClient";
import {
  fileToBase64Payload,
  matchInventoryItemByName,
  normalizeArabicText,
  normalizeUnit,
} from "../../shared/services/aiImportUtils";

import { exportSheetsToXlsx } from "../../shared/utils/financialReportDates";
import { getVoucherDisplayReferenceNumber } from "../../shared/utils/voucherIdentity";

function exportRowsToExcelCsv(filename: string, headers: string[], rows: string[][]) {
  const mappedRows = rows.map((r) => {
    const obj: Record<string, string | number> = {};
    headers.forEach((h, idx) => {
      obj[h] = r[idx] ?? "";
    });
    return obj;
  });
  const baseName = filename.replace(/\.csv$/i, "").replace(/\.xlsx$/i, "");
  exportSheetsToXlsx(baseName, [{ name: "سجل السندات", rows: mappedRows }]);
}

function printProfessionalReport(opts: {
  title: string;
  subtitle?: string;
  topSummaryHtml?: string;
  summaryCards?: Array<{ label: string; value: string }>;
  columns: string[];
  rows: string[][];
  noTranslateColumns?: string[];
  landscape?: boolean;
}) {
  const cols = opts.columns.map((label, idx) => ({
    key: `col_${idx}`,
    label,
    align: "right" as const,
  }));
  const mappedRows = opts.rows.map((r) => {
    const rec: Record<string, string> = {};
    r.forEach((cell, idx) => {
      rec[`col_${idx}`] = String(cell ?? "");
    });
    return rec;
  });
  printAccountingDocument({
    title: opts.title,
    subtitle: opts.subtitle,
    topSummaryHtml: opts.topSummaryHtml,
    columns: cols,
    rows: mappedRows,
    metaItems: opts.summaryCards,
    noTranslateColumns: opts.noTranslateColumns,
    landscape: opts.landscape,
  });
}

export type VoucherDepartmentKey = "mall" | "park" | "restaurant" | "admin";

interface DepartmentPreset {
  key: VoucherDepartmentKey;
  label: string;
  entityTitle: string;
  entityTitleEn: string;
  costCenter: string;
  badgeClass: string;
  defaultPaymentCategories: Array<{ name: string; account_code: string }>;
  defaultReceiptCategories: Array<{ name: string; account_code: string }>;
}

const DEPARTMENT_PRESETS: Record<VoucherDepartmentKey, DepartmentPreset> = {
  restaurant: {
    key: "restaurant",
    label: "المطعم",
    entityTitle: "مطعم جوبا",
    entityTitleEn: "Juba Restaurant",
    costCenter: "المطعم (Restaurant)",
    badgeClass: "bg-orange-50 text-orange-700 border-orange-200",
    defaultPaymentCategories: [
      { name: "شراء خامات ومواد", account_code: "31010100" },
      { name: "رواتب وأجور الموظفين", account_code: "31010110" },
      { name: "كهرباء ومياه وطاقة", account_code: "31010145" },
      { name: "صيانة وتشغيل ومعدات", account_code: "31010170" },
      { name: "ضيافة ونظافة", account_code: "31010160" },
      { name: "دعاية، إعلانات وتسويق", account_code: "31020310" },
      { name: "مصروفات نثرية وإدارية", account_code: "31010160" },
    ],
    defaultReceiptCategories: [
      { name: "إيراد مبيعات المطعم", account_code: "43010000" },
      { name: "إيرادات تشغيل بوفيهات وحفلات خارجية", account_code: "43020300" },
      { name: "إيرادات تدوير ومبيعات فرعية", account_code: "43020200" },
      { name: "تسوية عهد وأمانات", account_code: "41010110" },
    ],
  },
  mall: {
    key: "mall",
    label: "المول التجاري",
    entityTitle: "جوبا مول",
    entityTitleEn: "Juba Mall",
    costCenter: "المول التجاري (Mall)",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
    defaultPaymentCategories: [
      { name: "صيانة وتشغيل ومعدات", account_code: "31010170" },
      { name: "كهرباء ومياه وطاقة", account_code: "31010145" },
      { name: "رواتب وأجور الموظفين", account_code: "31010110" },
      { name: "ضيافة ونظافة", account_code: "31010160" },
      { name: "إيجار العقارات والفروع", account_code: "31010140" },
      { name: "مصروفات نثرية وإدارية", account_code: "31010160" },
    ],
    defaultReceiptCategories: [
      { name: "إيراد إيجارات المول", account_code: "43010100" },
      { name: "إيرادات تأجير محلات المول", account_code: "41020100" },
      { name: "إيرادات محلات السنترال بوب", account_code: "43020100" },
      { name: "تسوية عهد وأمانات", account_code: "41010110" },
      { name: "إيرادات استثمارية وتمويلية", account_code: "41010100" },
    ],
  },
  park: {
    key: "park",
    label: "الحديقة والملاهي",
    entityTitle: "حديقة جوبا",
    entityTitleEn: "Dream Park Juba",
    costCenter: "الحديقة والملاهي (Garden & Park)",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    defaultPaymentCategories: [
      { name: "صيانة وتشغيل ومعدات", account_code: "31010170" },
      { name: "كهرباء ومياه وطاقة", account_code: "31010145" },
      { name: "رواتب وأجور الموظفين", account_code: "31010110" },
      { name: "ضيافة ونظافة", account_code: "31010160" },
      { name: "دعاية، إعلانات وتسويق", account_code: "31020310" },
      { name: "مصروفات نثرية وإدارية", account_code: "31010160" },
    ],
    defaultReceiptCategories: [
      { name: "إيراد تذاكر وألعاب الحديقة", account_code: "43020100" },
      { name: "حجز إيفنت / حفلة", account_code: "43020400" },
      { name: "إيرادات تشغيل بوفيهات وحفلات خارجية", account_code: "43020300" },
      { name: "تسوية عهد وأمانات", account_code: "41010110" },
    ],
  },
  admin: {
    key: "admin",
    label: "الإدارة العامة",
    entityTitle: "إدارة جوبا",
    entityTitleEn: "Juba Management",
    costCenter: "الإدارة (Administration)",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
    defaultPaymentCategories: [
      { name: "رواتب وأجور الموظفين", account_code: "31010110" },
      { name: "إيجار العقارات والفروع", account_code: "31010140" },
      { name: "كهرباء ومياه وطاقة", account_code: "31010145" },
      { name: "دعاية، إعلانات وتسويق", account_code: "31020310" },
      { name: "صيانة وتشغيل ومعدات", account_code: "31010170" },
      { name: "مصروفات نثرية وإدارية", account_code: "31010160" },
    ],
    defaultReceiptCategories: [
      { name: "حقوق ملكية ورأسمال مضاف", account_code: "41020100" },
      { name: "إيرادات استثمارية وتمويلية", account_code: "41010100" },
      { name: "تسوية عهد وأمانات", account_code: "41010110" },
    ],
  },
};

const isGoodsPurchaseCategory = (cat: string) => {
  const normalized = String(cat || "").trim();
  return (
    normalized === "شراء خامات ومواد" ||
    normalized === "شراء بضاعة" ||
    normalized === "شراء بضاعة / خامات ومواد" ||
    normalized.includes("شراء خامات") ||
    normalized.includes("شراء بضاعة")
  );
};

const isParkEventCategory = (cat: string) => {
  const normalized = String(cat || "").trim();
  return (
    normalized === "حجز إيفنت / حفلة" ||
    normalized === "حجز إيفنت" ||
    normalized === "إيرادات الإيفنتات والحفلات" ||
    normalized.includes("إيفنت")
  );
};

const getDefaultEventDateRange = () => {
  const pad = (n: number) => String(n).padStart(2, "0");
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const start = new Date();
  const end = new Date(start.getTime() + 4 * 60 * 60 * 1000);
  return { start: fmt(start), end: fmt(end) };
};

interface VouchersLedgerSectionProps {
  initialDepartmentFilter?: "all" | VoucherDepartmentKey;
  autoOpenNewModal?: boolean;
  onModalClosed?: () => void;
  onNavigateToJournal?: (ref?: string) => void;
  mode?: "operations" | "reports" | "full";
  onOpenReports?: () => void;
  initialDateFrom?: string;
  initialDateTo?: string;
}

export function VouchersLedgerSection({
  initialDepartmentFilter = "all",
  autoOpenNewModal = false,
  onModalClosed,
  onNavigateToJournal,
  mode = "full",
  onOpenReports,
  initialDateFrom = "",
  initialDateTo = "",
}: VouchersLedgerSectionProps = {}) {
  const navigate = useNavigate();
  const [viewMode, setViewMode] = useViewMode("vouchers_ledger", "list");
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const getDisplayVoucherReference = (voucher: Voucher) =>
    getVoucherDisplayReferenceNumber(voucher, vouchers);
  const [treasuries, setTreasuries] = useState<Treasury[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [mallShops, setMallShops] = useState<MallShop[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [customers, setCustomers] = useState<ParkCustomer[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [journalEntries, setJournalEntries] = useState<any[]>([]);
  const [exchangeRates, setExchangeRates] = useState<Record<string, number>>({
    USD: 1,
    SSP: 1500,
    EGP: 50,
  });

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "receipt" | "payment">("all");
  const [departmentFilter, setDepartmentFilter] = useState<"all" | VoucherDepartmentKey>(
    initialDepartmentFilter,
  );
  const [treasuryFilter, setTreasuryFilter] = useState<string>("all");
  const [currencyFilter, setCurrencyFilter] = useState<string>("all");
  const [dateFrom, setDateFrom] = useState<string>(initialDateFrom);
  const [dateTo, setDateTo] = useState<string>(initialDateTo);

  useEffect(() => {
    setDateFrom(initialDateFrom);
  }, [initialDateFrom]);

  useEffect(() => {
    setDateTo(initialDateTo);
  }, [initialDateTo]);
  const [showDeleted, setShowDeleted] = useState<boolean>(false);
  const [quickTransferOpen, setQuickTransferOpen] = useState(false);
  const [quickTransferSourceId, setQuickTransferSourceId] = useState("");
  const [quickTransferTargetId, setQuickTransferTargetId] = useState("");
  const [quickTransferSourceCurrency, setQuickTransferSourceCurrency] = useState("USD");
  const [quickTransferTargetCurrency, setQuickTransferTargetCurrency] = useState("SSP");
  const [quickTransferAmount, setQuickTransferAmount] = useState("");
  const [quickTransferRate, setQuickTransferRate] = useState("7700");
  const [quickTransferNote, setQuickTransferNote] = useState("");

  // Unified Document Modal State (Create & Edit)
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isDailyExpenseBatchOpen, setIsDailyExpenseBatchOpen] = useState(false);
  const [editingVoucher, setEditingVoucher] = useState<Voucher | null>(null);
  const [formType, setFormType] = useState<"receipt" | "payment">("payment");
  const [formDepartment, setFormDepartment] = useState<VoucherDepartmentKey>("restaurant");
  const [formCategory, setFormCategory] = useState("شراء خامات ومواد");
  const [customVoucherCategories, setCustomVoucherCategories] = useState<any[]>([]);
  const [formAccountCode, setFormAccountCode] = useState("31010100");
  const [formAmount, setFormAmount] = useState("");
  const [formInvoiceTotal, setFormInvoiceTotal] = useState("");
  const [userEditedPaidAmount, setUserEditedPaidAmount] = useState(false);
  const [formCurrency, setFormCurrency] = useState("USD");
  const [formExchangeRate, setFormExchangeRate] = useState("1");
  const [formTreasuryId, setFormTreasuryId] = useState("");
  const initializedTreasuryRef = useRef(false);
  const userLockedCurrencyRef = useRef(false);
  const userEditedExchangeRateRef = useRef(false);
  const [formDescription, setFormDescription] = useState("");
  const [formBeneficiary, setFormBeneficiary] = useState("");
  const [formBeneficiaryPhone, setFormBeneficiaryPhone] = useState("");
  const [autoSendWhatsApp, setAutoSendWhatsApp] = useState(true);
  const [formNotes, setFormNotes] = useState("");
  const [formAttachment, setFormAttachment] = useState("");
  const [formDenominations, setFormDenominations] = useState<DenominationCounts>(() =>
    createEmptyDenominationCounts(),
  );
  const [showVoucherDenominations, setShowVoucherDenominations] = useState<boolean>(false);

  // Inline New Category Creator & Search
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategoryAccountCode, setNewCategoryAccountCode] = useState("");

  // Supplier, Customer & Employee Counterparty State (Supports Credit Purchases, Sales & WhatsApp)
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>("");
  const [isAddingSupplier, setIsAddingSupplier] = useState(false);
  const [newSupplierName, setNewSupplierName] = useState("");
  const [newSupplierPhone, setNewSupplierPhone] = useState("");

  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("");
  const [isAddingCustomer, setIsAddingCustomer] = useState(false);
  const [newCustomerName, setNewCustomerName] = useState("");
  const [newCustomerPhone, setNewCustomerPhone] = useState("");

  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>("");
  const [selectedMallShopId, setSelectedMallShopId] = useState<string>("");
  const [mallRentYear, setMallRentYear] = useState<number>(() => new Date().getFullYear());
  const [mallRentMonth, setMallRentMonth] = useState<number>(() => new Date().getMonth() + 1);
  const [isCustodyDisbursement, setIsCustodyDisbursement] = useState<boolean>(false);
  const [isSalaryDisbursement, setIsSalaryDisbursement] = useState<boolean>(false);
  const [isLoanDisbursement, setIsLoanDisbursement] = useState<boolean>(false);
  const [loanRepaymentMonths, setLoanRepaymentMonths] = useState<number>(2);
  const [loanDeductionFrequency, setLoanDeductionFrequency] = useState<"daily" | "monthly">("monthly");
  const [loanRepaymentDays, setLoanRepaymentDays] = useState<number>(10);
  const [loanDeductionStartDate, setLoanDeductionStartDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10),
  );

  // Park Event Reservation State (حجز إيفنت / حفلة في سندات قبض الحديقة -> مربع الحجوزات)
  const [isEventReservation, setIsEventReservation] = useState<boolean>(false);
  const [eventTitle, setEventTitle] = useState<string>("");
  const [eventStartDatetime, setEventStartDatetime] = useState<string>(
    () => getDefaultEventDateRange().start,
  );
  const [eventEndDatetime, setEventEndDatetime] = useState<string>(
    () => getDefaultEventDateRange().end,
  );

  // Counterparty Account Statement Modal State (Supplier or Customer)
  const [statementTarget, setStatementTarget] = useState<{
    kind: "supplier" | "customer";
    id: string;
    name_ar: string;
    phone?: string;
    account_code: string;
    opening_balance?: number;
  } | null>(null);

  const [purchaseItems, setPurchaseItems] = useState<VoucherPurchaseItem[]>([]);
  const [isSplitLinesEnabled, setIsSplitLinesEnabled] = useState<boolean>(false);
  const [splitLines, setSplitLines] = useState<VoucherSplitLine[]>([]);
  const [selectedInventoryIdToAdd, setSelectedInventoryIdToAdd] = useState("");
  const [isAddingInventoryItem, setIsAddingInventoryItem] = useState(false);
  const [newItemName, setNewItemName] = useState("");
  const [newItemUnit, setNewItemUnit] = useState("كجم");
  const [newItemCost, setNewItemCost] = useState("");
  const [newItemMinQty, setNewItemMinQty] = useState("5");
  const [isScanningInvoice, setIsScanningInvoice] = useState(false);
  const invoiceScanInputRef = React.useRef<HTMLInputElement>(null);

  // Step-by-Step Voucher Wizard State (1: Type -> 2: Department -> 3: Form / FX Transfer -> 4: Print Preview)
  const [wizardStep, setWizardStep] = useState<
    "select_type" | "select_dept" | "entry_form" | "currency_transfer" | "print_preview"
  >("select_type");
  const [fxSourceTreasuryId, setFxSourceTreasuryId] = useState<string>("");
  const [fxTargetTreasuryId, setFxTargetTreasuryId] = useState<string>("");
  const [fxAmount, setFxAmount] = useState<string>("");
  const [fxRate, setFxRate] = useState<string>("");
  const [fxTargetAmount, setFxTargetAmount] = useState<string>("");
  const [fxTargetEditedManually, setFxTargetEditedManually] = useState<boolean>(false);
  const [fxNote, setFxNote] = useState<string>("");
  const [fxLastReceipt, setFxLastReceipt] = useState<{
    reference: string;
    sourceName: string;
    targetName: string;
    sourceCurrency: string;
    targetCurrency: string;
    sourceAmount: number;
    targetAmount: number;
    rate: number;
  } | null>(null);
  const [confirmAction, setConfirmAction] = useState<"cancel" | "draft" | "post" | null>(null);
  const [isExitConfirmOpen, setIsExitConfirmOpen] = useState(false);
  const [pendingExitHref, setPendingExitHref] = useState<string | null>(null);
  const isSavingVoucherRef = useRef(false);
  const [printedVoucherAfterPost, setPrintedVoucherAfterPost] = useState<Voucher | null>(null);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [voucherDrafts, setVoucherDrafts] = useState<
    Array<{
      id: string;
      saved_at: string;
      type: "receipt" | "payment";
      department: VoucherDepartmentKey;
      category: string;
      account_code: string;
      amount: string;
      invoice_total?: string;
      currency: string;
      exchange_rate: string;
      treasury_id: string;
      description: string;
      beneficiary: string;
      beneficiary_phone?: string;
      supplier_id?: string;
      customer_id?: string;
      employee_id?: string;
      mall_shop_id?: string;
      mall_rent_year?: number;
      mall_rent_month?: number;
      loan_repayment_months?: number;
      purchase_items?: VoucherPurchaseItem[];
      split_lines?: VoucherSplitLine[];
      cash_denominations?: DenominationCounts;
    }>
  >(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem("restocash_voucher_drafts_v1");
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const saveVoucherDraftsList = (nextDrafts: typeof voucherDrafts) => {
    setVoucherDrafts(nextDrafts);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("restocash_voucher_drafts_v1", JSON.stringify(nextDrafts));
      } catch {}
    }
  };

  // View / Revert / Delete / Audit Modals
  const [selectedVoucherForJournal, setSelectedVoucherForJournal] = useState<Voucher | null>(null);
  const [selectedVoucherForAudit, setSelectedVoucherForAudit] = useState<Voucher | null>(null);
  const [voucherToRevert, setVoucherToRevert] = useState<Voucher | null>(null);
  const [revertReason, setRevertReason] = useState("");
  const [voucherToDelete, setVoucherToDelete] = useState<Voucher | null>(null);
  const [deleteReason, setDeleteReason] = useState("");

  const loadData = () => {
    const state = erpStore.getState();
    setVouchers([...(state.vouchers || [])]);
    setCustomVoucherCategories([...(erpStore.getCustomVoucherCategories() || [])]);
    const activeTreasuries = (state.treasuries || []).filter((t) => !t.deleted);
    setTreasuries(activeTreasuries);
    setSuppliers([...(erpStore.getSuppliers() || [])]);
    setCustomers([...(erpStore.getParkCustomers() || [])]);
    setEmployees([...(state.employees || [])]);
    setMallShops([...(state.mallShops || [])]);
    setAccounts([...(erpStore.getState().accounts || [])]);
    setJournalEntries([...(state.journalEntries || [])]);
    setInventoryItems([...(localWarehouseStore.getInventory() || [])]);

    const rates = {
      USD: 1,
      SSP: erpStore.getExchangeRate("SSP") || 1500,
      EGP: erpStore.getExchangeRate("EGP") || 50,
    };
    setExchangeRates(rates);

    if (!initializedTreasuryRef.current && activeTreasuries.length > 0) {
      initializedTreasuryRef.current = true;
      const defTr = activeTreasuries[0];
      setFormTreasuryId((prev) => prev || defTr.id);
      if (!userLockedCurrencyRef.current) {
        const curr = defTr.currency === "MULTI" ? "USD" : defTr.currency || "USD";
        setFormCurrency(curr);
        setFormExchangeRate(String(rates[curr as keyof typeof rates] || 1));
      }
    }
  };

  useEffect(() => {
    loadData();
    const unsubscribe = erpStore.subscribe(loadData);
    const handleInvUpdate = () => {
      setInventoryItems([...(localWarehouseStore.getInventory() || [])]);
    };
    const handleRatesUpdate = () => {
      const updatedRates = {
        USD: 1,
        SSP: erpStore.getExchangeRate("SSP") || 6085.07,
        EGP: erpStore.getExchangeRate("EGP") || 53.92,
      };
      setExchangeRates(updatedRates);
      setFormCurrency((curr) => {
        if (!editingVoucher && !userEditedExchangeRateRef.current && curr && curr !== "USD") {
          const nextRate = updatedRates[curr as keyof typeof updatedRates];
          if (nextRate) {
            setFormExchangeRate(String(nextRate));
          }
        }
        return curr;
      });
    };
    window.addEventListener("inventory_updated", handleInvUpdate);
    window.addEventListener("app_currency_changed", handleRatesUpdate);
    window.addEventListener("app_live_rates_updated", handleRatesUpdate);
    return () => {
      unsubscribe();
      window.removeEventListener("inventory_updated", handleInvUpdate);
      window.removeEventListener("app_currency_changed", handleRatesUpdate);
      window.removeEventListener("app_live_rates_updated", handleRatesUpdate);
    };
  }, [editingVoucher]);

  useEffect(() => {
    const syncRes = erpStore.syncMallAccountsWithChartOfAccounts();
    if (syncRes.restoredCount > 0 || syncRes.updatedCount > 0) {
      loadData();
    }
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const deptParam = params.get("dept");
      const shopIdParam = params.get("shopId");
      const typeParam = params.get("type");
      if (
        deptParam === "mall" ||
        deptParam === "park" ||
        deptParam === "restaurant" ||
        deptParam === "admin"
      ) {
        setDepartmentFilter(deptParam);
        if (shopIdParam) {
          const allShops = erpStore.getState().mallShops || [];
          const targetShop = allShops.find((s) => s.id === shopIdParam);
          if (targetShop) {
            const targetType = typeParam === "payment" ? "payment" : "receipt";
            setFormType(targetType);
            setFormDepartment("mall");
            setSelectedMallShopId(targetShop.id);
            setFormCategory("إيراد إيجارات المول");
            const activeAccs = erpStore.getState().accounts || [];
            const hasShopAcc = activeAccs.some(
              (a) => a.code === targetShop.account_number && a.status !== "inactive",
            );
            setFormAccountCode(hasShopAcc ? targetShop.account_number : "43010100");
            const party =
              targetShop.tenant_name && targetShop.tenant_name !== "-"
                ? targetShop.tenant_name
                : targetShop.name_ar;
            setFormBeneficiary(party);
            setFormBeneficiaryPhone(
              targetShop.phone && targetShop.phone !== "-" ? targetShop.phone : "",
            );
            const curr =
              targetShop.contract?.currency ||
              erpStore.getState().treasuries?.find((t) => t.name_ar.includes("مول"))?.currency ||
              "USD";
            const cleanCurr = curr === "MULTI" ? "USD" : curr;
            const rate = erpStore.getExchangeRate(cleanCurr) || 1;
            userLockedCurrencyRef.current = true;
            setFormCurrency(cleanCurr);
            setFormExchangeRate(String(rate));
            if (Number(targetShop.monthly_rent || 0) > 0) {
              const converted =
                cleanCurr === "USD"
                  ? Number(targetShop.monthly_rent)
                  : Number((Number(targetShop.monthly_rent) * rate).toFixed(2));
              setFormAmount(String(converted));
            }
            setWizardStep("entry_form");
            if (mode !== "operations") {
              setIsAddModalOpen(true);
            }
          }
        }
        return;
      }
    }
    if (initialDepartmentFilter) {
      setDepartmentFilter(initialDepartmentFilter);
    }
  }, [initialDepartmentFilter]);

  const level4Accounts = useMemo(
    () => accounts.filter((a) => isLevel4Account(a) && a.status !== "inactive"),
    [accounts],
  );

  // Categories available for the active (formType, formDepartment)
  const availableCategories = useMemo(() => {
    const preset = DEPARTMENT_PRESETS[formDepartment] || DEPARTMENT_PRESETS.admin;
    const baseList =
      formType === "payment"
        ? preset.defaultPaymentCategories
        : preset.defaultReceiptCategories;
    const customList = erpStore.getCustomVoucherCategories(formType, formDepartment);

    const mergedMap = new Map<string, { name: string; account_code: string; isCustom?: boolean }>();
    baseList.forEach((c) => mergedMap.set(c.name, { ...c }));
    customList.forEach((c: any) =>
      mergedMap.set(c.name, { name: c.name, account_code: c.account_code, isCustom: true }),
    );
    return Array.from(mergedMap.values());
  }, [formType, formDepartment, vouchers, accounts, customVoucherCategories]);

  // Is this a Restaurant Purchase of Goods workflow?
  const isRestaurantPurchaseMode = useMemo(() => {
    return (
      formDepartment === "restaurant" &&
      formType === "payment" &&
      isGoodsPurchaseCategory(formCategory)
    );
  }, [formDepartment, formType, formCategory]);

  // Inventory-item goods purchase requires supplier + items ONLY when user did NOT switch to multi-statement split lines
  const isGoodsInventoryPurchaseActive = isRestaurantPurchaseMode && !isSplitLinesEnabled;

  // Auto-calculate purchase items total & sync to formInvoiceTotal / formAmount
  const purchaseInvoiceTotal = useMemo(() => {
    return purchaseItems.reduce(
      (sum, item) => sum + Number(item.quantity || 0) * Number(item.unit_price || 0),
      0,
    );
  }, [purchaseItems]);

  useEffect(() => {
    if (isRestaurantPurchaseMode && purchaseItems.length > 0) {
      const totalStr = String(Number(purchaseInvoiceTotal.toFixed(2)));
      setFormInvoiceTotal(totalStr);
      if (!userEditedPaidAmount) {
        setFormAmount(totalStr);
      }
    }
  }, [isRestaurantPurchaseMode, purchaseInvoiceTotal, purchaseItems.length, userEditedPaidAmount]);

  const resolveDefaultTreasuryForDepartment = (dept: VoucherDepartmentKey): Treasury | undefined => {
    if (treasuries.length === 0) return undefined;
    if (dept === "restaurant") {
      return (
        treasuries.find((t) => t.linked_to_restaurant || t.id === "tr-1" || t.name_ar.includes("مطعم")) ||
        treasuries[0]
      );
    }
    if (dept === "mall") {
      return (
        treasuries.find((t) => t.name_ar.includes("مول") || t.id === "tr-5") || treasuries[0]
      );
    }
    if (dept === "park") {
      return (
        treasuries.find((t) => t.name_ar.includes("حديقة") || t.name_ar.includes("ملاهي")) ||
        treasuries[0]
      );
    }
    return treasuries[0];
  };

  // Prefer the canonical standalone cash treasury for the selected currency.
  // MULTI-currency cashier drawers are not selected when a dedicated USD/SSP safe exists.
  const resolveTreasuryForCurrency = (currency: string): Treasury | undefined => {
    const curr = String(currency || "").trim().toUpperCase();
    const preferredCodes: Record<string, string> = {
      USD: "13010100",
      SSP: "13010110",
      EGP: "13010125",
    };
    const candidates = treasuries.filter(
      (treasury) => !treasury.deleted && treasury.status !== "inactive" && treasury.status !== "closed" && String(treasury.currency || "").toUpperCase() === curr,
    );
    if (candidates.length === 0) return undefined;

    const currentBranchId = erpStore.getState().currentBranchId;
    const branchCandidates = candidates.filter((treasury) => treasury.branch_id === currentBranchId);
    const branchCanonical = branchCandidates.find(
      (treasury) => treasury.account_code === preferredCodes[curr],
    );
    if (branchCanonical) return branchCanonical;

    const canonical = candidates.find((treasury) => treasury.account_code === preferredCodes[curr]);
    if (canonical) return canonical;

    const pool = branchCandidates.length > 0 ? branchCandidates : candidates;
    const preferredName = curr === "USD" ? "دولار" : curr === "SSP" ? "سوداني" : "مصري";
    const genericCashTreasury = pool.find((treasury) => {
      const name = String(treasury.name_ar || "").toLowerCase();
      const employee = String(treasury.responsible_employee || "").trim();
      return (
        treasury.type === "cash" &&
        name.includes(preferredName) &&
        !/(كينيدي|501|سنترال|charter|eden|equity|kcb)/i.test(name) &&
        (!employee || employee === "غير محدد" || employee === "—")
      );
    });
    return genericCashTreasury || pool.find((treasury) => treasury.type === "cash") || pool[0];
  };

  const resetWizardToStart = () => {
    isSavingVoucherRef.current = false;
    setIsExitConfirmOpen(false);
    setPendingExitHref(null);
    setEditingVoucher(null);
    setActiveDraftId(null);
    setConfirmAction(null);
    setPrintedVoucherAfterPost(null);
    userLockedCurrencyRef.current = false;
    userEditedExchangeRateRef.current = false;
    setFormAmount("");
    setFormInvoiceTotal("");
    setUserEditedPaidAmount(false);
    setFormDescription("");
    setFormBeneficiary("");
    setFormBeneficiaryPhone("");
    setAutoSendWhatsApp(true);
    setFormNotes("");
    setFormAttachment("");
    setSelectedSupplierId("");
    setIsAddingSupplier(false);
    setSelectedCustomerId("");
    setIsAddingCustomer(false);
    setSelectedEmployeeId("");
    setSelectedMallShopId("");
    setMallRentYear(new Date().getFullYear());
    setMallRentMonth(new Date().getMonth() + 1);
    setIsCustodyDisbursement(false);
    setIsSalaryDisbursement(false);
    setIsLoanDisbursement(false);
    setLoanRepaymentMonths(2);
    setLoanDeductionFrequency("monthly");
    setLoanRepaymentDays(10);
    setLoanDeductionStartDate(new Date().toISOString().slice(0, 10));
    setIsEventReservation(false);
    setEventTitle("");
    const defEvRange = getDefaultEventDateRange();
    setEventStartDatetime(defEvRange.start);
    setEventEndDatetime(defEvRange.end);
    setPurchaseItems([]);
    setIsSplitLinesEnabled(false);
    setSplitLines([]);
    setFormDenominations(createEmptyDenominationCounts());
    setShowVoucherDenominations(false);
    setIsAddingInventoryItem(false);
    setIsAddingCategory(false);
    setWizardStep("select_type");
  };

  const handleSelectWizardType = (chosenType: "receipt" | "payment") => {
    setEditingVoucher(null);
    setActiveDraftId(null);
    userLockedCurrencyRef.current = false;
    userEditedExchangeRateRef.current = false;
    setFormType(chosenType);
    setFormAmount("");
    setFormInvoiceTotal("");
    setUserEditedPaidAmount(false);
    setFormDescription("");
    setFormBeneficiary("");
    setFormBeneficiaryPhone("");
    setAutoSendWhatsApp(true);
    setFormNotes("");
    setFormAttachment("");
    setSelectedSupplierId("");
    setSelectedCustomerId("");
    setSelectedEmployeeId("");
    setSelectedMallShopId("");
    setMallRentYear(new Date().getFullYear());
    setMallRentMonth(new Date().getMonth() + 1);
    setIsEventReservation(false);
    setEventTitle("");
    const defEvRange = getDefaultEventDateRange();
    setEventStartDatetime(defEvRange.start);
    setEventEndDatetime(defEvRange.end);
    setPurchaseItems([]);
    setIsSplitLinesEnabled(false);
    setSplitLines([]);
    setFormDenominations(createEmptyDenominationCounts());
    setWizardStep("select_dept");
  };

  const resolveDefaultFxRate = (src?: Treasury, dst?: Treasury): string => {
    if (!src || !dst) return "1";
    const sc = String(src.currency || "USD").toUpperCase();
    const dc = String(dst.currency || "SSP").toUpperCase();
    if (sc === dc) return "1";
    const sRate = sc === "USD" ? 1 : Number(exchangeRates[sc] || erpStore.getExchangeRate(sc) || 1);
    const dRate = dc === "USD" ? 1 : Number(exchangeRates[dc] || erpStore.getExchangeRate(dc) || 1);
    if (sc === "USD") return String(dRate);
    if (dc === "USD") return String(sRate);
    return String(Number((dRate / (sRate || 1)).toFixed(4)));
  };

  const computeFxTargetValue = (
    srcId: string,
    dstId: string,
    amountStr: string,
    rateStr: string,
  ): string => {
    const src = treasuries.find((t) => t.id === srcId);
    const dst = treasuries.find((t) => t.id === dstId);
    const amt = Number(amountStr || 0);
    const r = Number(rateStr || 0);
    if (!src || !dst || !Number.isFinite(amt) || amt <= 0 || !Number.isFinite(r) || r <= 0) {
      return "";
    }
    const sc = String(src.currency || "USD").toUpperCase();
    const dc = String(dst.currency || "SSP").toUpperCase();
    let res = 0;
    if (sc === dc) {
      res = Number((amt * r).toFixed(2));
    } else if (sc === "USD") {
      res = dc === "SSP" ? Math.round(amt * r) : Number((amt * r).toFixed(2));
    } else if (dc === "USD") {
      res = Number((amt / r).toFixed(2));
    } else {
      res = dc === "SSP" ? Math.round(amt * r) : Number((amt * r).toFixed(2));
    }
    return res > 0 ? String(res) : "";
  };

  const handleOpenQuickCurrencyTransfer = () => {
    const active = treasuries.filter((t) => !t.deleted);
    const usdSafe = active.find((t) => String(t.currency).toUpperCase() === "USD") || active[0];
    const sspSafe =
      active.find((t) => t.id !== usdSafe?.id && String(t.currency).toUpperCase() === "SSP") ||
      active.find((t) => t.id !== usdSafe?.id) ||
      active[0];
    const srcId = usdSafe?.id || "";
    const dstId = sspSafe?.id || "";
    const defaultRate = resolveDefaultFxRate(usdSafe, sspSafe);
    setFxSourceTreasuryId(srcId);
    setFxTargetTreasuryId(dstId);
    setFxAmount("");
    setFxRate(defaultRate);
    setFxTargetAmount("");
    setFxTargetEditedManually(false);
    setFxNote("");
    setFxLastReceipt(null);
    setWizardStep("currency_transfer");
  };

  const handleSwapFxTreasuries = () => {
    const prevSrc = fxSourceTreasuryId;
    const prevDst = fxTargetTreasuryId;
    const nextSrcObj = treasuries.find((t) => t.id === prevDst);
    const nextDstObj = treasuries.find((t) => t.id === prevSrc);
    const nextRate = resolveDefaultFxRate(nextSrcObj, nextDstObj);
    setFxSourceTreasuryId(prevDst);
    setFxTargetTreasuryId(prevSrc);
    setFxRate(nextRate);
    setFxTargetEditedManually(false);
    setFxTargetAmount(computeFxTargetValue(prevDst, prevSrc, fxAmount, nextRate));
  };

  const handleExecuteQuickCurrencyTransfer = () => {
    const amt = Number(fxAmount || 0);
    const rate = Number(fxRate || 0);
    const explicitTarget = fxTargetEditedManually ? Number(fxTargetAmount || 0) : undefined;
    try {
      const res = erpStore.transferCurrencyBetweenTreasuries({
        sourceTreasuryId: fxSourceTreasuryId,
        targetTreasuryId: fxTargetTreasuryId,
        sourceAmount: amt,
        exchangeRate: rate,
        targetAmount: explicitTarget && explicitTarget > 0 ? explicitTarget : undefined,
        note: fxNote.trim() || undefined,
      });
      loadData();
      setFxLastReceipt({
        reference: res.reference,
        sourceName: res.sourceTreasury.name_ar,
        targetName: res.targetTreasury.name_ar,
        sourceCurrency: res.sourceCurrency,
        targetCurrency: res.targetCurrency,
        sourceAmount: res.sourceAmount,
        targetAmount: res.targetAmount,
        rate,
      });
      toast.success(
        `تم تحويل ${res.sourceAmount.toLocaleString()} ${res.sourceCurrency} إلى ${res.targetAmount.toLocaleString()} ${res.targetCurrency} بنجاح (${res.reference})`,
      );
      setFxAmount("");
      setFxTargetAmount("");
      setFxTargetEditedManually(false);
      setFxNote("");
    } catch (err: any) {
      toast.error(err?.message || "تعذر تنفيذ التحويل بين الخزائن");
    }
  };

  const handleSelectWizardDepartment = (chosenDept: VoucherDepartmentKey) => {
    setFormDepartment(chosenDept);
    const preset = DEPARTMENT_PRESETS[chosenDept] || DEPARTMENT_PRESETS.restaurant;
    const cats =
      formType === "payment"
        ? preset.defaultPaymentCategories
        : preset.defaultReceiptCategories;
    const firstCat = cats[0] || {
      name: formType === "payment" ? "مصروفات نثرية وإدارية" : "تسوية عهد وأمانات",
      account_code: formType === "payment" ? "31010160" : "41010110",
    };
    setFormCategory(firstCat.name);
    setFormAccountCode(firstCat.account_code);
    setIsEventReservation(
      formType === "receipt" && chosenDept === "park" && isParkEventCategory(firstCat.name),
    );

    const defTr = resolveDefaultTreasuryForDepartment(chosenDept);
    if (defTr) {
      setFormTreasuryId(defTr.id);
      if (!userLockedCurrencyRef.current) {
        const curr = defTr.currency === "MULTI" ? "USD" : defTr.currency || "USD";
        setFormCurrency(curr);
        setFormExchangeRate(String(exchangeRates[curr] || 1));
      }
    }
    setWizardStep("entry_form");
  };

  const handleLoadVoucherDraft = (draft: (typeof voucherDrafts)[number]) => {
    setEditingVoucher(null);
    setActiveDraftId(draft.id);
    userLockedCurrencyRef.current = true;
    userEditedExchangeRateRef.current = true;
    setFormType(draft.type);
    setFormDepartment(draft.department);
    setFormCategory(draft.category);
    setFormAccountCode(draft.account_code);
    setFormAmount(draft.amount);
    setFormInvoiceTotal(draft.invoice_total || draft.amount);
    setUserEditedPaidAmount(Boolean(draft.invoice_total && draft.invoice_total !== draft.amount));
    setFormCurrency(draft.currency);
    setFormExchangeRate(draft.exchange_rate);
    setFormTreasuryId(draft.treasury_id);
    setFormDescription(draft.description);
    setFormBeneficiary(draft.beneficiary);
    setFormBeneficiaryPhone(draft.beneficiary_phone || "");
    setAutoSendWhatsApp(true);
    setSelectedSupplierId(draft.supplier_id || "");
    setSelectedCustomerId(draft.customer_id || "");
    setSelectedEmployeeId(draft.employee_id || "");
    setIsLoanDisbursement(
      Boolean(draft.type === "payment" && (draft.category === "سلف وقروض الموظفين" || draft.account_code === "15010240")),
    );
    setIsSalaryDisbursement(false);
    setIsCustodyDisbursement(false);
    setLoanRepaymentMonths(Number(draft.loan_repayment_months || 2));
    setSelectedMallShopId(draft.mall_shop_id || "");
    setMallRentYear(draft.mall_rent_year || new Date().getFullYear());
    setMallRentMonth(draft.mall_rent_month || new Date().getMonth() + 1);
    setPurchaseItems(Array.isArray(draft.purchase_items) ? draft.purchase_items : []);
    const restoredSplit = Array.isArray(draft.split_lines) ? draft.split_lines : [];
    setSplitLines(restoredSplit);
    setIsSplitLinesEnabled(restoredSplit.length > 0);
    setFormDenominations(normalizeDenominationCounts(draft.cash_denominations));
    setWizardStep("entry_form");
    toast.success("تم استرجاع مسودة السند لاستكمالها");
  };

  const handleDeleteVoucherDraft = (draftId: string) => {
    const next = voucherDrafts.filter((d) => d.id !== draftId);
    saveVoucherDraftsList(next);
    if (activeDraftId === draftId) setActiveDraftId(null);
    toast.success("تم حذف المسودة");
  };

  const handleOpenCreateModal = (
    defaultType: "receipt" | "payment" = "payment",
    defaultDept: VoucherDepartmentKey = departmentFilter !== "all" ? departmentFilter : "restaurant",
  ) => {
    setEditingVoucher(null);
    setActiveDraftId(null);
    userLockedCurrencyRef.current = false;
    userEditedExchangeRateRef.current = false;
    setFormType(defaultType);
    setFormDepartment(defaultDept);

    const preset = DEPARTMENT_PRESETS[defaultDept] || DEPARTMENT_PRESETS.restaurant;
    const cats =
      defaultType === "payment"
        ? preset.defaultPaymentCategories
        : preset.defaultReceiptCategories;
    const firstCat = cats[0] || {
      name: defaultType === "payment" ? "مصروفات نثرية وإدارية" : "تسوية عهد وأمانات",
      account_code: defaultType === "payment" ? "31010160" : "41010110",
    };

    setFormCategory(firstCat.name);
    setFormAccountCode(firstCat.account_code);
    setFormAmount("");
    setFormInvoiceTotal("");
    setUserEditedPaidAmount(false);
    setFormDescription("");
    setFormBeneficiary("");
    setFormBeneficiaryPhone("");
    setAutoSendWhatsApp(true);
    setFormNotes("");
    setFormAttachment("");

    const defTr = resolveDefaultTreasuryForDepartment(defaultDept);
    if (defTr) {
      setFormTreasuryId(defTr.id);
      const curr = defTr.currency === "MULTI" ? "USD" : defTr.currency || "USD";
      setFormCurrency(curr);
      setFormExchangeRate(String(exchangeRates[curr] || 1));
    }

    setSelectedSupplierId("");
    setIsAddingSupplier(false);
    setSelectedCustomerId("");
    setIsAddingCustomer(false);
    setSelectedEmployeeId("");
    setIsCustodyDisbursement(false);
    setIsSalaryDisbursement(false);
    setIsLoanDisbursement(false);
    setLoanRepaymentMonths(2);
    setLoanDeductionFrequency("monthly");
    setLoanRepaymentDays(10);
    setLoanDeductionStartDate(new Date().toISOString().slice(0, 10));
    setSelectedMallShopId("");
    setMallRentYear(new Date().getFullYear());
    setMallRentMonth(new Date().getMonth() + 1);
    setPurchaseItems([]);
    setIsSplitLinesEnabled(false);
    setSplitLines([]);
    setFormDenominations(createEmptyDenominationCounts());
    setShowVoucherDenominations(false);
    setIsAddingInventoryItem(false);
    setIsAddingCategory(false);
    isSavingVoucherRef.current = false;
    setWizardStep("select_type");
    if (mode !== "operations") {
      setIsAddModalOpen(true);
    }
  };

  useEffect(() => {
    if (autoOpenNewModal && mode === "operations") {
      resetWizardToStart();
    } else if (autoOpenNewModal) {
      handleOpenCreateModal("payment");
      onModalClosed?.();
    }
  }, [autoOpenNewModal, mode]);

  const handleOpenEditModal = (v: Voucher) => {
    setEditingVoucher(v);
    const vType = v.type === "receipt" ? "receipt" : "payment";
    const vDept: VoucherDepartmentKey =
      v.department ||
      (v.cost_center?.includes("المول")
        ? "mall"
        : v.cost_center?.includes("الحديقة")
          ? "park"
          : v.cost_center?.includes("المطعم")
            ? "restaurant"
            : "admin");

    setFormType(vType);
    setFormDepartment(vDept);
    setFormCategory(v.category);
    setFormAccountCode(
      v.account_code || (vType === "payment" ? "31010110" : "41020100"),
    );
    const paidVal = v.paid_amount !== undefined ? v.paid_amount : v.amount;
    const invTotalVal = v.invoice_total !== undefined ? v.invoice_total : v.amount;
    setFormAmount(String(paidVal ?? ""));
    setFormInvoiceTotal(String(invTotalVal ?? ""));
    setUserEditedPaidAmount(invTotalVal !== paidVal);
    userLockedCurrencyRef.current = true;
    userEditedExchangeRateRef.current = true;
    setFormCurrency(v.currency || "EGP");
    setFormExchangeRate(String(v.exchange_rate || exchangeRates[v.currency] || 1));
    setFormTreasuryId(v.treasury_id || treasuries[0]?.id || "");
    setFormDescription(extractManualVoucherStatement(v.description));
    setFormBeneficiary(v.beneficiary || v.supplier_name || v.customer_name || v.employee_name || "");
    setFormBeneficiaryPhone(v.beneficiary_phone || "");
    setAutoSendWhatsApp(false);
    setFormNotes(v.notes || "");
    setFormAttachment(v.attachment || "");
    setSelectedSupplierId(v.supplier_id || "");
    setSelectedCustomerId(v.customer_id || "");
    setSelectedEmployeeId(v.employee_id || "");
    const linkedEmployeeLoan = (erpStore.getState().loans || []).find(
      (loan) => loan.id === v.employee_loan_id || loan.linked_voucher_id === v.id,
    );
    const legacyLoanNotes =
      String(v.description || "").trim() || `صرف سلفة للموظف ${v.employee_name || v.beneficiary || ""}`;
    const legacyLoanMatches = (erpStore.getState().loans || []).filter(
      (loan) =>
        !loan.linked_voucher_id &&
        loan.employee_id === v.employee_id &&
        String(loan.date || "").slice(0, 10) === String(v.created_at || "").slice(0, 10) &&
        String(loan.currency || "").toUpperCase() === String(v.currency || "").toUpperCase() &&
        String(loan.treasury_id || "") === String(v.treasury_id || "") &&
        Math.abs(Number(loan.amount || 0) - Number(v.paid_amount ?? v.amount ?? 0)) < 0.005 &&
        String(loan.notes || "").trim() === legacyLoanNotes,
    );
    const legacyEmployeeLoan = legacyLoanMatches.length === 1 ? legacyLoanMatches[0] : undefined;
    setLoanRepaymentMonths(
      Number(linkedEmployeeLoan?.repayment_months || legacyEmployeeLoan?.repayment_months || v.loan_repayment_months || 2),
    );
    const resolvedShopId =
      v.mall_shop_id ||
      (v.account_code
        ? mallShops.find((s) => String(s.account_number || "").trim() === v.account_code)?.id || ""
        : "");
    setSelectedMallShopId(resolvedShopId);
    const vDateObj = v.created_at ? new Date(v.created_at) : new Date();
    setMallRentYear(v.mall_rent_year || vDateObj.getFullYear());
    setMallRentMonth(v.mall_rent_month || vDateObj.getMonth() + 1);
    setIsCustodyDisbursement(
      Boolean(
        vType === "payment" &&
          (v.is_custody || v.category === "صرف عهدة موظف" || v.account_code === "15010900"),
      ),
    );
    setIsSalaryDisbursement(
      Boolean(
        vType === "payment" &&
          (v.category === "رواتب وأجور الموظفين" || v.account_code === "31010110"),
      ),
    );
    setIsLoanDisbursement(
      Boolean(
        vType === "payment" &&
          (v.category === "سلف وقروض الموظفين" || v.account_code === "15010240"),
      ),
    );
    const isEvt = Boolean(
      vType === "receipt" &&
        vDept === "park" &&
        (v.is_event_reservation || isParkEventCategory(v.category) || v.account_code === "43020400"),
    );
    setIsEventReservation(isEvt);
    setEventTitle(isEvt ? v.notes || "" : "");
    const defEvRange = getDefaultEventDateRange();
    setEventStartDatetime(v.event_start_datetime || defEvRange.start);
    setEventEndDatetime(v.event_end_datetime || defEvRange.end);
    setPurchaseItems(
      Array.isArray(v.purchase_items)
        ? v.purchase_items.map((it) => ({ ...it }))
        : [],
    );
    const existingSplit = Array.isArray(v.split_lines)
      ? v.split_lines.map((line) => ({ ...line }))
      : [];
    setSplitLines(existingSplit);
    setIsSplitLinesEnabled(existingSplit.length > 0);
    setFormDenominations(normalizeDenominationCounts(v.cash_denominations));
    setShowVoucherDenominations(false);
    setLoanDeductionFrequency(v.loan_deduction_frequency || "monthly");
    setLoanRepaymentDays(v.loan_repayment_days || 10);
    setLoanDeductionStartDate(
      v.loan_deduction_start_date ||
        String(v.created_at || new Date().toISOString()).slice(0, 10),
    );
    setIsAddingCategory(false);
    setIsAddingSupplier(false);
    setIsAddingCustomer(false);
    setIsAddingInventoryItem(false);
    isSavingVoucherRef.current = false;
    setWizardStep("entry_form");
    setIsAddModalOpen(true);
  };

  const handleTypeChange = (newType: "receipt" | "payment") => {
    setFormType(newType);
    if (newType === "receipt") {
      setIsCustodyDisbursement(false);
    }
    const preset = DEPARTMENT_PRESETS[formDepartment] || DEPARTMENT_PRESETS.admin;
    const cats =
      newType === "payment" ? preset.defaultPaymentCategories : preset.defaultReceiptCategories;
    if (cats.length > 0) {
      setFormCategory(cats[0].name);
      setFormAccountCode(cats[0].account_code);
    }
  };

  const handleDepartmentChange = (newDept: VoucherDepartmentKey) => {
    setFormDepartment(newDept);
    const preset = DEPARTMENT_PRESETS[newDept] || DEPARTMENT_PRESETS.admin;
    const cats =
      formType === "payment" ? preset.defaultPaymentCategories : preset.defaultReceiptCategories;
    if (cats.length > 0) {
      setFormCategory(cats[0].name);
      setFormAccountCode(cats[0].account_code);
    }
    if (!editingVoucher) {
      const defTr = resolveDefaultTreasuryForDepartment(newDept);
      if (defTr) {
        const currencyTreasury = userLockedCurrencyRef.current
          ? resolveTreasuryForCurrency(formCurrency)
          : undefined;
        setFormTreasuryId(currencyTreasury?.id || defTr.id);
        if (!userLockedCurrencyRef.current) {
          const curr = defTr.currency === "MULTI" ? "USD" : defTr.currency || "USD";
          setFormCurrency(curr);
          setFormExchangeRate(String(exchangeRates[curr] || 1));
        }
      }
    }
  };

  const handleCategoryChange = (catName: string) => {
    setFormCategory(catName);
    if (formType === "payment") {
      if (catName === "صرف عهدة موظف") {
        setIsCustodyDisbursement(true);
      } else if (isCustodyDisbursement) {
        setIsCustodyDisbursement(false);
      }
    }
    if (formType === "receipt" && formDepartment === "park") {
      if (isParkEventCategory(catName)) {
        erpStore.ensureEventsRevenueAccount();
        setIsEventReservation(true);
      } else if (isEventReservation) {
        setIsEventReservation(false);
      }
    }
    const matched = availableCategories.find((c) => c.name === catName);
    if (matched?.account_code) {
      setFormAccountCode(matched.account_code);
    }
  };

  const handleTreasuryChange = (trId: string) => {
    setFormTreasuryId(trId);
  };

  const handleCurrencyChange = (curr: string) => {
    userLockedCurrencyRef.current = true;
    userEditedExchangeRateRef.current = false;
    setFormCurrency(curr);
    setFormExchangeRate(String(exchangeRates[curr] || 1));
    const matchingTreasury = resolveTreasuryForCurrency(curr);
    if (matchingTreasury) {
      setFormTreasuryId(matchingTreasury.id);
    } else {
      toast.warning(`لا توجد خزينة مخصصة بعملة ${curr}؛ يرجى مراجعة الخزينة المختارة.`);
    }
  };

  // Inline Category Creation
  const handleCreateCustomCategory = () => {
    const cleanName = newCategoryName.trim();
    if (!cleanName) {
      toast.error("يرجى كتابة اسم البند الجديد");
      return;
    }
    const targetAcc =
      newCategoryAccountCode ||
      formAccountCode ||
      (formType === "payment" ? "31010160" : "41020100");
    try {
      const created = erpStore.addCustomVoucherCategory({
        type: formType,
        department: formDepartment,
        name: cleanName,
        account_code: targetAcc,
      });
      setFormCategory(created.name);
      setFormAccountCode(created.account_code);
      setNewCategoryName("");
      setIsAddingCategory(false);
      loadData();
      toast.success(`تمت إضافة البند "${created.name}" وربطه بالحساب #${created.account_code}`);
    } catch (err: any) {
      toast.error(err?.message || "تعذر إضافة البند");
    }
  };

  // Inline Supplier Creation (auto-assigns Level 4 account under 24010)
  const handleCreateInlineSupplier = () => {
    const cleanName = newSupplierName.trim();
    if (!cleanName) {
      toast.error("يرجى إدخال اسم المورد الجديد");
      return;
    }
    try {
      const result = erpStore.addSupplier(
        cleanName,
        newSupplierPhone.trim() || "—",
        0,
        undefined,
        formCurrency || "EGP",
      );
      loadData();
      setSelectedSupplierId(result.supplier.id);
      setSelectedCustomerId("");
      setSelectedEmployeeId("");
      setFormBeneficiary(result.supplier.name_ar);
      if (newSupplierPhone.trim()) {
        setFormBeneficiaryPhone(newSupplierPhone.trim());
      }
      setNewSupplierName("");
      setNewSupplierPhone("");
      setIsAddingSupplier(false);
      toast.success(
        `تم تسجيل المورد "${result.supplier.name_ar}" وإنشاء حسابه المحاسبي الفرعي (المستوى 4) رقم #${result.account_code}`,
      );
    } catch (err: any) {
      toast.error(err?.message || "تعذر إنشاء المورد الجديد");
    }
  };

  // Inline Customer Creation (auto-assigns Level 4 account under 13020)
  const handleCreateInlineCustomer = () => {
    const cleanName = newCustomerName.trim();
    if (!cleanName) {
      toast.error("يرجى إدخال اسم العميل الجديد");
      return;
    }
    try {
      const result = erpStore.addCustomer(cleanName, newCustomerPhone.trim() || "");
      loadData();
      setSelectedCustomerId(result.customer.id);
      setSelectedSupplierId("");
      setSelectedEmployeeId("");
      setFormBeneficiary(result.customer.name_ar);
      if (newCustomerPhone.trim()) {
        setFormBeneficiaryPhone(newCustomerPhone.trim());
      }
      setNewCustomerName("");
      setNewCustomerPhone("");
      setIsAddingCustomer(false);
      toast.success(
        `تم تسجيل العميل "${result.customer.name_ar}" وإنشاء حسابه المحاسبي الفرعي (المستوى 4) رقم #${result.account_code}`,
      );
    } catch (err: any) {
      toast.error(err?.message || "تعذر إنشاء العميل الجديد");
    }
  };

  const openSupplierStatement = (sup: Supplier) => {
    setStatementTarget({
      kind: "supplier",
      id: sup.id,
      name_ar: sup.name_ar,
      phone: sup.phone,
      account_code: sup.account_code || "24010391",
      opening_balance: Number(sup.opening_balance || 0),
    });
  };

  const openCustomerStatement = (cust: ParkCustomer) => {
    setStatementTarget({
      kind: "customer",
      id: cust.id,
      name_ar: cust.name_ar,
      phone: cust.phone,
      account_code: cust.account_code || "13020101",
      opening_balance: 0,
    });
  };

  // Add Existing Inventory Item to Purchase Invoice
  const handleAddInventoryItemLine = (invId: string) => {
    if (!invId) return;
    const item = inventoryItems.find((i) => i.id === invId);
    if (!item) return;

    const existingIdx = purchaseItems.findIndex((p) => p.inventory_id === item.id);
    if (existingIdx !== -1) {
      const next = [...purchaseItems];
      next[existingIdx].quantity += 1;
      next[existingIdx].total = Number(
        (next[existingIdx].quantity * next[existingIdx].unit_price).toFixed(2),
      );
      setPurchaseItems(next);
    } else {
      const defaultPrice = Number(item.cost || 0);
      setPurchaseItems((prev) => [
        ...prev,
        {
          inventory_id: item.id,
          name_ar: item.name_ar,
          unit: item.unit || "كجم",
          quantity: 1,
          unit_price: defaultPrice,
          total: defaultPrice,
        },
      ]);
    }
    setSelectedInventoryIdToAdd("");
  };

  // Inline Create New Inventory Item & Add to Invoice
  const handleCreateInlineInventoryItem = async () => {
    const cleanName = newItemName.trim();
    if (!cleanName) {
      toast.error("يرجى إدخال اسم الصنف المخزني الجديد");
      return;
    }
    const unitCost = Number(newItemCost) || 0;
    const minQty = Number(newItemMinQty) || 5;

    try {
      const created = localWarehouseStore.upsertInventoryItem(
        {
          name_ar: cleanName,
          unit: newItemUnit || "كجم",
          quantity: 0,
          min_level: minQty,
          cost: unitCost,
        },
        undefined,
        "wh-main-default",
      );
      inventoryService
        .upsertInventoryItem(
          {
            name_ar: cleanName,
            unit: newItemUnit || "كجم",
            quantity: 0,
            min_level: minQty,
            cost: unitCost,
          },
          created.id,
          "wh-main-default",
        )
        .catch(() => {});

      setInventoryItems([...localWarehouseStore.getInventory()]);
      setPurchaseItems((prev) => [
        ...prev,
        {
          inventory_id: created.id,
          name_ar: created.name_ar,
          unit: created.unit,
          quantity: 1,
          unit_price: unitCost,
          total: unitCost,
        },
      ]);
      setNewItemName("");
      setNewItemCost("");
      setIsAddingInventoryItem(false);
      toast.success(`تم تعريف الصنف "${created.name_ar}" في مخزون المطعم وإضافته للفاتورة`);
    } catch (err: any) {
      toast.error(err?.message || "تعذر إنشاء الصنف المخزني");
    }
  };

  const handleUpdatePurchaseItemRow = (
    idx: number,
    field: "quantity" | "unit_price",
    val: string,
  ) => {
    const num = Math.max(0, Number(val) || 0);
    setPurchaseItems((prev) => {
      const copy = [...prev];
      const row = { ...copy[idx], [field]: num };
      row.total = Number((Number(row.quantity) * Number(row.unit_price)).toFixed(2));
      copy[idx] = row;
      return copy;
    });
  };

  const handleRemovePurchaseItemRow = (idx: number) => {
    setPurchaseItems((prev) => prev.filter((_, i) => i !== idx));
  };

  // Filter vouchers and always present the newest transaction timestamp first.
  // Sorting by the transaction's own created_at/date keeps a late-arriving synced
  // record in the correct chronological position instead of appending it to the bottom.
  const filteredVouchers = useMemo(() => {
    return vouchers.filter((v) => {
      if (!showDeleted && v.deleted) return false;
      if (typeFilter !== "all" && v.type !== typeFilter) return false;

      if (departmentFilter !== "all") {
        const vDept: VoucherDepartmentKey =
          v.department ||
          (v.cost_center?.includes("المول")
            ? "mall"
            : v.cost_center?.includes("الحديقة")
              ? "park"
              : v.cost_center?.includes("المطعم")
                ? "restaurant"
                : "admin");
        if (vDept !== departmentFilter) return false;
      }

      if (treasuryFilter !== "all" && v.treasury_id !== treasuryFilter) return false;
      if (currencyFilter !== "all" && v.currency !== currencyFilter) return false;

      if (dateFrom) {
        const vDate = v.created_at.split("T")[0];
        if (vDate < dateFrom) return false;
      }
      if (dateTo) {
        const vDate = v.created_at.split("T")[0];
        if (vDate > dateTo) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchDesc = v.description?.toLowerCase().includes(q);
        const matchCat = v.category?.toLowerCase().includes(q);
        const matchId = v.id?.toLowerCase().includes(q);
        const matchRef =
          v.reference_number?.toLowerCase().includes(q) ||
          getDisplayVoucherReference(v).toLowerCase().includes(q);
        const matchJe = v.journal_reference?.toLowerCase().includes(q);
        const matchSup = v.supplier_name?.toLowerCase().includes(q);
        const matchCust = v.customer_name?.toLowerCase().includes(q);
        const matchBen = v.beneficiary?.toLowerCase().includes(q);
        return (
          matchDesc ||
          matchCat ||
          matchId ||
          matchRef ||
          matchJe ||
          matchSup ||
          matchCust ||
          matchBen
        );
      }

      return true;
    }).sort((a, b) => {
      const timeA = Date.parse(String(a.created_at || "")) || 0;
      const timeB = Date.parse(String(b.created_at || "")) || 0;
      if (timeA !== timeB) return timeB - timeA;
      return String(b.id || "").localeCompare(String(a.id || ""));
    });
  }, [
    vouchers,
    showDeleted,
    typeFilter,
    departmentFilter,
    treasuryFilter,
    currencyFilter,
    dateFrom,
    dateTo,
    searchQuery,
  ]);

  // Summary Metrics
  const metrics = useMemo(() => {
    const active = filteredVouchers.filter((v) => !v.deleted && !v.reverted);
    const sspRate = Number(exchangeRates.SSP || erpStore.getExchangeRate("SSP") || 6085.07);
    const receiptsByCurr: Record<string, number> = {};
    const paymentsByCurr: Record<string, number> = {};
    let totalBaseReceiptsUSD = 0;
    let totalBasePaymentsUSD = 0;
    let totalCombinedReceiptsSSP = 0;
    let totalCombinedPaymentsSSP = 0;

    active.forEach((v) => {
      const curr = String(v.currency || "USD").toUpperCase();
      const rate = Number(v.exchange_rate || exchangeRates[curr] || 1) || 1;
      const amt = Number(v.amount || 0);
      const baseAmt = curr === "USD" ? amt : amt / rate;
      const sspAmt = curr === "SSP" ? amt : baseAmt * sspRate;

      if (v.type === "receipt") {
        receiptsByCurr[curr] = (receiptsByCurr[curr] || 0) + amt;
        totalBaseReceiptsUSD += baseAmt;
        totalCombinedReceiptsSSP += sspAmt;
      } else if (v.type === "payment") {
        paymentsByCurr[curr] = (paymentsByCurr[curr] || 0) + amt;
        totalBasePaymentsUSD += baseAmt;
        totalCombinedPaymentsSSP += sspAmt;
      }
    });

    const sspReceipts = Number(receiptsByCurr.SSP || 0);
    const sspPayments = Number(paymentsByCurr.SSP || 0);
    const usdReceipts = Number(receiptsByCurr.USD || 0);
    const usdPayments = Number(paymentsByCurr.USD || 0);

    return {
      sspRate,
      totalCount: active.length,
      receiptsCount: active.filter((v) => v.type === "receipt").length,
      paymentsCount: active.filter((v) => v.type === "payment").length,
      revertedCount: filteredVouchers.filter((v) => v.reverted).length,
      receiptsByCurr,
      paymentsByCurr,
      sspReceipts,
      sspPayments,
      sspGrossTotal: sspReceipts + sspPayments,
      sspNetTotal: sspReceipts - sspPayments,
      usdReceipts,
      usdPayments,
      usdGrossTotal: usdReceipts + usdPayments,
      usdNetTotal: usdReceipts - usdPayments,
      totalBaseReceiptsUSD,
      totalBasePaymentsUSD,
      combinedTotalUSD: totalBaseReceiptsUSD + totalBasePaymentsUSD,
      netBaseUSD: totalBaseReceiptsUSD - totalBasePaymentsUSD,
      totalCombinedReceiptsSSP,
      totalCombinedPaymentsSSP,
      combinedTotalSSP: totalCombinedReceiptsSSP + totalCombinedPaymentsSSP,
      combinedNetSSP: totalCombinedReceiptsSSP - totalCombinedPaymentsSSP,
    };
  }, [filteredVouchers, exchangeRates]);

  const selectedTreasuryObj = useMemo(
    () => treasuries.find((t) => t.id === formTreasuryId),
    [treasuries, formTreasuryId],
  );

  const selectedSupplierObj = useMemo(
    () => (selectedSupplierId ? suppliers.find((s) => s.id === selectedSupplierId) : undefined),
    [suppliers, selectedSupplierId],
  );

  const selectedCustomerObj = useMemo(
    () => (selectedCustomerId ? customers.find((c) => c.id === selectedCustomerId) : undefined),
    [customers, selectedCustomerId],
  );

  const selectedEmployeeObj = useMemo(
    () => (selectedEmployeeId ? employees.find((e) => e.id === selectedEmployeeId) : undefined),
    [employees, selectedEmployeeId],
  );

  const selectedMallShopObj = useMemo(
    () => (selectedMallShopId ? mallShops.find((s) => s.id === selectedMallShopId) : undefined),
    [mallShops, selectedMallShopId],
  );

  const handleSelectMallShop = (shopId: string) => {
    setSelectedMallShopId(shopId);
    if (!shopId) return;
    setSelectedSupplierId("");
    setSelectedCustomerId("");
    setSelectedEmployeeId("");
    setIsCustodyDisbursement(false);
    const shop = mallShops.find((s) => s.id === shopId);
    if (!shop) return;
    const partyLabel =
      shop.tenant_name && shop.tenant_name !== "-" ? shop.tenant_name : shop.name_ar;
    setFormBeneficiary(partyLabel);
    setFormBeneficiaryPhone(shop.phone && shop.phone !== "-" ? shop.phone : "");
    if (formType === "receipt") {
      setFormCategory("إيراد إيجارات المول");
    }
    const shopAccCode = String(shop.account_number || "").trim();
    if (shopAccCode && level4Accounts.some((a) => a.code === shopAccCode)) {
      setFormAccountCode(shopAccCode);
    }
    if (!formAmount && Number(shop.monthly_rent || 0) > 0) {
      const rateNum = Number(formExchangeRate) || exchangeRates[formCurrency] || 1;
      const suggested =
        formCurrency === "USD"
          ? Number(shop.monthly_rent)
          : Number((Number(shop.monthly_rent) * rateNum).toFixed(2));
      setFormAmount(String(suggested));
    }
    if (!formDescription.trim()) {
      setFormDescription(
        `تحصيل إيجار محل ${shop.shop_number} (${partyLabel}) عن شهر ${mallRentMonth}/${mallRentYear}`,
      );
    }
  };

  // Resolved phone on the voucher (explicit input > selected supplier/customer/employee)
  const resolvedVoucherRawPhone = useMemo(() => {
    const explicit = formBeneficiaryPhone.trim();
    if (explicit) return explicit;
    return (
      selectedSupplierObj?.phone ||
      selectedCustomerObj?.phone ||
      selectedEmployeeObj?.phone ||
      (selectedMallShopObj?.phone && selectedMallShopObj.phone !== "-"
        ? selectedMallShopObj.phone
        : "") ||
      ""
    ).trim();
  }, [
    formBeneficiaryPhone,
    selectedSupplierObj?.phone,
    selectedCustomerObj?.phone,
    selectedEmployeeObj?.phone,
    selectedMallShopObj?.phone,
  ]);

  const resolvedVoucherWhatsAppPhone = useMemo(
    () => normalizeWhatsAppPhone(resolvedVoucherRawPhone),
    [resolvedVoucherRawPhone],
  );

  // Paid / Received Cash Amount vs Total Invoice Amount (for Credit Purchase / Credit Sale)
  const computedPaidAmount = useMemo(() => {
    if (formAmount === "" && isRestaurantPurchaseMode && !userEditedPaidAmount) {
      return Number(purchaseInvoiceTotal.toFixed(2));
    }
    return Math.max(0, Number(formAmount) || 0);
  }, [formAmount, isRestaurantPurchaseMode, userEditedPaidAmount, purchaseInvoiceTotal]);

  const computedInvoiceTotal = useMemo(() => {
    if (isRestaurantPurchaseMode && purchaseItems.length > 0) {
      return Number(purchaseInvoiceTotal.toFixed(2));
    }
    const explicitInv = Number(formInvoiceTotal);
    if (!isNaN(explicitInv) && explicitInv > computedPaidAmount) {
      return Number(explicitInv.toFixed(2));
    }
    return computedPaidAmount;
  }, [isRestaurantPurchaseMode, purchaseItems.length, purchaseInvoiceTotal, formInvoiceTotal, computedPaidAmount]);

  const computedRemainingCredit = useMemo(() => {
    return Math.max(0, Number((computedInvoiceTotal - computedPaidAmount).toFixed(2)));
  }, [computedInvoiceTotal, computedPaidAmount]);

  const splitLinesSum = useMemo(
    () =>
      Number(
        splitLines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0).toFixed(2),
      ),
    [splitLines],
  );
  const splitLinesRemaining = useMemo(
    () => Number((computedInvoiceTotal - splitLinesSum).toFixed(2)),
    [computedInvoiceTotal, splitLinesSum],
  );

  const computedVoucherAmount = computedPaidAmount;

  const isExceedingTreasuryBalance = useMemo(() => {
    if (formType !== "payment" || !selectedTreasuryObj) return false;
    return computedPaidAmount > Number(selectedTreasuryObj.balance || 0);
  }, [formType, selectedTreasuryObj, computedPaidAmount]);

  const defaultDepartmentCurrency = (() => {
    const c = resolveDefaultTreasuryForDepartment(formDepartment)?.currency;
    return c && c !== "MULTI" ? c : "USD";
  })();

  const hasEnteredVoucherData = Boolean(
    editingVoucher ||
      activeDraftId ||
      formType !== "payment" ||
      formDepartment !== "restaurant" ||
      formCategory !== "شراء خامات ومواد" ||
      formAccountCode !== "31010100" ||
      formCurrency !== defaultDepartmentCurrency ||
      formExchangeRate !== String(exchangeRates[formCurrency] || 1) ||
      userEditedExchangeRateRef.current ||
      formTreasuryId !== (resolveDefaultTreasuryForDepartment(formDepartment)?.id || "") ||
      selectedSupplierId ||
      selectedCustomerId ||
      selectedEmployeeId ||
      selectedMallShopId ||
      isCustodyDisbursement ||
      isSalaryDisbursement ||
      isLoanDisbursement ||
      isEventReservation ||
      eventTitle.trim().length > 0 ||
      Number(formAmount) > 0 ||
      Number(formInvoiceTotal) > 0 ||
      formDescription.trim().length > 0 ||
      formBeneficiary.trim().length > 0 ||
      formBeneficiaryPhone.trim().length > 0 ||
      formNotes.trim().length > 0 ||
      formAttachment.trim().length > 0 ||
      purchaseItems.length > 0 ||
      (isSplitLinesEnabled && splitLines.length > 0) ||
      hasAnyDenominations(formDenominations),
  );
  const shouldWarnOnVoucherExit = wizardStep === "entry_form" && hasEnteredVoucherData;

  const finishVoucherExit = (href?: string | null) => {
    setIsExitConfirmOpen(false);
    setPendingExitHref(null);
    if (href) {
      const target = new URL(href, window.location.href);
      if (target.origin === window.location.origin) {
        navigate({ to: `${target.pathname}${target.search}${target.hash}` as any });
      } else {
        window.location.assign(target.toString());
      }
      return;
    }
    if (mode !== "operations") {
      setIsAddModalOpen(false);
      setEditingVoucher(null);
    }
    resetWizardToStart();
  };

  const handleRequestVoucherExit = (href?: string | null) => {
    if (shouldWarnOnVoucherExit) {
      setPendingExitHref(href || null);
      setIsExitConfirmOpen(true);
      return;
    }
    finishVoucherExit(href);
  };

  const handleRequestCancel = () => handleRequestVoucherExit(null);

  const handleWizardBack = (targetStep: "select_type" | "select_dept") => {
    if (shouldWarnOnVoucherExit) {
      handleRequestVoucherExit(null);
      return;
    }
    setWizardStep(targetStep);
  };

  useEffect(() => {
    if (!shouldWarnOnVoucherExit) return;

    const handleLinkClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const anchor = event.target instanceof Element ? event.target.closest("a") : null;
      if (!anchor || anchor.getAttribute("target") === "_blank" || anchor.hasAttribute("download")) return;
      const href = (anchor as HTMLAnchorElement).href;
      if (!href || href.startsWith("javascript:") || href.startsWith("#")) return;
      const target = new URL(href, window.location.href);
      if (target.href === window.location.href) return;

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      handleRequestVoucherExit(target.toString());
    };

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };

    document.addEventListener("click", handleLinkClick, true);
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      document.removeEventListener("click", handleLinkClick, true);
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [shouldWarnOnVoucherExit]);

  const handleExecuteCancel = () => {
    setConfirmAction(null);
    if (editingVoucher) {
      setIsAddModalOpen(false);
      setEditingVoucher(null);
    } else {
      resetWizardToStart();
    }
  };

  const handleRequestSaveDraft = () => {
    setConfirmAction("draft");
  };

  const handleExecuteSaveDraft = () => {
    const draftItem = {
      id: activeDraftId || "vdraft-" + Date.now(),
      saved_at: new Date().toISOString(),
      type: formType,
      department: formDepartment,
      category: formCategory.trim() || "مصروفات نثرية وإدارية",
      account_code: formAccountCode,
      amount: String(computedPaidAmount || formAmount || ""),
      invoice_total: String(computedInvoiceTotal || ""),
      currency: formCurrency,
      exchange_rate: formExchangeRate,
      treasury_id: formTreasuryId,
      description: formDescription.trim(),
      beneficiary: formBeneficiary.trim(),
      beneficiary_phone: resolvedVoucherRawPhone || undefined,
      supplier_id: selectedSupplierId || undefined,
      customer_id: selectedCustomerId || undefined,
      employee_id: selectedEmployeeId || undefined,
      mall_shop_id: selectedMallShopId || undefined,
      mall_rent_year: mallRentYear,
      mall_rent_month: mallRentMonth,
      loan_repayment_months: isLoanDisbursement ? loanRepaymentMonths : undefined,
      purchase_items: isRestaurantPurchaseMode ? purchaseItems : undefined,
      split_lines: isSplitLinesEnabled && splitLines.length > 0 ? splitLines : undefined,
      cash_denominations: hasAnyDenominations(formDenominations)
        ? normalizeDenominationCounts(formDenominations)
        : undefined,
    };

    const filtered = voucherDrafts.filter((d) => d.id !== draftItem.id);
    saveVoucherDraftsList([draftItem, ...filtered]);
    setConfirmAction(null);
    setIsAddModalOpen(false);
    resetWizardToStart();
    toast.success("تم حفظ السند كمسودة بنجاح ويمكنك استكماله في أي وقت");
  };

  const handleSaveDraftAndExit = () => {
    const href = pendingExitHref;
    handleExecuteSaveDraft();
    setIsExitConfirmOpen(false);
    setPendingExitHref(null);
    if (href) {
      const target = new URL(href, window.location.href);
      if (target.origin === window.location.origin) {
        navigate({ to: `${target.pathname}${target.search}${target.hash}` as any });
      } else {
        window.location.assign(target.toString());
      }
    }
  };

  const handleDiscardVoucherAndExit = () => finishVoucherExit(pendingExitHref);

  const validateVoucherBeforePost = (): boolean => {
    if (computedInvoiceTotal <= 0 && computedPaidAmount <= 0) {
      toast.error("يرجى إدخال مبلغ صحيح أكبر من الصفر");
      return false;
    }
    if (computedPaidAmount > computedInvoiceTotal && Number(formInvoiceTotal) > 0) {
      toast.error("المبلغ المدفوع لا يمكن أن يتجاوز إجمالي قيمة الفاتورة");
      return false;
    }
    if (!formTreasuryId) {
      toast.error("يرجى اختيار الخزينة أو الحساب البنكي");
      return false;
    }
    if (!formCategory.trim()) {
      toast.error("يرجى اختيار بند السند");
      return false;
    }
    // Invoices / purchase items and suppliers are optional unless remaining credit needs a counterparty
    if (computedRemainingCredit > 0 && !selectedSupplierId && !selectedCustomerId) {
      toast.error(
        "عند وجود مبلغ متبقٍ بالآجل يجب تحديد المورد أو العميل لترحيل المبلغ الآجل على حسابه",
      );
      return false;
    }
    if (formType === "payment" && isLoanDisbursement) {
      if (!selectedEmployeeId || !employees.some((employee) => employee.id === selectedEmployeeId)) {
        toast.error("يرجى اختيار الموظف المستفيد من السلفة.");
        return false;
      }
      if (
        loanDeductionFrequency === "monthly" &&
        (!Number.isInteger(Number(loanRepaymentMonths)) || loanRepaymentMonths < 1 || loanRepaymentMonths > 60)
      ) {
        toast.error("يرجى تحديد مدة خصم صحيحة من شهر إلى 60 شهرًا.");
        return false;
      }
      if (
        loanDeductionFrequency === "daily" &&
        (!Number.isInteger(Number(loanRepaymentDays)) || loanRepaymentDays < 1 || loanRepaymentDays > 365)
      ) {
        toast.error("يرجى تحديد عدد أيام خصم صحيح من يوم إلى 365 يومًا.");
        return false;
      }
      if (!loanDeductionStartDate) {
        toast.error("يرجى تحديد تاريخ بدء خصم السلفة.");
        return false;
      }
    }
    const selectedAccount = accounts.find((a) => a.code === formAccountCode);
    if (!isLevel4Account(selectedAccount)) {
      toast.error("يجب اختيار حساب محاسبي تشغيلي من المستوى الرابع");
      return false;
    }
    if (isSplitLinesEnabled && purchaseItems.length === 0) {
      if (splitLines.length === 0) {
        toast.error("أضف بنداً واحداً على الأقل عند تفعيل توزيع البنود المتعددة");
        return false;
      }
      for (let i = 0; i < splitLines.length; i++) {
        const line = splitLines[i];
        if (!String(line.category || "").trim()) {
          toast.error(`اختر البند في السطر رقم ${i + 1}`);
          return false;
        }
        const lineAcc = accounts.find((a) => a.code === line.account_code);
        if (!isLevel4Account(lineAcc)) {
          toast.error(`اختر حساباً محاسبياً من المستوى الرابع للبند رقم ${i + 1}`);
          return false;
        }
        if (!Number.isFinite(Number(line.amount)) || Number(line.amount) <= 0) {
          toast.error(`أدخل مبلغاً أكبر من الصفر للبند رقم ${i + 1}`);
          return false;
        }
      }
      if (Math.round(splitLinesSum * 100) !== Math.round(computedInvoiceTotal * 100)) {
        toast.error(
          `مجموع مبالغ البنود (${splitLinesSum.toLocaleString()}) يجب أن يساوي إجمالي قيمة السند (${computedInvoiceTotal.toLocaleString()})`,
        );
        return false;
      }
    }
    return true;
  };

  const handleRequestPost = () => {
    if (!validateVoucherBeforePost()) return;
    if (isExceedingTreasuryBalance) {
      toast.warning("تنبيه: مبلغ الصرف أكبر من الرصيد الحالي بالخزينة المختارة.");
    }
    handleSaveDocument(true);
  };

  // Save Document (Create or Update) and Transition to Print View
  const handleSaveDocument = (shouldPrintAfterSave = true) => {
    if (!validateVoucherBeforePost()) return;
    const paidAmt = computedPaidAmount;
    const invTotalAmt = computedInvoiceTotal;
    const remCreditAmt = computedRemainingCredit;

    const supplierObj = selectedSupplierObj;
    const customerObj = selectedCustomerObj;
    const employeeObj = selectedEmployeeObj;
    const mallShopObj = selectedMallShopObj;
    const preset = DEPARTMENT_PRESETS[formDepartment];
    const effectivePhone = resolvedVoucherRawPhone || undefined;

    const activeVoucherLang = translator.getLanguage() === "en" ? "en" : "ar";

    const triggerVoucherWhatsApp = (savedVoucher: Voucher) => {
      if (!autoSendWhatsApp) return;
      const waPhone = normalizeWhatsAppPhone(savedVoucher.beneficiary_phone || effectivePhone);
      if (!waPhone) return;
      const voucherLang = savedVoucher.issued_lang || activeVoucherLang;
      const partyDisplay =
        savedVoucher.supplier_name ||
        savedVoucher.customer_name ||
        (voucherLang === "en" && employeeObj?.name_en
          ? employeeObj.name_en
          : savedVoucher.employee_name) ||
        savedVoucher.beneficiary ||
        "";
      const msg = buildVoucherWhatsAppMessage({
        voucherType: savedVoucher.type === "receipt" ? "receipt" : "payment",
        language: voucherLang,
        referenceNumber: getDisplayVoucherReference(savedVoucher),
        entityTitle: preset.entityTitle,
        entityTitleEn: preset.entityTitleEn,
        partyName: partyDisplay,
        amount: Number(savedVoucher.paid_amount ?? savedVoucher.amount ?? paidAmt),
        currency: savedVoucher.currency || formCurrency,
        invoiceTotal: Number(savedVoucher.invoice_total ?? invTotalAmt),
        remainingCredit: Number(savedVoucher.remaining_credit ?? remCreditAmt),
        description: formDescription.trim() || formNotes.trim() || undefined,
        date: savedVoucher.created_at,
      });
      openWhatsAppConversation(waPhone, msg);
      toast.info(
        voucherLang === "en"
          ? `WhatsApp opened to send confirmation to ${partyDisplay || waPhone}`
          : `تم فتح واتساب لإرسال رسالة التأكيد إلى ${partyDisplay || waPhone}`,
      );
    };

    const autoDescription = formDescription.trim()
      ? formDescription.trim()
      : isGoodsInventoryPurchaseActive
        ? `فاتورة شراء خامات ومواد للمطعم (${purchaseItems.length} أصناف)`
        : "";

    const presetCostCenter = preset.costCenter;
    const rateNum = Number(formExchangeRate) || exchangeRates[formCurrency] || 1;
    const normalizedDenomsToSave = hasAnyDenominations(formDenominations)
      ? normalizeDenominationCounts(formDenominations)
      : undefined;
    const normalizedSplitLinesToSave: VoucherSplitLine[] | undefined =
      isSplitLinesEnabled && purchaseItems.length === 0 && splitLines.length > 0
        ? splitLines.map((line, idx) => {
            const acc = accounts.find((a) => a.code === line.account_code);
            return {
              id: line.id || `vsplit-${Date.now()}-${idx + 1}`,
              category: String(line.category || formCategory).trim(),
              account_code: String(line.account_code || formAccountCode).trim(),
              account_name: acc?.name_ar || line.account_name || undefined,
              description: String(line.description || "").trim() || undefined,
              amount: Number(Number(line.amount || 0).toFixed(2)),
            };
          })
        : undefined;

    const allEmployeeLoans = erpStore.getState().loans || [];
    const linkedEmployeeLoan = editingVoucher
      ? allEmployeeLoans.find(
          (loan) => loan.id === editingVoucher.employee_loan_id || loan.linked_voucher_id === editingVoucher.id,
        )
      : undefined;
    const legacyLoanNotes = editingVoucher
      ? String(editingVoucher.description || "").trim() ||
        `صرف سلفة للموظف ${editingVoucher.employee_name || editingVoucher.beneficiary || ""}`
      : "";
    const legacyLoanMatches = editingVoucher && isLoanDisbursement && !linkedEmployeeLoan
      ? allEmployeeLoans.filter(
          (loan) =>
            !loan.linked_voucher_id &&
            loan.employee_id === editingVoucher.employee_id &&
            String(loan.date || "").slice(0, 10) === String(editingVoucher.created_at || "").slice(0, 10) &&
            String(loan.currency || "").toUpperCase() === String(editingVoucher.currency || "").toUpperCase() &&
            String(loan.treasury_id || "") === String(editingVoucher.treasury_id || "") &&
            Math.abs(Number(loan.amount || 0) - Number(editingVoucher.paid_amount ?? editingVoucher.amount ?? 0)) < 0.005 &&
            String(loan.notes || "").trim() === legacyLoanNotes,
        )
      : [];
    if (legacyLoanMatches.length > 1) {
      toast.error("يوجد أكثر من سجل سلفة قديم مطابق لهذا السند؛ تم إيقاف التعديل لمنع تكرار الخصم.");
      return;
    }
    const matchedLegacyEmployeeLoan = legacyLoanMatches.length === 1 ? legacyLoanMatches[0] : undefined;
    const currentLinkedLoan = linkedEmployeeLoan || matchedLegacyEmployeeLoan;
    if (editingVoucher && currentLinkedLoan && !isLoanDisbursement) {
      toast.error("لا يمكن تحويل سند سلفة مرتبط بقسط قائم إلى مصروف عادي. اعكس السند أولاً ثم أنشئ السند الصحيح.");
      return;
    }
    if (currentLinkedLoan && selectedEmployeeId !== currentLinkedLoan.employee_id && Number(currentLinkedLoan.paid_amount || 0) > 0) {
      toast.error("لا يمكن تغيير الموظف بعد سداد جزء من السلفة.");
      return;
    }
    if (currentLinkedLoan && paidAmt + 0.005 < Number(currentLinkedLoan.paid_amount || 0)) {
      toast.error("لا يمكن تخفيض السلفة إلى أقل من المبلغ الذي تم سداده بالفعل.");
      return;
    }

    if (isSavingVoucherRef.current) return;
    isSavingVoucherRef.current = true;

    try {
      if (editingVoucher) {
        const updated = erpStore.updateVoucher(editingVoucher.id, {
          type: formType,
          department: formDepartment,
          category: formCategory.trim(),
          amount: paidAmt,
          invoice_total: invTotalAmt,
          paid_amount: paidAmt,
          remaining_credit: remCreditAmt,
          currency: formCurrency,
          exchange_rate: rateNum,
          treasury_id: formTreasuryId,
          account_code: formAccountCode,
          description: autoDescription,
          cost_center: presetCostCenter,
          beneficiary:
            formBeneficiary.trim() ||
            supplierObj?.name_ar ||
            customerObj?.name_ar ||
            employeeObj?.name ||
            undefined,
          beneficiary_phone: effectivePhone,
          employee_id: selectedEmployeeId || undefined,
          employee_name: employeeObj?.name || undefined,
          notes: formNotes.trim() || undefined,
          attachment: formAttachment.trim() || undefined,
          supplier_id: selectedSupplierId || undefined,
          supplier_name: supplierObj?.name_ar || undefined,
          supplier_account_code: supplierObj?.account_code || undefined,
          customer_id: selectedCustomerId || undefined,
          customer_name: customerObj?.name_ar || undefined,
          customer_account_code: customerObj?.account_code || undefined,
          purchase_items: isGoodsInventoryPurchaseActive ? purchaseItems : [],
          split_lines: normalizedSplitLinesToSave || null,
          is_custody:
            formType === "payment" && isCustodyDisbursement && Boolean(selectedEmployeeId),
          issued_lang: activeVoucherLang,
          mall_shop_id: mallShopObj ? mallShopObj.id : "",
          mall_shop_number: mallShopObj?.shop_number || "",
          mall_shop_account_code: mallShopObj?.account_number || "",
          mall_rent_year: mallShopObj ? mallRentYear : undefined,
          mall_rent_month: mallShopObj ? mallRentMonth : undefined,
          cash_denominations: normalizedDenomsToSave || {},
        });

        if (formType === "payment" && isCustodyDisbursement && selectedEmployeeId && employeeObj) {
          const existingCustody = erpStore
            .getEmployeeCustodies()
            .find((c) => c.disbursement_voucher_id === editingVoucher.id);
          if (!existingCustody) {
            const treasuryObj = treasuries.find((t) => t.id === formTreasuryId);
            erpStore.createEmployeeCustody({
              voucher_id: updated.id,
              voucher_reference: getDisplayVoucherReference(updated),
              employee_id: employeeObj.id,
              employee_name: employeeObj.name,
              employee_phone: effectivePhone || employeeObj.phone,
              treasury_id: formTreasuryId,
              treasury_name: treasuryObj?.name_ar,
              amount: paidAmt,
              currency: formCurrency,
              purpose: autoDescription || `صرف عهدة موظف - ${employeeObj.name}`,
              cost_center: presetCostCenter,
              department: formDepartment,
              custody_account_code: formAccountCode || "15010900",
              notes: formNotes.trim() || undefined,
            });
          }
        }

        if (formType === "payment" && isSalaryDisbursement && selectedEmployeeId && employeeObj) {
          const currentMonth = new Date().toISOString().slice(0, 7);
          if (!erpStore.state.payrolls) erpStore.state.payrolls = [];
          let existingPay = erpStore.state.payrolls.find(
            (p) => p.employee_id === selectedEmployeeId && p.month === currentMonth
          );
          if (!existingPay) {
            existingPay = {
              id: "pay-" + Date.now(),
              employee_id: selectedEmployeeId,
              month: currentMonth,
              basic_salary: paidAmt,
              currency: formCurrency,
              bonuses: 0,
              deductions: 0,
              loan_deduction: 0,
              net_salary: paidAmt,
              status: "paid",
              treasury_id: formTreasuryId,
              voucher_id: updated.id,
            };
            erpStore.state.payrolls.push(existingPay);
          } else {
            existingPay.status = "paid";
            existingPay.net_salary = paidAmt;
            existingPay.treasury_id = formTreasuryId;
            existingPay.voucher_id = updated.id;
          }
          erpStore.saveState();
          erpStore.notify();
        }

        if (formType === "payment" && isLoanDisbursement && selectedEmployeeId && employeeObj) {
          erpStore.syncVoucherEmployeeLoan(
            updated.id,
            selectedEmployeeId,
            paidAmt,
            formCurrency,
            loanRepaymentMonths,
            autoDescription || `صرف سلفة للموظف ${employeeObj.name}`,
            currentLinkedLoan?.id,
            {
              deduction_frequency: loanDeductionFrequency,
              deduction_start_date: loanDeductionStartDate,
              repayment_days: loanRepaymentDays,
              exchange_rate: rateNum,
            },
          );
        }

        toast.success(
          `تم تحديث وترحيل السند #${getDisplayVoucherReference(updated) || updated.id.substring(4, 9)} بنجاح`,
        );
        triggerVoucherWhatsApp(updated);
        setConfirmAction(null);
        setEditingVoucher(null);
        loadData();
        isSavingVoucherRef.current = false;
        if (shouldPrintAfterSave) {
          setPrintedVoucherAfterPost(updated);
          setWizardStep("print_preview");
          handlePrintSingleVoucher(updated);
        } else {
          setIsAddModalOpen(false);
        }
      } else {
        const shouldBookEventReservation =
          formType === "receipt" &&
          formDepartment === "park" &&
          (isEventReservation || isParkEventCategory(formCategory) || formAccountCode === "43020400");

        const resolvedAccountCodeForSave = shouldBookEventReservation
          ? erpStore.ensureEventsRevenueAccount()
          : formAccountCode;

        const created = erpStore.createVoucher(
          formType,
          formCategory.trim(),
          paidAmt,
          formTreasuryId,
          autoDescription,
          presetCostCenter,
          formAttachment.trim() || undefined,
          formCurrency,
          rateNum,
          resolvedAccountCodeForSave,
          {
            department: formDepartment,
            beneficiary:
              formBeneficiary.trim() ||
              supplierObj?.name_ar ||
              customerObj?.name_ar ||
              employeeObj?.name ||
              undefined,
            beneficiary_phone: effectivePhone,
            employee_id: selectedEmployeeId || undefined,
            employee_name: employeeObj?.name || undefined,
            notes: formNotes.trim() || eventTitle.trim() || undefined,
            supplier_id: selectedSupplierId || undefined,
            supplier_name: supplierObj?.name_ar || undefined,
            supplier_account_code: supplierObj?.account_code || undefined,
            customer_id: selectedCustomerId || undefined,
            customer_name: customerObj?.name_ar || undefined,
            customer_account_code: customerObj?.account_code || undefined,
            invoice_total: invTotalAmt,
            paid_amount: paidAmt,
            remaining_credit: remCreditAmt,
            purchase_items: isGoodsInventoryPurchaseActive ? purchaseItems : undefined,
            split_lines: normalizedSplitLinesToSave,
            is_custody:
              formType === "payment" && isCustodyDisbursement && Boolean(selectedEmployeeId),
            is_event_reservation: shouldBookEventReservation || undefined,
            event_start_datetime: shouldBookEventReservation ? eventStartDatetime : undefined,
            event_end_datetime: shouldBookEventReservation ? eventEndDatetime : undefined,
            issued_lang: activeVoucherLang,
            mall_shop_id: mallShopObj?.id || undefined,
            mall_shop_number: mallShopObj?.shop_number || undefined,
            mall_shop_account_code: mallShopObj?.account_number || undefined,
            mall_rent_year: mallShopObj ? mallRentYear : undefined,
            mall_rent_month: mallShopObj ? mallRentMonth : undefined,
            cash_denominations: normalizedDenomsToSave,
          },
        );

        let createdCustody: any = null;
        if (formType === "payment" && isCustodyDisbursement && selectedEmployeeId && employeeObj) {
          const treasuryObj = treasuries.find((t) => t.id === formTreasuryId);
          createdCustody = erpStore.createEmployeeCustody({
            voucher_id: created.id,
            voucher_reference: getDisplayVoucherReference(created),
            employee_id: employeeObj.id,
            employee_name: employeeObj.name,
            employee_phone: effectivePhone || employeeObj.phone,
            treasury_id: formTreasuryId,
            treasury_name: treasuryObj?.name_ar,
            amount: paidAmt,
            currency: formCurrency,
            purpose: autoDescription || `صرف عهدة موظف - ${employeeObj.name}`,
            cost_center: presetCostCenter,
            department: formDepartment,
            custody_account_code: formAccountCode || "15010900",
            notes: formNotes.trim() || undefined,
          });
        }

        if (formType === "payment" && isSalaryDisbursement && selectedEmployeeId && employeeObj) {
          const currentMonth = new Date().toISOString().slice(0, 7);
          if (!erpStore.state.payrolls) erpStore.state.payrolls = [];
          let existingPay = erpStore.state.payrolls.find(
            (p) => p.employee_id === selectedEmployeeId && p.month === currentMonth
          );
          if (!existingPay) {
            existingPay = {
              id: "pay-" + Date.now(),
              employee_id: selectedEmployeeId,
              month: currentMonth,
              basic_salary: paidAmt,
              currency: formCurrency,
              bonuses: 0,
              deductions: 0,
              loan_deduction: 0,
              net_salary: paidAmt,
              status: "paid",
              treasury_id: formTreasuryId,
              voucher_id: created.id,
            };
            erpStore.state.payrolls.push(existingPay);
          } else {
            existingPay.status = "paid";
            existingPay.net_salary = paidAmt;
            existingPay.treasury_id = formTreasuryId;
            existingPay.voucher_id = created.id;
          }
          erpStore.saveState();
          erpStore.notify();
        }

        if (formType === "payment" && isLoanDisbursement && selectedEmployeeId && employeeObj) {
          erpStore.syncVoucherEmployeeLoan(
            created.id,
            selectedEmployeeId,
            paidAmt,
            formCurrency,
            loanRepaymentMonths,
            autoDescription || `صرف سلفة للموظف ${employeeObj.name}`,
            undefined,
            {
              deduction_frequency: loanDeductionFrequency,
              deduction_start_date: loanDeductionStartDate,
              repayment_days: loanRepaymentDays,
              exchange_rate: rateNum,
            },
          );
        }

        let createdEventReservation: any = null;
        if (shouldBookEventReservation) {
          const eventCustomerName =
            customerObj?.name_ar ||
            formBeneficiary.trim() ||
            eventTitle.trim() ||
            "عميل حجز إيفنت";
          const eventStatement =
            eventTitle.trim() ||
            formDescription.trim() ||
            formNotes.trim() ||
            "حجز إيفنت / حفلة - حديقة جوبا";
          try {
            createdEventReservation = erpStore.createReservation({
              customer_name: eventCustomerName,
              customer_phone: effectivePhone || customerObj?.phone || "—",
              currency: formCurrency,
              exchange_rate: rateNum,
              treasury_id: formTreasuryId,
              park_tickets_amount: paidAmt,
              restaurant_amount: 0,
              total_amount: paidAmt,
              start_datetime: eventStartDatetime || getDefaultEventDateRange().start,
              end_datetime: eventEndDatetime || getDefaultEventDateRange().end,
              statement: eventStatement,
              issued_lang: activeVoucherLang,
              reservation_type: "event",
              linked_voucher_id: created.id,
              linked_voucher_ref: getDisplayVoucherReference(created),
              linked_journal_ref: created.journal_reference,
              skipFinancialPosting: true,
            });
          } catch (resErr) {
            console.warn("Could not auto-create event reservation:", resErr);
          }
        }

        if (activeDraftId) {
          saveVoucherDraftsList(voucherDrafts.filter((d) => d.id !== activeDraftId));
          setActiveDraftId(null);
        }

        toast.success(
          createdCustody
            ? `تم صرف العهدة #${createdCustody.custody_number} للموظف ${employeeObj?.name} وترحيل سند الصرف #${getDisplayVoucherReference(created)} بنجاح`
            : createdEventReservation
              ? `تم حفظ سند القبض #${getDisplayVoucherReference(created)} وتسجيل حجز الإيفنت #${createdEventReservation.reservation_number} تلقائياً في مربع الحجوزات`
              : `تم حفظ وترحيل ${formType === "receipt" ? "سند القبض" : "سند الصرف"} #${getDisplayVoucherReference(created)} بنجاح`,
        );
        triggerVoucherWhatsApp(created);
        setConfirmAction(null);
        setIsCustodyDisbursement(false);
        setIsEventReservation(false);
        setEventTitle("");
        loadData();
        isSavingVoucherRef.current = false;
        if (shouldPrintAfterSave) {
          setPrintedVoucherAfterPost(created);
          setWizardStep("print_preview");
          handlePrintSingleVoucher(created);
        } else {
          resetWizardToStart();
        }
      }
    } catch (err: any) {
      isSavingVoucherRef.current = false;
      toast.error(err?.message || "حدث خطأ أثناء حفظ السند المالي");
    }
  };

  const handleConfirmRevert = () => {
    if (!voucherToRevert) return;
    if (!revertReason.trim()) {
      toast.error("يرجى كتابة سبب إرجاع / عكس السند المالي للتوثيق");
      return;
    }
    try {
      const res = erpStore.revertVoucher(voucherToRevert.id, revertReason.trim());
      toast.success(
        `تم عكس السند بنجاح وتوليد قيد عكسي رقم #${res.reversalEntry?.reference || "REV"}`,
      );
      setVoucherToRevert(null);
      setRevertReason("");
      loadData();
    } catch (err: any) {
      toast.error(err?.message || "تعذر إرجاع السند");
    }
  };

  const handleConfirmDelete = () => {
    if (!voucherToDelete) return;
    if (!deleteReason.trim()) {
      toast.error("يرجى كتابة سبب حذف السند (Void) للتوثيق في سجل العمليات");
      return;
    }
    try {
      const ok = erpStore.deleteVoucher(voucherToDelete.id, deleteReason.trim());
      if (ok) {
        toast.success(
          "تم حذف السند والإيصال (Void) وعكس أثره المالي والمحاسبي والمخزني مع بقاء الإجراء مسجلاً في سجل العمليات",
        );
        setVoucherToDelete(null);
        setDeleteReason("");
        loadData();
      }
    } catch (err: any) {
      toast.error(err?.message || "تعذر حذف السند (Void)");
    }
  };

  const getLinkedJournalEntry = (v: Voucher) => {
    return journalEntries.find(
      (je) =>
        je.id === v.journal_entry_id ||
        (v.journal_reference && je.reference === v.journal_reference) ||
        je.reference?.endsWith(v.id.substring(4, 9).toUpperCase()),
    );
  };

  const getAccountName = (code?: string) => {
    if (!code) return "غير محدد";
    const found = accounts.find((a) => a.code === code);
    return found ? `${found.name_ar} (${found.code})` : `حساب #${code}`;
  };

  const getTreasuryName = (id: string) => {
    const found = treasuries.find((t) => t.id === id);
    return found ? found.name_ar : id;
  };

  const getVoucherDepartmentPreset = (v: Voucher): DepartmentPreset => {
    const deptKey: VoucherDepartmentKey =
      v.department ||
      (v.cost_center?.includes("المول")
        ? "mall"
        : v.cost_center?.includes("الحديقة")
          ? "park"
          : v.cost_center?.includes("المطعم")
            ? "restaurant"
            : "admin");
    return DEPARTMENT_PRESETS[deptKey] || DEPARTMENT_PRESETS.admin;
  };

  const handlePrintSingleVoucher = (v: Voucher) => {
    const linkedJe = getLinkedJournalEntry(v);
    const deptPreset = getVoucherDepartmentPreset(v);
    const docRef = getDisplayVoucherReference(v) || v.id.substring(0, 10).toUpperCase();
    const hasPurchaseItems = Array.isArray(v.purchase_items) && v.purchase_items.length > 0;
    const hasSplitLines = Array.isArray(v.split_lines) && v.split_lines.length > 0;

    const partyLabel = v.supplier_name
      ? "المورد"
      : v.customer_name
        ? "العميل"
        : v.employee_name
          ? "الموظف"
          : v.type === "receipt"
            ? "استلمنا من"
            : "يصرف إلى";

    const partyName = v.supplier_name
      ? `${v.supplier_name}${v.supplier_account_code ? ` (#${v.supplier_account_code})` : ""}`
      : v.customer_name
        ? `${v.customer_name}${v.customer_account_code ? ` (#${v.customer_account_code})` : ""}`
        : v.employee_name || v.beneficiary || "—";

    printHalfA4VoucherDocument({
      voucherType: v.type,
      title: `${v.type === "receipt" ? `سند قبض — ${deptPreset.entityTitle}` : `سند صرف — ${deptPreset.entityTitle}`} #${docRef}`,
      entityTitle: deptPreset.entityTitle,
      departmentLabel: deptPreset.label,
      documentNo: docRef,
      dateText: new Date(v.created_at).toLocaleString("ar-EG"),
      statusLabel: v.reverted ? "معكوس / ملغي" : "معتمد ومرحّل",
      amount: Number(v.amount || 0),
      currency: v.currency || "USD",
      exchangeRate: v.exchange_rate,
      invoiceTotal: v.invoice_total,
      remainingCredit: v.remaining_credit,
      treasuryName: getTreasuryName(v.treasury_id),
      accountName: hasSplitLines
        ? `متعدد الحسابات (${v.split_lines!.length} بنود)`
        : getAccountName(v.account_code),
      journalReference: v.journal_reference || linkedJe?.reference || "—",
      partyLabel,
      partyName,
      category: hasSplitLines ? `${v.category} (${v.split_lines!.length} بنود)` : v.category,
      description: extractManualVoucherStatement(v.description),
      purchaseItems: hasPurchaseItems ? v.purchase_items : undefined,
      splitLines: hasSplitLines ? v.split_lines : undefined,
      lang: v.issued_lang || translator.getLanguage(),
    });
  };

  const handlePrintAllFiltered = () => {
    const periodText =
      dateFrom || dateTo
        ? `من ${dateFrom || "البداية"} إلى ${dateTo || "الآن"}`
        : "كامل الفترة (بدون تحديد تاريخ)";
    const fmtNum = (val: number, maxFrac = 2) =>
      Number(val || 0).toLocaleString("en-US", { maximumFractionDigits: maxFrac });

    const topSummaryHtml = `
      <div style="border:1.8px solid #000000;border-radius:6px;padding:10px 12px;margin-bottom:12px;background:#ffffff;color:#000000;">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #000000;padding-bottom:6px;margin-bottom:8px;font-size:12px;font-weight:bold;">
          <span>ملخص تقارير السندات للفترة المختارة: ${periodText}</span>
          <span style="font-family:monospace;">المعامل: 1 USD = ${fmtNum(metrics.sspRate)} SSP</span>
        </div>
        <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:8px;text-align:center;">
          <div style="border:1px solid #000000;border-radius:4px;padding:6px;background:#f5f5f5;">
            <div style="font-size:10px;font-weight:bold;">إجمالي المبالغ بالسوداني</div>
            <div style="font-size:13px;font-weight:900;font-family:monospace;margin-top:2px;">${fmtNum(metrics.sspGrossTotal)} SSP</div>
            <div style="font-size:9px;margin-top:2px;">قبض: ${fmtNum(metrics.sspReceipts)} | صرف: ${fmtNum(metrics.sspPayments)}</div>
          </div>
          <div style="border:1px solid #000000;border-radius:4px;padding:6px;background:#f5f5f5;">
            <div style="font-size:10px;font-weight:bold;">إجمالي المبالغ بالدولار</div>
            <div style="font-size:13px;font-weight:900;font-family:monospace;margin-top:2px;">$${fmtNum(metrics.usdGrossTotal)}</div>
            <div style="font-size:9px;margin-top:2px;">قبض: $${fmtNum(metrics.usdReceipts)} | صرف: $${fmtNum(metrics.usdPayments)}</div>
          </div>
          <div style="border:1px solid #000000;border-radius:4px;padding:6px;background:#f5f5f5;">
            <div style="font-size:10px;font-weight:bold;">إجمالي المجموع بالسوداني</div>
            <div style="font-size:13px;font-weight:900;font-family:monospace;margin-top:2px;">${fmtNum(metrics.combinedTotalSSP)} SSP</div>
            <div style="font-size:9px;margin-top:2px;">الصافي: ${metrics.combinedNetSSP >= 0 ? "+" : ""}${fmtNum(metrics.combinedNetSSP)} SSP</div>
          </div>
          <div style="border:1px solid #000000;border-radius:4px;padding:6px;background:#f5f5f5;">
            <div style="font-size:10px;font-weight:bold;">إجمالي المجموع بالدولار</div>
            <div style="font-size:13px;font-weight:900;font-family:monospace;margin-top:2px;">$${fmtNum(metrics.combinedTotalUSD)}</div>
            <div style="font-size:9px;margin-top:2px;">الصافي: ${metrics.netBaseUSD >= 0 ? "+" : ""}$${fmtNum(metrics.netBaseUSD)}</div>
          </div>
          <div style="border:1px solid #000000;border-radius:4px;padding:6px;background:#f5f5f5;">
            <div style="font-size:10px;font-weight:bold;">المعامل</div>
            <div style="font-size:14px;font-weight:900;font-family:monospace;margin-top:4px;">${fmtNum(metrics.sspRate)} SSP</div>
            <div style="font-size:9px;margin-top:2px;">لكل 1 دولار أمريكي</div>
          </div>
        </div>
      </div>
    `;

    printProfessionalReport({
      title: "سجل السندات المالية الموحد (سندات القبض والصرف)",
      subtitle: `الفترة: ${periodText} | تاريخ التقرير: ${new Date().toLocaleString("ar-EG")} | إجمالي السندات: ${filteredVouchers.length}`,
      topSummaryHtml,
      landscape: true,
      summaryCards: [
        { label: "إجمالي السندات النشطة", value: `${metrics.totalCount} سند` },
        {
          label: "إجمالي المقبوضات (مقوم بـ USD)",
          value: `$${fmtNum(metrics.totalBaseReceiptsUSD)}`,
        },
        {
          label: "إجمالي المدفوعات (مقوم بـ USD)",
          value: `$${fmtNum(metrics.totalBasePaymentsUSD)}`,
        },
        {
          label: "صافي التدفق (مقوم بـ USD)",
          value: `$${fmtNum(metrics.netBaseUSD)}`,
        },
      ],
      columns: [
        "رقم السند",
        "التاريخ",
        "النوع",
        "الجهة / القسم",
        "البند / المورد / العميل",
        "البيان",
        "الخزينة",
        "الحساب المحاسبي",
        "المدفوع",
        "المتبقي آجل",
        "العملة",
        "رقم القيد",
        "الحالة",
      ],
      noTranslateColumns: ["col_5"],
      rows: filteredVouchers.map((v) => {
        const dept = getVoucherDepartmentPreset(v);
        const party = v.supplier_name || v.customer_name || v.beneficiary;
        return [
          getDisplayVoucherReference(v) || v.id.substring(4, 10).toUpperCase(),
          new Date(v.created_at).toLocaleDateString("ar-EG"),
          v.type === "receipt" ? "سند قبض" : "سند صرف",
          dept.entityTitle,
          party ? `${v.category} (${party})` : v.category,
          extractManualVoucherStatement(v.description) || "—",
          getTreasuryName(v.treasury_id),
          getAccountName(v.account_code),
          Number(v.amount).toLocaleString(),
          Number(v.remaining_credit || 0).toLocaleString(),
          v.currency,
          v.journal_reference || "—",
          v.deleted ? "محذوف" : v.reverted ? "معكوس" : "معتمد",
        ];
      }),
    });
  };

  const handleExportAllFilteredExcel = () => {
    const headers = [
      "رقم السند",
      "التاريخ",
      "النوع",
      "الجهة / القسم",
      "البند",
      "المورد / العميل / المستفيد",
      "الخزينة",
      "الحساب المحاسبي",
      "إجمالي الفاتورة",
      "المبلغ المدفوع / المقبوض",
      "المتبقي آجل",
      "العملة",
      "معامل الصرف",
      "رقم القيد",
      "البيان",
      "الحالة",
    ];
    const rows = filteredVouchers.map((v) => {
      const dept = getVoucherDepartmentPreset(v);
      return [
        getDisplayVoucherReference(v) || v.id.substring(4, 10).toUpperCase(),
        new Date(v.created_at).toLocaleDateString("ar-EG"),
        v.type === "receipt" ? "سند قبض" : "سند صرف",
        dept.entityTitle,
        v.category,
        v.supplier_name || v.customer_name || v.beneficiary || "—",
        getTreasuryName(v.treasury_id),
        getAccountName(v.account_code),
        String(v.invoice_total ?? v.amount ?? 0),
        String(v.amount ?? 0),
        String(v.remaining_credit ?? 0),
        v.currency,
        String(v.exchange_rate || 1),
        v.journal_reference || "—",
        extractManualVoucherStatement(v.description),
        v.deleted ? "محذوف" : v.reverted ? "معكوس" : "معتمد",
      ];
    });
    exportRowsToExcelCsv(`سجل_السندات_المالية_${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
    toast.success("تم تصدير سجل السندات إلى ملف إكسيل بنجاح");
  };

  return (
    <div className="space-y-4" dir="rtl">
      {mode === "operations" ? null : (
        <>
          {/* Selected Period Totals & Exchange Rate Summary Banner at Very Top */}
          <div className="bg-card rounded-2xl border border-indigo-200 dark:border-indigo-800/60 p-4 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border">
              <div className="flex items-center gap-2 text-xs sm:text-sm font-black text-foreground">
                <Clock className="w-4 h-4 text-indigo-600" />
                <span>ملخص الفترة المحددة لتقارير السندات:</span>
                <span className="px-2.5 py-0.5 rounded-lg bg-muted text-foreground font-mono text-xs">
                  {dateFrom || dateTo
                    ? `من ${dateFrom || "البداية"} إلى ${dateTo || "الآن"}`
                    : "كامل الفترة"}
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs font-black text-indigo-700 dark:text-indigo-300 bg-indigo-500/10 border border-indigo-500/20 px-3 py-1 rounded-lg">
                <span>المعامل:</span>
                <span className="font-mono">
                  1 USD = {metrics.sspRate.toLocaleString("en-US", { maximumFractionDigits: 2 })} SSP
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5">
              <div className="rounded-xl border border-border bg-muted/30 p-3">
                <div className="text-[11px] font-bold text-muted-foreground">إجمالي المبالغ بالسوداني</div>
                <div className="text-base font-black font-mono text-foreground mt-0.5">
                  {metrics.sspGrossTotal.toLocaleString("en-US", { maximumFractionDigits: 2 })} SSP
                </div>
                <div className="text-[10px] text-muted-foreground mt-0.5 font-mono">
                  قبض: {metrics.sspReceipts.toLocaleString("en-US", { maximumFractionDigits: 2 })} | صرف: {metrics.sspPayments.toLocaleString("en-US", { maximumFractionDigits: 2 })}
                </div>
              </div>

              <div className="rounded-xl border border-border bg-muted/30 p-3">
                <div className="text-[11px] font-bold text-muted-foreground">إجمالي المبالغ بالدولار</div>
                <div className="text-base font-black font-mono text-foreground mt-0.5">
                  ${metrics.usdGrossTotal.toLocaleString("en-US", { maximumFractionDigits: 2 })}
                </div>
                <div className="text-[10px] text-muted-foreground mt-0.5 font-mono">
                  قبض: ${metrics.usdReceipts.toLocaleString("en-US", { maximumFractionDigits: 2 })} | صرف: ${metrics.usdPayments.toLocaleString("en-US", { maximumFractionDigits: 2 })}
                </div>
              </div>

              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/50 bg-emerald-500/5 p-3">
                <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">إجمالي المجموع بالسوداني</div>
                <div className="text-base font-black font-mono text-foreground mt-0.5">
                  {metrics.combinedTotalSSP.toLocaleString("en-US", { maximumFractionDigits: 2 })} SSP
                </div>
                <div className="text-[10px] text-muted-foreground mt-0.5 font-mono">
                  الصافي: {metrics.combinedNetSSP >= 0 ? "+" : ""}{metrics.combinedNetSSP.toLocaleString("en-US", { maximumFractionDigits: 2 })} SSP
                </div>
              </div>

              <div className="rounded-xl border border-indigo-200 dark:border-indigo-800/50 bg-indigo-500/5 p-3">
                <div className="text-[11px] font-bold text-indigo-700 dark:text-indigo-400">إجمالي المجموع بالدولار</div>
                <div className="text-base font-black font-mono text-foreground mt-0.5">
                  ${metrics.combinedTotalUSD.toLocaleString("en-US", { maximumFractionDigits: 2 })}
                </div>
                <div className="text-[10px] text-muted-foreground mt-0.5 font-mono">
                  الصافي: {metrics.netBaseUSD >= 0 ? "+" : ""}${metrics.netBaseUSD.toLocaleString("en-US", { maximumFractionDigits: 2 })}
                </div>
              </div>

              <div className="rounded-xl border border-amber-200 dark:border-amber-800/50 bg-amber-500/5 p-3">
                <div className="text-[11px] font-bold text-amber-700 dark:text-amber-400">المعامل</div>
                <div className="text-base font-black font-mono text-foreground mt-0.5">
                  {metrics.sspRate.toLocaleString("en-US", { maximumFractionDigits: 2 })} SSP
                </div>
                <div className="text-[10px] text-muted-foreground mt-0.5">
                  لكل 1 دولار أمريكي
                </div>
              </div>
            </div>
          </div>

          {/* REPORTS / FULL MODE: Vouchers Inspection & Register Header */}
          <div className="bg-card rounded-2xl border border-border p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                <Receipt className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-black text-foreground">
                  تفقد وسجل سندات الدفع والقبض ({filteredVouchers.length})
                </h2>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <ViewModeToggle mode={viewMode} onChange={setViewMode} />
              <button
                type="button"
                onClick={() => setQuickTransferOpen((open) => !open)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs font-black text-sky-800 hover:bg-sky-500/15 dark:text-sky-300"
              >
                <ArrowLeftRight className="w-4 h-4" />
                تحويل سريع بين الخزائن
              </button>
              <button
                type="button"
                onClick={() => handleOpenCreateModal("receipt")}
                className="btn-uniform-save px-3.5 py-2 rounded-xl font-black text-xs flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
              >
                <ArrowDownLeft className="w-4 h-4" />
                سند قبض جديد
              </button>
              <button
                type="button"
                onClick={() => handleOpenCreateModal("payment")}
                className="btn-uniform-save px-3.5 py-2 rounded-xl font-black text-xs flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
              >
                <ArrowUpRight className="w-4 h-4" />
                سند صرف جديد
              </button>
              {mode !== "reports" && (
                <button
                  type="button"
                  onClick={() => setIsDailyExpenseBatchOpen(true)}
                  className="rounded-xl border border-blue-500/40 bg-blue-500/10 px-3.5 py-2 text-xs font-black text-blue-700 shadow-xs transition-all hover:bg-blue-500/15 dark:text-blue-300"
                >
                  <Plus className="me-1 inline h-4 w-4" />
                  مصروفات يومية متعددة
                </button>
              )}
              <button
                type="button"
                onClick={handlePrintAllFiltered}
                className="btn-uniform-print px-3.5 py-2 rounded-xl font-black text-xs flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                طباعة سجل السندات
              </button>
              <button
                type="button"
                onClick={handleExportAllFilteredExcel}
                className="btn-uniform-excel px-3.5 py-2 rounded-xl font-black text-xs flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4" />
                طباعة إكسيل (Excel)
              </button>
            </div>
          </div>

          {quickTransferOpen && (
            <div className="rounded-2xl border border-sky-500/30 bg-sky-500/5 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-black text-foreground">تحويل سريع بين الخزائن والعملات</div>
                  <div className="text-[11px] text-muted-foreground">حركتان مترابطتان وقيد محاسبي واحد بسعر الصرف المحدد.</div>
                </div>
                <button type="button" onClick={() => setQuickTransferOpen(false)} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted" aria-label="إغلاق التحويل السريع">×</button>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
                <div className="space-y-1 lg:col-span-2">
                  <label className="text-[11px] font-bold text-foreground">من خزينة</label>
                  <select value={quickTransferSourceId} onChange={(event) => {
                    const nextId = event.target.value;
                    setQuickTransferSourceId(nextId);
                    const nextTreasury = treasuries.find((item) => item.id === nextId);
                    const nextCurrency = nextTreasury?.currency && nextTreasury.currency !== "MULTI" ? nextTreasury.currency : quickTransferSourceCurrency;
                    setQuickTransferSourceCurrency(nextCurrency);
                    const fromRate = nextCurrency === "USD" ? 1 : Number(exchangeRates[nextCurrency] || 1);
                    const toRate = quickTransferTargetCurrency === "USD" ? 1 : Number(exchangeRates[quickTransferTargetCurrency] || 1);
                    setQuickTransferRate(String(Number((toRate / fromRate).toFixed(8))));
                  }} className="w-full h-9 rounded-xl border border-input bg-background px-2 text-xs font-bold">
                    <option value="">اختر الخزينة المصدر</option>
                    {treasuries.filter((item) => !item.deleted && item.is_open !== false).map((item) => <option key={item.id} value={item.id}>{item.name_ar} ({item.currency})</option>)}
                  </select>
                </div>
                <div className="space-y-1 lg:col-span-2">
                  <label className="text-[11px] font-bold text-foreground">إلى خزينة</label>
                  <select value={quickTransferTargetId} onChange={(event) => {
                    const nextId = event.target.value;
                    setQuickTransferTargetId(nextId);
                    const nextTreasury = treasuries.find((item) => item.id === nextId);
                    const nextCurrency = nextTreasury?.currency && nextTreasury.currency !== "MULTI" ? nextTreasury.currency : quickTransferTargetCurrency;
                    setQuickTransferTargetCurrency(nextCurrency);
                    const fromRate = quickTransferSourceCurrency === "USD" ? 1 : Number(exchangeRates[quickTransferSourceCurrency] || 1);
                    const toRate = nextCurrency === "USD" ? 1 : Number(exchangeRates[nextCurrency] || 1);
                    setQuickTransferRate(String(Number((toRate / fromRate).toFixed(8))));
                  }} className="w-full h-9 rounded-xl border border-input bg-background px-2 text-xs font-bold">
                    <option value="">اختر الخزينة المستلمة</option>
                    {treasuries.filter((item) => !item.deleted && item.is_open !== false).map((item) => <option key={item.id} value={item.id}>{item.name_ar} ({item.currency})</option>)}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-foreground">مبلغ التحويل</label>
                  <input type="number" min="0.01" step="0.01" dir="ltr" value={quickTransferAmount} onChange={(event) => setQuickTransferAmount(event.target.value)} className="w-full h-9 rounded-xl border border-input bg-background px-2 text-left font-mono text-xs font-black" placeholder="0.00" />
                  <div className="text-[10px] text-muted-foreground">{quickTransferSourceCurrency}</div>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-foreground">سعر الصرف</label>
                  <input type="number" min="0.00000001" step="any" dir="ltr" value={quickTransferRate} onChange={(event) => setQuickTransferRate(event.target.value)} className="w-full h-9 rounded-xl border border-input bg-background px-2 text-left font-mono text-xs font-black" />
                  <div className="text-[10px] text-muted-foreground">كل 1 {quickTransferSourceCurrency} = {quickTransferRate || "0"} {quickTransferTargetCurrency}</div>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-black text-sky-800 dark:text-sky-300">
                  المبلغ المستلم المتوقع: {(Number(quickTransferAmount || 0) * Number(quickTransferRate || 0)).toLocaleString("en-US", { maximumFractionDigits: 2 })} {quickTransferTargetCurrency}
                </div>
                <div className="flex items-center gap-2">
                  <input value={quickTransferNote} onChange={(event) => setQuickTransferNote(event.target.value)} placeholder="بيان التحويل (اختياري)" className="h-9 min-w-48 rounded-xl border border-input bg-background px-2 text-xs" />
                  <button type="button" onClick={() => {
                    const amount = Number(quickTransferAmount);
                    const rate = Number(quickTransferRate);
                    if (!quickTransferSourceId || !quickTransferTargetId || quickTransferSourceId === quickTransferTargetId || amount <= 0 || rate <= 0) {
                      toast.error("حدد خزينة مصدر وأخرى مستلمة وأدخل مبلغاً وسعر صرف صحيحين.");
                      return;
                    }
                    try {
                      const result = erpStore.transferBetweenTreasuriesWithExchange(
                        quickTransferSourceId, quickTransferTargetId, amount,
                        quickTransferSourceCurrency, quickTransferTargetCurrency, rate,
                        quickTransferNote, erpStore.getState().currentUser || "admin",
                      );
                      loadData();
                      toast.success(`تم التحويل ${result.reference}: ${result.sourceAmount.toLocaleString()} ${result.sourceCurrency} ← ${result.targetAmount.toLocaleString()} ${result.targetCurrency}`);
                      setQuickTransferAmount("");
                      setQuickTransferNote("");
                    } catch (error: any) {
                      toast.error(error?.message || "تعذر تنفيذ التحويل.");
                    }
                  }} className="h-9 rounded-xl bg-sky-700 px-4 text-xs font-black text-white hover:bg-sky-800">
                    تنفيذ التحويل
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Compact KPI Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-card rounded-xl p-3.5 border border-border shadow-xs flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold text-muted-foreground">السندات النشطة</p>
                <h3 className="text-xl font-black text-foreground mt-0.5">{metrics.totalCount}</h3>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  قبض: <b className="text-emerald-600">{metrics.receiptsCount}</b> | صرف:{" "}
                  <b className="text-rose-600">{metrics.paymentsCount}</b>
                </p>
              </div>
              <div className="w-9 h-9 rounded-lg bg-muted text-foreground flex items-center justify-center">
                <FileText className="w-4 h-4" />
              </div>
            </div>

            <div className="bg-card rounded-xl p-3.5 border border-emerald-200 dark:border-emerald-800/50 shadow-xs flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">إجمالي سندات القبض</p>
                <div className="flex flex-wrap gap-1 mt-1">
                  {Object.entries(metrics.receiptsByCurr).length === 0 ? (
                    <span className="text-sm font-black text-muted-foreground">0.00</span>
                  ) : (
                    Object.entries(metrics.receiptsByCurr).map(([curr, val]) => (
                      <span
                        key={curr}
                        className="px-2 py-0.5 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 rounded text-xs font-black border border-emerald-500/20"
                      >
                        {val.toLocaleString()} {curr}
                      </span>
                    ))
                  )}
                </div>
              </div>
              <div className="w-9 h-9 rounded-lg bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
                <TrendingUp className="w-4 h-4" />
              </div>
            </div>

            <div className="bg-card rounded-xl p-3.5 border border-rose-200 dark:border-rose-800/50 shadow-xs flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold text-rose-700 dark:text-rose-400">إجمالي سندات الصرف</p>
                <div className="flex flex-wrap gap-1 mt-1">
                  {Object.entries(metrics.paymentsByCurr).length === 0 ? (
                    <span className="text-sm font-black text-muted-foreground">0.00</span>
                  ) : (
                    Object.entries(metrics.paymentsByCurr).map(([curr, val]) => (
                      <span
                        key={curr}
                        className="px-2 py-0.5 bg-rose-500/10 text-rose-700 dark:text-rose-300 rounded text-xs font-black border border-rose-500/20"
                      >
                        {val.toLocaleString()} {curr}
                      </span>
                    ))
                  )}
                </div>
              </div>
              <div className="w-9 h-9 rounded-lg bg-rose-500/10 text-rose-600 flex items-center justify-center">
                <TrendingDown className="w-4 h-4" />
              </div>
            </div>

            <div className="bg-card rounded-xl p-3.5 border border-indigo-200 dark:border-indigo-800/50 shadow-xs flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold text-indigo-700 dark:text-indigo-400">صافي التدفق (مقوم بالدولار)</p>
                <h3
                  className={`text-xl font-black mt-0.5 font-mono ${
                    metrics.netBaseUSD >= 0 ? "text-emerald-600" : "text-rose-600"
                  }`}
                >
                  {metrics.netBaseUSD >= 0 ? "+" : ""}$
                  {metrics.netBaseUSD.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                </h3>
              </div>
              <div className="w-9 h-9 rounded-lg bg-indigo-500/10 text-indigo-600 flex items-center justify-center">
                <DollarSign className="w-4 h-4" />
              </div>
            </div>
          </div>

          {/* Department Quick Filter Pills + Search & Filters */}
          <div className="bg-card rounded-2xl border border-border p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all", label: "جميع الأقسام" },
                { id: "mall", label: "المول التجاري" },
                { id: "park", label: "الحديقة والملاهي" },
                { id: "restaurant", label: "المطعم والمشتريات" },
                { id: "admin", label: "الإدارة العامة" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setDepartmentFilter(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                  departmentFilter === tab.id
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs font-bold text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={showDeleted}
                onChange={(e) => setShowDeleted(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              إظهار السندات المحذوفة
            </label>
            {(typeFilter !== "all" ||
              departmentFilter !== "all" ||
              treasuryFilter !== "all" ||
              currencyFilter !== "all" ||
              dateFrom ||
              dateTo ||
              searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setTypeFilter("all");
                  setDepartmentFilter("all");
                  setTreasuryFilter("all");
                  setCurrencyFilter("all");
                  setDateFrom("");
                  setDateTo("");
                  setSearchQuery("");
                }}
                className="text-xs font-bold text-rose-600 hover:text-rose-700 underline cursor-pointer"
              >
                مسح الفلاتر
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="lg:col-span-2 relative">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث برقم السند، البيان، البند، المورد، رقم القيد..."
              className="w-full pr-9 pl-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as any)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
          >
            <option value="all">كل الأنواع (قبض وصرف)</option>
            <option value="receipt">سندات القبض فقط</option>
            <option value="payment">سندات الصرف فقط</option>
          </select>

          <select
            value={treasuryFilter}
            onChange={(e) => setTreasuryFilter(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
          >
            <option value="all">جميع الخزائن والبنوك</option>
            {treasuries.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name_ar} ({t.currency})
              </option>
            ))}
          </select>

          <select
            value={currencyFilter}
            onChange={(e) => setCurrencyFilter(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
          >
            <option value="all">كل العملات</option>
            <option value="EGP">جنيه مصري (EGP)</option>
            <option value="USD">دولار أمريكي (USD)</option>
            <option value="SSP">جنيه جنوب سوداني (SSP)</option>
          </select>

          <div className="flex items-center gap-1.5">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-1/2 px-2 py-2 bg-slate-50 border border-slate-200 rounded-xl text-[11px] font-bold text-slate-700"
              title="من تاريخ"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-1/2 px-2 py-2 bg-slate-50 border border-slate-200 rounded-xl text-[11px] font-bold text-slate-700"
              title="إلى تاريخ"
            />
          </div>
        </div>
      </div>

      {/* Vouchers Display: List (Table) or Grid (Cards) */}
      {viewMode === "grid" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredVouchers.length === 0 ? (
            <div className="col-span-full bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-400 font-bold">
              لا توجد سندات مالية مطابقة لمعايير البحث الحالية
            </div>
          ) : (
            filteredVouchers.map((v) => {
              const isReceipt = v.type === "receipt";
              const dept = getVoucherDepartmentPreset(v);
              const docRef = getDisplayVoucherReference(v) || `#${v.id.substring(4, 10).toUpperCase()}`;
              const hasPurchaseItems =
                Array.isArray(v.purchase_items) && v.purchase_items.length > 0;

              return (
                <div
                  key={v.id}
                  className={`bg-white rounded-2xl border p-4 shadow-sm flex flex-col justify-between gap-3 transition-all ${
                    v.deleted
                      ? "border-rose-200 bg-rose-50/20 opacity-75"
                      : v.reverted
                        ? "border-amber-200 bg-amber-50/20"
                        : "border-slate-200 hover:border-indigo-200"
                  }`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-black text-xs text-slate-800 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200">
                          {docRef}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-lg text-[11px] font-black border ${dept.badgeClass}`}
                        >
                          {dept.label}
                        </span>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-black ${
                          isReceipt
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-rose-100 text-rose-800"
                        }`}
                      >
                        {isReceipt ? (
                          <ArrowDownLeft className="w-3.5 h-3.5" />
                        ) : (
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        )}
                        {isReceipt ? "سند قبض" : "سند صرف"}
                      </span>
                    </div>

                    <div>
                      <div className="text-sm font-black text-slate-900 flex items-center gap-1.5 flex-wrap">
                        <span>{v.category}</span>
                        {hasPurchaseItems && (
                          <span className="px-2 py-0.5 bg-orange-100 text-orange-800 rounded text-[10px] font-black">
                            فاتورة مشتريات ({v.purchase_items!.length} أصناف)
                          </span>
                        )}
                        {Array.isArray(v.split_lines) && v.split_lines.length > 0 && (
                          <span className="px-2 py-0.5 bg-indigo-100 text-indigo-800 rounded text-[10px] font-black">
                            متعدد البنود ({v.split_lines.length} بنود)
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 mt-1 whitespace-pre-wrap break-words no-translate" dir="auto">
                        {extractManualVoucherStatement(v.description) || "—"}
                      </p>
                      {hasAnyDenominations(v.cash_denominations) && (
                        <div className="mt-1.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-800 text-[10px] font-mono font-bold">
                          <Banknote className="w-3 h-3 shrink-0" />
                          <span>
                            {isReceipt ? "مستلم:" : "منصرف:"}{" "}
                            {formatDenominationsSummaryAr(v.cash_denominations)}
                          </span>
                        </div>
                      )}
                    </div>

                    {(v.supplier_name || v.customer_name) && (
                      <div className="text-xs font-bold text-slate-700 bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-200 flex items-center justify-between">
                        {v.supplier_name ? (
                          <button
                            type="button"
                            onClick={() => {
                              const sup = suppliers.find(
                                (s) => s.id === v.supplier_id || s.name_ar === v.supplier_name,
                              );
                              openSupplierStatement(
                                sup || {
                                  id: v.supplier_id || "sup",
                                  name_ar: v.supplier_name!,
                                  phone: "",
                                  account_code: v.supplier_account_code || "24010391",
                                  balance: 0,
                                },
                              );
                            }}
                            className="app-link text-indigo-700 hover:text-indigo-900 font-black text-xs"
                            title="اضغط لعرض كشف حساب المورد"
                          >
                            المورد: {v.supplier_name}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              const cust = customers.find(
                                (c) => c.id === v.customer_id || c.name_ar === v.customer_name,
                              );
                              openCustomerStatement(
                                cust || {
                                  id: v.customer_id || "cust",
                                  name_ar: v.customer_name!,
                                  phone: "",
                                  account_code: v.customer_account_code || "13020101",
                                },
                              );
                            }}
                            className="app-link text-teal-700 hover:text-teal-900 font-black text-xs"
                            title="اضغط لعرض كشف حساب العميل"
                          >
                            العميل: {v.customer_name}
                          </button>
                        )}
                        {(v.supplier_account_code || v.customer_account_code) && (
                          <span className="font-mono text-[11px] text-indigo-600">
                            #{v.supplier_account_code || v.customer_account_code}
                          </span>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2 text-[11px] bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                      <div>
                        <span className="text-slate-400 block">الخزينة:</span>
                        <span className="font-bold text-slate-700">
                          {getTreasuryName(v.treasury_id)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block">الحساب المحاسبي:</span>
                        <span className="font-bold text-indigo-700">
                          {getAccountName(v.account_code)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                    <div>
                      <span
                        className={`text-base font-black font-mono ${
                          v.reverted || v.deleted
                            ? "line-through text-slate-400"
                            : isReceipt
                              ? "text-emerald-600"
                              : "text-rose-600"
                        }`}
                      >
                        {isReceipt ? "+" : "-"}
                        {Number(v.amount).toLocaleString()} {v.currency}
                      </span>
                      {Number(v.remaining_credit || 0) > 0 && (
                        <span className="block text-[10px] font-black text-amber-700">
                          متبقي آجل: {Number(v.remaining_credit).toLocaleString()} {v.currency}
                        </span>
                      )}
                      <span className="block text-[10px] text-slate-400">
                        {new Date(v.created_at).toLocaleDateString("ar-EG")}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setSelectedVoucherForJournal(v)}
                        className="p-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-600 rounded-lg transition-colors cursor-pointer"
                        title="عرض القيد المحاسبي"
                      >
                        <BookOpen className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePrintSingleVoucher(v)}
                        className="btn-uniform-print p-1.5 rounded-lg transition-colors cursor-pointer"
                        title="طباعة السند"
                      >
                        <Printer className="w-4 h-4" />
                      </button>
                      {!v.deleted && !v.reverted && (
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(v)}
                          className="btn-uniform-edit p-1.5 rounded-lg transition-colors cursor-pointer"
                          title="تعديل السند"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedVoucherForAudit(v)}
                        className="p-1.5 bg-purple-50 hover:bg-purple-100 text-purple-600 rounded-lg transition-colors cursor-pointer"
                        title="سجل التعديلات والمراجعة"
                      >
                        <History className="w-4 h-4" />
                      </button>
                      {!v.deleted && !v.reverted && (
                        <button
                          type="button"
                          onClick={() => {
                            setVoucherToRevert(v);
                            setRevertReason("");
                          }}
                          className="btn-uniform-delete p-1.5 rounded-lg transition-colors cursor-pointer"
                          title="عكس السند بقيد عكسي (مرتجع)"
                        >
                          <RotateCcw className="w-4 h-4" />
                        </button>
                      )}
                      {!v.deleted && erpStore.canVoidVoucher(v).allowed && (
                        <button
                          type="button"
                          onClick={() => {
                            setVoucherToDelete(v);
                            setDeleteReason("حذف السند (Void) في نفس يوم الحركة");
                          }}
                          className="btn-uniform-delete p-1.5 rounded-lg transition-colors cursor-pointer"
                          title="حذف السند والإيصال (Void - متاح في نفس يوم الحركة فقط مع بقاء الإجراء في سجل العمليات)"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-slate-900 text-white text-xs font-black uppercase">
                  <th className="py-3.5 px-4">رقم السند / التاريخ</th>
                  <th className="py-3.5 px-4">النوع والقسم</th>
                  <th className="py-3.5 px-4">البند والبيان</th>
                  <th className="py-3.5 px-4">الخزينة والحساب المحاسبي</th>
                  <th className="py-3.5 px-4">المبلغ والعملة</th>
                  <th className="py-3.5 px-4 text-center">القيد المحاسبي</th>
                  <th className="py-3.5 px-4 text-center">الحالة</th>
                  <th className="py-3.5 px-4 text-center">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredVouchers.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-slate-400 font-bold">
                      لا توجد سندات مالية مطابقة لمعايير البحث الحالية
                    </td>
                  </tr>
                ) : (
                  filteredVouchers.map((v) => {
                    const isReceipt = v.type === "receipt";
                    const linkedJe = getLinkedJournalEntry(v);
                    const dept = getVoucherDepartmentPreset(v);
                    const docRef =
                      getDisplayVoucherReference(v) || `#${v.id.substring(4, 10).toUpperCase()}`;
                    const hasPurchaseItems =
                      Array.isArray(v.purchase_items) && v.purchase_items.length > 0;

                    return (
                      <tr
                        key={v.id}
                        className={`hover:bg-slate-50/90 transition-colors ${
                          v.deleted
                            ? "bg-rose-50/30 opacity-65"
                            : v.reverted
                              ? "bg-amber-50/40"
                              : ""
                        }`}
                      >
                        <td className="py-3.5 px-4">
                          <div className="font-mono font-black text-slate-800 text-xs">
                            {docRef}
                          </div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                            <Clock className="w-3 h-3" />
                            {new Date(v.created_at).toLocaleDateString("ar-EG")}
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="flex flex-col items-start gap-1">
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-black border ${
                                isReceipt
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : "bg-rose-50 text-rose-700 border-rose-200"
                              }`}
                            >
                              {isReceipt ? (
                                <ArrowDownLeft className="w-3 h-3" />
                              ) : (
                                <ArrowUpRight className="w-3 h-3" />
                              )}
                              {isReceipt ? "سند قبض" : "سند صرف"}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-black border ${dept.badgeClass}`}
                            >
                              {dept.entityTitle}
                            </span>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 min-w-[240px] max-w-md">
                          <div className="font-black text-slate-900 flex items-center gap-1.5 flex-wrap">
                            <span>{v.category}</span>
                            {hasPurchaseItems && (
                              <span className="px-2 py-0.5 bg-orange-100 text-orange-800 rounded text-[10px] font-black">
                                {v.purchase_items!.length} أصناف مخزنية
                              </span>
                            )}
                            {Array.isArray(v.split_lines) && v.split_lines.length > 0 && (
                              <span className="px-2 py-0.5 bg-indigo-100 text-indigo-800 rounded text-[10px] font-black">
                                {v.split_lines.length} بنود موزعة
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-600 mt-0.5 whitespace-pre-wrap break-words no-translate" dir="auto">
                            {extractManualVoucherStatement(v.description) || "—"}
                          </div>
                          {hasAnyDenominations(v.cash_denominations) && (
                            <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 text-[10px] font-mono font-bold">
                              <Banknote className="w-3 h-3 shrink-0" />
                              <span>
                                {isReceipt ? "فئات مستلمة:" : "فئات منصرفة:"}{" "}
                                {formatDenominationsSummaryAr(v.cash_denominations)}
                              </span>
                            </div>
                          )}
                          {v.supplier_name ? (
                            <button
                              type="button"
                              onClick={() => {
                                const sup = suppliers.find(
                                  (s) => s.id === v.supplier_id || s.name_ar === v.supplier_name,
                                );
                                openSupplierStatement(
                                  sup || {
                                    id: v.supplier_id || "sup",
                                    name_ar: v.supplier_name!,
                                    phone: "",
                                    account_code: v.supplier_account_code || "24010391",
                                    balance: 0,
                                  },
                                );
                              }}
                              className="app-link text-[11px] font-black text-indigo-700 hover:text-indigo-900 mt-1 inline-block"
                              title="اضغط لعرض كشف حساب المورد"
                            >
                              المورد: {v.supplier_name}{" "}
                              {v.supplier_account_code ? `(#${v.supplier_account_code})` : ""}
                            </button>
                          ) : v.customer_name ? (
                            <button
                              type="button"
                              onClick={() => {
                                const cust = customers.find(
                                  (c) => c.id === v.customer_id || c.name_ar === v.customer_name,
                                );
                                openCustomerStatement(
                                  cust || {
                                    id: v.customer_id || "cust",
                                    name_ar: v.customer_name!,
                                    phone: "",
                                    account_code: v.customer_account_code || "13020101",
                                  },
                                );
                              }}
                              className="app-link text-[11px] font-black text-teal-700 hover:text-teal-900 mt-1 inline-block"
                              title="اضغط لعرض كشف حساب العميل"
                            >
                              العميل: {v.customer_name}{" "}
                              {v.customer_account_code ? `(#${v.customer_account_code})` : ""}
                            </button>
                          ) : v.beneficiary ? (
                            <div className="text-[11px] font-bold text-slate-700 mt-1">
                              المستفيد: {v.beneficiary}
                            </div>
                          ) : null}
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                            <Wallet className="w-3.5 h-3.5 text-slate-400" />
                            {getTreasuryName(v.treasury_id)}
                          </div>
                          <div className="text-[11px] text-indigo-600 font-bold flex items-center gap-1 mt-1">
                            <Landmark className="w-3 h-3" />
                            {getAccountName(v.account_code)}
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div
                            className={`text-sm font-black font-mono ${
                              v.reverted || v.deleted
                                ? "line-through text-slate-400"
                                : isReceipt
                                  ? "text-emerald-600"
                                  : "text-rose-600"
                            }`}
                          >
                            {isReceipt ? "+" : "-"}
                            {Number(v.amount).toLocaleString()} {v.currency}
                          </div>
                          {Number(v.remaining_credit || 0) > 0 && (
                            <div className="text-[10px] font-black text-amber-700 mt-0.5">
                              آجل: {Number(v.remaining_credit).toLocaleString()} {v.currency}
                            </div>
                          )}
                          {v.currency !== "USD" && (
                            <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                              الصرف: {v.exchange_rate || exchangeRates[v.currency] || 1}
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4 text-center">
                          {linkedJe || v.journal_reference ? (
                            <button
                              type="button"
                              onClick={() => setSelectedVoucherForJournal(v)}
                              className="app-link inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-black font-mono transition-colors cursor-pointer"
                            >
                              <BookOpen className="w-3.5 h-3.5" />
                              {v.journal_reference || linkedJe?.reference || "عرض القيد"}
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400 font-bold">—</span>
                          )}
                        </td>

                        <td className="py-3.5 px-4 text-center">
                          {v.deleted ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-black bg-rose-100 text-rose-800">
                              <XCircle className="w-3 h-3" />
                              محذوف
                            </span>
                          ) : v.reverted ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-black bg-amber-100 text-amber-800">
                              <RotateCcw className="w-3 h-3" />
                              معكوس
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-black bg-emerald-100 text-emerald-800">
                              <CheckCircle2 className="w-3 h-3" />
                              معتمد
                            </span>
                          )}
                        </td>

                        <td className="py-3.5 px-4 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => handlePrintSingleVoucher(v)}
                              className="btn-uniform-print p-1.5 rounded-lg transition-colors cursor-pointer"
                              title="طباعة السند"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            {!v.deleted && !v.reverted && (
                              <button
                                type="button"
                                onClick={() => handleOpenEditModal(v)}
                                className="btn-uniform-edit p-1.5 rounded-lg transition-colors cursor-pointer"
                                title="تعديل السند وتحديث القيد"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setSelectedVoucherForAudit(v)}
                              className="p-1.5 bg-purple-50 hover:bg-purple-100 text-purple-600 rounded-lg transition-colors cursor-pointer"
                              title="سجل التعديلات والمراجعة (Audit History)"
                            >
                              <History className="w-3.5 h-3.5" />
                            </button>
                            {!v.deleted && !v.reverted && (
                              <button
                                type="button"
                                onClick={() => {
                                  setVoucherToRevert(v);
                                  setRevertReason("");
                                }}
                                className="btn-uniform-delete p-1.5 rounded-lg transition-colors cursor-pointer"
                                title="عكس السند بقيد عكسي (مرتجع)"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {!v.deleted && erpStore.canVoidVoucher(v).allowed && (
                              <button
                                type="button"
                                onClick={() => {
                                  setVoucherToDelete(v);
                                  setDeleteReason("حذف السند (Void) في نفس يوم الحركة");
                                }}
                                className="btn-uniform-delete p-1.5 rounded-lg transition-colors cursor-pointer"
                                title="حذف السند والإيصال (Void - متاح في نفس يوم الحركة فقط مع بقاء الإجراء في سجل العمليات)"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
        </>
      )}

      {/* ===================================================================== */}
      {/* SINGLE-PAGE 3-STEP VOUCHER WIZARD (Operations Inline OR Reports Modal) */}
      {/* ===================================================================== */}
      {(mode === "operations" || isAddModalOpen) && (
        <div
          className={
            mode === "operations"
              ? "w-full max-w-5xl mx-auto"
              : "fixed inset-0 overflow-hidden bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4"
          }
        >
          <div
            className={`bg-card rounded-2xl border border-border shadow-sm overflow-hidden w-full min-h-0 flex flex-col ${
              mode === "operations"
                ? ""
                : "max-w-4xl max-h-[calc(100dvh-2rem)]"
            }`}
          >
            {/* Compact Step Header Bar (No explanatory subtitles) */}
            <div className="shrink-0 sticky top-0 z-30 px-4 py-2.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2 shadow-md">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center">
                  {wizardStep === "select_type" ? (
                    <Receipt className="w-4 h-4" />
                  ) : wizardStep === "currency_transfer" ? (
                    <ArrowLeftRight className="w-4 h-4 text-sky-400" />
                  ) : formType === "receipt" ? (
                    <ArrowDownLeft className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <ArrowUpRight className="w-4 h-4 text-amber-400" />
                  )}
                </div>
                <h3 className="text-sm sm:text-base font-black">
                  {editingVoucher
                    ? `تعديل سند #${getDisplayVoucherReference(editingVoucher) || editingVoucher.id.substring(4, 9)}`
                    : wizardStep === "select_type"
                      ? "إصدار سند مالي — الخطوة 1: اختر نوع العملية"
                      : wizardStep === "currency_transfer"
                        ? "تحويل سريع للعملة بين الخزائن"
                        : wizardStep === "select_dept"
                          ? `إصدار ${formType === "receipt" ? "سند قبض" : "سند صرف"} — الخطوة 2: اختر القسم المطلوب`
                          : wizardStep === "print_preview"
                            ? `تم الحفظ والترحيل بنجاح — طباعة السند #${printedVoucherAfterPost ? getDisplayVoucherReference(printedVoucherAfterPost) : ""}`
                            : `${formType === "receipt" ? "إيصال سند قبض" : "إيصال سند صرف"} — ${DEPARTMENT_PRESETS[formDepartment].entityTitle}`}
                </h3>
              </div>

              {/* Step Progress Badges */}
              <div className="flex items-center gap-1.5 text-[11px] font-black">
                <button
                  type="button"
                  onClick={() => handleWizardBack("select_type")}
                  className={`px-2 py-0.5 rounded-md underline cursor-pointer ${
                    wizardStep === "select_type"
                      ? "bg-white text-slate-900"
                      : "bg-white/15 text-white/90 hover:bg-white/25"
                  }`}
                >
                  1. النوع
                </button>
                {wizardStep === "currency_transfer" ? (
                  <>
                    <span className="text-white/50">←</span>
                    <span className="px-2 py-0.5 rounded-md bg-white text-slate-900">
                      تحويل عملة سريع
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-white/50">←</span>
                    <button
                      type="button"
                      onClick={() => handleWizardBack("select_dept")}
                      className={`px-2 py-0.5 rounded-md underline cursor-pointer ${
                        wizardStep === "select_dept"
                          ? "bg-white text-slate-900"
                          : "bg-white/15 text-white/90 hover:bg-white/25"
                      }`}
                    >
                      2. القسم
                    </button>
                    <span className="text-white/50">←</span>
                    <button
                      type="button"
                      onClick={() => setWizardStep("entry_form")}
                      className={`px-2 py-0.5 rounded-md underline cursor-pointer ${
                        wizardStep === "entry_form"
                          ? "bg-white text-slate-900"
                          : "bg-white/15 text-white/90 hover:bg-white/25"
                      }`}
                    >
                      3. تحرير السند
                    </button>
                  </>
                )}

                {mode !== "operations" && (
                  <button
                    type="button"
                    onClick={handleRequestCancel}
                    className="btn-uniform-close mr-2 px-2.5 py-1 rounded-lg text-xs font-black cursor-pointer"
                  >
                    إغلاق ✕
                  </button>
                )}
              </div>
            </div>

            <div
              className={
                mode === "operations"
                  ? "min-w-0"
                  : "min-w-0 min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y"
              }
            >
            {/* =============================================================== */}
            {/* STEP 1: SELECT VOUCHER TYPE (صرف | قبض | تحويل سريع للعملة)    */}
            {/* =============================================================== */}
            {wizardStep === "select_type" && (
              <div className="p-5 sm:p-6 space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <button
                    type="button"
                    onClick={() => handleSelectWizardType("payment")}
                    className="group p-6 sm:p-8 rounded-2xl border-2 border-amber-500/40 bg-amber-500/[0.04] hover:bg-amber-500/[0.10] hover:border-amber-600 transition-all flex flex-col items-center justify-center gap-3 text-center cursor-pointer shadow-xs"
                  >
                    <div className="w-14 h-14 rounded-2xl bg-amber-600 text-white flex items-center justify-center shadow-md group-hover:scale-105 transition-transform">
                      <ArrowUpRight className="w-7 h-7" />
                    </div>
                    <span className="text-xl font-black text-amber-800 dark:text-amber-300 underline">
                      سند صرف
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSelectWizardType("receipt")}
                    className="group p-6 sm:p-8 rounded-2xl border-2 border-teal-500/40 bg-teal-500/[0.04] hover:bg-teal-500/[0.10] hover:border-teal-600 transition-all flex flex-col items-center justify-center gap-3 text-center cursor-pointer shadow-xs"
                  >
                    <div className="w-14 h-14 rounded-2xl bg-teal-700 text-white flex items-center justify-center shadow-md group-hover:scale-105 transition-transform">
                      <ArrowDownLeft className="w-7 h-7" />
                    </div>
                    <span className="text-xl font-black text-teal-800 dark:text-teal-300 underline">
                      سند قبض
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleOpenQuickCurrencyTransfer}
                    className="group p-6 sm:p-8 rounded-2xl border-2 border-sky-500/45 bg-sky-500/[0.05] hover:bg-sky-500/[0.12] hover:border-sky-600 transition-all flex flex-col items-center justify-center gap-3 text-center cursor-pointer shadow-xs"
                  >
                    <div className="w-14 h-14 rounded-2xl bg-sky-600 text-white flex items-center justify-center shadow-md group-hover:scale-105 transition-transform">
                      <ArrowLeftRight className="w-7 h-7" />
                    </div>
                    <span className="text-xl font-black text-sky-800 dark:text-sky-300 underline">
                      تحويل سريع للعملة
                    </span>
                    <span className="text-xs font-bold text-muted-foreground">
                      بين الخزائن مع تحديد المبلغ والمعامل
                    </span>
                  </button>
                </div>

                {/* Saved Drafts Bar (if any) */}
                {voucherDrafts.length > 0 && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 space-y-2">
                    <div className="text-xs font-black text-amber-800 dark:text-amber-300">
                      مسودات السندات المحفوظة ({voucherDrafts.length})
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {voucherDrafts.map((draft) => (
                        <div
                          key={draft.id}
                          className="inline-flex items-center gap-1.5 bg-card border border-amber-500/30 rounded-lg px-2.5 py-1.5 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => handleLoadVoucherDraft(draft)}
                            className="app-link underline font-bold text-foreground hover:text-primary cursor-pointer flex items-center gap-1.5"
                          >
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-black no-underline ${
                                draft.type === "receipt"
                                  ? "bg-teal-500/15 text-teal-700"
                                  : "bg-amber-500/15 text-amber-700"
                              }`}
                            >
                              {draft.type === "receipt" ? "قبض" : "صرف"}
                            </span>
                            <span>{DEPARTMENT_PRESETS[draft.department]?.entityTitle}</span>
                            <span>—</span>
                            <span>{draft.category}</span>
                            {Number(draft.amount) > 0 && (
                              <span className="font-mono font-black">
                                ({Number(draft.amount).toLocaleString()} {draft.currency})
                              </span>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteVoucherDraft(draft.id)}
                            className="btn-uniform-delete px-1.5 py-0.5 rounded text-[10px] font-black cursor-pointer"
                            title="حذف المسودة"
                          >
                            حذف
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* =============================================================== */}
            {/* QUICK CURRENCY TRANSFER PANEL (التحويل السريع للعملة بين الخزائن) */}
            {/* =============================================================== */}
            {wizardStep === "currency_transfer" && (() => {
              const srcTreasury = treasuries.find((t) => t.id === fxSourceTreasuryId);
              const dstTreasury = treasuries.find((t) => t.id === fxTargetTreasuryId);
              const srcCurr = String(srcTreasury?.currency || "USD").toUpperCase();
              const dstCurr = String(dstTreasury?.currency || "SSP").toUpperCase();
              const numAmt = Number(fxAmount || 0);
              const numTarget = Number(fxTargetAmount || 0);
              const sameTreasury = Boolean(fxSourceTreasuryId && fxSourceTreasuryId === fxTargetTreasuryId);
              const exceedsSource = Boolean(srcTreasury && numAmt > Number(srcTreasury.balance || 0));

              return (
                <div className="p-4 sm:p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-border">
                    <div className="flex items-center gap-2">
                      <ArrowLeftRight className="w-4 h-4 text-sky-600" />
                      <span className="text-sm font-black text-foreground">
                        تحويل عملة سريع بين الخزائن النشطة
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setWizardStep("select_type")}
                      className="btn-uniform-close px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer"
                    >
                      رجوع للرئيسية
                    </button>
                  </div>

                  {fxLastReceipt && (
                    <div className="rounded-xl border-2 border-emerald-500/40 bg-emerald-500/10 p-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-black text-emerald-800 dark:text-emerald-300">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>
                          تم تنفيذ التحويل #{fxLastReceipt.reference}: خصم{" "}
                          <span className="font-mono">
                            {fxLastReceipt.sourceAmount.toLocaleString()} {fxLastReceipt.sourceCurrency}
                          </span>{" "}
                          من {fxLastReceipt.sourceName} وإيداع{" "}
                          <span className="font-mono">
                            {fxLastReceipt.targetAmount.toLocaleString()} {fxLastReceipt.targetCurrency}
                          </span>{" "}
                          في {fxLastReceipt.targetName} (معامل: {fxLastReceipt.rate})
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-11 gap-3 items-end">
                    <div className="md:col-span-5 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-black text-foreground">
                          الخزينة المحوّل منها (المصدر)
                        </label>
                        {srcTreasury && (
                          <span className="text-[11px] font-mono font-black text-amber-700 dark:text-amber-300">
                            الرصيد: {Number(srcTreasury.balance || 0).toLocaleString()} {srcTreasury.currency}
                          </span>
                        )}
                      </div>
                      <select
                        value={fxSourceTreasuryId}
                        aria-label="الخزينة المحول منها"
                        onChange={(e) => {
                          const nextSrc = e.target.value;
                          const nextSrcObj = treasuries.find((t) => t.id === nextSrc);
                          let nextDst = fxTargetTreasuryId;
                          if (nextDst === nextSrc) {
                            nextDst = treasuries.find((t) => t.id !== nextSrc)?.id || "";
                            setFxTargetTreasuryId(nextDst);
                          }
                          const nextDstObj = treasuries.find((t) => t.id === nextDst);
                          const nextRate = resolveDefaultFxRate(nextSrcObj, nextDstObj);
                          setFxSourceTreasuryId(nextSrc);
                          setFxRate(nextRate);
                          setFxTargetEditedManually(false);
                          setFxTargetAmount(computeFxTargetValue(nextSrc, nextDst, fxAmount, nextRate));
                        }}
                        className="w-full h-10 px-3 bg-background border-2 border-amber-500/40 rounded-xl text-xs font-black text-foreground"
                      >
                        {treasuries.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name_ar} ({t.currency}) — رصيد:{" "}
                            {Number(t.balance || 0).toLocaleString()}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="md:col-span-1 flex justify-center pb-0.5">
                      <button
                        type="button"
                        onClick={handleSwapFxTreasuries}
                        title="تبديل الخزينة المحوّل منها وإليها"
                        className="h-10 w-10 rounded-xl border-2 border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 flex items-center justify-center cursor-pointer transition"
                      >
                        <ArrowLeftRight className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="md:col-span-5 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-black text-foreground">
                          الخزينة المحوّل إليها (الوجهة)
                        </label>
                        {dstTreasury && (
                          <span className="text-[11px] font-mono font-black text-emerald-700 dark:text-emerald-300">
                            الرصيد: {Number(dstTreasury.balance || 0).toLocaleString()} {dstTreasury.currency}
                          </span>
                        )}
                      </div>
                      <select
                        value={fxTargetTreasuryId}
                        aria-label="الخزينة المحول إليها"
                        onChange={(e) => {
                          const nextDst = e.target.value;
                          const nextDstObj = treasuries.find((t) => t.id === nextDst);
                          const nextRate = resolveDefaultFxRate(srcTreasury, nextDstObj);
                          setFxTargetTreasuryId(nextDst);
                          setFxRate(nextRate);
                          setFxTargetEditedManually(false);
                          setFxTargetAmount(
                            computeFxTargetValue(fxSourceTreasuryId, nextDst, fxAmount, nextRate),
                          );
                        }}
                        className="w-full h-10 px-3 bg-background border-2 border-emerald-500/40 rounded-xl text-xs font-black text-foreground"
                      >
                        {treasuries.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name_ar} ({t.currency}) — رصيد:{" "}
                            {Number(t.balance || 0).toLocaleString()}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                    <div className="sm:col-span-4 space-y-1">
                      <label className="text-xs font-black text-foreground block">
                        المبلغ المحوّل ({srcCurr})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        dir="ltr"
                        value={fxAmount}
                        onWheel={(e) => e.currentTarget.blur()}
                        onChange={(e) => {
                          const nextAmt = e.target.value;
                          setFxAmount(nextAmt);
                          if (!fxTargetEditedManually) {
                            setFxTargetAmount(
                              computeFxTargetValue(
                                fxSourceTreasuryId,
                                fxTargetTreasuryId,
                                nextAmt,
                                fxRate,
                              ),
                            );
                          }
                        }}
                        placeholder="0.00"
                        aria-label="المبلغ المحول"
                        className="w-full h-10 px-3 bg-background border-2 border-sky-600 rounded-xl text-sm font-black font-mono text-center text-foreground"
                      />
                    </div>

                    <div className="sm:col-span-4 space-y-1">
                      <label className="text-xs font-black text-foreground block">
                        المعامل ({srcCurr === "USD" ? `1 USD = ? ${dstCurr}` : dstCurr === "USD" ? `1 USD = ? ${srcCurr}` : `${srcCurr} → ${dstCurr}`})
                      </label>
                      <input
                        type="number"
                        min="0.0001"
                        step="0.01"
                        dir="ltr"
                        value={fxRate}
                        onWheel={(e) => e.currentTarget.blur()}
                        onChange={(e) => {
                          const nextRate = e.target.value;
                          setFxRate(nextRate);
                          setFxTargetEditedManually(false);
                          setFxTargetAmount(
                            computeFxTargetValue(
                              fxSourceTreasuryId,
                              fxTargetTreasuryId,
                              fxAmount,
                              nextRate,
                            ),
                          );
                        }}
                        placeholder="المعامل"
                        aria-label="معامل التحويل"
                        className="w-full h-10 px-3 bg-background border border-input rounded-xl text-sm font-black font-mono text-center text-foreground"
                      />
                    </div>

                    <div className="sm:col-span-4 space-y-1">
                      <label className="text-xs font-black text-foreground block">
                        المبلغ المحوّل إليه ({dstCurr})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        dir="ltr"
                        value={fxTargetAmount}
                        onWheel={(e) => e.currentTarget.blur()}
                        onChange={(e) => {
                          setFxTargetEditedManually(true);
                          setFxTargetAmount(e.target.value);
                        }}
                        placeholder="0.00"
                        aria-label="المبلغ المستلم بالخزينة المحول إليها"
                        className="w-full h-10 px-3 bg-emerald-500/5 border-2 border-emerald-500/40 rounded-xl text-sm font-black font-mono text-center text-emerald-700 dark:text-emerald-300"
                      />
                    </div>

                    <div className="sm:col-span-12 space-y-1">
                      <label className="text-xs font-black text-foreground block">
                        البيان (اختياري)
                      </label>
                      <input
                        type="text"
                        value={fxNote}
                        onChange={(e) => setFxNote(e.target.value)}
                        placeholder="اكتب بيان تحويل العملة بين الخزائن..."
                        className="w-full h-9 px-3 bg-background border border-input rounded-xl text-xs font-bold"
                      />
                    </div>
                  </div>

                  {srcTreasury && dstTreasury && !sameTreasury && numAmt > 0 && numTarget > 0 && (
                    <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-3 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-muted-foreground">
                          رصيد {srcTreasury.name_ar} بعد التحويل:
                        </span>
                        <span
                          className={`font-mono font-black ${
                            exceedsSource
                              ? "text-rose-600"
                              : "text-amber-700 dark:text-amber-300"
                          }`}
                        >
                          {(Number(srcTreasury.balance || 0) - numAmt).toLocaleString()} {srcCurr}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-muted-foreground">
                          رصيد {dstTreasury.name_ar} بعد التحويل:
                        </span>
                        <span className="font-mono font-black text-emerald-700 dark:text-emerald-300">
                          {(Number(dstTreasury.balance || 0) + numTarget).toLocaleString()} {dstCurr}
                        </span>
                      </div>
                    </div>
                  )}

                  {exceedsSource && (
                    <div className="text-xs font-black text-rose-600 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
                      تنبيه: المبلغ المطلوب تحويله أكبر من الرصيد المتاح في {srcTreasury?.name_ar}.
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
                    <button
                      type="button"
                      onClick={() => setWizardStep("select_type")}
                      className="btn-uniform-close px-4 py-2 rounded-xl text-xs font-black cursor-pointer"
                    >
                      إلغاء
                    </button>
                    <button
                      type="button"
                      disabled={sameTreasury || numAmt <= 0 || Number(fxRate || 0) <= 0}
                      onClick={handleExecuteQuickCurrencyTransfer}
                      className="btn-uniform-save px-6 py-2.5 rounded-xl text-xs sm:text-sm font-black flex items-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <ArrowLeftRight className="w-4 h-4" />
                      <span>تنفيذ التحويل وترحيل القيد</span>
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* =============================================================== */}
            {/* STEP 2: SELECT TARGET DEPARTMENT (القسم المطلوب)                */}
            {/* =============================================================== */}
            {wizardStep === "select_dept" && (
              <div className="p-5 sm:p-6 space-y-5">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-border">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-muted-foreground">النوع المختار:</span>
                    <span
                      className={`px-3 py-1 rounded-lg text-xs font-black ${
                        formType === "receipt"
                          ? "bg-teal-500/15 text-teal-800 dark:text-teal-300"
                          : "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                      }`}
                    >
                      {formType === "receipt" ? "سند قبض" : "سند صرف"}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleWizardBack("select_type")}
                    className="btn-uniform-close px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer"
                  >
                    تغيير نوع السند
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                  {(
                    [
                      {
                        key: "restaurant",
                        label: "مطعم جوبا",
                        icon: Utensils,
                        tone: "border-orange-500/30 bg-orange-500/[0.04] hover:bg-orange-500/[0.12] hover:border-orange-500 text-orange-700 dark:text-orange-400",
                        iconBg: "bg-orange-600 text-white",
                      },
                      {
                        key: "park",
                        label: "حديقة جوبا",
                        icon: Sparkles,
                        tone: "border-emerald-500/30 bg-emerald-500/[0.04] hover:bg-emerald-500/[0.12] hover:border-emerald-500 text-emerald-700 dark:text-emerald-400",
                        iconBg: "bg-emerald-600 text-white",
                      },
                      {
                        key: "mall",
                        label: "جوبا مول",
                        icon: Building2,
                        tone: "border-blue-500/30 bg-blue-500/[0.04] hover:bg-blue-500/[0.12] hover:border-blue-500 text-blue-700 dark:text-blue-400",
                        iconBg: "bg-blue-600 text-white",
                      },
                      {
                        key: "admin",
                        label: "إدارة جوبا",
                        icon: Landmark,
                        tone: "border-indigo-500/30 bg-indigo-500/[0.04] hover:bg-indigo-500/[0.12] hover:border-indigo-500 text-indigo-700 dark:text-indigo-400",
                        iconBg: "bg-indigo-600 text-white",
                      },
                    ] as const
                  ).map((dept) => {
                    const Icon = dept.icon;
                    return (
                      <button
                        key={dept.key}
                        type="button"
                        onClick={() => handleSelectWizardDepartment(dept.key)}
                        className={`p-5 sm:p-6 rounded-2xl border-2 transition-all flex flex-col items-center justify-center gap-3 text-center cursor-pointer shadow-xs ${dept.tone}`}
                      >
                        <div
                          className={`w-12 h-12 rounded-xl flex items-center justify-center shadow-sm ${dept.iconBg}`}
                        >
                          <Icon className="w-6 h-6" />
                        </div>
                        <span className="text-base font-black underline">{dept.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* =============================================================== */}
            {/* STEP 3: CLEAN, ORGANIZED VOUCHER ENTRY FORM (خانات واضحة ومباشرة) */}
            {/* =============================================================== */}
            {wizardStep === "entry_form" && (
              <div className="p-3 sm:p-4 space-y-2.5">
                <div className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-card p-3 sm:p-3.5 space-y-2.5 shadow-xs">
                  {/* Top Bar: Type + Department + Treasury Balance */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border">
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={formType}
                        onChange={(e) => handleTypeChange(e.target.value as "receipt" | "payment")}
                        className={`h-8 px-3 rounded-xl text-xs font-black cursor-pointer border-0 ${
                          formType === "receipt"
                            ? "bg-teal-700 text-white"
                            : "bg-amber-700 text-white"
                        }`}
                      >
                        <option value="payment" className="bg-slate-900 text-white">
                          سند صرف
                        </option>
                        <option value="receipt" className="bg-slate-900 text-white">
                          سند قبض
                        </option>
                      </select>

                      <select
                        value={formDepartment}
                        onChange={(e) =>
                          handleDepartmentChange(e.target.value as VoucherDepartmentKey)
                        }
                        className="h-8 px-2.5 rounded-xl border border-input bg-background text-xs font-black text-foreground cursor-pointer"
                      >
                        <option value="restaurant">مطعم جوبا</option>
                        <option value="park">حديقة جوبا</option>
                        <option value="mall">جوبا مول</option>
                        <option value="admin">إدارة جوبا</option>
                      </select>

                      {!editingVoucher && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleWizardBack("select_type")}
                            className="app-link underline text-xs font-black text-indigo-700 dark:text-indigo-400 px-1 cursor-pointer"
                          >
                            تغيير النوع
                          </button>
                          <button
                            type="button"
                            onClick={() => handleWizardBack("select_dept")}
                            className="app-link underline text-xs font-black text-indigo-700 dark:text-indigo-400 px-1 cursor-pointer"
                          >
                            تغيير القسم
                          </button>
                        </>
                      )}
                    </div>

                    {selectedTreasuryObj && (
                      <div className="flex items-center gap-1.5 text-xs font-bold">
                        <span className="text-muted-foreground">رصيد الخزنة:</span>
                        <span
                          className={`font-mono font-black px-2 py-0.5 rounded-md ${
                            isExceedingTreasuryBalance
                              ? "bg-red-500/15 text-red-600 border border-red-500/30"
                              : "bg-teal-500/10 text-teal-700 dark:text-teal-300"
                          }`}
                        >
                          {Number(selectedTreasuryObj.balance || 0).toLocaleString()}{" "}
                          {selectedTreasuryObj.currency}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* ROW 1: المبلغ | العملة | المعامل | الخزنة */}
                  <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 items-end">
                    <div className="col-span-1 sm:col-span-3 space-y-1">
                      <label className="text-xs font-black text-foreground block">
                        المبلغ
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={formAmount}
                        onWheel={(e) => e.currentTarget.blur()}
                        onChange={(e) => {
                          setUserEditedPaidAmount(true);
                          setFormAmount(e.target.value);
                        }}
                        placeholder="0.00"
                        dir="ltr"
                        aria-label="المبلغ"
                        className="w-full h-9 px-3 bg-background border-2 border-teal-600 rounded-xl text-sm font-black font-mono text-center text-foreground focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>

                    <div className="col-span-1 sm:col-span-3 space-y-1">
                      <label className="text-xs font-black text-foreground block">
                        العملة
                      </label>
                      <select
                        value={formCurrency}
                        onWheel={(e) => e.currentTarget.blur()}
                        onChange={(e) => {
                          handleCurrencyChange(e.target.value);
                          e.currentTarget.blur();
                        }}
                        aria-label="العملة"
                        className="w-full h-9 px-2.5 bg-background border border-input rounded-xl text-xs font-mono font-black text-foreground"
                      >
                        <option value="EGP">EGP (جنيه)</option>
                        <option value="USD">USD (دولار)</option>
                        <option value="SSP">SSP (جنوب سوداني)</option>
                      </select>
                    </div>

                    <div className="col-span-1 sm:col-span-2 space-y-1">
                      <label className="text-xs font-black text-foreground block">
                        المعامل
                      </label>
                      <input
                        type="number"
                        min="0.0001"
                        step="0.01"
                        value={formExchangeRate}
                        disabled={formCurrency === "USD"}
                        onWheel={(e) => e.currentTarget.blur()}
                        onChange={(e) => {
                          userEditedExchangeRateRef.current = true;
                          setFormExchangeRate(e.target.value);
                        }}
                        aria-label="المعامل"
                        dir="ltr"
                        className="w-full h-9 px-2.5 bg-background border border-input rounded-xl text-xs font-black font-mono text-center text-foreground disabled:opacity-60"
                      />
                    </div>

                    <div className="col-span-1 sm:col-span-4 space-y-1">
                      <label className="text-xs font-black text-foreground block">
                        الخزنة
                      </label>
                      <select
                        value={formTreasuryId}
                        onWheel={(e) => e.currentTarget.blur()}
                        onChange={(e) => {
                          handleTreasuryChange(e.target.value);
                          e.currentTarget.blur();
                        }}
                        aria-label="الخزنة"
                        className="w-full h-9 px-2.5 bg-background border border-input rounded-xl text-xs font-bold text-foreground"
                      >
                        {treasuries.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name_ar} ({t.currency})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* CASH DENOMINATIONS PANEL (مخفي افتراضياً بناءً على طلب المستخدم) */}
                  {!showVoucherDenominations ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setShowVoucherDenominations(true)}
                        className="inline-flex items-center gap-1.5 text-[11px] font-black text-indigo-700 dark:text-indigo-400 hover:underline cursor-pointer"
                      >
                        <Banknote className="w-3.5 h-3.5" />
                        <span>إظهار مربع إدخال الفئات النقدية (اختياري)</span>
                      </button>
                      {hasAnyDenominations(formDenominations) && (() => {
                        const bd = getDenominationBreakdown(formDenominations);
                        return (
                          <span className="text-[11px] font-mono tabular-nums font-black text-indigo-700 dark:text-indigo-300 bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 px-2 py-0.5 rounded-lg">
                            {bd.totalAmount.toLocaleString()} {formCurrency} ({bd.totalBundles} رزمة + {bd.totalLoose} ورقة)
                          </span>
                        );
                      })()}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/30 dark:bg-indigo-950/15 p-2.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-black text-indigo-800 dark:text-indigo-300">
                          <Banknote className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                          <span>
                            {formType === "receipt"
                              ? "تحديد فئات النقدية المستلمة (تُضاف للخزينة)"
                              : "تحديد فئات النقدية المنصرفة (تُخصم من الخزينة)"}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowVoucherDenominations(false)}
                          className="app-link underline text-[11px] font-black text-indigo-700 dark:text-indigo-400 cursor-pointer"
                        >
                          إخفاء الفئات
                        </button>
                      </div>

                      <DenominationBreakdownGrid
                        counts={formDenominations}
                        onChange={setFormDenominations}
                        currency={formCurrency}
                        mode={formType === "receipt" ? "receipt" : "payment"}
                        availableCounts={
                          formType === "payment" && formTreasuryId
                            ? erpStore.getTreasuryDenominations(formTreasuryId, formCurrency)
                            : undefined
                        }
                        targetAmount={Number(formAmount || 0)}
                        onApplyTotalToAmount={(tot) => {
                          setUserEditedPaidAmount(true);
                          setFormAmount(String(tot));
                        }}
                        title={
                          formType === "receipt"
                            ? "فئات النقدية المستلمة — سند قبض"
                            : "فئات النقدية المنصرفة — سند صرف"
                        }
                      />
                    </div>
                  )}

                  {/* ROW 2: البند | الحساب المحاسبي | إجمالي الفاتورة (للآجل) */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start">
                    <div className="sm:col-span-4 space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-black text-foreground">
                          البند
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setIsAddingCategory(!isAddingCategory);
                            setNewCategoryAccountCode(formAccountCode);
                          }}
                          className="app-link underline text-[11px] font-black text-indigo-600 dark:text-indigo-400 cursor-pointer"
                        >
                          {isAddingCategory ? "إغلاق" : "+ بند جديد"}
                        </button>
                      </div>
                      <select
                        value={formCategory}
                        onChange={(e) => handleCategoryChange(e.target.value)}
                        aria-label="البند"
                        className="w-full h-9 px-2.5 bg-background border border-input rounded-xl text-xs font-bold text-foreground"
                      >
                        {availableCategories.map((c) => (
                          <option key={c.name} value={c.name}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                      {isAddingCategory && (
                        <div className="flex items-center gap-1.5 pt-1">
                          <input
                            type="text"
                            value={newCategoryName}
                            onChange={(e) => setNewCategoryName(e.target.value)}
                            placeholder="اسم البند الجديد..."
                            className="flex-1 h-8 px-2 bg-background border border-input rounded-lg text-xs font-bold"
                          />
                          <button
                            type="button"
                            onClick={handleCreateCustomCategory}
                            className="btn-uniform-save h-8 px-2.5 rounded-lg text-xs font-black shrink-0 cursor-pointer"
                          >
                            حفظ
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="sm:col-span-5 space-y-1">
                      <label className="text-xs font-black text-foreground block">
                        الحساب المحاسبي (بحث بالاسم أو الرقم)
                      </label>
                      <AccountSearchSelect
                        value={formAccountCode}
                        onChange={(code) => {
                          setFormAccountCode(code);
                          const matchedShops = mallShops.filter(
                            (s) => String(s.account_number || "").trim() === String(code || "").trim(),
                          );
                          if (matchedShops.length > 0) {
                            const currentPointsHere = matchedShops.some(
                              (s) => s.id === selectedMallShopId,
                            );
                            if (!currentPointsHere) {
                              const picked = matchedShops[0];
                              setSelectedMallShopId(picked.id);
                              if (!formBeneficiary.trim()) {
                                setFormBeneficiary(
                                  picked.tenant_name && picked.tenant_name !== "-"
                                    ? picked.tenant_name
                                    : picked.name_ar,
                                );
                              }
                            }
                          }
                        }}
                        accounts={level4Accounts}
                        level4Only={true}
                        compact={true}
                        ariaLabel="الحساب المحاسبي"
                        placeholder="ابحث باسم أو رقم الحساب المحاسبي أو رقم المحل..."
                      />
                    </div>

                    <div className="sm:col-span-3 space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-black text-foreground">
                          إجمالي الفاتورة (للآجل)
                        </label>
                        {computedRemainingCredit > 0 && (
                          <span className="text-[10px] font-mono font-black text-amber-700 dark:text-amber-400">
                            متبقي آجل: {computedRemainingCredit.toLocaleString()} {formCurrency}
                          </span>
                        )}
                      </div>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={
                          isRestaurantPurchaseMode && purchaseItems.length > 0
                            ? Number(purchaseInvoiceTotal.toFixed(2))
                            : formInvoiceTotal
                        }
                        readOnly={isRestaurantPurchaseMode && purchaseItems.length > 0}
                        onChange={(e) => setFormInvoiceTotal(e.target.value)}
                        placeholder={formAmount || "نقدي بالكامل"}
                        dir="ltr"
                        className="w-full h-9 px-2.5 bg-background border border-input rounded-xl text-xs font-black font-mono text-left"
                      />
                    </div>
                  </div>

                  {/* MULTI-ITEM SPLIT LINES SECTION (إضافة أكثر من بيان وبند وتوزيع مبلغ السند عليها) */}
                  {purchaseItems.length === 0 && (
                    <div
                      className={`rounded-2xl border-2 p-3 transition-all ${
                        isSplitLinesEnabled
                          ? "border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/25"
                          : "border-indigo-300/70 bg-indigo-50/20 dark:bg-indigo-950/10 hover:border-indigo-400"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-2 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={isSplitLinesEnabled}
                            onChange={(e) => {
                              const next = e.target.checked;
                              setIsSplitLinesEnabled(next);
                              if (next && splitLines.length === 0) {
                                const firstAcc = accounts.find((a) => a.code === formAccountCode);
                                const secondCat = availableCategories[1] || availableCategories[0];
                                const secondAcc = accounts.find(
                                  (a) => a.code === (secondCat?.account_code || formAccountCode),
                                );
                                const half =
                                  computedInvoiceTotal > 0
                                    ? Number((computedInvoiceTotal / 2).toFixed(2))
                                    : 0;
                                const rest =
                                  computedInvoiceTotal > 0
                                    ? Number((computedInvoiceTotal - half).toFixed(2))
                                    : 0;
                                setSplitLines([
                                  {
                                    id: `vsplit-${Date.now()}-1`,
                                    category: formCategory || availableCategories[0]?.name || "",
                                    account_code: formAccountCode,
                                    account_name: firstAcc?.name_ar,
                                    description: formDescription.trim(),
                                    amount: half,
                                  },
                                  {
                                    id: `vsplit-${Date.now()}-2`,
                                    category: secondCat?.name || formCategory || "",
                                    account_code: secondCat?.account_code || formAccountCode,
                                    account_name: secondAcc?.name_ar,
                                    description: "",
                                    amount: rest,
                                  },
                                ]);
                              }
                            }}
                            className="h-4 w-4 rounded accent-indigo-600 cursor-pointer shrink-0"
                          />
                          <span className="text-xs font-black text-indigo-900 dark:text-indigo-200">
                            {formType === "receipt"
                              ? "إضافة أكثر من بيان / بند قبض وتوزيع المبلغ في نفس السند"
                              : "إضافة أكثر من بيان / بند صرف وتوزيع المبلغ في نفس السند"}
                          </span>
                        </label>

                        {isSplitLinesEnabled && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`text-[11px] font-mono font-black px-2 py-0.5 rounded-lg border ${
                                Math.abs(splitLinesRemaining) <= 0.01
                                  ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                                  : "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30"
                              }`}
                            >
                              الموزع: {splitLinesSum.toLocaleString()} {formCurrency} | المتبقي:{" "}
                              {splitLinesRemaining.toLocaleString()} {formCurrency}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                if (splitLines.length === 0 || computedInvoiceTotal <= 0) return;
                                const perLine = Number(
                                  (computedInvoiceTotal / splitLines.length).toFixed(2),
                                );
                                setSplitLines((prev) =>
                                  prev.map((line, i) => ({
                                    ...line,
                                    amount:
                                      i === prev.length - 1
                                        ? Number(
                                            (
                                              computedInvoiceTotal -
                                              perLine * (prev.length - 1)
                                            ).toFixed(2),
                                          )
                                        : perLine,
                                  })),
                                );
                              }}
                              className="px-2 py-1 rounded-lg bg-background border border-border text-[11px] font-bold hover:bg-muted cursor-pointer"
                            >
                              توزيع بالتساوي
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (splitLinesSum <= 0) return;
                                setFormAmount(String(splitLinesSum));
                                setUserEditedPaidAmount(true);
                              }}
                              className="px-2 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-black cursor-pointer"
                            >
                              اعتماد المجموع كمبلغ السند
                            </button>
                          </div>
                        )}
                      </div>

                      {isSplitLinesEnabled && (
                        <div className="mt-3 space-y-2 border-t border-indigo-200 dark:border-indigo-800/60 pt-3">
                          {splitLines.map((line, idx) => (
                            <div
                              key={line.id}
                              className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-card border border-border rounded-xl p-2"
                            >
                              <div className="sm:col-span-3">
                                <select
                                  value={line.category}
                                  onChange={(e) => {
                                    const nextCat = e.target.value;
                                    const matchedCat = availableCategories.find(
                                      (c) => c.name === nextCat,
                                    );
                                    const nextAccCode = matchedCat?.account_code || line.account_code;
                                    const accObj = accounts.find((a) => a.code === nextAccCode);
                                    setSplitLines((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? {
                                              ...item,
                                              category: nextCat,
                                              account_code: nextAccCode,
                                              account_name: accObj?.name_ar || item.account_name,
                                            }
                                          : item,
                                      ),
                                    );
                                  }}
                                  aria-label={`بند السطر ${idx + 1}`}
                                  className="w-full h-8 px-2 bg-background border border-input rounded-lg text-xs font-bold"
                                >
                                  {availableCategories.map((c) => (
                                    <option key={c.name} value={c.name}>
                                      {c.name}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div className="sm:col-span-3">
                                <AccountSearchSelect
                                  value={line.account_code}
                                  onChange={(code) => {
                                    const accObj = accounts.find((a) => a.code === code);
                                    setSplitLines((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? {
                                              ...item,
                                              account_code: code,
                                              account_name: accObj?.name_ar || undefined,
                                            }
                                          : item,
                                      ),
                                    );
                                  }}
                                  accounts={level4Accounts}
                                  level4Only={true}
                                  compact={true}
                                  ariaLabel={`حساب السطر ${idx + 1}`}
                                  placeholder="الحساب..."
                                />
                              </div>

                              <div className="sm:col-span-3">
                                <input
                                  type="text"
                                  value={line.description || ""}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setSplitLines((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, description: val } : item,
                                      ),
                                    );
                                  }}
                                  placeholder={`بيان البند #${idx + 1}`}
                                  className="w-full h-8 px-2 bg-background border border-input rounded-lg text-xs font-semibold"
                                />
                              </div>

                              <div className="sm:col-span-2 flex items-center gap-1">
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  dir="ltr"
                                  value={line.amount === 0 ? "" : line.amount}
                                  onChange={(e) => {
                                    const num = Math.max(0, Number(e.target.value) || 0);
                                    setSplitLines((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, amount: num } : item,
                                      ),
                                    );
                                  }}
                                  placeholder="0.00"
                                  className="w-full h-8 px-2 bg-background border border-input rounded-lg text-xs font-mono font-black text-left"
                                />
                                {Math.abs(splitLinesRemaining) > 0.01 && (
                                  <button
                                    type="button"
                                    title="ملء المتبقي في هذا البند"
                                    onClick={() => {
                                      const nextAmt = Math.max(
                                        0,
                                        Number(((Number(line.amount) || 0) + splitLinesRemaining).toFixed(2)),
                                      );
                                      setSplitLines((prev) =>
                                        prev.map((item, i) =>
                                          i === idx ? { ...item, amount: nextAmt } : item,
                                        ),
                                      );
                                    }}
                                    className="px-1.5 h-8 rounded-lg bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 text-[10px] font-black shrink-0 cursor-pointer"
                                  >
                                    متبقي
                                  </button>
                                )}
                              </div>

                              <div className="sm:col-span-1 flex justify-end">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSplitLines((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                  aria-label={`حذف البند ${idx + 1}`}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          ))}

                          <div className="flex justify-start pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                const accObj = accounts.find((a) => a.code === formAccountCode);
                                setSplitLines((prev) => [
                                  ...prev,
                                  {
                                    id: `vsplit-${Date.now()}-${prev.length + 1}`,
                                    category: formCategory || availableCategories[0]?.name || "",
                                    account_code: formAccountCode,
                                    account_name: accObj?.name_ar,
                                    description: "",
                                    amount: Math.max(0, splitLinesRemaining),
                                  },
                                ]);
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>إضافة بند جديد</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* PARK EVENT RESERVATION CARD (خانة حجز إيفنت في سندات قبض الحديقة) */}
                  {formType === "receipt" && formDepartment === "park" && (
                    <div
                      className={`rounded-2xl border-2 p-3 transition-all ${
                        isEventReservation
                          ? "border-violet-500 bg-violet-50/70 dark:bg-violet-950/25"
                          : "border-violet-300/60 bg-violet-50/30 dark:bg-violet-950/10 hover:border-violet-400"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-2.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={isEventReservation}
                            onChange={(e) => {
                              const next = e.target.checked;
                              setIsEventReservation(next);
                              if (next) {
                                const code = erpStore.ensureEventsRevenueAccount();
                                setFormCategory("حجز إيفنت / حفلة");
                                setFormAccountCode(code);
                                if (!eventStartDatetime || !eventEndDatetime) {
                                  const defRange = getDefaultEventDateRange();
                                  setEventStartDatetime(defRange.start);
                                  setEventEndDatetime(defRange.end);
                                }
                              } else if (isParkEventCategory(formCategory)) {
                                const defParkCat = DEPARTMENT_PRESETS.park.defaultReceiptCategories[0];
                                if (defParkCat) {
                                  setFormCategory(defParkCat.name);
                                  setFormAccountCode(defParkCat.account_code);
                                }
                              }
                            }}
                            className="h-4 w-4 rounded accent-violet-600 cursor-pointer shrink-0"
                          />
                          <div className="flex items-center gap-1.5">
                            <Sparkles className="w-4 h-4 text-violet-600 shrink-0" />
                            <span className="text-xs font-black text-violet-900 dark:text-violet-200">
                              حجز إيفنت / حفلة (يُضاف تلقائياً إلى مربع الحجوزات الحالية)
                            </span>
                          </div>
                        </label>
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-violet-100 dark:bg-violet-900/50 text-violet-700 dark:text-violet-300">
                          حساب الإيراد: #43020400 (الإيفنتات والحفلات)
                        </span>
                      </div>

                      {isEventReservation && (
                        <div className="mt-3 pt-3 border-t border-violet-200 dark:border-violet-800/60 grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                          <div className="sm:col-span-4 space-y-1">
                            <label className="text-[11px] font-black text-violet-900 dark:text-violet-200 block">
                              اسم / نوع الإيفنت أو الحفلة
                            </label>
                            <input
                              type="text"
                              value={eventTitle}
                              onChange={(e) => setEventTitle(e.target.value)}
                              placeholder="مثال: حفلة عيد ميلاد / تخرج / فعالية شركة"
                              className="w-full h-9 px-2.5 bg-background border border-violet-300 dark:border-violet-700 rounded-xl text-xs font-bold text-foreground"
                            />
                          </div>
                          <div className="sm:col-span-4 space-y-1">
                            <label className="text-[11px] font-black text-violet-900 dark:text-violet-200 block">
                              موعد بداية الإيفنت
                            </label>
                            <input
                              type="datetime-local"
                              value={eventStartDatetime}
                              onChange={(e) => setEventStartDatetime(e.target.value)}
                              dir="ltr"
                              className="w-full h-9 px-2.5 bg-background border border-violet-300 dark:border-violet-700 rounded-xl text-xs font-mono font-bold text-foreground"
                            />
                          </div>
                          <div className="sm:col-span-4 space-y-1">
                            <label className="text-[11px] font-black text-violet-900 dark:text-violet-200 block">
                              موعد نهاية الإيفنت
                            </label>
                            <input
                              type="datetime-local"
                              value={eventEndDatetime}
                              onChange={(e) => setEventEndDatetime(e.target.value)}
                              dir="ltr"
                              className="w-full h-9 px-2.5 bg-background border border-violet-300 dark:border-violet-700 rounded-xl text-xs font-mono font-bold text-foreground"
                            />
                          </div>
                          <p className="sm:col-span-12 text-[11px] font-semibold text-violet-700 dark:text-violet-300">
                            عند الحفظ سيتم ترحيل سند القبض تلقائياً إلى إيرادات الإيفنتات والحفلات (مصدر دخل مستقل في التقارير المالية) وإظهار الحجز فوراً في مربع الحجوزات الحالية مع إمكانية إصدار باركود الدخول.
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* MALL SHOP RENT LINKING CARD (اختيار المحل التجاري وربط التحصيل بتقارير المول) */}
                  {(formDepartment === "mall" ||
                    Boolean(selectedMallShopId) ||
                    mallShops.some(
                      (s) => String(s.account_number || "").trim() === String(formAccountCode || "").trim(),
                    )) && (
                    <div className="rounded-2xl border-2 border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/40 dark:bg-indigo-950/20 p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-xs font-black text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                          <Store className="w-4 h-4 text-indigo-600" />
                          <span>محل المول / المستأجر (ربط مباشر بتقارير المول وسجل الإيجارات)</span>
                        </label>
                        {selectedMallShopObj && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                if (selectedMallShopObj.account_number) {
                                  setFormAccountCode(selectedMallShopObj.account_number);
                                }
                              }}
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-black border cursor-pointer transition ${
                                formAccountCode === selectedMallShopObj.account_number
                                  ? "bg-indigo-600 text-white border-indigo-600"
                                  : "bg-background text-indigo-700 dark:text-indigo-300 border-indigo-300"
                              }`}
                            >
                              حساب المحل #{selectedMallShopObj.account_number}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                erpStore.ensureMallRentRevenueAccount();
                                setFormCategory("إيراد إيجارات المول");
                                setFormAccountCode("43010100");
                              }}
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-black border cursor-pointer transition ${
                                formAccountCode === "43010100"
                                  ? "bg-emerald-600 text-white border-emerald-600"
                                  : "bg-background text-emerald-700 dark:text-emerald-300 border-emerald-300"
                              }`}
                            >
                              إيراد إيجار #43010100
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                erpStore.ensureMallRentRevenueAccount();
                                setFormCategory("إيرادات تأجير محلات المول");
                                setFormAccountCode("41020100");
                              }}
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-black border cursor-pointer transition ${
                                formAccountCode === "41020100"
                                  ? "bg-teal-600 text-white border-teal-600"
                                  : "bg-background text-teal-700 dark:text-teal-300 border-teal-300"
                              }`}
                            >
                              تأجير المول #41020100
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                        <div className="sm:col-span-7 space-y-1">
                          <label className="text-[11px] font-black text-muted-foreground block">
                            اختر المحل أو المستأجر
                          </label>
                          <select
                            value={selectedMallShopId}
                            onChange={(e) => handleSelectMallShop(e.target.value)}
                            aria-label="محل المول"
                            className="w-full h-9 px-2.5 bg-background border border-indigo-300 dark:border-indigo-700 rounded-xl text-xs font-bold text-foreground"
                          >
                            <option value="">-- بدون ربط بمحل محدد --</option>
                            {mallShops.map((shop) => {
                              const tenantLabel =
                                shop.tenant_name && shop.tenant_name !== "-"
                                  ? shop.tenant_name
                                  : shop.name_ar;
                              return (
                                <option key={shop.id} value={shop.id}>
                                  {shop.shop_number} — {tenantLabel} (#{shop.account_number}) — الإيجار: $
                                  {Number(shop.monthly_rent || 0).toLocaleString()}
                                </option>
                              );
                            })}
                          </select>
                        </div>
                        <div className="sm:col-span-3 space-y-1">
                          <label className="text-[11px] font-black text-muted-foreground block">
                            إيجار عن شهر
                          </label>
                          <select
                            value={mallRentMonth}
                            onChange={(e) => setMallRentMonth(Number(e.target.value) || 1)}
                            aria-label="إيجار عن شهر"
                            className="w-full h-9 px-2 bg-background border border-indigo-300 dark:border-indigo-700 rounded-xl text-xs font-bold text-foreground"
                          >
                            {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                              <option key={m} value={m}>
                                شهر {m}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-2 space-y-1">
                          <label className="text-[11px] font-black text-muted-foreground block">
                            السنة
                          </label>
                          <input
                            type="number"
                            min={2020}
                            max={2035}
                            value={mallRentYear}
                            onChange={(e) =>
                              setMallRentYear(Number(e.target.value) || new Date().getFullYear())
                            }
                            dir="ltr"
                            aria-label="سنة الإيجار"
                            className="w-full h-9 px-2 bg-background border border-indigo-300 dark:border-indigo-700 rounded-xl text-xs font-mono font-bold text-center text-foreground"
                          />
                        </div>
                      </div>
                      {selectedMallShopObj && (
                        <p className="text-[11px] font-bold text-indigo-800 dark:text-indigo-300">
                          عند حفظ سند القبض سيتم تسجيل الدفعة تلقائياً في تقارير تحصيل الإيجار لصفحة إدارة المول للمحل{" "}
                          <span className="font-black">({selectedMallShopObj.shop_number})</span> عن شهر{" "}
                          <span className="font-mono font-black">
                            {mallRentMonth}/{mallRentYear}
                          </span>
                          .
                        </p>
                      )}
                    </div>
                  )}

                  {/* ROW 3: الموظف | صرف عهدة (Check Mark) | المورد | العميل */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start">
                    {/* Employee Selector */}
                    <div
                      className={
                        formType === "payment"
                          ? "sm:col-span-3 space-y-1"
                          : "sm:col-span-4 space-y-1"
                      }
                    >
                      <label className="text-xs font-black text-foreground flex items-center gap-1">
                        <Briefcase className="w-3.5 h-3.5 text-indigo-600" />
                        <span>الموظف</span>
                      </label>
                      <select
                        value={selectedEmployeeId}
                        onChange={(e) => {
                          const val = e.target.value;
                          setSelectedEmployeeId(val);
                          if (val) {
                            setSelectedSupplierId("");
                            setSelectedCustomerId("");
                            const emp = employees.find((em) => em.id === val);
                            if (emp) {
                              setFormBeneficiary(emp.name);
                              setFormBeneficiaryPhone(
                                emp.phone && emp.phone !== "—" ? emp.phone : "",
                              );
                            }
                          } else {
                            setIsCustodyDisbursement(false);
                          }
                        }}
                        className="w-full h-9 px-2 bg-background border border-input rounded-xl text-xs font-bold text-foreground"
                      >
                        <option value="">-- اختر الموظف --</option>
                        {employees.map((emp) => (
                          <option key={emp.id} value={emp.id}>
                            {emp.name} {emp.job_title ? `(${emp.job_title})` : ""}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Prominent Custody Check Mark Box (خانة صرف عهدة واضحة بجوار الموظف في الإنشاء والتعديل) */}
                    {formType === "payment" && (
                      <div className="sm:col-span-3 space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-black text-amber-800 dark:text-amber-300 flex items-center gap-1">
                            <Wallet className="w-3.5 h-3.5 text-amber-600" />
                            <span>صرف عهدة</span>
                          </label>
                          {isCustodyDisbursement && (
                            <span className="text-[10px] font-mono font-black text-amber-700 dark:text-amber-300">
                              #15010900
                            </span>
                          )}
                        </div>
                        <label
                          className={`h-9 px-2.5 rounded-xl border-2 flex items-center justify-between gap-2 select-none transition cursor-pointer ${
                            isCustodyDisbursement
                              ? "border-amber-600 bg-amber-500/15 text-amber-900 dark:text-amber-200"
                              : "border-amber-500/50 bg-amber-500/[0.06] hover:border-amber-600 text-foreground"
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={Boolean(isCustodyDisbursement)}
                              onChange={(e) => {
                                const next = e.target.checked;
                                setIsCustodyDisbursement(next);
                                if (next) {
                                  setSelectedSupplierId("");
                                  setSelectedCustomerId("");
                                  if (!selectedEmployeeId && employees.length > 0) {
                                    const firstEmp = employees[0];
                                    setSelectedEmployeeId(firstEmp.id);
                                    setFormBeneficiary(firstEmp.name);
                                    setFormBeneficiaryPhone(
                                      firstEmp.phone && firstEmp.phone !== "—"
                                        ? firstEmp.phone
                                        : "",
                                    );
                                  }
                                  const { custodyCode } =
                                    erpStore.ensureEmployeeCustodyAccounts();
                                  setFormCategory("صرف عهدة موظف");
                                  setFormAccountCode(custodyCode);
                                } else {
                                  const preset =
                                    DEPARTMENT_PRESETS[formDepartment] ||
                                    DEPARTMENT_PRESETS.restaurant;
                                  const defCat = preset.defaultPaymentCategories[0];
                                  if (defCat && formCategory === "صرف عهدة موظف") {
                                    setFormCategory(defCat.name);
                                    setFormAccountCode(defCat.account_code);
                                  }
                                }
                              }}
                              className="h-4 w-4 rounded accent-amber-600 cursor-pointer shrink-0"
                            />
                            <span className="text-xs font-black truncate">
                              صرف عهدة موظف
                            </span>
                          </div>
                        </label>
                      </div>
                    )}

                    {/* Salary & Advance Disbursement Checkboxes (فقط إذا كانت هذه الصرفية صرفية مرتب أو سلفة لتسجيلها في قسم المرتبات والسلف للموارد البشرية) */}
                    {formType === "payment" && (
                      <div className="sm:col-span-12 grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        {/* Salary Checkbox */}
                        <label
                          className={`h-10 px-3.5 rounded-xl border-2 flex items-center justify-between gap-2 select-none transition cursor-pointer ${
                            isSalaryDisbursement
                              ? "border-emerald-600 bg-emerald-500/15 text-emerald-900 dark:text-emerald-200"
                              : "border-emerald-500/50 bg-emerald-500/[0.06] hover:border-emerald-600 text-foreground"
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={Boolean(isSalaryDisbursement)}
                              onChange={(e) => {
                                const next = e.target.checked;
                                setIsSalaryDisbursement(next);
                                if (next) {
                                  setIsCustodyDisbursement(false);
                                  setIsLoanDisbursement(false);
                                  setSelectedSupplierId("");
                                  setSelectedCustomerId("");
                                  if (!selectedEmployeeId && employees.length > 0) {
                                    const firstEmp = employees[0];
                                    setSelectedEmployeeId(firstEmp.id);
                                    setFormBeneficiary(firstEmp.name);
                                    setFormBeneficiaryPhone(
                                      firstEmp.phone && firstEmp.phone !== "—" ? firstEmp.phone : "",
                                    );
                                  }
                                  setFormCategory("رواتب وأجور الموظفين");
                                  setFormAccountCode("31010110");
                                }
                              }}
                              className="h-4 w-4 rounded accent-emerald-600 cursor-pointer shrink-0"
                            />
                            <span className="text-xs font-black truncate">
                              صرف مرتب (تسجيل تلقائي في قسم المرتبات للموارد البشرية)
                            </span>
                          </div>
                          <span className="text-[10px] font-mono font-black text-emerald-700 dark:text-emerald-300">
                            #31010110
                          </span>
                        </label>

                        {/* Advance / Loan Checkbox */}
                        <label
                          className={`h-10 px-3.5 rounded-xl border-2 flex items-center justify-between gap-2 select-none transition cursor-pointer ${
                            isLoanDisbursement
                              ? "border-blue-600 bg-blue-500/15 text-blue-900 dark:text-blue-200"
                              : "border-blue-500/50 bg-blue-500/[0.06] hover:border-blue-600 text-foreground"
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={Boolean(isLoanDisbursement)}
                              onChange={(e) => {
                                const next = e.target.checked;
                                setIsLoanDisbursement(next);
                                if (next) {
                                  setIsCustodyDisbursement(false);
                                  setIsSalaryDisbursement(false);
                                  setSelectedSupplierId("");
                                  setSelectedCustomerId("");
                                  if (!selectedEmployeeId && employees.length > 0) {
                                    const firstEmp = employees[0];
                                    setSelectedEmployeeId(firstEmp.id);
                                    setFormBeneficiary(firstEmp.name);
                                    setFormBeneficiaryPhone(
                                      firstEmp.phone && firstEmp.phone !== "—" ? firstEmp.phone : "",
                                    );
                                  }
                                  setFormCategory("سلف وقروض الموظفين");
                                  setFormAccountCode("15010240");
                                }
                              }}
                              className="h-4 w-4 rounded accent-blue-600 cursor-pointer shrink-0"
                            />
                            <span className="text-xs font-black truncate">
                              صرف سلفة (تسجيل تلقائي في قسم السلف للموارد البشرية)
                            </span>
                          </div>
                          <span className="text-[10px] font-mono font-black text-blue-700 dark:text-blue-300">
                            #15010240
                          </span>
                        </label>
                        {isLoanDisbursement && (() => {
                          const targetEmp = employees.find((emp) => emp.id === selectedEmployeeId);
                          const empCurr = String(targetEmp?.currency || formCurrency).toUpperCase();
                          const rateNum = Number(formExchangeRate) || exchangeRates[formCurrency] || 1;
                          const equivAmt = erpStore.convertAmountBetweenCurrencies(
                            computedPaidAmount,
                            formCurrency,
                            empCurr,
                            rateNum,
                          );
                          return (
                            <div className="sm:col-span-2 rounded-xl border border-blue-500/30 bg-blue-500/[0.05] p-3 space-y-2.5">
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                <div className="space-y-1">
                                  <label className="block text-xs font-black text-foreground">
                                    نظام خصم السلفة
                                  </label>
                                  <select
                                    value={loanDeductionFrequency}
                                    onChange={(e) =>
                                      setLoanDeductionFrequency(e.target.value as "daily" | "monthly")
                                    }
                                    className="h-9 w-full rounded-xl border border-border bg-card px-2.5 text-xs font-bold"
                                  >
                                    <option value="monthly">خصم شهري من الراتب</option>
                                    <option value="daily">خصم يومي (عمال اليومية)</option>
                                  </select>
                                </div>

                                <div className="space-y-1">
                                  <label className="block text-xs font-black text-foreground">
                                    {loanDeductionFrequency === "daily"
                                      ? "عدد أيام السداد"
                                      : "عدد شهور الخصم"}
                                  </label>
                                  {loanDeductionFrequency === "daily" ? (
                                    <input
                                      type="number"
                                      min={1}
                                      max={365}
                                      step={1}
                                      value={loanRepaymentDays}
                                      onChange={(e) => setLoanRepaymentDays(Number(e.target.value))}
                                      className="h-9 w-full rounded-xl border border-border bg-card px-3 text-sm font-bold outline-none focus:ring-2 focus:ring-blue-500/30"
                                    />
                                  ) : (
                                    <input
                                      type="number"
                                      min={1}
                                      max={60}
                                      step={1}
                                      value={loanRepaymentMonths}
                                      onChange={(e) => setLoanRepaymentMonths(Number(e.target.value))}
                                      className="h-9 w-full rounded-xl border border-border bg-card px-3 text-sm font-bold outline-none focus:ring-2 focus:ring-blue-500/30"
                                    />
                                  )}
                                </div>

                                <div className="space-y-1">
                                  <label className="block text-xs font-black text-foreground">
                                    تاريخ بدء الخصم
                                  </label>
                                  <input
                                    type="date"
                                    value={loanDeductionStartDate}
                                    onChange={(e) => setLoanDeductionStartDate(e.target.value)}
                                    className="h-9 w-full rounded-xl border border-border bg-card px-2.5 text-xs font-mono font-bold"
                                  />
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-muted-foreground">
                                <span>
                                  {loanDeductionFrequency === "daily"
                                    ? `القسط اليومي: ${computedPaidAmount > 0 && loanRepaymentDays > 0 ? (computedPaidAmount / loanRepaymentDays).toFixed(2) : "—"} ${formCurrency} / يوم`
                                    : `القسط الشهري: ${computedPaidAmount > 0 && loanRepaymentMonths > 0 ? (computedPaidAmount / loanRepaymentMonths).toFixed(2) : "—"} ${formCurrency} / شهر`}
                                </span>
                                {targetEmp && empCurr !== formCurrency && computedPaidAmount > 0 && (
                                  <span className="font-mono font-black text-blue-700 dark:text-blue-300 bg-blue-500/10 border border-blue-500/25 px-2 py-0.5 rounded-lg">
                                    المقوم بعملة راتب الموظف: {equivAmt.toLocaleString("en-US", { maximumFractionDigits: 2 })} {empCurr}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    )}

                    {/* Supplier Field */}
                    <div
                      className={
                        formType === "payment"
                          ? "sm:col-span-3 space-y-1"
                          : "sm:col-span-4 space-y-1"
                      }
                    >
                      <div className="flex items-center justify-between gap-1">
                        <label className="text-xs font-black text-foreground flex items-center gap-1">
                          <Truck className="w-3.5 h-3.5 text-orange-600" />
                          <span>المورد (اختياري)</span>
                        </label>
                        <div className="flex items-center gap-1.5">
                          {selectedSupplierObj && (
                            <button
                              type="button"
                              onClick={() => openSupplierStatement(selectedSupplierObj)}
                              className="app-link underline text-[10px] font-black text-indigo-700 dark:text-indigo-400 cursor-pointer"
                            >
                              كشف حساب
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setIsAddingSupplier(!isAddingSupplier)}
                            className="app-link underline text-[11px] font-black text-teal-700 dark:text-teal-400 cursor-pointer"
                          >
                            {isAddingSupplier ? "إغلاق" : "+ مورد"}
                          </button>
                        </div>
                      </div>
                      <select
                        value={selectedSupplierId}
                        onChange={(e) => {
                          const val = e.target.value;
                          setSelectedSupplierId(val);
                          if (val) {
                            setSelectedCustomerId("");
                            setSelectedEmployeeId("");
                            setIsCustodyDisbursement(false);
                            const sup = suppliers.find((s) => s.id === val);
                            if (sup) {
                              setFormBeneficiary(sup.name_ar);
                              setFormBeneficiaryPhone(
                                sup.phone && sup.phone !== "—" ? sup.phone : "",
                              );
                            }
                          }
                        }}
                        className="w-full h-9 px-2 bg-background border border-input rounded-xl text-xs font-bold text-foreground"
                      >
                        <option value="">-- اختر المورد --</option>
                        {suppliers.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name_ar} (#{s.account_code || "24010"})
                          </option>
                        ))}
                      </select>
                      {isAddingSupplier && (
                        <div className="space-y-1.5 pt-1 p-2 rounded-xl border border-border bg-muted/30">
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={newSupplierName}
                              onChange={(e) => setNewSupplierName(e.target.value)}
                              placeholder="اسم المورد..."
                              className="flex-1 h-8 px-2 bg-background border border-input rounded-lg text-xs font-bold"
                            />
                            <button
                              type="button"
                              onClick={handleCreateInlineSupplier}
                              className="btn-uniform-save h-8 px-2.5 rounded-lg text-xs font-black shrink-0 cursor-pointer"
                            >
                              حفظ
                            </button>
                          </div>
                          <PhoneWithCountryCodeInput
                            compact
                            showPreview={false}
                            value={newSupplierPhone}
                            onChange={setNewSupplierPhone}
                          />
                        </div>
                      )}
                    </div>

                    {/* Customer Field */}
                    <div
                      className={
                        formType === "payment"
                          ? "sm:col-span-3 space-y-1"
                          : "sm:col-span-4 space-y-1"
                      }
                    >
                      <div className="flex items-center justify-between gap-1">
                        <label className="text-xs font-black text-foreground flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-teal-600" />
                          <span>العميل</span>
                        </label>
                        <div className="flex items-center gap-1.5">
                          {selectedCustomerObj && (
                            <button
                              type="button"
                              onClick={() => openCustomerStatement(selectedCustomerObj)}
                              className="app-link underline text-[10px] font-black text-indigo-700 dark:text-indigo-400 cursor-pointer"
                            >
                              كشف حساب
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setIsAddingCustomer(!isAddingCustomer)}
                            className="app-link underline text-[11px] font-black text-teal-700 dark:text-teal-400 cursor-pointer"
                          >
                            {isAddingCustomer ? "إغلاق" : "+ عميل"}
                          </button>
                        </div>
                      </div>
                      <select
                        value={selectedCustomerId}
                        onChange={(e) => {
                          const val = e.target.value;
                          setSelectedCustomerId(val);
                          if (val) {
                            setSelectedSupplierId("");
                            setSelectedEmployeeId("");
                            setIsCustodyDisbursement(false);
                            const cust = customers.find((c) => c.id === val);
                            if (cust) {
                              setFormBeneficiary(cust.name_ar);
                              setFormBeneficiaryPhone(
                                cust.phone && cust.phone !== "—" ? cust.phone : "",
                              );
                            }
                          }
                        }}
                        className="w-full h-9 px-2 bg-background border border-input rounded-xl text-xs font-bold text-foreground"
                      >
                        <option value="">-- اختر العميل --</option>
                        {customers.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name_ar} (#{c.account_code || "13020"})
                          </option>
                        ))}
                      </select>
                      {isAddingCustomer && (
                        <div className="space-y-1.5 pt-1 p-2 rounded-xl border border-border bg-muted/30">
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={newCustomerName}
                              onChange={(e) => setNewCustomerName(e.target.value)}
                              placeholder="اسم العميل..."
                              className="flex-1 h-8 px-2 bg-background border border-input rounded-lg text-xs font-bold"
                            />
                            <button
                              type="button"
                              onClick={handleCreateInlineCustomer}
                              className="btn-uniform-save h-8 px-2.5 rounded-lg text-xs font-black shrink-0 cursor-pointer"
                            >
                              حفظ
                            </button>
                          </div>
                          <PhoneWithCountryCodeInput
                            compact
                            showPreview={false}
                            value={newCustomerPhone}
                            onChange={setNewCustomerPhone}
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Compact Restaurant Purchase Items Section (Only when category is Goods Purchase & split lines disabled) */}
                  {isGoodsInventoryPurchaseActive && (
                    <div className="bg-orange-500/[0.04] border border-orange-500/30 rounded-xl p-2 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-1 min-w-[220px]">
                          <Package className="w-4 h-4 text-orange-600 shrink-0" />
                          <select
                            value={selectedInventoryIdToAdd}
                            onChange={(e) => handleAddInventoryItemLine(e.target.value)}
                            className="flex-1 h-8 px-2 bg-background border border-orange-500/30 rounded-lg text-xs font-bold"
                          >
                            <option value="">-- إضافة صنف مخزني للفاتورة --</option>
                            {inventoryItems.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.name_ar} ({item.unit}) — الرصيد: {item.quantity}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => setIsAddingInventoryItem(!isAddingInventoryItem)}
                            className="app-link text-xs font-black text-orange-700 shrink-0"
                          >
                            {isAddingInventoryItem ? "إغلاق" : "+ صنف فوري"}
                          </button>
                          <input
                            ref={invoiceScanInputRef}
                            type="file"
                            accept="image/*,.pdf"
                            className="hidden"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              e.target.value = "";
                              if (!file) return;
                              setIsScanningInvoice(true);
                              try {
                                const { base64, mimeType } = await fileToBase64Payload(file);
                                const parsed = await postAiEndpoint<{
                                  supplier_name?: string;
                                  invoice_number?: string;
                                  items?: Array<{
                                    name_ar: string;
                                    unit: string;
                                    quantity: number;
                                    unit_price: number;
                                  }>;
                                }>("/api/ai/parse-invoice", {
                                  base64,
                                  mimeType,
                                  inventoryNames: inventoryItems.map((i) => i.name_ar),
                                });

                                if (parsed.supplier_name && !selectedSupplierId) {
                                  const normSup = normalizeArabicText(parsed.supplier_name);
                                  const matchedSup = suppliers.find((s) => {
                                    const n = normalizeArabicText(s.name_ar);
                                    return n.includes(normSup) || normSup.includes(n);
                                  });
                                  if (matchedSup) {
                                    setSelectedSupplierId(matchedSup.id);
                                  } else {
                                    setFormBeneficiary(parsed.supplier_name);
                                  }
                                }

                                if (parsed.invoice_number && !formDescription.trim()) {
                                  setFormDescription(`فاتورة مشتريات #${parsed.invoice_number}`);
                                }

                                const currentInv = [...localWarehouseStore.getInventory()];
                                const newLines: VoucherPurchaseItem[] = [];
                                for (const row of parsed.items || []) {
                                  const rawName = String(row.name_ar || "").trim();
                                  if (!rawName) continue;
                                  const qty = Math.max(0.01, Number(row.quantity) || 1);
                                  const unitPrice = Math.max(0, Number(row.unit_price) || 0);
                                  const unit = normalizeUnit(row.unit);
                                  let matched = matchInventoryItemByName(rawName, currentInv);
                                  if (!matched) {
                                    matched = localWarehouseStore.upsertInventoryItem(
                                      {
                                        name_ar: rawName,
                                        unit,
                                        quantity: 0,
                                        min_level: 5,
                                        cost: unitPrice,
                                      },
                                      undefined,
                                      "wh-main-default",
                                    );
                                    inventoryService
                                      .upsertInventoryItem(
                                        {
                                          name_ar: rawName,
                                          unit,
                                          quantity: 0,
                                          min_level: 5,
                                          cost: unitPrice,
                                        },
                                        matched.id,
                                        "wh-main-default",
                                      )
                                      .catch(() => {});
                                    currentInv.push(matched);
                                  }
                                  newLines.push({
                                    inventory_id: matched.id,
                                    name_ar: matched.name_ar,
                                    unit: matched.unit || unit,
                                    quantity: qty,
                                    unit_price: unitPrice,
                                    total: Number((qty * unitPrice).toFixed(2)),
                                  });
                                }

                                if (newLines.length > 0) {
                                  setInventoryItems([...currentInv]);
                                  setPurchaseItems((prev) => [...prev, ...newLines]);
                                  toast.success(`تمت قراءة ${newLines.length} صنف من الفاتورة`);
                                } else {
                                  toast.error("لم يتم العثور على أصناف واضحة في الفاتورة");
                                }
                              } catch (err: any) {
                                toast.error(err?.message || "تعذر قراءة صورة الفاتورة");
                              } finally {
                                setIsScanningInvoice(false);
                              }
                            }}
                          />
                          <button
                            type="button"
                            disabled={isScanningInvoice}
                            onClick={() => invoiceScanInputRef.current?.click()}
                            className="inline-flex items-center gap-1 px-2 h-8 rounded-lg border border-primary/40 bg-primary/10 text-primary text-xs font-black hover:bg-primary/15 shrink-0 cursor-pointer disabled:opacity-60"
                          >
                            {isScanningInvoice ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Camera className="w-3.5 h-3.5" />
                            )}
                            <span>فاتورة بصورة</span>
                          </button>
                          <ScannerTriggerButton
                            compact
                            disabled={isScanningInvoice}
                            documentContextLabel="فاتورة مشتريات"
                            onScannedPages={(pages) => {
                              const existing = parseAttachmentFieldToList(formAttachment);
                              const merged = [...existing, ...pages.map((p) => p.dataUrl)];
                              setFormAttachment(serializeAttachmentListToField(merged));
                              toast.success(`تم إرفاق ${pages.length} ورقة ممسوحة من السكانر للفاتورة`);
                            }}
                          />
                        </div>

                        <div className="flex items-center gap-2 text-xs font-black">
                          <span>
                            الإجمالي:{" "}
                            <b className="font-mono text-orange-700">
                              {purchaseInvoiceTotal.toLocaleString()} {formCurrency}
                            </b>
                          </span>
                        </div>
                      </div>

                      {isAddingInventoryItem && (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={newItemName}
                            onChange={(e) => setNewItemName(e.target.value)}
                            placeholder="اسم الصنف الجديد..."
                            className="flex-1 h-8 px-2 bg-background border border-input rounded-lg text-xs font-bold"
                          />
                          <input
                            type="number"
                            value={newItemCost}
                            onChange={(e) => setNewItemCost(e.target.value)}
                            placeholder="سعر الوحدة"
                            className="w-24 h-8 px-2 bg-background border border-input rounded-lg text-xs font-mono font-bold"
                          />
                          <button
                            type="button"
                            onClick={handleCreateInlineInventoryItem}
                            className="btn-uniform-save h-8 px-3 rounded-lg text-xs font-black"
                          >
                            إضافة
                          </button>
                        </div>
                      )}

                      {purchaseItems.length > 0 && (
                        <div className="bg-background rounded-lg border border-orange-500/20 max-h-20 overflow-y-auto">
                          <table className="w-full text-right text-xs">
                            <thead className="bg-orange-500/10 text-[11px] font-black sticky top-0">
                              <tr>
                                <th className="py-1 px-2">الصنف</th>
                                <th className="py-1 px-2">الكمية</th>
                                <th className="py-1 px-2">السعر</th>
                                <th className="py-1 px-2">الإجمالي</th>
                                <th className="py-1 px-2 text-center">حذف</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                              {purchaseItems.map((row, idx) => (
                                <tr key={`${row.inventory_id}-${idx}`}>
                                  <td className="py-1 px-2 font-bold">
                                    {row.name_ar} ({row.unit})
                                  </td>
                                  <td className="py-1 px-2 w-24">
                                    <input
                                      type="number"
                                      min="0.01"
                                      step="0.01"
                                      value={row.quantity}
                                      onChange={(e) =>
                                        handleUpdatePurchaseItemRow(idx, "quantity", e.target.value)
                                      }
                                      className="w-full h-6 px-1.5 bg-muted/40 border border-input rounded font-mono font-black text-center"
                                    />
                                  </td>
                                  <td className="py-1 px-2 w-24">
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      value={row.unit_price}
                                      onChange={(e) =>
                                        handleUpdatePurchaseItemRow(
                                          idx,
                                          "unit_price",
                                          e.target.value,
                                        )
                                      }
                                      className="w-full h-6 px-1.5 bg-muted/40 border border-input rounded font-mono font-black text-center"
                                    />
                                  </td>
                                  <td className="py-1 px-2 font-mono font-black text-orange-600">
                                    {Number(row.total).toLocaleString()} {formCurrency}
                                  </td>
                                  <td className="py-1 px-2 text-center">
                                    <button
                                      type="button"
                                      onClick={() => handleRemovePurchaseItemRow(idx)}
                                      className="btn-uniform-delete p-1 rounded cursor-pointer"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}

                  {/* ROW 4: البيان | المستلم / المودع | رقم الهاتف + إرسال واتساب */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start">
                    <div className="sm:col-span-5 space-y-1">
                      <label className="text-xs font-black text-foreground block">
                        البيان
                      </label>
                      <input
                        type="text"
                        value={formDescription}
                        onChange={(e) => setFormDescription(e.target.value)}
                        placeholder="اكتب البيان..."
                        className="w-full h-9 px-3 bg-background border border-input rounded-xl text-xs font-bold"
                      />
                    </div>

                    <div className="sm:col-span-3 space-y-1">
                      <label className="text-xs font-black text-foreground block">
                        المستلم / المودع
                      </label>
                      <input
                        type="text"
                        value={formBeneficiary}
                        onChange={(e) => setFormBeneficiary(e.target.value)}
                        placeholder="الاسم..."
                        className="w-full h-9 px-2.5 bg-background border border-input rounded-xl text-xs font-bold"
                      />
                    </div>

                    <div className="sm:col-span-4 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-black text-foreground flex items-center gap-1">
                          <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                          <span>رقم الهاتف (واتساب)</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 text-[11px] font-black text-emerald-700 dark:text-emerald-400 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={autoSendWhatsApp}
                            onChange={(e) => setAutoSendWhatsApp(e.target.checked)}
                            className="h-3.5 w-3.5 rounded accent-emerald-600 cursor-pointer"
                          />
                          <span>إرسال واتساب تلقائي</span>
                        </label>
                      </div>
                      <PhoneWithCountryCodeInput
                        compact
                        showPreview={false}
                        value={formBeneficiaryPhone}
                        onChange={setFormBeneficiaryPhone}
                      />
                    </div>
                  </div>

                  {/* ROW 5: مرفقات ومستندات السند (رفع من الجهاز + مسح تلقائي من السكانر + عرض وتعديل وحفظ وحذف) */}
                  <div className="rounded-xl border border-border bg-muted/20 p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-black text-foreground flex items-center gap-1.5">
                        <Paperclip className="w-3.5 h-3.5 text-teal-700" />
                        <span>
                          مرفقات ومستندات السند ({parseAttachmentFieldToList(formAttachment).length})
                        </span>
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl border border-border bg-background hover:bg-muted text-xs font-black text-foreground cursor-pointer transition-colors">
                          <Upload className="w-3.5 h-3.5 text-primary" />
                          <span>رفع من الجهاز</span>
                          <input
                            type="file"
                            multiple
                            accept="image/*,.pdf"
                            className="hidden"
                            onChange={(e) => {
                              const files = Array.from(e.target.files || []);
                              e.target.value = "";
                              if (files.length === 0) return;
                              Promise.all(
                                files.map(
                                  (f) =>
                                    new Promise<string>((resolve) => {
                                      const r = new FileReader();
                                      r.onload = () =>
                                        resolve(typeof r.result === "string" ? r.result : "");
                                      r.onerror = () => resolve("");
                                      r.readAsDataURL(f);
                                    }),
                                ),
                              ).then((urls) => {
                                const valid = urls.filter(Boolean);
                                if (valid.length === 0) return;
                                const existing = parseAttachmentFieldToList(formAttachment);
                                setFormAttachment(
                                  serializeAttachmentListToField([...existing, ...valid]),
                                );
                                toast.success(`تم إرفاق ${valid.length} مستند للسند`);
                              });
                            }}
                          />
                        </label>
                        <ScannerTriggerButton
                          compact
                          documentContextLabel={formType === "receipt" ? "سند قبض" : "سند صرف"}
                          onScannedPages={(pages) => {
                            const existing = parseAttachmentFieldToList(formAttachment);
                            const merged = [...existing, ...pages.map((p) => p.dataUrl)];
                            setFormAttachment(serializeAttachmentListToField(merged));
                            toast.success(`تمت إضافة ${pages.length} ورقة ممسوحة من السكانر`);
                          }}
                        />
                      </div>
                    </div>

                    <ScannedDocumentsStrip
                      compact
                      documentContextLabel={formType === "receipt" ? "سند قبض" : "سند صرف"}
                      items={parseAttachmentFieldToList(formAttachment).map((url, idx) => ({
                        id: `vatt-${idx}`,
                        name: `مستند-سند-${idx + 1}.png`,
                        dataUrl: url,
                      }))}
                      onChangeItems={(nextItems) =>
                        setFormAttachment(
                          serializeAttachmentListToField(nextItems.map((i) => i.dataUrl)),
                        )
                      }
                    />
                  </div>
                </div>

                {/* =========================================================== */}
                {/* THE 3 BOTTOM ACTIONS: إلغاء | حفظ كمسودة | حفظ وطباعة       */}
                {/* =========================================================== */}
                {mode === "operations" && (
                <div className="pt-2 flex flex-wrap items-center justify-between gap-2.5">
                  <button
                    type="button"
                    onClick={handleRequestCancel}
                    className="btn-uniform-close px-5 py-2.5 rounded-xl font-black text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>إلغاء</span>
                  </button>

                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={handleRequestSaveDraft}
                      className="btn-uniform-draft px-5 py-2.5 rounded-xl font-black text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <FileText className="w-4 h-4" />
                      <span>حفظ كمسودة</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleRequestPost}
                      className="btn-uniform-save px-6 py-2.5 rounded-xl font-black text-xs sm:text-sm flex items-center gap-1.5 shadow-md transition-all cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>حفظ وطباعة</span>
                    </button>
                  </div>
                </div>
                )}
              </div>
            )}

            {/* =============================================================== */}
            {/* STEP 4: PRINTABLE VOUCHER VIEW AFTER SAVE & POST                */}
            {/* =============================================================== */}
            {wizardStep === "print_preview" && printedVoucherAfterPost && (
              <div className="p-5 sm:p-6 space-y-4">
                <div className="rounded-2xl border-2 border-teal-600/30 bg-teal-500/[0.04] p-4 sm:p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-10 h-10 rounded-xl bg-teal-700 text-white flex items-center justify-center">
                        <CheckCircle2 className="w-5 h-5" />
                      </div>
                      <div>
                        <h4 className="text-base font-black text-foreground">
                          {printedVoucherAfterPost.type === "receipt"
                            ? "سند قبض معتمد ومرحّل"
                            : "سند صرف معتمد ومرحّل"}{" "}
                          #{getDisplayVoucherReference(printedVoucherAfterPost)}
                        </h4>
                        <span className="text-xs font-bold text-muted-foreground">
                          {new Date(printedVoucherAfterPost.created_at).toLocaleString("ar-EG")}
                        </span>
                      </div>
                    </div>

                    <div className="text-left">
                      <span className="text-lg font-black font-mono px-3.5 py-1.5 rounded-xl bg-card border border-border inline-block">
                        {Number(printedVoucherAfterPost.amount).toLocaleString()}{" "}
                        {printedVoucherAfterPost.currency}
                      </span>
                      {Number(printedVoucherAfterPost.remaining_credit || 0) > 0 && (
                        <div className="text-xs font-black text-amber-700 mt-1">
                          + متبقي آجل:{" "}
                          {Number(printedVoucherAfterPost.remaining_credit).toLocaleString()}{" "}
                          {printedVoucherAfterPost.currency}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="bg-card p-3 rounded-xl border border-border">
                      <span className="text-muted-foreground block">الجهة / القسم</span>
                      <strong className="font-black text-foreground">
                        {getVoucherDepartmentPreset(printedVoucherAfterPost).entityTitle}
                      </strong>
                    </div>
                    <div className="bg-card p-3 rounded-xl border border-border">
                      <span className="text-muted-foreground block">البند</span>
                      <strong className="font-black text-foreground">
                        {printedVoucherAfterPost.category}
                      </strong>
                    </div>
                    <div className="bg-card p-3 rounded-xl border border-border">
                      <span className="text-muted-foreground block">الخزينة</span>
                      <strong className="font-black text-foreground">
                        {getTreasuryName(printedVoucherAfterPost.treasury_id)}
                      </strong>
                    </div>
                    <div className="bg-card p-3 rounded-xl border border-border">
                      <span className="text-muted-foreground block">رقم القيد</span>
                      <strong className="font-mono font-black text-indigo-600">
                        {printedVoucherAfterPost.journal_reference || "مرحّل"}
                      </strong>
                    </div>
                  </div>

                  <div className="bg-card p-3 rounded-xl border border-border text-xs flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-muted-foreground">البيان: </span>
                      <strong className="text-foreground">
                        {extractManualVoucherStatement(printedVoucherAfterPost.description) || "—"}
                      </strong>
                    </div>
                    {(printedVoucherAfterPost.supplier_name ||
                      printedVoucherAfterPost.customer_name ||
                      printedVoucherAfterPost.beneficiary) && (
                      <div>
                        <span className="text-muted-foreground">الطرف المقابل: </span>
                        <strong className="text-foreground">
                          {printedVoucherAfterPost.supplier_name ||
                            printedVoucherAfterPost.customer_name ||
                            printedVoucherAfterPost.beneficiary}
                        </strong>
                      </div>
                    )}
                  </div>

                  {hasAnyDenominations(printedVoucherAfterPost.cash_denominations) && (
                    <div className="bg-card p-3 rounded-xl border border-indigo-200 dark:border-indigo-800 text-xs flex flex-wrap items-center justify-between gap-2">
                      <span className="font-black text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
                        <Banknote className="w-4 h-4" />
                        <span>
                          {printedVoucherAfterPost.type === "receipt"
                            ? "فئات النقدية المستلمة:"
                            : "فئات النقدية المنصرفة:"}
                        </span>
                      </span>
                      <span className="font-mono font-bold text-foreground">
                        {formatDenominationsSummaryAr(printedVoucherAfterPost.cash_denominations)}
                      </span>
                    </div>
                  )}

                  {Array.isArray(printedVoucherAfterPost.split_lines) &&
                    printedVoucherAfterPost.split_lines.length > 0 && (
                      <div className="bg-card p-3 rounded-xl border border-border text-xs space-y-2">
                        <div className="font-black text-foreground">
                          تفاصيل البنود الموزعة ({printedVoucherAfterPost.split_lines.length}):
                        </div>
                        <div className="divide-y divide-border">
                          {printedVoucherAfterPost.split_lines.map((line, i) => (
                            <div
                              key={line.id || i}
                              className="py-1.5 flex items-center justify-between gap-2"
                            >
                              <div className="font-bold text-foreground">
                                {i + 1}. {line.category}
                                {line.description ? ` — ${line.description}` : ""}
                              </div>
                              <div className="font-mono font-black text-indigo-600">
                                {Number(line.amount || 0).toLocaleString()}{" "}
                                {printedVoucherAfterPost.currency}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      resetWizardToStart();
                      if (mode !== "operations") setIsAddModalOpen(false);
                    }}
                    className="btn-uniform-close px-5 py-2.5 rounded-xl font-black text-xs cursor-pointer"
                  >
                    إصدار سند جديد (العودة للبداية)
                  </button>

                  <div className="flex flex-wrap items-center gap-2">
                    {normalizeWhatsAppPhone(printedVoucherAfterPost.beneficiary_phone) && (
                      <button
                        type="button"
                        onClick={() => {
                          const waPhone = normalizeWhatsAppPhone(
                            printedVoucherAfterPost.beneficiary_phone,
                          );
                          if (!waPhone) return;
                          const deptPreset = getVoucherDepartmentPreset(printedVoucherAfterPost);
                          const voucherLang =
                            printedVoucherAfterPost.issued_lang || translator.getLanguage();
                          const matchedEmp = printedVoucherAfterPost.employee_id
                            ? employees.find((e) => e.id === printedVoucherAfterPost.employee_id)
                            : undefined;
                          const msg = buildVoucherWhatsAppMessage({
                            voucherType:
                              printedVoucherAfterPost.type === "receipt" ? "receipt" : "payment",
                            language: voucherLang,
                            referenceNumber: getDisplayVoucherReference(printedVoucherAfterPost),
                            entityTitle: deptPreset.entityTitle,
                            entityTitleEn: deptPreset.entityTitleEn,
                            partyName:
                              printedVoucherAfterPost.supplier_name ||
                              printedVoucherAfterPost.customer_name ||
                              (voucherLang === "en" && matchedEmp?.name_en
                                ? matchedEmp.name_en
                                : printedVoucherAfterPost.employee_name) ||
                              printedVoucherAfterPost.beneficiary ||
                              "",
                            amount: Number(
                              printedVoucherAfterPost.paid_amount ?? printedVoucherAfterPost.amount,
                            ),
                            currency: printedVoucherAfterPost.currency,
                            invoiceTotal: Number(printedVoucherAfterPost.invoice_total ?? 0),
                            remainingCredit: Number(printedVoucherAfterPost.remaining_credit ?? 0),
                            description:
                              printedVoucherAfterPost.notes?.trim() ||
                              printedVoucherAfterPost.description,
                            date: printedVoucherAfterPost.created_at,
                          });
                          openWhatsAppConversation(waPhone, msg);
                        }}
                        className="px-4 py-2.5 rounded-xl font-black text-xs bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 shadow-sm cursor-pointer"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>إرسال السند عبر واتساب</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handlePrintSingleVoucher(printedVoucherAfterPost)}
                      className="btn-uniform-print px-4 py-2.5 rounded-xl font-black text-xs sm:text-sm flex items-center gap-2 shadow-md cursor-pointer"
                    >
                      <Printer className="w-4 h-4" />
                      <span>طباعة مرة أخرى</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        resetWizardToStart();
                        if (mode !== "operations") setIsAddModalOpen(false);
                      }}
                      className="btn-uniform-save px-6 py-2.5 rounded-xl font-black text-xs sm:text-sm flex items-center gap-2 shadow-md cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>إصدار سند جديد</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
            </div>
            {mode !== "operations" && wizardStep === "entry_form" && (
              <div className="shrink-0 z-30 border-t border-border bg-card/95 backdrop-blur px-3 sm:px-5 py-3 shadow-[0_-8px_24px_rgba(15,23,42,0.12)]">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <button
                    type="button"
                    onClick={handleRequestCancel}
                    className="btn-uniform-close px-5 py-2.5 rounded-xl font-black text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>{editingVoucher ? "إلغاء التعديل" : "إلغاء"}</span>
                  </button>

                  <div className="flex items-center gap-2.5">
                    {!editingVoucher && (
                      <button
                        type="button"
                        onClick={handleRequestSaveDraft}
                        className="btn-uniform-draft px-5 py-2.5 rounded-xl font-black text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <FileText className="w-4 h-4" />
                        <span>حفظ كمسودة</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleRequestPost}
                      className="btn-uniform-save px-6 py-2.5 rounded-xl font-black text-xs sm:text-sm flex items-center gap-1.5 shadow-md transition-all cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{editingVoucher ? "حفظ التعديلات وترحيل السند" : "حفظ وطباعة"}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {isExitConfirmOpen && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm z-[70] flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="voucher-exit-title" className="w-full max-w-md rounded-2xl border border-border bg-card p-5 shadow-2xl space-y-4">
            <div className="flex items-center gap-2 border-b border-border pb-3">
              <AlertCircle className="h-5 w-5 text-amber-600" />
              <h3 id="voucher-exit-title" className="font-black text-base text-foreground">لم يتم حفظ بيانات السند بعد</h3>
            </div>
            <p className="text-sm leading-7 text-muted-foreground">هل تريد الخروج من السند الحالي؟ يمكنك حفظه كمسودة للمتابعة لاحقاً، أو تجاهل البيانات والخروج.</p>
            <div className="grid gap-2">
              <button type="button" onClick={handleSaveDraftAndExit} className="btn-uniform-draft w-full rounded-xl px-4 py-3 text-sm font-black cursor-pointer">حفظ كمسودة والخروج</button>
              <button type="button" onClick={handleDiscardVoucherAndExit} className="btn-uniform-close w-full rounded-xl px-4 py-3 text-sm font-black cursor-pointer">تجاهل السند والخروج</button>
              <button type="button" onClick={() => { setIsExitConfirmOpen(false); setPendingExitHref(null); }} className="w-full rounded-xl border border-border bg-background px-4 py-3 text-sm font-black text-foreground cursor-pointer">إلغاء والعودة للسند</button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* CONFIRMATION DIALOG FOR EXPLICIT DRAFT SAVE ACTION                   */}
      {/* ===================================================================== */}
      {confirmAction && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-card rounded-2xl shadow-2xl border border-border w-full max-w-md overflow-hidden p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2">
                {confirmAction === "cancel" ? (
                  <AlertCircle className="w-5 h-5 text-slate-600" />
                ) : confirmAction === "draft" ? (
                  <FileText className="w-5 h-5 text-amber-600" />
                ) : (
                  <CheckCircle2 className="w-5 h-5 text-teal-600" />
                )}
                <h3 className="text-sm sm:text-base font-black text-foreground">
                  {confirmAction === "cancel"
                    ? "تأكيد إلغاء إدخال السند"
                    : confirmAction === "draft"
                      ? "تأكيد حفظ السند كمسودة"
                      : `تأكيد حفظ وترحيل ${formType === "receipt" ? "سند القبض" : "سند الصرف"}`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="btn-uniform-close w-7 h-7 rounded-lg flex items-center justify-center text-xs font-black cursor-pointer"
              >
                ✕
              </button>
            </div>

            {confirmAction === "cancel" ? (
              <p className="text-xs font-bold text-muted-foreground">
                هل تريد إلغاء البيانات المدخلة والعودة إلى بداية اختيار نوع السند؟
              </p>
            ) : (
              <div className="bg-muted/40 rounded-xl p-3.5 border border-border space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground font-bold">الجهة والنوع:</span>
                  <span className="font-black text-foreground">
                    {DEPARTMENT_PRESETS[formDepartment].entityTitle} —{" "}
                    {formType === "receipt" ? "سند قبض" : "سند صرف"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground font-bold">البند والحساب:</span>
                  <span className="font-black text-foreground">
                    {formCategory} (#{formAccountCode})
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground font-bold">
                    {formType === "payment" ? "المبلغ المدفوع الآن:" : "المبلغ المقبوض الآن:"}
                  </span>
                  <span className="font-mono font-black text-sm text-teal-700 dark:text-teal-400">
                    {Number(computedPaidAmount || 0).toLocaleString()} {formCurrency}
                  </span>
                </div>
                {computedRemainingCredit > 0 && (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground font-bold">إجمالي الفاتورة:</span>
                      <span className="font-mono font-black text-foreground">
                        {Number(computedInvoiceTotal).toLocaleString()} {formCurrency}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-900 dark:text-amber-200 font-black text-xs leading-relaxed">
                      تأكيد المعاملة الآجلة: هل المبلغ الباقي (
                      {computedRemainingCredit.toLocaleString()} {formCurrency}) سيكون{" "}
                      {formType === "payment" ? "شراء آجل" : "بيع آجل"} ينضم لحساب{" "}
                      {selectedSupplierObj
                        ? `المورد (${selectedSupplierObj.name_ar} - حساب #${selectedSupplierObj.account_code})`
                        : `العميل (${selectedCustomerObj?.name_ar} - حساب #${selectedCustomerObj?.account_code})`}
                      ؟
                    </div>
                  </>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground font-bold">الخزينة:</span>
                  <span className="font-black text-foreground">
                    {getTreasuryName(formTreasuryId)}
                  </span>
                </div>
                {(selectedSupplierObj ||
                  selectedCustomerObj ||
                  selectedEmployeeObj ||
                  formBeneficiary.trim()) && (
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground font-bold">الطرف المقابل:</span>
                    <span className="font-black text-foreground">
                      {selectedSupplierObj?.name_ar ||
                        selectedCustomerObj?.name_ar ||
                        selectedEmployeeObj?.name ||
                        formBeneficiary}
                    </span>
                  </div>
                )}
                {hasAnyDenominations(formDenominations) && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground font-bold">
                      {formType === "receipt" ? "الفئات المستلمة:" : "الفئات المنصرفة:"}
                    </span>
                    <span className="font-mono font-black text-indigo-700 dark:text-indigo-300 text-[11px]">
                      {formatDenominationsSummaryAr(formDenominations)}
                    </span>
                  </div>
                )}
                {confirmAction === "post" && resolvedVoucherWhatsAppPhone && (
                  <label className="flex items-center justify-between gap-2 pt-1.5 border-t border-border cursor-pointer">
                    <span className="flex items-center gap-1.5 font-black text-emerald-700 dark:text-emerald-400">
                      <input
                        type="checkbox"
                        checked={autoSendWhatsApp}
                        onChange={(e) => setAutoSendWhatsApp(e.target.checked)}
                        className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                      />
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>إرسال رسالة واتساب تلقائياً</span>
                    </span>
                    <span dir="ltr" className="font-mono text-[11px] font-bold text-foreground">
                      {resolvedVoucherWhatsAppPhone}
                    </span>
                  </label>
                )}
                {confirmAction === "post" && isExceedingTreasuryBalance && (
                  <div className="p-2 rounded-lg bg-red-500/10 border border-red-500/30 text-red-700 dark:text-red-300 font-black text-[11px]">
                    تنبيه: مبلغ الصرف النقدي أكبر من الرصيد الحالي في الخزينة المختارة.
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="btn-uniform-close px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
              >
                تراجع
              </button>

              {confirmAction === "cancel" && (
                <button
                  type="button"
                  onClick={handleExecuteCancel}
                  className="btn-uniform-close px-5 py-2 rounded-xl text-xs font-black cursor-pointer"
                >
                  تأكيد الإلغاء
                </button>
              )}

              {confirmAction === "draft" && (
                <button
                  type="button"
                  onClick={handleExecuteSaveDraft}
                  className="btn-uniform-draft px-5 py-2 rounded-xl text-xs font-black cursor-pointer"
                >
                  تأكيد حفظ المسودة
                </button>
              )}

              {confirmAction === "post" && (
                <button
                  type="button"
                  onClick={() => handleSaveDocument(true)}
                  className="btn-uniform-save px-5 py-2 rounded-xl text-xs font-black cursor-pointer"
                >
                  تأكيد الحفظ والترحيل
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUPPLIER / CUSTOMER ACCOUNT STATEMENT MODAL (كشف حساب المورد / العميل) */}
      {/* ===================================================================== */}
      {statementTarget && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-card rounded-3xl shadow-2xl border border-border w-full max-w-4xl overflow-hidden flex flex-col max-h-[88vh]">
            <div className="px-6 py-4 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center">
                  {statementTarget.kind === "supplier" ? (
                    <Truck className="w-5 h-5 text-orange-400" />
                  ) : (
                    <Users className="w-5 h-5 text-teal-400" />
                  )}
                </div>
                <div>
                  <h3 className="text-base font-black">
                    كشف حساب {statementTarget.kind === "supplier" ? "المورد" : "العميل"}:{" "}
                    {statementTarget.name_ar}
                  </h3>
                  <p className="text-xs text-slate-300 font-mono">
                    رقم الحساب المحاسبي (المستوى 4): #{statementTarget.account_code}
                    {statementTarget.phone ? ` | الهاتف: ${statementTarget.phone}` : ""}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setStatementTarget(null)}
                className="btn-uniform-close px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer"
              >
                إغلاق ✕
              </button>
            </div>

            {(() => {
              const targetCode = statementTarget.account_code;
              const isSup = statementTarget.kind === "supplier";
              const openingBal = Number(statementTarget.opening_balance || 0);

              // Gather all journal lines that hit targetCode OR vouchers linked to this supplier/customer
              const statementRows: Array<{
                date: string;
                ref: string;
                description: string;
                debit: number;
                credit: number;
                currency: string;
              }> = [];

              if (openingBal !== 0) {
                statementRows.push({
                  date: "رصيد افتتاحي",
                  ref: "OPEN-BAL",
                  description: "الرصيد الافتتاحي المسجل للحساب",
                  debit: !isSup && openingBal > 0 ? openingBal : isSup && openingBal < 0 ? Math.abs(openingBal) : 0,
                  credit: isSup && openingBal > 0 ? openingBal : !isSup && openingBal < 0 ? Math.abs(openingBal) : 0,
                  currency: formCurrency || "EGP",
                });
              }

              const sortedEntries = [...journalEntries].sort((a, b) =>
                String(a.date || "").localeCompare(String(b.date || "")),
              );

              sortedEntries.forEach((je) => {
                (je.lines || []).forEach((line: any) => {
                  if (String(line.account_code) === String(targetCode)) {
                    statementRows.push({
                      date: je.date || "",
                      ref: je.reference || je.id,
                      description: line.description || je.description || "",
                      debit: Number(line.debit || 0),
                      credit: Number(line.credit || 0),
                      currency: line.currency || je.currency || "EGP",
                    });
                  }
                });
              });

              // Also include any direct vouchers linked by supplier_id/customer_id that didn't hit targetCode directly (e.g., 100% cash purchase where user still wants to see invoice in supplier history)
              vouchers
                .filter(
                  (v) =>
                    !v.deleted &&
                    !v.reverted &&
                    ((isSup &&
                      (v.supplier_id === statementTarget.id ||
                        v.supplier_name === statementTarget.name_ar)) ||
                      (!isSup &&
                        (v.customer_id === statementTarget.id ||
                          v.customer_name === statementTarget.name_ar))),
                )
                .forEach((v) => {
                  const alreadyInJe = statementRows.some(
                    (r) => r.ref === v.journal_reference || r.ref === getDisplayVoucherReference(v),
                  );
                  if (!alreadyInJe) {
                    const invTotal = Number(v.invoice_total ?? v.amount ?? 0);
                    const paidNow = Number(v.amount ?? 0);
                    statementRows.push({
                      date: v.created_at.slice(0, 10),
                      ref: getDisplayVoucherReference(v) || v.id.substring(0, 8),
                      description: extractManualVoucherStatement(v.description) || v.notes || "—",
                      debit: isSup ? paidNow : invTotal,
                      credit: isSup ? invTotal : paidNow,
                      currency: v.currency || "EGP",
                    });
                  }
                });

              // Build the running balance in true chronological order first.
              // The resulting history is then displayed newest-first for consistency
              // with the live voucher and treasury movement lists.
              statementRows.sort((a, b) => {
                const timeA = Date.parse(String(a.date || "")) || 0;
                const timeB = Date.parse(String(b.date || "")) || 0;
                if (timeA !== timeB) return timeA - timeB;
                return String(a.ref || "").localeCompare(String(b.ref || ""));
              });

              let runningBal = 0;
              let totalDebit = 0;
              let totalCredit = 0;

              const enrichedRows = statementRows.map((r) => {
                totalDebit += r.debit;
                totalCredit += r.credit;
                // For Supplier (Liability): Credit increases balance owed to supplier, Debit decreases it
                // For Customer (Asset): Debit increases balance owed by customer, Credit decreases it
                runningBal += isSup ? r.credit - r.debit : r.debit - r.credit;
                return {
                  ...r,
                  runningBalance: Number(runningBal.toFixed(2)),
                };
              });
              const newestFirstEnrichedRows = [...enrichedRows].reverse();

              const handlePrintStatement = () => {
                printProfessionalReport({
                  title: `كشف حساب تفصيلي — ${isSup ? "المورد" : "العميل"}: ${statementTarget.name_ar}`,
                  subtitle: `رقم الحساب: #${statementTarget.account_code} | تاريخ الكشف: ${new Date().toLocaleString("ar-EG")}`,
                  summaryCards: [
                    { label: "إجمالي المدين (Debit)", value: totalDebit.toLocaleString() },
                    { label: "إجمالي الدائن (Credit)", value: totalCredit.toLocaleString() },
                    {
                      label: isSup ? "صافي المستحق للمورد" : "صافي المستحق على العميل",
                      value: runningBal.toLocaleString(),
                    },
                  ],
                  columns: [
                    "#",
                    "التاريخ",
                    "رقم المرجع / القيد",
                    "البيان التفصيلي",
                    "مدين (Debit)",
                    "دائن (Credit)",
                    "الرصيد التراكمي",
                    "العملة",
                  ],
                  rows: newestFirstEnrichedRows.map((r, i) => [
                    String(i + 1),
                    r.date,
                    r.ref,
                    r.description,
                    r.debit.toLocaleString(),
                    r.credit.toLocaleString(),
                    r.runningBalance.toLocaleString(),
                    r.currency,
                  ]),
                });
              };

              const handleExportStatementExcel = () => {
                exportRowsToExcelCsv(
                  `كشف_حساب_${statementTarget.name_ar}_${statementTarget.account_code}.csv`,
                  [
                    "التاريخ",
                    "رقم المرجع / القيد",
                    "البيان التفصيلي",
                    "مدين (Debit)",
                    "دائن (Credit)",
                    "الرصيد التراكمي",
                    "العملة",
                  ],
                  newestFirstEnrichedRows.map((r) => [
                    r.date,
                    r.ref,
                    r.description,
                    String(r.debit),
                    String(r.credit),
                    String(r.runningBalance),
                    r.currency,
                  ]),
                );
                toast.success("تم تصدير كشف الحساب إلى ملف إكسيل بنجاح");
              };

              return (
                <>
                  <div className="p-5 space-y-4 overflow-y-auto flex-1">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="bg-muted/40 p-3.5 rounded-2xl border border-border">
                        <span className="text-xs font-bold text-muted-foreground block">
                          إجمالي المدين (Debit)
                        </span>
                        <strong className="text-lg font-black font-mono text-emerald-600">
                          {totalDebit.toLocaleString()}
                        </strong>
                      </div>
                      <div className="bg-muted/40 p-3.5 rounded-2xl border border-border">
                        <span className="text-xs font-bold text-muted-foreground block">
                          إجمالي الدائن (Credit)
                        </span>
                        <strong className="text-lg font-black font-mono text-amber-600">
                          {totalCredit.toLocaleString()}
                        </strong>
                      </div>
                      <div className="bg-indigo-500/10 p-3.5 rounded-2xl border border-indigo-500/30">
                        <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300 block">
                          {isSup ? "صافي الرصيد المستحق للمورد" : "صافي الرصيد المستحق على العميل"}
                        </span>
                        <strong className="text-lg font-black font-mono text-indigo-700 dark:text-indigo-300">
                          {runningBal.toLocaleString()}
                        </strong>
                      </div>
                    </div>

                    <div className="border border-border rounded-2xl overflow-hidden">
                      <table className="w-full text-right text-xs">
                        <thead className="bg-slate-900 text-white font-black">
                          <tr>
                            <th className="py-2.5 px-3">التاريخ</th>
                            <th className="py-2.5 px-3">المرجع / القيد</th>
                            <th className="py-2.5 px-3">البيان التفصيلي</th>
                            <th className="py-2.5 px-3">مدين (Debit)</th>
                            <th className="py-2.5 px-3">دائن (Credit)</th>
                            <th className="py-2.5 px-3">الرصيد التراكمي</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {enrichedRows.length === 0 ? (
                            <tr>
                              <td
                                colSpan={6}
                                className="py-8 text-center text-muted-foreground font-bold"
                              >
                                لا توجد حركات مسجلة على هذا الحساب حتى الآن
                              </td>
                            </tr>
                          ) : (
                            newestFirstEnrichedRows.map((row, idx) => (
                              <tr key={idx} className="hover:bg-muted/40">
                                <td className="py-2 px-3 font-mono font-bold">{row.date}</td>
                                <td className="py-2 px-3 font-mono font-black text-indigo-600">
                                  {row.ref}
                                </td>
                                <td className="py-2 px-3 font-bold text-foreground">
                                  {row.description}
                                </td>
                                <td className="py-2 px-3 font-mono font-black text-emerald-600">
                                  {row.debit > 0 ? `${row.debit.toLocaleString()} ${row.currency}` : "—"}
                                </td>
                                <td className="py-2 px-3 font-mono font-black text-amber-600">
                                  {row.credit > 0
                                    ? `${row.credit.toLocaleString()} ${row.currency}`
                                    : "—"}
                                </td>
                                <td className="py-2 px-3 font-mono font-black text-foreground">
                                  {row.runningBalance.toLocaleString()} {row.currency}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="px-6 py-3.5 bg-muted/40 border-t border-border flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setStatementTarget(null)}
                      className="btn-uniform-close px-5 py-2 rounded-xl text-xs font-black cursor-pointer"
                    >
                      إغلاق
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleExportStatementExcel}
                        className="btn-uniform-excel px-4 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
                      >
                        <FileSpreadsheet className="w-4 h-4" />
                        <span>طباعة إكسيل (Excel)</span>
                      </button>
                      <button
                        type="button"
                        onClick={handlePrintStatement}
                        className="btn-uniform-print px-4 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
                      >
                        <Printer className="w-4 h-4" />
                        <span>طباعة كشف الحساب</span>
                      </button>
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* JOURNAL ENTRY VIEWER MODAL */}
      {selectedVoucherForJournal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <BookOpen className="w-5 h-5 text-indigo-400" />
                <div>
                  <h3 className="text-base font-black">
                    تفاصيل القيد المحاسبي للسند #
                    {getDisplayVoucherReference(selectedVoucherForJournal) ||
                      selectedVoucherForJournal.id.substring(4, 10).toUpperCase()}
                  </h3>
                  <p className="text-xs text-slate-400">
                    رقم القيد: {selectedVoucherForJournal.journal_reference || "قيد تلقائي"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedVoucherForJournal(null)}
                className="btn-uniform-close w-8 h-8 rounded-full flex items-center justify-center font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-6 space-y-4">
              {(() => {
                const je = getLinkedJournalEntry(selectedVoucherForJournal);
                if (!je) {
                  return (
                    <div className="p-6 bg-amber-50 border border-amber-200 rounded-2xl text-amber-800 text-sm font-bold flex items-center gap-3">
                      <AlertCircle className="w-5 h-5 shrink-0" />
                      لم يتم العثور على تفاصيل القيد المرتبط في الذاكرة الحالية.
                    </div>
                  );
                }
                return (
                  <>
                    <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 flex flex-wrap justify-between gap-2 text-xs">
                      <div>
                        <span className="text-slate-500 font-bold">رقم القيد: </span>
                        <span className="font-mono font-black text-indigo-700">{je.reference}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 font-bold">التاريخ: </span>
                        <span className="font-bold text-slate-800">{je.date}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 font-bold">العملة: </span>
                        <span className="font-mono font-black text-slate-800">{je.currency}</span>
                      </div>
                    </div>

                    <div className="text-xs font-bold text-slate-700 bg-slate-50 p-3 rounded-xl border border-slate-200">
                      {je.description}
                    </div>

                    <div className="border border-slate-200 rounded-xl overflow-hidden">
                      <table className="w-full text-right text-xs">
                        <thead className="bg-slate-100 text-slate-700 font-black">
                          <tr>
                            <th className="py-2.5 px-3">كود واسم الحساب</th>
                            <th className="py-2.5 px-3">مدين (Debit)</th>
                            <th className="py-2.5 px-3">دائن (Credit)</th>
                            <th className="py-2.5 px-3">مركز التكلفة</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {(je.lines || []).map((line: any, idx: number) => (
                            <tr key={idx}>
                              <td className="py-2.5 px-3 font-bold text-slate-800">
                                {getAccountName(line.account_code)}
                              </td>
                              <td className="py-2.5 px-3 font-mono font-black text-emerald-700">
                                {Number(line.debit || 0) > 0
                                  ? `${Number(line.debit).toLocaleString()} ${line.currency || je.currency}`
                                  : "—"}
                              </td>
                              <td className="py-2.5 px-3 font-mono font-black text-rose-700">
                                {Number(line.credit || 0) > 0
                                  ? `${Number(line.credit).toLocaleString()} ${line.currency || je.currency}`
                                  : "—"}
                              </td>
                              <td className="py-2.5 px-3 text-slate-600 font-bold">
                                {line.cost_center || selectedVoucherForJournal.cost_center || "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                );
              })()}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => handlePrintSingleVoucher(selectedVoucherForJournal)}
                  className="btn-uniform-print px-4 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  طباعة السند
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedVoucherForJournal(null)}
                  className="btn-uniform-close px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                >
                  إغلاق
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* AUDIT HISTORY MODAL */}
      {selectedVoucherForAudit && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden">
            <div className="px-6 py-4 bg-purple-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <History className="w-5 h-5 text-purple-300" />
                <div>
                  <h3 className="text-base font-black">
                    سجل المراجعة والتدقيق التاريخي للسند #
                    {getDisplayVoucherReference(selectedVoucherForAudit) ||
                      selectedVoucherForAudit.id.substring(4, 10).toUpperCase()}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedVoucherForAudit(null)}
                className="btn-uniform-close w-8 h-8 rounded-full flex items-center justify-center font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-6 space-y-3 max-h-[70vh] overflow-y-auto">
              {Array.isArray(selectedVoucherForAudit.audit_history) &&
              selectedVoucherForAudit.audit_history.length > 0 ? (
                selectedVoucherForAudit.audit_history.map((entry, idx) => (
                  <div
                    key={entry.id || idx}
                    className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50 space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span
                        className={`px-2.5 py-0.5 rounded-lg font-black ${
                          entry.action === "created"
                            ? "bg-emerald-100 text-emerald-800"
                            : entry.action === "updated"
                              ? "bg-blue-100 text-blue-800"
                              : entry.action === "reverted"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-rose-100 text-rose-800"
                        }`}
                      >
                        {entry.action === "created"
                          ? "إنشاء واعتماد"
                          : entry.action === "updated"
                            ? "تعديل بيانات السند"
                            : entry.action === "reverted"
                              ? "عكس مالي ومحاسبي"
                              : "حذف مع عكس القيود"}
                      </span>
                      <span className="text-slate-500 font-bold">
                        بواسطة: <b>{entry.user}</b> —{" "}
                        {new Date(entry.timestamp).toLocaleString("ar-EG")}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-slate-800">{entry.summary}</p>
                    {entry.previous_values && (
                      <div className="text-[11px] bg-white p-2 rounded-lg border border-slate-200 text-slate-600 font-mono">
                        القيم السابقة قبل الإجراء:{" "}
                        {JSON.stringify({
                          amount: entry.previous_values.amount,
                          currency: entry.previous_values.currency,
                          category: entry.previous_values.category,
                          account_code: entry.previous_values.account_code,
                        })}
                      </div>
                    )}
                  </div>
                ))
              ) : (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-600">
                  تم إنشاء هذا السند بتاريخ{" "}
                  {new Date(selectedVoucherForAudit.created_at).toLocaleString("ar-EG")} ولم تطرأ
                  عليه تعديلات لاحقة.
                </div>
              )}

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedVoucherForAudit(null)}
                  className="btn-uniform-close px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                >
                  إغلاق
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* REVERT CONFIRMATION MODAL */}
      {voucherToRevert && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden p-6 space-y-4">
            <div className="flex items-center gap-3 text-red-700">
              <RotateCcw className="w-6 h-6" />
              <h3 className="text-base font-black">
                عكس وإلغاء الأثر المالي للسند #
                {getDisplayVoucherReference(voucherToRevert) || voucherToRevert.id.substring(4, 9)}
              </h3>
            </div>
            <p className="text-xs text-slate-600 font-bold leading-relaxed">
              سيقوم النظام بتوليد قيد محاسبي عكسي، وعكس حركة الخزينة، وإرجاع أي كميات مخزنية مرتبطة
              بالسند مع الاحتفاظ بالسجل التاريخي للمراجعة.
            </p>
            <textarea
              rows={3}
              value={revertReason}
              onChange={(e) => setRevertReason(e.target.value)}
              placeholder="اكتب سبب عكس السند..."
              className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setVoucherToRevert(null)}
                className="btn-uniform-close px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
              >
                تراجع
              </button>
              <button
                type="button"
                onClick={handleConfirmRevert}
                className="btn-uniform-delete px-4 py-2 rounded-xl text-xs font-black cursor-pointer"
              >
                تأكيد العكس المحاسبي
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {voucherToDelete && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden p-6 space-y-4">
            <div className="flex items-center gap-3 text-red-700">
              <Trash2 className="w-6 h-6" />
              <h3 className="text-base font-black">
                حذف السند المالي #
                {getDisplayVoucherReference(voucherToDelete) || voucherToDelete.id.substring(4, 9)}
              </h3>
            </div>
            <p className="text-xs text-slate-600 font-bold leading-relaxed">
              سيتم عكس القيد المحاسبي المرتبط وحركة الخزينة وأرصدة المخزون تلقائياً حتى لا تبقى أي
              قيود معلقة، مع حفظ العملية في سجل التدقيق.
            </p>
            <textarea
              rows={2}
              value={deleteReason}
              onChange={(e) => setDeleteReason(e.target.value)}
              placeholder="اكتب سبب حذف السند..."
              className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setVoucherToDelete(null)}
                className="btn-uniform-close px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="btn-uniform-delete px-4 py-2 rounded-xl text-xs font-black cursor-pointer"
              >
                تأكيد الحذف وعكس القيد
              </button>
            </div>
          </div>
        </div>
      )}
      <DailyExpenseBatchModal
        open={isDailyExpenseBatchOpen}
        onClose={() => setIsDailyExpenseBatchOpen(false)}
        onSaved={loadData}
        department={
          departmentFilter !== "all" ? departmentFilter : formDepartment
        }
      />
    </div>
  );
}
