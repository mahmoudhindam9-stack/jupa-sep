// @ts-nocheck
import { createFileRoute, useLocation, useNavigate, Link } from "@tanstack/react-router";
import { extractTabParam, useSyncedSubTab } from "@/components/navigation/navigationRegistry";
import React, { useState, useEffect, useMemo } from "react";
import { useToast } from "@/hooks/use-toast";
import { useSettings } from "@/hooks/use-settings";
import {
  erpStore,
  type Employee,
  type AttendanceRecord,
  type EmployeeLoan,
  type PayrollRecord,
  type SystemUser,
} from "@/shared/services/erpStore";
import { groupEmployeeLoans } from "@/shared/utils/employeeLoanGroups";
import {
  getActiveUserPermissionsSync,
  hasAnyRequestedPermission,
  PERMISSIONS_UPDATED_EVENT,
  getDefaultPermissionsForRole,
  notifyPermissionsUpdated,
} from "@/shared/services/userAuthorization";
import {
  DEFAULT_NEW_USER_PASSWORD,
  isDefaultTemporaryPassword,
  normalizeManagedUsername,
  userValidationErrorMessage,
  validateManagedUserForm,
} from "@/features/auth/services/managedUserValidation";
import { queueUserChange } from "@/features/auth/services/userDirectorySync";
import { syncNowWithCloud } from "@/shared/services/appSync";
import { printRawHtml } from "@/shared/utils/printAccountingDocument";
import { UsersPage } from "@/components/admin/UsersPageView";
import { PhoneWithCountryCodeInput } from "@/components/ui/phone-country-input";
import {
  buildVoucherWhatsAppMessage,
  normalizeWhatsAppPhone,
} from "@/shared/utils/phoneCountryCode";
import { openWhatsAppConversation } from "@/shared/utils/mallWhatsApp";
import { translator } from "@/shared/services/translationService";
import { sendPrivateSalarySlipMessages } from "@/components/Chatbot";
import { validateRequiredEmployeeEnglishName } from "@/shared/services/chatEmployeeName";
import { compressImageFileToDataUrl, isSafeImageSrc } from "@/shared/utils/imageUpload";
import {
  Users,
  UserPlus,
  CalendarDays,
  Coins,
  FileSpreadsheet,
  PlusCircle,
  Briefcase,
  Phone,
  Calendar,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Trash2,
  Edit2,
  DollarSign,
  Filter,
  Check,
  UserCheck,
  HandCoins,
  CreditCard,
  Building2,
  Search,
  CheckSquare,
  Printer,
  ArrowRight,
  Scissors,
  Send,
  Lock,
  Camera,
  Upload,
  X,
  Eye,
  ShieldCheck,
  ArrowUpLeft,
  Sparkles,
} from "lucide-react";
import { BulkHrAiModal } from "@/components/ai/BulkHrAiModal";
import { ViewModeToggle, useViewMode } from "@/components/ui/view-mode-toggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export const Route = createFileRoute("/admin/hr")({
  head: () => ({ meta: [{ title: "إدارة الموارد البشرية وشؤون الموظفين" }] }),
  component: HRPage,
});

function HRPage() {
  const { toast } = useToast();
  const {
    currency,
    exchangeRates,
    formatPrice,
    convertPrice,
    formatConvertedPrice,
    formatTreasuryCurrency,
  } = useSettings();

  // ERP Store subscription + Real-time Cloud Sync listener
  const [erpState, setErpState] = useState(() => ({ ...erpStore.getState() }));
  useEffect(() => {
    const syncFromStore = () => {
      setErpState({ ...erpStore.getState() });
    };
    const unsub = erpStore.subscribe(syncFromStore);
    window.addEventListener("erp-state-updated", syncFromStore);
    window.addEventListener("restocash-user-sync-updated", syncFromStore);
    void syncNowWithCloud();
    return () => {
      unsub();
      window.removeEventListener("erp-state-updated", syncFromStore);
      window.removeEventListener("restocash-user-sync-updated", syncFromStore);
    };
  }, []);

  const employees = useMemo(() => erpState.employees || [], [erpState.employees]);
  const attendance = useMemo(() => erpState.attendance || [], [erpState.attendance]);
  const loans = useMemo(() => erpState.loans || [], [erpState.loans]);
  const payrolls = useMemo(() => erpState.payrolls || [], [erpState.payrolls]);
  const loanGroups = useMemo(
    () =>
      groupEmployeeLoans(
        loans,
        employees,
        (amount, fromCurrency, toCurrency, exchangeRate) =>
          erpStore.convertAmountBetweenCurrencies(
            amount,
            fromCurrency,
            toCurrency,
            exchangeRate,
          ),
      ),
    [loans, employees],
  );

  const [activePerms, setActivePerms] = useState<Record<string, boolean>>(() =>
    getActiveUserPermissionsSync(),
  );

  useEffect(() => {
    const refresh = () => setActivePerms(getActiveUserPermissionsSync());
    window.addEventListener(PERMISSIONS_UPDATED_EVENT, refresh);
    const unsub = erpStore.subscribe(refresh);
    return () => {
      window.removeEventListener(PERMISSIONS_UPDATED_EVENT, refresh);
      unsub();
    };
  }, []);

  const canViewEmployees = hasAnyRequestedPermission(activePerms, ["page_hr_employees", "hr"]);
  const canViewAttendance = hasAnyRequestedPermission(activePerms, [
    "page_hr_attendance",
    "hr_view_attendance",
  ]);
  const canViewPayroll = hasAnyRequestedPermission(activePerms, [
    "page_hr_payroll",
    "hr_manage_payroll_loans",
  ]);
  const canViewLoans = hasAnyRequestedPermission(activePerms, [
    "page_hr_loans",
    "hr_manage_payroll_loans",
  ]);
  const canViewUsers = hasAnyRequestedPermission(activePerms, [
    "users_roles",
    "system_manage_users",
  ]);
  const canViewPermissions = hasAnyRequestedPermission(activePerms, [
    "page_hr_permissions",
    "users_roles",
    "system_manage_users",
  ]);
  const canViewRepPayroll = hasAnyRequestedPermission(activePerms, [
    "page_hr_rep_payroll",
    "hr_manage_payroll_loans",
    "hr",
  ]);
  const canViewRepAttendance = hasAnyRequestedPermission(activePerms, [
    "page_hr_rep_attendance",
    "hr_view_attendance",
    "hr",
  ]);
  const canViewRepLoans = hasAnyRequestedPermission(activePerms, [
    "page_hr_rep_loans",
    "hr_manage_payroll_loans",
    "hr",
  ]);

  // Active Tab & 3-Section state (definitions | operations | reports)
  const location = useLocation();
  const navigate = useNavigate();
  const tabParam = extractTabParam(location.search, (location as any).searchStr);

  const openHrSubpage = (tabKey: string) => {
    navigate({
      to: "/admin/hr" as any,
      search: { tab: tabKey } as any,
    });
  };

  const resolveHrSection = (
    raw?: string | null,
  ): "definitions" | "operations" | "reports" => {
    if (
      raw === "definitions" ||
      raw === "employees" ||
      raw === "users" ||
      raw === "permissions"
    ) {
      return "definitions";
    }
    if (raw === "reports" || (raw && raw.startsWith("rep_"))) {
      return "reports";
    }
    return "operations";
  };

  const resolveHrSubTool = (raw?: string | null): string => {
    if (!raw || raw === "grid" || raw === "operations" || raw === "overview") {
      return "operations_hub";
    }
    if (raw === "definitions") return "definitions_hub";
    if (raw === "reports") return "reports_hub";
    if (raw === "rep_payroll" && canViewRepPayroll) return "reports";
    if (raw === "rep_attendance" && canViewRepAttendance) return "reports";
    if (raw === "rep_loans" && canViewRepLoans) return "reports";
    if (raw.startsWith("rep_")) return "reports_hub";
    if (raw === "employees" && canViewEmployees) return "employees";
    if (raw === "users" && canViewUsers) return "users";
    if (raw === "permissions" && canViewPermissions) return "permissions";
    if (raw === "payroll" && canViewPayroll) return "payroll";
    if (raw === "loans" && canViewLoans) return "loans";
    if (raw === "attendance" && canViewAttendance) return "attendance";
    return "operations_hub";
  };

  const [hrSection, setHrSection] = useState<"definitions" | "operations" | "reports">(
    () => resolveHrSection(tabParam),
  );
  const [activeTab, setActiveTab] = useState<string>(() => resolveHrSubTool(tabParam));
  const [activeHrReportView, setActiveHrReportView] = useState<
    "payroll_report" | "attendance_report" | "loans_report"
  >("payroll_report");

  useEffect(() => {
    setHrSection(resolveHrSection(tabParam));
    setActiveTab(resolveHrSubTool(tabParam));
    if (tabParam === "rep_payroll") setActiveHrReportView("payroll_report");
    else if (tabParam === "rep_attendance") setActiveHrReportView("attendance_report");
    else if (tabParam === "rep_loans") setActiveHrReportView("loans_report");
  }, [
    tabParam,
    canViewEmployees,
    canViewAttendance,
    canViewPayroll,
    canViewLoans,
    canViewUsers,
    canViewPermissions,
    canViewRepPayroll,
    canViewRepAttendance,
    canViewRepLoans,
  ]);

  useSyncedSubTab("/admin/hr", hrSection, setHrSection as any, "operations");

  // Search & Filter States
  const [empSearch, setEmpSearch] = useState("");
  const [empDeptFilter, setEmpDeptFilter] = useState("all");
  const [isBulkHrAiOpen, setIsBulkHrAiOpen] = useState(false);

  // Attendance Date
  const [attendanceDate, setAttendanceDate] = useState<string>(
    new Date().toISOString().split("T")[0],
  );

  // Payroll Month
  const [payrollMonth, setPayrollMonth] = useState<string>("2026-07");

  // Automatic Payroll Disbursement Preview & GM Approval States
  const [isDisbursementPreviewOpen, setIsDisbursementPreviewOpen] = useState(false);
  const [disbursementTreasuryId, setDisbursementTreasuryId] = useState<string>("");
  const [disbursementViewMode, setDisbursementViewMode] = useState<"journal" | "sheet">("journal");

  // Cuttable Rectangular Salary Receipts Modal State
  const [isCuttableSlipsOpen, setIsCuttableSlipsOpen] = useState(false);

  // Dialog States
  const [isAddEmpOpen, setIsAddEmpOpen] = useState(false);
  const [isEditEmpOpen, setIsEditEmpOpen] = useState(false);
  const [isAddLoanOpen, setIsAddLoanOpen] = useState(false);
  const [expandedLoanEmployeeId, setExpandedLoanEmployeeId] = useState<string | null>(null);
  const [autoSendLoanWhatsApp, setAutoSendLoanWhatsApp] = useState(true);
  const [isPaySalaryOpen, setIsPaySalaryOpen] = useState(false);
  const [autoSendSalaryWhatsApp, setAutoSendSalaryWhatsApp] = useState(true);
  const [isDeleteEmpOpen, setIsDeleteEmpOpen] = useState(false);
  const [isVoucherOpen, setIsVoucherOpen] = useState(false);
  const [voucherData, setVoucherData] = useState<{
    type: "loan" | "payroll_accrual" | "salary_payment";
    title: string;
    documentNo: string;
    date: string;
    employeeName?: string;
    employeeCode?: string;
    month?: string;
    amount?: number;
    currency?: string;
    treasuryName?: string;
    repaymentMonths?: number;
    notes?: string;
    journalEntries?: any[];
    breakdown?: {
      basic: number;
      bonuses: number;
      deductions: number;
      loans: number;
      net: number;
      employeeCount?: number;
    };
  } | null>(null);

  const handlePrintVoucher = (vData: typeof voucherData) => {
    if (!vData) return;
    const fullHtml = `<!DOCTYPE html>
<html lang="ar">
<head>
  <meta charset="utf-8" />
  <title>${vData.title}</title>
  <style>
    @page { size: A5 landscape; margin: 5mm; }
    * { box-sizing: border-box; }
    body { font-family: Tahoma, 'Segoe UI', Arial, sans-serif; direction: rtl; margin: 0; padding: 10px 14px; color: #000000; background: #fff; text-align: right; }
    .header { text-align: center; border-bottom: 2.5px solid #000000; padding-bottom: 6px; margin-bottom: 10px; }
    .header h1 { margin: 0; font-size: 21px; color: #000000; font-weight: 900; }
    .header p { margin: 2px 0 0; font-size: 12.5px; font-weight: bold; color: #000000; }
    .doc-banner { background: #f5f5f5; border: 1.5px solid #000000; border-radius: 6px; padding: 8px 14px; margin-bottom: 10px; display: flex; justify-content: space-between; font-size: 13.5px; font-weight: 900; }
    .doc-banner span { color: #000000; }
    .section-title { font-size: 14.5px; font-weight: 900; color: #000000; border-right: 4px solid #000000; padding-right: 8px; margin: 10px 0 6px; }
    .info-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px 14px; font-size: 13.5px; background: #fafafa; padding: 8px 12px; border: 1.5px solid #000000; border-radius: 6px; margin-bottom: 10px; }
    .info-item { display: flex; justify-content: space-between; padding: 4px 6px; border-bottom: 1px solid #cbd5e1; }
    .info-label { color: #000000; font-weight: bold; }
    .info-val { font-weight: 900; color: #000000; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 6px; margin-bottom: 10px; }
    th { background: #eeeeee; color: #000000; font-weight: 900; padding: 6px 8px; border: 1.5px solid #000000; text-align: right; }
    td { border: 1.5px solid #000000; padding: 6px 8px; text-align: right; vertical-align: top; }
    .totals-box { margin-top: 10px; display: flex; justify-content: flex-end; gap: 16px; font-size: 18px; font-weight: 900; }
    .total-badge { background: #ffffff; border: 2px solid #000000; color: #000000; padding: 8px 18px; border-radius: 8px; }
    .signatures { margin-top: 18px; display: flex; justify-content: space-between; text-align: center; font-size: 13px; color: #000000; }
    .sig-box { flex: 1; margin: 0 12px; }
    .sig-line { border-top: 1.5px dashed #000000; margin-top: 26px; padding-top: 5px; font-weight: 900; }
    .footer { margin-top: 12px; font-size: 10.5px; color: #000000; text-align: center; border-top: 1px solid #000000; padding-top: 6px; }
    @media print { body { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }
  </style>
</head>
<body>
  <div class="header">
    <h1>Restocash ERP</h1>
    <p>إدارة الموارد البشرية وشؤون الموظفين</p>
    <h2 style="margin-top:10px; color:#0284c7; font-size:18px;">${vData.title}</h2>
  </div>

  <div class="doc-banner">
    <div>رقم المستند: <span>${vData.documentNo}</span></div>
    <div>تاريخ الإصدار: <span>${vData.date}</span></div>
    <div>الحالة: <span style="color:#16a34a;">معتمد ومسجل دفترياً</span></div>
  </div>

  ${
    vData.employeeName
      ? `<div class="info-grid">
          <div class="info-item"><span class="info-label">اسم الموظف:</span><span class="info-val">${vData.employeeName}</span></div>
          <div class="info-item"><span class="info-label">كود الموظف:</span><span class="info-val">${vData.employeeCode || "-"}</span></div>
          ${vData.month ? `<div class="info-item"><span class="info-label">عن شهر:</span><span class="info-val">${vData.month}</span></div>` : ""}
          ${vData.treasuryName ? `<div class="info-item"><span class="info-label">خزينة الصرف:</span><span class="info-val">${vData.treasuryName}</span></div>` : ""}
          ${vData.repaymentMonths ? `<div class="info-item"><span class="info-label">مدة السداد:</span><span class="info-val">${vData.repaymentMonths} أشهر</span></div>` : ""}
          ${vData.notes ? `<div class="info-item"><span class="info-label">ملاحظات:</span><span class="info-val">${vData.notes}</span></div>` : ""}
        </div>`
      : ""
  }

  ${
    vData.breakdown
      ? `<div class="section-title">تفاصيل ومكونات الاستحقاق والخصم</div>
        <table>
          <thead>
            <tr>
              <th>بيان العنصر</th>
              <th style="text-align:left;">المبلغ</th>
            </tr>
          </thead>
          <tbody>
            <tr><td>الراتب الأساسي المستحق</td><td style="text-align:left; font-weight:bold;">${vData.breakdown.basic.toLocaleString()} ${vData.currency}</td></tr>
            ${vData.breakdown.bonuses ? `<tr><td>المكافآت والبدلات</td><td style="text-align:left; color:#16a34a; font-weight:bold;">+${vData.breakdown.bonuses.toLocaleString()} ${vData.currency}</td></tr>` : ""}
            ${vData.breakdown.deductions ? `<tr><td>خصومات الحضور والغياب</td><td style="text-align:left; color:#dc2626; font-weight:bold;">-${vData.breakdown.deductions.toLocaleString()} ${vData.currency}</td></tr>` : ""}
            ${vData.breakdown.loans ? `<tr><td>استقطاع اقساط السلف والقروض</td><td style="text-align:left; color:#dc2626; font-weight:bold;">-${vData.breakdown.loans.toLocaleString()} ${vData.currency}</td></tr>` : ""}
            <tr style="background:#f0fdf4; font-weight:bold; font-size:13px;">
              <td>صافي المستحق للصرف</td>
              <td style="text-align:left; color:#166534;">${vData.breakdown.net.toLocaleString()} ${vData.currency}</td>
            </tr>
          </tbody>
        </table>`
      : ""
  }

  ${
    vData.amount && !vData.breakdown
      ? `<div class="totals-box">
          <div class="total-badge">إجمالي المبلغ المصروف: ${vData.amount.toLocaleString()} ${vData.currency}</div>
        </div>`
      : ""
  }

  ${
    vData.journalEntries && vData.journalEntries.length > 0
      ? `<div class="section-title">القيد المحاسبي التلقائي المترتب (General Ledger Journal)</div>
        <table>
          <thead>
            <tr>
              <th>رقم الحساب</th>
              <th>اسم الحساب</th>
              <th style="text-align:left;">مدين (+)</th>
              <th style="text-align:left;">دائن (-)</th>
              <th>البيان والوصف</th>
            </tr>
          </thead>
          <tbody>
            ${vData.journalEntries
              .flatMap((je: any) => je.lines || [])
              .map(
                (line: any) => `
              <tr>
                <td style="font-family:monospace; font-weight:bold;">${line.account_code}</td>
                <td>${line.account_name || "حساب محاسبي"}</td>
                <td style="text-align:left; font-weight:bold; ${line.debit > 0 ? "color:#16a34a;" : ""}">${line.debit > 0 ? line.debit.toLocaleString() + " " + (line.currency || vData.currency) : "-"}</td>
                <td style="text-align:left; font-weight:bold; ${line.credit > 0 ? "color:#dc2626;" : ""}">${line.credit > 0 ? line.credit.toLocaleString() + " " + (line.currency || vData.currency) : "-"}</td>
                <td>${line.description || line.note || "-"}</td>
              </tr>
            `,
              )
              .join("")}
          </tbody>
        </table>`
      : ""
  }

  <div class="signatures">
    <div class="sig-box"><div class="sig-line">${vData.employeeName ? `المستلم: ${vData.employeeName}` : "إعداد مسؤول HR"}</div></div>
    <div class="sig-box"><div class="sig-line">المراجعة والتدقيق المحاسبي</div></div>
    <div class="sig-box"><div class="sig-line">اعتماد المدير المالي / العام</div></div>
  </div>

  <div class="footer">
    مستند HR ومالي إلكتروني صادر من نظام Restocash ERP - تم إنشاؤه بتاريخ ${new Date().toLocaleDateString("ar-EG")} ${new Date().toLocaleTimeString("ar-EG")}
  </div>
</body>
</html>`;

    printRawHtml(fullHtml);
  };

  const viewLoanVoucher = (l: EmployeeLoan) => {
    const emp = employees.find((e) => e.id === l.employee_id);
    const linkedVoucher = (erpState.vouchers || []).find(
      (voucher) => voucher.id === l.linked_voucher_id || voucher.employee_loan_id === l.id,
    );
    const treasuryId = linkedVoucher?.treasury_id || l.treasury_id;
    const tr = (erpState.treasuries || []).find((t) => t.id === treasuryId);
    const loanRef = `LOAN-${l.id.slice(-6).toUpperCase()}`;
    const voucherRef = String(linkedVoucher?.reference_number || linkedVoucher?.id || loanRef);
    const je = (erpState.journalEntries || []).find(
      (j) =>
        j.reference === voucherRef ||
        j.reference === loanRef ||
        j.description?.includes(voucherRef) ||
        j.description?.includes(loanRef),
    );
    setVoucherData({
      type: "loan",
      title: "سند صرف سلفة مالية للموظف",
      documentNo: voucherRef,
      date: String(linkedVoucher?.created_at || l.date || "").slice(0, 10),
      employeeName: emp?.name,
      employeeCode: emp?.employee_code ? `#${emp.employee_code}` : emp?.id,
      amount: Number(linkedVoucher?.amount ?? l.amount),
      currency: linkedVoucher?.currency || l.currency,
      treasuryName: tr?.name_ar || "الخزينة الرئيسية",
      repaymentMonths: l.repayment_months,
      notes: l.notes,
      journalEntries: je ? [je] : [],
    });
    setIsVoucherOpen(true);
  };

  const viewPayrollVoucher = (p: PayrollRecord) => {
    const emp = employees.find((e) => e.id === p.employee_id);
    const tr = (erpState.treasuries || []).find((t) => t.id === p.payment_treasury_id);
    const ref = `PAY-${p.id.substring(4, 9).toUpperCase()}`;
    const je = (erpState.journalEntries || []).find(
      (j) => j.reference === ref || j.description?.includes(p.month),
    );
    setVoucherData({
      type: "salary_payment",
      title: `إشعار وسند صرف راتب موظف - شهر ${p.month}`,
      documentNo: ref,
      date: p.payment_date || new Date().toISOString().split("T")[0],
      employeeName: emp?.name,
      employeeCode: emp?.employee_code ? `#${emp.employee_code}` : emp?.id,
      month: p.month,
      amount: p.net_salary,
      currency: p.currency,
      treasuryName: tr?.name_ar || "خزينة الصرف",
      journalEntries: je ? [je] : [],
      breakdown: {
        basic: p.basic_salary,
        bonuses: p.bonuses,
        deductions: p.deductions,
        loans: p.loan_deduction,
        net: p.net_salary,
      },
    });
    setIsVoucherOpen(true);
  };

  const openAccrualVoucher = (month: string) => {
    const monthPayrolls = (erpState.payrolls || []).filter((p) => p.month === month);
    const accrualEntries = (erpState.journalEntries || []).filter(
      (j) =>
        j.id?.startsWith(`PAYROLL-ACCRUAL-${month}`) ||
        j.description?.includes(`استحقاق رواتب وأجور شهر ${month}`) ||
        j.reference?.includes(`ACCRUAL-${month}`),
    );
    setVoucherData({
      type: "payroll_accrual",
      title: `سند قيد استحقاق رواتب وأجور شهر ${month}`,
      documentNo: accrualEntries[0]?.reference || `ACCRUAL-${month}`,
      date: `${month}-28`,
      month,
      currency: accrualEntries[0]?.currency || monthPayrolls[0]?.currency || "EGP",
      journalEntries: accrualEntries,
      breakdown: {
        basic: monthPayrolls.reduce((s, p) => s + (p.basic_salary || 0), 0),
        bonuses: monthPayrolls.reduce((s, p) => s + (p.bonuses || 0), 0),
        deductions: monthPayrolls.reduce((s, p) => s + (p.deductions || 0), 0),
        loans: monthPayrolls.reduce((s, p) => s + (p.loan_deduction || 0), 0),
        net: monthPayrolls.reduce((s, p) => s + (p.net_salary || 0), 0),
        employeeCount: monthPayrolls.length,
      },
    });
    setIsVoucherOpen(true);
  };

  // Selected Elements for Edit/Pay/Delete
  const [selectedEmp, setSelectedEmp] = useState<Employee | null>(null);
  const [empToDelete, setEmpToDelete] = useState<Employee | null>(null);
  const [selectedPayroll, setSelectedPayroll] = useState<PayrollRecord | null>(null);
  const [paySalaryTreasuryId, setPaySalaryTreasuryId] = useState<string>("");

  // Preset Job Titles & Departments (user can pick with 1 click or type any custom title)
  const DEFAULT_JOB_TITLES = [
    "عمالة يومية",
    "أمن وحراسة",
    "نظافة وخدمات",
    "شيف / مطبخ",
    "مساعد مطبخ",
    "كابتن صالة",
    "كاشير",
    "سائق / توصيل",
    "صيانة وفني",
    "موظف حديقة وألعاب",
    "أمين مخزن",
    "محاسب",
    "مدير فرع",
  ];
  const DEFAULT_DEPARTMENTS = [
    "المطبخ",
    "الصالة والتوصيل",
    "العمالة اليومية",
    "الأمن والحراسة",
    "النظافة والخدمات",
    "الحديقة والألعاب",
    "المول والمحلات",
    "المخازن",
    "الصيانة",
    "الإدارة",
  ];

  const availableJobTitles = useMemo(() => {
    const set = new Set<string>(DEFAULT_JOB_TITLES);
    (employees || []).forEach((e) => {
      if (e.job_title && e.job_title.trim()) set.add(e.job_title.trim());
    });
    return Array.from(set);
  }, [employees]);

  const availableDepartments = useMemo(() => {
    const set = new Set<string>(DEFAULT_DEPARTMENTS);
    (employees || []).forEach((e) => {
      if (e.department && e.department.trim()) set.add(e.department.trim());
    });
    return Array.from(set);
  }, [employees]);

  // Employee Form State
  const [empForm, setEmpForm] = useState({
    employee_code: erpStore.getNextEmployeeCode(),
    name: "",
    name_en: "",
    job_title: "",
    department: "المطبخ",
    phone: "",
    email: "",
    hire_date: new Date().toISOString().split("T")[0],
    salary: 5000,
    salary_period: "monthly" as NonNullable<Employee["salary_period"]>,
    currency: "USD",
    status: "active" as Employee["status"],
    photo_url: "",
  });

  const handleEmployeePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file, { maxDimension: 320, quality: 0.8 });
      setEmpForm((prev) => ({ ...prev, photo_url: dataUrl }));
    } catch (err: any) {
      toast({
        title: "تعذر رفع صورة الموظف",
        description: err?.message || "يرجى اختيار صورة صالحة.",
        variant: "destructive",
      });
    }
  };

  // Linked / New User Account State inside Employee Dialog
  // Default is "none" so non-app workers (daily labor, security, cleaning, etc.) never get auto user accounts
  const [empUserLinkMode, setEmpUserLinkMode] = useState<"create_new" | "link_existing" | "none">(
    "none",
  );
  const [empLinkedUserId, setEmpLinkedUserId] = useState<string>("");
  const [empNewUserForm, setEmpNewUserForm] = useState({
    username: "",
    email: "",
    role: "cashier",
    password: DEFAULT_NEW_USER_PASSWORD,
    confirmPassword: DEFAULT_NEW_USER_PASSWORD,
  });

  const findLinkedUserForEmployee = (emp: Employee | null | undefined): SystemUser | undefined => {
    if (!emp) return undefined;
    const allUsers = erpState.users || [];
    const empLinkedId = String(emp.linked_user_id || "").trim();
    const empLinkedUsername = String(emp.linked_username || "").trim().toLowerCase();
    const empCode = String(emp.employee_code || "").trim();
    const empName = String(emp.name || "").trim().toLowerCase();
    const empEmail = String(emp.email || "").trim().toLowerCase();
    return allUsers.find((u) => {
      const uId = String(u.id || "").trim();
      const uUsername = String(u.username || "").trim().toLowerCase();
      const uCode = String(u.employee_code || "").trim();
      const uName = String(u.full_name || "").trim().toLowerCase();
      const uEmail = String(u.email || "").trim().toLowerCase();
      return (
        (empLinkedId && uId && empLinkedId === uId) ||
        (empLinkedUsername && uUsername && empLinkedUsername === uUsername) ||
        (empCode && uCode && empCode === uCode) ||
        (empName && uName && empName === uName) ||
        (empEmail && uEmail && empEmail === uEmail)
      );
    });
  };

  // Loan Form State
  const [loanForm, setLoanForm] = useState({
    employee_id: "",
    amount: 1000,
    currency: "USD",
    repayment_months: 2,
    deduction_frequency: "monthly" as "daily" | "monthly",
    repayment_days: 10,
    deduction_start_date: new Date().toISOString().split("T")[0],
    treasury_id: "",
    notes: "",
  });

  // Reset forms helper
  const resetEmpForm = () => {
    setEmpForm({
      employee_code: erpStore.getNextEmployeeCode(),
      name: "",
      name_en: "",
      job_title: "",
      department: "المطبخ",
      phone: "",
      email: "",
      hire_date: new Date().toISOString().split("T")[0],
      salary: 5000,
      salary_period: "monthly",
      currency: "USD",
      status: "active",
      photo_url: "",
    });
    // Do NOT auto-create user accounts for new employees (daily labor, security, etc. don't use the app)
    setEmpUserLinkMode("none");
    setEmpLinkedUserId("");
    setEmpNewUserForm({
      username: "",
      email: "",
      role: "cashier",
      password: DEFAULT_NEW_USER_PASSWORD,
      confirmPassword: DEFAULT_NEW_USER_PASSWORD,
    });
  };

  const openAddEmployeeDialog = () => {
    resetEmpForm();
    setIsAddEmpOpen(true);
  };

  const resetLoanForm = () => {
    const activeEmp = employees.find((e) => e.status === "active") || employees[0];
    const activeTreasury = erpState.treasuries?.find((t) => !t.deleted) || erpState.treasuries?.[0];
    setLoanForm({
      employee_id: activeEmp?.id || "",
      amount: 1000,
      currency: activeEmp?.currency || "EGP",
      repayment_months: 2,
      treasury_id: activeTreasury?.id || "",
      notes: "",
    });
  };

  const openLoanDialog = () => {
    resetLoanForm();
    setIsAddLoanOpen(true);
  };

  // HR Executive Stats (Valued in active page currency & exchange rate)
  const activeEmployeesCount = employees.filter((e) => e.status === "active").length;
  const totalPayrollCost = useMemo(() => {
    return employees
      .filter((e) => e.status === "active")
      .reduce((sum, emp) => sum + convertPrice(Number(emp.salary) || 0, emp.currency || "EGP"), 0);
  }, [employees, convertPrice]);

  const activeLoansCount = loans.filter((l) => l.status === "active").length;
  const activeLoansAmount = useMemo(() => {
    return loans
      .filter((l) => l.status === "active")
      .reduce(
        (sum, l) =>
          sum +
          convertPrice(
            Math.max(0, Number(l.amount || 0) - Number(l.paid_amount || 0)),
            l.currency || "EGP",
          ),
        0,
      );
  }, [loans, convertPrice]);

  // Filter Employees
  const filteredEmployees = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    return employees.filter((emp) => {
      const matchSearch =
        !q ||
        (emp.name || "").toLowerCase().includes(q) ||
        (emp.name_en || "").toLowerCase().includes(q) ||
        (emp.job_title || "").toLowerCase().includes(q) ||
        (emp.phone || "").includes(q) ||
        String(emp.employee_code || "")
          .toLowerCase()
          .includes(q);
      const matchDept = empDeptFilter === "all" || emp.department === empDeptFilter;
      return matchSearch && matchDept;
    });
  }, [employees, empSearch, empDeptFilter]);

  const filteredValuedSalariesTotal = useMemo(() => {
    return filteredEmployees.reduce(
      (sum, emp) => sum + convertPrice(Number(emp.salary) || 0, emp.currency || "EGP"),
      0,
    );
  }, [filteredEmployees, convertPrice]);

  const buildFallbackEmployeeUsername = (
    rawUsernameInput: string,
    empName: string,
    empCode: string,
    existingUsers: SystemUser[],
  ): string => {
    const explicit = normalizeManagedUsername(rawUsernameInput);
    if (explicit.length >= 3) return explicit;

    const asciiFromName = normalizeManagedUsername(
      empName
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ".")
        .replace(/[^a-z0-9._-]/g, ""),
    );
    const codeDigits = String(empCode || "").replace(/[^0-9a-z]/gi, "").toLowerCase();
    let candidate =
      asciiFromName.length >= 3
        ? asciiFromName
        : `user.${codeDigits || Math.floor(1000 + Math.random() * 9000)}`;

    const taken = new Set(
      existingUsers.map((u) => String(u.username || "").trim().toLowerCase()),
    );
    if (taken.has(candidate)) {
      candidate = `${candidate}.${codeDigits || Math.floor(10 + Math.random() * 89)}`;
    }
    return candidate;
  };

  const syncEmployeeUserAccount = async (
    savedEmpCode: string,
    empName: string,
    empPhone: string,
    empEmail: string,
    empNameEn: string = "",
  ): Promise<string | null> => {
    const existingUsers = erpStore.getState().users || [];
    const trimmedEmpName = empName.trim();
    const trimmedEmpNameEn = empNameEn.trim();

    if (empUserLinkMode === "create_new") {
      const rawUsername = buildFallbackEmployeeUsername(
        empNewUserForm.username,
        trimmedEmpNameEn || trimmedEmpName,
        savedEmpCode,
        existingUsers,
      );
      const effectiveEmail =
        (empNewUserForm.email || empEmail || "").trim().toLowerCase() ||
        `${rawUsername}@restocash.com`;
      const effectivePassword = empNewUserForm.password?.trim() || DEFAULT_NEW_USER_PASSWORD;
      const effectiveConfirm =
        empNewUserForm.confirmPassword?.trim() || effectivePassword;

      const validatedForm = validateManagedUserForm({
        fullName: trimmedEmpName,
        username: rawUsername,
        email: effectiveEmail,
        phone: empPhone,
        password: effectivePassword,
        passwordConfirmation: effectiveConfirm,
        role: empNewUserForm.role || "cashier",
        hosted: true,
        requireEmail: true,
        requirePassword: true,
        requirePasswordConfirmation: true,
        existingUsers,
        editingUserId: null,
      });

      const permissions = getDefaultPermissionsForRole(validatedForm.role);
      const newUser: SystemUser = {
        id: `u-${Date.now()}`,
        employee_code: savedEmpCode,
        full_name: validatedForm.fullName,
        ...(trimmedEmpNameEn ? { full_name_en: trimmedEmpNameEn } : {}),
        username: validatedForm.username,
        email: validatedForm.email || `${validatedForm.username}@restocash.com`,
        phone: validatedForm.phone,
        role: validatedForm.role as any,
        password: effectivePassword,
        must_change_password: isDefaultTemporaryPassword(effectivePassword),
        permissions,
        created_at: new Date().toISOString(),
      };

      if (typeof window !== "undefined") {
        if (newUser.must_change_password) {
          localStorage.removeItem(`restocash_pwd_changed_${newUser.username}`);
        } else {
          localStorage.setItem(`restocash_pwd_changed_${newUser.username}`, "1");
        }
      }

      erpStore.upsertUser(newUser);
      erpStore.updateUserPermission(newUser.username, permissions);
      notifyPermissionsUpdated();

      const syncResult = await queueUserChange({
        kind: "create",
        localUserId: newUser.id,
        username: newUser.username,
        email: newUser.email,
        password: effectivePassword,
        profile: {
          employee_code: savedEmpCode,
          username: newUser.username,
          email: newUser.email,
          full_name: newUser.full_name,
          phone: newUser.phone,
          role: newUser.role,
          permissions,
        },
      }).catch((syncErr: any) => ({
        synced: false,
        queued: true,
        error: syncErr?.message || "تعذرت المزامنة الفورية مع قاعدة البيانات",
      }));

      if (syncResult && (syncResult as any).error && !(syncResult as any).synced) {
        toast({
          title: "تنبيه مزامنة المستخدم",
          description: `تم حفظ حساب (@${newUser.username}) محلياً وإضافته لقائمة الانتظار: ${(syncResult as any).error}`,
        });
      }

      return `وتم إنشاء وربط حساب المستخدم (@${newUser.username}) في دليل المستخدمين`;
    }

    if (empUserLinkMode === "link_existing" && empLinkedUserId) {
      const targetUser = existingUsers.find((u) => u.id === empLinkedUserId);
      if (!targetUser) {
        throw new Error("حساب المستخدم المختار للربط غير موجود.");
      }
      const permissions =
        targetUser.permissions ||
        erpStore.getState().userPermissions?.[targetUser.username] ||
        getDefaultPermissionsForRole(targetUser.role || "cashier");

      const updatedUser: SystemUser = {
        ...targetUser,
        employee_code: savedEmpCode,
        full_name: trimmedEmpName,
        ...(trimmedEmpNameEn ? { full_name_en: trimmedEmpNameEn } : {}),
        phone: empPhone || targetUser.phone,
        email: (empEmail || targetUser.email || `${targetUser.username}@restocash.com`)
          .trim()
          .toLowerCase(),
        permissions,
      };

      erpStore.upsertUser(updatedUser);
      erpStore.updateUserPermission(updatedUser.username, permissions);
      notifyPermissionsUpdated();

      await queueUserChange({
        kind: "upsert",
        userId: updatedUser.id,
        username: updatedUser.username,
        profile: {
          employee_code: savedEmpCode,
          id: updatedUser.id,
          username: updatedUser.username,
          email: updatedUser.email,
          full_name: updatedUser.full_name,
          phone: updatedUser.phone,
          role: updatedUser.role,
          permissions,
        },
      }).catch((syncErr: any) => {
        toast({
          title: "تنبيه مزامنة المستخدم",
          description: `تم ربط الحساب محلياً وسيتم إكمال المزامنة لاحقاً: ${syncErr?.message || ""}`,
        });
      });

      return `وتم ربط الموظف بحساب المستخدم (@${updatedUser.username}) برقم وظيفي موحد (#${savedEmpCode})`;
    }

    return null;
  };

  // Handle Employee Actions
  const handleAddEmployeeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!empForm.name.trim() || !empForm.job_title.trim() || !empForm.phone.trim()) {
      toast({
        title: "خطأ في الإدخال",
        description: "يرجى ملء جميع الحقول الإلزامية (الاسم، الاسم بالإنجليزي، المسمى الوظيفي، رقم الهاتف).",
        variant: "destructive",
      });
      return;
    }
    const englishNameValidation = validateRequiredEmployeeEnglishName(empForm.name_en);
    if (!englishNameValidation.valid) {
      toast({
        title: "الاسم بالإنجليزي إجباري",
        description:
          englishNameValidation.errorAr ||
          "يرجى إدخال اسم الموظف بالإنجليزي (حقل إجباري).",
        variant: "destructive",
      });
      return;
    }
    try {
      const existingUsers = erpStore.getState().users || [];
      const fallbackUsername =
        empUserLinkMode === "create_new"
          ? buildFallbackEmployeeUsername(
              empNewUserForm.username,
              englishNameValidation.normalized || empForm.name,
              empForm.employee_code,
              existingUsers,
            )
          : "";

      const resolvedEmail =
        empUserLinkMode === "create_new"
          ? (
              empNewUserForm.email ||
              empForm.email ||
              (fallbackUsername ? `${fallbackUsername}@restocash.com` : "")
            )
              .trim()
              .toLowerCase()
          : empForm.email.trim().toLowerCase();

      // Pre-validate user creation if mode === "create_new" before adding employee
      if (empUserLinkMode === "create_new") {
        const effectivePassword = empNewUserForm.password?.trim() || DEFAULT_NEW_USER_PASSWORD;
        validateManagedUserForm({
          fullName: empForm.name.trim(),
          username: fallbackUsername,
          email: resolvedEmail || `${fallbackUsername}@restocash.com`,
          phone: empForm.phone,
          password: effectivePassword,
          passwordConfirmation: empNewUserForm.confirmPassword?.trim() || effectivePassword,
          role: empNewUserForm.role || "cashier",
          hosted: true,
          requireEmail: true,
          requirePassword: true,
          requirePasswordConfirmation: true,
          existingUsers,
          editingUserId: null,
        });
      }

      const createdEmp = erpStore.addEmployee({
        ...empForm,
        name: empForm.name.trim(),
        name_en: englishNameValidation.normalized,
        email: resolvedEmail,
        salary: Number(empForm.salary) || 0,
      });

      const userSummary = await syncEmployeeUserAccount(
        createdEmp.employee_code || empForm.employee_code,
        createdEmp.name,
        createdEmp.phone,
        resolvedEmail,
        englishNameValidation.normalized,
      );

      setErpState({ ...erpStore.getState() });
      void syncNowWithCloud();
      toast({
        title: "تم حفظ الموظف بنجاح ✓",
        description: `تم تسجيل الموظف (${createdEmp.name} / ${englishNameValidation.normalized}) برقم وظيفي (#${createdEmp.employee_code})${
          userSummary ? ` ${userSummary}.` : "."
        }`,
      });
      setIsAddEmpOpen(false);
      resetEmpForm();
    } catch (err: any) {
      toast({
        title: "خطأ في إضافة الموظف أو حساب المستخدم",
        description: userValidationErrorMessage(err) || err.message || "تعذر إضافة الموظف.",
        variant: "destructive",
      });
    }
  };

  const handleEditEmployeeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmp) return;
    if (!empForm.name.trim() || !empForm.job_title.trim() || !empForm.phone.trim()) {
      toast({
        title: "خطأ في الإدخال",
        description: "يرجى ملء جميع الحقول الإلزامية.",
        variant: "destructive",
      });
      return;
    }
    const rawNameEn = String(empForm.name_en || "").trim();
    if (rawNameEn) {
      const englishCheck = validateRequiredEmployeeEnglishName(rawNameEn);
      if (!englishCheck.valid) {
        toast({
          title: "تنسيق الاسم بالإنجليزي غير صحيح",
          description: englishCheck.errorAr,
          variant: "destructive",
        });
        return;
      }
    }
    try {
      const existingUsers = erpStore.getState().users || [];
      const fallbackUsername =
        empUserLinkMode === "create_new"
          ? buildFallbackEmployeeUsername(
              empNewUserForm.username,
              rawNameEn || empForm.name,
              empForm.employee_code,
              existingUsers,
            )
          : "";

      const resolvedEmail =
        empUserLinkMode === "create_new"
          ? (
              empNewUserForm.email ||
              empForm.email ||
              (fallbackUsername ? `${fallbackUsername}@restocash.com` : "")
            )
              .trim()
              .toLowerCase()
          : empForm.email.trim().toLowerCase();

      if (empUserLinkMode === "create_new") {
        const effectivePassword = empNewUserForm.password?.trim() || DEFAULT_NEW_USER_PASSWORD;
        validateManagedUserForm({
          fullName: empForm.name.trim(),
          username: fallbackUsername,
          email: resolvedEmail || `${fallbackUsername}@restocash.com`,
          phone: empForm.phone,
          password: effectivePassword,
          passwordConfirmation: empNewUserForm.confirmPassword?.trim() || effectivePassword,
          role: empNewUserForm.role || "cashier",
          hosted: true,
          requireEmail: true,
          requirePassword: true,
          requirePasswordConfirmation: true,
          existingUsers,
          editingUserId: null,
        });
      }

      erpStore.updateEmployee(selectedEmp.id, {
        ...empForm,
        name: empForm.name.trim(),
        name_en: rawNameEn,
        email: resolvedEmail,
        salary: Number(empForm.salary) || 0,
      });

      const userSummary = await syncEmployeeUserAccount(
        empForm.employee_code,
        empForm.name.trim(),
        empForm.phone,
        resolvedEmail,
        rawNameEn,
      );

      setErpState({ ...erpStore.getState() });
      void syncNowWithCloud();
      toast({
        title: "تم التحديث بنجاح ✓",
        description: `تم حفظ تعديلات الموظف: ${empForm.name}${
          userSummary ? ` ${userSummary}.` : "."
        }`,
      });
      setIsEditEmpOpen(false);
      setSelectedEmp(null);
      resetEmpForm();
    } catch (err: any) {
      toast({
        title: "خطأ في التحديث",
        description: userValidationErrorMessage(err) || err.message || "تعذر تحديث بيانات الموظف.",
        variant: "destructive",
      });
    }
  };

  const openDeleteDialog = (emp: Employee) => {
    setEmpToDelete(emp);
    setIsDeleteEmpOpen(true);
  };

  const handleConfirmDeleteEmployee = () => {
    if (!empToDelete) return;
    try {
      erpStore.deleteEmployee(empToDelete.id);
      setErpState({ ...erpStore.getState() });
      void syncNowWithCloud();
      toast({
        title: "تم الحذف بنجاح",
        description: `تم إزالة الموظف ${empToDelete.name} من النظام ومزامنة الحذف لحظياً.`,
      });
      setIsDeleteEmpOpen(false);
      setEmpToDelete(null);
    } catch (err: any) {
      toast({
        title: "خطأ في الحذف",
        description: err.message || "تعذر حذف الموظف.",
        variant: "destructive",
      });
    }
  };

  const openEditDialog = (
    emp: Employee,
    initialUserMode?: "create_new" | "link_existing" | "none",
  ) => {
    setSelectedEmp(emp);
    const matchedUser = findLinkedUserForEmployee(emp);
    setEmpForm({
      employee_code: emp.employee_code || erpStore.getNextEmployeeCode(),
      name: emp.name || "",
      name_en: emp.name_en || matchedUser?.full_name_en || "",
      job_title: emp.job_title || "",
      department: emp.department || "المطبخ",
      phone: emp.phone || "",
      email: emp.email || matchedUser?.email || "",
      hire_date: emp.hire_date || new Date().toISOString().split("T")[0],
      salary: emp.salary || 0,
      salary_period: (emp.salary_period || "monthly") as NonNullable<Employee["salary_period"]>,
      currency: emp.currency || "USD",
      status: emp.status || "active",
      photo_url: emp.photo_url || "",
    });
    if (initialUserMode) {
      setEmpUserLinkMode(initialUserMode);
    } else if (matchedUser) {
      setEmpUserLinkMode("link_existing");
    } else {
      setEmpUserLinkMode("none");
    }
    setEmpLinkedUserId(matchedUser?.id || "");
    setEmpNewUserForm({
      username: "",
      email: emp.email || "",
      role: "cashier",
      password: DEFAULT_NEW_USER_PASSWORD,
      confirmPassword: DEFAULT_NEW_USER_PASSWORD,
    });
    setIsEditEmpOpen(true);
  };

  // Handle Attendance
  const getEmployeeAttendanceStatus = (empId: string) => {
    const record = attendance.find((r) => r.employee_id === empId && r.date === attendanceDate);
    return record ? record.status : "unrecorded";
  };

  const handleRecordAttendance = (empId: string, status: AttendanceRecord["status"]) => {
    erpStore.recordAttendance(empId, attendanceDate, status);
    toast({
      title: "تم تسجيل الحضور",
      description: "تم تحديث حالة الموظف بنجاح.",
    });
  };

  // Handle Loans
  const handleAddLoanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!loanForm.employee_id || !loanForm.amount || loanForm.amount <= 0) {
      toast({
        title: "خطأ في الإدخال",
        description: "يرجى اختيار الموظف وتحديد مبلغ السلفة الإيجابي.",
        variant: "destructive",
      });
      return;
    }
    if (!loanForm.treasury_id) {
      toast({
        title: "خطأ في الإدخال",
        description: "يرجى اختيار الخزينة أو البنك لصرف السلفة.",
        variant: "destructive",
      });
      return;
    }
    const emp = employees.find((e) => e.id === loanForm.employee_id);
    if (!emp) {
      toast({
        title: "خطأ",
        description: "الموظف المختار غير موجود في النظام.",
        variant: "destructive",
      });
      return;
    }

    try {
      const loanCurrency = loanForm.currency || emp.currency || "EGP";
      const loanAmount = Number(loanForm.amount);
      const loanNotes = loanForm.notes?.trim() || `صرف سلفة للموظف ${emp.name}`;
      const loanDate = new Date().toISOString().slice(0, 10);
      const stateBeforeLoan = erpStore.getState();

      // Reuse one matching payment voucher when it was entered before the HR loan form.
      // This prevents the same cash payment from being withdrawn again in Treasury.
      const matchingVouchers = (stateBeforeLoan.vouchers || []).filter(
        (voucher) =>
          voucher.type === "payment" &&
          !voucher.deleted &&
          !voucher.reverted &&
          voucher.status !== "rejected" &&
          String(voucher.created_at || "").slice(0, 10) === loanDate &&
          String(voucher.treasury_id || "") === String(loanForm.treasury_id || "") &&
          String(voucher.currency || "").toUpperCase() === String(loanCurrency).toUpperCase() &&
          Math.abs(Number(voucher.paid_amount ?? voucher.amount ?? 0) - loanAmount) < 0.005 &&
          (voucher.employee_id === emp.id ||
            voucher.employee_name === emp.name ||
            String(voucher.beneficiary || "").trim() === String(emp.name || "").trim() ||
            String(voucher.description || "").includes(emp.name) ||
            String(voucher.notes || "").includes(emp.name)) &&
          !voucher.is_custody &&
          voucher.account_code !== "31010110" &&
          voucher.category !== "رواتب وأجور الموظفين",
      );

      if (matchingVouchers.length > 1) {
        throw new Error("يوجد أكثر من سند صرف مطابق لهذا الموظف والمبلغ في نفس اليوم؛ لم يتم إنشاء أي حركة جديدة لتجنب التكرار.");
      }

      const legacyLoanMatches = (stateBeforeLoan.loans || []).filter(
        (loan) =>
          !loan.linked_voucher_id &&
          loan.employee_id === emp.id &&
          String(loan.date || "").slice(0, 10) === loanDate &&
          String(loan.currency || "").toUpperCase() === String(loanCurrency).toUpperCase() &&
          String(loan.treasury_id || "") === String(loanForm.treasury_id || "") &&
          Math.abs(Number(loan.amount || 0) - loanAmount) < 0.005 &&
          (String(loan.notes || "").trim() === String(loanForm.notes || "").trim() ||
            String(loan.notes || "").trim() === loanNotes),
      );

      if (legacyLoanMatches.length > 1) {
        throw new Error("توجد عدة سجلات سلف مطابقة بالفعل؛ تم إيقاف العملية لمنع تكرار خصومات الرواتب.");
      }
      if (matchingVouchers.length === 0 && legacyLoanMatches.length === 1) {
        throw new Error("هذه السلفة مسجلة بالفعل في الموارد البشرية دون سند مرتبط. راجع السجل الحالي قبل أي صرف جديد.");
      }

      let createdVoucher = matchingVouchers[0];
      const linkedLoan = createdVoucher
        ? (stateBeforeLoan.loans || []).find(
            (loan) => loan.id === createdVoucher.employee_loan_id || loan.linked_voucher_id === createdVoucher.id,
          )
        : undefined;

      if (linkedLoan && linkedLoan.employee_id !== emp.id) {
        throw new Error("سند الصرف المطابق مرتبط بسلفة موظف آخر.");
      }

      if (createdVoucher) {
        // Reclassify the existing payment as an employee advance in-place.
        // updateVoucher updates its existing Treasury transaction and journal entry;
        // it does not create a second cash withdrawal.
        createdVoucher = erpStore.updateVoucher(createdVoucher.id, {
          type: "payment",
          category: "سلف وقروض الموظفين",
          amount: loanAmount,
          invoice_total: loanAmount,
          paid_amount: loanAmount,
          remaining_credit: 0,
          currency: loanCurrency,
          exchange_rate: erpStore.getExchangeRate(loanCurrency),
          treasury_id: loanForm.treasury_id,
          account_code: "15010240",
          description: loanNotes,
          beneficiary: emp.name,
          employee_id: emp.id,
          employee_name: emp.name,
          notes: loanForm.notes?.trim() || undefined,
        });
      } else {
        createdVoucher = erpStore.createVoucher(
          "payment",
          "سلف وقروض الموظفين",
          loanAmount,
          loanForm.treasury_id,
          loanNotes,
          "الإدارة (Administration)",
          undefined,
          loanCurrency,
          erpStore.getExchangeRate(loanCurrency),
          "15010240",
          {
            department: "admin",
            beneficiary: emp.name,
            employee_id: emp.id,
            employee_name: emp.name,
            notes: loanForm.notes?.trim() || undefined,
            invoice_total: loanAmount,
            paid_amount: loanAmount,
            remaining_credit: 0,
          },
        );
      }

      const loan = erpStore.syncVoucherEmployeeLoan(
        createdVoucher.id,
        emp.id,
        loanAmount,
        loanCurrency,
        loanForm.repayment_months,
        loanNotes,
        legacyLoanMatches[0]?.id || linkedLoan?.id,
        {
          deduction_frequency: loanForm.deduction_frequency,
          deduction_start_date: loanForm.deduction_start_date || loanDate,
          repayment_days: loanForm.repayment_days,
          exchange_rate: erpStore.getExchangeRate(loanCurrency),
        },
      );

      const tr = (erpState.treasuries || []).find((t) => t.id === loanForm.treasury_id);
      const ref = createdVoucher.reference_number || createdVoucher.id;
      const latestEntries = erpStore.getState().journalEntries || [];
      const je = createdVoucher.journal_entry || latestEntries.find(
        (j) => j.id === createdVoucher.journal_entry_id || j.reference === createdVoucher.journal_reference,
      );

      setVoucherData({
        type: "loan",
        title: "سند صرف سلفة مالية للموظف",
        documentNo: ref,
        date: loan.date,
        employeeName: emp.name,
        employeeCode: emp.id,
        amount: loan.amount,
        currency: loan.currency,
        treasuryName: tr?.name_ar || "الخزينة الرئيسية",
        repaymentMonths: loan.repayment_months,
        notes: loan.notes,
        journalEntries: je ? [je] : [],
      });

      toast({
        title: "تم قيد وصرف السلفة بنجاح",
        description: `تم قيد السلفة بقيمة ${loanForm.amount} ${loan.currency} وصرفها وتوليد المستند المالي التلقائي.`,
      });

      if (autoSendLoanWhatsApp) {
        const waPhone = normalizeWhatsAppPhone(emp.phone);
        if (waPhone) {
          const lang = translator.getLanguage() === "en" ? "en" : "ar";
          const msg = buildVoucherWhatsAppMessage({
            voucherType: "payment",
            language: lang,
            referenceNumber: ref,
            entityTitle: "إدارة الموارد البشرية",
            entityTitleEn: "Human Resources",
            partyName: lang === "en" ? emp.name_en || emp.name : emp.name,
            amount: Number(loan.amount),
            currency: loan.currency,
            description:
              loan.notes?.trim() ||
              (lang === "en"
                ? `Advance repayment over ${loan.repayment_months} months`
                : `سداد السلفة على ${loan.repayment_months} شهر`),
            date: loan.date,
          });
          openWhatsAppConversation(waPhone, msg);
        }
      }

      setIsAddLoanOpen(false);
      resetLoanForm();
      setIsVoucherOpen(true);
    } catch (err: any) {
      toast({
        title: "خطأ في صرف السلفة",
        description: err.message || "تعذر صرف السلفة وقيدها.",
        variant: "destructive",
      });
    }
  };

  // Handle Payroll
  const handleGeneratePayroll = () => {
    erpStore.generatePayroll(payrollMonth);
    toast({
      title: "توليد مسير الرواتب",
      description: `تم احتساب رواتب الموظفين لشهر ${payrollMonth} بنجاح.`,
    });
  };

  const handlePostPayrollAccrual = () => {
    try {
      const entries = erpStore.postPayrollAccrualJournal(payrollMonth);
      const refs = entries.map((e: any) => e.reference || e.id).join("، ");
      const monthPayrolls = (erpState.payrolls || []).filter((p) => p.month === payrollMonth);

      setVoucherData({
        type: "payroll_accrual",
        title: `سند قيد استحقاق رواتب وأجور شهر ${payrollMonth}`,
        documentNo: entries[0]?.reference || `ACCRUAL-${payrollMonth}`,
        date: `${payrollMonth}-28`,
        month: payrollMonth,
        currency: entries[0]?.currency || "EGP",
        journalEntries: entries,
        breakdown: {
          basic: monthPayrolls.reduce((s, p) => s + (p.basic_salary || 0), 0),
          bonuses: monthPayrolls.reduce((s, p) => s + (p.bonuses || 0), 0),
          deductions: monthPayrolls.reduce((s, p) => s + (p.deductions || 0), 0),
          loans: monthPayrolls.reduce((s, p) => s + (p.loan_deduction || 0), 0),
          net: monthPayrolls.reduce((s, p) => s + (p.net_salary || 0), 0),
          employeeCount: monthPayrolls.length,
        },
      });

      toast({
        title: "تم توليد قيود استحقاق المرتبات تلقائياً",
        description: `تم إدراج قيود استحقاق المرتبات لشهر ${payrollMonth} برقم القيد الموحد: (${refs})`,
      });

      setIsVoucherOpen(true);
    } catch (err: any) {
      toast({
        title: "خطأ في التوليد",
        description: err.message || "تعذر توليد قيود استحقاق المرتبات.",
        variant: "destructive",
      });
    }
  };

  const openPaySalaryDialog = (payroll: PayrollRecord) => {
    setSelectedPayroll(payroll);
    // Find active cash treasuries that match the salary currency
    const matchingTreasuries = (erpState.treasuries || []).filter(
      (t) => !t.deleted && (t.currency === "MULTI" || t.currency === payroll.currency),
    );
    if (matchingTreasuries.length > 0) {
      setPaySalaryTreasuryId(matchingTreasuries[0].id);
    } else {
      setPaySalaryTreasuryId("");
    }
    setIsPaySalaryOpen(true);
  };

  const handlePaySalarySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPayroll || !paySalaryTreasuryId) return;

    const emp = employees.find((e) => e.id === selectedPayroll.employee_id);
    const tr = (erpState.treasuries || []).find((t) => t.id === paySalaryTreasuryId);
    const ref = `PAY-${selectedPayroll.id.substring(4, 9).toUpperCase()}`;

    erpStore.paySalary(selectedPayroll.id, paySalaryTreasuryId);

    const latestEntries = erpStore.getState().journalEntries || [];
    const je = latestEntries.find(
      (j) => j.reference === ref || j.description?.includes(selectedPayroll.month),
    );

    setVoucherData({
      type: "salary_payment",
      title: `إشعار وسند صرف راتب موظف - شهر ${selectedPayroll.month}`,
      documentNo: ref,
      date: new Date().toISOString().split("T")[0],
      employeeName: emp?.name,
      employeeCode: emp?.id,
      month: selectedPayroll.month,
      amount: selectedPayroll.net_salary,
      currency: selectedPayroll.currency,
      treasuryName: tr?.name_ar || "خزينة الصرف",
      journalEntries: je ? [je] : [],
      breakdown: {
        basic: selectedPayroll.basic_salary,
        bonuses: selectedPayroll.bonuses,
        deductions: selectedPayroll.deductions,
        loans: selectedPayroll.loan_deduction,
        net: selectedPayroll.net_salary,
      },
    });

    toast({
      title: "تم صرف الراتب",
      description: "تم صرف الراتب بنجاح، وخصم المبلغ من الخزينة وتسجيل الحركة والسند المالي.",
    });

    if (autoSendSalaryWhatsApp && emp?.phone) {
      const waPhone = normalizeWhatsAppPhone(emp.phone);
      if (waPhone) {
        const lang = translator.getLanguage() === "en" ? "en" : "ar";
        const msg = buildVoucherWhatsAppMessage({
          voucherType: "payment",
          language: lang,
          referenceNumber: ref,
          entityTitle: "إدارة الموارد البشرية والرواتب",
          entityTitleEn: "Human Resources & Payroll",
          partyName: lang === "en" ? emp.name_en || emp.name : emp.name,
          amount: Number(selectedPayroll.net_salary),
          currency: selectedPayroll.currency,
          description:
            lang === "en"
              ? `Salary for ${selectedPayroll.month} — Basic: ${selectedPayroll.basic_salary} | Bonuses: ${selectedPayroll.bonuses} | Deductions: ${selectedPayroll.deductions} | Advances: ${selectedPayroll.loan_deduction}`
              : `راتب شهر ${selectedPayroll.month} — الأساسي: ${selectedPayroll.basic_salary} | الإضافي: ${selectedPayroll.bonuses} | الخصومات: ${selectedPayroll.deductions} | السلف: ${selectedPayroll.loan_deduction}`,
        });
        openWhatsAppConversation(waPhone, msg);
      }
    }

    setIsPaySalaryOpen(false);
    setSelectedPayroll(null);
    setIsVoucherOpen(true);
  };

  // ============================================================================
  // 1. AUTOMATIC PAYROLL DISBURSEMENT PREVIEW, APPROVAL & GM PRINTOUT
  // ============================================================================
  const openDisbursementPreviewModal = () => {
    const monthRecords = (erpStore.getState().payrolls || []).filter(
      (p) => p.month === payrollMonth,
    );
    if (monthRecords.length === 0) {
      erpStore.generatePayroll(payrollMonth);
    }
    const activeTreasuries = (erpStore.getState().treasuries || []).filter((t) => !t.deleted);
    if (!disbursementTreasuryId && activeTreasuries.length > 0) {
      setDisbursementTreasuryId(activeTreasuries[0].id);
    }
    setIsDisbursementPreviewOpen(true);
  };

  const disbursementPreviewData = useMemo(() => {
    if (!isDisbursementPreviewOpen) return null;
    try {
      return erpStore.buildPayrollDisbursementPreview(payrollMonth, disbursementTreasuryId);
    } catch {
      return null;
    }
  }, [isDisbursementPreviewOpen, payrollMonth, disbursementTreasuryId, erpState]);

  const handleApproveAndPostDisbursement = () => {
    if (!disbursementTreasuryId) {
      toast({
        title: "اختر خزينة الصرف",
        description: "يرجى تحديد الخزينة أو البنك المراد صرف المرتبات منه أولاً.",
        variant: "destructive",
      });
      return;
    }
    try {
      const result = erpStore.approvePayrollDisbursementJournal(
        payrollMonth,
        disbursementTreasuryId,
      );
      toast({
        title: "تم اعتماد وترحيل قيود صرف المرتبات بنجاح ✅",
        description: `تم توليد واعتماد قيود الصرف لشهر ${payrollMonth} (${result.totalEmployees} موظف) من ${result.treasuryName}.`,
      });
      setErpState(erpStore.getState());
    } catch (err: any) {
      toast({
        title: "خطأ في الاعتماد",
        description: err?.message || "تعذر اعتماد قيود صرف المرتبات.",
        variant: "destructive",
      });
    }
  };

  const handlePrintGeneralManagerApproval = (formatMode: "sheet" | "journal") => {
    const preview = erpStore.buildPayrollDisbursementPreview(payrollMonth, disbursementTreasuryId);
    const todayStr = new Date().toISOString().split("T")[0];
    const groups = Object.values(preview.groupsByCurrency || {});

    const sheetSectionsHtml = groups
      .map((group) => {
        const rowsHtml = group.records
          .map(
            ({ payroll, employee }, idx) => `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td style="font-family:monospace;font-weight:900;text-align:center;color:#0284c7;">#${employee?.employee_code || "-"}</td>
            <td style="font-weight:bold;">${employee?.name || "موظف"}</td>
            <td>${employee?.job_title || "-"}</td>
            <td>${employee?.department || "-"}</td>
            <td style="font-family:monospace;font-weight:bold;">${Number(payroll.basic_salary || 0).toLocaleString()} ${group.currency}</td>
            <td style="font-family:monospace;color:#059669;">+${Number(payroll.bonuses || 0).toLocaleString()} ${group.currency}</td>
            <td style="font-family:monospace;color:#e11d48;">-${Number(payroll.deductions || 0).toLocaleString()} ${group.currency}</td>
            <td style="font-family:monospace;color:#d97706;">-${Number(payroll.loan_deduction || 0).toLocaleString()} ${group.currency}</td>
            <td style="font-family:monospace;font-weight:900;color:#0f172a;background:#f0fdf4;">${Number(payroll.net_salary || 0).toLocaleString()} ${group.currency}</td>
            <td style="text-align:center;">${payroll.status === "paid" ? "تم الصرف" : "بانتظار الاعتماد"}</td>
          </tr>`,
          )
          .join("");

        return `
        <div style="margin-bottom:24px;">
          <div style="font-weight:900;font-size:14px;margin-bottom:8px;color:#0f172a;background:#f1f5f9;padding:8px 12px;border-right:4px solid #0284c7;border-radius:6px;">
            كشف مرتبات الموظفين بعملة (${group.currency}) — خزينة الصرف: ${preview.treasuryAccName}
          </div>
          <table>
            <thead>
              <tr>
                <th style="width:36px;text-align:center;">م</th>
                <th style="width:85px;text-align:center;">الرقم الوظيفي</th>
                <th>اسم الموظف</th>
                <th>المسمى الوظيفي</th>
                <th>القسم</th>
                <th>الراتب الأساسي</th>
                <th>المكافآت</th>
                <th>خصم الغياب</th>
                <th>قسط السلفة</th>
                <th>صافي المستحق للصرف</th>
                <th>الحالة</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
              <tr style="background:#e0f2fe;font-weight:900;">
                <td colspan="5">الإجمالي الكلي (${group.records.length} موظف)</td>
                <td style="font-family:monospace;">${group.totalBasic.toLocaleString()} ${group.currency}</td>
                <td style="font-family:monospace;">+${group.totalBonuses.toLocaleString()} ${group.currency}</td>
                <td style="font-family:monospace;">-${group.totalDeductions.toLocaleString()} ${group.currency}</td>
                <td style="font-family:monospace;">-${group.totalLoans.toLocaleString()} ${group.currency}</td>
                <td style="font-family:monospace;font-size:14px;color:#047857;">${group.totalNet.toLocaleString()} ${group.currency}</td>
                <td></td>
              </tr>
            </tbody>
          </table>
        </div>`;
      })
      .join("");

    const journalSectionsHtml = groups
      .map((group) => {
        const totalDebit = group.journalLines.reduce((s, l) => s + Number(l.debit || 0), 0);
        const totalCredit = group.journalLines.reduce((s, l) => s + Number(l.credit || 0), 0);

        const linesHtml = group.journalLines
          .map(
            (line, idx) => `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td style="font-family:monospace;font-weight:bold;">${line.account_code}</td>
            <td style="font-weight:bold;">${line.account_name}</td>
            <td>${line.description}</td>
            <td style="font-family:monospace;font-weight:bold;color:#059669;text-align:left;">
              ${line.debit > 0 ? `${line.debit.toLocaleString()} ${line.currency}` : "-"}
            </td>
            <td style="font-family:monospace;font-weight:bold;color:#e11d48;text-align:left;">
              ${line.credit > 0 ? `${line.credit.toLocaleString()} ${line.currency}` : "-"}
            </td>
          </tr>`,
          )
          .join("");

        return `
        <div style="margin-bottom:24px;">
          <div style="font-weight:900;font-size:14px;margin-bottom:8px;color:#0f172a;background:#f1f5f9;padding:8px 12px;border-right:4px solid #7c3aed;border-radius:6px;">
            قيد صرف المرتبات والأجور التلقائي (${group.currency}) — حساب الخزينة/البنك: [${preview.treasuryAccCode}] ${preview.treasuryAccName}
          </div>
          <table>
            <thead>
              <tr>
                <th style="width:36px;text-align:center;">م</th>
                <th style="width:110px;">كود الحساب</th>
                <th>اسم الحساب المحاسبي</th>
                <th>البيان والتفاصيل</th>
                <th style="width:130px;text-align:left;">مدين (Debit)</th>
                <th style="width:130px;text-align:left;">دائن (Credit)</th>
              </tr>
            </thead>
            <tbody>
              ${linesHtml}
              <tr style="background:#f3e8ff;font-weight:900;">
                <td colspan="4">إجمالي القيد المحاسبي المزدوج (${group.currency}) — القيد متزن</td>
                <td style="font-family:monospace;text-align:left;color:#047857;">${totalDebit.toLocaleString()} ${group.currency}</td>
                <td style="font-family:monospace;text-align:left;color:#be123c;">${totalCredit.toLocaleString()} ${group.currency}</td>
              </tr>
            </tbody>
          </table>
        </div>`;
      })
      .join("");

    const docTitle =
      formatMode === "sheet"
        ? `كشف مسير رواتب ومستحقات الموظفين لشهر (${payrollMonth}) - للاعتماد من المدير العام`
        : `مذكرة قيود صرف المرتبات والأجور لشهر (${payrollMonth}) - للاعتماد من المدير العام`;

    const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${docTitle}</title>
  <style>
    @page { size: A4 landscape; margin: 10mm; }
    body { font-family: 'Segoe UI', Tahoma, Arial, sans-serif; direction: rtl; color: #0f172a; background: #fff; margin: 0; padding: 12px; }
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px double #0f172a; padding-bottom: 12px; margin-bottom: 16px; }
    .header-title h1 { margin: 0; font-size: 20px; font-weight: 900; color: #0f172a; }
    .header-title p { margin: 4px 0 0; font-size: 13px; color: #475569; font-weight: bold; }
    .gm-box { background: #fffbeb; border: 1.5px solid #f59e0b; border-radius: 8px; padding: 10px 16px; margin-bottom: 16px; font-size: 13px; font-weight: bold; color: #92400e; display: flex; justify-content: space-between; align-items: center; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #cbd5e1; padding: 7px 9px; text-align: right; }
    th { background: #1e293b; color: #fff; font-weight: bold; }
    .signatures { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; margin-top: 32px; page-break-inside: avoid; }
    .sig-card { border: 1px dashed #64748b; border-radius: 8px; padding: 14px; text-align: center; background: #f8fafc; }
    .sig-card h4 { margin: 0 0 36px; font-size: 13px; color: #0f172a; }
    .sig-card p { margin: 0; font-size: 11px; color: #64748b; border-top: 1px solid #cbd5e1; padding-top: 6px; }
  </style>
</head>
<body>
  <div class="header">
    <div class="header-title">
      <h1>${docTitle}</h1>
      <p>إدارة الموارد البشرية والشؤون المالية — شهر المسير: ${payrollMonth}</p>
    </div>
    <div style="text-align:left;font-size:12px;font-weight:bold;">
      <div>تاريخ الإصدار: ${todayStr}</div>
      <div>عدد الموظفين: ${preview.totalEmployees} موظف</div>
      <div>خزينة الصرف: ${preview.treasuryAccName}</div>
    </div>
  </div>

  <div class="gm-box">
    <span>السيد / المدير العام المحترم ،، يرجى التكرم بالاطلاع واعتماد ${
      formatMode === "sheet" ? "كشف صرف المرتبات التفصيلي" : "قيود صرف المرتبات المحاسبية"
    } لشهر (${payrollMonth}).</span>
    <span>حالة المراجعة: جاهز للاعتماد النهائي</span>
  </div>

  ${formatMode === "sheet" ? sheetSectionsHtml : journalSectionsHtml}

  <div class="signatures">
    <div class="sig-card">
      <h4>إعداد / مسؤول الموارد البشرية</h4>
      <p>الاسم والتوقيع والتاريخ</p>
    </div>
    <div class="sig-card">
      <h4>مراجعة / المدير المالي والحسابات</h4>
      <p>الاسم والتوقيع والمطابقة المالية</p>
    </div>
    <div class="sig-card" style="border: 2px solid #0f172a; background: #f0fdf4;">
      <h4>اعتماد السيد / المدير العام (General Manager)</h4>
      <p>التوقيع والختم الرسمي بالاعتماد والصرف</p>
    </div>
  </div>
</body>
</html>`;

    printRawHtml(html, docTitle);
  };

  // ============================================================================
  // 2. CUTTABLE RECTANGULAR SALARY RECEIPTS FOR ALL EMPLOYEES (إيصالات مستطيلة للتقطيع)
  // ============================================================================
  const cuttableSalarySlipsList = useMemo(() => {
    const monthPayrolls = payrolls.filter((p) => p.month === payrollMonth);
    const activeEmployees = employees.filter((e) => e.status === "active");

    return activeEmployees.map((emp, index) => {
      const p = monthPayrolls.find((rec) => rec.employee_id === emp.id);
      const basic = p ? Number(p.basic_salary || 0) : Number(emp.salary || 0);
      const bonuses = p ? Number(p.bonuses || 0) : 0;
      const deductions = p ? Number(p.deductions || 0) : 0;
      const loanDed = p ? Number(p.loan_deduction || 0) : 0;
      const net = p
        ? Number(p.net_salary || 0)
        : Math.max(0, basic + bonuses - deductions - loanDed);
      const curr = p?.currency || emp.currency || "EGP";

      return {
        seq: index + 1,
        empId: emp.id,
        employeeCode: emp.employee_code || String(1001 + index),
        name: emp.name,
        jobTitle: emp.job_title,
        department: emp.department,
        month: payrollMonth,
        basic,
        bonuses,
        deductions,
        loanDed,
        net,
        currency: curr,
      };
    });
  }, [employees, payrolls, payrollMonth]);

  const handlePrintCuttableSalaryReceipts = () => {
    if (cuttableSalarySlipsList.length === 0) {
      toast({
        title: "لا يوجد موظفون نشطون",
        description: "يرجى التأكد من وجود موظفين نشطين لطباعة إيصالات تسليم الرواتب.",
        variant: "destructive",
      });
      return;
    }

    const todayStr = new Date().toISOString().split("T")[0];
    // Chunk into pages of 10 slips per A4 page (2 columns x 5 rows = 10 uniform rectangles per page)
    const slipsPerPage = 10;
    const pages: Array<typeof cuttableSalarySlipsList> = [];
    for (let i = 0; i < cuttableSalarySlipsList.length; i += slipsPerPage) {
      pages.push(cuttableSalarySlipsList.slice(i, i + slipsPerPage));
    }

    const pagesHtml = pages
      .map((pageSlips, pageIndex) => {
        const cardsHtml = pageSlips
          .map(
            (slip) => `
          <div class="slip-card">
            <div class="cut-badge">✂ إيصال استلام راتب #${slip.seq} • الرقم الوظيفي: #${slip.employeeCode}</div>
            <div class="slip-header">
              <span class="slip-month">مسير شهر: ${slip.month}</span>
              <span class="slip-date">${todayStr}</span>
            </div>

            <div class="slip-row name-row">
              <span class="lbl">العامل (#${slip.employeeCode}):</span>
              <span class="val-name">${slip.name} <small>(${slip.jobTitle})</small></span>
            </div>

            <div class="slip-row amount-row">
              <div>
                <span class="lbl">صافي المبلغ المستلم:</span>
                <div class="sub-breakdown">
                  أساسي: ${slip.basic.toLocaleString()} | خصم: ${slip.deductions.toLocaleString()} | سلفة: ${slip.loanDed.toLocaleString()}
                </div>
              </div>
              <span class="val-amount">${slip.net.toLocaleString()} ${slip.currency}</span>
            </div>

            <div class="slip-footer">
              <div class="ack-text">أقر أنا الموقع أدناه باستلام راتبي الصافي كاملاً نقداً:</div>
              <div class="sig-box">
                <span>توقيع المستلم: ........................................</span>
              </div>
            </div>
          </div>`,
          )
          .join("");

        return `
        <div class="a4-page ${pageIndex < pages.length - 1 ? "page-break" : ""}">
          <div class="page-top-note">
            <span>كشف إيصالات تسليم المرتبات القابلة للتقطيع — شهر (${payrollMonth})</span>
            <span>صفحة ${pageIndex + 1} من ${pages.length} (إجمالي ${cuttableSalarySlipsList.length} إيصال موحد المقاس)</span>
          </div>
          <div class="slips-grid">
            ${cardsHtml}
          </div>
        </div>`;
      })
      .join("");

    const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>إيصالات تسليم المرتبات المستطيلة للتقطيع - ${payrollMonth}</title>
  <style>
    @page { size: A4 portrait; margin: 8mm; }
    * { box-sizing: border-box; }
    body {
      font-family: 'Segoe UI', Tahoma, Arial, sans-serif;
      direction: rtl;
      margin: 0;
      padding: 0;
      color: #0f172a;
      background: #fff;
    }
    .a4-page {
      width: 100%;
      padding: 2mm;
    }
    .page-break {
      page-break-after: always;
    }
    .page-top-note {
      display: flex;
      justify-content: space-between;
      font-size: 10px;
      font-weight: bold;
      color: #475569;
      margin-bottom: 3mm;
      padding-bottom: 1.5mm;
      border-bottom: 1px solid #cbd5e1;
    }
    .slips-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 4mm;
    }
    .slip-card {
      position: relative;
      height: 50mm;
      border: 1.8px dashed #334155;
      border-radius: 6px;
      padding: 3.5mm 4mm;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      background: #ffffff;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .cut-badge {
      position: absolute;
      top: -8px;
      right: 10px;
      background: #fff;
      padding: 0 6px;
      font-size: 9px;
      font-weight: 900;
      color: #475569;
    }
    .slip-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 10px;
      font-weight: bold;
      color: #475569;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 1.5mm;
    }
    .slip-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .name-row {
      padding: 1.5mm 0;
    }
    .lbl {
      font-size: 11px;
      font-weight: bold;
      color: #334155;
    }
    .val-name {
      font-size: 13px;
      font-weight: 900;
      color: #0f172a;
    }
    .val-name small {
      font-size: 10px;
      font-weight: bold;
      color: #0284c7;
    }
    .amount-row {
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 5px;
      padding: 2mm 3mm;
    }
    .sub-breakdown {
      font-size: 9px;
      color: #64748b;
      font-family: monospace;
      margin-top: 1px;
    }
    .val-amount {
      font-size: 15px;
      font-weight: 900;
      font-family: monospace;
      color: #047857;
    }
    .slip-footer {
      padding-top: 1mm;
    }
    .ack-text {
      font-size: 9px;
      color: #475569;
      margin-bottom: 1.5mm;
    }
    .sig-box {
      font-size: 11px;
      font-weight: 900;
      color: #0f172a;
    }
  </style>
</head>
<body>
  ${pagesHtml}
</body>
</html>`;

    printRawHtml(html, `إيصالات تسليم الرواتب - ${payrollMonth}`);
  };

  // ============================================================================
  // 3. SEND CONFIDENTIAL SALARY DETAILS TO EACH EMPLOYEE PRIVATELY VIA MESSENGER
  // ============================================================================
  const handleSendSingleEmployeeSalarySlip = async (payrollRec: PayrollRecord) => {
    const emp = employees.find((e) => e.id === payrollRec.employee_id);
    if (!emp) {
      toast({
        title: "الموظف غير موجود",
        description: "تعذر العثور على بيانات الموظف لإرسال رسالة الراتب.",
        variant: "destructive",
      });
      return;
    }

    const sentCount = await sendPrivateSalarySlipMessages([{ employee: emp, payroll: payrollRec }]);

    if (sentCount > 0) {
      toast({
        title: `تم إرسال تفاصيل الراتب بسرية إلى ${emp.name} 🔒`,
        description: `وصلت تفاصيل راتب شهر ${payrollRec.month} في المحادثة الخاصة للموظف (${emp.name}) فقط ولا يمكن لأي موظف آخر الاطلاع عليها.`,
      });
    }
  };

  const handleSendAllEmployeesSalarySlipsPrivately = async () => {
    let monthRecords = payrolls.filter((p) => p.month === payrollMonth);
    if (monthRecords.length === 0) {
      erpStore.generatePayroll(payrollMonth);
      monthRecords = (erpStore.getState().payrolls || []).filter((p) => p.month === payrollMonth);
    }

    const pairs = monthRecords
      .map((p) => {
        const emp = employees.find((e) => e.id === p.employee_id);
        return emp ? { employee: emp, payroll: p } : null;
      })
      .filter(Boolean) as Array<{ employee: Employee; payroll: PayrollRecord }>;

    if (pairs.length === 0) {
      toast({
        title: "لا توجد مسيرات رواتب",
        description: "يرجى احتساب مسير الرواتب أولاً.",
        variant: "destructive",
      });
      return;
    }

    const sentCount = await sendPrivateSalarySlipMessages(pairs);
    toast({
      title: `تم إرسال بيانات الرواتب السرية لـ (${sentCount}) موظف بنجاح 🔒`,
      description:
        "تم إرسال تفاصيل الراتب لكل موظف على حدة في محادثته الخاصة فقط، مع منع اطلاع أي موظف على راتب زميله.",
    });
  };

  // Statistics for Attendance Tab
  const attendanceStatsForDate = useMemo(() => {
    const records = attendance.filter((r) => r.date === attendanceDate);
    const present = records.filter((r) => r.status === "present").length;
    const absent = records.filter((r) => r.status === "absent").length;
    const late = records.filter((r) => r.status === "late").length;
    const leave = records.filter((r) => r.status === "leave").length;
    const total = employees.length;
    const unrecorded = total - records.length;

    return { present, absent, late, leave, total, unrecorded };
  }, [attendance, attendanceDate, employees]);

  const [viewMode, setViewMode] = useViewMode("hr", "grid");

  const renderCards = (
    cards: Array<{
      id: string;
      title: string;
      icon: any;
      badge?: string;
      toneClass: string;
      active?: boolean;
      permKey?: string;
      onClick: () => void;
    }>,
  ) => {
    if (viewMode === "list") {
      return (
        <div className="space-y-2.5 print:hidden">
          {cards.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.id}
                data-perm-key={card.permKey}
                onClick={card.onClick}
                className={`group flex items-center justify-between gap-4 rounded-2xl border bg-card p-4 shadow-xs transition hover:border-primary/50 hover:shadow-md cursor-pointer ${
                  card.active
                    ? "border-primary ring-2 ring-primary/20 bg-primary/5"
                    : "border-border/80"
                }`}
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${card.toneClass}`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-black text-foreground group-hover:text-primary transition-colors">
                        {card.title}
                      </h3>
                      {card.badge && (
                        <Badge variant="secondary" className="text-[11px] font-bold">
                          {card.badge}
                        </Badge>
                      )}
                    </div>
                  </div>
                </div>
                <ArrowUpLeft className="h-4 w-4 text-muted-foreground group-hover:text-primary transition-transform group-hover:-translate-x-0.5 group-hover:-translate-y-0.5 shrink-0" />
              </div>
            );
          })}
        </div>
      );
    }

    return (
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 print:hidden">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.id}
              data-perm-key={card.permKey}
              onClick={card.onClick}
              className={`group flex items-center justify-between gap-4 rounded-2xl border bg-card p-5 shadow-xs transition-all duration-200 hover:border-primary/50 hover:shadow-md cursor-pointer ${
                card.active
                  ? "border-primary ring-2 ring-primary/20 bg-primary/5"
                  : "border-border/80"
              }`}
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border ${card.toneClass}`}
                >
                  <Icon className="h-6 w-6" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-black text-foreground group-hover:text-primary transition-colors">
                    {card.title}
                  </h3>
                  {card.badge && (
                    <Badge variant="secondary" className="mt-1 text-[11px] font-bold">
                      {card.badge}
                    </Badge>
                  )}
                </div>
              </div>
              <ArrowUpLeft className="h-5 w-5 text-muted-foreground opacity-60 transition-transform group-hover:opacity-100 group-hover:text-primary group-hover:-translate-x-0.5 group-hover:-translate-y-0.5 shrink-0" />
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="space-y-4" dir="rtl">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 shadow-xs print:hidden">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/12 text-primary border border-primary/25">
            <Users size={18} />
          </div>
          <h1 className="text-lg sm:text-xl font-black text-foreground">
            إدارة الموارد البشرية
          </h1>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {activeTab === "employees" && canViewEmployees && (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsBulkHrAiOpen(true)}
                className="gap-1.5 rounded-xl font-bold text-xs h-9 px-3.5 border-primary/40 text-primary hover:bg-primary/10 cursor-pointer"
              >
                <Sparkles size={15} />
                رفع قائمة الموظفين
              </Button>
              <Button
                onClick={openAddEmployeeDialog}
                className="gap-1.5 rounded-xl font-bold text-xs h-9 px-4"
              >
                <UserPlus size={15} />
                إضافة موظف جديد
              </Button>
            </>
          )}
          <ViewModeToggle mode={viewMode} onChange={setViewMode} />
        </div>
      </div>

      {/* =================================================================== */}
      {/* SECTION 1: DEFINITIONS (التعريفات) — الموظفين والمستخدمين والصلاحيات  */}
      {/* =================================================================== */}
      {activeTab === "definitions_hub" &&
        renderCards([
          ...(canViewEmployees
            ? [
                {
                  id: "hr-def-employees",
                  title: "دليل الكادر الوظيفي والموظفين",
                  icon: Users,
                  badge: `${employees.length} موظف`,
                  permKey: "page_hr_employees",
                  toneClass:
                    "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20",
                  active: false,
                  onClick: () => openHrSubpage("employees"),
                },
              ]
            : []),
          ...(canViewUsers
            ? [
                {
                  id: "hr-def-users",
                  title: "حسابات المستخدمين",
                  icon: UserCheck,
                  permKey: "users_roles",
                  toneClass:
                    "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
                  active: false,
                  onClick: () => openHrSubpage("users"),
                },
              ]
            : []),
          ...(canViewPermissions
            ? [
                {
                  id: "hr-def-permissions",
                  title: "الصلاحيات",
                  icon: ShieldCheck,
                  badge: "تخصيص كامل",
                  permKey: "page_hr_permissions",
                  toneClass:
                    "bg-primary/10 text-primary border-primary/25",
                  active: false,
                  onClick: () => openHrSubpage("permissions"),
                },
              ]
            : []),
        ])}

      {/* =================================================================== */}
      {/* SECTION 2: OPERATIONS (العمليات) — الحضور والرواتب والسلف            */}
      {/* =================================================================== */}
      {activeTab === "operations_hub" &&
        renderCards([
          ...(canViewAttendance
            ? [
                {
                  id: "hr-op-attendance",
                  title: "تسجيل الحضور والانصراف اليومي",
                  icon: CalendarDays,
                  badge: `${attendanceStatsForDate.present}/${attendanceStatsForDate.total}`,
                  permKey: "page_hr_attendance",
                  toneClass:
                    "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
                  active: false,
                  onClick: () => openHrSubpage("attendance"),
                },
              ]
            : []),
          ...(canViewPayroll
            ? [
                {
                  id: "hr-op-payroll",
                  title: "مسيرات الأجور والرواتب الشهرية",
                  icon: FileSpreadsheet,
                  permKey: "page_hr_payroll",
                  toneClass:
                    "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20",
                  active: false,
                  onClick: () => openHrSubpage("payroll"),
                },
              ]
            : []),
          ...(canViewLoans
            ? [
                {
                  id: "hr-op-loans",
                  title: "القروض والسلف المالية",
                  icon: Coins,
                  badge: `${activeLoansCount} سلفة`,
                  permKey: "page_hr_loans",
                  toneClass:
                    "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
                  active: false,
                  onClick: () => openHrSubpage("loans"),
                },
              ]
            : []),
        ])}

      {/* =================================================================== */}
      {/* SECTION 3: REPORTS HUB (التقارير) — 3 مربعات تقارير فقط              */}
      {/* =================================================================== */}
      {activeTab === "reports_hub" &&
        renderCards([
          ...(canViewRepPayroll
            ? [
                {
                  id: "hr-rep-payroll",
                  title: "تقرير وكشف مسيرات الرواتب الشهرية",
                  icon: FileSpreadsheet,
                  permKey: "page_hr_rep_payroll",
                  toneClass:
                    "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20",
                  active: false,
                  onClick: () => {
                    setActiveHrReportView("payroll_report");
                    openHrSubpage("rep_payroll");
                  },
                },
              ]
            : []),
          ...(canViewRepAttendance
            ? [
                {
                  id: "hr-rep-attendance",
                  title: "تقرير انضباط الحضور والدوام",
                  icon: CalendarDays,
                  permKey: "page_hr_rep_attendance",
                  toneClass:
                    "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
                  active: false,
                  onClick: () => {
                    setActiveHrReportView("attendance_report");
                    openHrSubpage("rep_attendance");
                  },
                },
              ]
            : []),
          ...(canViewRepLoans
            ? [
                {
                  id: "hr-rep-loans",
                  title: "كشف أرصدة القروض والسلف الجارية",
                  icon: Coins,
                  permKey: "page_hr_rep_loans",
                  toneClass:
                    "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
                  active: false,
                  onClick: () => {
                    setActiveHrReportView("loans_report");
                    openHrSubpage("rep_loans");
                  },
                },
              ]
            : []),
        ])}

      {/* Tabs Content Container */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        {/* TAB 1: EMPLOYEE DIRECTORY */}
        <TabsContent value="employees" className="mt-2 space-y-4">
            <div className="flex flex-col md:flex-row items-center justify-between gap-4 bg-muted/40 p-4 rounded-xl">
              <div className="relative w-full md:w-80">
                <Search className="absolute right-3 top-3 text-muted-foreground" size={16} />
                <Input
                  placeholder="ابحث بالرقم الوظيفي أو اسم الموظف أو وظيفته أو هاتفه..."
                  value={empSearch}
                  onChange={(e) => setEmpSearch(e.target.value)}
                  className="pr-10 bg-card rounded-xl text-xs"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 w-full md:w-auto justify-end">
                <div className="flex items-center gap-1.5 bg-primary/10 text-primary border border-primary/20 px-3 py-1.5 rounded-xl text-xs font-black">
                  <span>مجموع الراتب المقوم ({filteredEmployees.length}):</span>
                  <span className="font-mono tabular-nums">
                    {formatConvertedPrice(filteredValuedSalariesTotal)}
                  </span>
                </div>
                <Badge variant="outline" className="text-[10px] py-1 px-3">
                  تصفية القسم:
                </Badge>
                <select
                  value={empDeptFilter}
                  onChange={(e) => setEmpDeptFilter(e.target.value)}
                  className="bg-card border border-border text-xs rounded-xl px-3 py-1.5 font-bold outline-none"
                >
                  <option value="all">كل الأقسام والفئات</option>
                  {availableDepartments.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {filteredEmployees.length === 0 ? (
                <div className="col-span-1 md:col-span-3 text-center py-12 text-muted-foreground">
                  لا يوجد موظفين يطابقون خيارات البحث حالياً.
                </div>
              ) : (
                filteredEmployees.map((emp) => (
                  <Card key={emp.id} className="border border-border shadow-sm rounded-2xl bg-card">
                    <CardHeader className="pb-3 border-b border-border/50">
                      <div className="flex items-start gap-3 justify-between">
                        {isSafeImageSrc(emp.photo_url) ? (
                          <img
                            src={emp.photo_url}
                            alt={emp.name}
                            className="h-14 w-14 rounded-2xl object-cover border border-border shadow-xs shrink-0"
                          />
                        ) : (
                          <div className="h-14 w-14 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary font-black text-lg shrink-0">
                            {(emp.name || emp.name_en || "M").trim().charAt(0)}
                          </div>
                        )}
                        <div className="space-y-1 flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Badge className="bg-primary/15 text-primary border border-primary/30 font-mono font-black text-xs px-2 py-0.5">
                              الرقم الوظيفي: #{emp.employee_code || "1001"}
                            </Badge>
                            <h3 className="font-black text-base text-slate-800 dark:text-slate-100">
                              {emp.name}
                            </h3>
                            <Badge
                              className={
                                emp.status === "active"
                                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                                  : "bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20"
                              }
                              variant="outline"
                            >
                              {emp.status === "active"
                                ? "نشط"
                                : emp.status === "inactive"
                                  ? "غير نشط"
                                  : "موقوف"}
                            </Badge>
                          </div>
                          {emp.name_en && (
                            <p dir="ltr" className="text-xs font-semibold text-muted-foreground text-right">
                              {emp.name_en}
                            </p>
                          )}
                          <p className="text-xs font-bold text-primary flex items-center gap-1">
                            <Briefcase size={12} />
                            {emp.job_title} • {emp.department}
                          </p>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="pt-4 space-y-3.5">
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="space-y-1">
                          <span className="text-muted-foreground block font-bold text-[10px]">
                            الهاتف
                          </span>
                          <span className="font-mono font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                            <Phone size={11} />
                            {emp.phone}
                          </span>
                        </div>
                        <div className="space-y-1">
                          <span className="text-muted-foreground block font-bold text-[10px]">
                            تاريخ التعيين
                          </span>
                          <span className="font-mono font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                            <Calendar size={11} />
                            {emp.hire_date}
                          </span>
                        </div>
                      </div>

                      <div className="bg-slate-50 dark:bg-slate-900/40 p-3 rounded-xl flex items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            <span className="text-muted-foreground font-bold text-[10px]">
                              الراتب الأساسي
                            </span>
                            <Badge variant="outline" className="text-[9px] px-1.5 py-0 font-bold">
                              {emp.salary_period === "daily"
                                ? "يومي"
                                : emp.salary_period === "weekly"
                                  ? "أسبوعي"
                                  : emp.salary_period === "biweekly"
                                    ? "نصف شهري"
                                    : "شهري"}
                            </Badge>
                          </div>
                          <span className="font-black text-sm text-slate-800 dark:text-slate-200 block">
                            {formatTreasuryCurrency(emp.salary, emp.currency)}
                          </span>
                        </div>
                        <div className="text-left space-y-0.5">
                          <span className="text-muted-foreground block font-bold text-[10px]">
                            اليومية / المقوم ({currency})
                          </span>
                          <span className="font-black text-xs text-primary tabular-nums block">
                            {formatPrice(Number(emp.salary) || 0, (emp.currency || "USD") as any)}
                          </span>
                          {emp.salary_period && emp.salary_period !== "daily" && (
                            <span className="text-[9px] font-mono text-muted-foreground block">
                              يومية:{" "}
                              {(
                                (Number(emp.salary) || 0) /
                                (emp.salary_period === "weekly"
                                  ? 7
                                  : emp.salary_period === "biweekly"
                                    ? 15
                                    : 30)
                              ).toLocaleString("en-US", { maximumFractionDigits: 2 })}{" "}
                              {emp.currency}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Linked User Account Status Box */}
                      {(() => {
                        const linkedUser = findLinkedUserForEmployee(emp);
                        return linkedUser ? (
                          <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <UserCheck size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                              <div className="truncate">
                                <span className="font-black text-emerald-800 dark:text-emerald-300">
                                  مرتبط بحساب:
                                </span>{" "}
                                <span className="font-mono font-bold text-foreground" dir="ltr">
                                  @{linkedUser.username}
                                </span>
                              </div>
                            </div>
                            {canViewUsers && (
                              <button
                                type="button"
                                onClick={() => openHrSubpage("users")}
                                className="text-[11px] font-black text-emerald-700 dark:text-emerald-300 hover:underline shrink-0 cursor-pointer"
                              >
                                الصلاحيات ←
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2 rounded-xl border border-dashed border-border bg-muted/30 px-3 py-2 text-xs">
                            <span className="text-muted-foreground font-semibold">
                              غير مرتبط بحساب دخول للنظام
                            </span>
                            <button
                              type="button"
                              onClick={() => openEditDialog(emp, "create_new")}
                              className="inline-flex items-center gap-1 text-[11px] font-black text-primary hover:underline shrink-0 cursor-pointer"
                            >
                              <UserPlus size={12} />
                              <span>إنشاء / ربط مستخدم</span>
                            </button>
                          </div>
                        );
                      })()}

                      <div className="flex justify-end gap-2 border-t border-border/50 pt-3">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openEditDialog(emp)}
                          className="rounded-lg text-xs gap-1 h-8"
                        >
                          <Edit2 size={12} />
                          تعديل
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openDeleteDialog(emp)}
                          className="text-rose-600 hover:text-rose-700 hover:bg-rose-50 rounded-lg text-xs gap-1 h-8"
                        >
                          <Trash2 size={12} />
                          حذف
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))
              )}
            </div>
          </TabsContent>

          {/* TAB 2: DAILY ATTENDANCE */}
          <TabsContent value="attendance" className="mt-4 space-y-4">
            <div className="flex flex-col md:flex-row items-center justify-between gap-4 bg-muted/40 p-4 rounded-xl">
              <div className="flex items-center gap-3">
                <CalendarDays className="text-primary" size={20} />
                <div className="space-y-0.5 text-right">
                  <span className="text-[10px] text-muted-foreground font-bold block">
                    تاريخ رصد الحضور
                  </span>
                  <Input
                    type="date"
                    value={attendanceDate}
                    onChange={(e) => setAttendanceDate(e.target.value)}
                    className="bg-card border border-border text-xs rounded-xl px-3 h-9 py-1 font-bold outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-2 text-xs">
                <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 py-1.5 px-3">
                  حاضر: {attendanceStatsForDate.present}
                </Badge>
                <Badge className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 py-1.5 px-3">
                  متأخر: {attendanceStatsForDate.late}
                </Badge>
                <Badge className="bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 py-1.5 px-3">
                  غائب: {attendanceStatsForDate.absent}
                </Badge>
                <Badge className="bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20 py-1.5 px-3">
                  إجازة: {attendanceStatsForDate.leave}
                </Badge>
                {attendanceStatsForDate.unrecorded > 0 && (
                  <Badge className="bg-slate-100 text-slate-700 py-1.5 px-3">
                    غير مرصود: {attendanceStatsForDate.unrecorded}
                  </Badge>
                )}
              </div>
            </div>

            <Card className="border border-border shadow-sm rounded-2xl bg-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-right">
                  <thead className="bg-muted/70 text-muted-foreground text-xs border-b border-border font-bold">
                    <tr>
                      <th className="p-3.5 pr-6">الرقم الوظيفي</th>
                      <th className="p-3.5">اسم الموظف</th>
                      <th className="p-3.5">القسم</th>
                      <th className="p-3.5">المسمى الوظيفي</th>
                      <th className="p-3.5">حالة اليوم</th>
                      <th className="p-3.5 text-center pl-6">تسجيل وتعديل الدوام اليومي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {employees
                      .filter((e) => e.status === "active")
                      .map((emp) => {
                        const currentStatus = getEmployeeAttendanceStatus(emp.id);
                        return (
                          <tr key={emp.id} className="hover:bg-muted/30 transition">
                            <td className="p-3.5 pr-6 font-mono font-black text-primary">
                              #{emp.employee_code || "-"}
                            </td>
                            <td className="p-3.5 font-bold text-slate-800">{emp.name}</td>
                            <td className="p-3.5 text-xs text-muted-foreground font-bold">
                              {emp.department}
                            </td>
                            <td className="p-3.5 text-xs font-bold text-slate-700">
                              {emp.job_title}
                            </td>
                            <td className="p-3.5">
                              {currentStatus === "present" && (
                                <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                                  حاضر
                                </Badge>
                              )}
                              {currentStatus === "late" && (
                                <Badge className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                                  متأخر
                                </Badge>
                              )}
                              {currentStatus === "absent" && (
                                <Badge className="bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
                                  غائب
                                </Badge>
                              )}
                              {currentStatus === "leave" && (
                                <Badge className="bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20">
                                  إجازة
                                </Badge>
                              )}
                              {currentStatus === "unrecorded" && (
                                <Badge variant="outline" className="text-slate-400 border-dashed">
                                  لم يسجل بعد
                                </Badge>
                              )}
                            </td>
                            <td className="p-3.5 text-center pl-6">
                              <div className="flex items-center justify-center gap-1.5">
                                <Button
                                  size="sm"
                                  variant={currentStatus === "present" ? "default" : "outline"}
                                  onClick={() => handleRecordAttendance(emp.id, "present")}
                                  className="h-7 text-[10px] rounded-lg font-bold px-2.5"
                                >
                                  <CheckCircle2 size={12} className="ml-1" /> حاضر
                                </Button>
                                <Button
                                  size="sm"
                                  variant={currentStatus === "late" ? "default" : "outline"}
                                  onClick={() => handleRecordAttendance(emp.id, "late")}
                                  className="h-7 text-[10px] rounded-lg font-bold px-2.5 bg-amber-500 hover:bg-amber-600 text-white border-amber-500"
                                >
                                  <Clock size={12} className="ml-1" /> متأخر
                                </Button>
                                <Button
                                  size="sm"
                                  variant={currentStatus === "absent" ? "destructive" : "outline"}
                                  onClick={() => handleRecordAttendance(emp.id, "absent")}
                                  className="h-7 text-[10px] rounded-lg font-bold px-2.5"
                                >
                                  <XCircle size={12} className="ml-1" /> غائب
                                </Button>
                                <Button
                                  size="sm"
                                  variant={currentStatus === "leave" ? "default" : "outline"}
                                  onClick={() => handleRecordAttendance(emp.id, "leave")}
                                  className="h-7 text-[10px] rounded-lg font-bold px-2.5 bg-sky-500 hover:bg-sky-600 text-white border-sky-500"
                                >
                                  <Calendar size={12} className="ml-1" /> إجازة
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </Card>
          </TabsContent>

          {/* TAB 3: PAYROLL SHEETS */}
          <TabsContent value="payroll" className="mt-4 space-y-4">
            <div className="flex flex-col gap-3 bg-muted/40 p-4 rounded-2xl border border-border/60">
              <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <FileSpreadsheet className="text-primary" size={20} />
                  <div className="space-y-0.5 text-right">
                    <span className="text-[10px] text-muted-foreground font-bold block">
                      شهر صرف الرواتب
                    </span>
                    <Input
                      type="month"
                      value={payrollMonth}
                      onChange={(e) => setPayrollMonth(e.target.value)}
                      className="bg-card border border-border text-xs rounded-xl px-3 h-9 py-1 font-bold outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    onClick={handleGeneratePayroll}
                    variant="outline"
                    className="gap-2 rounded-xl font-bold px-4 text-xs"
                  >
                    <PlusCircle size={15} />
                    احتساب كشف الرواتب
                  </Button>
                  <Button
                    onClick={() =>
                      navigate({
                        to: "/admin/ledger",
                        search: { tab: "vouchers" } as any,
                      })
                    }
                    className="gap-2 rounded-xl font-black px-4 text-xs bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm cursor-pointer"
                  >
                    <CreditCard size={15} />
                    <span>صرف الرواتب والسندات (الإدارة المالية)</span>
                  </Button>
                  <Button
                    onClick={() => setIsCuttableSlipsOpen(true)}
                    variant="outline"
                    className="gap-2 rounded-xl font-black px-4 text-xs border-amber-500/50 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30"
                  >
                    <Scissors size={15} />
                    طباعة إيصالات تسليم الرواتب (مستطيلات للتقطيع ✂️)
                  </Button>
                  <Button
                    onClick={handleSendAllEmployeesSalarySlipsPrivately}
                    className="gap-2 rounded-xl font-black px-4 text-xs bg-[#006AFF] hover:bg-[#0055CC] text-white shadow-sm"
                  >
                    <Lock size={14} />
                    إرسال تفاصيل الراتب لكل موظف بسرية (Messenger)
                  </Button>
                  <Button
                    onClick={handlePostPayrollAccrual}
                    variant="outline"
                    className="gap-2 rounded-xl font-bold px-3.5 text-xs border-purple-500/40 text-purple-600 hover:bg-purple-50 dark:hover:bg-purple-950/30"
                  >
                    <CheckCircle2 size={15} />
                    قيد الاستحقاق (M/N)
                  </Button>
                  <Button
                    onClick={() => openAccrualVoucher(payrollMonth)}
                    variant="outline"
                    className="gap-1.5 rounded-xl font-bold px-3 text-xs border-purple-500/40 text-purple-600 hover:bg-purple-50 dark:hover:bg-purple-950/30"
                  >
                    <Printer size={14} />
                    طباعة الاستحقاق
                  </Button>
                </div>
              </div>
            </div>

            <Card className="border border-border shadow-sm rounded-2xl bg-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-right">
                  <thead className="bg-muted/70 text-muted-foreground text-xs border-b border-border font-bold">
                    <tr>
                      <th className="p-3.5 pr-6">الرقم الوظيفي</th>
                      <th className="p-3.5">اسم الموظف</th>
                      <th className="p-3.5">الراتب الأساسي</th>
                      <th className="p-3.5 text-rose-600">خصومات الحضور والغياب</th>
                      <th className="p-3.5 text-amber-600">خصم قسط السلفة</th>
                      <th className="p-3.5 text-emerald-600">صافي المستحق للقبض</th>
                      <th className="p-3.5 text-primary">الصافي المقوم ({currency})</th>
                      <th className="p-3.5">العملة الأساسية</th>
                      <th className="p-3.5">الحالة</th>
                      <th className="p-3.5 text-center pl-6">صرف النقدية والإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {payrolls.filter((p) => p.month === payrollMonth).length === 0 ? (
                      <tr>
                        <td colSpan={10} className="p-8 text-center text-muted-foreground">
                          لم يتم توليد مسير رواتب لهذا الشهر بعد. يرجى الضغط على زر توليد مسير
                          الرواتب أعلاه.
                        </td>
                      </tr>
                    ) : (
                      <>
                        {payrolls
                          .filter((p) => p.month === payrollMonth)
                          .map((p) => {
                            const emp = employees.find((e) => e.id === p.employee_id);
                            return (
                              <tr key={p.id} className="hover:bg-muted/30 transition">
                                <td className="p-3.5 pr-6">
                                  <Badge className="bg-primary/15 text-primary border border-primary/30 font-mono font-black text-xs px-2.5 py-0.5">
                                    #{emp?.employee_code || "-"}
                                  </Badge>
                                </td>
                                <td className="p-3.5 font-bold text-slate-800 dark:text-slate-100">
                                  <div>{emp ? emp.name : "موظف محذوف"}</div>
                                  {emp && (
                                    <span className="text-[10px] font-semibold text-muted-foreground">
                                      {emp.job_title} • {emp.department}
                                    </span>
                                  )}
                                </td>
                                <td className="p-3.5 font-mono font-bold">
                                  {formatTreasuryCurrency(p.basic_salary, p.currency)}
                                </td>
                                <td className="p-3.5 font-mono font-bold text-rose-600">
                                  -{formatTreasuryCurrency(p.deductions, p.currency)}
                                </td>
                                <td className="p-3.5 font-mono font-bold text-amber-600">
                                  -{formatTreasuryCurrency(p.loan_deduction, p.currency)}
                                </td>
                                <td className="p-3.5 font-mono font-black text-emerald-600">
                                  {formatTreasuryCurrency(p.net_salary, p.currency)}
                                </td>
                                <td className="p-3.5 font-mono font-black text-primary tabular-nums">
                                  {formatPrice(
                                    Number(p.net_salary) || 0,
                                    (p.currency || "EGP") as any,
                                  )}
                                </td>
                                <td className="p-3.5 text-xs text-muted-foreground font-black">
                                  {p.currency}
                                </td>
                                <td className="p-3.5">
                                  {p.status === "paid" ? (
                                    <Badge className="bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                                      تم الصرف
                                    </Badge>
                                  ) : (
                                    <Badge
                                      variant="outline"
                                      className="text-slate-400 border-dashed"
                                    >
                                      بانتظار الصرف
                                    </Badge>
                                  )}
                                </td>
                                <td className="p-3.5 text-center pl-6">
                                  <div className="flex items-center justify-center gap-1.5 flex-wrap">
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      onClick={() => handleSendSingleEmployeeSalarySlip(p)}
                                      className="h-7 text-[11px] rounded-lg font-bold px-2.5 gap-1 border-[#0084FF]/40 text-[#006AFF] hover:bg-[#0084FF]/10"
                                      title="إرسال تفاصيل الراتب في رسالة خاصة سرية لهذا الموظف فقط"
                                    >
                                      <Lock size={11} />
                                      إرسال تفاصيل الراتب (خاص)
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      onClick={() => viewPayrollVoucher(p)}
                                      className="h-7 text-xs rounded-lg font-bold px-2.5 gap-1"
                                    >
                                      <Printer size={12} />
                                      السند
                                    </Button>
                                    {p.status === "paid" ? (
                                      <div className="text-[11px] text-slate-400 font-bold font-mono">
                                        دُفع: {p.payment_date}
                                      </div>
                                    ) : (
                                      <Button
                                        size="sm"
                                        onClick={() =>
                                          navigate({
                                            to: "/admin/ledger",
                                            search: { tab: "vouchers" } as any,
                                          })
                                        }
                                        className="h-7 text-xs rounded-lg font-bold px-3 bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600 gap-1 cursor-pointer"
                                      >
                                        <CreditCard size={12} />
                                        <span>صرف السند (المالية)</span>
                                      </Button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        <tr className="bg-primary/5 font-black border-t-2 border-primary/20">
                          <td className="p-3.5 pr-6 text-primary" colSpan={6}>
                            إجمالي صافي مسير الرواتب المقوم حسب عملة الصفحة ({currency}) والمعامل
                            الحالي
                          </td>
                          <td
                            className="p-3.5 font-mono text-primary text-base tabular-nums"
                            colSpan={4}
                          >
                            {formatConvertedPrice(
                              payrolls
                                .filter((p) => p.month === payrollMonth)
                                .reduce(
                                  (sum, p) =>
                                    sum +
                                    convertPrice(Number(p.net_salary) || 0, p.currency || "EGP"),
                                  0,
                                ),
                            )}
                          </td>
                        </tr>
                      </>
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          </TabsContent>

          {/* TAB 4: EMPLOYEES LOANS AND ADVANCES */}
          <TabsContent value="loans" className="mt-4 space-y-4">
            <div className="flex flex-col md:flex-row items-center justify-between gap-4 bg-muted/40 p-4 rounded-xl">
              <h3 className="font-bold text-sm text-slate-700 flex items-center gap-1.5">
                <Coins className="text-primary" size={18} />
                متابعة تسديد السلف من رواتب الموظفين
              </h3>
            </div>

            <Card className="border border-border shadow-sm rounded-2xl bg-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-right">
                  <thead className="bg-muted/70 text-muted-foreground text-xs border-b border-border font-bold">
                    <tr>
                      <th className="p-3.5 pr-6">اسم الموظف</th>
                      <th className="p-3.5">تاريخ السلفة</th>
                      <th className="p-3.5">مبلغ السلفة الأصلي</th>
                      <th className="p-3.5 text-blue-600">المقوم بعملة الراتب</th>
                      <th className="p-3.5">نظام السداد وبدء الخصم</th>
                      <th className="p-3.5">القسط</th>
                      <th className="p-3.5 text-emerald-600">المسدد</th>
                      <th className="p-3.5 text-rose-600">المتبقي</th>
                      <th className="p-3.5">الحالة</th>
                      <th className="p-3.5 text-center pl-6">المستند والطباعة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {loanGroups.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="p-8 text-center text-muted-foreground">
                          لا يوجد سلف أو قروض مسجلة في هذا الحساب حالياً.
                        </td>
                      </tr>
                    ) : (
                      loanGroups.map((group) => {
                        const expanded = expandedLoanEmployeeId === group.employeeId;
                        return (
                          <React.Fragment key={group.employeeId}>
                            <tr className="hover:bg-muted/30 transition">
                              <td className="p-3.5 pr-6 font-bold text-slate-800 dark:text-slate-100">
                                <div>{group.employeeName}</div>
                                <div className="text-[10px] text-muted-foreground mt-1">
                                  {group.loans.length} سلفة مستقلة
                                </div>
                              </td>
                              <td className="p-3.5 font-mono text-xs">
                                <div>{group.firstDate || "—"}</div>
                                {group.lastDate && group.lastDate !== group.firstDate ? (
                                  <div className="text-[10px] text-muted-foreground mt-1">
                                    حتى {group.lastDate}
                                  </div>
                                ) : null}
                              </td>
                              <td className="p-3.5 font-mono font-bold">
                                {group.currencyTotals.map((total) => (
                                  <div key={total.currency}>
                                    {formatTreasuryCurrency(total.amount, total.currency)}
                                  </div>
                                ))}
                              </td>
                              <td className="p-3.5 font-mono font-bold text-blue-700 dark:text-blue-300">
                                {group.amountInSalaryCurrency.toLocaleString("en-US", {
                                  maximumFractionDigits: 2,
                                })}{" "}
                                {group.salaryCurrency}
                              </td>
                              <td className="p-3.5 text-xs font-bold space-y-1">
                                {group.monthlyInstallmentInSalaryCurrency > 0 ? (
                                  <div>
                                    شهري: {group.monthlyInstallmentInSalaryCurrency.toLocaleString("en-US", {
                                      maximumFractionDigits: 2,
                                    })}{" "}
                                    {group.salaryCurrency}
                                  </div>
                                ) : null}
                                {group.dailyInstallmentInSalaryCurrency > 0 ? (
                                  <div>
                                    يومي: {group.dailyInstallmentInSalaryCurrency.toLocaleString("en-US", {
                                      maximumFractionDigits: 2,
                                    })}{" "}
                                    {group.salaryCurrency}
                                  </div>
                                ) : null}
                                <div className="text-[10px] font-mono text-muted-foreground">
                                  يبدأ: {group.firstDeductionDate || "—"}
                                </div>
                              </td>
                              <td className="p-3.5 font-mono font-bold text-emerald-600">
                                {group.currencyTotals.map((total) => (
                                  <div key={total.currency}>
                                    {formatTreasuryCurrency(total.paidAmount, total.currency)}
                                  </div>
                                ))}
                                <div className="text-[10px] text-muted-foreground">
                                  المقوم: {group.paidInSalaryCurrency.toLocaleString("en-US", {
                                    maximumFractionDigits: 2,
                                  })}{" "}
                                  {group.salaryCurrency}
                                </div>
                              </td>
                              <td className="p-3.5 font-mono font-bold text-rose-600">
                                {group.currencyTotals.map((total) => (
                                  <div key={total.currency}>
                                    {formatTreasuryCurrency(total.remainingAmount, total.currency)}
                                  </div>
                                ))}
                                <div className="text-[10px] text-muted-foreground">
                                  المقوم: {group.remainingInSalaryCurrency.toLocaleString("en-US", {
                                    maximumFractionDigits: 2,
                                  })}{" "}
                                  {group.salaryCurrency}
                                </div>
                              </td>
                              <td className="p-3.5">
                                {group.activeLoanCount > 0 ? (
                                  <Badge className="bg-amber-500/10 text-amber-600 border border-amber-500/20">
                                    {group.activeLoanCount} جارية
                                  </Badge>
                                ) : (
                                  <Badge className="bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                                    مسددة بالكامل
                                  </Badge>
                                )}
                              </td>
                              <td className="p-3.5 text-center pl-6">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    setExpandedLoanEmployeeId(expanded ? null : group.employeeId)
                                  }
                                  className="h-8 text-xs rounded-lg font-bold px-3"
                                >
                                  {expanded ? "إخفاء التفاصيل" : `تفاصيل السلف (${group.loans.length})`}
                                </Button>
                              </td>
                            </tr>
                            {expanded ? (
                              <tr>
                                <td colSpan={10} className="p-3 bg-muted/20">
                                  <div className="rounded-xl border border-border overflow-x-auto bg-card">
                                    <table className="w-full text-xs text-right">
                                      <thead className="bg-muted/60 text-muted-foreground font-bold">
                                        <tr>
                                          <th className="p-2.5">تاريخ السلفة</th>
                                          <th className="p-2.5">مبلغ السلفة</th>
                                          <th className="p-2.5">المسدد</th>
                                          <th className="p-2.5">المتبقي</th>
                                          <th className="p-2.5">مدة الخصم</th>
                                          <th className="p-2.5">بداية الخصم</th>
                                          <th className="p-2.5 text-center">السند الأصلي</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-border/50">
                                        {group.loans.map((loan) => (
                                          <tr key={loan.id}>
                                            <td className="p-2.5 font-mono">{loan.date}</td>
                                            <td className="p-2.5 font-mono font-bold">
                                              {formatTreasuryCurrency(loan.amount, loan.currency)}
                                            </td>
                                            <td className="p-2.5 font-mono text-emerald-600">
                                              {formatTreasuryCurrency(loan.paid_amount, loan.currency)}
                                            </td>
                                            <td className="p-2.5 font-mono text-rose-600">
                                              {formatTreasuryCurrency(
                                                Math.max(0, Number(loan.amount || 0) - Number(loan.paid_amount || 0)),
                                                loan.currency,
                                              )}
                                            </td>
                                            <td className="p-2.5 font-bold">
                                              {loan.deduction_frequency === "daily"
                                                ? `يومي (${loan.repayment_days || 1} يوم)`
                                                : `شهري (${loan.repayment_months || 1} شهر)`}
                                            </td>
                                            <td className="p-2.5 font-mono">
                                              {loan.deduction_start_date || loan.date}
                                            </td>
                                            <td className="p-2.5 text-center">
                                              <Button
                                                size="sm"
                                                variant="outline"
                                                onClick={() => viewLoanVoucher(loan)}
                                                className="h-7 text-[11px] rounded-lg font-bold px-3 gap-1"
                                              >
                                                <Printer size={12} />
                                                عرض السند
                                              </Button>
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                </td>
                              </tr>
                            ) : null}
                          </React.Fragment>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          </TabsContent>

          {/* TAB 5: USERS EMBEDDED */}
          <TabsContent value="users" className="mt-2 space-y-4">
            {canViewUsers ? (
              <div className="bg-card border border-border rounded-2xl p-2 sm:p-4 shadow-xs">
                <UsersPage mode="users" />
              </div>
            ) : (
              <div className="rounded-2xl border border-border bg-card p-8 text-center text-sm font-bold text-muted-foreground">
                ليس لديك صلاحية للوصول إلى حسابات المستخدمين.
              </div>
            )}
          </TabsContent>

          {/* TAB 5B: DEDICATED PERMISSIONS STUDIO (الصلاحيات) */}
          <TabsContent value="permissions" className="mt-2 space-y-4">
            {canViewPermissions ? (
              <div className="bg-card border border-border rounded-2xl p-2 sm:p-4 shadow-xs">
                <UsersPage mode="permissions" />
              </div>
            ) : (
              <div className="rounded-2xl border border-border bg-card p-8 text-center text-sm font-bold text-muted-foreground">
                ليس لديك صلاحية لإدارة الصلاحيات.
              </div>
            )}
          </TabsContent>

          {/* TAB 6: SECTION 3 — HR REPORTS SUITE (التقارير) */}
          <TabsContent value="reports" className="mt-2 space-y-4">
            <div className="flex flex-wrap items-center justify-end gap-2 print:hidden">
              <Button
                size="sm"
                variant="outline"
                onClick={() => handlePrintGeneralManagerApproval("sheet")}
                className="gap-1.5 rounded-xl font-bold text-xs h-9"
              >
                <Printer size={14} />
                طباعة كشف الرواتب للاعتماد
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setIsCuttableSlipsOpen(true)}
                className="gap-1.5 rounded-xl font-bold text-xs h-9"
              >
                <Scissors size={14} />
                إيصالات الرواتب للتقطيع
              </Button>
            </div>

            {activeHrReportView === "payroll_report" && (
              <Card className="border border-border shadow-sm rounded-2xl bg-card overflow-hidden">
                <CardHeader className="p-4 border-b border-border/60 flex flex-row items-center justify-between">
                  <CardTitle className="text-sm font-black text-foreground">
                    كشف رواتب واستحقاقات الموظفين — شهر {payrollMonth}
                  </CardTitle>
                  <Input
                    type="month"
                    value={payrollMonth}
                    onChange={(e) => setPayrollMonth(e.target.value)}
                    className="w-40 bg-card border border-border text-xs rounded-xl px-3 h-8 font-bold"
                  />
                </CardHeader>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-right">
                    <thead className="bg-muted/70 text-muted-foreground text-xs border-b border-border font-bold">
                      <tr>
                        <th className="p-3 pr-5">الرقم الوظيفي</th>
                        <th className="p-3">الموظف</th>
                        <th className="p-3">القسم</th>
                        <th className="p-3">الراتب الأساسي</th>
                        <th className="p-3 text-rose-600">الخصومات</th>
                        <th className="p-3 text-amber-600">قسط السلفة</th>
                        <th className="p-3 text-emerald-600">الصافي المستحق</th>
                        <th className="p-3">الحالة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {employees.map((emp) => {
                        const p = payrolls.find(
                          (rec) => rec.employee_id === emp.id && rec.month === payrollMonth,
                        );
                        const basic = p ? p.basic_salary : emp.salary;
                        const ded = p ? p.deductions : 0;
                        const loanDed = p ? p.loan_deduction : 0;
                        const net = p ? p.net_salary : Math.max(0, basic - ded - loanDed);
                        const curr = p ? p.currency : emp.currency;
                        return (
                          <tr key={emp.id} className="hover:bg-muted/30">
                            <td className="p-3 pr-5 font-mono font-bold text-primary">
                              #{emp.employee_code || "-"}
                            </td>
                            <td className="p-3 font-bold">{emp.name}</td>
                            <td className="p-3 text-xs text-muted-foreground">{emp.department}</td>
                            <td className="p-3 font-mono font-bold">
                              {formatTreasuryCurrency(basic, curr)}
                            </td>
                            <td className="p-3 font-mono text-rose-600">
                              -{formatTreasuryCurrency(ded, curr)}
                            </td>
                            <td className="p-3 font-mono text-amber-600">
                              -{formatTreasuryCurrency(loanDed, curr)}
                            </td>
                            <td className="p-3 font-mono font-black text-emerald-600">
                              {formatTreasuryCurrency(net, curr)}
                            </td>
                            <td className="p-3">
                              {p?.status === "paid" ? (
                                <Badge className="bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                                  تم الصرف
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-xs">
                                  قيد المراجعة
                                </Badge>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}

            {activeHrReportView === "attendance_report" && (
              <Card className="border border-border shadow-sm rounded-2xl bg-card overflow-hidden">
                <CardHeader className="p-4 border-b border-border/60 flex flex-row items-center justify-between">
                  <CardTitle className="text-sm font-black text-foreground">
                    تقرير انضباط الحضور والدوام ليوم {attendanceDate}
                  </CardTitle>
                  <Input
                    type="date"
                    value={attendanceDate}
                    onChange={(e) => setAttendanceDate(e.target.value)}
                    className="w-40 bg-card border border-border text-xs rounded-xl px-3 h-8 font-bold"
                  />
                </CardHeader>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-right">
                    <thead className="bg-muted/70 text-muted-foreground text-xs border-b border-border font-bold">
                      <tr>
                        <th className="p-3 pr-5">الرقم الوظيفي</th>
                        <th className="p-3">الموظف</th>
                        <th className="p-3">القسم</th>
                        <th className="p-3">المسمى الوظيفي</th>
                        <th className="p-3">حالة الدوام</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {employees.map((emp) => {
                        const st = getEmployeeAttendanceStatus(emp.id);
                        return (
                          <tr key={emp.id} className="hover:bg-muted/30">
                            <td className="p-3 pr-5 font-mono font-bold text-primary">
                              #{emp.employee_code || "-"}
                            </td>
                            <td className="p-3 font-bold">{emp.name}</td>
                            <td className="p-3 text-xs text-muted-foreground">{emp.department}</td>
                            <td className="p-3 text-xs font-bold">{emp.job_title}</td>
                            <td className="p-3">
                              <Badge variant="outline" className="text-xs font-bold">
                                {st === "present"
                                  ? "حاضر"
                                  : st === "late"
                                    ? "متأخر"
                                    : st === "absent"
                                      ? "غائب"
                                      : st === "leave"
                                        ? "إجازة"
                                        : "غير مسجل"}
                              </Badge>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}

            {activeHrReportView === "loans_report" && (
              <Card className="border border-border shadow-sm rounded-2xl bg-card overflow-hidden">
                <CardHeader className="p-4 border-b border-border/60">
                  <CardTitle className="text-sm font-black text-foreground">
                    كشف أرصدة القروض والسلف المالية للموظفين ({loans.length} سلفة / {loanGroups.length} موظف)
                  </CardTitle>
                </CardHeader>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-right">
                    <thead className="bg-muted/70 text-muted-foreground text-xs border-b border-border font-bold">
                      <tr>
                        <th className="p-3 pr-5">الموظف</th>
                        <th className="p-3">عدد السلف</th>
                        <th className="p-3">إجمالي أصل السلف</th>
                        <th className="p-3 text-blue-600">المقوم بعملة الراتب</th>
                        <th className="p-3 text-emerald-600">المسدد</th>
                        <th className="p-3 text-rose-600">المتبقي</th>
                        <th className="p-3">الحالة</th>
                        <th className="p-3 text-center">التفاصيل</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {loanGroups.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="p-6 text-center text-muted-foreground">
                            لا توجد سلف مسجلة حالياً.
                          </td>
                        </tr>
                      ) : (
                        loanGroups.map((group) => {
                          const expanded = expandedLoanEmployeeId === group.employeeId;
                          return (
                            <React.Fragment key={group.employeeId}>
                              <tr className="hover:bg-muted/30">
                                <td className="p-3 pr-5 font-bold">{group.employeeName}</td>
                                <td className="p-3 font-mono">{group.loans.length}</td>
                                <td className="p-3 font-mono font-bold">
                                  {group.currencyTotals.map((total) => (
                                    <div key={total.currency}>
                                      {formatTreasuryCurrency(total.amount, total.currency)}
                                    </div>
                                  ))}
                                </td>
                                <td className="p-3 font-mono font-bold text-blue-700 dark:text-blue-300">
                                  {group.amountInSalaryCurrency.toLocaleString("en-US", {
                                    maximumFractionDigits: 2,
                                  })}{" "}
                                  {group.salaryCurrency}
                                </td>
                                <td className="p-3 font-mono text-emerald-600">
                                  {group.currencyTotals.map((total) => (
                                    <div key={total.currency}>
                                      {formatTreasuryCurrency(total.paidAmount, total.currency)}
                                    </div>
                                  ))}
                                </td>
                                <td className="p-3 font-mono font-bold text-rose-600">
                                  {group.currencyTotals.map((total) => (
                                    <div key={total.currency}>
                                      {formatTreasuryCurrency(total.remainingAmount, total.currency)}
                                    </div>
                                  ))}
                                </td>
                                <td className="p-3">
                                  <Badge variant="outline" className="text-xs font-bold">
                                    {group.activeLoanCount > 0
                                      ? `${group.activeLoanCount} سلفة جارية`
                                      : "مسددة"}
                                  </Badge>
                                </td>
                                <td className="p-3 text-center">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() =>
                                      setExpandedLoanEmployeeId(expanded ? null : group.employeeId)
                                    }
                                    className="h-7 text-[11px] rounded-lg font-bold px-3"
                                  >
                                    {expanded ? "إخفاء" : "عرض"}
                                  </Button>
                                </td>
                              </tr>
                              {expanded ? (
                                <tr>
                                  <td colSpan={8} className="p-3 bg-muted/20">
                                    <div className="rounded-xl border border-border overflow-x-auto bg-card">
                                      <table className="w-full text-xs text-right">
                                        <thead className="bg-muted/60 text-muted-foreground font-bold">
                                          <tr>
                                            <th className="p-2.5">تاريخ السلفة</th>
                                            <th className="p-2.5">المبلغ</th>
                                            <th className="p-2.5">المسدد</th>
                                            <th className="p-2.5">المتبقي</th>
                                            <th className="p-2.5 text-center">السند الأصلي</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-border/50">
                                          {group.loans.map((loan) => (
                                            <tr key={loan.id}>
                                              <td className="p-2.5 font-mono">{loan.date}</td>
                                              <td className="p-2.5 font-mono font-bold">
                                                {formatTreasuryCurrency(loan.amount, loan.currency)}
                                              </td>
                                              <td className="p-2.5 font-mono text-emerald-600">
                                                {formatTreasuryCurrency(loan.paid_amount, loan.currency)}
                                              </td>
                                              <td className="p-2.5 font-mono text-rose-600">
                                                {formatTreasuryCurrency(
                                                  Math.max(0, Number(loan.amount || 0) - Number(loan.paid_amount || 0)),
                                                  loan.currency,
                                                )}
                                              </td>
                                              <td className="p-2.5 text-center">
                                                <Button
                                                  size="sm"
                                                  variant="outline"
                                                  onClick={() => viewLoanVoucher(loan)}
                                                  className="h-7 text-[11px] rounded-lg font-bold px-3"
                                                >
                                                  <Printer size={12} />
                                                  عرض السند
                                                </Button>
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  </td>
                                </tr>
                              ) : null}
                            </React.Fragment>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}
          </TabsContent>
        </Tabs>

      <datalist id="hr-job-titles-list">
        {availableJobTitles.map((jt) => (
          <option key={jt} value={jt} />
        ))}
      </datalist>
      <datalist id="hr-departments-list">
        {availableDepartments.map((dept) => (
          <option key={dept} value={dept} />
        ))}
      </datalist>

      {/* DIALOG 1: ADD EMPLOYEE */}
      <Dialog open={isAddEmpOpen} onOpenChange={setIsAddEmpOpen}>
        <DialogContent className="max-w-xl bg-card border border-border max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-black text-right">
              إضافة موظف جديد
            </DialogTitle>
            <DialogDescription className="text-right">
              أدخل بيانات الموظف والوظيفة (لا يتم إنشاء حساب مستخدم تلقائياً — يمكنك إنشاء حساب فقط للموظفين الذين يستخدمون البرنامج).
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAddEmployeeSubmit} className="space-y-4">
            {/* Employee Photo Uploader */}
            <div className="flex items-center gap-3 p-3 rounded-2xl border border-border bg-muted/30">
              {isSafeImageSrc(empForm.photo_url) ? (
                <img
                  src={empForm.photo_url}
                  alt="صورة الموظف"
                  className="h-16 w-16 rounded-2xl object-cover border border-border shadow-xs shrink-0"
                />
              ) : (
                <div className="h-16 w-16 rounded-2xl bg-primary/10 border border-dashed border-primary/40 flex items-center justify-center text-primary shrink-0">
                  <Camera size={22} />
                </div>
              )}
              <div className="flex-1 text-right space-y-1.5">
                <Label className="font-bold text-xs block">صورة الموظف (اختياري)</Label>
                <div className="flex items-center gap-2 flex-wrap">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary/10 text-primary hover:bg-primary/20 text-xs font-bold cursor-pointer transition">
                    <Upload size={13} />
                    <span>{empForm.photo_url ? "تغيير الصورة" : "رفع صورة"}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleEmployeePhotoUpload}
                      className="hidden"
                    />
                  </label>
                  {empForm.photo_url && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setEmpForm((prev) => ({ ...prev, photo_url: "" }))}
                      className="h-8 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-500/10 rounded-xl gap-1"
                    >
                      <X size={13} /> إزالة
                    </Button>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 text-right">
              <div className="space-y-1.5 col-span-1">
                <Label className="font-bold text-xs text-primary">الرقم الوظيفي (تلقائي) *</Label>
                <Input
                  value={empForm.employee_code}
                  onChange={(e) =>
                    setEmpForm((prev) => ({ ...prev, employee_code: e.target.value }))
                  }
                  placeholder="1006"
                  className="rounded-xl font-mono font-black text-center bg-primary/5 border-primary/30 text-primary"
                />
              </div>
              <div className="space-y-1.5 col-span-2">
                <Label className="font-bold text-xs">الاسم بالكامل (بالعربي) *</Label>
                <Input
                  value={empForm.name}
                  onChange={(e) => setEmpForm((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="أدخل الاسم الرباعي للموظف بالعربي"
                  className="rounded-xl"
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5 text-right">
              <Label className="font-bold text-xs text-primary">
                الاسم بالإنجليزي (English Name) *
              </Label>
              <Input
                dir="ltr"
                value={empForm.name_en}
                onChange={(e) => setEmpForm((prev) => ({ ...prev, name_en: e.target.value }))}
                placeholder="e.g. Ahmed Mohamed Ali"
                className="rounded-xl text-left"
                required
              />
              <p className="text-[11px] text-muted-foreground">
                حقل إجباري — يظهر هذا الاسم في الدردشة الداخلية والتقارير عند اختيار اللغة الإنجليزية.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-right">
              <div className="space-y-1.5">
                <Label className="font-bold text-xs">المسمى الوظيفي (اكتب أو اختر بسرعة) *</Label>
                <Input
                  list="hr-job-titles-list"
                  value={empForm.job_title}
                  onChange={(e) => setEmpForm((prev) => ({ ...prev, job_title: e.target.value }))}
                  placeholder="مثال: عمالة يومية، أمن، شيف، كاشير..."
                  className="rounded-xl"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label className="font-bold text-xs">القسم / الفئة (اكتب أو اختر) *</Label>
                <Input
                  list="hr-departments-list"
                  value={empForm.department}
                  onChange={(e) => setEmpForm((prev) => ({ ...prev, department: e.target.value }))}
                  placeholder="مثال: العمالة اليومية، الأمن، المطبخ..."
                  className="rounded-xl font-bold text-xs"
                  required
                />
              </div>
            </div>

            {/* Quick-pick Job Title Chips for 1-click entry */}
            <div className="flex flex-wrap gap-1.5 text-right">
              {DEFAULT_JOB_TITLES.slice(0, 10).map((jt) => (
                <button
                  key={jt}
                  type="button"
                  onClick={() =>
                    setEmpForm((prev) => ({
                      ...prev,
                      job_title: jt,
                      department:
                        jt === "عمالة يومية"
                          ? "العمالة اليومية"
                          : jt === "أمن وحراسة"
                            ? "الأمن والحراسة"
                            : jt === "نظافة وخدمات"
                              ? "النظافة والخدمات"
                              : jt === "موظف حديقة وألعاب"
                                ? "الحديقة والألعاب"
                                : jt === "صيانة وفني"
                                  ? "الصيانة"
                                  : prev.department,
                    }))
                  }
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                    empForm.job_title === jt
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-muted/40 hover:bg-muted text-foreground border-border"
                  }`}
                >
                  {jt}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 text-right">
              <div className="space-y-1.5">
                <Label className="font-bold text-xs">كود الدولة ورقم الهاتف *</Label>
                <PhoneWithCountryCodeInput
                  value={empForm.phone}
                  onChange={(combined) => setEmpForm((prev) => ({ ...prev, phone: combined }))}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label className="font-bold text-xs">تاريخ التعيين *</Label>
                <Input
                  type="date"
                  value={empForm.hire_date}
                  onChange={(e) => setEmpForm((prev) => ({ ...prev, hire_date: e.target.value }))}
                  className="rounded-xl font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-right">
              <div className="space-y-1.5">
                <Label className="font-bold text-xs">الراتب / اليومية *</Label>
                <Input
                  type="number"
                  value={empForm.salary}
                  onChange={(e) =>
                    setEmpForm((prev) => ({ ...prev, salary: Number(e.target.value) }))
                  }
                  className="rounded-xl font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="font-bold text-xs">الفترة الزمنية للمرتب *</Label>
                <select
                  value={empForm.salary_period || "monthly"}
                  onChange={(e) =>
                    setEmpForm((prev) => ({
                      ...prev,
                      salary_period: e.target.value as NonNullable<Employee["salary_period"]>,
                    }))
                  }
                  className="w-full bg-card border border-border text-xs rounded-xl h-10 px-3 font-bold outline-none"
                >
                  <option value="monthly">شهري (Monthly)</option>
                  <option value="biweekly">نصف شهري (15 يوم)</option>
                  <option value="weekly">أسبوعي (7 أيام)</option>
                  <option value="daily">يومي (عمال اليومية)</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label className="font-bold text-xs">عملة الراتب وصرف الراتب *</Label>
                <select
                  value={empForm.currency}
                  onChange={(e) => setEmpForm((prev) => ({ ...prev, currency: e.target.value }))}
                  className="w-full bg-card border border-border text-xs rounded-xl h-10 px-3 font-bold outline-none"
                >
                  <option value="USD">USD - دولار أمريكي</option>
                  <option value="SSP">SSP - جنيه جنوب سوداني</option>
                  <option value="EGP">EGP - جنيه مصري</option>
                </select>
              </div>
            </div>
            {empForm.salary > 0 && (
              <div className="text-[11px] font-bold text-muted-foreground text-right px-1">
                اليومية المحتسبة:{" "}
                <span className="font-mono font-black text-primary">
                  {(
                    Number(empForm.salary || 0) /
                    (empForm.salary_period === "daily"
                      ? 1
                      : empForm.salary_period === "weekly"
                        ? 7
                        : empForm.salary_period === "biweekly"
                          ? 15
                          : 30)
                  ).toLocaleString("en-US", { maximumFractionDigits: 2 })}{" "}
                  {empForm.currency}
                </span>{" "}
                / يوم
              </div>
            )}

            {/* OPTIONAL USER ACCOUNT CREATION & LINKING SECTION (OFF BY DEFAULT) */}
            <div className="rounded-2xl border border-border bg-muted/25 p-3.5 space-y-3 text-right">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <UserCheck size={16} className="text-primary shrink-0" />
                  <span className="text-xs font-black text-foreground">
                    حساب الدخول للبرنامج (اختياري — لا يُنشأ تلقائياً)
                  </span>
                </div>
                <Badge className="bg-primary/15 text-primary border-primary/30 text-[10px] font-bold">
                  الرقم الوظيفي: #{empForm.employee_code}
                </Badge>
              </div>

              <div className="grid grid-cols-3 gap-1.5 bg-card p-1 rounded-xl border border-border">
                <button
                  type="button"
                  onClick={() => setEmpUserLinkMode("none")}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-black transition cursor-pointer ${
                    empUserLinkMode === "none"
                      ? "bg-slate-800 text-white shadow-2xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  بدون حساب مستخدم
                </button>
                <button
                  type="button"
                  onClick={() => setEmpUserLinkMode("create_new")}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-black transition cursor-pointer ${
                    empUserLinkMode === "create_new"
                      ? "bg-primary text-primary-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  + إنشاء حساب دخول
                </button>
                <button
                  type="button"
                  onClick={() => setEmpUserLinkMode("link_existing")}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-black transition cursor-pointer ${
                    empUserLinkMode === "link_existing"
                      ? "bg-primary text-primary-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  ربط بحساب موجود
                </button>
              </div>

              {empUserLinkMode === "create_new" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="space-y-1">
                    <Label className="text-[11px] font-bold">
                      اسم المستخدم للدخول (Username) *
                    </Label>
                    <Input
                      dir="ltr"
                      value={empNewUserForm.username}
                      onChange={(e) => {
                        const nextUser = e.target.value;
                        setEmpNewUserForm((prev) => {
                          const prevAuto = prev.username
                            ? `${normalizeManagedUsername(prev.username)}@restocash.com`
                            : "";
                          const shouldAutoEmail = !prev.email || prev.email === prevAuto;
                          return {
                            ...prev,
                            username: nextUser,
                            email:
                              shouldAutoEmail && nextUser.trim()
                                ? `${normalizeManagedUsername(nextUser)}@restocash.com`
                                : prev.email,
                          };
                        });
                      }}
                      placeholder="مثال: ahmed.cashier"
                      className="h-9 rounded-xl bg-card font-mono text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[11px] font-bold">البريد الإلكتروني للحساب *</Label>
                    <Input
                      type="email"
                      dir="ltr"
                      value={empNewUserForm.email}
                      onChange={(e) =>
                        setEmpNewUserForm((prev) => ({ ...prev, email: e.target.value }))
                      }
                      placeholder="user@restocash.com"
                      className="h-9 rounded-xl bg-card font-mono text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[11px] font-bold">الدور الوظيفي في النظام *</Label>
                    <select
                      value={empNewUserForm.role}
                      onChange={(e) =>
                        setEmpNewUserForm((prev) => ({ ...prev, role: e.target.value }))
                      }
                      className="w-full h-9 rounded-xl border border-input bg-card px-2.5 text-xs font-bold"
                    >
                      <option value="cashier">كاشير صالة وتوصيل (Cashier)</option>
                      <option value="captain">كابتن صالة وطاولات (Captain)</option>
                      <option value="kitchen">شيف / مطبخ وبار (Kitchen)</option>
                      <option value="manager">مشرف / محاسب مالي (Manager)</option>
                      <option value="admin">مدير النظام / مدير فرع (Admin)</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <Label className="text-[11px] font-bold">
                        الرقم السري الافتراضي *
                      </Label>
                      <button
                        type="button"
                        onClick={() =>
                          setEmpNewUserForm((prev) => ({
                            ...prev,
                            password: DEFAULT_NEW_USER_PASSWORD,
                            confirmPassword: DEFAULT_NEW_USER_PASSWORD,
                          }))
                        }
                        className="text-[10px] font-black text-primary hover:underline cursor-pointer"
                      >
                        تعيين الافتراضي تلقائياً
                      </button>
                    </div>
                    <PasswordInput
                      dir="ltr"
                      placeholder="••••••••••••"
                      value={empNewUserForm.password}
                      onChange={(e) =>
                        setEmpNewUserForm((prev) => ({
                          ...prev,
                          password: e.target.value,
                          confirmPassword: e.target.value,
                        }))
                      }
                      className="h-9 rounded-xl bg-card font-mono text-xs font-bold"
                    />
                  </div>

                  <div className="sm:col-span-2 text-[11px] text-muted-foreground font-semibold bg-card/80 border border-border/70 rounded-xl px-3 py-2">
                    سيتم ربط الموظف بحساب المستخدم الجديد تلقائياً بالرقم الوظيفي (
                    <strong className="font-mono text-primary">#{empForm.employee_code}</strong>)،
                    وسيطلب النظام من المستخدم إدخال بريده الإلكتروني الشخصي وتعيين كلمة مرور جديدة عند أول تسجيل دخول.
                  </div>
                </div>
              )}

              {empUserLinkMode === "link_existing" && (
                <div className="space-y-1.5 pt-1">
                  <Label className="text-[11px] font-bold">اختر حساب المستخدم المراد ربطه *</Label>
                  <select
                    value={empLinkedUserId}
                    onChange={(e) => {
                      const uid = e.target.value;
                      setEmpLinkedUserId(uid);
                      const targetUser = (erpState.users || []).find((u) => u.id === uid);
                      if (targetUser) {
                        setEmpForm((prev) => ({
                          ...prev,
                          employee_code: targetUser.employee_code || prev.employee_code,
                          name: prev.name || targetUser.full_name || "",
                          name_en: prev.name_en || targetUser.full_name_en || "",
                          phone: prev.phone || targetUser.phone || "",
                          email: prev.email || targetUser.email || "",
                        }));
                      }
                    }}
                    className="w-full h-9 rounded-xl border border-input bg-card px-2.5 text-xs font-bold"
                  >
                    <option value="">-- اختر حساب مستخدم من القائمة --</option>
                    {(erpState.users || []).map((u) => (
                      <option key={u.id} value={u.id}>
                        @{u.username} — {u.full_name} (
                        {u.employee_code ? `#${u.employee_code}` : "بدون رقم وظيفي"})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <DialogFooter className="gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsAddEmpOpen(false)}
                className="rounded-xl font-bold"
              >
                إلغاء
              </Button>
              <Button type="submit" className="rounded-xl font-bold">
                {empUserLinkMode === "create_new"
                  ? "تسجيل الموظف وإنشاء حساب المستخدم"
                  : empUserLinkMode === "link_existing"
                    ? "تسجيل الموظف وربط الحساب"
                    : "تسجيل وحفظ الموظف"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* DIALOG 2: EDIT EMPLOYEE */}
      <Dialog open={isEditEmpOpen} onOpenChange={setIsEditEmpOpen}>
        <DialogContent className="max-w-xl bg-card border border-border max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-black text-right">
              تعديل بيانات الموظف وحساب المستخدم المرتبط
            </DialogTitle>
            <DialogDescription className="text-right">
              تحديث المعلومات الأساسية والرقم الوظيفي والرواتب أو إنشاء/ربط حساب مستخدم للنظام
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleEditEmployeeSubmit} className="space-y-4">
            {/* Employee Photo Uploader in Edit Dialog */}
            <div className="flex items-center gap-3 p-3 rounded-2xl border border-border bg-muted/30">
              {isSafeImageSrc(empForm.photo_url) ? (
                <img
                  src={empForm.photo_url}
                  alt="صورة الموظف"
                  className="h-16 w-16 rounded-2xl object-cover border border-border shadow-xs shrink-0"
                />
              ) : (
                <div className="h-16 w-16 rounded-2xl bg-primary/10 border border-dashed border-primary/40 flex items-center justify-center text-primary shrink-0">
                  <Camera size={22} />
                </div>
              )}
              <div className="flex-1 text-right space-y-1.5">
                <Label className="font-bold text-xs block">صورة الموظف</Label>
                <div className="flex items-center gap-2 flex-wrap">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary/10 text-primary hover:bg-primary/20 text-xs font-bold cursor-pointer transition">
                    <Upload size={13} />
                    <span>{empForm.photo_url ? "تغيير الصورة" : "رفع صورة"}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleEmployeePhotoUpload}
                      className="hidden"
                    />
                  </label>
                  {empForm.photo_url && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setEmpForm((prev) => ({ ...prev, photo_url: "" }))}
                      className="h-8 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-500/10 rounded-xl gap-1"
                    >
                      <X size={13} /> إزالة
                    </Button>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 text-right">
              <div className="space-y-1.5 col-span-1">
                <Label className="font-bold text-xs text-primary">الرقم الوظيفي *</Label>
                <Input
                  value={empForm.employee_code}
                  onChange={(e) =>
                    setEmpForm((prev) => ({ ...prev, employee_code: e.target.value }))
                  }
                  placeholder="1001"
                  className="rounded-xl font-mono font-black text-center bg-primary/5 border-primary/30 text-primary"
                />
              </div>
              <div className="space-y-1.5 col-span-2">
                <Label className="font-bold text-xs">الاسم بالكامل (بالعربي) *</Label>
                <Input
                  value={empForm.name}
                  onChange={(e) => setEmpForm((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="أدخل الاسم الرباعي للموظف بالعربي"
                  className="rounded-xl"
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5 text-right">
              <Label className="font-bold text-xs text-primary">
                الاسم بالإنجليزي (English Name)
              </Label>
              <Input
                dir="ltr"
                value={empForm.name_en}
                onChange={(e) => setEmpForm((prev) => ({ ...prev, name_en: e.target.value }))}
                placeholder="e.g. Ahmed Mohamed Ali"
                className="rounded-xl text-left"
              />
              <p className="text-[11px] text-muted-foreground">
                يظهر هذا الاسم في الدردشة الداخلية عند استخدام اللغة الإنجليزية، والاسم العربي عند استخدام العربية.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-right">
              <div className="space-y-1.5">
                <Label className="font-bold text-xs">المسمى الوظيفي (اكتب أو اختر) *</Label>
                <Input
                  list="hr-job-titles-list"
                  value={empForm.job_title}
                  onChange={(e) => setEmpForm((prev) => ({ ...prev, job_title: e.target.value }))}
                  placeholder="مثال: عمالة يومية، أمن، شيف، كاشير..."
                  className="rounded-xl"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="font-bold text-xs">القسم / الفئة (اكتب أو اختر) *</Label>
                <Input
                  list="hr-departments-list"
                  value={empForm.department}
                  onChange={(e) => setEmpForm((prev) => ({ ...prev, department: e.target.value }))}
                  placeholder="مثال: العمالة اليومية، الأمن، المطبخ..."
                  className="rounded-xl font-bold text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 text-right">
              <div className="space-y-1.5">
                <Label className="font-bold text-xs">كود الدولة ورقم الهاتف *</Label>
                <PhoneWithCountryCodeInput
                  value={empForm.phone}
                  onChange={(combined) => setEmpForm((prev) => ({ ...prev, phone: combined }))}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label className="font-bold text-xs">حالة الموظف *</Label>
                <select
                  value={empForm.status}
                  onChange={(e) =>
                    setEmpForm((prev) => ({
                      ...prev,
                      status: e.target.value as Employee["status"],
                    }))
                  }
                  className="w-full bg-card border border-border text-xs rounded-xl h-10 px-3 font-bold outline-none"
                >
                  <option value="active">نشط (Active)</option>
                  <option value="inactive">غير نشط (Inactive)</option>
                  <option value="suspended">موقوف مؤقتاً (Suspended)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-right">
              <div className="space-y-1.5">
                <Label className="font-bold text-xs">الراتب / اليومية *</Label>
                <Input
                  type="number"
                  value={empForm.salary}
                  onChange={(e) =>
                    setEmpForm((prev) => ({ ...prev, salary: Number(e.target.value) }))
                  }
                  className="rounded-xl font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="font-bold text-xs">الفترة الزمنية للمرتب *</Label>
                <select
                  value={empForm.salary_period || "monthly"}
                  onChange={(e) =>
                    setEmpForm((prev) => ({
                      ...prev,
                      salary_period: e.target.value as NonNullable<Employee["salary_period"]>,
                    }))
                  }
                  className="w-full bg-card border border-border text-xs rounded-xl h-10 px-3 font-bold outline-none"
                >
                  <option value="monthly">شهري (Monthly)</option>
                  <option value="biweekly">نصف شهري (15 يوم)</option>
                  <option value="weekly">أسبوعي (7 أيام)</option>
                  <option value="daily">يومي (عمال اليومية)</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label className="font-bold text-xs">عملة الراتب *</Label>
                <select
                  value={empForm.currency}
                  onChange={(e) => setEmpForm((prev) => ({ ...prev, currency: e.target.value }))}
                  className="w-full bg-card border border-border text-xs rounded-xl h-10 px-3 font-bold outline-none"
                >
                  <option value="USD">USD - دولار أمريكي</option>
                  <option value="SSP">SSP - جنيه جنوب سوداني</option>
                  <option value="EGP">EGP - جنيه مصري</option>
                </select>
              </div>
            </div>
            {empForm.salary > 0 && (
              <div className="text-[11px] font-bold text-muted-foreground text-right px-1">
                اليومية المحتسبة:{" "}
                <span className="font-mono font-black text-primary">
                  {(
                    Number(empForm.salary || 0) /
                    (empForm.salary_period === "daily"
                      ? 1
                      : empForm.salary_period === "weekly"
                        ? 7
                        : empForm.salary_period === "biweekly"
                          ? 15
                          : 30)
                  ).toLocaleString("en-US", { maximumFractionDigits: 2 })}{" "}
                  {empForm.currency}
                </span>{" "}
                / يوم
              </div>
            )}

            {/* USER ACCOUNT CREATION & LINKING SECTION IN EDIT MODAL */}
            <div className="rounded-2xl border border-primary/25 bg-primary/5 p-3.5 space-y-3 text-right">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <UserCheck size={16} className="text-primary shrink-0" />
                  <span className="text-xs font-black text-foreground">
                    ربط أو إنشاء حساب مستخدم لهذا الموظف
                  </span>
                </div>
                <Badge className="bg-primary/15 text-primary border-primary/30 text-[10px] font-bold">
                  الرقم الوظيفي: #{empForm.employee_code}
                </Badge>
              </div>

              <div className="grid grid-cols-3 gap-1.5 bg-card p-1 rounded-xl border border-border">
                <button
                  type="button"
                  onClick={() => setEmpUserLinkMode("create_new")}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-black transition cursor-pointer ${
                    empUserLinkMode === "create_new"
                      ? "bg-primary text-primary-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  + إنشاء مستخدم جديد
                </button>
                <button
                  type="button"
                  onClick={() => setEmpUserLinkMode("link_existing")}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-black transition cursor-pointer ${
                    empUserLinkMode === "link_existing"
                      ? "bg-primary text-primary-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  ربط بمستخدم موجود
                </button>
                <button
                  type="button"
                  onClick={() => setEmpUserLinkMode("none")}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-black transition cursor-pointer ${
                    empUserLinkMode === "none"
                      ? "bg-slate-700 text-white shadow-2xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  بدون تعديل الحساب
                </button>
              </div>

              {empUserLinkMode === "create_new" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="space-y-1">
                    <Label className="text-[11px] font-bold">
                      اسم المستخدم للدخول (Username) *
                    </Label>
                    <Input
                      dir="ltr"
                      value={empNewUserForm.username}
                      onChange={(e) => {
                        const nextUser = e.target.value;
                        setEmpNewUserForm((prev) => {
                          const prevAuto = prev.username
                            ? `${normalizeManagedUsername(prev.username)}@restocash.com`
                            : "";
                          const shouldAutoEmail = !prev.email || prev.email === prevAuto;
                          return {
                            ...prev,
                            username: nextUser,
                            email:
                              shouldAutoEmail && nextUser.trim()
                                ? `${normalizeManagedUsername(nextUser)}@restocash.com`
                                : prev.email,
                          };
                        });
                      }}
                      placeholder="مثال: ahmed.cashier"
                      className="h-9 rounded-xl bg-card font-mono text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[11px] font-bold">البريد الإلكتروني للحساب *</Label>
                    <Input
                      type="email"
                      dir="ltr"
                      value={empNewUserForm.email}
                      onChange={(e) =>
                        setEmpNewUserForm((prev) => ({ ...prev, email: e.target.value }))
                      }
                      placeholder="user@restocash.com"
                      className="h-9 rounded-xl bg-card font-mono text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[11px] font-bold">الدور الوظيفي في النظام *</Label>
                    <select
                      value={empNewUserForm.role}
                      onChange={(e) =>
                        setEmpNewUserForm((prev) => ({ ...prev, role: e.target.value }))
                      }
                      className="w-full h-9 rounded-xl border border-input bg-card px-2.5 text-xs font-bold"
                    >
                      <option value="cashier">كاشير صالة وتوصيل (Cashier)</option>
                      <option value="captain">كابتن صالة وطاولات (Captain)</option>
                      <option value="kitchen">شيف / مطبخ وبار (Kitchen)</option>
                      <option value="manager">مشرف / محاسب مالي (Manager)</option>
                      <option value="admin">مدير النظام / مدير فرع (Admin)</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <Label className="text-[11px] font-bold">
                        الرقم السري الافتراضي *
                      </Label>
                      <button
                        type="button"
                        onClick={() =>
                          setEmpNewUserForm((prev) => ({
                            ...prev,
                            password: DEFAULT_NEW_USER_PASSWORD,
                            confirmPassword: DEFAULT_NEW_USER_PASSWORD,
                          }))
                        }
                        className="text-[10px] font-black text-primary hover:underline cursor-pointer"
                      >
                        تعيين الافتراضي تلقائياً
                      </button>
                    </div>
                    <PasswordInput
                      dir="ltr"
                      placeholder="••••••••••••"
                      value={empNewUserForm.password}
                      onChange={(e) =>
                        setEmpNewUserForm((prev) => ({
                          ...prev,
                          password: e.target.value,
                          confirmPassword: e.target.value,
                        }))
                      }
                      className="h-9 rounded-xl bg-card font-mono text-xs font-bold"
                    />
                  </div>
                </div>
              )}

              {empUserLinkMode === "link_existing" && (
                <div className="space-y-1.5 pt-1">
                  <Label className="text-[11px] font-bold">حساب المستخدم المرتبط بالموظف *</Label>
                  <select
                    value={empLinkedUserId}
                    onChange={(e) => setEmpLinkedUserId(e.target.value)}
                    className="w-full h-9 rounded-xl border border-input bg-card px-2.5 text-xs font-bold"
                  >
                    <option value="">-- اختر حساب مستخدم من القائمة --</option>
                    {(erpState.users || []).map((u) => (
                      <option key={u.id} value={u.id}>
                        @{u.username} — {u.full_name} (
                        {u.employee_code ? `#${u.employee_code}` : "بدون رقم وظيفي"})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <DialogFooter className="gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsEditEmpOpen(false)}
                className="rounded-xl font-bold"
              >
                إلغاء
              </Button>
              <Button type="submit" className="rounded-xl font-bold">
                حفظ التعديلات
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* DIALOG 3: REQUEST LOAN / ADVANCE */}
      <Dialog open={isAddLoanOpen} onOpenChange={setIsAddLoanOpen}>
        <DialogContent className="max-w-md bg-card border border-border">
          <DialogHeader>
            <DialogTitle className="font-black text-right">صرف سلفة لموظف</DialogTitle>
            <DialogDescription className="text-right">
              تسجيل وصرف سلفة نقدية ويتم خصم قسطها تلقائياً من رواتب الموظف المبرمة
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAddLoanSubmit} className="space-y-4">
            <div className="space-y-1.5 text-right">
              <Label className="font-bold text-xs">اختر الموظف المستفيد *</Label>
              <select
                value={loanForm.employee_id}
                onChange={(e) => {
                  const empId = e.target.value;
                  const emp = employees.find((item) => item.id === empId);
                  setLoanForm((prev) => ({
                    ...prev,
                    employee_id: empId,
                    currency: emp?.currency || prev.currency || "USD",
                    deduction_frequency: emp?.salary_period === "daily" ? "daily" : "monthly",
                  }));
                }}
                className="w-full bg-card border border-border text-xs rounded-xl h-10 px-3 font-bold outline-none"
              >
                <option value="">-- اختر موظف من القائمة --</option>
                {employees
                  .filter((e) => e.status === "active")
                  .map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name} ({e.job_title} - {e.salary_period === "daily" ? "يومي" : e.salary_period === "weekly" ? "أسبوعي" : e.salary_period === "biweekly" ? "نصف شهري" : "شهري"} - راتب: {e.currency})
                    </option>
                  ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3 text-right">
              <div className="space-y-1.5">
                <Label className="font-bold text-xs">مبلغ السلفة الإجمالي *</Label>
                <Input
                  type="number"
                  value={loanForm.amount}
                  onChange={(e) =>
                    setLoanForm((prev) => ({ ...prev, amount: Number(e.target.value) }))
                  }
                  className="rounded-xl font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="font-bold text-xs">عملة السلفة (تقبل العملتين) *</Label>
                <select
                  value={loanForm.currency}
                  onChange={(e) => setLoanForm((prev) => ({ ...prev, currency: e.target.value }))}
                  className="w-full bg-card border border-border text-xs rounded-xl h-10 px-3 font-bold outline-none font-mono"
                >
                  <option value="USD">USD - دولار أمريكي</option>
                  <option value="SSP">SSP - جنيه جنوب سوداني</option>
                  <option value="EGP">EGP - جنيه مصري</option>
                </select>
              </div>
            </div>

            {(() => {
              const targetEmp = employees.find((item) => item.id === loanForm.employee_id);
              if (!targetEmp || Number(loanForm.amount || 0) <= 0) return null;
              const empCurr = String(targetEmp.currency || loanForm.currency || "USD").toUpperCase();
              const eqAmt = erpStore.convertAmountBetweenCurrencies(
                Number(loanForm.amount || 0),
                loanForm.currency,
                empCurr,
              );
              return (
                <div className="rounded-xl border border-blue-500/30 bg-blue-500/10 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-blue-900 dark:text-blue-200">
                    المبلغ المقوم بعملة الراتب ({empCurr}):
                  </span>
                  <span className="font-mono font-black text-blue-700 dark:text-blue-300" dir="ltr">
                    {eqAmt.toLocaleString("en-US", { maximumFractionDigits: 2 })} {empCurr}
                  </span>
                </div>
              );
            })()}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-right">
              <div className="space-y-1.5">
                <Label className="font-bold text-xs">نظام الخصم *</Label>
                <select
                  value={loanForm.deduction_frequency}
                  onChange={(e) =>
                    setLoanForm((prev) => ({
                      ...prev,
                      deduction_frequency: e.target.value as "daily" | "monthly",
                    }))
                  }
                  className="w-full bg-card border border-border text-xs rounded-xl h-10 px-2.5 font-bold outline-none"
                >
                  <option value="monthly">شهري من الراتب</option>
                  <option value="daily">يومي (عمال اليومية)</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label className="font-bold text-xs">
                  {loanForm.deduction_frequency === "daily" ? "عدد أيام الخصم *" : "مدة السداد (شهور) *"}
                </Label>
                {loanForm.deduction_frequency === "daily" ? (
                  <Input
                    type="number"
                    min={1}
                    max={365}
                    value={loanForm.repayment_days}
                    onChange={(e) =>
                      setLoanForm((prev) => ({ ...prev, repayment_days: Number(e.target.value) }))
                    }
                    className="rounded-xl font-mono h-10"
                  />
                ) : (
                  <select
                    value={loanForm.repayment_months}
                    onChange={(e) =>
                      setLoanForm((prev) => ({ ...prev, repayment_months: Number(e.target.value) }))
                    }
                    className="w-full bg-card border border-border text-xs rounded-xl h-10 px-3 font-bold outline-none"
                  >
                    <option value={1}>شهر واحد</option>
                    <option value={2}>شهرين</option>
                    <option value={3}>3 أشهر</option>
                    <option value={4}>4 أشهر</option>
                    <option value={6}>6 أشهر</option>
                    <option value={12}>12 شهر</option>
                  </select>
                )}
              </div>
              <div className="space-y-1.5">
                <Label className="font-bold text-xs">تاريخ بدء الخصم *</Label>
                <Input
                  type="date"
                  value={loanForm.deduction_start_date}
                  onChange={(e) =>
                    setLoanForm((prev) => ({ ...prev, deduction_start_date: e.target.value }))
                  }
                  className="rounded-xl font-mono h-10 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1.5 text-right">
              <Label className="font-bold text-xs">خزينة / بنك صرف السلفة *</Label>
              <select
                value={loanForm.treasury_id}
                onChange={(e) => setLoanForm((prev) => ({ ...prev, treasury_id: e.target.value }))}
                className="w-full bg-card border border-border text-xs rounded-xl h-10 px-3 font-bold outline-none"
              >
                <option value="">-- اختر الخزينة أو البنك لصرف السلفة --</option>
                {(erpState.treasuries || [])
                  .filter((t) => !t.deleted)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name_ar} (الرصيد: {formatTreasuryCurrency(t.balance, t.currency)} - العملة:{" "}
                      {t.currency})
                    </option>
                  ))}
              </select>
            </div>

            <div className="space-y-1.5 text-right">
              <Label className="font-bold text-xs">ملاحظات إضافية</Label>
              <Input
                value={loanForm.notes}
                onChange={(e) => setLoanForm((prev) => ({ ...prev, notes: e.target.value }))}
                placeholder="أدخل مبررات السلفة أو تفاصيل الضامن"
                className="rounded-xl"
              />
            </div>

            {(() => {
              const chosenEmp = employees.find((em) => em.id === loanForm.employee_id);
              const waPhone = normalizeWhatsAppPhone(chosenEmp?.phone);
              return (
                <label className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-bold cursor-pointer">
                  <span className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300">
                    <input
                      type="checkbox"
                      checked={autoSendLoanWhatsApp}
                      onChange={(e) => setAutoSendLoanWhatsApp(e.target.checked)}
                      className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                    />
                    <span>إرسال رسالة واتساب تلقائياً للموظف بسند صرف السلفة</span>
                  </span>
                  <span dir="ltr" className="font-mono text-[11px] text-muted-foreground">
                    {waPhone || "لا يوجد هاتف"}
                  </span>
                </label>
              );
            })()}

            <DialogFooter className="gap-2 pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsAddLoanOpen(false)}
                className="rounded-xl font-bold"
              >
                إلغاء
              </Button>
              <Button
                type="submit"
                disabled={!loanForm.treasury_id}
                className="rounded-xl font-bold"
              >
                اعتماد وصرف السلفة
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* DIALOG 4: PAY SALARY */}
      <Dialog open={isPaySalaryOpen} onOpenChange={setIsPaySalaryOpen}>
        <DialogContent className="max-w-md bg-card border border-border">
          <DialogHeader>
            <DialogTitle className="font-black text-right">صرف رواتب ومستحقات الموظف</DialogTitle>
            <DialogDescription className="text-right">
              حدد الخزينة النقدية لإتمام صرف الراتب وصرف السند المالي المبرم
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handlePaySalarySubmit} className="space-y-4">
            {selectedPayroll && (
              <div className="bg-slate-50 dark:bg-slate-900/40 p-4 rounded-xl text-right space-y-2">
                <div className="text-xs text-muted-foreground font-bold">الموظف المستحق:</div>
                <div className="text-base font-black text-slate-800 dark:text-slate-200">
                  {employees.find((e) => e.id === selectedPayroll.employee_id)?.name}
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-border/40">
                  <div>
                    <span className="text-muted-foreground block">راتب الشهر:</span>
                    <span className="font-bold font-mono">{selectedPayroll.month}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block text-emerald-600">
                      صافي المستحق:
                    </span>
                    <span className="font-black font-mono text-emerald-600">
                      {formatTreasuryCurrency(selectedPayroll.net_salary, selectedPayroll.currency)}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-1.5 text-right">
              <Label className="font-bold text-xs">اختر خزينة الصرف *</Label>
              <select
                value={paySalaryTreasuryId}
                onChange={(e) => setPaySalaryTreasuryId(e.target.value)}
                className="w-full bg-card border border-border text-xs rounded-xl h-10 px-3 font-bold outline-none"
              >
                <option value="">-- اختر خزينة الصرف --</option>
                {(erpState.treasuries || [])
                  .filter(
                    (t) =>
                      !t.deleted &&
                      (t.currency === "MULTI" ||
                        (selectedPayroll && t.currency === selectedPayroll.currency)),
                  )
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.account_code ? `[رقم الحساب: ${t.account_code}] ` : ""}
                      {t.name_ar} (العملة: {t.currency} - المتاح:{" "}
                      {formatTreasuryCurrency(
                        t.balance,
                        t.currency === "MULTI" ? selectedPayroll?.currency : t.currency,
                      )}
                      )
                    </option>
                  ))}
              </select>
            </div>

            {(() => {
              const targetEmp = selectedPayroll
                ? employees.find((em) => em.id === selectedPayroll.employee_id)
                : undefined;
              const waPhone = normalizeWhatsAppPhone(targetEmp?.phone);
              return (
                <label className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-bold cursor-pointer">
                  <span className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300">
                    <input
                      type="checkbox"
                      checked={autoSendSalaryWhatsApp}
                      onChange={(e) => setAutoSendSalaryWhatsApp(e.target.checked)}
                      className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                    />
                    <span>إرسال رسالة واتساب تلقائياً للموظف بسند صرف الراتب</span>
                  </span>
                  <span dir="ltr" className="font-mono text-[11px] text-muted-foreground">
                    {waPhone || "لا يوجد هاتف"}
                  </span>
                </label>
              );
            })()}

            <DialogFooter className="gap-2 pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsPaySalaryOpen(false)}
                className="rounded-xl font-bold"
              >
                إلغاء
              </Button>
              <Button
                type="submit"
                disabled={!paySalaryTreasuryId}
                className="rounded-xl font-bold"
              >
                إتمام الصرف وتسجيل السند
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* DIALOG 5: CONFIRM DELETE EMPLOYEE */}
      <Dialog open={isDeleteEmpOpen} onOpenChange={setIsDeleteEmpOpen}>
        <DialogContent className="max-w-md bg-card border border-border text-right">
          <DialogHeader>
            <DialogTitle className="font-black text-rose-600 flex items-center gap-2">
              <AlertCircle size={20} />
              تأكيد حذف الموظف
            </DialogTitle>
            <DialogDescription className="text-muted-foreground text-xs pt-2">
              هل أنت متأكد من حذف الموظف{" "}
              <strong className="text-slate-900 dark:text-slate-100">{empToDelete?.name}</strong>؟
              لا يمكن التراجع عن هذه العملية بعد التأكيد.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 pt-4">
            <Button
              variant="outline"
              onClick={() => setIsDeleteEmpOpen(false)}
              className="rounded-xl font-bold"
            >
              إلغاء
            </Button>
            <Button
              variant="destructive"
              onClick={handleConfirmDeleteEmployee}
              className="rounded-xl font-bold bg-rose-600 hover:bg-rose-700"
            >
              تأكيد الحذف
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* DIALOG 6: VOUCHER & DOCUMENT PREVIEW / PRINT */}
      <Dialog open={isVoucherOpen} onOpenChange={setIsVoucherOpen}>
        <DialogContent className="max-w-2xl bg-card border border-border text-right max-h-[90vh] overflow-y-auto">
          <DialogHeader className="border-b border-border/60 pb-3">
            <div className="flex items-center justify-between">
              <Badge className="bg-primary/10 text-primary border border-primary/20 text-xs font-bold px-3 py-1">
                Restocash ERP Document
              </Badge>
              <DialogTitle className="font-black text-lg text-slate-900 dark:text-slate-100">
                {voucherData?.title || "سند ومستند مالي إلكتروني"}
              </DialogTitle>
            </div>
            <DialogDescription className="text-xs text-muted-foreground pt-1">
              معاينة السند المحاسبي الرسمي الصادر وإمكانية طباعته أو حفظه برقم قيد مالي موحد
            </DialogDescription>
          </DialogHeader>

          {voucherData && (
            <div className="space-y-4 py-2">
              {/* Top Banner */}
              <div className="bg-slate-50 dark:bg-slate-900/60 p-3.5 rounded-xl border border-border/60 grid grid-cols-2 md:grid-cols-3 gap-2 text-xs">
                <div>
                  <span className="text-muted-foreground block text-[11px]">
                    رقم المستند / القيد:
                  </span>
                  <span className="font-mono font-black text-primary text-sm">
                    {voucherData.documentNo}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[11px]">تاريخ المستند:</span>
                  <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                    {voucherData.date}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[11px]">حالة التوثيق:</span>
                  <span className="font-bold text-emerald-600 flex items-center gap-1 mt-0.5">
                    <CheckCircle2 size={13} /> معتمد ومسجل
                  </span>
                </div>
              </div>

              {/* Employee & Header info if applicable */}
              {voucherData.employeeName && (
                <div className="bg-muted/30 p-3.5 rounded-xl border border-border/50 grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-muted-foreground block">اسم الموظف:</span>
                    <span className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                      {voucherData.employeeName}
                    </span>
                  </div>
                  {voucherData.month && (
                    <div>
                      <span className="text-muted-foreground block">عن شهر:</span>
                      <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                        {voucherData.month}
                      </span>
                    </div>
                  )}
                  {voucherData.treasuryName && (
                    <div>
                      <span className="text-muted-foreground block">خزينة / بنك الصرف:</span>
                      <span className="font-bold text-slate-800 dark:text-slate-200">
                        {voucherData.treasuryName}
                      </span>
                    </div>
                  )}
                  {voucherData.repaymentMonths && (
                    <div>
                      <span className="text-muted-foreground block">مدة السداد:</span>
                      <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                        {voucherData.repaymentMonths} أشهر
                      </span>
                    </div>
                  )}
                  {voucherData.notes && (
                    <div className="col-span-2 border-t border-border/40 pt-2 mt-1">
                      <span className="text-muted-foreground block">ملاحظات ومبررات:</span>
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {voucherData.notes}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Breakdown Table if available */}
              {voucherData.breakdown && (
                <div className="space-y-2">
                  <h4 className="font-bold text-xs text-slate-700 dark:text-slate-300">
                    تفاصيل ومكونات الاستحقاق والخصم:
                  </h4>
                  <div className="border border-border rounded-xl overflow-hidden text-xs">
                    <table className="w-full text-right">
                      <thead className="bg-muted text-muted-foreground font-bold">
                        <tr>
                          <th className="p-2.5 pr-4">بيان العنصر</th>
                          <th className="p-2.5 text-left pl-4">المبلغ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        <tr>
                          <td className="p-2.5 pr-4">الراتب الأساسي المستحق</td>
                          <td className="p-2.5 text-left pl-4 font-mono font-bold">
                            {voucherData.breakdown.basic.toLocaleString()} {voucherData.currency}
                          </td>
                        </tr>
                        {!!voucherData.breakdown.bonuses && (
                          <tr>
                            <td className="p-2.5 pr-4">المكافآت والبدلات</td>
                            <td className="p-2.5 text-left pl-4 font-mono font-bold text-emerald-600">
                              +{voucherData.breakdown.bonuses.toLocaleString()}{" "}
                              {voucherData.currency}
                            </td>
                          </tr>
                        )}
                        {!!voucherData.breakdown.deductions && (
                          <tr>
                            <td className="p-2.5 pr-4">خصومات الحضور والغياب</td>
                            <td className="p-2.5 text-left pl-4 font-mono font-bold text-rose-600">
                              -{voucherData.breakdown.deductions.toLocaleString()}{" "}
                              {voucherData.currency}
                            </td>
                          </tr>
                        )}
                        {!!voucherData.breakdown.loans && (
                          <tr>
                            <td className="p-2.5 pr-4">استقطاع أقساط السلف وقروض الموظفين</td>
                            <td className="p-2.5 text-left pl-4 font-mono font-bold text-rose-600">
                              -{voucherData.breakdown.loans.toLocaleString()} {voucherData.currency}
                            </td>
                          </tr>
                        )}
                        <tr className="bg-emerald-500/10 font-black text-emerald-700 dark:text-emerald-400">
                          <td className="p-2.5 pr-4">صافي المستحق للصرف النقدي</td>
                          <td className="p-2.5 text-left pl-4 font-mono text-sm">
                            {voucherData.breakdown.net.toLocaleString()} {voucherData.currency}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Simple Amount Box if no breakdown */}
              {voucherData.amount && !voucherData.breakdown && (
                <div className="bg-emerald-500/10 border border-emerald-500/20 p-4 rounded-xl flex items-center justify-between">
                  <span className="font-bold text-xs text-emerald-700 dark:text-emerald-400">
                    إجمالي قيمة السند / المبلغ المصروف:
                  </span>
                  <span className="font-mono font-black text-lg text-emerald-700 dark:text-emerald-400">
                    {voucherData.amount.toLocaleString()} {voucherData.currency}
                  </span>
                </div>
              )}

              {/* Journal Entries Table */}
              {voucherData.journalEntries && voucherData.journalEntries.length > 0 && (
                <div className="space-y-2 pt-1">
                  <h4 className="font-bold text-xs text-slate-700 dark:text-slate-300 flex items-center gap-1">
                    <Briefcase size={14} className="text-primary" />
                    القيد المحاسبي التلقائي المترتب على الحركة (GL Journal):
                  </h4>
                  <div className="border border-border rounded-xl overflow-hidden text-xs">
                    <table className="w-full text-right">
                      <thead className="bg-muted text-muted-foreground font-bold">
                        <tr>
                          <th className="p-2 pr-3">الكود</th>
                          <th className="p-2">اسم الحساب</th>
                          <th className="p-2 text-left">مدين (+)</th>
                          <th className="p-2 text-left">دائن (-)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60 font-mono">
                        {voucherData.journalEntries
                          .flatMap((je: any) => je.lines || [])
                          .map((line: any, idx: number) => (
                            <tr key={idx} className="hover:bg-muted/20">
                              <td className="p-2 pr-3 font-bold text-slate-500">
                                {line.account_code}
                              </td>
                              <td className="p-2 font-sans font-bold text-slate-800 dark:text-slate-200">
                                {line.account_name || "حساب محاسبي"}
                              </td>
                              <td className="p-2 text-left font-bold text-emerald-600">
                                {line.debit > 0
                                  ? `${line.debit.toLocaleString()} ${line.currency || voucherData.currency}`
                                  : "-"}
                              </td>
                              <td className="p-2 text-left font-bold text-rose-600">
                                {line.credit > 0
                                  ? `${line.credit.toLocaleString()} ${line.currency || voucherData.currency}`
                                  : "-"}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          <DialogFooter className="gap-2 pt-4 border-t border-border/60">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsVoucherOpen(false)}
              className="rounded-xl font-bold text-xs"
            >
              إلغاء وإغلاق
            </Button>
            <Button
              type="button"
              onClick={() => handlePrintVoucher(voucherData)}
              className="rounded-xl font-bold text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-2 py-5"
            >
              <Printer size={16} />
              طباعة وتصدير المستند الرسمي (Print Document)
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* DIALOG 7: AUTOMATIC PAYROLL DISBURSEMENT PREVIEW, APPROVAL & GM PRINTOUT */}
      <Dialog open={isDisbursementPreviewOpen} onOpenChange={setIsDisbursementPreviewOpen}>
        <DialogContent className="max-w-4xl bg-card border border-border text-right max-h-[92vh] overflow-y-auto">
          <DialogHeader className="border-b border-border/60 pb-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <Badge className="bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 text-xs font-black px-3 py-1">
                توليد ومعاينة قيود صرف المرتبات أوتوماتيكياً
              </Badge>
              <DialogTitle className="font-black text-lg text-slate-900 dark:text-slate-100">
                معاينة واعتماد قيود وكشف صرف المرتبات — شهر ({payrollMonth})
              </DialogTitle>
            </div>
            <DialogDescription className="text-xs text-muted-foreground pt-1">
              يمكنك مراجعة ومعاينة القيود المحاسبية التلقائية وكشف المرتبات قبل اعتمادها، وطباعتها
              للسيد المدير العام في صيغة (كشف للمرتبات) أو (صيغة قيود محاسبية) للاعتماد.
            </DialogDescription>
          </DialogHeader>

          {disbursementPreviewData && (
            <div className="space-y-4 py-2">
              {/* Top Configuration Bar: Treasury Selector + Format Toggle */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-muted/40 p-3.5 rounded-2xl border border-border/60">
                <div className="space-y-1 text-right">
                  <Label className="font-black text-xs">
                    اختر خزينة / بنك صرف المرتبات (حساب الدائن):
                  </Label>
                  <select
                    value={disbursementTreasuryId}
                    onChange={(e) => setDisbursementTreasuryId(e.target.value)}
                    className="w-full bg-card border border-border text-xs rounded-xl h-10 px-3 font-bold outline-none"
                  >
                    {(erpState.treasuries || [])
                      .filter((t) => !t.deleted)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.account_code ? `[${t.account_code}] ` : ""}
                          {t.name_ar} — العملة: {t.currency} (الرصيد:{" "}
                          {formatTreasuryCurrency(t.balance, t.currency)})
                        </option>
                      ))}
                  </select>
                </div>

                <div className="space-y-1 text-right">
                  <Label className="font-black text-xs">صيغة العرض والمعاينة قبل الاعتماد:</Label>
                  <div className="grid grid-cols-2 gap-2 p-1 bg-card border border-border rounded-xl h-10">
                    <button
                      type="button"
                      onClick={() => setDisbursementViewMode("journal")}
                      className={`rounded-lg text-xs font-black transition cursor-pointer ${
                        disbursementViewMode === "journal"
                          ? "bg-primary text-primary-foreground shadow-2xs"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      📘 صيغة قيود صرف المرتبات
                    </button>
                    <button
                      type="button"
                      onClick={() => setDisbursementViewMode("sheet")}
                      className={`rounded-lg text-xs font-black transition cursor-pointer ${
                        disbursementViewMode === "sheet"
                          ? "bg-primary text-primary-foreground shadow-2xs"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      📊 صيغة كشف للمرتبات
                    </button>
                  </div>
                </div>
              </div>

              {/* Preview Body: Journal Format vs Payroll Sheet Format */}
              {disbursementViewMode === "journal" ? (
                <div className="space-y-4">
                  {Object.values(disbursementPreviewData.groupsByCurrency || {}).map((group) => {
                    const totalDebit = group.journalLines.reduce(
                      (s, l) => s + Number(l.debit || 0),
                      0,
                    );
                    const totalCredit = group.journalLines.reduce(
                      (s, l) => s + Number(l.credit || 0),
                      0,
                    );
                    return (
                      <div
                        key={group.currency}
                        className="border border-border rounded-2xl overflow-hidden"
                      >
                        <div className="bg-muted/70 px-4 py-2.5 flex items-center justify-between text-xs font-black border-b border-border">
                          <span>
                            قيد صرف المرتبات التلقائي بعملة ({group.currency}) — خزينة الصرف:{" "}
                            {disbursementPreviewData.treasuryAccName}
                          </span>
                          <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-0">
                            قيد مزدوج متزن (المدين = الدائن)
                          </Badge>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs text-right">
                            <thead className="bg-muted/40 text-muted-foreground font-bold border-b border-border">
                              <tr>
                                <th className="p-2.5 pr-4">كود الحساب</th>
                                <th className="p-2.5">اسم الحساب المحاسبي</th>
                                <th className="p-2.5">البيان والتفاصيل</th>
                                <th className="p-2.5 text-left">مدين (Debit)</th>
                                <th className="p-2.5 text-left pl-4">دائن (Credit)</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border/60 font-mono">
                              {group.journalLines.map((line, idx) => (
                                <tr key={idx} className="hover:bg-muted/20">
                                  <td className="p-2.5 pr-4 font-bold text-slate-500">
                                    {line.account_code}
                                  </td>
                                  <td className="p-2.5 font-sans font-bold text-foreground">
                                    {line.account_name}
                                  </td>
                                  <td className="p-2.5 font-sans text-muted-foreground">
                                    {line.description}
                                  </td>
                                  <td className="p-2.5 text-left font-black text-emerald-600">
                                    {line.debit > 0
                                      ? `${line.debit.toLocaleString()} ${line.currency}`
                                      : "-"}
                                  </td>
                                  <td className="p-2.5 text-left pl-4 font-black text-rose-600">
                                    {line.credit > 0
                                      ? `${line.credit.toLocaleString()} ${line.currency}`
                                      : "-"}
                                  </td>
                                </tr>
                              ))}
                              <tr className="bg-primary/5 font-black text-sm">
                                <td colSpan={3} className="p-2.5 pr-4 font-sans text-primary">
                                  إجمالي القيد المحاسبي ({group.currency})
                                </td>
                                <td className="p-2.5 text-left text-emerald-700 dark:text-emerald-400">
                                  {totalDebit.toLocaleString()} {group.currency}
                                </td>
                                <td className="p-2.5 text-left pl-4 text-rose-700 dark:text-rose-400">
                                  {totalCredit.toLocaleString()} {group.currency}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-4">
                  {Object.values(disbursementPreviewData.groupsByCurrency || {}).map((group) => (
                    <div
                      key={group.currency}
                      className="border border-border rounded-2xl overflow-hidden"
                    >
                      <div className="bg-muted/70 px-4 py-2.5 flex items-center justify-between text-xs font-black border-b border-border">
                        <span>
                          كشف مرتبات الموظفين التفصيلي ({group.currency}) — عدد الموظفين:{" "}
                          {group.records.length}
                        </span>
                        <span className="font-mono text-emerald-600">
                          إجمالي الصافي: {group.totalNet.toLocaleString()} {group.currency}
                        </span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-right">
                          <thead className="bg-muted/40 text-muted-foreground font-bold border-b border-border">
                            <tr>
                              <th className="p-2.5 pr-4">م</th>
                              <th className="p-2.5">الرقم الوظيفي</th>
                              <th className="p-2.5">اسم الموظف</th>
                              <th className="p-2.5">الوظيفة / القسم</th>
                              <th className="p-2.5">الأساسي</th>
                              <th className="p-2.5 text-rose-600">الخصومات</th>
                              <th className="p-2.5 text-amber-600">قسط السلفة</th>
                              <th className="p-2.5 text-emerald-600">صافي الراتب</th>
                              <th className="p-2.5 pl-4">الحالة</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/60">
                            {group.records.map(({ payroll, employee }, idx) => (
                              <tr key={payroll.id} className="hover:bg-muted/20">
                                <td className="p-2.5 pr-4 font-mono">{idx + 1}</td>
                                <td className="p-2.5 font-mono font-black text-primary">
                                  #{employee?.employee_code || "-"}
                                </td>
                                <td className="p-2.5 font-black">{employee?.name || "موظف"}</td>
                                <td className="p-2.5 text-muted-foreground">
                                  {employee?.job_title} ({employee?.department})
                                </td>
                                <td className="p-2.5 font-mono font-bold">
                                  {Number(payroll.basic_salary || 0).toLocaleString()}{" "}
                                  {group.currency}
                                </td>
                                <td className="p-2.5 font-mono font-bold text-rose-600">
                                  -{Number(payroll.deductions || 0).toLocaleString()}{" "}
                                  {group.currency}
                                </td>
                                <td className="p-2.5 font-mono font-bold text-amber-600">
                                  -{Number(payroll.loan_deduction || 0).toLocaleString()}{" "}
                                  {group.currency}
                                </td>
                                <td className="p-2.5 font-mono font-black text-emerald-600">
                                  {Number(payroll.net_salary || 0).toLocaleString()}{" "}
                                  {group.currency}
                                </td>
                                <td className="p-2.5 pl-4">
                                  {payroll.status === "paid" ? "تم الصرف ✅" : "جاهز للصرف"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <DialogFooter className="flex flex-wrap items-center justify-between gap-2 pt-4 border-t border-border/60">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => handlePrintGeneralManagerApproval("sheet")}
                className="rounded-xl font-black text-xs gap-1.5 border-sky-500/40 text-sky-700 dark:text-sky-300"
              >
                <Printer size={15} />
                طباعة للمدير العام (صيغة كشف للمرتبات)
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => handlePrintGeneralManagerApproval("journal")}
                className="rounded-xl font-black text-xs gap-1.5 border-purple-500/40 text-purple-700 dark:text-purple-300"
              >
                <Printer size={15} />
                طباعة للمدير العام (صيغة قيود صرف)
              </Button>
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsDisbursementPreviewOpen(false)}
                className="rounded-xl font-bold text-xs"
              >
                إغلاق
              </Button>
              <Button
                type="button"
                onClick={handleApproveAndPostDisbursement}
                className="rounded-xl font-black text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-2 px-5"
              >
                <CheckCircle2 size={16} />
                اعتماد وترحيل قيود صرف المرتبات الآن
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* DIALOG 8: CUTTABLE RECTANGULAR SALARY RECEIPTS FOR ALL EMPLOYEES */}
      <Dialog open={isCuttableSlipsOpen} onOpenChange={setIsCuttableSlipsOpen}>
        <DialogContent className="max-w-4xl bg-card border border-border text-right max-h-[92vh] overflow-y-auto">
          <DialogHeader className="border-b border-border/60 pb-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-xs font-black px-3 py-1">
                توفير الورق • مقاس موحد قابل للتقطيع ✂️
              </Badge>
              <DialogTitle className="font-black text-lg text-slate-900 dark:text-slate-100">
                معاينة وطباعة إيصالات تسليم المرتبات المستطيلة — شهر ({payrollMonth})
              </DialogTitle>
            </div>
            <DialogDescription className="text-xs text-muted-foreground pt-1">
              مستطيلات موحدة المقاس (تحتوي على الاسم، المبلغ الصافي، وتوقيع المستلم) مصممة لتقطيعها
              إلى إيصالات صغيرة تسلم لكل عامل عند قبض الراتب، مع التوزيع التلقائي على عدة صفحات.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 py-3">
            {cuttableSalarySlipsList.map((slip) => (
              <div
                key={slip.empId}
                className="relative border-2 border-dashed border-slate-400 dark:border-slate-600 rounded-xl p-3.5 bg-white dark:bg-slate-900 flex flex-col justify-between gap-2.5 shadow-2xs"
              >
                <span className="absolute -top-2.5 right-3 bg-card px-2 text-[10px] font-black text-slate-500 flex items-center gap-1">
                  <Scissors size={11} /> إيصال راتب #{slip.seq} • الرقم الوظيفي: #
                  {slip.employeeCode}
                </span>

                <div className="flex items-center justify-between text-[11px] text-muted-foreground border-b border-border/60 pb-1.5">
                  <span className="font-bold">مسير شهر: {slip.month}</span>
                  <span>القسم: {slip.department}</span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-muted-foreground">
                    اسم العامل (#{slip.employeeCode}):
                  </span>
                  <div className="text-right">
                    <span className="text-sm font-black text-foreground">{slip.name}</span>
                    <span className="text-[10px] font-bold text-primary mr-1">
                      ({slip.jobTitle})
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between bg-emerald-500/10 border border-emerald-500/25 rounded-lg px-3 py-2">
                  <div>
                    <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300 block">
                      المبلغ الصافي المستلم:
                    </span>
                    <span className="text-[10px] text-muted-foreground font-mono">
                      أساسي: {slip.basic.toLocaleString()} | خصم: {slip.deductions.toLocaleString()}{" "}
                      | سلفة: {slip.loanDed.toLocaleString()}
                    </span>
                  </div>
                  <span className="font-mono font-black text-base text-emerald-700 dark:text-emerald-400">
                    {slip.net.toLocaleString()} {slip.currency}
                  </span>
                </div>

                <div className="pt-1 border-t border-border/50 flex items-center justify-between text-xs font-black text-slate-700 dark:text-slate-300">
                  <span>توقيع المستلم بالاستلام:</span>
                  <span className="text-slate-400 font-normal">
                    ....................................
                  </span>
                </div>
              </div>
            ))}
          </div>

          <DialogFooter className="gap-2 pt-4 border-t border-border/60">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsCuttableSlipsOpen(false)}
              className="rounded-xl font-bold text-xs"
            >
              إغلاق
            </Button>
            <Button
              type="button"
              onClick={handlePrintCuttableSalaryReceipts}
              className="rounded-xl font-black text-xs bg-amber-600 hover:bg-amber-700 text-white gap-2 px-5"
            >
              <Printer size={16} />
              طباعة جميع الإيصالات المستطيلة للتقطيع ({cuttableSalarySlipsList.length} إيصال)
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <BulkHrAiModal
        open={isBulkHrAiOpen}
        onOpenChange={setIsBulkHrAiOpen}
        onSaved={() => setErpState(erpStore.getState())}
        toast={toast}
      />
    </div>
  );
}
