// @ts-nocheck
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { createFileRoute, useLocation, useNavigate, Link } from "@tanstack/react-router";
import { extractTabParam, useSyncedSubTab } from "@/components/navigation/navigationRegistry";
import { useState, useMemo, useEffect } from "react";
import { ViewModeToggle, useViewMode } from "@/components/ui/view-mode-toggle";
import { PhoneWithCountryCodeInput } from "@/components/ui/phone-country-input";
import { printRawHtml } from "@/shared/utils/printAccountingDocument";
import { ScannerTriggerButton } from "@/components/shared/ScannerTriggerButton";
import { ScannedDocumentsStrip } from "@/components/shared/ScannedDocumentsStrip";
import { stitchPagesIntoSingleImage } from "@/shared/services/documentScannerService";
import {
  buildOfficialMallLeaseContractHtml,
  canSaveMallContract,
  computeRentStartDate,
  loadSavedMallLessorDefaults,
  saveMallLessorDefaults,
  loadMallContractDrafts,
  saveMallContractDraft,
  deleteMallContractDraft,
  type MallContractDraft,
  numberToEnglishWords,
  formatCurrencyNameEn,
} from "@/shared/services/mallContractService";
import {
  Building2,
  Receipt,
  Store,
  DollarSign,
  Calendar,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Plus,
  Trash2,
  Edit,
  Search,
  Layers,
  TrendingUp,
  TrendingDown,
  User,
  Phone,
  FileText,
  Trees,
  Wallet,
  CreditCard,
  Printer,
  Upload,
  Archive,
  Paperclip,
  MessageCircle,
  CalendarCheck,
  Ticket,
  RotateCcw,
  FileSpreadsheet,
  Lock,
  Settings,
  Users,
  Landmark,
  Eye,
  Clock,
  ShoppingCart,
  ArrowRight,
  History,
  Database,
} from "lucide-react";
import * as XLSX from "xlsx";
import { ShiftAuditLogViewerModal } from "@/components/admin/ShiftAuditLogViewerModal";
import { ShiftAuditLogViewer } from "@/components/admin/ShiftAuditLogViewer";
import {
  ParkTicketsPOSView,
  ParkRefundModal,
  ParkTransactionDetailsModal,
  ParkOperationalTreasuriesModal,
  ParkCustomersModal,
  ParkTicketPricesModal,
  ParkShiftClosingModal,
  ParkShiftLauncherModal,
  ParkShiftClosingReportModal,
} from "@/components/mall/ParkTicketsPOS";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  detectMallShopLocationFromNumber,
  erpStore,
  MALL_SHOP_CONSTRUCTION_LABELS,
  MALL_SHOP_LOCATION_LABELS,
  MallCustomFieldDefinition,
  MallGardenExpense,
  MallGardenRevenue,
  MallRentalPayment,
  MallShop,
  MallShopConstructionStatus,
  MallShopLocationZone,
  resolveMallShopLocation,
  TerminatedContractRecord,
} from "@/shared/services/erpStore";
import { useSyncExternalStore } from "react";

import { MallReportAndArchiveDialogs } from "@/components/mall/MallReportAndArchiveDialogs";
import {
  EditShopDataAdminPanel,
  getShopCustomFieldsDisplayList,
  MallShopCustomFieldsInputs,
} from "@/components/mall/EditShopDataAdminPanel";
import {
  getActiveUserPermissionsSync,
  hasAnyRequestedPermission,
  PERMISSIONS_UPDATED_EVENT,
} from "@/shared/services/userAuthorization";
import { BulkWhatsAppModal } from "@/components/mall/BulkWhatsAppModal";
import {
  normalizeMallWhatsAppPhone,
  openWhatsAppConversation,
  selectBulkWhatsAppRecipients,
} from "@/shared/utils/mallWhatsApp";

export const Route = createFileRoute("/admin/mall")({
  head: () => ({ meta: [{ title: "إدارة المول - النظام الشامل" }] }),
  component: MallManagementPage,
});

const MONTHS_AR = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
];

function MallManagementPage() {
  const state = useSyncExternalStore(
    (cb) => erpStore.subscribe(cb),
    () => erpStore.getState(),
    () => erpStore.getState(),
  );

  // Permissions for this route are enforced by AdminLayout against the authenticated
  // Supabase profile. Do not infer a role from localStorage defaults.
  const shops: MallShop[] = state.mallShops || [];
  const customFields: MallCustomFieldDefinition[] = useMemo(
    () => erpStore.getMallCustomFields(false),
    [state.mallCustomFieldDefinitions],
  );
  const payments: MallRentalPayment[] = state.mallPayments || [];
  const mallCustomers = useMemo(
    () => (state.parkCustomers || []).filter((customer: any) => customer?.id),
    [state.parkCustomers],
  );
  const gardenRevenues: MallGardenRevenue[] = state.mallGardenRevenues || [];
  const gardenExpenses: MallGardenExpense[] = state.mallGardenExpenses || [];
  const treasuries = erpStore.getTreasuries();

  useEffect(() => {
    if (shops.length === 0) {
      erpStore.syncMallShops(false);
    }
    // Auto-accrue monthly mall rent strictly after free fit-out grace period & deduct from advance payment
    erpStore.syncMallAdvanceRentAccruals(new Date());
  }, [shops.length]);

  const navigate = useNavigate();
  const location = useLocation();
  const tabParam = extractTabParam(location.search, (location as any).searchStr);
  const [viewMode, setViewMode] = useViewMode("mall", "grid");
  const [activePerms, setActivePerms] = useState<Record<string, boolean>>(() =>
    getActiveUserPermissionsSync(),
  );

  useEffect(() => {
    const refreshPerms = () => setActivePerms(getActiveUserPermissionsSync());
    window.addEventListener(PERMISSIONS_UPDATED_EVENT, refreshPerms);
    const unsub = erpStore.subscribe(refreshPerms);
    return () => {
      window.removeEventListener(PERMISSIONS_UPDATED_EVENT, refreshPerms);
      unsub();
    };
  }, []);

  const openMallSubpage = (tabKey: string) => {
    navigate({
      to: "/admin/mall" as any,
      search: { tab: tabKey } as any,
    });
  };

  const resolveMallTab = (rawTab: string | undefined): "definitions" | "operations" | "reports" => {
    if (
      rawTab === "definitions" ||
      rawTab === "shops" ||
      rawTab === "edit_shops" ||
      rawTab === "units" ||
      rawTab === "tenants" ||
      rawTab === "readings"
    ) {
      return "definitions";
    }
    if (rawTab === "reports" || (rawTab && rawTab.startsWith("rep_"))) return "reports";
    return "operations";
  };

  const [activeTab, setActiveTab] = useState<"definitions" | "operations" | "reports">(() =>
    resolveMallTab(tabParam),
  );

  const isMallSubpageOpen = Boolean(
    tabParam &&
      tabParam !== "definitions" &&
      tabParam !== "operations" &&
      tabParam !== "reports" &&
      tabParam !== "overview" &&
      tabParam !== "grid",
  );

  useEffect(() => {
    if (tabParam === "payments" || tabParam === "expenses" || tabParam === "vouchers") {
      navigate({ to: "/admin/ledger", search: { tab: "vouchers", dept: "mall" } as any });
      return;
    }
    if (tabParam === "garden") {
      navigate({ to: "/admin/park" });
      return;
    }
    setActiveTab(resolveMallTab(tabParam));
  }, [tabParam, navigate]);

  useSyncedSubTab("/admin/mall", activeTab, setActiveTab as any, "operations");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedYear, setSelectedYear] = useState(2026);
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth() + 1);
  const [filterStatus, setFilterStatus] = useState<string>("all");

  // Park Tickets & POS state
  const [isParkPosOpen, setIsParkPosOpen] = useState(false);
  const [isParkShiftLauncherOpen, setIsParkShiftLauncherOpen] = useState(false);
  const [isShiftAuditModalOpen, setIsShiftAuditModalOpen] = useState(false);
  const [selectedClosedShiftForReport, setSelectedClosedShiftForReport] = useState<any>(null);
  const [shiftToCloseFromLauncher, setShiftToCloseFromLauncher] = useState<any>(null);
  const [parkReportType, setParkReportType] = useState<
    "transactions" | "journal_entries" | "closed_shifts" | "open_shifts"
  >("transactions");
  const [parkSearchQuery, setParkSearchQuery] = useState("");
  const [parkDateFilter, setParkDateFilter] = useState("");
  const [selectedParkTxForPreview, setSelectedParkTxForPreview] = useState<any>(null);
  const [selectedParkTxForRefund, setSelectedParkTxForRefund] = useState<any>(null);
  const [isParkTreasuriesModalOpen, setIsParkTreasuriesModalOpen] = useState(false);
  const [isParkCustomersModalOpen, setIsParkCustomersModalOpen] = useState(false);
  const [isParkPricesModalOpen, setIsParkPricesModalOpen] = useState(false);
  const [isParkShiftCloseModalOpen, setIsParkShiftCloseModalOpen] = useState(false);

  // Open POS or launch shift
  const handleOpenTicketsPos = () => {
    setActiveTab("garden");
    const openShift = (state.parkShifts || []).find((s: any) => s.status === "open");
    if (openShift) {
      try {
        erpStore.resumeParkShift(openShift.id);
      } catch (e) {
        // ignore
      }
      setIsParkPosOpen(true);
    } else {
      setIsParkShiftLauncherOpen(true);
    }
  };

  const targetMonthStr = `${selectedYear}-${String(selectedMonth).padStart(2, "0")}`;
  const isAccrualGeneratedForMonth = (state.journalEntries || []).some(
    (je) =>
      je.reference === `MALL-RENT-ACCRUAL-${targetMonthStr}` ||
      je.reference?.startsWith(`MALL-RENT-ACCRUAL-${targetMonthStr}`) ||
      je.description?.includes(`قيد استحقاق إيجارات المحلات لشهر (${targetMonthStr})`) ||
      je.description?.includes(`قيد استحقاق إيجارات المحلات - شهر (${targetMonthStr})`) ||
      je.description?.includes(`MALL-RENT-ACCRUAL-${targetMonthStr}`),
  );

  const handleGenerateAccrual = () => {
    const monthStr = `${selectedYear}-${String(selectedMonth).padStart(2, "0")}`;
    const result = erpStore.postMallRentAccrualJournal(monthStr);

    if (result.alreadyGenerated) {
      toast.warning(result.message, {
        duration: 6000,
        description: "تم حظر العملية لتفادي تكرار وازدواجية القيود المحاسبية لنفس الشهر.",
      });
    } else if (!result.success) {
      toast.error(result.message);
    } else {
      toast.success(result.message, {
        duration: 6000,
        description: "تم إنشاء قيود الاستحقاق الشهرية في دفتر اليومية العامة بنجاح.",
      });
    }
  };

  // Modal states for Shop CRUD
  const [isShopModalOpen, setIsShopModalOpen] = useState(false);
  const [editingShop, setEditingShop] = useState<MallShop | null>(null);
  const [shopToDelete, setShopToDelete] = useState<MallShop | null>(null);
  const [shopForm, setShopForm] = useState({
    shop_number: "",
    name_ar: "",
    account_number: "",
    customer_id: "",
    tenant_name: "",
    phone: "",
    monthly_rent: 1000,
    status: "rented" as "rented" | "vacant" | "maintenance",
    construction_status: "finished" as MallShopConstructionStatus,
    location_override: false,
    location_zone: "central" as MallShopLocationZone,
    custom_fields: {} as Record<string, any>,
    space_sqm: 50,
    notes: "",
    contract_image: "",
    id_image: "",
    treasury_account_id: "",
  });

  const shopAccountOptions = useMemo(() => {
    const accountsByCode = new Map<string, any>();
    (state.accounts || []).forEach((account: any) => {
      const code = String(account?.code || "").trim();
      const parent = String(account?.parent_code || "").trim();
      const isMallCustomerAccount =
        code.startsWith("14010") ||
        code.startsWith("14030") ||
        parent === "14010" ||
        parent === "14030";
      if (
        code &&
        isMallCustomerAccount &&
        account.status !== "inactive" &&
        account.status !== "deleted"
      ) {
        accountsByCode.set(code, account);
      }
    });
    const currentCode = String(shopForm.account_number || "").trim();
    if (currentCode && !accountsByCode.has(currentCode)) {
      const existing = (state.accounts || []).find(
        (account: any) => String(account?.code || "").trim() === currentCode,
      );
      accountsByCode.set(currentCode, {
        ...(existing || {}),
        code: currentCode,
        name_ar: existing
          ? String(existing.name_ar || "الحساب الحالي") + " (الحساب المرتبط حاليًا)"
          : "حساب جديد — سيتم إنشاؤه تلقائيًا عند حفظ المحل",
      });
    }
    return [...accountsByCode.values()].sort((a, b) =>
      String(a.code).localeCompare(String(b.code), "en"),
    );
  }, [state.accounts, shopForm.account_number]);

  const resolveCustomerIdForShop = (shop: MallShop) => {
    const existing = mallCustomers.find((customer: any) => customer.id === shop.customer_id);
    if (existing) return existing.id;
    const normalize = (value: any) =>
      String(value || "")
        .normalize("NFKC")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, " ");
    const tenantName = normalize(shop.tenant_name);
    if (!tenantName || tenantName === "-") return "";
    const matches = mallCustomers.filter((customer: any) =>
      [customer.name_ar, customer.company].some(
        (value: any) => normalize(value) === tenantName,
      ),
    );
    return matches.length === 1 ? matches[0].id : "";
  };

  // Modal states for Contract & Print
  const [isContractModalOpen, setIsContractModalOpen] = useState(false);
  const [isBulkWhatsAppOpen, setIsBulkWhatsAppOpen] = useState(false);
  const [isWhatsAppTestDialogOpen, setIsWhatsAppTestDialogOpen] = useState(false);
  const [whatsAppTestRecipient, setWhatsAppTestRecipient] = useState("");
  const [isWhatsAppTestSending, setIsWhatsAppTestSending] = useState(false);
  const [whatsAppTestMessageId, setWhatsAppTestMessageId] = useState("");

  const [isStatusReportModalOpen, setIsStatusReportModalOpen] = useState(false);
  const [reportShopId, setReportShopId] = useState("all");
  const [reportDate, setReportDate] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  });
  const [viewingContractShop, setViewingContractShop] = useState<MallShop | null>(null);
  const [contractDrafts, setContractDrafts] = useState<MallContractDraft[]>(() =>
    loadMallContractDrafts(),
  );
  const [activeContractDraftId, setActiveContractDraftId] = useState<string | null>(null);
  const [contractForm, setContractForm] = useState(() => {
    const lessorDefaults = loadSavedMallLessorDefaults();
    const todayIso = new Date().toISOString().split("T")[0];
    const threeYearsLaterIso = new Date(Date.now() + 3 * 365 * 24 * 60 * 60 * 1000)
      .toISOString()
      .split("T")[0];
    return {
      shop_id: "",
      agreement_date: todayIso,
      // 1st Party (Lessor)
      lessor_company_name: lessorDefaults.lessor_company_name,
      lessor_reg_no: lessorDefaults.lessor_reg_no,
      lessor_rep_name: lessorDefaults.lessor_rep_name,
      lessor_rep_nationality: lessorDefaults.lessor_rep_nationality,
      lessor_rep_id: lessorDefaults.lessor_rep_id,
      lessor_rep_capacity: lessorDefaults.lessor_rep_capacity || "General Manager",
      mall_name: lessorDefaults.mall_name || "Juba Mall",
      mall_address: lessorDefaults.mall_address || "Hai Jalaba, Juba, South Sudan",
      // Premises
      custom_shop_name: "",
      custom_activity: "",
      floor: "",
      indoor_area: "",
      outdoor_area: "",
      area: "",
      // 2nd Party (Tenant)
      tenant_name: "",
      phone: "",
      nationality: "",
      id_number: "",
      tenant_reg_no: "",
      tenant_rep_name: "",
      tenant_rep_capacity: "Authorized Signatory",
      authorized_representative: "",
      tenant_address: "",
      // Term & Free Grace Period
      start_date: todayIso,
      grace_period_days: 0,
      end_date: threeYearsLaterIso,
      lease_term: "",
      // Financials & Advance Auto-Deduction
      monthly_rent: 1000,
      currency: "USD",
      advance_months: 0,
      advance_payment: 0,
      deposit_amount: 0,
      treasury_account_id: "",
      language: "en" as "ar" | "en",
      terms: "",
      new_clause: "",
      contract_image: "",
      id_image: "",
      renewal_option: "",
      payment_due_date: "",
      payment_method: "",
      service_charge: "",
      electricity_included: false,
      water_included: false,
      other_charges: "",
      annual_escalation: "",
      fit_out_period: "",
    };
  });

  // Modal states for Termination & Archive
  const [isTerminationModalOpen, setIsTerminationModalOpen] = useState(false);
  const [isArchiveModalOpen, setIsArchiveModalOpen] = useState(false);
  const [terminationForm, setTerminationForm] = useState({
    shop_id: "",
    refund_amount: 0,
    termination_image: "",
    notes: "",
  });
  const terminatedArchive: TerminatedContractRecord[] = state.mallTerminatedContractsArchive || [];

  const selectedShopForTermination = shops.find((s) => s.id === terminationForm.shop_id);

  const printTerminationContent = () => {
    if (!selectedShopForTermination) return;
    const s = selectedShopForTermination;
    const contract = s.contract;
    const html = `
      <div class="print-container">
        <div class="border-b" style="text-align: center;">
          <h2>محضر تسليم محل وفسخ عقد إيجار</h2>
          <p style="font-size: 11px; color: #64748b;">مركز التسوق التجاري والحديقة الترفيهية - إدارة الأملاك</p>
        </div>
        <div class="grid" style="font-size: 12px; margin-top: 16px;">
          <div><strong>رقم المحل / الوحدة:</strong> #${s.shop_number} (${s.name_ar})</div>
          <div><strong>اسم المستأجر:</strong> ${s.tenant_name || "غير محدد"}</div>
          <div><strong>رقم الهاتف:</strong> ${s.phone || "غير محدد"}</div>
          <div><strong>تاريخ بداية العقد:</strong> ${contract?.start_date || "---"}</div>
          <div><strong>تاريخ نهاية العقد:</strong> ${contract?.end_date || "---"}</div>
          <div><strong>مبلغ التأمين الأصلي:</strong> $${contract?.deposit_amount || 0} USD</div>
        </div>
        <div style="background: #f1f5f9; padding: 16px; border-radius: 8px; text-align: center; margin: 20px 0; border: 1px solid #e2e8f0;">
          <p style="font-size: 12px; margin-bottom: 4px;">صافي مبلغ التأمين المسترد للعميل:</p>
          <h3 style="color: #059669; font-size: 24px; margin: 0;">$${Number(terminationForm.refund_amount || 0).toLocaleString()} USD</h3>
        </div>
        <p style="font-size: 12px; line-height: 1.6; margin-top: 12px;">
          أقر أنا المذكور أعلاه باستلام المحل كاملاً وخاليا من أي التزامات مالية أو عينية، كما استلمت مبلغ التأمين المسترد كاملاً، وتم فسخ التعاقد وإبراء ذمة الطرفين.
        </p>
        ${terminationForm.notes ? `<p><strong>ملاحظات التسليم:</strong> ${terminationForm.notes}</p>` : ""}
        <div class="signatures">
          <div>
            <p>توقيع إدارة المول</p>
            <div class="sig-line"></div>
          </div>
          <div>
            <p>توقيع المستأجر (المسلم)</p>
            <div class="sig-line"></div>
          </div>
        </div>
      </div>
    `;
    handlePrintHTML("محضر فسخ عقد وتسليم المحل", html);
  };

  const handleSendWhatsApp = (shop: MallShop, type: string) => {
    const cleanPhone = normalizeMallWhatsAppPhone(shop.phone);
    if (!cleanPhone) {
      toast.error("لا يوجد رقم هاتف صالح مسجل للمستأجر.");
      return;
    }

    let message = "";
    const tenantName = shop.tenant_name || "Valued Tenant";
    const shopNum = shop.shop_number || "";

    switch (type) {
      case "payment":
        message = `Dear ${tenantName}, \n\nThis is a gentle reminder from Mall Management regarding the rent payment for Shop #${shopNum}. Please ensure the payment is settled at your earliest convenience to avoid any late fees. \n\nThank you for your cooperation.`;
        break;
      case "renewal":
        message = `Dear ${tenantName}, \n\nWe hope this message finds you well. This is a reminder from Mall Management that your lease contract for Shop #${shopNum} is approaching its expiration date. Please contact the management office to discuss renewal options. \n\nBest regards.`;
        break;
      case "welcome":
        message = `Dear ${tenantName}, \n\nWelcome to the Mall! We are thrilled to have you as part of our business community at Shop #${shopNum}. If you need any assistance, please do not hesitate to contact the management office. \n\nBest of luck with your business!`;
        break;
      case "violation":
        message = `Dear ${tenantName}, \n\nThis is an official notice from Mall Management regarding Shop #${shopNum}. We have observed a violation of the mall's rules and regulations. Please rectify the issue immediately to avoid further action. \n\nFor more details, please visit the management office.`;
        break;
      default:
        message = `Dear ${tenantName}, \n\nMessage from Mall Management regarding Shop #${shopNum}.`;
    }

    openWhatsAppConversation(cleanPhone, message);
  };

  const handleSendWhatsAppApiTest = async () => {
    if (!whatsAppTestRecipient.trim()) {
      toast.error("أدخل رقم المستلم الذي أضفته وفعّلته في قائمة أرقام الاختبار داخل Meta.");
      return;
    }

    setIsWhatsAppTestSending(true);
    setWhatsAppTestMessageId("");
    try {
      const { data, error } = await supabase.functions.invoke("whatsapp-send", {
        body: { action: "test", to: whatsAppTestRecipient.trim() },
      });
      if (error) throw error;
      if (!data?.success) throw new Error(data?.error || "تعذر إرسال رسالة الاختبار.");
      setWhatsAppTestMessageId(String(data.messageId || ""));
      toast.success("Meta قبل طلب إرسال رسالة الاختبار. هذا لا يعني تأكيد التسليم.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "تعذر الاتصال بخدمة WhatsApp.";
      toast.error(message);
    } finally {
      setIsWhatsAppTestSending(false);
    }
  };

  const handleSaveTermination = () => {
    if (
      !terminationForm.shop_id ||
      !terminationForm.termination_image ||
      !selectedShopForTermination
    )
      return;
    const s = selectedShopForTermination;
    erpStore.terminateMallContract({
      shop_id: s.id,
      shop_number: s.shop_number,
      shop_name: s.name_ar,
      tenant_name: s.tenant_name || "غير محدد",
      phone: s.phone || "",
      monthly_rent: s.monthly_rent,
      deposit_amount: s.contract?.deposit_amount || 0,
      refund_amount: Number(terminationForm.refund_amount) || 0,
      start_date: s.contract?.start_date || new Date().toISOString().split("T")[0],
      end_date: s.contract?.end_date || new Date().toISOString().split("T")[0],
      termination_date: new Date().toISOString().split("T")[0],
      contract_image: s.contract?.contract_image,
      termination_image: terminationForm.termination_image,
      notes: terminationForm.notes,
    });
    toast.success("تم فسخ العقد وأرشفته وتحديث حالة المحل إلى شاغر");
    setIsTerminationModalOpen(false);
    setTerminationForm({ shop_id: "", refund_amount: 0, termination_image: "", notes: "" });
  };

  const handleSelectShopForContract = (shopId: string) => {
    const s = shops.find((sh) => sh.id === shopId);
    const lessorDefaults = loadSavedMallLessorDefaults();
    if (s) {
      const resolvedZone = resolveMallShopLocation(s);
      const zoneLabelEn = MALL_SHOP_LOCATION_LABELS[resolvedZone]?.en || MALL_SHOP_LOCATION_LABELS[resolvedZone]?.ar || "";
      const c = s.contract;
      const monthlyRentVal = s.monthly_rent || 1000;
      const advanceVal = Number(c?.advance_payment || 0);
      const advanceMonthsVal =
        c?.advance_months !== undefined
          ? Number(c.advance_months)
          : monthlyRentVal > 0 && advanceVal > 0
            ? Math.round((advanceVal / monthlyRentVal) * 100) / 100
            : 0;
      const graceDaysVal =
        c?.grace_period_days !== undefined
          ? Number(c.grace_period_days)
          : Number(c?.fit_out_period) || 0;

      setContractForm({
        ...contractForm,
        shop_id: s.id,
        agreement_date: c?.agreement_date || new Date().toISOString().split("T")[0],
        lessor_company_name: c?.lessor_company_name || lessorDefaults.lessor_company_name || "",
        lessor_reg_no: c?.lessor_reg_no || lessorDefaults.lessor_reg_no || "",
        lessor_rep_name: c?.lessor_rep_name || lessorDefaults.lessor_rep_name || "",
        lessor_rep_nationality:
          c?.lessor_rep_nationality || lessorDefaults.lessor_rep_nationality || "",
        lessor_rep_id: c?.lessor_rep_id || lessorDefaults.lessor_rep_id || "",
        lessor_rep_capacity:
          c?.lessor_rep_capacity || lessorDefaults.lessor_rep_capacity || "General Manager",
        mall_name: c?.mall_name || lessorDefaults.mall_name || "Juba Mall",
        mall_address:
          c?.mall_address || lessorDefaults.mall_address || "Hai Jalaba, Juba, South Sudan",
        custom_shop_name: c?.custom_shop_name || s.name_ar || "",
        custom_activity: c?.custom_activity || s.activity_ar || "",
        tenant_name: s.tenant_name || "",
        phone: s.phone || "",
        monthly_rent: monthlyRentVal,
        deposit_amount: Number(c?.deposit_amount || 0),
        advance_months: advanceMonthsVal,
        advance_payment: advanceVal,
        treasury_account_id: c?.advance_treasury_id || "",
        nationality: c?.nationality || "",
        id_number: c?.id_number || "",
        tenant_reg_no: c?.tenant_reg_no || c?.id_number || "",
        tenant_rep_name: c?.tenant_rep_name || c?.authorized_representative || "",
        tenant_rep_capacity: c?.tenant_rep_capacity || "Authorized Signatory",
        authorized_representative: c?.authorized_representative || c?.tenant_rep_name || "",
        tenant_address: c?.tenant_address || "",
        start_date: c?.start_date || new Date().toISOString().split("T")[0],
        grace_period_days: graceDaysVal,
        end_date:
          c?.end_date ||
          new Date(Date.now() + 3 * 365 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
        language: c?.language || "en",
        floor: c?.floor || zoneLabelEn,
        indoor_area: c?.indoor_area || "",
        outdoor_area: c?.outdoor_area || "",
        area: c?.area || (s.space_sqm ? String(s.space_sqm) : ""),
        lease_term: c?.lease_term || "",
        currency: c?.currency || "USD",
        terms: c?.terms || "",
        contract_image: c?.contract_image || "",
        id_image: c?.id_image || "",
        fit_out_period: String(graceDaysVal || ""),
      });
    } else {
      setContractForm({ ...contractForm, shop_id: shopId });
    }
  };

  const handleAddClause = () => {
    if (!contractForm.new_clause.trim()) return;
    const currentTerms = contractForm.terms.trim();
    const clausesCount = currentTerms ? currentTerms.split("\n").length + 1 : 1;
    const updatedTerms = currentTerms
      ? `${currentTerms}\n${clausesCount}. ${contractForm.new_clause.trim()}`
      : `1. ${contractForm.new_clause.trim()}`;
    setContractForm({ ...contractForm, terms: updatedTerms, new_clause: "" });
  };

  const handleLanguageChange = (lang: "ar" | "en") => {
    setContractForm({
      ...contractForm,
      language: lang,
    });
  };

  const handleSaveContract = () => {
    if (!canSaveMallContract(contractForm)) {
      toast.error("يرجى اختيار المحل وإدخال اسم المستأجر لحفظ العقد");
      return;
    }

    // Save Lessor info as reusable defaults so user enters company details once
    saveMallLessorDefaults({
      lessor_company_name: contractForm.lessor_company_name,
      lessor_reg_no: contractForm.lessor_reg_no,
      lessor_rep_name: contractForm.lessor_rep_name,
      lessor_rep_nationality: contractForm.lessor_rep_nationality,
      lessor_rep_id: contractForm.lessor_rep_id,
      lessor_rep_capacity: contractForm.lessor_rep_capacity,
      mall_name: contractForm.mall_name,
      mall_address: contractForm.mall_address,
    });

    const graceDays = Math.max(0, Math.floor(Number(contractForm.grace_period_days) || 0));
    const rentStartDate = computeRentStartDate(contractForm.start_date, graceDays);
    const advanceAmt = Math.max(0, Number(contractForm.advance_payment) || 0);

    erpStore.createMallContract(contractForm.shop_id, {
      tenant_name: contractForm.tenant_name,
      phone: contractForm.phone,
      monthly_rent: Number(contractForm.monthly_rent) || 0,
      status: "rented",
      contract: {
        agreement_date: contractForm.agreement_date,
        start_date: contractForm.start_date,
        grace_period_days: graceDays,
        rent_start_date: rentStartDate,
        end_date: contractForm.end_date,
        deposit_amount: Number(contractForm.deposit_amount) || 0,
        advance_months: Number(contractForm.advance_months) || 0,
        advance_payment: advanceAmt,
        advance_treasury_id: contractForm.treasury_account_id || undefined,
        auto_deduct_advance: true,
        lessor_company_name: contractForm.lessor_company_name,
        lessor_reg_no: contractForm.lessor_reg_no,
        lessor_rep_name: contractForm.lessor_rep_name,
        lessor_rep_nationality: contractForm.lessor_rep_nationality,
        lessor_rep_id: contractForm.lessor_rep_id,
        lessor_rep_capacity: contractForm.lessor_rep_capacity,
        mall_name: contractForm.mall_name,
        mall_address: contractForm.mall_address,
        nationality: contractForm.nationality,
        id_number: contractForm.tenant_reg_no || contractForm.id_number,
        tenant_reg_no: contractForm.tenant_reg_no || contractForm.id_number,
        tenant_rep_name: contractForm.tenant_rep_name || contractForm.authorized_representative,
        tenant_rep_capacity: contractForm.tenant_rep_capacity,
        authorized_representative:
          contractForm.tenant_rep_name || contractForm.authorized_representative,
        tenant_address: contractForm.tenant_address,
        floor: contractForm.floor,
        indoor_area: contractForm.indoor_area,
        outdoor_area: contractForm.outdoor_area,
        area: contractForm.area,
        lease_term: contractForm.lease_term,
        currency: contractForm.currency || "USD",
        fit_out_period: String(graceDays),
        custom_shop_name: contractForm.custom_shop_name,
        custom_activity: contractForm.custom_activity,
        terms: contractForm.terms,
        contract_image: contractForm.contract_image,
        id_image: contractForm.id_image,
        language: contractForm.language || "en",
        created_at: new Date().toISOString(),
      },
    });

    // If a treasury was selected for the advance payment, post the advance receipt entry
    if (advanceAmt > 0 && contractForm.treasury_account_id) {
      erpStore.recordMallAdvanceReceipt(
        contractForm.shop_id,
        advanceAmt,
        contractForm.currency || "USD",
        contractForm.treasury_account_id,
        contractForm.agreement_date || contractForm.start_date,
      );
    }

    // Immediately sync any monthly rent periods due after the free grace period
    const accrualResult = erpStore.syncMallAdvanceRentAccruals(new Date());

    if (accrualResult.processedCount > 0) {
      toast.success(
        `تم حفظ العقد بنجاح (بداية استحقاق الإيجار: ${rentStartDate}) وتم ترحيل ${accrualResult.processedCount} شهر مستحق مع إنشاء القيود المحاسبية`,
      );
    } else if (graceDays > 0) {
      toast.success(
        `تم حفظ العقد بنجاح — فترة السماح المجانية: ${graceDays} يوم، ويبدأ استحقاق الإيجار والخصم من المقدم تلقائياً اعتباراً من ${rentStartDate}`,
      );
    } else {
      toast.success("تم حفظ العقد الرسمي وربطه بالمحل بنجاح");
    }

    if (activeContractDraftId) {
      setContractDrafts(deleteMallContractDraft(activeContractDraftId));
      setActiveContractDraftId(null);
    }

    setIsContractModalOpen(false);
  };

  const handleSaveContractDraft = () => {
    if (!contractForm.shop_id && !contractForm.tenant_name.trim()) {
      toast.error("يرجى اختيار المحل أو إدخال اسم المستأجر على الأقل لحفظ المسودة");
      return;
    }

    saveMallLessorDefaults({
      lessor_company_name: contractForm.lessor_company_name,
      lessor_reg_no: contractForm.lessor_reg_no,
      lessor_rep_name: contractForm.lessor_rep_name,
      lessor_rep_nationality: contractForm.lessor_rep_nationality,
      lessor_rep_id: contractForm.lessor_rep_id,
      lessor_rep_capacity: contractForm.lessor_rep_capacity,
      mall_name: contractForm.mall_name,
      mall_address: contractForm.mall_address,
    });

    const matchedShop = shops.find((s) => s.id === contractForm.shop_id);
    const { draft, drafts } = saveMallContractDraft({
      id: activeContractDraftId || undefined,
      shop_id: contractForm.shop_id,
      shop_number: matchedShop?.shop_number || "",
      shop_name: contractForm.custom_shop_name || matchedShop?.name_ar || "",
      tenant_name: contractForm.tenant_name.trim(),
      monthly_rent: Number(contractForm.monthly_rent) || 0,
      currency: contractForm.currency || "USD",
      data: { ...contractForm },
    });

    setContractDrafts(drafts);
    setActiveContractDraftId(draft.id);
    toast.success("تم حفظ العقد كمسودة بنجاح — يمكنك استكماله لاحقاً وإرفاق النسخة الموقعة");
  };

  const handleResumeContractDraft = (draft: MallContractDraft) => {
    const lessorDefaults = loadSavedMallLessorDefaults();
    setContractForm((prev) => ({
      ...prev,
      ...draft.data,
      lessor_company_name:
        draft.data?.lessor_company_name || lessorDefaults.lessor_company_name,
      lessor_reg_no: draft.data?.lessor_reg_no || lessorDefaults.lessor_reg_no,
      lessor_rep_name: draft.data?.lessor_rep_name || lessorDefaults.lessor_rep_name,
      lessor_rep_nationality:
        draft.data?.lessor_rep_nationality || lessorDefaults.lessor_rep_nationality,
      lessor_rep_id: draft.data?.lessor_rep_id || lessorDefaults.lessor_rep_id,
      lessor_rep_capacity:
        draft.data?.lessor_rep_capacity || lessorDefaults.lessor_rep_capacity,
      mall_name: draft.data?.mall_name || lessorDefaults.mall_name,
      mall_address: draft.data?.mall_address || lessorDefaults.mall_address,
    }));
    setActiveContractDraftId(draft.id);
    setIsContractModalOpen(true);
    toast.success("تم استرجاع مسودة العقد لاستكمالها");
  };

  const handleDeleteContractDraft = (draftId: string) => {
    setContractDrafts(deleteMallContractDraft(draftId));
    if (activeContractDraftId === draftId) {
      setActiveContractDraftId(null);
    }
    toast.success("تم حذف مسودة العقد");
  };

  // Modal states for Payment
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [paymentForm, setPaymentForm] = useState({
    shop_id: "",
    year: 2026,
    month: new Date().getMonth() + 1,
    amount_due: 0,
    amount_paid: 0,
    status: "paid" as "paid" | "partial" | "unpaid",
    payment_date: new Date().toISOString().split("T")[0],
    payment_method: "bank_transfer",
    receipt_number: "",
    notes: "",
    treasury_account_id: "",
  });
  const [printingPaymentReceipt, setPrintingPaymentReceipt] = useState<{
    shop: MallShop;
    payment: {
      amount_paid: number;
      receipt_number: string;
      payment_date: string;
      payment_method: string;
      notes: string;
      month: number;
      year: number;
    };
  } | null>(null);

  // Modal states for Garden Revenue
  const [isRevenueModalOpen, setIsRevenueModalOpen] = useState(false);
  const [revenueForm, setRevenueForm] = useState({
    year: selectedYear,
    month: selectedMonth,
    category: "garden_ticket" as "garden_ticket" | "garden_event" | "parking" | "other",
    description: "",
    amount: 1000,
    date: new Date().toISOString().split("T")[0],
    receipt_number: `REC-G-${Math.floor(1000 + Math.random() * 9000)}`,
    notes: "",
    treasury_id: "",
  });
  const [revenueToDelete, setRevenueToDelete] = useState<MallGardenRevenue | null>(null);

  // Modal states for Garden/Mall Expense
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [expenseForm, setExpenseForm] = useState({
    year: selectedYear,
    month: selectedMonth,
    category: "maintenance" as
      "maintenance" | "electricity" | "water" | "security" | "cleaning" | "salary" | "other",
    title: "",
    amount: 500,
    date: new Date().toISOString().split("T")[0],
    paid_to: "",
    notes: "",
    treasury_id: "",
  });
  const [expenseToDelete, setExpenseToDelete] = useState<MallGardenExpense | null>(null);

  // KPI Calculations
  const totalShops = shops.length;
  const rentedShops = shops.filter((s) => s.status === "rented").length;
  const vacantShops = shops.filter((s) => s.status === "vacant").length;
  const maintenanceShops = shops.filter((s) => s.status === "maintenance").length;
  const totalMonthlyRentPotential = shops
    .filter((s) => s.status === "rented")
    .reduce((sum, s) => sum + s.monthly_rent, 0);

  // Current month payments statistics
  const currentMonthPayments = payments.filter(
    (p) => p.year === selectedYear && p.month === selectedMonth,
  );
  const totalCollectedThisMonth = currentMonthPayments.reduce((sum, p) => sum + p.amount_paid, 0);
  const totalDueThisMonth = shops
    .filter((s) => s.status === "rented")
    .reduce((sum, s) => sum + s.monthly_rent, 0);
  const collectionPercentage =
    totalDueThisMonth > 0 ? Math.round((totalCollectedThisMonth / totalDueThisMonth) * 100) : 0;

  // Mall Expenses month calculations
  const monthGardenExpenses = gardenExpenses.filter(
    (e) => e.year === selectedYear && e.month === selectedMonth,
  );
  const totalGardenExpenseMonth = monthGardenExpenses.reduce((sum, e) => sum + e.amount, 0);

  const netOperatingIncomeMonth = totalCollectedThisMonth - totalGardenExpenseMonth;

  const filteredShops = useMemo(() => {
    const q = searchQuery.toLowerCase();
    return shops.filter((s) => {
      const matchSearch =
        s.name_ar.toLowerCase().includes(q) ||
        s.shop_number.toLowerCase().includes(q) ||
        String(s.serial_number || "")
          .toLowerCase()
          .includes(q) ||
        s.account_number.toLowerCase().includes(q) ||
        s.tenant_name.toLowerCase().includes(q);
      const matchStatus = filterStatus === "all" || s.status === filterStatus;
      return matchSearch && matchStatus;
    });
  }, [shops, searchQuery, filterStatus]);

  // Status Report Calculation
  const reportData = useMemo(() => {
    const reportYear = isNaN(new Date(reportDate).getTime())
      ? selectedYear
      : new Date(reportDate).getFullYear();
    const reportMonth = isNaN(new Date(reportDate).getTime())
      ? selectedMonth
      : new Date(reportDate).getMonth() + 1;

    const filteredReportShops =
      reportShopId === "all" ? shops : shops.filter((s) => s.id === reportShopId);

    const rows = filteredReportShops.map((shop) => {
      const isRented = shop.status === "rented";
      const tenant = isRented ? shop.tenant_name || "غير محدد" : "-";
      const contractDates =
        isRented && shop.contract
          ? `${shop.contract.start_date} إلى ${shop.contract.end_date}`
          : "-";

      const monthPayments = payments.filter(
        (p) => p.shop_id === shop.id && p.year === reportYear && p.month === reportMonth,
      );
      const latestPayment = monthPayments[monthPayments.length - 1];

      const monthlyRent = isRented ? shop.monthly_rent : 0;
      const amountPaid = Number(
        monthPayments.reduce((sum, p) => sum + Number(p.amount_paid || 0), 0).toFixed(2),
      );
      const outstanding = isRented ? Math.max(0, Number((monthlyRent - amountPaid).toFixed(2))) : 0;
      const statusText =
        shop.status === "rented" ? "مؤجر" : shop.status === "vacant" ? "فارغ" : "صيانة";

      const receiptsLabel = Array.from(
        new Set(
          monthPayments
            .map((p) => p.voucher_reference || p.receipt_number)
            .filter(Boolean),
        ),
      ).join("، ");

      let paymentDetails = "-";
      if (monthPayments.length > 0 && amountPaid > 0) {
        const methodAr = latestPayment?.payment_method === "cash" ? "نقدي" : "تحويل";
        if (monthlyRent === 0 || amountPaid >= monthlyRent) {
          paymentDetails = `مسدد بالكامل (${methodAr}${latestPayment?.payment_date ? ` - ${latestPayment.payment_date}` : ""})`;
        } else {
          paymentDetails = `مسدد جزئي $${amountPaid} (${methodAr})`;
        }
        if (receiptsLabel) {
          paymentDetails += ` | سند/إيصال: ${receiptsLabel}`;
        }
      } else if (monthPayments.length > 0) {
        paymentDetails = "غير مسدد";
      } else if (isRented) {
        paymentDetails = "لم يتم تسجيل دفعات لهذا الشهر";
      }

      const allShopPayments = payments.filter((p) => p.shop_id === shop.id);
      const resolvedZone = resolveMallShopLocation(shop);
      const locationText = MALL_SHOP_LOCATION_LABELS[resolvedZone]?.ar || "-";
      const constructionStatusText =
        MALL_SHOP_CONSTRUCTION_LABELS[shop.construction_status || "finished"]?.ar || "مشطب";
      const customFieldsList = getShopCustomFieldsDisplayList(shop, customFields).filter(
        (item) => item.hasValue,
      );
      const customFieldsText =
        customFieldsList.length > 0
          ? customFieldsList.map((item) => `${item.label}: ${item.value}`).join(" | ")
          : "-";

      return {
        id: shop.id,
        serialNumber: shop.serial_number || "-",
        shopNumber: shop.shop_number,
        shopName: shop.name_ar,
        accountNumber: shop.account_number,
        locationText,
        constructionStatusText,
        customFieldsList,
        customFieldsText,
        status: shop.status,
        statusText,
        tenant,
        contractDates,
        monthlyRent,
        amountPaid,
        outstanding,
        paymentDetails,
        allShopPayments,
        phone: shop.phone || "-",
        space: shop.space_sqm || 0,
        contractInfo: shop.contract,
      };
    });

    const totalRent = rows.reduce((acc, r) => acc + r.monthlyRent, 0);
    const totalPaid = rows.reduce((acc, r) => acc + r.amountPaid, 0);
    const totalOutstanding = rows.reduce((acc, r) => acc + r.outstanding, 0);

    return {
      rows,
      totalRent,
      totalPaid,
      totalOutstanding,
      reportYear,
      reportMonth,
    };
  }, [shops, payments, reportShopId, reportDate, selectedYear, selectedMonth, customFields]);

  const handlePrintStatusReport = () => {
    const isAll = reportShopId === "all";
    const shopSelected = reportShopId !== "all" ? shops.find((s) => s.id === reportShopId) : null;
    const shopNameSelected = shopSelected ? shopSelected.name_ar : "";
    const shopNumSelected = shopSelected ? shopSelected.shop_number : "";

    let contentHTML = "";

    if (isAll) {
      contentHTML = `
        <div style="direction: rtl; text-align: right; font-family: system-ui, -apple-system, sans-serif;">
          <div style="text-align: center; border-bottom: 2px solid #059669; padding-bottom: 15px; margin-bottom: 25px;">
            <h1 style="color: #047857; margin: 0; font-size: 24px; font-weight: 900;">تقرير حالة المول وعقود الإيجار العام</h1>
            <p style="color: #4b5563; margin: 5px 0 0 0; font-size: 14px; font-weight: bold;">لشهر: ${MONTHS_AR[reportData.reportMonth - 1]} ${reportData.reportYear} | تاريخ التقرير: ${new Date().toLocaleDateString("ar-EG")}</p>
          </div>

          <table style="width: 100%; border-collapse: collapse; margin-bottom: 25px; font-size: 11px; text-align: right;">
            <thead>
              <tr style="background-color: #059669; color: white;">
                <th style="padding: 10px; border: 1px solid #ddd;">رقم المحل</th>
                <th style="padding: 10px; border: 1px solid #ddd;">النشاط والمستأجر</th>
                <th style="padding: 10px; border: 1px solid #ddd; text-align: center;">الحالة</th>
                <th style="padding: 10px; border: 1px solid #ddd; text-align: left;">الإيجار الشهري</th>
                <th style="padding: 10px; border: 1px solid #ddd; text-align: left;">المدفوع للشهر</th>
                <th style="padding: 10px; border: 1px solid #ddd; text-align: left;">المستحق/المتبقي</th>
                <th style="padding: 10px; border: 1px solid #ddd;">تفاصيل وتاريخ الدفع</th>
              </tr>
            </thead>
            <tbody>
              ${reportData.rows
                .map(
                  (row) => `
                <tr style="background-color: ${row.status !== "rented" ? "#f9fafb" : "white"}; border-bottom: 1px solid #e5e7eb;">
                  <td style="padding: 10px; border: 1px solid #ddd; font-weight: bold; color: #111827;">#${row.shopNumber}</td>
                  <td style="padding: 10px; border: 1px solid #ddd;">
                    <div style="font-weight: bold; color: #111827;">${row.shopName}</div>
                    <div style="font-size: 11px; color: #6b7280;">${row.tenant}</div>
                  </td>
                  <td style="padding: 10px; border: 1px solid #ddd; text-align: center; font-weight: bold; color: ${
                    row.status === "rented"
                      ? "#047857"
                      : row.status === "vacant"
                        ? "#b45309"
                        : "#b91c1c"
                  };">${row.statusText}</td>
                  <td style="padding: 10px; border: 1px solid #ddd; text-align: left; font-weight: bold; font-family: monospace;">$${row.monthlyRent.toLocaleString()}</td>
                  <td style="padding: 10px; border: 1px solid #ddd; text-align: left; color: #047857; font-weight: bold; font-family: monospace;">$${row.amountPaid.toLocaleString()}</td>
                  <td style="padding: 10px; border: 1px solid #ddd; text-align: left; color: ${row.outstanding > 0 ? "#b91c1c" : "#111827"}; font-weight: bold; font-family: monospace;">$${row.outstanding.toLocaleString()}</td>
                  <td style="padding: 10px; border: 1px solid #ddd; color: #4b5563; font-size: 11px;">${row.paymentDetails}</td>
                </tr>
              `,
                )
                .join("")}
            </tbody>
          </table>

          <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 15px; margin-top: 20px; background-color: #f3f4f6; padding: 15px; border-radius: 8px; border: 1px solid #e5e7eb; text-align: center; font-size: 13px;">
            <div>
              <span style="font-size: 12px; color: #4b5563; font-weight: bold;">إجمالي الإيجارات المطلوبة:</span>
              <h2 style="margin: 5px 0 0 0; color: #111827; font-family: monospace;">$${reportData.totalRent.toLocaleString()}</h2>
            </div>
            <div>
              <span style="font-size: 12px; color: #4b5563; font-weight: bold;">إجمالي المبالغ المحصلة:</span>
              <h2 style="margin: 5px 0 0 0; color: #047857; font-family: monospace;">$${reportData.totalPaid.toLocaleString()}</h2>
            </div>
            <div>
              <span style="font-size: 12px; color: #4b5563; font-weight: bold;">إجمالي المبالغ المتأخرة:</span>
              <h2 style="margin: 5px 0 0 0; color: #b91c1c; font-family: monospace;">$${reportData.totalOutstanding.toLocaleString()}</h2>
            </div>
          </div>

          <div style="margin-top: 50px; display: flex; justify-content: space-between; padding: 0 40px; font-size: 13px;">
            <div>
              <p>توقيع المسؤول المالي</p>
              <div style="border-bottom: 1px dotted #000; width: 150px; height: 30px;"></div>
            </div>
            <div>
              <p>توقيع مدير إدارة الأملاك</p>
              <div style="border-bottom: 1px dotted #000; width: 150px; height: 30px;"></div>
            </div>
          </div>
        </div>
      `;
    } else {
      const row = reportData.rows[0];
      if (!row) return;

      const contract = row.contractInfo;

      contentHTML = `
        <div style="direction: rtl; text-align: right; font-family: system-ui, -apple-system, sans-serif; padding: 10px;">
          <div style="text-align: center; border-bottom: 2px solid #0284c7; padding-bottom: 15px; margin-bottom: 25px;">
            <h1 style="color: #0369a1; margin: 0; font-size: 22px; font-weight: 900;">تقرير حالة المحل ومتابعة الدفعات</h1>
            <p style="color: #4b5563; margin: 5px 0 0 0; font-size: 14px; font-weight: bold;">المحل رقم #${row.shopNumber} | النشاط: ${row.shopName}</p>
            <p style="color: #6b7280; margin: 2px 0 0 0; font-size: 11px;">تاريخ التقرير: ${new Date().toLocaleDateString("ar-EG")}</p>
          </div>

          <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 20px; margin-bottom: 30px; font-size: 13px;">
            <div style="border: 1px solid #e5e7eb; padding: 15px; border-radius: 8px; background-color: #f8fafc;">
              <h3 style="margin-top: 0; color: #0369a1; border-bottom: 1px solid #ddd; padding-bottom: 5px; font-weight: bold;">البيانات العامة للوحدة</h3>
              <p><strong>المسلسل الدائم:</strong> ${row.serialNumber || "-"} | <strong>رقم المحل:</strong> #${row.shopNumber}</p>
              <p><strong>اسم النشاط:</strong> ${row.shopName}</p>
              <p><strong>الموقع:</strong> ${row.locationText || "-"} | <strong>حالة الإنشاء:</strong> ${row.constructionStatusText || "-"}</p>
              <p><strong>حساب الأستاذ العام:</strong> ${row.accountNumber}</p>
              <p><strong>مساحة المحل:</strong> ${row.space} م٢</p>
              <p><strong>حالة الإشغال:</strong> <span style="font-weight: bold; color: ${row.status === "rented" ? "#047857" : "#b91c1c"};">${row.statusText}</span></p>
              ${row.customFieldsText && row.customFieldsText !== "-" ? `<p><strong>بيانات مخصصة:</strong> ${row.customFieldsText}</p>` : ""}
            </div>

            <div style="border: 1px solid #e5e7eb; padding: 15px; border-radius: 8px; background-color: #f8fafc;">
              <h3 style="margin-top: 0; color: #0369a1; border-bottom: 1px solid #ddd; padding-bottom: 5px; font-weight: bold;">بيانات التعاقد والمستأجر</h3>
              <p><strong>اسم المستأجر:</strong> ${row.tenant}</p>
              <p><strong>هاتف المستأجر:</strong> ${row.phone}</p>
              <p><strong>فترة التعاقد:</strong> ${row.contractDates}</p>
              <p><strong>قيمة الإيجار الشهري:</strong> $${row.monthlyRent.toLocaleString()} USD</p>
              ${
                contract
                  ? `
                <p><strong>مبلغ التأمين:</strong> $${(contract.deposit_amount || 0).toLocaleString()} USD</p>
                <p><strong>شروط إضافية:</strong> ${contract.terms || "لا يوجد"}</p>
              `
                  : ""
              }
            </div>
          </div>

          <div style="border: 1px solid #cbd5e1; border-radius: 8px; padding: 15px; margin-bottom: 30px; background-color: #f0f9ff; font-size: 13px;">
            <h3 style="margin-top: 0; color: #0369a1; font-weight: bold;">حالة السداد والالتزام للشهر المحدد (${MONTHS_AR[reportData.reportMonth - 1]} ${reportData.reportYear})</h3>
            <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 15px; text-align: center; margin-top: 10px;">
              <div>
                <span style="font-size: 12px; color: #4b5563;">الإيجار المستحق:</span>
                <h2 style="margin: 5px 0 0 0; color: #1e293b; font-family: monospace;">$${row.monthlyRent.toLocaleString()}</h2>
              </div>
              <div>
                <span style="font-size: 12px; color: #4b5563;">المبلغ المدفوع:</span>
                <h2 style="margin: 5px 0 0 0; color: #047857; font-family: monospace;">$${row.amountPaid.toLocaleString()}</h2>
              </div>
              <div>
                <span style="font-size: 12px; color: #4b5563;">القيمة المتبقية:</span>
                <h2 style="margin: 5px 0 0 0; color: ${row.outstanding > 0 ? "#b91c1c" : "#047857"}; font-family: monospace;">$${row.outstanding.toLocaleString()}</h2>
              </div>
            </div>
            <div style="margin-top: 12px; font-size: 12px; color: #4b5563; border-top: 1px solid #e2e8f0; padding-top: 8px;">
              <strong>تفاصيل السداد:</strong> ${row.paymentDetails}
            </div>
          </div>

          <h3 style="color: #0f172a; border-bottom: 2px solid #e2e8f0; padding-bottom: 5px; margin-top: 30px; font-weight: bold; font-size: 14px;">كشف الحساب التاريخي لجميع الدفعات المسجلة</h3>
          <table style="width: 100%; border-collapse: collapse; font-size: 11px; text-align: right; margin-top: 10px;">
            <thead>
              <tr style="background-color: #0284c7; color: white;">
                <th style="padding: 8px; border: 1px solid #ddd;">السنة / الشهر</th>
                <th style="padding: 8px; border: 1px solid #ddd; text-align: left;">القيمة المستحقة</th>
                <th style="padding: 8px; border: 1px solid #ddd; text-align: left;">القيمة المسددة</th>
                <th style="padding: 8px; border: 1px solid #ddd; text-align: center;">حالة السداد</th>
                <th style="padding: 8px; border: 1px solid #ddd;">رقم الإيصال</th>
                <th style="padding: 8px; border: 1px solid #ddd;">تاريخ الدفع</th>
                <th style="padding: 8px; border: 1px solid #ddd;">طريقة الدفع وملاحظات</th>
              </tr>
            </thead>
            <tbody>
              ${
                row.allShopPayments.length === 0
                  ? `
                <tr>
                  <td colspan="7" style="padding: 15px; border: 1px solid #ddd; text-align: center; color: #6b7280; font-style: italic;">لا توجد أي دفعات مسجلة مسبقاً لهذا المحل.</td>
                </tr>
              `
                  : row.allShopPayments
                      .map(
                        (p) => `
                <tr style="border-bottom: 1px solid #e5e7eb;">
                  <td style="padding: 8px; border: 1px solid #ddd; font-weight: bold;">${p.year} / ${MONTHS_AR[p.month - 1]}</td>
                  <td style="padding: 8px; border: 1px solid #ddd; text-align: left; font-weight: bold; font-family: monospace;">$${(p.amount_due || row.monthlyRent).toLocaleString()}</td>
                  <td style="padding: 8px; border: 1px solid #ddd; text-align: left; color: #047857; font-weight: bold; font-family: monospace;">$${(p.amount_paid || 0).toLocaleString()}</td>
                  <td style="padding: 8px; border: 1px solid #ddd; text-align: center;">
                    <span style="font-weight: bold; color: ${p.status === "paid" ? "#047857" : p.status === "partial" ? "#b45309" : "#b91c1c"};">
                      ${p.status === "paid" ? "مسدد بالكامل" : p.status === "partial" ? "جزئي" : "غير مسدد"}
                    </span>
                  </td>
                  <td style="padding: 8px; border: 1px solid #ddd; font-family: monospace;">${p.receipt_number || "-"}</td>
                  <td style="padding: 8px; border: 1px solid #ddd;">${p.payment_date || "-"}</td>
                  <td style="padding: 8px; border: 1px solid #ddd; color: #4b5563; font-size: 11px;">${p.payment_method === "cash" ? "نقدي" : p.payment_method === "bank_transfer" ? "تحويل" : p.payment_method || "-"} ${p.notes ? `[${p.notes}]` : ""}</td>
                </tr>
              `,
                      )
                      .join("")
              }
            </tbody>
          </table>

          <div style="margin-top: 60px; display: flex; justify-content: space-between; padding: 0 40px; font-size: 13px;">
            <div>
              <p>توقيع المسؤول المالي</p>
              <div style="border-bottom: 1px dotted #000; width: 150px; height: 30px;"></div>
            </div>
            <div>
              <p>توقيع مدير إدارة الأملاك</p>
              <div style="border-bottom: 1px dotted #000; width: 150px; height: 30px;"></div>
            </div>
          </div>
        </div>
      `;
    }

    handlePrintHTML("تقرير حالة المول وعقود الإيجار", contentHTML);
  };

  const handleOpenAddShop = () => {
    setEditingShop(null);
    const defaultNum = `D${shops.length + 1}`;
    setShopForm({
      shop_number: defaultNum,
      name_ar: "",
      account_number: "14030" + String(shops.length + 100),
      customer_id: "",
      tenant_name: "",
      phone: "-",
      monthly_rent: 500,
      status: "rented",
      construction_status: "finished",
      location_override: false,
      location_zone: detectMallShopLocationFromNumber(defaultNum),
      custom_fields: {},
      space_sqm: 45,
      notes: "سنتر بوب",
      contract_image: "",
      id_image: "",
      treasury_account_id: "",
    });
    setIsShopModalOpen(true);
  };

  const handleOpenEditShop = (shop: MallShop) => {
    setEditingShop(shop);
    setShopForm({
      shop_number: shop.shop_number,
      name_ar: shop.name_ar,
      account_number: shop.account_number,
      customer_id: resolveCustomerIdForShop(shop),
      tenant_name: shop.tenant_name,
      phone: shop.phone,
      monthly_rent: shop.monthly_rent,
      status: shop.status,
      construction_status: shop.construction_status || "finished",
      location_override: Boolean(shop.location_override),
      location_zone: resolveMallShopLocation(shop),
      custom_fields: { ...(shop.custom_fields || {}) },
      space_sqm: shop.space_sqm || 40,
      notes: shop.notes || "",
      contract_image: shop.contract?.contract_image || "",
      id_image: shop.contract?.id_image || "",
      treasury_account_id: "",
    });
    setIsShopModalOpen(true);
  };

  const handleSaveShop = () => {
    if (!shopForm.name_ar || !shopForm.shop_number) return;
    const accountCode = String(shopForm.account_number || "").trim();
    if (!/^14[\d-]{4,}$/.test(accountCode)) {
      toast.error("اختر حسابًا صحيحًا من دليل حسابات عملاء المول.");
      return;
    }
    const selectedCustomer = mallCustomers.find(
      (customer: any) => customer.id === shopForm.customer_id,
    );
    if (!selectedCustomer) {
      toast.error("يجب ربط المحل بعميل موجود في دليل العملاء قبل الحفظ.");
      return;
    }
    const conflictingShop = shops.find(
      (shop) =>
        shop.id !== editingShop?.id &&
        String(shop.account_number || "").trim() === accountCode &&
        shop.customer_id &&
        shop.customer_id !== selectedCustomer.id,
    );
    if (conflictingShop) {
      toast.error(
        "الحساب " + accountCode + " مرتبط بالفعل بعميل آخر في المحل " +
          conflictingShop.shop_number + ".",
      );
      return;
    }
    const contractData =
      shopForm.contract_image || shopForm.id_image
        ? {
            start_date: editingShop?.contract?.start_date || new Date().toISOString().split("T")[0],
            end_date:
              editingShop?.contract?.end_date ||
              new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
            deposit_amount: editingShop?.contract?.deposit_amount || shopForm.monthly_rent,
            advance_payment: editingShop?.contract?.advance_payment || 0,
            nationality: editingShop?.contract?.nationality || "مصري",
            id_number: editingShop?.contract?.id_number || "",
            terms: editingShop?.contract?.terms || "",
            contract_image: shopForm.contract_image,
            id_image: shopForm.id_image,
            language: editingShop?.contract?.language || "ar",
            created_at: editingShop?.contract?.created_at || new Date().toISOString(),
          }
        : editingShop?.contract;

    const resolvedLocation = shopForm.location_override
      ? shopForm.location_zone
      : detectMallShopLocationFromNumber(shopForm.shop_number);

    const payload = {
      shop_number: shopForm.shop_number,
      name_ar: shopForm.name_ar,
      account_number: accountCode,
      customer_id: selectedCustomer.id,
      tenant_name: String(shopForm.tenant_name || "").trim() || selectedCustomer.name_ar,
      phone: String(shopForm.phone || "").trim() || selectedCustomer.phone || "-",
      monthly_rent: shopForm.monthly_rent,
      status: shopForm.status,
      construction_status: shopForm.construction_status,
      location_override: shopForm.location_override,
      location_zone: resolvedLocation,
      custom_fields: shopForm.custom_fields,
      space_sqm: shopForm.space_sqm,
      notes: shopForm.notes,
      contract: contractData,
      treasury_account_id: shopForm.treasury_account_id,
    };

    if (editingShop) {
      erpStore.updateMallShop(editingShop.id, payload);
    } else {
      erpStore.addMallShop(payload);
    }
    setIsShopModalOpen(false);
  };

  const handleOpenPayment = (shop: MallShop, monthNum?: number) => {
    const m = monthNum || selectedMonth;
    const monthMatches = payments.filter(
      (p) => p.shop_id === shop.id && p.year === selectedYear && p.month === m,
    );
    const existing = monthMatches.find((p) => !p.voucher_id) || monthMatches[monthMatches.length - 1];
    const totalAlreadyPaid = monthMatches.reduce((sum, p) => sum + Number(p.amount_paid || 0), 0);
    setPaymentForm({
      shop_id: shop.id,
      year: selectedYear,
      month: m,
      amount_due: shop.monthly_rent,
      amount_paid: monthMatches.length > 0 ? totalAlreadyPaid : shop.monthly_rent,
      status:
        monthMatches.length > 0
          ? totalAlreadyPaid >= shop.monthly_rent
            ? "paid"
            : totalAlreadyPaid > 0
              ? "partial"
              : "unpaid"
          : "paid",
      payment_date: existing?.payment_date || new Date().toISOString().split("T")[0],
      payment_method: existing?.payment_method || "bank_transfer",
      receipt_number: existing?.receipt_number || `REC-${Math.floor(1000 + Math.random() * 9000)}`,
      notes: existing?.notes || "",
    });
    setIsPaymentModalOpen(true);
  };

  const handleSavePayment = () => {
    erpStore.recordMallPayment(paymentForm, paymentForm.treasury_account_id);
    setIsPaymentModalOpen(false);
  };

  const handleSaveAndPrintPayment = () => {
    erpStore.recordMallPayment(paymentForm, paymentForm.treasury_account_id);
    const shop = shops.find((s) => s.id === paymentForm.shop_id);
    if (shop) {
      setPrintingPaymentReceipt({
        shop,
        payment: { ...paymentForm },
      });
    }
    setIsPaymentModalOpen(false);
  };

  const handlePrintHTML = (title: string, contentHTML: string) => {
    const htmlDoc = `
      <!DOCTYPE html>
      <html lang="ar" dir="rtl">
        <head>
          <meta charset="utf-8" />
          <title>${title}</title>
          <style>
            @page { size: A4; margin: 12mm; }
            body {
              font-family: 'Cairo', 'Tajawal', system-ui, -apple-system, sans-serif;
              direction: rtl;
              text-align: right;
              padding: 24px;
              color: #111;
              background: #fff;
            }
            .print-container {
              max-width: 780px;
              margin: 0 auto;
              border: 1px solid #cbd5e1;
              padding: 24px;
              border-radius: 12px;
            }
            h2, h3, h4 { color: #0f172a; margin-bottom: 8px; }
            table { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 12px; }
            th, td { border: 1px solid #cbd5e1; padding: 8px; text-align: right; }
            th { background: #f1f5f9; font-weight: bold; }
            .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin: 16px 0; }
            .font-bold { font-weight: bold; }
            .text-primary { color: #059669; }
            .border-b { border-bottom: 1px solid #cbd5e1; padding-bottom: 12px; }
            pre { white-space: pre-wrap; font-family: inherit; font-size: 11px; line-height: 1.6; background: #f8fafc; padding: 12px; border-radius: 8px; border: 1px solid #e2e8f0; }
            .signatures { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 32px; margin-top: 48px; text-align: center; }
            .sig-line { border-bottom: 1px dotted #64748b; margin-top: 48px; width: 160px; margin-left: auto; margin-right: auto; }
          </style>
        </head>
        <body>
          ${contentHTML}
        </body>
      </html>
    `;
    printRawHtml(htmlDoc);
  };

  const exportToExcel = (data: any[], fileName: string) => {
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "التقرير");
    XLSX.writeFile(wb, `${fileName}.xlsx`);
  };

  const printPaymentReceipt = () => {
    if (!printingPaymentReceipt) return;
    const p = printingPaymentReceipt.payment;
    const s = printingPaymentReceipt.shop;
    const html = `
      <div class="print-container">
        <div class="border-b" style="text-align: center;">
          <h2>${p.amount_paid < 0 ? "سند صرف (رد دفعة / مقدم)" : "سند قبض إيجار ومستحقات"}</h2>
          <p style="font-size: 11px; color: #64748b;">مركز التسوق التجاري والحديقة الترفيهية - قسم الإدارة المالية</p>
        </div>
        <div class="grid" style="font-size: 12px; margin-top: 16px;">
          <div><strong>رقم السند:</strong> ${p.receipt_number}</div>
          <div><strong>التاريخ:</strong> ${p.payment_date}</div>
          <div><strong>اسم المستأجر:</strong> ${s.tenant_name || "غير محدد"}</div>
          <div><strong>المحل / الوحدة:</strong> #${s.shop_number} (${s.name_ar})</div>
          <div><strong>عن شهر:</strong> ${MONTHS_AR[p.month - 1]} ${p.year}</div>
          <div><strong>طريقة الدفع:</strong> ${p.payment_method === "cash" ? "نقدي بالخزينة" : p.payment_method === "bank_transfer" ? "تحويل بنكي" : "شيك بنكي"}</div>
        </div>
        <div style="background: #f1f5f9; padding: 16px; border-radius: 8px; text-align: center; margin: 20px 0; border: 1px solid #e2e8f0;">
          <p style="font-size: 12px; margin-bottom: 4px;">${p.amount_paid < 0 ? "مبلغ وقدره (مرتجع):" : "مبلغ وقدره المحصل:"}</p>
          <h3 style="color: ${p.amount_paid < 0 ? "#dc2626" : "#059669"}; font-size: 24px; margin: 0;">$${Math.abs(p.amount_paid).toLocaleString()} USD</h3>
        </div>
        ${p.notes ? `<p><strong>ملاحظات:</strong> ${p.notes}</p>` : ""}
        <div class="signatures">
          <div>
            <p>توقيع المحصل / المسؤول</p>
            <div class="sig-line"></div>
          </div>
          <div>
            <p>توقيع المستلم / المستأجر</p>
            <div class="sig-line"></div>
          </div>
        </div>
      </div>
    `;
    handlePrintHTML(p.amount_paid < 0 ? "سند صرف" : "سند قبض", html);
  };

  const printContractContent = (form: any, shopNum: string) => {
    const lessorDefaults = loadSavedMallLessorDefaults();
    const htmlDoc = buildOfficialMallLeaseContractHtml(
      {
        agreement_date: form.agreement_date || form.start_date,
        lessor_company_name: form.lessor_company_name || lessorDefaults.lessor_company_name,
        lessor_reg_no: form.lessor_reg_no || lessorDefaults.lessor_reg_no,
        lessor_rep_name: form.lessor_rep_name || lessorDefaults.lessor_rep_name,
        lessor_rep_nationality:
          form.lessor_rep_nationality || lessorDefaults.lessor_rep_nationality,
        lessor_rep_id: form.lessor_rep_id || lessorDefaults.lessor_rep_id,
        lessor_rep_capacity: form.lessor_rep_capacity || lessorDefaults.lessor_rep_capacity,
        mall_name: form.mall_name || lessorDefaults.mall_name,
        mall_address: form.mall_address || lessorDefaults.mall_address,
        tenant_name: form.tenant_name,
        tenant_reg_no: form.tenant_reg_no || form.id_number,
        id_number: form.id_number,
        tenant_address: form.tenant_address,
        tenant_rep_name: form.tenant_rep_name || form.authorized_representative,
        authorized_representative: form.authorized_representative,
        tenant_rep_capacity: form.tenant_rep_capacity,
        phone: form.phone,
        shop_number: shopNum,
        custom_shop_name: form.custom_shop_name,
        custom_activity: form.custom_activity,
        floor: form.floor,
        indoor_area: form.indoor_area,
        outdoor_area: form.outdoor_area,
        area: form.area,
        start_date: form.start_date,
        grace_period_days: Number(form.grace_period_days) || 0,
        rent_start_date:
          form.rent_start_date ||
          computeRentStartDate(form.start_date, Number(form.grace_period_days) || 0),
        end_date: form.end_date,
        lease_term: form.lease_term,
        monthly_rent: Number(form.monthly_rent) || 0,
        currency: form.currency || "USD",
        advance_months: Number(form.advance_months) || 0,
        advance_payment: Number(form.advance_payment) || 0,
        deposit_amount: Number(form.deposit_amount) || 0,
        terms: form.terms,
      },
      shopNum,
    );
    printRawHtml(htmlDoc);
  };

  const handleSaveRevenue = () => {
    if (!revenueForm.description || revenueForm.amount <= 0) return;
    erpStore.addMallGardenRevenue({
      ...revenueForm,
      year: selectedYear,
      month: selectedMonth,
    });
    setIsRevenueModalOpen(false);
  };

  const handleSaveExpense = () => {
    if (!expenseForm.title || expenseForm.amount <= 0) return;
    erpStore.addMallGardenExpense({
      ...expenseForm,
      year: selectedYear,
      month: selectedMonth,
    });
    setIsExpenseModalOpen(false);
  };

  return (
    <div className="space-y-6 w-full max-w-7xl mx-auto pb-12" dir="rtl">
      {/* Compact Single-Row Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 shadow-xs">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-500/12 text-blue-600 dark:text-blue-400 border border-blue-500/25">
              <Building2 size={18} />
            </div>
            <h1 className="text-lg sm:text-xl font-black text-foreground">إدارة المول</h1>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <ViewModeToggle mode={viewMode} onChange={setViewMode} />
        </div>
      </div>

      {/* SECTION 1: DEFINITIONS (التعريفات - دليل المحلات والوحدات التجارية) */}
      {activeTab === "definitions" && !isMallSubpageOpen && (
        <div
          className={
            viewMode === "grid"
              ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 animate-in fade-in duration-200"
              : "space-y-3 animate-in fade-in duration-200"
          }
        >
          {hasAnyRequestedPermission(activePerms, ["page_mall_shops"]) && (
            <Card
              data-perm-key="page_mall_shops"
              onClick={() => openMallSubpage("shops")}
              className="group cursor-pointer rounded-2xl border border-border/80 bg-card p-5 hover:border-primary/50 hover:shadow-md transition flex items-center justify-between gap-4"
            >
              <div className="flex items-center gap-3.5">
                <div className="rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 p-3">
                  <Building2 size={22} />
                </div>
                <h3 className="font-black text-base text-foreground group-hover:text-primary transition-colors">
                  دليل المحلات والوحدات التجارية
                </h3>
              </div>
              <Badge variant="secondary" className="font-bold">
                {totalShops} وحدة
              </Badge>
            </Card>
          )}

          {hasAnyRequestedPermission(activePerms, ["page_mall_edit_shops"]) && (
            <Card
              data-perm-key="page_mall_edit_shops"
              onClick={() => openMallSubpage("edit_shops")}
              className="group cursor-pointer rounded-2xl border border-indigo-500/30 bg-card p-5 hover:border-indigo-500 hover:shadow-md transition flex items-center justify-between gap-4"
            >
              <div className="flex items-center gap-3.5">
                <div className="rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 p-3">
                  <Edit size={22} />
                </div>
                <div>
                  <h3 className="font-black text-base text-foreground group-hover:text-indigo-600 transition-colors">
                    تعديل بيانات المحلات والحقول المخصصة
                  </h3>
                  <p className="text-[11px] text-muted-foreground font-semibold mt-0.5">
                    الأرقام التسلسلية، حالة الإنشاء، المواقع التلقائية، ومنشئ الحقول المخصصة
                  </p>
                </div>
              </div>
              <Badge variant="outline" className="font-bold border-indigo-200 text-indigo-700">
                إدارة شاملة
              </Badge>
            </Card>
          )}
        </div>
      )}

      {activeTab === "definitions" && isMallSubpageOpen && tabParam === "edit_shops" && (
        <EditShopDataAdminPanel
          shops={shops}
          customFields={customFields}
          onRefresh={() => {}}
          onOpenAddShopModal={handleOpenAddShop}
        />
      )}

      {activeTab === "definitions" && isMallSubpageOpen && tabParam !== "edit_shops" && (
        <div className="space-y-4 animate-in fade-in duration-200">
          <div className="flex flex-col lg:flex-row items-center justify-between gap-4 bg-card p-4 rounded-2xl border border-border">
            <div className="relative w-full lg:w-80">
              <Search className="absolute right-3 top-2.5 text-muted-foreground" size={18} />
              <Input
                placeholder="بحث برقم المحل، المسلسل، اسم النشاط، أو المستأجر..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pr-10 rounded-xl"
              />
            </div>
            <div className="flex items-center gap-3 w-full lg:w-auto justify-end flex-wrap">
              <Select value={filterStatus} onValueChange={setFilterStatus}>
                <SelectTrigger className="w-[150px] rounded-xl font-bold">
                  <SelectValue placeholder="حالة المحل" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">كل الحالات ({totalShops})</SelectItem>
                  <SelectItem value="rented">مؤجر ({rentedShops})</SelectItem>
                  <SelectItem value="vacant">فارغ ({vacantShops})</SelectItem>
                  <SelectItem value="maintenance">صيانة ({maintenanceShops})</SelectItem>
                </SelectContent>
              </Select>
              <Button
                variant="outline"
                onClick={() => openMallSubpage("edit_shops")}
                className="font-bold gap-1.5 rounded-xl text-xs h-10 cursor-pointer border-indigo-200 text-indigo-700 hover:bg-indigo-50"
              >
                <Edit size={15} />
                تعديل بيانات المحلات والحقول المخصصة
              </Button>
              <Button
                variant="save"
                onClick={handleOpenAddShop}
                className="font-bold gap-1.5 rounded-xl text-xs h-10 cursor-pointer"
              >
                <Plus size={15} />
                إضافة محل جديد
              </Button>
              <Button
                onClick={() => {
                  const rep = erpStore.syncMallShops(true);
                  toast.success(
                    `تمت المزامنة الآمنة: إجمالي المحلات المعتمدة ${rep.finalCount} محل دون المساس بأي عقود أو مدفوعات`,
                  );
                }}
                variant="edit"
                className="font-bold gap-2 rounded-xl text-xs h-10 cursor-pointer"
              >
                <Building2 size={15} />
                مزامنة المحلات ({totalShops} محل)
              </Button>
            </div>
          </div>

          {viewMode === "grid" ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredShops.map((shop) => (
                <Card
                  key={shop.id}
                  className="border border-border/80 bg-card rounded-2xl shadow-xs hover:shadow-md transition flex flex-col justify-between overflow-hidden"
                >
                  <CardHeader className="pb-3 border-b border-border/60 bg-muted/20">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-black bg-primary/10 text-primary px-3 py-1 rounded-full border border-primary/20">
                          محل #{shop.shop_number}
                        </span>
                        <span className="text-[10px] font-mono font-bold bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded border border-indigo-200">
                          {shop.serial_number || "SHP"}
                        </span>
                      </div>
                      <span
                        className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                          shop.status === "rented"
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : shop.status === "vacant"
                              ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                              : "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                        }`}
                      >
                        {shop.status === "rented"
                          ? "مؤجر"
                          : shop.status === "vacant"
                            ? "فارغ"
                            : "صيانة"}
                      </span>
                    </div>
                    <CardTitle className="text-base font-black text-foreground mt-2 line-clamp-1">
                      {shop.name_ar}
                    </CardTitle>
                  </CardHeader>

                  <CardContent className="py-4 space-y-2.5 flex-1 text-xs">
                    <div className="flex items-center justify-between text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <User size={14} /> المستأجر:
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setReportShopId(shop.id);
                          setIsStatusReportModalOpen(true);
                        }}
                        className="app-link underline font-black text-indigo-600 dark:text-indigo-400 cursor-pointer"
                        title="اضغط لعرض كشف حساب المستأجر والدفعات"
                      >
                        {shop.tenant_name || "غير محدد"} (#{shop.account_number})
                      </button>
                    </div>
                    <div className="flex items-center justify-between text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <Phone size={14} /> الهاتف:
                      </span>
                      <span className="font-bold text-foreground" dir="ltr">
                        {shop.phone || "-"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <Layers size={14} /> المساحة والموقع:
                      </span>
                      <span className="font-bold text-foreground">
                        {shop.space_sqm || 0} م٢ |{" "}
                        {MALL_SHOP_LOCATION_LABELS[resolveMallShopLocation(shop)]?.ar}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-muted-foreground">
                      <span>حالة الإنشاء:</span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                          MALL_SHOP_CONSTRUCTION_LABELS[shop.construction_status || "finished"]
                            ?.badgeClass
                        }`}
                      >
                        {
                          MALL_SHOP_CONSTRUCTION_LABELS[shop.construction_status || "finished"]
                            ?.ar
                        }
                      </span>
                    </div>
                    {getShopCustomFieldsDisplayList(shop, customFields).some((f) => f.hasValue) && (
                      <div className="flex flex-wrap gap-1 pt-1 border-t border-border/40">
                        {getShopCustomFieldsDisplayList(shop, customFields)
                          .filter((f) => f.hasValue)
                          .map((item) => (
                            <span
                              key={item.field.id}
                              className="inline-flex items-center gap-1 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800 border border-indigo-200"
                            >
                              {item.label}: {item.value}
                            </span>
                          ))}
                      </div>
                    )}
                    <div className="flex items-center justify-between pt-2 border-t border-border/60">
                      <span className="text-muted-foreground font-bold">القيمة التعاقدية:</span>
                      <span className="font-black text-base text-primary">
                        ${shop.monthly_rent.toLocaleString()}
                      </span>
                    </div>
                  </CardContent>

                  <div className="p-3 bg-muted/20 border-t border-border/60 flex items-center justify-between gap-2 flex-wrap">
                    <Button
                      variant="edit"
                      size="sm"
                      className="flex-1 h-8 text-xs font-bold gap-1 rounded-xl cursor-pointer"
                      onClick={() => handleOpenEditShop(shop)}
                    >
                      <Edit size={14} />
                      تعديل البيانات
                    </Button>
                    <Button
                      size="sm"
                      variant="print"
                      className="h-8 text-xs font-bold gap-1 rounded-xl cursor-pointer"
                      onClick={() => setViewingContractShop(shop)}
                    >
                      <Paperclip size={14} />
                      العقد والمرفقات
                    </Button>
                    <Button
                      variant="delete"
                      size="icon"
                      className="h-8 w-8 rounded-xl cursor-pointer"
                      onClick={() => setShopToDelete(shop)}
                    >
                      <Trash2 size={14} />
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          ) : (
            <Card className="border border-border/80 bg-card rounded-2xl shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-muted/50 border-b border-border text-muted-foreground font-bold">
                    <tr>
                      <th className="p-3">رقم المحل</th>
                      <th className="p-3">النشاط التجاري</th>
                      <th className="p-3">المستأجر (اضغط لكشف الحساب)</th>
                      <th className="p-3">الهاتف</th>
                      <th className="p-3">المساحة</th>
                      <th className="p-3">القيمة التعاقدية</th>
                      <th className="p-3">الحالة</th>
                      <th className="p-3 text-center">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {filteredShops.map((shop) => (
                      <tr key={shop.id} className="hover:bg-muted/30 transition">
                        <td className="p-3 font-black text-foreground">#{shop.shop_number}</td>
                        <td className="p-3 font-bold text-foreground">{shop.name_ar}</td>
                        <td className="p-3 font-bold text-foreground">
                          <button
                            type="button"
                            onClick={() => {
                              setReportShopId(shop.id);
                              setIsStatusReportModalOpen(true);
                            }}
                            className="app-link underline font-black text-indigo-600 dark:text-indigo-400 cursor-pointer"
                            title="اضغط لعرض كشف حساب المستأجر والدفعات"
                          >
                            {shop.tenant_name || "غير محدد"} (#{shop.account_number})
                          </button>
                        </td>
                        <td className="p-3 font-mono" dir="ltr">
                          {shop.phone || "-"}
                        </td>
                        <td className="p-3">{shop.space_sqm || 0} م٢</td>
                        <td className="p-3 font-mono font-black text-primary">
                          ${shop.monthly_rent.toLocaleString()}
                        </td>
                        <td className="p-3">
                          <span
                            className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                              shop.status === "rented"
                                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                : shop.status === "vacant"
                                  ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                  : "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                            }`}
                          >
                            {shop.status === "rented"
                              ? "مؤجر"
                              : shop.status === "vacant"
                                ? "فارغ"
                                : "صيانة"}
                          </span>
                        </td>
                        <td className="p-3 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <Button
                              variant="edit"
                              size="sm"
                              className="h-7 px-2.5 text-xs font-bold rounded-lg cursor-pointer"
                              onClick={() => handleOpenEditShop(shop)}
                            >
                              تعديل
                            </Button>
                            <Button
                              variant="print"
                              size="sm"
                              className="h-7 px-2.5 text-xs font-bold rounded-lg cursor-pointer"
                              onClick={() => setViewingContractShop(shop)}
                            >
                              المرفقات
                            </Button>
                            <Button
                              variant="delete"
                              size="icon"
                              className="h-7 w-7 rounded-lg cursor-pointer"
                              onClick={() => setShopToDelete(shop)}
                            >
                              <Trash2 size={13} />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* SECTION 2: OPERATIONS (العمليات - إبرام وتجديد وفسخ العقود ومتابعة الإشغال) */}
      {activeTab === "operations" && !isMallSubpageOpen && (
        <div className="space-y-6 animate-in fade-in duration-200">
          {/* Operational Actions */}
          <div
            className={
              viewMode === "grid"
                ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
                : "space-y-3"
            }
          >
            {hasAnyRequestedPermission(activePerms, ["page_mall_contracts"]) && (
              <Card
                data-perm-key="page_mall_contracts"
                onClick={() => openMallSubpage("contracts")}
                className="group cursor-pointer rounded-2xl border border-border/80 bg-card p-5 hover:border-indigo-500/50 hover:shadow-md transition flex items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3.5">
                  <div className="rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 p-3">
                    <Building2 size={22} />
                  </div>
                  <h3 className="font-black text-base text-foreground group-hover:text-indigo-600 transition-colors underline">
                    عقود الإيجار السارية والوحدات المشغولة
                  </h3>
                </div>
                <Badge variant="outline" className="font-bold">
                  {rentedShops} عقد
                </Badge>
              </Card>
            )}

            {hasAnyRequestedPermission(activePerms, ["page_mall_new_contract"]) && (
              <Card
                data-perm-key="page_mall_new_contract"
                onClick={() => setIsContractModalOpen(true)}
                className="group cursor-pointer rounded-2xl border border-border/80 bg-card p-5 hover:border-emerald-500/50 hover:shadow-md transition flex items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3.5">
                  <div className="rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 p-3">
                    <FileText size={22} />
                  </div>
                  <h3 className="font-black text-base text-foreground group-hover:text-emerald-600 transition-colors underline">
                    عمل عقد إيجار جديد أو تجديد عقد
                  </h3>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {contractDrafts.length > 0 && (
                    <Badge className="font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/20">
                      {contractDrafts.length} مسودة
                    </Badge>
                  )}
                  <Badge variant="outline" className="font-bold">
                    إبرام عقد
                  </Badge>
                </div>
              </Card>
            )}

            {hasAnyRequestedPermission(activePerms, ["page_mall_terminate_contract"]) && (
              <Card
                data-perm-key="page_mall_terminate_contract"
                onClick={() => setIsTerminationModalOpen(true)}
                className="group cursor-pointer rounded-2xl border border-border/80 bg-card p-5 hover:border-rose-500/50 hover:shadow-md transition flex items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3.5">
                  <div className="rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 p-3">
                    <XCircle size={22} />
                  </div>
                  <h3 className="font-black text-base text-foreground group-hover:text-rose-600 transition-colors underline">
                    فسخ تعاقد وإخلاء وحدة
                  </h3>
                </div>
                <Badge variant="outline" className="font-bold">
                  إخلاء
                </Badge>
              </Card>
            )}

            {hasAnyRequestedPermission(activePerms, ["page_mall_archive"]) && (
              <Card
                data-perm-key="page_mall_archive"
                onClick={() => setIsArchiveModalOpen(true)}
                className="group cursor-pointer rounded-2xl border border-border/80 bg-card p-5 hover:border-blue-500/50 hover:shadow-md transition flex items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3.5">
                  <div className="rounded-xl bg-blue-500/15 text-blue-600 dark:text-blue-400 p-3">
                    <Archive size={22} />
                  </div>
                  <h3 className="font-black text-base text-foreground group-hover:text-blue-600 transition-colors underline">
                    أرشيف العقود المفسوخة ({terminatedArchive.length})
                  </h3>
                </div>
                <Badge variant="outline" className="font-bold">
                  الأرشيف
                </Badge>
              </Card>
            )}
          </div>
        </div>
      )}

      {activeTab === "operations" && isMallSubpageOpen && (() => {
        const activeRentedContracts = filteredShops.filter((s) => s.status === "rented");
        const bulkEligibleCount = selectBulkWhatsAppRecipients(shops).eligible.length;

        const renderContractActions = (shop: MallShop) => (
          <div className="flex items-center justify-center gap-1.5 flex-wrap">
            <Button
              size="sm"
              variant="edit"
              className="h-7 px-2.5 text-xs font-bold rounded-lg cursor-pointer"
              onClick={() => {
                handleSelectShopForContract(shop.id);
                setIsContractModalOpen(true);
              }}
            >
              <Edit size={12} className="ml-1" />
              تعديل / تجديد العقد
            </Button>
            <Button
              size="sm"
              variant="print"
              className="h-7 px-2.5 text-xs font-bold rounded-lg cursor-pointer"
              onClick={() => setViewingContractShop(shop)}
            >
              <Eye size={12} className="ml-1" />
              عرض العقد
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  size="sm"
                  variant="excel"
                  className="h-7 px-2 text-xs font-bold rounded-lg cursor-pointer"
                >
                  <MessageCircle size={12} className="ml-1" />
                  واتساب
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-44 rounded-xl font-bold text-xs">
                <DropdownMenuItem
                  className="cursor-pointer"
                  onClick={() => handleSendWhatsApp(shop, "renewal")}
                >
                  تجديد العقد
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="cursor-pointer"
                  onClick={() => handleSendWhatsApp(shop, "welcome")}
                >
                  رسالة ترحيب
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="cursor-pointer text-destructive"
                  onClick={() => handleSendWhatsApp(shop, "violation")}
                >
                  إنذار مخالفة
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              size="sm"
              variant="delete"
              className="h-7 px-2.5 text-xs font-bold rounded-lg cursor-pointer"
              onClick={() => {
                setTerminationForm({
                  shop_id: shop.id,
                  refund_amount: shop.contract?.deposit_amount || 0,
                  termination_image: "",
                  notes: "",
                });
                setIsTerminationModalOpen(true);
              }}
            >
              <XCircle size={12} className="ml-1" />
              فسخ
            </Button>
          </div>
        );

        return (
          <div className="space-y-6 animate-in fade-in duration-200">
            {/* Active Contracts View (Grid Cards & List Table) */}
            <Card className="border border-border/80 bg-card rounded-2xl shadow-xs overflow-hidden">
              <CardHeader className="p-4 space-y-3 border-b border-border/60">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <CardTitle className="text-base font-black text-foreground">
                    عقود الإيجار السارية والوحدات المشغولة ({rentedShops})
                  </CardTitle>
                  <div className="relative w-full sm:w-72">
                    <Search size={15} className="absolute right-3 top-2.5 text-muted-foreground" />
                    <Input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="بحث برقم المحل أو اسم المستأجر..."
                      className="pr-9 h-9 text-xs rounded-xl"
                    />
                  </div>
                </div>

                {/* Right-aligned toolbar: Grid/List Toggle + Bulk WhatsApp Messages */}
                <div className="flex items-center justify-start gap-2.5 flex-wrap pt-1">
                  <ViewModeToggle mode={viewMode} onChange={setViewMode} />
                  <Button
                    type="button"
                    size="sm"
                    variant="excel"
                    onClick={() => setIsBulkWhatsAppOpen(true)}
                    data-testid="bulk-whatsapp-trigger"
                    className="h-9 px-3.5 text-xs font-black rounded-xl cursor-pointer gap-1.5 shadow-2xs"
                  >
                    <MessageCircle size={14} />
                    <span>رسائل واتساب جماعية</span>
                    <Badge
                      variant="secondary"
                      className="text-[10px] px-1.5 py-0 font-mono bg-background/80 text-foreground"
                    >
                      {bulkEligibleCount}
                    </Badge>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setIsWhatsAppTestDialogOpen(true)}
                    data-testid="whatsapp-api-test-trigger"
                    className="h-9 px-3 text-xs font-bold rounded-xl cursor-pointer gap-1.5"
                  >
                    <MessageCircle size={14} />
                    اختبار Cloud API
                  </Button>
                </div>
              </CardHeader>

              {viewMode === "grid" ? (
                <CardContent className="p-4" data-testid="mall-contracts-grid-view">
                  {activeRentedContracts.length === 0 ? (
                    <div className="text-center py-10 text-sm text-muted-foreground">
                      لا توجد عقود مطابقة للبحث
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                      {activeRentedContracts.map((shop) => (
                        <Card
                          key={shop.id}
                          className="rounded-2xl border border-border/80 bg-card hover:border-indigo-500/45 hover:shadow-md transition flex flex-col justify-between overflow-hidden"
                        >
                          <div className="p-4 space-y-3">
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 font-black text-xs border border-indigo-500/20">
                                  #{shop.shop_number}
                                </div>
                                <div className="min-w-0">
                                  <h3 className="font-black text-sm text-foreground truncate">
                                    {shop.name_ar}
                                  </h3>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setReportShopId(shop.id);
                                      setIsStatusReportModalOpen(true);
                                    }}
                                    className="app-link underline font-bold text-xs text-indigo-600 dark:text-indigo-400 cursor-pointer text-right block truncate max-w-full"
                                    title="اضغط لعرض كشف حساب المستأجر والدفعات"
                                  >
                                    {shop.tenant_name || "غير محدد"} (#{shop.account_number})
                                  </button>
                                </div>
                              </div>
                              <Badge className="bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 font-mono font-black text-xs shrink-0">
                                ${shop.monthly_rent.toLocaleString()}
                              </Badge>
                            </div>

                            <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted/40 border border-border/60 p-2.5 text-[11px]">
                              <div>
                                <span className="text-muted-foreground block font-semibold">
                                  بداية العقد
                                </span>
                                <span className="font-mono font-bold text-foreground">
                                  {shop.contract?.start_date || "-"}
                                </span>
                              </div>
                              <div>
                                <span className="text-muted-foreground block font-semibold">
                                  نهاية العقد
                                </span>
                                <span className="font-mono font-bold text-foreground">
                                  {shop.contract?.end_date || "-"}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center justify-between text-[11px] text-muted-foreground px-0.5">
                              <span className="inline-flex items-center gap-1 font-mono">
                                <Phone size={12} className="text-emerald-600" />
                                <span dir="ltr">{shop.phone && shop.phone !== "-" ? shop.phone : "لا يوجد هاتف"}</span>
                              </span>
                              <Badge variant="outline" className="text-[10px] font-bold">
                                عقد سارٍ
                              </Badge>
                            </div>
                          </div>

                          <div className="p-3 bg-muted/25 border-t border-border/60">
                            {renderContractActions(shop)}
                          </div>
                        </Card>
                      ))}
                    </div>
                  )}
                </CardContent>
              ) : (
                <CardContent className="p-0 overflow-x-auto" data-testid="mall-contracts-list-view">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-muted/50 border-b border-border text-muted-foreground font-bold">
                      <tr>
                        <th className="p-3">رقم المحل</th>
                        <th className="p-3">النشاط التجاري</th>
                        <th className="p-3">المستأجر (اضغط لكشف الحساب)</th>
                        <th className="p-3">بداية العقد</th>
                        <th className="p-3">نهاية العقد</th>
                        <th className="p-3">القيمة التعاقدية</th>
                        <th className="p-3 text-center">إدارة العقد</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {activeRentedContracts.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="text-center py-10 text-muted-foreground">
                            لا توجد عقود مطابقة للبحث
                          </td>
                        </tr>
                      ) : (
                        activeRentedContracts.map((shop) => (
                          <tr key={shop.id} className="hover:bg-muted/30 transition">
                            <td className="p-3 font-black text-foreground">#{shop.shop_number}</td>
                            <td className="p-3 font-bold text-foreground">{shop.name_ar}</td>
                            <td className="p-3 font-bold text-foreground">
                              <button
                                type="button"
                                onClick={() => {
                                  setReportShopId(shop.id);
                                  setIsStatusReportModalOpen(true);
                                }}
                                className="app-link underline font-black text-indigo-600 dark:text-indigo-400 cursor-pointer"
                                title="اضغط لعرض كشف حساب المستأجر والدفعات"
                              >
                                {shop.tenant_name || "غير محدد"} (#{shop.account_number})
                              </button>
                            </td>
                            <td className="p-3 font-mono text-muted-foreground">
                              {shop.contract?.start_date || "-"}
                            </td>
                            <td className="p-3 font-mono text-muted-foreground">
                              {shop.contract?.end_date || "-"}
                            </td>
                            <td className="p-3 font-mono font-black text-primary">
                              ${shop.monthly_rent.toLocaleString()}
                            </td>
                            <td className="p-3 text-center">{renderContractActions(shop)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </CardContent>
              )}
            </Card>
          </div>
        );
      })()}

      {/* SECTION 3: REPORTS (التقارير - تقارير الإشغال وحالة المحلات والعقود) */}
      {activeTab === "reports" && !isMallSubpageOpen && (
        <div
          className={
            viewMode === "grid"
              ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 animate-in fade-in duration-200"
              : "space-y-3 animate-in fade-in duration-200"
          }
        >
          {hasAnyRequestedPermission(activePerms, ["page_mall_reports"]) && (
            <Card
              data-perm-key="page_mall_reports"
              onClick={() => openMallSubpage("rep_occupancy")}
              className="group cursor-pointer rounded-2xl border border-border/80 bg-card p-5 hover:border-emerald-500/50 hover:shadow-md transition flex items-center justify-between gap-4"
            >
              <div className="flex items-center gap-3.5">
                <div className="rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 p-3">
                  <FileSpreadsheet size={22} />
                </div>
                <h3 className="font-black text-base text-foreground group-hover:text-emerald-600 transition-colors underline">
                  تقرير حالة المول ونسب الإشغال والعقود
                </h3>
              </div>
              <Badge variant="outline" className="font-bold">
                {totalShops} وحدة
              </Badge>
            </Card>
          )}
        </div>
      )}

      {activeTab === "reports" && isMallSubpageOpen && (
        <div className="space-y-6 animate-in fade-in duration-200">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <h2 className="text-base font-black text-foreground">
                تقارير حالة المول ونسب الإشغال ومتابعة تحصيل الإيجارات
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                مرتبط تلقائياً بسندات القبض وحسابات المحلات وإيراد إيجارات المول
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 bg-card border border-border rounded-xl px-2.5 h-9">
                <span className="text-[11px] font-bold text-muted-foreground">شهر التقرير:</span>
                <input
                  type="month"
                  value={reportDate.slice(0, 7)}
                  onChange={(e) => {
                    if (e.target.value) {
                      setReportDate(`${e.target.value}-01`);
                    }
                  }}
                  dir="ltr"
                  aria-label="شهر التقرير"
                  className="bg-transparent text-xs font-mono font-bold text-foreground focus:outline-none"
                />
              </div>
              <Button
                variant="print"
                onClick={() => {
                  setReportShopId("all");
                  setIsStatusReportModalOpen(true);
                }}
                className="font-bold gap-1.5 rounded-xl text-xs h-9 cursor-pointer"
              >
                <Printer size={15} />
                طباعة تقرير حالة المول
              </Button>
              <Button
                variant="excel"
                onClick={() =>
                  exportToExcel(
                    reportData.rows.map((r) => {
                      const shopObj = shops.find((s) => s.id === r.id);
                      const baseRow: Record<string, any> = {
                        "المسلسل الدائم": r.serialNumber || "-",
                        "رقم المحل": r.shopNumber,
                        "رقم الحساب": r.accountNumber || "-",
                        "النشاط التجاري": r.shopName,
                        الموقع: r.locationText || "-",
                        "حالة الإنشاء والتجهيز": r.constructionStatusText || "مشطب",
                        المستأجر: r.tenant || "-",
                        الهاتف: r.phone || "-",
                        "حالة الإشغال": r.statusText,
                        "الإيجار التعاقدي ($)": r.monthlyRent,
                        "المسدد للشهر ($)": r.amountPaid,
                        "المتبقي للشهر ($)": r.outstanding,
                        "تفاصيل السداد والسند": r.paymentDetails,
                        "بداية العقد": shopObj?.contract?.start_date || "-",
                        "نهاية العقد": shopObj?.contract?.end_date || "-",
                      };
                      r.customFieldsList.forEach((cf) => {
                        baseRow[cf.label] = cf.value;
                      });
                      return baseRow;
                    }),
                    `mall_rent_report_${reportDate.slice(0, 7)}`,
                  )
                }
                className="font-bold gap-1.5 rounded-xl text-xs h-9 cursor-pointer"
              >
                <FileSpreadsheet size={15} />
                تصدير إلى Excel
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="border border-border/80 bg-card rounded-2xl p-5 shadow-xs">
              <span className="text-xs font-bold text-muted-foreground">إجمالي الوحدات</span>
              <h3 className="text-2xl font-black text-foreground mt-2 font-mono">{totalShops}</h3>
            </Card>
            <Card className="border border-border/80 bg-card rounded-2xl p-5 shadow-xs">
              <span className="text-xs font-bold text-muted-foreground">الوحدات المؤجرة</span>
              <h3 className="text-2xl font-black text-emerald-600 mt-2 font-mono">{rentedShops}</h3>
            </Card>
            <Card className="border border-border/80 bg-card rounded-2xl p-5 shadow-xs">
              <span className="text-xs font-bold text-muted-foreground">الوحدات الشاغرة</span>
              <h3 className="text-2xl font-black text-amber-600 mt-2 font-mono">{vacantShops}</h3>
            </Card>
            <Card className="border border-border/80 bg-card rounded-2xl p-5 shadow-xs">
              <span className="text-xs font-bold text-muted-foreground">
                العقود المفسوخة المؤرشفة
              </span>
              <h3 className="text-2xl font-black text-rose-600 mt-2 font-mono">
                {terminatedArchive.length}
              </h3>
            </Card>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="border border-indigo-200/80 dark:border-indigo-900/50 bg-indigo-50/40 dark:bg-indigo-950/20 rounded-2xl p-5 shadow-xs">
              <span className="text-xs font-bold text-muted-foreground">
                إجمالي الإيجار المستحق ({reportData.reportMonth}/{reportData.reportYear})
              </span>
              <h3 className="text-2xl font-black text-indigo-700 dark:text-indigo-300 mt-2 font-mono">
                ${reportData.totalRent.toLocaleString()}
              </h3>
            </Card>
            <Card className="border border-emerald-200/80 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/20 rounded-2xl p-5 shadow-xs">
              <span className="text-xs font-bold text-muted-foreground">
                المحصل فعلياً (شامل السندات)
              </span>
              <h3 className="text-2xl font-black text-emerald-700 dark:text-emerald-300 mt-2 font-mono">
                ${reportData.totalPaid.toLocaleString()}
              </h3>
            </Card>
            <Card className="border border-rose-200/80 dark:border-rose-900/50 bg-rose-50/40 dark:bg-rose-950/20 rounded-2xl p-5 shadow-xs">
              <span className="text-xs font-bold text-muted-foreground">
                المتبقي / المتأخرات للشهر
              </span>
              <h3 className="text-2xl font-black text-rose-700 dark:text-rose-300 mt-2 font-mono">
                ${reportData.totalOutstanding.toLocaleString()}
              </h3>
            </Card>
            <Card className="border border-border/80 bg-card rounded-2xl p-5 shadow-xs">
              <span className="text-xs font-bold text-muted-foreground">نسبة تحصيل الشهر</span>
              <h3 className="text-2xl font-black text-primary mt-2 font-mono">
                {reportData.totalRent > 0
                  ? Math.round((reportData.totalPaid / reportData.totalRent) * 100)
                  : 0}
                %
              </h3>
            </Card>
          </div>

          <Card className="border border-border/80 bg-card rounded-2xl shadow-xs overflow-hidden">
            <CardHeader className="p-4 border-b border-border/60 flex flex-row items-center justify-between flex-wrap gap-2">
              <CardTitle className="text-base font-black text-foreground">
                البيان الشامل لوحدات وعقود المول وتحصيل الإيجارات ({reportData.rows.length})
              </CardTitle>
              <span className="text-xs font-mono font-bold text-muted-foreground">
                فترة التقرير: {reportData.reportMonth}/{reportData.reportYear}
              </span>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-muted/50 border-b border-border text-muted-foreground font-bold">
                  <tr>
                    <th className="p-3">رقم المحل</th>
                    <th className="p-3">النشاط التجاري</th>
                    <th className="p-3">المستأجر والحساب (اضغط لكشف الحساب)</th>
                    <th className="p-3">الحالة</th>
                    <th className="p-3">الإيجار الشهري</th>
                    <th className="p-3">المسدد للشهر</th>
                    <th className="p-3">المتبقي للشهر</th>
                    <th className="p-3">تفاصيل السداد / السند</th>
                    <th className="p-3 text-center">التحصيل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {reportData.rows.map((row) => (
                    <tr key={row.id} className="hover:bg-muted/30 transition">
                      <td className="p-3 font-black text-foreground">#{row.shopNumber}</td>
                      <td className="p-3 font-bold text-foreground">{row.shopName}</td>
                      <td className="p-3 text-foreground">
                        <button
                          type="button"
                          onClick={() => {
                            setReportShopId(row.id);
                            setIsStatusReportModalOpen(true);
                          }}
                          className="app-link underline font-black text-indigo-600 dark:text-indigo-400 cursor-pointer text-right"
                          title="اضغط لعرض كشف حساب المستأجر والدفعات"
                        >
                          {row.tenant} (#{row.accountNumber})
                        </button>
                      </td>
                      <td className="p-3">
                        <span
                          className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                            row.status === "rented"
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                              : row.status === "vacant"
                                ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                : "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                          }`}
                        >
                          {row.statusText}
                        </span>
                      </td>
                      <td className="p-3 font-mono font-black text-primary">
                        ${row.monthlyRent.toLocaleString()}
                      </td>
                      <td className="p-3 font-mono font-black text-emerald-600">
                        ${row.amountPaid.toLocaleString()}
                      </td>
                      <td
                        className={`p-3 font-mono font-black ${
                          row.outstanding > 0 ? "text-rose-600" : "text-muted-foreground"
                        }`}
                      >
                        ${row.outstanding.toLocaleString()}
                      </td>
                      <td className="p-3 text-[11px] text-muted-foreground max-w-[240px]">
                        {row.paymentDetails}
                      </td>
                      <td className="p-3 text-center">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            navigate({
                              to: "/admin/ledger",
                              search: {
                                tab: "vouchers",
                                dept: "mall",
                                type: "receipt",
                                shopId: row.id,
                              } as any,
                            })
                          }
                          className="h-7 px-2.5 text-[11px] font-bold rounded-lg gap-1 cursor-pointer border-indigo-300 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/30"
                        >
                          <Receipt size={12} />
                          قبض بالسندات
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      )}

      {/* SHOP ADD/EDIT MODAL */}
      <Dialog open={isShopModalOpen} onOpenChange={setIsShopModalOpen}>
        <DialogContent className="flex flex-col max-w-lg max-h-[90dvh] overflow-hidden p-0 gap-0 text-right">
          <DialogHeader className="shrink-0 border-b border-border px-5 pt-5 pb-3.5 text-right">
            <DialogTitle className="text-lg font-black text-foreground pe-6">
              {editingShop ? "تعديل بيانات المحل التجاري" : "إضافة محل تجاري جديد"}
            </DialogTitle>
          </DialogHeader>

          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground">رقم المحل/الوحدة *</label>
                <Input
                  value={shopForm.shop_number}
                  onChange={(e) => setShopForm({ ...shopForm, shop_number: e.target.value })}
                  placeholder="مثال: D33"
                  className="rounded-xl font-bold"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground">حساب المحل في دليل الحسابات *</label>
                <Select
                  value={shopForm.account_number}
                  onValueChange={(value) => setShopForm({ ...shopForm, account_number: value })}
                >
                  <SelectTrigger className="rounded-xl font-mono">
                    <SelectValue placeholder="اختر حساب المحل" />
                  </SelectTrigger>
                  <SelectContent>
                    {shopAccountOptions.map((account: any) => (
                      <SelectItem key={account.code} value={String(account.code)}>
                        {account.code} — {account.name_ar || account.name_en || "حساب عميل"}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-foreground">اسم النشاط التجاري *</label>
              <Input
                value={shopForm.name_ar}
                onChange={(e) => setShopForm({ ...shopForm, name_ar: e.target.value })}
                placeholder="مثال: صيدلية / مطعم / عطور"
                className="rounded-xl font-bold"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-foreground">العميل المرتبط في دليل العملاء *</label>
              <Select
                value={shopForm.customer_id}
                onValueChange={(customerId) => {
                  const customer = mallCustomers.find((item: any) => item.id === customerId);
                  setShopForm((prev) => ({
                    ...prev,
                    customer_id: customerId,
                    tenant_name: customer?.name_ar || prev.tenant_name,
                    phone: customer?.phone || prev.phone,
                  }));
                }}
              >
                <SelectTrigger className="rounded-xl">
                  <SelectValue placeholder="اختر العميل المرتبط بالمحل" />
                </SelectTrigger>
                <SelectContent>
                  {mallCustomers.map((customer: any) => (
                    <SelectItem key={customer.id} value={String(customer.id)}>
                      {customer.name_ar}
                      {customer.company ? " — " + customer.company : ""}
                      {customer.account_code ? " • " + customer.account_code : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">
                سيتم حفظ حساب المحل ورابط العميل معًا. إذا لم يظهر العميل، أضفه أولًا من دليل العملاء.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground">اسم المستأجر</label>
                <Input
                  value={shopForm.tenant_name}
                  onChange={(e) => setShopForm({ ...shopForm, tenant_name: e.target.value })}
                  placeholder="اسم المستأجر"
                  className="rounded-xl"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground">
                  كود الدولة ورقم الهاتف (واتساب)
                </label>
                <PhoneWithCountryCodeInput
                  value={shopForm.phone}
                  onChange={(combined) => setShopForm({ ...shopForm, phone: combined })}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground">الإيجار الشهري ($) *</label>
                <Input
                  type="number"
                  value={shopForm.monthly_rent}
                  onChange={(e) =>
                    setShopForm({ ...shopForm, monthly_rent: Number(e.target.value) })
                  }
                  className="rounded-xl font-bold text-emerald-600"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground">حالة المحل</label>
                <Select
                  value={shopForm.status}
                  onValueChange={(v: any) => setShopForm({ ...shopForm, status: v })}
                >
                  <SelectTrigger className="rounded-xl font-bold">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="rented">مؤجر</SelectItem>
                    <SelectItem value="vacant">فارغ</SelectItem>
                    <SelectItem value="maintenance">صيانة</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground">حالة الإنشاء والتجهيز</label>
                <select
                  value={shopForm.construction_status}
                  onChange={(e) =>
                    setShopForm({
                      ...shopForm,
                      construction_status: e.target.value as MallShopConstructionStatus,
                    })
                  }
                  className="h-9 w-full rounded-xl border border-border bg-background px-3 text-xs font-bold"
                >
                  {(
                    Object.keys(MALL_SHOP_CONSTRUCTION_LABELS) as MallShopConstructionStatus[]
                  ).map((cKey) => (
                    <option key={cKey} value={cKey}>
                      {MALL_SHOP_CONSTRUCTION_LABELS[cKey].ar}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-foreground">الموقع</label>
                  <label className="flex items-center gap-1 text-[10px] font-bold text-indigo-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={shopForm.location_override}
                      onChange={(e) =>
                        setShopForm({
                          ...shopForm,
                          location_override: e.target.checked,
                          location_zone: e.target.checked
                            ? shopForm.location_zone
                            : detectMallShopLocationFromNumber(shopForm.shop_number),
                        })
                      }
                    />
                    تحديد يدوي
                  </label>
                </div>
                <select
                  disabled={!shopForm.location_override}
                  value={
                    shopForm.location_override
                      ? shopForm.location_zone
                      : detectMallShopLocationFromNumber(shopForm.shop_number)
                  }
                  onChange={(e) =>
                    setShopForm({
                      ...shopForm,
                      location_zone: e.target.value as MallShopLocationZone,
                    })
                  }
                  className="h-9 w-full rounded-xl border border-border bg-background px-3 text-xs font-bold disabled:opacity-60"
                >
                  {(Object.keys(MALL_SHOP_LOCATION_LABELS) as MallShopLocationZone[]).map(
                    (zKey) => (
                      <option key={zKey} value={zKey}>
                        {MALL_SHOP_LOCATION_LABELS[zKey].ar}
                      </option>
                    ),
                  )}
                </select>
              </div>
            </div>

            <MallShopCustomFieldsInputs
              fields={customFields}
              values={shopForm.custom_fields}
              onChange={(nextValues) =>
                setShopForm({
                  ...shopForm,
                  custom_fields: nextValues,
                })
              }
            />

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-foreground">ملاحظات</label>
              <Input
                value={shopForm.notes}
                onChange={(e) => setShopForm({ ...shopForm, notes: e.target.value })}
                placeholder="سنتر بوب / المول / ملاحظات أخرى"
                className="rounded-xl"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-border">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground flex items-center gap-1">
                  <Upload size={14} className="text-emerald-600" />
                  صورة العقد المرفقة
                </label>
                <div className="flex items-center gap-1.5">
                  <Input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        const reader = new FileReader();
                        reader.onload = (ev) =>
                          setShopForm({
                            ...shopForm,
                            contract_image: ev.target?.result as string,
                          });
                        reader.readAsDataURL(f);
                      }
                    }}
                    className="rounded-xl text-xs bg-background cursor-pointer flex-1 min-w-0"
                  />
                  <ScannerTriggerButton
                    compact
                    label="سكانر"
                    documentContextLabel="عقد إيجار"
                    onScannedPages={async (pages) => {
                      const imgUrl = await stitchPagesIntoSingleImage(pages);
                      if (imgUrl) {
                        setShopForm((prev) => ({ ...prev, contract_image: imgUrl }));
                        toast.success(`تم مسح وإرفاق العقد (${pages.length} ورقة)`);
                      }
                    }}
                  />
                </div>
                {shopForm.contract_image && (
                  <ScannedDocumentsStrip
                    compact
                    allowMultiPage
                    documentContextLabel="عقد إيجار"
                    items={[
                      {
                        id: "shop-contract-img",
                        name: "صورة-العقد.jpg",
                        dataUrl: shopForm.contract_image,
                      },
                    ]}
                    onChangeItems={async (nextItems) => {
                      if (nextItems.length === 0) {
                        setShopForm((prev) => ({ ...prev, contract_image: "" }));
                      } else if (nextItems.length === 1) {
                        setShopForm((prev) => ({ ...prev, contract_image: nextItems[0].dataUrl }));
                      } else {
                        const stitched = await stitchPagesIntoSingleImage(
                          nextItems.map((ni) => ({
                            id: ni.id,
                            name: ni.name,
                            dataUrl: ni.dataUrl,
                            originalDataUrl: ni.dataUrl,
                            mimeType: "image/jpeg",
                            size: ni.dataUrl.length,
                            source: "scanner",
                            rotation: 0,
                            filter: "original",
                            scannedAt: new Date().toISOString(),
                          })),
                        );
                        setShopForm((prev) => ({ ...prev, contract_image: stitched }));
                      }
                    }}
                  />
                )}
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground flex items-center gap-1">
                  <Upload size={14} className="text-emerald-600" />
                  صورة الهوية / الجواز
                </label>
                <div className="flex items-center gap-1.5">
                  <Input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        const reader = new FileReader();
                        reader.onload = (ev) =>
                          setShopForm({
                            ...shopForm,
                            id_image: ev.target?.result as string,
                          });
                        reader.readAsDataURL(f);
                      }
                    }}
                    className="rounded-xl text-xs bg-background cursor-pointer flex-1 min-w-0"
                  />
                  <ScannerTriggerButton
                    compact
                    label="سكانر"
                    documentContextLabel="الهوية / الجواز"
                    onScannedPages={async (pages) => {
                      const imgUrl = await stitchPagesIntoSingleImage(pages);
                      if (imgUrl) {
                        setShopForm((prev) => ({ ...prev, id_image: imgUrl }));
                        toast.success(`تم مسح وإرفاق الهوية (${pages.length} ورقة)`);
                      }
                    }}
                  />
                </div>
                {shopForm.id_image && (
                  <ScannedDocumentsStrip
                    compact
                    allowMultiPage
                    documentContextLabel="الهوية / الجواز"
                    items={[
                      {
                        id: "shop-id-img",
                        name: "صورة-الهوية.jpg",
                        dataUrl: shopForm.id_image,
                      },
                    ]}
                    onChangeItems={(nextItems) =>
                      setShopForm((prev) => ({ ...prev, id_image: nextItems[0]?.dataUrl || "" }))
                    }
                  />
                )}
              </div>
            </div>
          </div>

          <DialogFooter className="shrink-0 border-t border-border bg-background/95 px-5 py-3.5 gap-2 sm:gap-0 flex sm:justify-end">
            <div className="flex flex-wrap items-center justify-end gap-2 w-full">
              <Button
                variant="close"
                className="rounded-xl font-bold"
                onClick={() => setIsShopModalOpen(false)}
              >
                إلغاء
              </Button>
              {editingShop && (
                <Button
                  variant="print"
                  className="rounded-xl font-bold gap-2"
                  onClick={() => {
                    printContractContent(
                      {
                        ...contractForm,
                        shop_id: editingShop.id,
                        custom_shop_name: shopForm.name_ar || editingShop.name_ar,
                        tenant_name: shopForm.tenant_name || editingShop.tenant_name,
                        phone: shopForm.phone || editingShop.phone,
                        monthly_rent: Number(shopForm.monthly_rent) || editingShop.monthly_rent,
                      },
                      editingShop.shop_number,
                    );
                  }}
                >
                  <Printer className="w-4 h-4" />
                  طباعة العقد
                </Button>
              )}
              <Button
                variant="save"
                className="rounded-xl font-bold gap-2 cursor-pointer"
                onClick={handleSaveShop}
              >
                حفظ المحل
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* DELETE SHOP CONFIRMATION DIALOG */}
      <Dialog open={!!shopToDelete} onOpenChange={(open) => !open && setShopToDelete(null)}>
        <DialogContent className="max-w-md text-right">
          <DialogHeader className="text-right">
            <DialogTitle className="flex items-center gap-2 text-destructive text-lg font-black">
              <AlertCircle size={22} />
              تأكيد حذف المحل التجاري ({shopToDelete?.name_ar} #{shopToDelete?.shop_number})
            </DialogTitle>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0 mt-4">
            <Button
              variant="close"
              className="rounded-xl font-bold"
              onClick={() => setShopToDelete(null)}
            >
              إلغاء
            </Button>
            <Button
              variant="delete"
              className="rounded-xl font-bold gap-2 cursor-pointer"
              onClick={() => {
                if (shopToDelete) {
                  erpStore.deleteMallShop(shopToDelete.id);
                  setShopToDelete(null);
                }
              }}
            >
              <Trash2 size={16} />
              تأكيد الحذف نهائياً
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* CONTRACT CREATION & PRINTING MODAL */}
      <Dialog open={isContractModalOpen} onOpenChange={setIsContractModalOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto text-right">
          <DialogHeader className="text-right">
            <DialogTitle className="flex items-center gap-2 text-emerald-600 text-xl font-black">
              <FileText size={24} />
              إنشاء وطباعة وإدارة عقود إيجار المحلات والوحدات
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-6 py-4">
            {/* Saved Contract Drafts Bar */}
            {contractDrafts.length > 0 && (
              <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-amber-800 dark:text-amber-200 font-black text-xs">
                    <FileText size={15} />
                    <span>مسودات العقود المحفوظة ({contractDrafts.length})</span>
                  </div>
                  {activeContractDraftId && (
                    <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                      تعمل حالياً على مسودة محفوظة
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto">
                  {contractDrafts.map((draft) => {
                    const isActive = activeContractDraftId === draft.id;
                    return (
                      <div
                        key={draft.id}
                        className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 bg-card text-xs ${
                          isActive
                            ? "border-amber-500 ring-1 ring-amber-500/40"
                            : "border-border/80"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-black text-foreground truncate">
                            {draft.shop_number ? `محل #${draft.shop_number} — ` : ""}
                            {draft.tenant_name || "مستأجر بدون اسم"}
                          </div>
                          <div className="text-[11px] text-muted-foreground flex items-center gap-2 flex-wrap">
                            <span>
                              {Number(draft.monthly_rent || 0).toLocaleString()} {draft.currency}
                            </span>
                            <span>•</span>
                            <span>
                              {new Date(draft.saved_at).toLocaleString("ar-EG", {
                                month: "short",
                                day: "numeric",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleResumeContractDraft(draft)}
                            className="h-7 px-2 text-[11px] font-bold rounded-lg cursor-pointer"
                          >
                            استكمال
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            title="طباعة المسودة"
                            onClick={() =>
                              printContractContent(
                                draft.data,
                                draft.shop_number ||
                                  shops.find((s) => s.id === draft.shop_id)?.shop_number ||
                                  "---",
                              )
                            }
                            className="h-7 w-7 p-0 rounded-lg cursor-pointer"
                          >
                            <Printer size={13} />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            title="حذف المسودة"
                            onClick={() => handleDeleteContractDraft(draft.id)}
                            className="h-7 w-7 p-0 text-destructive hover:text-destructive rounded-lg cursor-pointer"
                          >
                            <Trash2 size={13} />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 1. Shop Selection & Language */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-muted/30 p-4 rounded-2xl border border-border">
              <div className="space-y-1.5 md:col-span-2">
                <label className="text-xs font-bold text-foreground">
                  اختر المحل أو الوحدة الإيجارية *
                </label>
                <Select value={contractForm.shop_id} onValueChange={handleSelectShopForContract}>
                  <SelectTrigger className="rounded-xl font-bold">
                    <SelectValue placeholder="اختر المحل من القائمة" />
                  </SelectTrigger>
                  <SelectContent className="max-h-60">
                    {shops.map((s) => (
                      <SelectItem key={s.id} value={s.id} className="font-bold">
                        محل #{s.shop_number} - {s.name_ar} (الحساب: {s.account_number})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground">
                  تاريخ تحرير / إصدار العقد (Agreement / Issue Date)
                </label>
                <Input
                  type="date"
                  value={contractForm.agreement_date}
                  onChange={(e) =>
                    setContractForm({ ...contractForm, agreement_date: e.target.value })
                  }
                  className="rounded-xl font-bold"
                />
              </div>
            </div>

            {/* 1. First Party (Lessor) Details */}
            <div className="space-y-3 bg-muted/20 border border-border rounded-2xl p-4">
              <div className="flex items-center justify-between border-b border-border pb-1.5">
                <h3 className="text-sm font-black text-primary">
                  بيانات الطرف الأول — المؤجر (1st Party / The Lessor)
                </h3>
                <span className="text-[11px] font-semibold text-muted-foreground">
                  تُحفظ تلقائياً كافتراضي للعقود القادمة
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-xs font-bold text-foreground">
                    اسم الشركة المؤجرة (Lessor Company Name)
                  </label>
                  <Input
                    value={contractForm.lessor_company_name}
                    onChange={(e) =>
                      setContractForm({ ...contractForm, lessor_company_name: e.target.value })
                    }
                    placeholder="e.g., Company Name Co. Ltd."
                    className="rounded-xl font-bold"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    رقم تسجيل الشركة (Certificate of Reg. No.)
                  </label>
                  <Input
                    value={contractForm.lessor_reg_no}
                    onChange={(e) =>
                      setContractForm({ ...contractForm, lessor_reg_no: e.target.value })
                    }
                    placeholder="Reg. No."
                    className="rounded-xl"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    اسم المول / المبنى (Mall Name)
                  </label>
                  <Input
                    value={contractForm.mall_name}
                    onChange={(e) =>
                      setContractForm({ ...contractForm, mall_name: e.target.value })
                    }
                    placeholder="Juba Mall"
                    className="rounded-xl"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    ممثل الطرف الأول (Represented By)
                  </label>
                  <Input
                    value={contractForm.lessor_rep_name}
                    onChange={(e) =>
                      setContractForm({ ...contractForm, lessor_rep_name: e.target.value })
                    }
                    placeholder="Full Name"
                    className="rounded-xl"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    جنسية الممثل (Nationality)
                  </label>
                  <Input
                    value={contractForm.lessor_rep_nationality}
                    onChange={(e) =>
                      setContractForm({ ...contractForm, lessor_rep_nationality: e.target.value })
                    }
                    placeholder="e.g., South Sudanese / Egyptian"
                    className="rounded-xl"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    رقم جواز / هوية الممثل (Passport / ID No.)
                  </label>
                  <Input
                    value={contractForm.lessor_rep_id}
                    onChange={(e) =>
                      setContractForm({ ...contractForm, lessor_rep_id: e.target.value })
                    }
                    placeholder="Passport / ID No."
                    className="rounded-xl"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    الصفة (Capacity)
                  </label>
                  <Input
                    value={contractForm.lessor_rep_capacity}
                    onChange={(e) =>
                      setContractForm({ ...contractForm, lessor_rep_capacity: e.target.value })
                    }
                    placeholder="General Manager"
                    className="rounded-xl"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2 lg:col-span-4">
                  <label className="text-xs font-bold text-foreground">
                    عنوان المبنى / المول (Building Address)
                  </label>
                  <Input
                    value={contractForm.mall_address}
                    onChange={(e) =>
                      setContractForm({ ...contractForm, mall_address: e.target.value })
                    }
                    placeholder="Hai Jalaba, Juba, South Sudan"
                    className="rounded-xl"
                  />
                </div>
              </div>
            </div>

            {/* 2. Second Party (Tenant) Details */}
            <div className="space-y-3">
              <h3 className="text-sm font-black text-primary border-b border-border pb-1">
                بيانات الطرف الثاني — المستأجر (2nd Party / The Tenant)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    اسم المستأجر أو الشركة * (Tenant / Company Name)
                  </label>
                  <Input
                    value={contractForm.tenant_name}
                    onChange={(e) =>
                      setContractForm({ ...contractForm, tenant_name: e.target.value })
                    }
                    placeholder="Tenant or Company Name"
                    className="rounded-xl font-bold"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    رقم تسجيل الشركة / الهوية (Registration / ID No.)
                  </label>
                  <Input
                    value={contractForm.tenant_reg_no}
                    onChange={(e) =>
                      setContractForm({
                        ...contractForm,
                        tenant_reg_no: e.target.value,
                        id_number: e.target.value,
                      })
                    }
                    placeholder="Company Reg. No. or ID / Passport"
                    className="rounded-xl"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    رقم الهاتف * (Phone Number)
                  </label>
                  <PhoneWithCountryCodeInput
                    value={contractForm.phone}
                    onChange={(combined) => setContractForm({ ...contractForm, phone: combined })}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    الممثل المفوض بالتوقيع (Represented By)
                  </label>
                  <Input
                    value={contractForm.tenant_rep_name}
                    onChange={(e) =>
                      setContractForm({
                        ...contractForm,
                        tenant_rep_name: e.target.value,
                        authorized_representative: e.target.value,
                      })
                    }
                    placeholder="Representative Full Name"
                    className="rounded-xl"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    صفة ممثل المستأجر (Representative Capacity)
                  </label>
                  <Input
                    value={contractForm.tenant_rep_capacity}
                    onChange={(e) =>
                      setContractForm({ ...contractForm, tenant_rep_capacity: e.target.value })
                    }
                    placeholder="Managing Director / Authorized Signatory"
                    className="rounded-xl"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    العنوان المسجل للمستأجر (Registered Address)
                  </label>
                  <Input
                    value={contractForm.tenant_address}
                    onChange={(e) =>
                      setContractForm({ ...contractForm, tenant_address: e.target.value })
                    }
                    placeholder="Registered Address"
                    className="rounded-xl"
                  />
                </div>
              </div>
            </div>

            {/* 3. Premises & Business Purpose (Sections B & D) */}
            <div className="space-y-3">
              <h3 className="text-sm font-black text-primary border-b border-border pb-1">
                بيانات العين المؤجرة والنشاط (Section B & D: Premises & Purpose)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    المسمى التجاري للمحل
                  </label>
                  <Input
                    value={contractForm.custom_shop_name}
                    onChange={(e) =>
                      setContractForm({ ...contractForm, custom_shop_name: e.target.value })
                    }
                    placeholder="Shop Title"
                    className="rounded-xl font-bold"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    النشاط التجاري (Section D: Business Activity)
                  </label>
                  <Input
                    value={contractForm.custom_activity}
                    onChange={(e) =>
                      setContractForm({ ...contractForm, custom_activity: e.target.value })
                    }
                    placeholder="e.g., Restaurant / Retail"
                    className="rounded-xl font-bold"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    الطابق / الموقع (Floor)
                  </label>
                  <Input
                    value={contractForm.floor}
                    onChange={(e) => setContractForm({ ...contractForm, floor: e.target.value })}
                    placeholder="e.g., Basement Floor / Ground Floor"
                    className="rounded-xl"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    المساحة الداخلية م² (Indoor Area)
                  </label>
                  <Input
                    value={contractForm.indoor_area}
                    onChange={(e) =>
                      setContractForm({ ...contractForm, indoor_area: e.target.value })
                    }
                    placeholder="e.g., 71"
                    className="rounded-xl"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    المساحة الخارجية م² (Outdoor Area)
                  </label>
                  <Input
                    value={contractForm.outdoor_area}
                    onChange={(e) =>
                      setContractForm({ ...contractForm, outdoor_area: e.target.value })
                    }
                    placeholder="e.g., 203 (optional)"
                    className="rounded-xl"
                  />
                </div>
              </div>
            </div>

            {/* 4. Lease Term, Free Fit-Out Grace Period & Financials (Sections A & C) */}
            <div className="space-y-3">
              <h3 className="text-sm font-black text-primary border-b border-border pb-1">
                مدة العقد، فترة السماح المجانية للتجهيز، والمقدم (Sections A & C)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    تاريخ استلام المحل (Handover Date) *
                  </label>
                  <Input
                    type="date"
                    value={contractForm.start_date}
                    onChange={(e) =>
                      setContractForm({ ...contractForm, start_date: e.target.value })
                    }
                    className="rounded-xl font-bold"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-black text-emerald-700 dark:text-emerald-400">
                    فترة السماح المجانية للتجهيز (بالأيام)
                  </label>
                  <Input
                    type="number"
                    min="0"
                    step="1"
                    value={contractForm.grace_period_days}
                    onChange={(e) => {
                      const days = Math.max(0, Math.floor(Number(e.target.value) || 0));
                      setContractForm({
                        ...contractForm,
                        grace_period_days: days,
                        fit_out_period: String(days),
                      });
                    }}
                    placeholder="0"
                    className="rounded-xl font-black border-emerald-500/50 text-emerald-700 dark:text-emerald-300"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    تاريخ بدء استحقاق الإيجار (تلقائي)
                  </label>
                  <div className="h-10 px-3 rounded-xl border border-primary/40 bg-primary/5 flex items-center justify-between text-xs font-mono font-black text-primary">
                    <span>
                      {computeRentStartDate(
                        contractForm.start_date,
                        Number(contractForm.grace_period_days) || 0,
                      )}
                    </span>
                    {Number(contractForm.grace_period_days) > 0 && (
                      <span className="text-[10px] font-sans bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-1.5 py-0.5 rounded">
                        +{contractForm.grace_period_days} يوم مجاني
                      </span>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    تاريخ نهاية العقد (End Date) *
                  </label>
                  <Input
                    type="date"
                    value={contractForm.end_date}
                    onChange={(e) => setContractForm({ ...contractForm, end_date: e.target.value })}
                    className="rounded-xl font-bold"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    الإيجار الشهري (Monthly Rent) *
                  </label>
                  <Input
                    type="number"
                    min="0"
                    value={contractForm.monthly_rent}
                    onChange={(e) => {
                      const nextRent = Math.max(0, Number(e.target.value) || 0);
                      const months = Number(contractForm.advance_months) || 0;
                      setContractForm({
                        ...contractForm,
                        monthly_rent: nextRent,
                        advance_payment:
                          months > 0 ? Math.round(nextRent * months * 100) / 100 : contractForm.advance_payment,
                      });
                    }}
                    className="rounded-xl font-black text-primary"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">العملة (Currency)</label>
                  <Select
                    value={contractForm.currency}
                    onValueChange={(v: any) => setContractForm({ ...contractForm, currency: v })}
                  >
                    <SelectTrigger className="rounded-xl font-bold">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="USD">USD (دولار أمريكي)</SelectItem>
                      <SelectItem value="SSP">SSP (جنيه جنوب سوداني)</SelectItem>
                      <SelectItem value="EGP">EGP (جنيه مصري)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    عدد شهور المقدم (Advance Months)
                  </label>
                  <Input
                    type="number"
                    min="0"
                    step="1"
                    value={contractForm.advance_months}
                    onChange={(e) => {
                      const months = Math.max(0, Number(e.target.value) || 0);
                      const rent = Math.max(0, Number(contractForm.monthly_rent) || 0);
                      setContractForm({
                        ...contractForm,
                        advance_months: months,
                        advance_payment: Math.round(months * rent * 100) / 100,
                      });
                    }}
                    placeholder="e.g., 12"
                    className="rounded-xl font-bold"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-black text-emerald-700 dark:text-emerald-400">
                    إجمالي المبلغ المدفوع كمقدم (Advance Payment)
                  </label>
                  <Input
                    type="number"
                    min="0"
                    value={contractForm.advance_payment}
                    onChange={(e) => {
                      const adv = Math.max(0, Number(e.target.value) || 0);
                      const rent = Math.max(0, Number(contractForm.monthly_rent) || 0);
                      setContractForm({
                        ...contractForm,
                        advance_payment: adv,
                        advance_months:
                          rent > 0 ? Math.round((adv / rent) * 100) / 100 : contractForm.advance_months,
                      });
                    }}
                    className="rounded-xl font-black text-emerald-600"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    مبلغ التأمين (Security Deposit - اختياري)
                  </label>
                  <Input
                    type="number"
                    min="0"
                    value={contractForm.deposit_amount}
                    onChange={(e) =>
                      setContractForm({
                        ...contractForm,
                        deposit_amount: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="rounded-xl font-bold"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    وصف المدة بالعقد (Lease Term - اختياري)
                  </label>
                  <Input
                    value={contractForm.lease_term}
                    onChange={(e) =>
                      setContractForm({ ...contractForm, lease_term: e.target.value })
                    }
                    placeholder="تلقائي (مثال: THREE YEARS ONLY)"
                    className="rounded-xl"
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-xs font-bold text-foreground">
                    خزينة استلام المقدم (اختياري — لإنشاء قيد استلام المقدم تلقائياً)
                  </label>
                  <Select
                    value={contractForm.treasury_account_id || "__none__"}
                    onValueChange={(v) =>
                      setContractForm({
                        ...contractForm,
                        treasury_account_id: v === "__none__" ? "" : v,
                      })
                    }
                  >
                    <SelectTrigger className="rounded-xl font-bold">
                      <SelectValue placeholder="بدون توريد مباشر للخزينة" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">
                        بدون قيد خزينة مباشر (إثبات استحقاق المقدم فقط)
                      </SelectItem>
                      {(state.treasuries || [])
                        .filter((t) => !t.deleted)
                        .map((t) => (
                          <SelectItem key={t.id} value={t.id}>
                            {t.name_ar} ({t.currency})
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Automatic Grace Period & Advance Deduction Explanation Banner */}
              <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3 text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
                <div className="font-black flex items-center gap-1.5">
                  <CalendarCheck size={15} className="text-emerald-600 shrink-0" />
                  <span>آلية احتساب فترة السماح والخصم الشهري التلقائي من المقدم:</span>
                </div>
                <p className="leading-relaxed">
                  {Number(contractForm.grace_period_days) > 0
                    ? `يُسلّم المحل بتاريخ (${contractForm.start_date}) مع فترة سماح مجانية للتجهيز لمدة (${contractForm.grace_period_days}) يوم بدون احتساب إيجار. يبدأ استحقاق الإيجار الشهري تلقائياً بتاريخ (${computeRentStartDate(contractForm.start_date, Number(contractForm.grace_period_days) || 0)}) بقيمة ${Number(contractForm.monthly_rent || 0).toLocaleString()} ${contractForm.currency} شهرياً ويُخصم تلقائياً من رصيد المقدم (${Number(contractForm.advance_payment || 0).toLocaleString()} ${contractForm.currency}) مع إنشاء القيود المحاسبية الشهرية تلقائياً (من حـ/ دفعات مقدمة من المستأجرين إلى حـ/ إيراد إيجارات المول).`
                    : `يبدأ استحقاق الإيجار الشهري بتاريخ (${contractForm.start_date}) بقيمة ${Number(contractForm.monthly_rent || 0).toLocaleString()} ${contractForm.currency} شهرياً ويُخصم تلقائياً من المقدم (${Number(contractForm.advance_payment || 0).toLocaleString()} ${contractForm.currency}) مع إنشاء القيود المحاسبية الخاصة به تلقائياً كل شهر.`}
                </p>
              </div>
            </div>

            {/* 5. Optional Additional Clauses (Addendum L) */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-foreground">
                بنود إضافية خاصة (اختياري — تُضاف كملحق L بعد البنود الرسمية A–K)
              </label>
              <textarea
                value={contractForm.terms}
                onChange={(e) => setContractForm({ ...contractForm, terms: e.target.value })}
                rows={3}
                placeholder="اتركه فارغاً للاكتفاء بالصيغة القانونية الرسمية المعتمدة (البنود A إلى K)..."
                className="w-full rounded-2xl border border-border bg-background p-3 text-xs leading-relaxed font-medium focus:outline-none focus:ring-2 focus:ring-primary"
              />
              <div className="flex items-center gap-2">
                <Input
                  value={contractForm.new_clause}
                  onChange={(e) => setContractForm({ ...contractForm, new_clause: e.target.value })}
                  placeholder="اكتب بنداً إضافياً..."
                  className="rounded-xl text-xs flex-1"
                />
                <Button
                  type="button"
                  size="sm"
                  onClick={handleAddClause}
                  className="rounded-xl text-xs font-bold bg-secondary text-secondary-foreground hover:bg-secondary/80 shrink-0 cursor-pointer"
                >
                  + إضافة بند
                </Button>
              </div>
            </div>

            {/* 6. Official Contract Print Preview Summary */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black text-foreground">
                  معاينة الصيغة الرسمية المعتمدة للطباعة (RENT AGREEMENT OF SHOP)
                </h3>
                <Button
                  size="sm"
                  variant="print"
                  onClick={() =>
                    printContractContent(
                      contractForm,
                      shops.find((s) => s.id === contractForm.shop_id)?.shop_number || "---",
                    )
                  }
                  className="font-bold gap-2 rounded-xl cursor-pointer"
                >
                  <Printer size={16} />
                  طباعة العقد الرسمي (4 صفحات)
                </Button>
              </div>
              <div
                dir="ltr"
                className="printable-area border-4 border-double border-foreground/70 bg-card p-5 rounded-xl space-y-3 text-xs text-foreground shadow-sm text-left"
              >
                <div className="text-center border-b border-border pb-3 space-y-0.5">
                  <div className="font-black text-sm underline">THE REPUBLIC OF SOUTH SUDAN</div>
                  <div className="font-bold text-xs underline">IN THE MATTER OF</div>
                  <div className="font-black text-sm underline">RENT AGREEMENT OF SHOP</div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
                  <div>
                    <span className="font-bold text-muted-foreground">1st Party (Lessor): </span>
                    <span className="font-black">{contractForm.lessor_company_name || "—"}</span>
                  </div>
                  <div>
                    <span className="font-bold text-muted-foreground">2nd Party (Tenant): </span>
                    <span className="font-black">{contractForm.tenant_name || "—"}</span>
                  </div>
                  <div>
                    <span className="font-bold text-muted-foreground">Shop No.: </span>
                    <span className="font-black">
                      {shops.find((s) => s.id === contractForm.shop_id)?.shop_number || "—"} (
                      {contractForm.floor || "—"})
                    </span>
                  </div>
                  <div>
                    <span className="font-bold text-muted-foreground">Activity (Sec. D): </span>
                    <span className="font-black">{contractForm.custom_activity || "—"}</span>
                  </div>
                  <div>
                    <span className="font-bold text-muted-foreground">Handover / Grace: </span>
                    <span className="font-black">
                      {contractForm.start_date} ({contractForm.grace_period_days || 0} free days)
                    </span>
                  </div>
                  <div>
                    <span className="font-bold text-muted-foreground">Paid Rent Period (Sec. A): </span>
                    <span className="font-black text-primary">
                      {computeRentStartDate(
                        contractForm.start_date,
                        Number(contractForm.grace_period_days) || 0,
                      )}{" "}
                      → {contractForm.end_date}
                    </span>
                  </div>
                  <div>
                    <span className="font-bold text-muted-foreground">Monthly Rent (Sec. C.1): </span>
                    <span className="font-black text-primary">
                      {contractForm.currency} {Number(contractForm.monthly_rent || 0).toLocaleString()} (
                      {numberToEnglishWords(Number(contractForm.monthly_rent || 0))}{" "}
                      {formatCurrencyNameEn(contractForm.currency)})
                    </span>
                  </div>
                  <div>
                    <span className="font-bold text-muted-foreground">Advance (Sec. C.2): </span>
                    <span className="font-black text-emerald-600">
                      {contractForm.advance_months || 0} Months — {contractForm.currency}{" "}
                      {Number(contractForm.advance_payment || 0).toLocaleString()}
                    </span>
                  </div>
                </div>
                <div className="text-[11px] text-muted-foreground pt-2 border-t border-border">
                  Includes full official legal clauses: Recitals (WHEREAS), Sections A (Period &
                  Grace), B (Subject/Area), C (Mode of Payment), D (Purpose), E (13 Tenant
                  Obligations), F (Lessor Obligations), G (6 Penalties), H (Notices), I (Force
                  Majeure), J (Amendment), K (Warranties), Signatures & Witnesses.
                </div>
              </div>
            </div>

            {/* 6. Optional Document Attachments */}
            <div className="space-y-3 bg-muted/40 border border-border p-4 rounded-2xl">
              <div className="flex items-center gap-2 text-muted-foreground font-black text-xs">
                <AlertCircle size={16} />
                <span>
                  المرفقات اختيارية: يمكنك حفظ العقد أو تعديل بياناته دون مسح العقد أو الهوية، وإرفاقهما لاحقاً عند توفرهما.
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div className="space-y-2">
                  <label className="text-xs font-black text-foreground flex items-center gap-1.5">
                    <Upload size={14} className="text-emerald-600" />
                    صورة العقد (اختياري — مسح ضوئي / نسخة موقعة){" "}
                    {contractForm.contract_image && (
                      <span className="text-emerald-600 font-bold">✓ تم الرفع</span>
                    )}
                  </label>
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          const reader = new FileReader();
                          reader.onload = (ev) =>
                            setContractForm({
                              ...contractForm,
                              contract_image: ev.target?.result as string,
                            });
                          reader.readAsDataURL(f);
                        }
                      }}
                      className="rounded-xl text-xs bg-background cursor-pointer flex-1 min-w-0"
                    />
                    <ScannerTriggerButton
                      compact
                      label="سكانر"
                      documentContextLabel="عقد إيجار موقع"
                      onScannedPages={async (pages) => {
                        const imgUrl = await stitchPagesIntoSingleImage(pages);
                        if (imgUrl) {
                          setContractForm((prev) => ({ ...prev, contract_image: imgUrl }));
                          toast.success(`تم مسح وإرفاق العقد (${pages.length} ورقة)`);
                        }
                      }}
                    />
                  </div>
                  {contractForm.contract_image && (
                    <ScannedDocumentsStrip
                      compact
                      allowMultiPage
                      documentContextLabel="عقد إيجار موقع"
                      items={[
                        {
                          id: "contract-doc-img",
                          name: "عقد-إيجار-ممسوح.jpg",
                          dataUrl: contractForm.contract_image,
                        },
                      ]}
                      onChangeItems={async (nextItems) => {
                        if (nextItems.length === 0) {
                          setContractForm((prev) => ({ ...prev, contract_image: "" }));
                        } else if (nextItems.length === 1) {
                          setContractForm((prev) => ({
                            ...prev,
                            contract_image: nextItems[0].dataUrl,
                          }));
                        } else {
                          const stitched = await stitchPagesIntoSingleImage(
                            nextItems.map((ni) => ({
                              id: ni.id,
                              name: ni.name,
                              dataUrl: ni.dataUrl,
                              originalDataUrl: ni.dataUrl,
                              mimeType: "image/jpeg",
                              size: ni.dataUrl.length,
                              source: "scanner",
                              rotation: 0,
                              filter: "original",
                              scannedAt: new Date().toISOString(),
                            })),
                          );
                          setContractForm((prev) => ({ ...prev, contract_image: stitched }));
                        }
                      }}
                    />
                  )}
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-black text-foreground flex items-center gap-1.5">
                    <Upload size={14} className="text-emerald-600" />
                    صورة تحقيق الشخصية (اختياري — الهوية / الجواز){" "}
                    {contractForm.id_image && (
                      <span className="text-emerald-600 font-bold">✓ تم الرفع</span>
                    )}
                  </label>
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          const reader = new FileReader();
                          reader.onload = (ev) =>
                            setContractForm({
                              ...contractForm,
                              id_image: ev.target?.result as string,
                            });
                          reader.readAsDataURL(f);
                        }
                      }}
                      className="rounded-xl text-xs bg-background cursor-pointer flex-1 min-w-0"
                    />
                    <ScannerTriggerButton
                      compact
                      label="سكانر"
                      documentContextLabel="الهوية / الجواز"
                      onScannedPages={async (pages) => {
                        const imgUrl = await stitchPagesIntoSingleImage(pages);
                        if (imgUrl) {
                          setContractForm((prev) => ({ ...prev, id_image: imgUrl }));
                          toast.success(`تم مسح وإرفاق تحقيق الشخصية (${pages.length} ورقة)`);
                        }
                      }}
                    />
                  </div>
                  {contractForm.id_image && (
                    <ScannedDocumentsStrip
                      compact
                      allowMultiPage
                      documentContextLabel="الهوية / الجواز"
                      items={[
                        {
                          id: "contract-id-img",
                          name: "تحقيق-شخصية.jpg",
                          dataUrl: contractForm.id_image,
                        },
                      ]}
                      onChangeItems={(nextItems) =>
                        setContractForm((prev) => ({
                          ...prev,
                          id_image: nextItems[0]?.dataUrl || "",
                        }))
                      }
                    />
                  )}
                </div>
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 pt-2 border-t border-border flex-wrap sm:justify-between">
            <Button
              variant="close"
              className="rounded-xl font-bold"
              onClick={() => setIsContractModalOpen(false)}
            >
              إلغاء
            </Button>
            <div className="flex items-center gap-2 flex-wrap">
              <Button
                type="button"
                variant="outline"
                disabled={!contractForm.shop_id && !contractForm.tenant_name.trim()}
                onClick={handleSaveContractDraft}
                className="rounded-xl font-black gap-1.5 border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-200 hover:bg-amber-500/20 cursor-pointer"
              >
                <FileText size={15} />
                حفظ كمسودة
              </Button>
              <Button
                variant="save"
                disabled={!canSaveMallContract(contractForm)}
                onClick={handleSaveContract}
                className="rounded-xl font-bold cursor-pointer"
              >
                حفظ العقد / التعديلات وربطه بالمحل
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* VIEW SAVED CONTRACT & ATTACHMENTS MODAL */}
      <Dialog
        open={!!viewingContractShop}
        onOpenChange={(open) => !open && setViewingContractShop(null)}
      >
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto text-right">
          <DialogHeader className="text-right">
            <DialogTitle className="flex items-center gap-2 text-primary text-lg font-black">
              <FileText size={20} />
              عقد الإيجار والمرفقات للمحل #{viewingContractShop?.shop_number} (
              {viewingContractShop?.name_ar})
            </DialogTitle>
          </DialogHeader>

          {viewingContractShop?.contract && (
            <div className="space-y-6 py-3 text-xs text-foreground">
              <div className="grid grid-cols-2 gap-3 bg-muted/30 p-3 rounded-xl">
                <div>
                  المستأجر:{" "}
                  <span className="font-black text-foreground">
                    {viewingContractShop.tenant_name}
                  </span>
                </div>
                <div>
                  رقم الهاتف:{" "}
                  <span className="font-bold text-foreground" dir="ltr">
                    {viewingContractShop.phone}
                  </span>
                </div>
                <div>
                  الإيجار الشهري:{" "}
                  <span className="font-black text-primary">
                    ${viewingContractShop.monthly_rent}
                  </span>
                </div>
                <div>
                  مبلغ التأمين:{" "}
                  <span className="font-bold">${viewingContractShop.contract.deposit_amount}</span>
                </div>
                <div>
                  دفعة مقدمة:{" "}
                  <span className="font-bold text-emerald-600">
                    {Number(viewingContractShop.contract.advance_payment || 0).toLocaleString()}{" "}
                    {viewingContractShop.contract.currency || "USD"}
                  </span>
                </div>
                <div>
                  المتبقي من المقدم:{" "}
                  <span className="font-black text-emerald-700 dark:text-emerald-400">
                    {Number(
                      viewingContractShop.contract.advance_payment_remaining ??
                        viewingContractShop.contract.advance_payment ??
                        0,
                    ).toLocaleString()}{" "}
                    {viewingContractShop.contract.currency || "USD"}
                  </span>
                </div>
                <div>
                  تاريخ استلام المحل:{" "}
                  <span className="font-bold">{viewingContractShop.contract.start_date}</span>
                </div>
                <div>
                  فترة السماح المجانية:{" "}
                  <span className="font-black text-amber-700 dark:text-amber-400">
                    {Number(viewingContractShop.contract.grace_period_days || 0)} يوم
                  </span>
                </div>
                <div>
                  بداية استحقاق الإيجار:{" "}
                  <span className="font-black text-primary">
                    {viewingContractShop.contract.rent_start_date ||
                      computeRentStartDate(
                        viewingContractShop.contract.start_date,
                        Number(viewingContractShop.contract.grace_period_days) || 0,
                      )}
                  </span>
                </div>
                <div>
                  تاريخ النهاية:{" "}
                  <span className="font-bold">{viewingContractShop.contract.end_date}</span>
                </div>
              </div>

              {Array.isArray(viewingContractShop.contract.accrued_rent_periods) &&
                viewingContractShop.contract.accrued_rent_periods.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="font-black text-emerald-700 dark:text-emerald-400">
                      سجل الاستحقاق الشهري والخصم التلقائي من المقدم (والقيود المحاسبية):
                    </p>
                    <div className="overflow-x-auto border border-border rounded-xl">
                      <table className="w-full text-[11px] text-right">
                        <thead className="bg-muted/60">
                          <tr>
                            <th className="p-2">الفترة</th>
                            <th className="p-2">الإيجار المستحق</th>
                            <th className="p-2">المخصوم من المقدم</th>
                            <th className="p-2">المتبقي</th>
                            <th className="p-2">مرجع القيد</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/50">
                          {viewingContractShop.contract.accrued_rent_periods.map((p) => (
                            <tr key={p.period_key}>
                              <td className="p-2 font-mono font-bold">{p.period_key}</td>
                              <td className="p-2 font-mono">
                                {Number(p.amount || 0).toLocaleString()} {p.currency}
                              </td>
                              <td className="p-2 font-mono font-bold text-emerald-600">
                                {Number(p.deducted_from_advance || 0).toLocaleString()} {p.currency}
                              </td>
                              <td className="p-2 font-mono font-bold text-amber-600">
                                {Number(p.remaining_due || 0).toLocaleString()} {p.currency}
                              </td>
                              <td className="p-2 font-mono text-[10px]">
                                {p.journal_reference || "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

              {viewingContractShop.contract.terms && (
                <div className="space-y-1">
                  <p className="font-black">بنود إضافية:</p>
                  <pre className="whitespace-pre-wrap font-sans text-xs bg-muted/40 p-3 rounded-xl leading-relaxed">
                    {viewingContractShop.contract.terms}
                  </pre>
                </div>
              )}

              <div className="grid grid-cols-2 gap-4 pt-2 border-t border-border">
                <div className="space-y-2">
                  <p className="font-black text-xs">صورة العقد الموقّع:</p>
                  {viewingContractShop.contract.contract_image ? (
                    <div className="rounded-xl overflow-hidden border border-border max-h-48">
                      <img
                        src={viewingContractShop.contract.contract_image}
                        alt="Scanned Contract"
                        className="w-full h-full object-contain bg-black/5"
                      />
                    </div>
                  ) : (
                    <p className="text-muted-foreground italic">لا توجد صورة مرفقة</p>
                  )}
                </div>
                <div className="space-y-2">
                  <p className="font-black text-xs">صورة تحقيق الشخصية:</p>
                  {viewingContractShop.contract.id_image ? (
                    <div className="rounded-xl overflow-hidden border border-border max-h-48">
                      <img
                        src={viewingContractShop.contract.id_image}
                        alt="Tenant ID"
                        className="w-full h-full object-contain bg-black/5"
                      />
                    </div>
                  ) : (
                    <p className="text-muted-foreground italic">لا توجد صورة مرفقة</p>
                  )}
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-border flex-wrap">
            <Button
              variant="print"
              onClick={() => {
                if (viewingContractShop && viewingContractShop.contract) {
                  const c = viewingContractShop.contract;
                  printContractContent(
                    {
                      ...c,
                      tenant_name: viewingContractShop.tenant_name || "",
                      phone: viewingContractShop.phone || "",
                      monthly_rent: viewingContractShop.monthly_rent || 0,
                      custom_shop_name: c.custom_shop_name || viewingContractShop.name_ar,
                      custom_activity: c.custom_activity || viewingContractShop.activity_ar,
                    },
                    viewingContractShop.shop_number || "---",
                  );
                }
              }}
              className="rounded-xl font-bold gap-2 cursor-pointer"
            >
              <Printer size={16} />
              طباعة العقد الرسمي (الصيغة المعتمدة)
            </Button>
            {viewingContractShop?.contract?.contract_image && (
              <Button
                variant="outline"
                onClick={() => {
                  if (viewingContractShop && viewingContractShop.contract?.contract_image) {
                    const html = `
                      <div class="print-container" style="text-align: center;">
                        <h3 style="margin-bottom: 12px; font-size: 16px;">صورة العقد الموقّع المرفقة</h3>
                        <img src="${viewingContractShop.contract.contract_image}" style="max-width: 100%; max-height: 950px; object-fit: contain; border: 1px solid #cbd5e1; border-radius: 8px;" />
                      </div>
                    `;
                    handlePrintHTML("صورة العقد الموقّع", html);
                  }
                }}
                className="rounded-xl font-bold gap-2 cursor-pointer"
              >
                <Printer size={16} />
                طباعة النسخة الممسوحة
              </Button>
            )}
            {viewingContractShop?.contract?.id_image && (
              <Button
                variant="print"
                onClick={() => {
                  if (viewingContractShop && viewingContractShop.contract) {
                    if (!viewingContractShop.contract.contract_image) {
                      toast.error("لا توجد صورة عقد مرفقة للطباعة");
                      return;
                    }
                    const lang = viewingContractShop.contract.language || "ar";
                    const isEn = lang === "en";

                    const html = `
                      <div class="print-container" style="text-align: center;">
                        <h3 style="margin-bottom: 12px; font-size: 16px;">${isEn ? "Attached Lease Contract" : "صورة العقد المرفقة"}</h3>
                        <img src="${viewingContractShop.contract.contract_image}" style="max-width: 100%; max-height: 950px; object-fit: contain; border: 1px solid #cbd5e1; border-radius: 8px;" />
                      </div>
                      <div class="print-container" style="page-break-before: always; margin-top: 30px; text-align: center;">
                        <h3 style="margin-bottom: 12px; font-size: 16px;">${isEn ? "Tenant ID / Passport" : "صورة الهوية / جواز السفر"}</h3>
                        <img src="${viewingContractShop.contract.id_image}" style="max-width: 100%; max-height: 950px; object-fit: contain; border: 1px solid #cbd5e1; border-radius: 8px;" />
                      </div>
                    `;
                    handlePrintHTML(
                      isEn ? "Attached Contract with ID" : "العقد المرفق مع الهوية",
                      html,
                    );
                  }
                }}
                className="rounded-xl font-bold gap-2 cursor-pointer"
              >
                <Printer size={16} />
                طباعة العقد والهوية
              </Button>
            )}
            <Button
              variant="close"
              className="rounded-xl font-bold cursor-pointer"
              onClick={() => setViewingContractShop(null)}
            >
              إغلاق
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <MallReportAndArchiveDialogs
        shops={shops}
        treasuries={treasuries}
        isTerminationModalOpen={isTerminationModalOpen}
        setIsTerminationModalOpen={setIsTerminationModalOpen}
        terminationForm={terminationForm}
        setTerminationForm={setTerminationForm}
        selectedShopForTermination={selectedShopForTermination}
        printTerminationContent={printTerminationContent}
        handleSaveTermination={handleSaveTermination}
        isArchiveModalOpen={isArchiveModalOpen}
        setIsArchiveModalOpen={setIsArchiveModalOpen}
        terminatedArchive={terminatedArchive}
        isStatusReportModalOpen={isStatusReportModalOpen}
        setIsStatusReportModalOpen={setIsStatusReportModalOpen}
        reportShopId={reportShopId}
        setReportShopId={setReportShopId}
        reportDate={reportDate}
        setReportDate={setReportDate}
        reportData={reportData}
        handlePrintStatusReport={handlePrintStatusReport}
      />

      <BulkWhatsAppModal
        open={isBulkWhatsAppOpen}
        onOpenChange={setIsBulkWhatsAppOpen}
        shops={shops}
      />

      <Dialog open={isWhatsAppTestDialogOpen} onOpenChange={setIsWhatsAppTestDialogOpen}>
        <DialogContent className="sm:max-w-md rounded-2xl" dir="rtl">
          <DialogHeader>
            <DialogTitle className="font-black">اختبار اتصال WhatsApp Cloud API</DialogTitle>
            <DialogDescription className="text-sm leading-6">
              يرسل قالب Meta التجريبي hello_world فقط إلى رقم موجود ومؤكد في قائمة Test Recipients داخل Meta.
              لن تُرسل أي رسالة إلى مستأجري المول من هذه النافذة.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <label className="text-sm font-bold" htmlFor="whatsapp-test-recipient">رقم المستلم التجريبي بكود الدولة</label>
            <Input
              id="whatsapp-test-recipient"
              type="tel"
              inputMode="tel"
              dir="ltr"
              value={whatsAppTestRecipient}
              onChange={(event) => setWhatsAppTestRecipient(event.target.value)}
              placeholder="+20 10xxxxxxxx"
              className="h-10 rounded-xl text-left"
            />
            <p className="text-xs text-muted-foreground">
              يجب أن يكون الرقم قد أُضيف وتم التحقق منه في Meta API Setup، وأن يكون ضمن WHATSAPP_TEST_RECIPIENTS في Supabase Secrets.
            </p>
            {whatsAppTestMessageId && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs">
                <div className="font-bold text-emerald-700 dark:text-emerald-300">قبلت Meta طلب الإرسال</div>
                <div className="mt-1 break-all font-mono" dir="ltr">Message ID: {whatsAppTestMessageId}</div>
                <div className="mt-1 text-muted-foreground">هذه ليست حالة تسليم نهائية.</div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setIsWhatsAppTestDialogOpen(false)}>
              إغلاق
            </Button>
            <Button type="button" disabled={isWhatsAppTestSending} onClick={handleSendWhatsAppApiTest}>
              {isWhatsAppTestSending ? "جارٍ الإرسال..." : "إرسال رسالة الاختبار"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
