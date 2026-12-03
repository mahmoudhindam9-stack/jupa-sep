import type { UserPermission } from "./erpTypes";

export type PermissionSection = "main" | "definitions" | "operations" | "reports" | "actions";

export interface PermissionCatalogItem {
  key: keyof UserPermission & string;
  name: string;
  kind: "main" | "page" | "action";
  section: PermissionSection;
  isSuperAdminOnly?: boolean;
  aliases?: string[];
}

export interface PermissionCatalogCategory {
  id: string;
  title: string;
  shortTitle: string;
  mainPageKey: keyof UserPermission & string;
  headerGradient: string;
  routeTo: string;
  permissions: PermissionCatalogItem[];
}

export const PERMISSION_SECTION_META: Record<
  Exclude<PermissionSection, "main">,
  { labelAr: string; badgeClass: string }
> = {
  definitions: {
    labelAr: "التعريفات",
    badgeClass: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/25",
  },
  operations: {
    labelAr: "العمليات",
    badgeClass: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25",
  },
  reports: {
    labelAr: "التقارير",
    badgeClass: "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25",
  },
  actions: {
    labelAr: "الصلاحيات والإجراءات التشغيلية",
    badgeClass: "bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/25",
  },
};

export const PERMISSION_CATEGORIES: PermissionCatalogCategory[] = [
  {
    id: "restaurant",
    title: "1. إدارة المطعم",
    shortTitle: "إدارة المطعم",
    mainPageKey: "page_restaurant",
    headerGradient: "from-orange-500/10 to-amber-500/5",
    routeTo: "/admin/restaurant",
    permissions: [
      {
        key: "page_restaurant",
        name: "دخول قسم إدارة المطعم بالكامل",
        kind: "main",
        section: "main",
        aliases: ["إدارة المطعم"],
      },
      // التعريفات
      {
        key: "page_restaurant_menu",
        name: "إدارة المنيو والأصناف",
        kind: "page",
        section: "definitions",
        aliases: ["قائمة الطعام والأصناف", "قائمة الطعام والمنيو"],
      },
      {
        key: "page_restaurant_tables",
        name: "إدارة الطاولات والباركود QR",
        kind: "page",
        section: "definitions",
        aliases: ["إدارة الطاولات والصالات", "إدارة الصالة والطاولات"],
      },
      {
        key: "page_restaurant_inventory",
        name: "مستودع وخامات المطعم",
        kind: "page",
        section: "definitions",
        aliases: ["الريسبي ومكونات الأصناف"],
      },
      // العمليات
      {
        key: "restaurant_open_shift",
        name: "فتح وردية جديدة (المطعم)",
        kind: "page",
        section: "operations",
        aliases: ["ورديات المطعم والكاشير"],
      },
      {
        key: "restaurant_open_shifts_box",
        name: "مربع الورديات المفتوحة ودخول الوردية (المطعم)",
        kind: "page",
        section: "operations",
        aliases: [
          "الورديات المفتوحة (المطعم)",
          "مربع الورديات المفتوحة (المطعم)",
          "دخول الوردية (المطعم)",
        ],
      },
      {
        key: "pos",
        name: "معاينة صفحة الكاشير (POS)",
        kind: "page",
        section: "operations",
        aliases: ["نقطة البيع (POS) الكاشير", "شاشة الكاشير (POS)", "نقطة البيع"],
      },
      {
        key: "captain",
        name: "شاشة طلبات العملاء (Captain)",
        kind: "page",
        section: "operations",
        aliases: ["الكابتن أوردر", "شاشة الكابتن أوردر للطاولات"],
      },
      {
        key: "kitchen",
        name: "شاشة المطبخ والفرن",
        kind: "page",
        section: "operations",
        aliases: ["شاشة المطبخ والفرن الذكية", "شاشة المطبخ (KDS)"],
      },
      {
        key: "orders",
        name: "إدارة الطلبات والفواتير",
        kind: "page",
        section: "operations",
        aliases: ["متابعة الطلبات والفواتير", "سجل الطلبات والفواتير"],
      },
      {
        key: "page_restaurant_cashier_treasury",
        name: "شاشة الكاشير والخزينة (المطعم)",
        kind: "page",
        section: "operations",
        aliases: ["الكاشير والخزينة", "تسليم وإغلاق وردية الكاشير"],
      },
      {
        key: "delivery",
        name: "طلبات التوصيل (الديليفري)",
        kind: "page",
        section: "operations",
      },
      {
        key: "page_restaurant_vouchers",
        name: "سندات إيراد ومصروف المطعم",
        kind: "page",
        section: "operations",
      },
      // التقارير
      {
        key: "page_restaurant_rep_shifts",
        name: "سجل وتقارير ورديات المطعم",
        kind: "page",
        section: "reports",
      },
      {
        key: "page_restaurant_quality",
        name: "تقارير الرقابة والجودة",
        kind: "page",
        section: "reports",
      },
      {
        key: "page_restaurant_shift_audit",
        name: "سجل تدقيق الورديات (المطعم)",
        kind: "page",
        section: "reports",
      },
      {
        key: "reports_view_sales",
        name: "تقارير مبيعات المطعم التفصيلية",
        kind: "page",
        section: "reports",
        aliases: ["تقرير مبيعات المطعم التفصيلي", "تقرير الأصناف الأكثر مبيعاً", "ملخص المبيعات اليومي"],
      },
      // الإجراءات التشغيلية
      {
        key: "pos_apply_discounts",
        name: "تطبيق خصومات في نقطة البيع",
        kind: "action",
        section: "actions",
      },
      {
        key: "pos_void_items",
        name: "إلغاء أصناف أو فواتير من الكاشير",
        kind: "action",
        section: "actions",
      },
      {
        key: "restaurant_returns",
        name: "مرتجعات وإلغاء فواتير المطعم",
        kind: "action",
        section: "actions",
      },
      {
        key: "orders_create_custom",
        name: "إنشاء طلبات مخصصة",
        kind: "action",
        section: "actions",
      },
      {
        key: "orders_cancel_modify",
        name: "تعديل وإلغاء الطلبات",
        kind: "action",
        section: "actions",
      },
      {
        key: "orders_generate_qr",
        name: "توليد باركود QR للطاولات",
        kind: "action",
        section: "actions",
      },
      {
        key: "captain_transfer_tables",
        name: "نقل وتغيير الطاولات",
        kind: "action",
        section: "actions",
      },
      {
        key: "kitchen_change_status",
        name: "تغيير حالة تجهيز الطلبات بالمطبخ",
        kind: "action",
        section: "actions",
      },
      {
        key: "delivery_update_status",
        name: "تحديث حالة طلبات التوصيل",
        kind: "action",
        section: "actions",
      },
    ],
  },
  {
    id: "mall",
    title: "2. إدارة المول",
    shortTitle: "إدارة المول",
    mainPageKey: "page_mall",
    headerGradient: "from-violet-500/10 to-indigo-500/5",
    routeTo: "/admin/mall",
    permissions: [
      {
        key: "page_mall",
        name: "دخول قسم إدارة المول بالكامل",
        kind: "main",
        section: "main",
        aliases: ["إدارة المول"],
      },
      // التعريفات
      {
        key: "page_mall_shops",
        name: "دليل المحلات والوحدات التجارية",
        kind: "page",
        section: "definitions",
        aliases: ["دليل المحلات والوحدات", "سجل المستأجرين"],
      },
      {
        key: "page_mall_edit_shops",
        name: "تعديل بيانات المحلات والحقول المخصصة",
        kind: "page",
        section: "definitions",
      },
      // العمليات
      {
        key: "page_mall_contracts",
        name: "عقود الإيجار السارية والوحدات المشغولة",
        kind: "page",
        section: "operations",
        aliases: ["عقود الإيجار النشطة"],
      },
      {
        key: "page_mall_new_contract",
        name: "عمل عقد إيجار جديد أو تجديد عقد",
        kind: "page",
        section: "operations",
      },
      {
        key: "page_mall_terminate_contract",
        name: "فسخ تعاقد وإخلاء وحدة",
        kind: "page",
        section: "operations",
      },
      {
        key: "page_mall_archive",
        name: "أرشيف العقود المفسوخة",
        kind: "page",
        section: "operations",
      },
      {
        key: "page_mall_payments",
        name: "تحصيل الإيجارات والدفعات",
        kind: "page",
        section: "operations",
        aliases: ["تحصيل الإيجارات والمرافق", "قراءات العدادات والمرافق", "متابعة المتأخرات والمديونيات"],
      },
      {
        key: "page_mall_expenses",
        name: "مصروفات وتشغيل المول",
        kind: "page",
        section: "operations",
      },
      {
        key: "page_mall_vouchers",
        name: "سندات المول المالية",
        kind: "page",
        section: "operations",
      },
      // التقارير
      {
        key: "page_mall_reports",
        name: "تقرير حالة المول ونسب الإشغال والعقود",
        kind: "page",
        section: "reports",
        aliases: [
          "تقرير إيرادات وتحصيلات المول",
          "تقرير المتأخرات والمديونيات",
          "تقرير نسب الإشغال والوحدات",
        ],
      },
      // الإجراءات
      {
        key: "mall_manage_shops",
        name: "إضافة وتعديل وحدات ومحلات المول",
        kind: "action",
        section: "actions",
      },
      {
        key: "mall_garden_finance",
        name: "اعتماد مالية المول والحديقة",
        kind: "action",
        section: "actions",
      },
    ],
  },
  {
    id: "park",
    title: "3. إدارة الحديقة",
    shortTitle: "إدارة الحديقة",
    mainPageKey: "page_park",
    headerGradient: "from-emerald-500/10 to-teal-500/5",
    routeTo: "/admin/park",
    permissions: [
      {
        key: "page_park",
        name: "دخول قسم إدارة الحديقة بالكامل",
        kind: "main",
        section: "main",
        aliases: ["إدارة الحديقة"],
      },
      // التعريفات
      {
        key: "page_park_prices",
        name: "أسعار وتصنيفات التذاكر",
        kind: "page",
        section: "definitions",
        aliases: ["فئات وأسعار التذاكر", "تعريف الألعاب والأنشطة"],
      },
      {
        key: "page_park_customers",
        name: "دليل عملاء الحديقة",
        kind: "page",
        section: "definitions",
        aliases: ["سجل عملاء الحديقة"],
      },
      {
        key: "page_park_treasury",
        name: "إعدادات الخزائن التشغيلية للحديقة",
        kind: "page",
        section: "definitions",
        aliases: ["إعدادات الخزائن التشغيلية", "ربط خزينة وحسابات الحديقة"],
      },
      // العمليات
      {
        key: "park_open_shift",
        name: "فتح وردية جديدة (الحديقة)",
        kind: "page",
        section: "operations",
      },
      {
        key: "park_open_shifts_box",
        name: "مربع الورديات المفتوحة ودخول الوردية (الحديقة)",
        kind: "page",
        section: "operations",
        aliases: [
          "الورديات المفتوحة (الحديقة)",
          "مربع الورديات المفتوحة (الحديقة)",
          "دخول الوردية (الحديقة)",
        ],
      },
      {
        key: "page_park_pos",
        name: "معاينة صفحة الكاشير ونقطة بيع التذاكر",
        kind: "page",
        section: "operations",
        aliases: ["نقطة بيع التذاكر والورديات"],
      },
      {
        key: "page_park_cashier_treasury",
        name: "شاشة الكاشير والخزينة (الحديقة)",
        kind: "page",
        section: "operations",
      },
      {
        key: "page_park_vouchers",
        name: "سندات الحديقة المالية",
        kind: "page",
        section: "operations",
      },
      // التقارير
      {
        key: "park_reports",
        name: "تقارير الورديات (الحديقة)",
        kind: "page",
        section: "reports",
        aliases: ["تقارير الورديات", "تقارير ورديات الحديقة", "تقرير أداء الألعاب"],
      },
      {
        key: "page_park_tickets_log",
        name: "سجل تذاكر الدخول والمبيعات",
        kind: "page",
        section: "reports",
      },
      // الإجراءات
      {
        key: "manage_park_shifts",
        name: "إدارة وإغلاق ورديات الحديقة",
        kind: "action",
        section: "actions",
      },
      {
        key: "delete_park_shifts",
        name: "حذف ورديات الحديقة",
        kind: "action",
        section: "actions",
      },
      {
        key: "park_returns",
        name: "مرتجعات وإلغاء تذاكر الحديقة",
        kind: "action",
        section: "actions",
      },
    ],
  },
  {
    id: "finance",
    title: "4. الإدارة المالية",
    shortTitle: "الإدارة المالية",
    mainPageKey: "page_finance",
    headerGradient: "from-sky-500/10 to-blue-500/5",
    routeTo: "/admin/ledger",
    permissions: [
      {
        key: "page_finance",
        name: "دخول قسم الإدارة المالية بالكامل",
        kind: "main",
        section: "main",
        aliases: ["الإدارة المالية"],
      },
      // التعريفات
      {
        key: "page_finance_accounts",
        name: "دليل وشجرة الحسابات",
        kind: "page",
        section: "definitions",
        aliases: ["شجرة ودليل الحسابات"],
      },
      {
        key: "page_finance_suppliers",
        name: "الموردون",
        kind: "page",
        section: "definitions",
        aliases: ["دليل الموردين"],
      },
      {
        key: "page_finance_customers",
        name: "العملاء",
        kind: "page",
        section: "definitions",
        aliases: ["دليل العملاء"],
      },
      {
        key: "page_finance_treasury",
        name: "الخزائن والبنوك",
        kind: "page",
        section: "definitions",
        aliases: ["تعريف الخزائن والبنوك", "إدارة الخزائن والحسابات"],
      },
      {
        key: "page_finance_receipts",
        name: "تصميم وإدارة الإيصالات والسندات",
        kind: "page",
        section: "definitions",
      },
      // العمليات
      {
        key: "page_finance_vouchers",
        name: "إصدار سند مالي (قبض / صرف)",
        kind: "page",
        section: "operations",
        aliases: ["إصدار سند مالي", "إصدار سند مالي جديد", "تفقد وسجل سندات القبض والصرف"],
      },
      {
        key: "page_finance_journal",
        name: "إنشاء قيد يومية",
        kind: "page",
        section: "operations",
        aliases: ["قيود اليومية المحاسبية", "إضافة قيد يومية جديد"],
      },
      {
        key: "treasury_transfer_reconcile",
        name: "التحويل النقدي بين الخزائن والبنوك",
        kind: "page",
        section: "operations",
        aliases: ["التحويل بين الخزائن"],
      },
      // التقارير (جميع الـ 11 تقريراً مالياً)
      {
        key: "page_finance_rep_voucher_register",
        name: "سجل السندات (القبض والصرف)",
        kind: "page",
        section: "reports",
      },
      {
        key: "page_finance_rep_journal_register",
        name: "سجل قيود اليومية",
        kind: "page",
        section: "reports",
      },
      {
        key: "page_finance_ledger",
        name: "دفتر الأستاذ العام",
        kind: "page",
        section: "reports",
      },
      {
        key: "page_finance_rep_account_statements",
        name: "كشوف الحسابات",
        kind: "page",
        section: "reports",
      },
      {
        key: "page_finance_trial",
        name: "ميزان المراجعة",
        kind: "page",
        section: "reports",
      },
      {
        key: "page_finance_statements",
        name: "قائمة الدخل (الأرباح والخسائر)",
        kind: "page",
        section: "reports",
      },
      {
        key: "page_finance_position",
        name: "الميزانية العمومية",
        kind: "page",
        section: "reports",
      },
      {
        key: "page_finance_rep_treasury_movements",
        name: "حركة الخزائن والبنوك",
        kind: "page",
        section: "reports",
        aliases: ["تقرير أرصدة وحركة الخزائن"],
      },
      {
        key: "page_finance_rep_party_statements",
        name: "كشوف حسابات الموردين والعملاء",
        kind: "page",
        section: "reports",
      },
      {
        key: "page_finance_rep_analytical",
        name: "التقارير التحليلية",
        kind: "page",
        section: "reports",
      },
      {
        key: "page_finance_rep_multi_account",
        name: "مقارنة الحسابات (حسابين أو أكثر)",
        kind: "page",
        section: "reports",
        aliases: ["مقارنة الحسابات"],
      },
      // الإجراءات المحاسبية
      {
        key: "acc_create_account",
        name: "إضافة حسابات جديدة في الدليل المحاسبي",
        kind: "action",
        section: "actions",
      },
      {
        key: "acc_edit_account",
        name: "تعديل الحسابات في الدليل المحاسبي",
        kind: "action",
        section: "actions",
      },
      {
        key: "acc_delete_account",
        name: "حذف حسابات من الدليل المحاسبي",
        kind: "action",
        section: "actions",
      },
      {
        key: "accounting_post_journal",
        name: "ترحيل وتعديل قيود اليومية",
        kind: "action",
        section: "actions",
      },
      {
        key: "accounting_lock_period",
        name: "قفل الفترات والسنة المالية",
        kind: "action",
        section: "actions",
      },
      {
        key: "journal_approval",
        name: "اعتماد قيود اليومية",
        kind: "action",
        section: "actions",
      },
      {
        key: "expense_approval",
        name: "اعتماد سندات الصرف والمصروفات",
        kind: "action",
        section: "actions",
      },
      {
        key: "revenue_approval",
        name: "اعتماد سندات القبض والإيرادات",
        kind: "action",
        section: "actions",
      },
      {
        key: "treasury_open_close",
        name: "فتح وإغلاق ومراجعة الخزائن",
        kind: "action",
        section: "actions",
      },
      {
        key: "cost_centers",
        name: "إدارة مراكز التكلفة",
        kind: "action",
        section: "actions",
      },
    ],
  },
  {
    id: "hr",
    title: "5. الموارد البشرية والمستخدمين",
    shortTitle: "الموارد البشرية والمستخدمين",
    mainPageKey: "page_hr",
    headerGradient: "from-indigo-500/10 to-purple-500/5",
    routeTo: "/admin/hr",
    permissions: [
      {
        key: "page_hr",
        name: "دخول قسم الموارد البشرية والمستخدمين بالكامل",
        kind: "main",
        section: "main",
        aliases: ["الموارد البشرية والمستخدمين", "الموارد البشرية"],
      },
      // التعريفات
      {
        key: "page_hr_employees",
        name: "دليل الكادر الوظيفي والموظفين",
        kind: "page",
        section: "definitions",
        aliases: ["سجل وبيانات الموظفين"],
      },
      {
        key: "users_roles",
        name: "حسابات المستخدمين",
        kind: "page",
        section: "definitions",
        aliases: ["حسابات المستخدمين والصلاحيات", "المستخدمين والصلاحيات"],
      },
      {
        key: "page_hr_permissions",
        name: "الصلاحيات",
        kind: "page",
        section: "definitions",
        aliases: ["إدارة الصلاحيات", "تخصيص الصلاحيات"],
      },
      // العمليات
      {
        key: "page_hr_attendance",
        name: "تسجيل الحضور والانصراف اليومي",
        kind: "page",
        section: "operations",
        aliases: ["تسجيل الحضور والانصراف"],
      },
      {
        key: "page_hr_payroll",
        name: "مسيرات الأجور والرواتب الشهرية",
        kind: "page",
        section: "operations",
        aliases: ["مسير الرواتب والأجور"],
      },
      {
        key: "page_hr_loans",
        name: "القروض والسلف المالية",
        kind: "page",
        section: "operations",
        aliases: ["السلف والخصومات"],
      },
      // التقارير
      {
        key: "page_hr_rep_payroll",
        name: "تقرير وكشف مسيرات الرواتب الشهرية",
        kind: "page",
        section: "reports",
        aliases: ["تقرير مسير الرواتب"],
      },
      {
        key: "page_hr_rep_attendance",
        name: "تقرير انضباط الحضور والدوام",
        kind: "page",
        section: "reports",
        aliases: ["تقرير الحضور والغياب"],
      },
      {
        key: "page_hr_rep_loans",
        name: "كشف أرصدة القروض والسلف الجارية",
        kind: "page",
        section: "reports",
        aliases: ["تقرير السلف والخصومات"],
      },
      // الإجراءات
      {
        key: "system_manage_users",
        name: "إضافة وتعديل وحذف حسابات المستخدمين",
        kind: "action",
        section: "actions",
        aliases: ["إضافة مستخدم جديد"],
      },
      {
        key: "hr_manage_payroll_loans",
        name: "اعتماد وصرف الرواتب والسلف",
        kind: "action",
        section: "actions",
      },
      {
        key: "hr_view_attendance",
        name: "تعديل ومراجعة سجلات الحضور",
        kind: "action",
        section: "actions",
      },
      {
        key: "messenger_broadcast",
        name: "إرسال التعميمات والإشعارات للموظفين",
        kind: "action",
        section: "actions",
      },
    ],
  },
  {
    id: "inventory",
    title: "6. المخزون والمستودعات",
    shortTitle: "المخزون والمستودعات",
    mainPageKey: "page_inventory",
    headerGradient: "from-amber-500/10 to-yellow-500/5",
    routeTo: "/admin/inventory",
    permissions: [
      {
        key: "page_inventory",
        name: "دخول قسم المخزون والمستودعات بالكامل",
        kind: "main",
        section: "main",
        aliases: ["إدارة المخزون والمستودعات", "المخزون والمستودعات"],
      },
      // التعريفات
      {
        key: "page_inventory_items",
        name: "الأصناف المخزنية والباركود",
        kind: "page",
        section: "definitions",
        aliases: ["دليل الأصناف والمواد الخام"],
      },
      {
        key: "page_inventory_warehouses",
        name: "إدارة المخازن والفروع",
        kind: "page",
        section: "definitions",
        aliases: ["تعريف المستودعات والمخازن"],
      },
      {
        key: "page_inventory_suppliers",
        name: "سجل الشركات والموردين",
        kind: "page",
        section: "definitions",
        aliases: ["دليل الموردين والشركات"],
      },
      {
        key: "page_inventory_settings",
        name: "إعدادات المخزن والربط",
        kind: "page",
        section: "definitions",
        aliases: ["ربط الحسابات وسياسات المخزون"],
      },
      // العمليات
      {
        key: "page_inventory_purchases",
        name: "أوامر التوريد والمشتريات",
        kind: "page",
        section: "operations",
        aliases: ["فواتير المشتريات والتوريد"],
      },
      {
        key: "page_inventory_transfers",
        name: "التحويلات بين المخازن",
        kind: "page",
        section: "operations",
        aliases: ["التحويلات المخزنية والصرف"],
      },
      {
        key: "page_inventory_transactions",
        name: "تسجيل الحركات والتسويات",
        kind: "page",
        section: "operations",
        aliases: ["سجل الحركات والأذون المخزنية"],
      },
      {
        key: "page_inventory_waste",
        name: "التوالف والهالك",
        kind: "page",
        section: "operations",
        aliases: ["تسجيل الهالك والتسويات الجردية"],
      },
      {
        key: "page_inventory_expiry",
        name: "صلاحية وتتبع الدفعات",
        kind: "page",
        section: "operations",
        aliases: ["متابعة تواريخ الصلاحية"],
      },
      // التقارير (جميع الـ 6 تقارير مخزنية)
      {
        key: "page_inventory_rep_stock",
        name: "جرد المخزون الحالي",
        kind: "page",
        section: "reports",
        aliases: ["تقرير أرصدة المخزون الحالية"],
      },
      {
        key: "page_inventory_rep_valuation",
        name: "تقييم المخزون المالي",
        kind: "page",
        section: "reports",
      },
      {
        key: "page_inventory_rep_movement",
        name: "كشف حركة المخزن",
        kind: "page",
        section: "reports",
        aliases: ["تقرير حركة الأصناف والتوريد"],
      },
      {
        key: "page_inventory_rep_low_stock",
        name: "تنبيهات النقص والحد الأدنى",
        kind: "page",
        section: "reports",
        aliases: ["تقرير النواقص وحد الطلب"],
      },
      {
        key: "page_inventory_rep_waste",
        name: "تقرير الهدر والتسويات",
        kind: "page",
        section: "reports",
        aliases: ["تقرير الهالك والتالف"],
      },
      {
        key: "page_inventory_rep_food_cost",
        name: "تحليل تكلفة الوجبات (Food Cost)",
        kind: "page",
        section: "reports",
        aliases: ["تحليل تكلفة الوجبات", "تقرير تكلفة الأغذية (Food Cost)"],
      },
      // الإجراءات
      {
        key: "inventory_adjust_transfer",
        name: "اعتماد التسويات والتحويلات المخزنية",
        kind: "action",
        section: "actions",
      },
      {
        key: "purchasing_add_invoice",
        name: "إضافة وترحيل فواتير المشتريات",
        kind: "action",
        section: "actions",
      },
      {
        key: "purchasing_returns",
        name: "مرتجعات المشتريات",
        kind: "action",
        section: "actions",
      },
      {
        key: "inv_manage_suppliers",
        name: "إضافة وتعديل موردي المخزون",
        kind: "action",
        section: "actions",
      },
      {
        key: "inv_manage_waste",
        name: "اعتماد وتسجيل التوالف والهالك",
        kind: "action",
        section: "actions",
      },
      {
        key: "inv_print_smart_count",
        name: "طباعة كشوف الجرد الذكي",
        kind: "action",
        section: "actions",
      },
      {
        key: "production_execute",
        name: "تنفيذ أوامر الإنتاج والريسبي",
        kind: "action",
        section: "actions",
      },
    ],
  },
  {
    id: "shift_audit",
    title: "7. تدقيق الورديات وسجل العمليات",
    shortTitle: "تدقيق الورديات وسجل العمليات",
    mainPageKey: "page_shift_audit",
    headerGradient: "from-rose-500/10 to-pink-500/5",
    routeTo: "/admin?tab=shift_audit",
    permissions: [
      {
        key: "page_shift_audit",
        name: "دخول قسم تدقيق الورديات وسجل العمليات بالكامل",
        kind: "main",
        section: "main",
        aliases: ["تدقيق الورديات وسجل العمليات"],
      },
      // التعريفات
      {
        key: "page_shift_audit_rules",
        name: "قنوات وضوابط تدقيق الورديات",
        kind: "page",
        section: "definitions",
      },
      {
        key: "page_audit_log_rules",
        name: "إعدادات وقواعد سجل العمليات",
        kind: "page",
        section: "definitions",
      },
      // العمليات
      {
        key: "page_shift_audit_matching",
        name: "تدقيق ومطابقة الورديات",
        kind: "page",
        section: "operations",
        aliases: ["لوحة تدقيق ومزامنة الورديات (الحديقة والمطعم)"],
      },
      {
        key: "page_audit_logs",
        name: "سجل العمليات والرقابة المباشر",
        kind: "page",
        section: "operations",
        aliases: ["سجل العمليات والرقابة الشاملة"],
      },
      // التقارير
      {
        key: "page_shift_audit_variance",
        name: "تقرير وسجل تدقيق الورديات الشامل",
        kind: "page",
        section: "reports",
      },
      {
        key: "system_audit_logs",
        name: "تقرير وطباعة سجل العمليات الرقابي",
        kind: "page",
        section: "reports",
      },
    ],
  },
  {
    id: "developer",
    title: "8. خيارات المطور والنسخ الاحتياطي",
    shortTitle: "خيارات المطور والنسخ الاحتياطي",
    mainPageKey: "page_developer",
    headerGradient: "from-slate-500/15 to-zinc-500/5",
    routeTo: "/admin/system-update",
    permissions: [
      {
        key: "page_developer",
        name: "دخول قسم خيارات المطور والنسخ الاحتياطي بالكامل",
        kind: "main",
        section: "main",
        aliases: ["خيارات المطور والنسخ الاحتياطي"],
      },
      // التعريفات
      {
        key: "page_system_access_db",
        name: "حزمة وجداول قاعدة بيانات أكسس (MS Access & SQL Schema)",
        kind: "page",
        section: "definitions",
        aliases: ["حزمة وجداول قاعدة بيانات أكسس"],
      },
      {
        key: "page_system_github_config",
        name: "إعدادات مستودع GitHub والربط السحابي (Vercel)",
        kind: "page",
        section: "definitions",
        aliases: ["إعدادات مستودع GitHub والربط السحابي"],
      },
      {
        key: "branch_mgmt",
        name: "إعدادات الفروع وقواعد البيانات",
        kind: "page",
        section: "definitions",
      },
      // العمليات
      {
        key: "page_system_github",
        name: "تحديث ومزامنة النظام و GitHub",
        kind: "page",
        section: "operations",
      },
      {
        key: "system_backup_update",
        name: "النسخ الاحتياطي واستعادة وتصفير البيانات",
        kind: "page",
        section: "operations",
        aliases: ["النسخ الاحتياطي والتحديثات", "النسخ الاحتياطي واستعادة البيانات"],
      },
      {
        key: "developer_options",
        name: "استوديو المطور Pro",
        kind: "page",
        section: "operations",
      },
      // التقارير
      {
        key: "page_system_tables_report",
        name: "تقرير إحصائيات جداول النظام والسجلات",
        kind: "page",
        section: "reports",
      },
      {
        key: "page_system_status",
        name: "تقرير حالة الإصدارات والربط السحابي",
        kind: "page",
        section: "reports",
        aliases: ["حالة النظام والفحص الذاتي"],
      },
      {
        key: "page_system_sql_preview",
        name: "معاينة مخطط SQL",
        kind: "page",
        section: "reports",
      },
      // صلاحية مطلقة
      {
        key: "super_admin_full_access",
        name: "صلاحية المدير العام المطلقة (كافة أقسام وصلاحيات النظام)",
        kind: "action",
        section: "actions",
        isSuperAdminOnly: true,
      },
    ],
  },
  {
    id: "training",
    title: "9. التدريب والاختبارات",
    shortTitle: "التدريب والاختبارات",
    mainPageKey: "page_training",
    headerGradient: "from-violet-500/10 to-purple-500/5",
    routeTo: "/admin/training",
    permissions: [
      {
        key: "page_training",
        name: "دخول قسم التدريب والاختبارات بالكامل",
        kind: "main",
        section: "main",
        aliases: ["التدريب", "مركز التدريب وتأهيل الموظفين"],
      },
      {
        key: "page_training_exams",
        name: "صفحة الاختبارات العملية (محاكاة التطبيق)",
        kind: "page",
        section: "operations",
        aliases: ["الاختبارات العملية", "الاختبارات", "بدء اختبار جديد"],
      },
      {
        key: "training_exams_view_results",
        name: "عرض نتائج اختبارات جميع الموظفين وتقارير الأداء (للمديرين)",
        kind: "page",
        section: "reports",
        aliases: ["نتائج الاختبارات", "سجل نتائج اختبارات الموظفين"],
      },
      {
        key: "training_exams_take_all",
        name: "بدء واجتياز اختبارات كافة التخصصات (للمديرين)",
        kind: "action",
        section: "actions",
      },
      {
        key: "training_exam_manager",
        name: "اختبار محاكاة المدير العام وإدارة النظام",
        kind: "action",
        section: "actions",
      },
      {
        key: "training_exam_cashier",
        name: "اختبار محاكاة الكاشير (المطعم والحديقة)",
        kind: "action",
        section: "actions",
      },
      {
        key: "training_exam_captain",
        name: "اختبار محاكاة كابتن الصالة والطاولات",
        kind: "action",
        section: "actions",
      },
      {
        key: "training_exam_accountant",
        name: "اختبار محاكاة المحاسب والإدارة المالية",
        kind: "action",
        section: "actions",
      },
      {
        key: "training_exam_kitchen",
        name: "اختبار محاكاة المطبخ والفرن (KDS)",
        kind: "action",
        section: "actions",
      },
      {
        key: "training_exam_inventory",
        name: "اختبار محاكاة المخزون والمستودعات",
        kind: "action",
        section: "actions",
      },
    ],
  },
];

export const ALL_CATALOG_PERMISSION_KEYS: string[] = Array.from(
  new Set(
    PERMISSION_CATEGORIES.flatMap((cat) => cat.permissions.map((perm) => perm.key)),
  ),
);

export const CATALOG_LABEL_TO_PERMISSION_KEY: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (const cat of PERMISSION_CATEGORIES) {
    map[cat.shortTitle] = cat.mainPageKey;
    for (const item of cat.permissions) {
      map[item.name] = item.key;
      if (item.aliases) {
        for (const alias of item.aliases) {
          map[alias] = item.key;
        }
      }
    }
  }
  return map;
})();
