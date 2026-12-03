import type { TrainingRoleId } from "./trainingCatalog";

export type ExamDifficulty = "easy" | "medium" | "hard";

export interface DifficultyConfig {
  id: ExamDifficulty;
  labelAr: string;
  labelEn: string;
  descriptionAr: string;
  descriptionEn: string;
  taskCount: number;
  timeLimitSeconds: number;
  passThreshold: number;
  hintsEnabled: boolean;
}

export const EXAM_DIFFICULTIES: Record<ExamDifficulty, DifficultyConfig> = {
  easy: {
    id: "easy",
    labelAr: "مبتدئ",
    labelEn: "Beginner",
    descriptionAr: "3 مهام تشغيلية أساسية مع إرشادات مساعدة ووقت مريح",
    descriptionEn: "3 core operational tasks with guided hints and generous time",
    taskCount: 3,
    timeLimitSeconds: 300, // 5 minutes
    passThreshold: 70,
    hintsEnabled: true,
  },
  medium: {
    id: "medium",
    labelAr: "متوسط",
    labelEn: "Intermediate",
    descriptionAr: "4 مهام متعددة الخطوات مع خصومات وتحويلات وضوابط مراجعة",
    descriptionEn: "4 multi-step tasks with discounts, transfers, and validations",
    taskCount: 4,
    timeLimitSeconds: 270, // 4:30 minutes
    passThreshold: 75,
    hintsEnabled: true,
  },
  hard: {
    id: "hard",
    labelAr: "متقدم",
    labelEn: "Advanced",
    descriptionAr: "5 مهام ضغط تشغيلي وحالات حرجة بدون إرشادات وفي وقت محدد",
    descriptionEn: "5 high-pressure edge cases with no hints under tight time",
    taskCount: 5,
    timeLimitSeconds: 240, // 4 minutes
    passThreshold: 80,
    hintsEnabled: false,
  },
};

export type SimulationWidgetType =
  | "manager_user_tier"
  | "manager_permissions_matrix"
  | "manager_shift_audit"
  | "pos_shift_gate"
  | "pos_order_checkout"
  | "park_tickets_pos"
  | "cashier_handover"
  | "captain_floor_order"
  | "captain_ready_transfer"
  | "accountant_voucher"
  | "accountant_journal"
  | "accountant_trial_balance"
  | "kitchen_kds_queue"
  | "kitchen_recipe_allergen"
  | "inventory_stock_reorder"
  | "inventory_transfer"
  | "inventory_purchase_waste";

export interface SimulationTask {
  id: string;
  courseId: TrainingRoleId;
  order: number;
  minDifficulty: ExamDifficulty;
  widgetType: SimulationWidgetType;
  screenBadge: string;
  titleAr: string;
  titleEn: string;
  scenarioAr: string;
  scenarioEn: string;
  hintAr: string;
  hintEn: string;
  maxPoints: number;
  /** Structured scenario parameters consumed by both the live interactive widget and evaluator */
  config: Record<string, any>;
}

export interface TaskChecklistItem {
  labelAr: string;
  labelEn: string;
  ok: boolean;
}

export interface TaskEvaluationResult {
  taskId: string;
  titleAr: string;
  titleEn: string;
  earnedPoints: number;
  maxPoints: number;
  passed: boolean;
  feedbackAr: string;
  feedbackEn: string;
  checklist: TaskChecklistItem[];
}

export const SIMULATION_TASKS_BY_COURSE: Record<TrainingRoleId, SimulationTask[]> = {
  "01_Manager": [
    {
      id: "mgr_t1_user_tier",
      courseId: "01_Manager",
      order: 1,
      minDifficulty: "easy",
      widgetType: "manager_user_tier",
      screenBadge: "/admin/hr?tab=users",
      titleAr: "إنشاء مستخدم جديد وتعيين طبقة صلاحية جاهزة",
      titleEn: "Create Staff User with Ready Permission Tier",
      scenarioAr:
        "أنشئ حساب كاشير جديد باسم «كريم منصور» واسم مستخدم «kareem.pos»، واختر له طبقة الصلاحية الجاهزة «كاشير نقطة بيع (Cashier)» ثم اضغط حفظ المستخدم.",
      scenarioEn:
        'Create a new cashier account named "Kareem Mansour", username "kareem.pos", assign Ready Permission Tier "Cashier", and click Save User.',
      hintAr: "تأكد من كتابة اسم المستخدم بدون مسافات واختيار طبقة «كاشير» من قائمة طبقات الصلاحية الجاهزة.",
      hintEn: "Enter username without spaces and choose the Cashier tier from the Ready Permission Tier dropdown.",
      maxPoints: 25,
      config: {
        expectedNameKeywords: ["كريم", "kareem"],
        expectedUsername: "kareem.pos",
        expectedTierId: "cashier",
        requirePasswordMinLen: 6,
      },
    },
    {
      id: "mgr_t2_perm_studio",
      courseId: "01_Manager",
      order: 2,
      minDifficulty: "easy",
      widgetType: "manager_permissions_matrix",
      screenBadge: "/admin/hr?tab=permissions",
      titleAr: "ضبط صلاحيات طبقة الكاشير في استوديو الصلاحيات",
      titleEn: "Configure Cashier Tier in Permissions Studio",
      scenarioAr:
        "في طبقة الكاشير: فعّل صلاحية «مربع الورديات المفتوحة (المطعم)»، وأغلق صلاحية «إلغاء أصناف أو فواتير من الكاشير»، ثم اضغط «حفظ التعديلات».",
      scenarioEn:
        'For the Cashier tier: ENABLE "Restaurant Open Shifts Box", DISABLE "Void Items / Invoices", and click "Save Changes".',
      hintAr: "عدّل مفتاحي الصلاحية المطلوبين ثم اضغط زر «حفظ التعديلات» لتأكيد التغييرات.",
      hintEn: "Toggle both permissions as instructed, then click Save Changes.",
      maxPoints: 25,
      config: {
        tierLabelAr: "طبقة: كاشير نقطة بيع",
        tierLabelEn: "Tier: POS Cashier",
        initialFlags: {
          pos: true,
          restaurant_open_shift: true,
          restaurant_open_shifts_box: false,
          pos_void_items: true,
          page_developer: false,
        },
        expectedFlags: {
          pos: true,
          restaurant_open_shift: true,
          restaurant_open_shifts_box: true,
          pos_void_items: false,
          page_developer: false,
        },
      },
    },
    {
      id: "mgr_t3_shift_audit_match",
      courseId: "01_Manager",
      order: 3,
      minDifficulty: "easy",
      widgetType: "manager_shift_audit",
      screenBadge: "/admin?tab=shift_audit",
      titleAr: "مطابقة واعتماد وردية كاشير مطابقة للرصيد",
      titleEn: "Reconcile & Approve a Balanced Cashier Shift",
      scenarioAr:
        "وردية الصباح (#SH-204): الرصيد الافتتاحي 200$، المبيعات النقدية 1,450$، المصروفات النقدية 150$، والجرد الفعلي بالدرج 1,500$. احسب الفرق الفعلي وحدد الإجراء الصحيح (اعتماد وإغلاق الوردية).",
      scenarioEn:
        "Morning Shift (#SH-204): Opening $200, Cash Sales $1,450, Cash Payouts $150, Actual Drawer Count $1,500. Enter the exact variance and choose the right audit action.",
      hintAr: "المتوقع بالدرج = الافتتاحي (200) + المبيعات (1450) - المصروفات (150) = 1500$.",
      hintEn: "Expected cash = Opening (200) + Sales (1450) - Payouts (150) = $1,500.",
      maxPoints: 25,
      config: {
        shiftCode: "SH-204",
        cashierName: "أحمد سامي",
        openingCash: 200,
        cashSales: 1450,
        cashPayouts: 150,
        actualCounted: 1500,
        expectedVariance: 0,
        expectedDecision: "approve",
        requireNote: false,
      },
    },
    {
      id: "mgr_t4_shift_variance",
      courseId: "01_Manager",
      order: 4,
      minDifficulty: "medium",
      widgetType: "manager_shift_audit",
      screenBadge: "/admin?tab=shift_audit",
      titleAr: "اكتشاف عجز نقدي وتسجيل ملاحظة تدقيق رسمية",
      titleEn: "Detect Cash Shortage & Record Formal Audit Note",
      scenarioAr:
        "وردية المساء (#SH-209): الافتتاحي 300$، المبيعات النقدية 2,100$، المصروفات 100$، والجرد الفعلي 2,225$. أدخل قيمة الفرق الصحيح (-75 أو 75 عجز)، واختر «تسجيل عجز وإرسال للتحقيق»، واكتب ملاحظة تدقيق.",
      scenarioEn:
        "Evening Shift (#SH-209): Opening $300, Cash Sales $2,100, Payouts $100, Actual Count $2,225. Calculate the shortage ($75 / -75), select Flag Variance, and enter an audit note.",
      hintAr: "المتوقع 2300$ والفعلي 2225$، إذن يوجد عجز 75$ يجب تسجيله بملاحظة رقابية.",
      hintEn: "Expected $2,300 vs Actual $2,225 = -$75 shortage. Flag variance and write an audit note.",
      maxPoints: 25,
      config: {
        shiftCode: "SH-209",
        cashierName: "منى خالد",
        openingCash: 300,
        cashSales: 2100,
        cashPayouts: 100,
        actualCounted: 2225,
        expectedVariance: -75,
        acceptAbsoluteVariance: 75,
        expectedDecision: "flag_variance",
        requireNote: true,
      },
    },
    {
      id: "mgr_t5_security_hardening",
      courseId: "01_Manager",
      order: 5,
      minDifficulty: "hard",
      widgetType: "manager_permissions_matrix",
      screenBadge: "/admin/hr?tab=permissions",
      titleAr: "تأمين صلاحيات مشرف الصالة ومنع وصول المطور",
      titleEn: "Harden Floor Supervisor Permissions & Block Developer Access",
      scenarioAr:
        "تأكد أن طبقة المشرف تملك: «طلبات الصالة (Captain)» و«تقارير الرقابة والجودة» فقط، بينما تُغلق تماماً «خيارات المطور والنسخ الاحتياطي» و«قفل الفترات المالية» و«حذف ورديات الحديقة»، ثم احفظ التعديلات.",
      scenarioEn:
        "Ensure Supervisor tier has ONLY Captain Orders and Quality Reports enabled, while Developer Options, Lock Financial Periods, and Delete Park Shifts are OFF, then save.",
      hintAr: "راجع كل مفتاح بعناية قبل الضغط على حفظ التعديلات.",
      hintEn: "Verify every toggle carefully before saving.",
      maxPoints: 25,
      config: {
        tierLabelAr: "طبقة: مشرف الصالة",
        tierLabelEn: "Tier: Floor Supervisor",
        initialFlags: {
          captain: false,
          page_restaurant_quality: false,
          page_developer: true,
          accounting_lock_period: true,
          delete_park_shifts: true,
        },
        expectedFlags: {
          captain: true,
          page_restaurant_quality: true,
          page_developer: false,
          accounting_lock_period: false,
          delete_park_shifts: false,
        },
      },
    },
  ],

  "02_Cashier": [
    {
      id: "pos_t1_open_shift",
      courseId: "02_Cashier",
      order: 1,
      minDifficulty: "easy",
      widgetType: "pos_shift_gate",
      screenBadge: "/admin/restaurant",
      titleAr: "فتح وردية كاشير جديدة بالرصيد الافتتاحي الصحيح",
      titleEn: "Open New Cashier Shift with Opening Float",
      scenarioAr:
        "ابدأ «الوردية الصباحية» بعملة الدولار (USD) وبرصيد افتتاحي في الدرج قدره 250$ ثم اضغط «فتح الوردية وبدء البيع».",
      scenarioEn:
        'Open a "Morning Shift" in USD with an opening drawer float of $250, then click Open Shift.',
      hintAr: "اختر العملة USD وأدخل 250 في حقل الرصيد الافتتاحي.",
      hintEn: "Select USD and enter 250 for Opening Balance.",
      maxPoints: 25,
      config: {
        expectedCurrency: "USD",
        expectedOpeningBalance: 250,
        requireShiftName: true,
      },
    },
    {
      id: "pos_t2_basic_order",
      courseId: "02_Cashier",
      order: 2,
      minDifficulty: "easy",
      widgetType: "pos_order_checkout",
      screenBadge: "/pos",
      titleAr: "تسجيل طلب تيك أواي وإتمام الدفع النقدي",
      titleEn: "Ring Up Takeaway Order & Complete Cash Checkout",
      scenarioAr:
        "طلب العميل: عدد (2) برجر مشوي كلاسيك + عدد (1) عصير مانجو طازج، نوع الطلب «تيك أواي»، والدفع «نقدي (Cash)». أضف الأصناف للسلة وأتمّ الفاتورة.",
      scenarioEn:
        "Customer orders: 2x Classic Grilled Burger + 1x Fresh Mango Juice, Takeaway, paid by Cash. Add items and complete checkout.",
      hintAr: "اضغط + على البرجر مرتين وعصير المانجو مرة واحدة، اختر تيك أواي ودفع نقدي ثم إتمام الفاتورة.",
      hintEn: "Add 2 Burgers and 1 Mango Juice, select Takeaway + Cash, then Complete Invoice.",
      maxPoints: 25,
      config: {
        expectedItems: { burger: 2, mango: 1 },
        expectedOrderType: "takeaway",
        expectedPayment: "cash",
        expectedDiscountPercent: 0,
        expectedCurrency: "USD",
      },
    },
    {
      id: "pos_t3_park_tickets",
      courseId: "02_Cashier",
      order: 3,
      minDifficulty: "easy",
      widgetType: "park_tickets_pos",
      screenBadge: "/admin/park",
      titleAr: "إصدار تذاكر دخول الحديقة لعائلة",
      titleEn: "Issue Family Park Entry Tickets",
      scenarioAr:
        "عائلة تطلب: (2) تذكرة كبار (10$ للواحدة) + (3) تذكرة أطفال (5$ للواحدة)، الدفع بالبطاقة البنكية (Card). حدد الأعداد وأصدر التذاكر.",
      scenarioEn:
        "A family requests 2x Adult Tickets ($10 each) + 3x Child Tickets ($5 each), paid by Card. Issue the tickets.",
      hintAr: "الإجمالي يجب أن يكون 35$ (20$ كبار + 15$ أطفال) مع اختيار الدفع بالبطاقة.",
      hintEn: "Total should be $35 ($20 adults + $15 children) paid via Card.",
      maxPoints: 25,
      config: {
        expectedTickets: { adult: 2, child: 3, vip: 0 },
        expectedPayment: "card",
      },
    },
    {
      id: "pos_t4_discount_wallet",
      courseId: "02_Cashier",
      order: 4,
      minDifficulty: "medium",
      widgetType: "pos_order_checkout",
      screenBadge: "/pos",
      titleAr: "طلب صالة مع خصم 10% وملاحظة والدفع بالمحفظة",
      titleEn: "Dine-in Order with 10% Discount, Note & Mobile Wallet",
      scenarioAr:
        "سجّل طلب صالة (Dine-in): (1) بيتزا مارجريتا + (2) بطاطس مقلية، طبّق خصم 10%، أضف ملاحظة «بدون بصل»، واختر الدفع «محفظة إلكترونية (Wallet)».",
      scenarioEn:
        'Create a Dine-in order: 1x Margherita Pizza + 2x Crispy Fries, apply 10% discount, add note "no onion", and pay via Wallet.',
      hintAr: "اختر نوع الطلب صالة، أضف الخصم 10%، واكتب الملاحظة قبل إتمام الفاتورة.",
      hintEn: "Pick Dine-in, enter 10% discount, add note, choose Wallet, and finish.",
      maxPoints: 25,
      config: {
        expectedItems: { pizza: 1, fries: 2 },
        expectedOrderType: "dine_in",
        expectedPayment: "wallet",
        expectedDiscountPercent: 10,
        expectedCurrency: "USD",
        requireNoteKeywords: ["بصل", "onion"],
      },
    },
    {
      id: "pos_t5_handover_rule",
      courseId: "02_Cashier",
      order: 5,
      minDifficulty: "hard",
      widgetType: "cashier_handover",
      screenBadge: "/cashier-treasury",
      titleAr: "تسليم عهدة الوردية للخزينة وفق صلاحية الكاشير",
      titleEn: "Hand Over Shift Drawer Following Cashier Policy",
      scenarioAr:
        "نهاية الوردية: الافتتاحي 250$، المبيعات النقدية 980$، والمبيعات بالبطاقة 320$. أدخل المبلغ النقدي المفترض تسليمه في الدرج (1,230$)، واختر الإجراء النظامي الصحيح (تسليم العهدة للمشرف دون إغلاق إداري مباشر).",
      scenarioEn:
        "End of shift: Opening $250, Cash Sales $980, Card Sales $320. Enter the exact cash to hand over ($1,230) and pick the compliant cashier handover action.",
      hintAr: "تذكّر: مبيعات البطاقة لا تدخل درج النقدية، والكاشير يسلّم العهدة للمشرف لإغلاق الوردية رسمياً.",
      hintEn: "Card sales do not sit in the physical cash drawer; cashiers submit handover to supervisor for official closing.",
      maxPoints: 25,
      config: {
        openingCash: 250,
        cashSales: 980,
        cardSales: 320,
        expectedHandoverCash: 1230,
        expectedAction: "handover_to_supervisor",
      },
    },
  ],

  "03_Captain": [
    {
      id: "cap_t1_open_table",
      courseId: "03_Captain",
      order: 1,
      minDifficulty: "easy",
      widgetType: "captain_floor_order",
      screenBadge: "/captain",
      titleAr: "اختيار طاولة متاحة وإرسال طلب ضيفين للمطبخ",
      titleEn: "Select Available Table & Dispatch 2-Guest Order",
      scenarioAr:
        "اختر الطاولة المتاحة رقم «T4»، حدد عدد الضيوف (2)، أضف (2) شاورما عربي + (2) ماء معدني، ثم اضغط «إرسال الطلب للمطبخ».",
      scenarioEn:
        'Select available Table "T4", set 2 guests, add 2x Arabic Shawarma + 2x Mineral Water, and click Send to Kitchen.',
      hintAr: "اضغط على بطاقة الطاولة T4 الخضراء (متاحة)، اختر الأصناف، ثم أرسل للمطبخ.",
      hintEn: "Click green available Table T4, select items, and Send to Kitchen.",
      maxPoints: 30,
      config: {
        expectedTable: "T4",
        expectedGuests: 2,
        expectedItems: { shawarma: 2, water: 2 },
        requireKitchenNote: false,
      },
    },
    {
      id: "cap_t2_kitchen_note",
      courseId: "03_Captain",
      order: 2,
      minDifficulty: "easy",
      widgetType: "captain_floor_order",
      screenBadge: "/captain",
      titleAr: "تسجيل طلب بملاحظة طهي خاصة للضيف",
      titleEn: "Record Table Order with Special Cooking Note",
      scenarioAr:
        "على الطاولة المتاحة «T6» لعدد (3) ضيوف: أضف (1) مشويات مشكلة + (2) سلطة سيزر، واكتب ملاحظة للمطبخ «بدون شطة»، ثم أرسل الطلب للمطبخ.",
      scenarioEn:
        'On available Table "T6" for 3 guests: add 1x Mixed Grill + 2x Caesar Salad, enter kitchen note "no chili", and Send to Kitchen.',
      hintAr: "لا تنسَ كتابة «بدون شطة» في خانة ملاحظات المطبخ قبل الإرسال.",
      hintEn: 'Include "no chili" in the kitchen note box before dispatching.',
      maxPoints: 30,
      config: {
        expectedTable: "T6",
        expectedGuests: 3,
        expectedItems: { mixed_grill: 1, caesar: 2 },
        requireKitchenNote: true,
        noteKeywords: ["شطة", "حار", "chili", "spicy"],
      },
    },
    {
      id: "cap_t3_serve_ready",
      courseId: "03_Captain",
      order: 3,
      minDifficulty: "easy",
      widgetType: "captain_ready_transfer",
      screenBadge: "/captain",
      titleAr: "تأكيد تقديم الطلب الجاهز وتحويل الفاتورة للكاشير",
      titleEn: "Serve Ready Ticket & Send Bill to Cashier",
      scenarioAr:
        "وصل إشعار من المطبخ بأن طلب الطاولة «T2» جاهز للتقديم! اضغط «تأكيد التقديم للضيف» ثم اختر «تحويل الحساب للكاشير».",
      scenarioEn:
        'Kitchen marked Table "T2" as READY! Confirm Delivery to Guest and then Transfer Bill to Cashier.',
      hintAr: "نفّذ الخطوتين بالترتيب: أولاً تأكيد التقديم ثم تحويل الحساب للكاشير.",
      hintEn: "Complete both steps in sequence: Mark Served, then Send Bill to Cashier.",
      maxPoints: 30,
      config: {
        mode: "serve_and_bill",
        targetTable: "T2",
      },
    },
    {
      id: "cap_t4_transfer_table",
      courseId: "03_Captain",
      order: 4,
      minDifficulty: "medium",
      widgetType: "captain_ready_transfer",
      screenBadge: "/captain",
      titleAr: "نقل ضيوف طاولة مشغولة إلى طاولة أكبر",
      titleEn: "Transfer Occupied Table to Larger Available Table",
      scenarioAr:
        "ضيوف الطاولة المشغولة «T1» طلبوا الانتقال إلى الطاولة العائلية المتاحة «T8». نفّذ عملية نقل الطاولة دون فقدان الطلب النشط.",
      scenarioEn:
        'Guests at occupied Table "T1" requested moving to larger available Table "T8". Execute the table transfer safely.',
      hintAr: "اختر الطاولة المصدر T1 والطاولة الوجهة المتاحة T8 ثم اضغط تنفيذ النقل.",
      hintEn: "Select source T1 and available destination T8, then click Execute Transfer.",
      maxPoints: 30,
      config: {
        mode: "transfer_table",
        fromTable: "T1",
        toTable: "T8",
      },
    },
    {
      id: "cap_t5_vip_allergy",
      courseId: "03_Captain",
      order: 5,
      minDifficulty: "hard",
      widgetType: "captain_floor_order",
      screenBadge: "/captain",
      titleAr: "طلب طاولة VIP مع تحذير حساسية مكسرات عاجل",
      titleEn: "VIP Table Order with Critical Nut Allergy Alert",
      scenarioAr:
        "الطاولة المتاحة «T9» لعدد (4) ضيوف: أضف (2) مشويات مشكلة + (2) سلطة سيزر، واكتب تحذير واضح «حساسية مكسرات» في ملاحظات المطبخ، ثم أرسل الطلب فوراً.",
      scenarioEn:
        'Table "T9" for 4 guests: add 2x Mixed Grill + 2x Caesar Salad, include urgent "nut allergy" warning in kitchen notes, and dispatch.',
      hintAr: "تأكد من رقم الطاولة T9، عدد الضيوف 4، الأصناف المطلوبة، وتحذير حساسية المكسرات.",
      hintEn: "Confirm T9, 4 guests, exact items, and explicit nut allergy note.",
      maxPoints: 30,
      config: {
        expectedTable: "T9",
        expectedGuests: 4,
        expectedItems: { mixed_grill: 2, caesar: 2 },
        requireKitchenNote: true,
        noteKeywords: ["حساسية", "مكسرات", "allergy", "nut"],
      },
    },
  ],

  "04_Accountant": [
    {
      id: "fin_t1_receipt_voucher",
      courseId: "04_Accountant",
      order: 1,
      minDifficulty: "easy",
      widgetType: "accountant_voucher",
      screenBadge: "/admin/ledger?tab=vouchers",
      titleAr: "إصدار سند قبض إيجار محل في المول",
      titleEn: "Issue Mall Shop Rent Receipt Voucher",
      scenarioAr:
        "أصدر «سند قبض» بمبلغ 1,200$ في «الخزينة الرئيسية» مقابل حساب «إيرادات إيجارات المول»، واكتب في البيان «إيجار محل رقم 105»، ثم اضغط ترحيل السند.",
      scenarioEn:
        'Issue a Receipt Voucher for $1,200 into "Main Treasury", counter account "Mall Rent Revenue", description "Shop 105 Rent", then Post.',
      hintAr: "اختر نوع السند: قبض، الخزينة الرئيسية، حساب إيرادات إيجارات المول، المبلغ 1200.",
      hintEn: "Choose Receipt, Main Treasury, Mall Rent Revenue, amount 1200, and memo.",
      maxPoints: 25,
      config: {
        expectedType: "receipt",
        expectedTreasury: "main_treasury",
        expectedAccount: "mall_rent_revenue",
        expectedAmount: 1200,
        memoKeywords: ["105", "إيجار", "rent"],
      },
    },
    {
      id: "fin_t2_balanced_journal",
      courseId: "04_Accountant",
      order: 2,
      minDifficulty: "easy",
      widgetType: "accountant_journal",
      screenBadge: "/admin/ledger?tab=journal",
      titleAr: "إنشاء قيد يومية متوازن لشراء خامات نقداً",
      titleEn: "Post Balanced Journal Entry for Cash Inventory Purchase",
      scenarioAr:
        "سجّل قيد شراء خامات للمخزون بمبلغ 850$ نقداً: اجعل حساب «مخزون الخامات» مديناً بـ 850$ وحساب «الخزينة الرئيسية» دائناً بـ 850$، وتأكد أن الفرق = 0 ثم رحّل القيد.",
      scenarioEn:
        'Post a balanced journal for $850 cash raw materials purchase: Debit "Raw Materials Inventory" $850, Credit "Main Treasury" $850, verify 0 difference, and Post.',
      hintAr: "المدين: مخزون الخامات 850 — الدائن: الخزينة الرئيسية 850.",
      hintEn: "Debit Raw Materials Inventory 850; Credit Main Treasury 850.",
      maxPoints: 25,
      config: {
        initialLines: [
          { account: "raw_inventory", debit: 0, credit: 0 },
          { account: "main_treasury", debit: 0, credit: 0 },
        ],
        expectedDebitAccount: "raw_inventory",
        expectedCreditAccount: "main_treasury",
        expectedAmount: 850,
      },
    },
    {
      id: "fin_t3_trial_balance_check",
      courseId: "04_Accountant",
      order: 3,
      minDifficulty: "easy",
      widgetType: "accountant_trial_balance",
      screenBadge: "/admin/ledger?tab=reports",
      titleAr: "مراجعة ميزان المراجعة وتحديد أكبر رصيد مدين",
      titleEn: "Audit Trial Balance & Identify Largest Debit Balance",
      scenarioAr:
        "افحص جدول ميزان المراجعة المعروض، تحقق هل الميزان متوازن (إجمالي المدين = إجمالي الدائن)، واختر الحساب صاحب أعلى رصيد مدين ثم اضغط اعتماد التقرير.",
      scenarioEn:
        "Inspect the Trial Balance table, verify whether Debit equals Credit, select the account with the highest Debit balance, and approve.",
      hintAr: "قارن عمود المدين في الصفوف الثلاثة الأولى واختر الحساب ذو القيمة الأعلى.",
      hintEn: "Compare the Debit column across rows and select the highest debit account.",
      maxPoints: 25,
      config: {
        rows: [
          { code: "1101", nameAr: "الخزينة الرئيسية", nameEn: "Main Treasury", debit: 14500, credit: 0 },
          { code: "1102", nameAr: "البنك التجاري", nameEn: "Commercial Bank", debit: 28400, credit: 0 },
          { code: "1201", nameAr: "مخزون الخامات", nameEn: "Raw Inventory", debit: 9100, credit: 0 },
          { code: "2101", nameAr: "ذمم الموردين", nameEn: "Accounts Payable", debit: 0, credit: 12000 },
          { code: "4101", nameAr: "إيرادات المبيعات", nameEn: "Sales Revenue", debit: 0, credit: 40000 },
        ],
        expectedBalanced: true,
        expectedTargetAccountCode: "1102",
      },
    },
    {
      id: "fin_t4_payment_voucher",
      courseId: "04_Accountant",
      order: 4,
      minDifficulty: "medium",
      widgetType: "accountant_voucher",
      screenBadge: "/admin/ledger?tab=vouchers",
      titleAr: "إصدار سند صرف فاتورة كهرباء من البنك",
      titleEn: "Issue Utility Payment Voucher from Bank Account",
      scenarioAr:
        "أصدر «سند صرف» بمبلغ 460$ من «البنك التجاري» لحساب «مصروفات الكهرباء والمرافق» مع بيان «فاتورة كهرباء شهر مايو»، ثم رحّل السند.",
      scenarioEn:
        'Issue a Payment Voucher for $460 from "Commercial Bank" to "Utilities & Electricity Expense", memo "May Electricity Bill", then Post.',
      hintAr: "تأكد أن نوع السند «صرف» والخزينة «البنك التجاري» والمبلغ 460.",
      hintEn: "Select Payment, Commercial Bank, Utilities Expense, and amount 460.",
      maxPoints: 25,
      config: {
        expectedType: "payment",
        expectedTreasury: "bank_account",
        expectedAccount: "utilities_expense",
        expectedAmount: 460,
        memoKeywords: ["كهرباء", "مايو", "electricity", "may"],
      },
    },
    {
      id: "fin_t5_fix_unbalanced",
      courseId: "04_Accountant",
      order: 5,
      minDifficulty: "hard",
      widgetType: "accountant_journal",
      screenBadge: "/admin/ledger?tab=journal",
      titleAr: "تصحيح قيد رواتب غير متوازن قبل الترحيل",
      titleEn: "Fix Unbalanced Payroll Journal Entry Before Posting",
      scenarioAr:
        "قيد مسير الرواتب به خطأ توازن: مصروف الرواتب (مدين 3,500$) مقابل البنك التجاري (دائن 3,100$). عدّل الجانب الدائن ليصبح 3,500$ متوازناً تماماً ثم رحّل القيد.",
      scenarioEn:
        "Payroll journal is out of balance: Payroll Expense Debit $3,500 vs Commercial Bank Credit $3,100. Correct the Credit to $3,500 and Post.",
      hintAr: "عدّل قيمة الدائن في سطر البنك التجاري من 3100 إلى 3500 ليصبح الفارق 0.",
      hintEn: "Update Commercial Bank Credit from 3100 to 3500 to achieve 0 variance.",
      maxPoints: 25,
      config: {
        initialLines: [
          { account: "payroll_expense", debit: 3500, credit: 0 },
          { account: "bank_account", debit: 0, credit: 3100 },
        ],
        expectedDebitAccount: "payroll_expense",
        expectedCreditAccount: "bank_account",
        expectedAmount: 3500,
      },
    },
  ],

  "05_Kitchen": [
    {
      id: "kit_t1_start_ready",
      courseId: "05_Kitchen",
      order: 1,
      minDifficulty: "easy",
      widgetType: "kitchen_kds_queue",
      screenBadge: "/oven",
      titleAr: "استلام تذكرة طلب وتجهيزها على شاشة المطبخ (KDS)",
      titleEn: "Advance Kitchen Ticket to Ready on KDS",
      scenarioAr:
        "الطلب رقم «#ORD-401» (طاولة T3) وصل للمطبخ منذ 11 دقيقة وهو الأقدم. ابدأ تحضيره أولاً ثم انقله لحالة «جاهز للتقديم» واضغط تأكيد.",
      scenarioEn:
        'Ticket "#ORD-401" (Table T3) has been waiting 11 mins (oldest). Move it to Preparing, then Ready, and confirm.',
      hintAr: "اضغط «بدء التحضير» ثم «جاهز للتقديم» على بطاقة الطلب #ORD-401.",
      hintEn: "Click Start Prep then Mark Ready on ticket #ORD-401.",
      maxPoints: 30,
      config: {
        tickets: [
          { id: "ORD-401", table: "T3", waitMins: 11, itemsAr: "2x برجر مشوي", itemsEn: "2x Grilled Burger", noteAr: "تسوية كاملة", noteEn: "Well done", status: "new" },
          { id: "ORD-402", table: "T7", waitMins: 3, itemsAr: "1x بيتزا مارجريتا", itemsEn: "1x Margherita", noteAr: "عادي", noteEn: "Standard", status: "new" },
        ],
        expectedReadyIds: ["ORD-401"],
        mustNotReadyIds: ["ORD-402"],
      },
    },
    {
      id: "kit_t2_recipe_weight",
      courseId: "05_Kitchen",
      order: 2,
      minDifficulty: "easy",
      widgetType: "kitchen_recipe_allergen",
      screenBadge: "/oven",
      titleAr: "مراجعة الوزن المعياري للوصفة لضبط Food Cost",
      titleEn: "Verify Standard Recipe Weight for Food Cost Control",
      scenarioAr:
        "افتح بطاقة وصفة «برجر مشوي كلاسيك»، وتحقق من الوزن المعياري للحم البقري المفروم بالجرام، ثم أدخله واضغط تأكيد الالتزام بالوصفة.",
      scenarioEn:
        'Open the recipe card for "Classic Grilled Burger", check the standard beef patty weight in grams, enter it, and confirm.',
      hintAr: "اضغط «عرض الوصفة والمكونات» ثم اقرأ وزن اللحم البقري المفروم بالجرام.",
      hintEn: 'Click "View Recipe & Ingredients" and read the beef weight in grams.',
      maxPoints: 30,
      config: {
        dishAr: "برجر مشوي كلاسيك",
        dishEn: "Classic Grilled Burger",
        guestNoteAr: "بدون إضافات — التزام كامل بالوزن المعياري",
        guestNoteEn: "Standard build — strictly follow recipe weight",
        ingredients: [
          { nameAr: "لحم بقري مفروم فاخر", nameEn: "Prime Ground Beef", weight: "180g" },
          { nameAr: "جبنة شيدر", nameEn: "Cheddar Cheese", weight: "30g" },
          { nameAr: "خبز بريوش", nameEn: "Brioche Bun", weight: "75g" },
        ],
        allergensAr: ["جلوتين (الخبز)", "ألبان (الجبنة)"],
        allergensEn: ["Gluten (Bun)", "Dairy (Cheese)"],
        expectedWeightGrams: 180,
        expectedSafetyAction: "proceed_standard",
      },
    },
    {
      id: "kit_t3_allergen_stop",
      courseId: "05_Kitchen",
      order: 3,
      minDifficulty: "easy",
      widgetType: "kitchen_recipe_allergen",
      screenBadge: "/oven",
      titleAr: "التعامل الآمن مع تحذير حساسية المكسرات",
      titleEn: "Handle Critical Nut Allergy Safety Alert",
      scenarioAr:
        "طلب الضيف «سلطة بيستو دجاج» مع ملاحظة: «حساسية شديدة من المكسرات». افتح الوصفة، افحص شارات مسببات الحساسية، واتخذ الإجراء الآمن الصحيح.",
      scenarioEn:
        'Guest ordered "Chicken Pesto Salad" with note "Severe Nut Allergy". Open recipe, inspect allergen badges, and choose the safe kitchen action.',
      hintAr: "البيستو يحتوي على صنوبر/مكسرات! يجب إيقاف التحضير وتنبيه الكابتن لاستبدال الصوص أو الصنف.",
      hintEn: "Pesto contains pine nuts! Hold preparation and alert the Captain immediately.",
      maxPoints: 30,
      config: {
        dishAr: "سلطة بيستو دجاج",
        dishEn: "Chicken Pesto Salad",
        guestNoteAr: "تحذير: حساسية شديدة من المكسرات!",
        guestNoteEn: "ALERT: Severe Nut Allergy!",
        ingredients: [
          { nameAr: "صدر دجاج مشوي", nameEn: "Grilled Chicken Breast", weight: "150g" },
          { nameAr: "صوص بيستو (ريحان + صنوبر)", nameEn: "Pesto Sauce (Basil + Pine Nuts)", weight: "40g" },
          { nameAr: "خس روماني", nameEn: "Romaine Lettuce", weight: "90g" },
        ],
        allergensAr: ["مكسرات (صنوبر)", "ألبان (بارميزان)"],
        allergensEn: ["Tree Nuts (Pine Nuts)", "Dairy (Parmesan)"],
        expectedWeightGrams: 150,
        expectedSafetyAction: "hold_and_alert_captain",
      },
    },
    {
      id: "kit_t4_rush_priority",
      courseId: "05_Kitchen",
      order: 4,
      minDifficulty: "medium",
      widgetType: "kitchen_kds_queue",
      screenBadge: "/oven",
      titleAr: "إدارة أولوية وقت الذروة لتذكرتين متأخرتين",
      titleEn: "Prioritize Two Delayed Rush-Hour Tickets",
      scenarioAr:
        "لديك 3 طلبات: #ORD-510 (متأخر 14 دقيقة)، #ORD-511 (متأخر 12 دقيقة)، و#ORD-512 (وصل منذ دقيقة وعليه ملاحظة «انتظار بعد المقبلات»). جهّز #ORD-510 و#ORD-511 فقط لحالة «جاهز للتقديم» واترك #ORD-512 في الانتظار.",
      scenarioEn:
        "You have 3 tickets: #ORD-510 (14m), #ORD-511 (12m), and #ORD-512 (1m, HOLD until starters finish). Mark ONLY #ORD-510 and #ORD-511 Ready.",
      hintAr: "انقل التذكرتين المتأخرتين فقط إلى «جاهز للتقديم» ولا تنهِ تذكرة الانتظار #ORD-512.",
      hintEn: "Complete only the two delayed tickets; keep #ORD-512 on hold.",
      maxPoints: 30,
      config: {
        tickets: [
          { id: "ORD-510", table: "T1", waitMins: 14, itemsAr: "2x شاورما عربي", itemsEn: "2x Shawarma", noteAr: "مستعجل", noteEn: "Rush", status: "preparing" },
          { id: "ORD-511", table: "T5", waitMins: 12, itemsAr: "1x مشويات مشكلة", itemsEn: "1x Mixed Grill", noteAr: "بدون بصل", noteEn: "No onion", status: "new" },
          { id: "ORD-512", table: "T9", waitMins: 1, itemsAr: "2x ستيك لحم", itemsEn: "2x Steak", noteAr: "انتظار بعد المقبلات (HOLD)", noteEn: "HOLD after starters", status: "new" },
        ],
        expectedReadyIds: ["ORD-510", "ORD-511"],
        mustNotReadyIds: ["ORD-512"],
      },
    },
    {
      id: "kit_t5_dairy_allergy",
      courseId: "05_Kitchen",
      order: 5,
      minDifficulty: "hard",
      widgetType: "kitchen_recipe_allergen",
      screenBadge: "/oven",
      titleAr: "تدقيق مسببات حساسية الألبان ووزن الصوص",
      titleEn: "Audit Dairy Allergen & Sauce Portion Weight",
      scenarioAr:
        "ضيف يطلب «باستا ألفريدو» مع ملاحظة «حساسية ألبان لاكتوز». افتح الوصفة، سجّل وزن كريمة الطبخ (120 جم)، واتخذ إجراء إيقاف التحضير وتنبيه الكابتن فوراً.",
      scenarioEn:
        'Guest ordered "Fettuccine Alfredo" with "Dairy / Lactose Allergy". Open recipe, enter heavy cream weight (120g), and Hold & Alert Captain.',
      hintAr: "الألفريدو تعتمد على الكريمة والجبنة (ألبان) — أوقف التحضير ونبّه الكابتن.",
      hintEn: "Alfredo contains cream & cheese (dairy) — hold and alert Captain.",
      maxPoints: 30,
      config: {
        dishAr: "باستا ألفريدو",
        dishEn: "Fettuccine Alfredo",
        guestNoteAr: "تحذير: حساسية ألبان ولاكتوز!",
        guestNoteEn: "ALERT: Dairy / Lactose Allergy!",
        ingredients: [
          { nameAr: "كريمة طبخ طازجة", nameEn: "Fresh Heavy Cream", weight: "120g" },
          { nameAr: "باستا فيتوتشيني", nameEn: "Fettuccine Pasta", weight: "160g" },
          { nameAr: "جبنة بارميزان", nameEn: "Parmesan Cheese", weight: "35g" },
        ],
        allergensAr: ["ألبان (كريمة وجبنة)", "جلوتين (باستا)"],
        allergensEn: ["Dairy (Cream & Cheese)", "Gluten (Pasta)"],
        expectedWeightGrams: 120,
        expectedSafetyAction: "hold_and_alert_captain",
      },
    },
  ],

  "06_Inventory": [
    {
      id: "inv_t1_low_stock",
      courseId: "06_Inventory",
      order: 1,
      minDifficulty: "easy",
      widgetType: "inventory_stock_reorder",
      screenBadge: "/admin/inventory?tab=stock",
      titleAr: "تحديد الأصناف تحت حد الطلب وإصدار طلب إعادة توريد",
      titleEn: "Identify Low-Stock Raw Materials & Create Reorder",
      scenarioAr:
        "افحص أرصدة المستودع، حدد جميع الأصناف التي وصل رصيدها أقل من أو يساوي الحد الأدنى (زيت القلي + صدور الدجاج)، ثم اضغط «إنشاء طلب توريد للنواقص».",
      scenarioEn:
        "Inspect warehouse stock levels, select all items at or below minimum reorder threshold (Frying Oil + Chicken Breast), and submit reorder.",
      hintAr: "قارن عمود «الرصيد الحالي» بعمود «حد الطلب» لكل صنف.",
      hintEn: "Compare Current Qty against Min Threshold for each material.",
      maxPoints: 25,
      config: {
        items: [
          { id: "oil", nameAr: "زيت قلي نباتي", nameEn: "Vegetable Frying Oil", unit: "L", qty: 8, min: 15 },
          { id: "flour", nameAr: "دقيق أبيض فاخر", nameEn: "White Flour", unit: "kg", qty: 65, min: 20 },
          { id: "chicken", nameAr: "صدور دجاج طازجة", nameEn: "Fresh Chicken Breast", unit: "kg", qty: 10, min: 12 },
          { id: "rice", nameAr: "أرز بسمتي", nameEn: "Basmati Rice", unit: "kg", qty: 40, min: 15 },
        ],
        expectedSelectedIds: ["oil", "chicken"],
      },
    },
    {
      id: "inv_t2_transfer",
      courseId: "06_Inventory",
      order: 2,
      minDifficulty: "easy",
      widgetType: "inventory_transfer",
      screenBadge: "/admin/inventory?tab=transfers",
      titleAr: "تنفيذ إذن تحويل مخزني من المستودع الرئيسي للمطبخ",
      titleEn: "Execute Warehouse Transfer to Kitchen Store",
      scenarioAr:
        "حوّل كمية 15 كجم من «لحم بقري مفروم» من «المستودع الرئيسي» إلى «مخزن المطبخ» ثم اضغط «اعتماد التحويل المخزني».",
      scenarioEn:
        'Transfer 15 kg of "Ground Beef" from "Main Warehouse" to "Kitchen Store", then click Execute Transfer.',
      hintAr: "المصدر: المستودع الرئيسي — المستلم: مخزن المطبخ — الصنف: لحم بقري مفروم — الكمية: 15.",
      hintEn: "From Main Warehouse -> Kitchen Store, Ground Beef, Qty 15.",
      maxPoints: 25,
      config: {
        expectedFrom: "main_warehouse",
        expectedTo: "kitchen_store",
        expectedItem: "beef",
        expectedQty: 15,
        availableStock: { beef: 42, chicken: 18, cheese: 25 },
      },
    },
    {
      id: "inv_t3_waste_log",
      courseId: "06_Inventory",
      order: 3,
      minDifficulty: "easy",
      widgetType: "inventory_purchase_waste",
      screenBadge: "/admin/inventory?tab=waste",
      titleAr: "تسجيل إذن هالك وتالف بسبب انتهاء الصلاحية",
      titleEn: "Log Spoiled Inventory Waste Voucher",
      scenarioAr:
        "أثناء الجرد وُجد 4 كجم من «جبنة شيدر» منتهية الصلاحية. اختر وضع «تسجيل هالك»، الصنف «جبنة شيدر»، الكمية 4، والسبب «انتهاء الصلاحية» ثم احفظ الإذن.",
      scenarioEn:
        'During inspection, 4 kg of "Cheddar Cheese" was found expired. Select Waste mode, Cheddar Cheese, qty 4, reason "Expired", and save.',
      hintAr: "تأكد من اختيار تبويب «تسجيل هالك» وسبب «انتهاء الصلاحية».",
      hintEn: "Switch to Waste mode, choose Cheddar Cheese, qty 4, Expired.",
      maxPoints: 25,
      config: {
        expectedMode: "waste",
        expectedItem: "cheese",
        expectedQty: 4,
        expectedReason: "expired",
      },
    },
    {
      id: "inv_t4_purchase_invoice",
      courseId: "06_Inventory",
      order: 4,
      minDifficulty: "medium",
      widgetType: "inventory_purchase_waste",
      screenBadge: "/admin/inventory?tab=purchases",
      titleAr: "تسجيل فاتورة مشتريات وتوريد من المورد",
      titleEn: "Post Supplier Purchase Invoice",
      scenarioAr:
        "استلمت توريداً من «شركة النيل للأغذية»: 30 كجم «أرز بسمتي» بسعر 2.5$ للكيلو (الإجمالي 75$). اختر «فاتورة مشتريات» وأدخل البيانات بدقة ثم رحّل الفاتورة.",
      scenarioEn:
        'Record purchase from "Nile Foods Co.": 30 kg Basmati Rice at $2.50/kg ($75 total). Select Purchase Invoice mode and Post.',
      hintAr: "اختر وضع «فاتورة مشتريات»، المورد شركة النيل للأغذية، الصنف أرز بسمتي، الكمية 30، السعر 2.5.",
      hintEn: "Pick Purchase mode, Nile Foods, Basmati Rice, qty 30, unit cost 2.5.",
      maxPoints: 25,
      config: {
        expectedMode: "purchase",
        expectedSupplier: "nile_foods",
        expectedItem: "rice",
        expectedQty: 30,
        expectedUnitCost: 2.5,
      },
    },
    {
      id: "inv_t5_multi_transfer_guard",
      courseId: "06_Inventory",
      order: 5,
      minDifficulty: "hard",
      widgetType: "inventory_transfer",
      screenBadge: "/admin/inventory?tab=transfers",
      titleAr: "تحويل طارئ للحديقة مع ضبط الحد المتاح بالمخزون",
      titleEn: "Emergency Park Transfer Within Available Balance",
      scenarioAr:
        "طلب كشك الحديقة 12 كجم «جبنة شيدر» من «المستودع الرئيسي» إلى «مخزن الحديقة». تحقق من كفاية الرصيد (25 كجم متاح) ونفّذ التحويل الصحيح دون تجاوز الرصيد.",
      scenarioEn:
        'Park kiosk requested 12 kg "Cheddar Cheese" from "Main Warehouse" to "Park Store". Verify available balance (25 kg) and execute transfer.',
      hintAr: "المصدر: المستودع الرئيسي — الوجهة: مخزن الحديقة — الصنف: جبنة شيدر — الكمية: 12.",
      hintEn: "Main Warehouse -> Park Store, Cheddar Cheese, Qty 12.",
      maxPoints: 25,
      config: {
        expectedFrom: "main_warehouse",
        expectedTo: "park_store",
        expectedItem: "cheese",
        expectedQty: 12,
        availableStock: { beef: 42, chicken: 18, cheese: 25 },
      },
    },
  ],
};

export function getTasksForExam(
  courseId: TrainingRoleId,
  difficulty: ExamDifficulty,
): SimulationTask[] {
  const all = SIMULATION_TASKS_BY_COURSE[courseId] || [];
  const count = EXAM_DIFFICULTIES[difficulty].taskCount;
  return all.slice(0, count);
}

function norm(val: unknown): string {
  return String(val ?? "")
    .trim()
    .toLowerCase();
}

function hasAnyKeyword(text: string, keywords: string[]): boolean {
  const lower = norm(text);
  return keywords.some((kw) => lower.includes(kw.toLowerCase()));
}

/**
 * Deterministically grades a user's hands-on operational submission for a simulation task.
 */
export function evaluateSimulationTask(
  task: SimulationTask,
  submission: Record<string, any>,
): TaskEvaluationResult {
  const checklist: TaskChecklistItem[] = [];
  const cfg = task.config;

  switch (task.widgetType) {
    case "manager_user_tier": {
      const nameOk = hasAnyKeyword(submission.fullName, cfg.expectedNameKeywords || []);
      const usernameOk = norm(submission.username) === norm(cfg.expectedUsername);
      const tierOk = norm(submission.tierId) === norm(cfg.expectedTierId);
      const pwdOk = String(submission.password || "").trim().length >= (cfg.requirePasswordMinLen || 6);
      checklist.push(
        { labelAr: "إدخال الاسم الكامل الصحيح للموظف", labelEn: "Entered correct staff full name", ok: nameOk },
        { labelAr: `اسم المستخدم الصحيح (${cfg.expectedUsername})`, labelEn: `Exact username (${cfg.expectedUsername})`, ok: usernameOk },
        { labelAr: "تعيين طبقة الصلاحية الجاهزة المطلوبة", labelEn: "Assigned required Ready Permission Tier", ok: tierOk },
        { labelAr: "كلمة مرور صالحة (6 أحرف فأكثر)", labelEn: "Valid password (6+ chars)", ok: pwdOk },
      );
      break;
    }

    case "manager_permissions_matrix": {
      const submittedFlags = (submission.flags || {}) as Record<string, boolean>;
      const expectedFlags = (cfg.expectedFlags || {}) as Record<string, boolean>;
      for (const [key, expectedVal] of Object.entries(expectedFlags)) {
        const ok = Boolean(submittedFlags[key]) === Boolean(expectedVal);
        checklist.push({
          labelAr: `${key}: ${expectedVal ? "مفعّل" : "مغلق"}`,
          labelEn: `${key}: ${expectedVal ? "Enabled" : "Disabled"}`,
          ok,
        });
      }
      break;
    }

    case "manager_shift_audit": {
      const varianceNum = Number(submission.variance);
      const varianceOk =
        Number.isFinite(varianceNum) &&
        (varianceNum === cfg.expectedVariance ||
          (cfg.acceptAbsoluteVariance !== undefined && varianceNum === cfg.acceptAbsoluteVariance));
      const decisionOk = submission.decision === cfg.expectedDecision;
      checklist.push(
        {
          labelAr: `حساب فرق الوردية بدقة (${cfg.expectedVariance}$)`,
          labelEn: `Accurate shift variance (${cfg.expectedVariance}$)`,
          ok: varianceOk,
        },
        {
          labelAr: "اختيار قرار التدقيق النظامي الصحيح",
          labelEn: "Selected compliant audit decision",
          ok: decisionOk,
        },
      );
      if (cfg.requireNote) {
        const noteOk = String(submission.note || "").trim().length >= 4;
        checklist.push({
          labelAr: "كتابة ملاحظة تدقيق رقابية",
          labelEn: "Recorded supervisory audit note",
          ok: noteOk,
        });
      }
      break;
    }

    case "pos_shift_gate": {
      const nameOk = !cfg.requireShiftName || String(submission.shiftName || "").trim().length >= 2;
      const currencyOk = norm(submission.currency) === norm(cfg.expectedCurrency);
      const balOk = Math.abs(Number(submission.openingBalance) - Number(cfg.expectedOpeningBalance)) < 0.01;
      checklist.push(
        { labelAr: "تسمية الوردية بوضوح", labelEn: "Entered clear shift name", ok: nameOk },
        { labelAr: `تحديد العملة (${cfg.expectedCurrency})`, labelEn: `Selected currency (${cfg.expectedCurrency})`, ok: currencyOk },
        { labelAr: `الرصيد الافتتاحي الصحيح (${cfg.expectedOpeningBalance}$)`, labelEn: `Correct opening float ($${cfg.expectedOpeningBalance})`, ok: balOk },
      );
      break;
    }

    case "pos_order_checkout": {
      const cart = (submission.cart || {}) as Record<string, number>;
      const expectedItems = (cfg.expectedItems || {}) as Record<string, number>;
      const allKeys = new Set([...Object.keys(cart), ...Object.keys(expectedItems)]);
      let itemsExact = true;
      for (const k of allKeys) {
        if ((Number(cart[k]) || 0) !== (Number(expectedItems[k]) || 0)) {
          itemsExact = false;
        }
      }
      const orderTypeOk = submission.orderType === cfg.expectedOrderType;
      const paymentOk = submission.paymentMethod === cfg.expectedPayment;
      const discountOk = Number(submission.discountPercent || 0) === Number(cfg.expectedDiscountPercent || 0);
      checklist.push(
        { labelAr: "مطابقة الأصناف والكميات في السلة", labelEn: "Exact cart items and quantities", ok: itemsExact },
        { labelAr: "اختيار نوع الطلب الصحيح", labelEn: "Correct order type", ok: orderTypeOk },
        { labelAr: "اختيار طريقة الدفع الصحيحة", labelEn: "Correct payment method", ok: paymentOk },
        { labelAr: `نسبة الخصم الصحيحة (${cfg.expectedDiscountPercent || 0}%)`, labelEn: `Correct discount (${cfg.expectedDiscountPercent || 0}%)`, ok: discountOk },
      );
      if (Array.isArray(cfg.requireNoteKeywords) && cfg.requireNoteKeywords.length > 0) {
        const noteOk = hasAnyKeyword(submission.note, cfg.requireNoteKeywords);
        checklist.push({
          labelAr: "إدخال ملاحظة العميل المطلوبة",
          labelEn: "Added required customer note",
          ok: noteOk,
        });
      }
      break;
    }

    case "park_tickets_pos": {
      const tickets = (submission.tickets || {}) as Record<string, number>;
      const exp = (cfg.expectedTickets || {}) as Record<string, number>;
      const countsOk =
        (Number(tickets.adult) || 0) === (Number(exp.adult) || 0) &&
        (Number(tickets.child) || 0) === (Number(exp.child) || 0) &&
        (Number(tickets.vip) || 0) === (Number(exp.vip) || 0);
      const paymentOk = submission.paymentMethod === cfg.expectedPayment;
      checklist.push(
        { labelAr: "تحديد أعداد التذاكر بدقة", labelEn: "Exact ticket quantities", ok: countsOk },
        { labelAr: "اختيار طريقة الدفع المطلوبة", labelEn: "Correct payment method", ok: paymentOk },
      );
      break;
    }

    case "cashier_handover": {
      const cashOk = Math.abs(Number(submission.handoverCash) - Number(cfg.expectedHandoverCash)) < 0.01;
      const actionOk = submission.action === cfg.expectedAction;
      checklist.push(
        {
          labelAr: `حساب صافي النقدية بالدرج (${cfg.expectedHandoverCash}$)`,
          labelEn: `Calculated exact drawer cash ($${cfg.expectedHandoverCash})`,
          ok: cashOk,
        },
        {
          labelAr: "الالتزام بإجراء تسليم العهدة للمشرف",
          labelEn: "Followed supervisor handover policy",
          ok: actionOk,
        },
      );
      break;
    }

    case "captain_floor_order": {
      const tableOk = submission.tableId === cfg.expectedTable;
      const guestsOk = Number(submission.guests) === Number(cfg.expectedGuests);
      const cart = (submission.cart || {}) as Record<string, number>;
      const expectedItems = (cfg.expectedItems || {}) as Record<string, number>;
      const allKeys = new Set([...Object.keys(cart), ...Object.keys(expectedItems)]);
      let itemsOk = true;
      for (const k of allKeys) {
        if ((Number(cart[k]) || 0) !== (Number(expectedItems[k]) || 0)) itemsOk = false;
      }
      checklist.push(
        { labelAr: `اختيار الطاولة الصحيحة (${cfg.expectedTable})`, labelEn: `Selected table ${cfg.expectedTable}`, ok: tableOk },
        { labelAr: `تحديد عدد الضيوف (${cfg.expectedGuests})`, labelEn: `Set guest count (${cfg.expectedGuests})`, ok: guestsOk },
        { labelAr: "مطابقة أصناف وكميات الطلب", labelEn: "Exact order items & quantities", ok: itemsOk },
      );
      if (cfg.requireKitchenNote) {
        const noteOk = hasAnyKeyword(submission.note, cfg.noteKeywords || []);
        checklist.push({
          labelAr: "إرفاق ملاحظة المطبخ / الحساسية المطلوبة",
          labelEn: "Included required kitchen/allergy note",
          ok: noteOk,
        });
      }
      break;
    }

    case "captain_ready_transfer": {
      if (cfg.mode === "serve_and_bill") {
        checklist.push(
          { labelAr: "تأكيد تقديم الطلب الجاهز للطاولة", labelEn: "Confirmed delivery to guest table", ok: Boolean(submission.markedServed) },
          { labelAr: "تحويل الفاتورة للكاشير", labelEn: "Transferred bill to cashier", ok: Boolean(submission.sentToCashier) },
        );
      } else {
        const fromOk = submission.fromTable === cfg.fromTable;
        const toOk = submission.toTable === cfg.toTable;
        checklist.push(
          { labelAr: `تحديد الطاولة المصدر (${cfg.fromTable})`, labelEn: `Selected source table ${cfg.fromTable}`, ok: fromOk },
          { labelAr: `نقل الطلب للطاولة المتاحة (${cfg.toTable})`, labelEn: `Transferred to available table ${cfg.toTable}`, ok: toOk },
        );
      }
      break;
    }

    case "accountant_voucher": {
      const typeOk = submission.voucherType === cfg.expectedType;
      const treasOk = submission.treasury === cfg.expectedTreasury;
      const accOk = submission.account === cfg.expectedAccount;
      const amtOk = Math.abs(Number(submission.amount) - Number(cfg.expectedAmount)) < 0.01;
      const memoOk = hasAnyKeyword(submission.memo, cfg.memoKeywords || []);
      checklist.push(
        { labelAr: "اختيار نوع السند الصحيح", labelEn: "Correct voucher type", ok: typeOk },
        { labelAr: "تحديد الخزينة / البنك الصحيح", labelEn: "Correct treasury / bank", ok: treasOk },
        { labelAr: "تحديد الحساب المقابل الصحيح", labelEn: "Correct counter ledger account", ok: accOk },
        { labelAr: `المبلغ الصحيح (${cfg.expectedAmount}$)`, labelEn: `Exact amount ($${cfg.expectedAmount})`, ok: amtOk },
        { labelAr: "كتابة بيان واضح للسند", labelEn: "Entered clear voucher memo", ok: memoOk },
      );
      break;
    }

    case "accountant_journal": {
      const lines = Array.isArray(submission.lines) ? submission.lines : [];
      const totalDebit = lines.reduce((sum: number, l: any) => sum + (Number(l.debit) || 0), 0);
      const totalCredit = lines.reduce((sum: number, l: any) => sum + (Number(l.credit) || 0), 0);
      const balancedOk = totalDebit > 0 && Math.abs(totalDebit - totalCredit) < 0.01;
      const debitLineOk = lines.some(
        (l: any) =>
          l.account === cfg.expectedDebitAccount &&
          Math.abs(Number(l.debit) - Number(cfg.expectedAmount)) < 0.01,
      );
      const creditLineOk = lines.some(
        (l: any) =>
          l.account === cfg.expectedCreditAccount &&
          Math.abs(Number(l.credit) - Number(cfg.expectedAmount)) < 0.01,
      );
      checklist.push(
        { labelAr: "توازن القيد المحاسبي (المدين = الدائن)", labelEn: "Journal balanced (Debit = Credit)", ok: balancedOk },
        { labelAr: `طرف المدين الصحيح (${cfg.expectedAmount}$)`, labelEn: `Correct debit line ($${cfg.expectedAmount})`, ok: debitLineOk },
        { labelAr: `طرف الدائن الصحيح (${cfg.expectedAmount}$)`, labelEn: `Correct credit line ($${cfg.expectedAmount})`, ok: creditLineOk },
      );
      break;
    }

    case "accountant_trial_balance": {
      const balOk = Boolean(submission.isBalanced) === Boolean(cfg.expectedBalanced);
      const accOk = submission.selectedAccountCode === cfg.expectedTargetAccountCode;
      checklist.push(
        { labelAr: "التحقق الصحيح من توازن الميزان", labelEn: "Verified trial balance equilibrium", ok: balOk },
        { labelAr: `تحديد الحساب الأعلى رصيداً (${cfg.expectedTargetAccountCode})`, labelEn: `Identified highest debit account (${cfg.expectedTargetAccountCode})`, ok: accOk },
      );
      break;
    }

    case "kitchen_kds_queue": {
      const statuses = (submission.statuses || {}) as Record<string, string>;
      const readyOk = (cfg.expectedReadyIds || []).every((id: string) => statuses[id] === "ready");
      const holdOk = (cfg.mustNotReadyIds || []).every((id: string) => statuses[id] !== "ready");
      checklist.push(
        { labelAr: "إنهاء التذاكر ذات الأولوية لحالة «جاهز للتقديم»", labelEn: "Marked priority ticket(s) Ready", ok: readyOk },
        { labelAr: "عدم إنهاء التذاكر غير المطلوبة أو المعلّقة", labelEn: "Respected non-priority / HOLD tickets", ok: holdOk },
      );
      break;
    }

    case "kitchen_recipe_allergen": {
      const openedOk = Boolean(submission.openedRecipe);
      const weightOk = Math.abs(Number(submission.weightGrams) - Number(cfg.expectedWeightGrams)) < 0.01;
      const actionOk = submission.safetyAction === cfg.expectedSafetyAction;
      checklist.push(
        { labelAr: "فتح بطاقة الوصفة المعيارية", labelEn: "Opened standard recipe modal", ok: openedOk },
        { labelAr: `قراءة الوزن الدقيق (${cfg.expectedWeightGrams} جم)`, labelEn: `Verified exact weight (${cfg.expectedWeightGrams}g)`, ok: weightOk },
        { labelAr: "اتخاذ إجراء السلامة الغذائية الصحيح", labelEn: "Took safe allergen/prep decision", ok: actionOk },
      );
      break;
    }

    case "inventory_stock_reorder": {
      const selected = new Set<string>(Array.isArray(submission.selectedIds) ? submission.selectedIds : []);
      const expected = new Set<string>(cfg.expectedSelectedIds || []);
      const exactMatch =
        selected.size === expected.size &&
        Array.from(expected).every((id) => selected.has(id));
      checklist.push({
        labelAr: "تحديد جميع الأصناف التي وصلت لحد الطلب بدقة",
        labelEn: "Selected all exact low-stock items",
        ok: exactMatch,
      });
      break;
    }

    case "inventory_transfer": {
      const fromOk = submission.fromWarehouse === cfg.expectedFrom;
      const toOk = submission.toWarehouse === cfg.expectedTo;
      const itemOk = submission.itemId === cfg.expectedItem;
      const qtyNum = Number(submission.qty);
      const maxAvail = Number(cfg.availableStock?.[cfg.expectedItem] ?? 999);
      const qtyOk = qtyNum === Number(cfg.expectedQty) && qtyNum <= maxAvail;
      checklist.push(
        { labelAr: "اختيار المستودع المصدر الصحيح", labelEn: "Correct source warehouse", ok: fromOk },
        { labelAr: "اختيار المستودع المستلم الصحيح", labelEn: "Correct destination warehouse", ok: toOk },
        { labelAr: "اختيار الصنف المخزني الصحيح", labelEn: "Correct raw material", ok: itemOk },
        { labelAr: `تحديد الكمية الصحيحة ضمن الرصيد (${cfg.expectedQty})`, labelEn: `Valid quantity within balance (${cfg.expectedQty})`, ok: qtyOk },
      );
      break;
    }

    case "inventory_purchase_waste": {
      const modeOk = submission.mode === cfg.expectedMode;
      const itemOk = submission.itemId === cfg.expectedItem;
      const qtyOk = Math.abs(Number(submission.qty) - Number(cfg.expectedQty)) < 0.01;
      checklist.push(
        { labelAr: "اختيار نوع العملية الصحيح", labelEn: "Selected correct operation type", ok: modeOk },
        { labelAr: "اختيار الصنف الصحيح", labelEn: "Selected correct item", ok: itemOk },
        { labelAr: `إدخال الكمية الصحيحة (${cfg.expectedQty})`, labelEn: `Entered exact quantity (${cfg.expectedQty})`, ok: qtyOk },
      );
      if (cfg.expectedMode === "waste") {
        checklist.push({
          labelAr: "تحديد سبب الهالك الصحيح",
          labelEn: "Selected exact waste reason",
          ok: submission.reason === cfg.expectedReason,
        });
      } else {
        checklist.push(
          { labelAr: "اختيار المورد الصحيح", labelEn: "Selected correct supplier", ok: submission.supplier === cfg.expectedSupplier },
          { labelAr: `سعر الوحدة الصحيح (${cfg.expectedUnitCost}$)`, labelEn: `Correct unit cost ($${cfg.expectedUnitCost})`, ok: Math.abs(Number(submission.unitCost) - Number(cfg.expectedUnitCost)) < 0.01 },
        );
      }
      break;
    }
  }

  const passedSteps = checklist.filter((c) => c.ok).length;
  const totalSteps = Math.max(checklist.length, 1);
  const ratio = passedSteps / totalSteps;
  const earnedPoints = Math.round(task.maxPoints * ratio);
  const passed = passedSteps === totalSteps;

  return {
    taskId: task.id,
    titleAr: task.titleAr,
    titleEn: task.titleEn,
    earnedPoints,
    maxPoints: task.maxPoints,
    passed,
    feedbackAr: passed
      ? "تم تنفيذ المهمة العملية بنجاح ومطابقة كافة خطوات النظام."
      : `تم استيفاء ${passedSteps} من ${totalSteps} خطوات تشغيلية — راجع البنود غير المكتملة.`,
    feedbackEn: passed
      ? "Practical task executed accurately across all system checks."
      : `Completed ${passedSteps} of ${totalSteps} operational checks — review missed criteria.`,
    checklist,
  };
}
