export type TrainingRoleId =
  | "01_Manager"
  | "02_Cashier"
  | "03_Captain"
  | "04_Accountant"
  | "05_Kitchen"
  | "06_Inventory";

export type TrainingLanguage = "ar" | "en";

export interface TrainingSlideItem {
  id: string;
  roleId: TrainingRoleId;
  stepNumber: number;
  routeBadge: string;
  titleAr: string;
  titleEn: string;
  summaryAr: string;
  summaryEn: string;
  pointsAr: string[];
  pointsEn: string[];
  expectedResultAr: string;
  expectedResultEn: string;
  fileName: string;
  annotatedArUrl: string;
  annotatedEnUrl: string;
  rawArUrl: string;
  rawEnUrl: string;
}

export interface TrainingCourseSection {
  id: TrainingRoleId;
  order: number;
  titleAr: string;
  titleEn: string;
  subtitleAr: string;
  subtitleEn: string;
  accentClass: string;
  badgeClass: string;
  sectionZipUrl: string;
  pdfArUrl: string;
  pdfEnUrl: string;
  pptxArUrl: string;
  pptxEnUrl: string;
  videoUrl: string;
  videoFileName: string;
  slides: TrainingSlideItem[];
}

export const FULL_TRAINING_ZIP_URL = "/traning.zip";
export const TRAINING_README_URL = "/traning/README_START_HERE.md";

function makeSlide(
  roleId: TrainingRoleId,
  stepNumber: number,
  fileName: string,
  routeBadge: string,
  data: {
    titleAr: string;
    titleEn: string;
    summaryAr: string;
    summaryEn: string;
    pointsAr: string[];
    pointsEn: string[];
    expectedResultAr: string;
    expectedResultEn: string;
  },
): TrainingSlideItem {
  return {
    id: `${roleId}_${fileName}`,
    roleId,
    stepNumber,
    routeBadge,
    ...data,
    fileName,
    annotatedArUrl: `/traning/assets/screenshots/annotated/ar/${fileName}`,
    annotatedEnUrl: `/traning/assets/screenshots/annotated/en/${fileName}`,
    rawArUrl: `/traning/assets/screenshots/raw/ar/${fileName}`,
    rawEnUrl: `/traning/assets/screenshots/raw/en/${fileName}`,
  };
}

export const TRAINING_COURSES: TrainingCourseSection[] = [
  {
    id: "01_Manager",
    order: 1,
    titleAr: "دورة المدير العام وإدارة النظام",
    titleEn: "Manager & System Administration",
    subtitleAr: "تسجيل الدخول، لوحة الأقسام، إدارة المستخدمين، طبقات الصلاحيات، وتدقيق الورديات",
    subtitleEn: "Login, Departments Hub, User Creation, Permission Tiers, and Shift Audit",
    accentClass: "from-violet-500/15 to-indigo-500/10 text-violet-700 dark:text-violet-300 border-violet-500/25",
    badgeClass: "bg-violet-500/12 text-violet-700 dark:text-violet-300 border-violet-500/25",
    sectionZipUrl: "/traning/sections/01_Manager.zip",
    pdfArUrl: "/traning/courses/01_Manager/ar/01_Manager_ar.pdf",
    pdfEnUrl: "/traning/courses/01_Manager/en/01_Manager_en.pdf",
    pptxArUrl: "/traning/courses/01_Manager/ar/01_Manager_ar.pptx",
    pptxEnUrl: "/traning/courses/01_Manager/en/01_Manager_en.pptx",
    videoUrl: "/traning/assets/videos/01_Manager_workflow.mp4",
    videoFileName: "01_Manager_workflow.mp4",
    slides: [
      makeSlide("01_Manager", 1, "mgr_01_login.png", "/login", {
        titleAr: "الخطوة 1: تسجيل الدخول الآمن ومعاينة كلمة المرور",
        titleEn: "Step 1: Secure Login & Password Visibility",
        summaryAr: "إدخال بيانات حساب المدير والتحقق من كلمة المرور عبر رمز العين قبل الدخول.",
        summaryEn: "Enter manager credentials and verify password with the eye icon before signing in.",
        pointsAr: [
          "1. حقل اسم المستخدم أو البريد الإلكتروني — أدخل اسم المستخدم المسجل.",
          "2. حقل كلمة المرور مع رمز العين — اضغط رمز العين لإظهار أو إخفاء الرقم السري.",
          "3. زر تسجيل الدخول — ينقلك مباشرة إلى لوحة الأقسام الرئيسية.",
        ],
        pointsEn: [
          "1. Username / Email field — Enter the registered account identifier.",
          "2. Password field with eye toggle — Reveal or mask the password safely.",
          "3. Sign In button — Authenticates and opens the Main Departments Hub.",
        ],
        expectedResultAr: "تأكيد جلسة الدخول وتحميل صلاحيات المدير والانتقال للوحة الأقسام الرئيسية.",
        expectedResultEn: "Session is authenticated and the Main Departments Hub opens immediately.",
      }),
      makeSlide("01_Manager", 2, "mgr_02_departments_hub.png", "/admin", {
        titleAr: "الخطوة 2: استعراض لوحة الأقسام الرئيسية والتنقل",
        titleEn: "Step 2: Navigating the Main Departments Hub",
        summaryAr: "فهم بطاقات الأقسام الرئيسية والوصول السريع للتعريفات والعمليات والتقارير.",
        summaryEn: "Navigate all main ERP modules and jump directly to Definitions, Operations, or Reports.",
        pointsAr: [
          "1. شريط البحث السريع — للبحث الفوري عن أي قسم أو شاشة.",
          "2. تبديل طريقة العرض (شبكي / قائمة) — للتنقل المريح حسب حجم الشاشة.",
          "3. بطاقات الأقسام والروابط الفرعية — تفتح القسم المطلوب مباشرة حسب صلاحية الحساب.",
        ],
        pointsEn: [
          "1. Quick Search bar — Filter departments and subsections instantly.",
          "2. Grid / List view switcher — Adapt layout density for desktop or tablet.",
          "3. Department cards — Access Definitions, Operations, and Reports directly.",
        ],
        expectedResultAr: "تنقل سريع ودقيق بين كافة وحدات النظام الإدارية والتشغيلية.",
        expectedResultEn: "Fast navigation across all management and operational sections.",
      }),
      makeSlide("01_Manager", 3, "mgr_03_users_tier_assign.png", "/admin/hr?tab=users", {
        titleAr: "الخطوة 3: إنشاء مستخدم جديد وإعطاؤه طبقة صلاحية جاهزة",
        titleEn: "Step 3: Creating a User with a Ready Permission Tier",
        summaryAr: "إضافة مستخدم جديد من صفحة المستخدمين وتحديد طبقة صلاحيته الجاهزة فوراً دون العودة لصفحة الصلاحيات.",
        summaryEn: "Create a new staff account and assign a Ready Permission Tier directly during creation.",
        pointsAr: [
          "1. الاسم الكامل وبيانات الحساب — أدخل اسم الموظف واسم المستخدم والبريد والرقم السري.",
          "2. قائمة «طبقة الصلاحية الجاهزة *» — اختر الطبقة المطلوبة ليحصل المستخدم على كافة صلاحياتها تلقائياً.",
          "3. زر حفظ المستخدم — يفعّل الحساب والطبقة المختارة فوراً.",
        ],
        pointsEn: [
          "1. Full Name & Credentials — Enter full name, unique username, email, and password.",
          "2. Ready Permission Tier dropdown — Assign a pre-configured tier automatically.",
          "3. Save User button — Creates the account with all tier permissions active.",
        ],
        expectedResultAr: "إنشاء المستخدم بمنحه كافة صلاحيات الطبقة الجاهزة مباشرة دون فتح صفحة الصلاحيات.",
        expectedResultEn: "User account is created and inherits all chosen tier permissions immediately.",
      }),
      makeSlide("01_Manager", 4, "mgr_04_permissions_tiers.png", "/admin/hr?tab=permissions", {
        titleAr: "الخطوة 4: استوديو طبقات الصلاحيات (بدون مستخدمين)",
        titleEn: "Step 4: Permission Tiers Studio",
        summaryAr: "إدارة طبقات الصلاحيات الجاهزة فقط: إنشاء طبقة جديدة، تعديل خصائصها، أو حذفها مع حماية حسابات المدير.",
        summaryEn: "Manage Permission Tiers cleanly: create new tiers, customize rights, or delete tiers.",
        pointsAr: [
          "1. قائمة طبقات الصلاحيات الحالية — اختر أي طبقة لعرض وتعديل صلاحياتها.",
          "2. زر إنشاء طبقة صلاحية جديدة — لتعريف دور وظيفي جديد بخصائص مخصصة.",
          "3. شجرة الصلاحيات — تشمل صلاحية إظهار مربع الورديات المفتوحة للمطعم والحديقة.",
        ],
        pointsEn: [
          "1. Existing Permission Tiers list — Select any tier to inspect or edit.",
          "2. New Tier button — Create a custom permission template.",
          "3. Permissions tree — Includes Open Shifts Box visibility for Restaurant and Park.",
        ],
        expectedResultAr: "تنظيم كامل لطبقات الصلاحيات دون التأثير على دخول المدير أو البيانات.",
        expectedResultEn: "Centralized tier management without risking admin sign-in lockout.",
      }),
      makeSlide("01_Manager", 5, "mgr_05_permissions_save.png", "/admin/hr?tab=permissions", {
        titleAr: "الخطوة 5: حفظ التعديلات أو تجاهلها مع التأكيد",
        titleEn: "Step 5: Saving or Discarding Permission Changes",
        summaryAr: "مراجعة التعديلات غير المحفوظة وتأكيد الحفظ أو التجاهل قبل المغادرة.",
        summaryEn: "Review pending permission changes and confirm Save or Discard safely.",
        pointsAr: [
          "1. زر حفظ التعديلات — يظهر نافذة تأكيد قبل اعتماد التغييرات في الطبقة.",
          "2. زر تجاهل التعديلات — يعيد الطبقة لآخر حالة محفوظة بعد التأكيد.",
          "3. مؤشر التعديلات المعلّقة — ينبّهك بوجود تغييرات لم تُحفظ بعد.",
        ],
        pointsEn: [
          "1. Save Changes button — Opens confirmation dialog before persisting updates.",
          "2. Discard Changes button — Reverts unsaved edits after confirmation.",
          "3. Unsaved status bar — Highlights pending modifications clearly.",
        ],
        expectedResultAr: "اعتماد أو التراجع عن تعديلات الصلاحيات بأمان كامل دون أخطاء غير مقصودة.",
        expectedResultEn: "Permission changes are safely persisted or reverted with explicit confirmation.",
      }),
      makeSlide("01_Manager", 6, "mgr_06_shift_audit.png", "/admin?tab=shift_audit", {
        titleAr: "الخطوة 6: تدقيق الورديات ومراقبة سجل العمليات",
        titleEn: "Step 6: Shift Audit & Operations Monitoring",
        summaryAr: "مراجعة ورديات المطعم والحديقة وسجل التدقيق الشامل لمساءلة العمليات المالية.",
        summaryEn: "Audit restaurant & park cashier shifts and inspect operational activity logs.",
        pointsAr: [
          "1. تبويب تدقيق ومطابقة الورديات — لمتابعة الفروقات النقدية وحالة الإغلاق.",
          "2. سجل العمليات الرقابي — يعرض كل عملية ومستخدمها وتوقيتها بدقة.",
          "3. تقارير التدقيق والطباعة — لإصدار كشوفات مراجعة للإدارة.",
        ],
        pointsEn: [
          "1. Shift Audit & Matching — Inspect shift totals, variances, and closure status.",
          "2. Live Operations Audit Log — Review timestamped user actions across modules.",
          "3. Printable Audit Reports — Export management summaries on demand.",
        ],
        expectedResultAr: "رقابة إدارية شاملة على كل الورديات والعمليات المالية والتشغيلية.",
        expectedResultEn: "Complete supervisory visibility into shifts and financial operations.",
      }),
    ],
  },
  {
    id: "02_Cashier",
    order: 2,
    titleAr: "دورة الكاشير — المطعم والحديقة",
    titleEn: "Cashier — Restaurant & Park POS",
    subtitleAr: "فتح الوردية، نقطة بيع المطعم، السلة والدفع، خزينة الكاشير، ونقطة بيع تذاكر الحديقة",
    subtitleEn: "Shift Opening, Restaurant POS, Checkout & Payment, Treasury, and Park Tickets POS",
    accentClass: "from-emerald-500/15 to-teal-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25",
    badgeClass: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25",
    sectionZipUrl: "/traning/sections/02_Cashier.zip",
    pdfArUrl: "/traning/courses/02_Cashier/ar/02_Cashier_ar.pdf",
    pdfEnUrl: "/traning/courses/02_Cashier/en/02_Cashier_en.pdf",
    pptxArUrl: "/traning/courses/02_Cashier/ar/02_Cashier_ar.pptx",
    pptxEnUrl: "/traning/courses/02_Cashier/en/02_Cashier_en.pptx",
    videoUrl: "/traning/assets/videos/02_Cashier_workflow.mp4",
    videoFileName: "02_Cashier_workflow.mp4",
    slides: [
      makeSlide("02_Cashier", 1, "pos_01_shift_gate.png", "/admin/restaurant", {
        titleAr: "الخطوة 1: فتح وردية جديدة وتعبئة بيانات العهدة",
        titleEn: "Step 1: Opening a New Cashier Shift",
        summaryAr: "إدخال اسم الوردية والعملة والرصيد الافتتاحي قبل بدء استلام الطلبات.",
        summaryEn: "Enter shift name, currency, opening balance, and notes to start the shift.",
        pointsAr: [
          "1. اسم الوردية — أدخل اسماً واضحاً للوردية (مثل: وردية صباحية).",
          "2. العملة والرصيد الافتتاحي — حدد عملة الدرج والمبلغ النقدي الافتتاحي.",
          "3. ملاحظات وزر فتح الوردية — يفتح الوردية وينقل الكاشير مباشرة لشاشة البيع.",
        ],
        pointsEn: [
          "1. Shift Name — Enter a clear shift label (e.g. Morning Shift).",
          "2. Currency & Opening Balance — Confirm drawer currency and opening cash.",
          "3. Notes & Open Shift button — Starts the shift and launches the POS.",
        ],
        expectedResultAr: "تسجيل الوردية المفتوحة باسم الكاشير وتفعيل شاشة نقطة البيع.",
        expectedResultEn: "Shift opens under the cashier account and POS becomes active.",
      }),
      makeSlide("02_Cashier", 2, "pos_02_order_cart.png", "/pos", {
        titleAr: "الخطوة 2: شاشة كاشير المطعم واختيار الأصناف",
        titleEn: "Step 2: Restaurant POS & Selecting Items",
        summaryAr: "البحث عن الأصناف أو تصفح التصنيفات وضبط العملة وإضافة الوجبات للسلة.",
        summaryEn: "Search products, switch currency/rates, and add configured items to the cart.",
        pointsAr: [
          "1. شريط البحث السريع — للبحث الفوري عن أي صنف بالاسم.",
          "2. شريط العملة وسعر الصرف — لاختيار عملة الفاتورة (USD / SSP / EGP).",
          "3. زر «+ إضافة للطلب» — لاختيار الحجم والإضافات وإدراج الصنف في السلة.",
          "4. زر سلة الطلبات — يفتح نافذة المراجعة وإتمام الدفع.",
        ],
        pointsEn: [
          "1. Quick Search bar — Find menu items immediately.",
          "2. Currency & Exchange Rate switcher — Lock order currency (USD/SSP/EGP).",
          "3. Add to Order button — Pick options/additions and add item to cart.",
          "4. Cart button — Opens review drawer and checkout.",
        ],
        expectedResultAr: "إضافة الأصناف المختارة بدقة مع حساب الأسعار والعملة المختارة.",
        expectedResultEn: "Selected items appear in the cart with accurate currency totals.",
      }),
      makeSlide("02_Cashier", 3, "pos_03_payment_checkout.png", "/pos", {
        titleAr: "الخطوة 3: مراجعة السلة واختيار طريقة الدفع وإصدار الفاتورة",
        titleEn: "Step 3: Cart Review, Payment Method & Receipt",
        summaryAr: "التحقق من الكميات والإجمالي واختيار طريقة الدفع وإصدار الإيصال.",
        summaryEn: "Verify quantities and totals, choose payment method, and print receipt.",
        pointsAr: [
          "1. مراجعة الكميات — زيادة أو تقليل الكمية أو حذف صنف قبل الدفع.",
          "2. اختيار نوع الطلب وطريقة الدفع — نقدي / بطاقة / محفظة إلكترونية.",
          "3. زر إتمام الطلب والطباعة — يسجل الفاتورة ويصدر إيصال العميل.",
        ],
        pointsEn: [
          "1. Quantity controls — Adjust item quantities or remove lines.",
          "2. Order type & Payment method — Cash, Card, or Mobile Wallet.",
          "3. Complete Order & Print — Records payment and issues receipt.",
        ],
        expectedResultAr: "تسجيل الفاتورة تلقائياً في مبيعات الوردية وطباعة الإيصال.",
        expectedResultEn: "Invoice is recorded into shift sales and customer receipt prints.",
      }),
      makeSlide("02_Cashier", 4, "pos_04_cashier_treasury.png", "/cashier-treasury", {
        titleAr: "الخطوة 4: متابعة خزينة الكاشير ومسؤولية التسليم",
        titleEn: "Step 4: Cashier Treasury & Shift Handover",
        summaryAr: "مراجعة ملخص المبيعات والنقدية وتسليم الوردية للمشرف أو المدير للإغلاق.",
        summaryEn: "Review shift cash summary and hand over to manager/supervisor for closing.",
        pointsAr: [
          "1. ملخص النقدية والمبيعات — راجع إجمالي الوردية قبل التسليم.",
          "2. مسؤولية التسليم — الكاشير يفتح الوردية ويسلم العهدة، بينما الإغلاق الرسمي من صلاحية المدير أو المشرف.",
        ],
        pointsEn: [
          "1. Shift Cash Summary — Verify totals by payment method before handover.",
          "2. Handover Responsibility — Cashiers open shifts; managers/supervisors perform official shift closing.",
        ],
        expectedResultAr: "تسليم دقيق ومنظم لعهدة الوردية دون فروقات.",
        expectedResultEn: "Accurate and transparent shift handover to management.",
      }),
      makeSlide("02_Cashier", 5, "pos_05_park_pos.png", "/admin/park", {
        titleAr: "الخطوة 5: شاشة كاشير تذاكر الحديقة",
        titleEn: "Step 5: Park Tickets POS",
        summaryAr: "اختيار فئات التذاكر والكميات والعملة وإتمام بيع التذاكر وإصدار الإيصال.",
        summaryEn: "Select ticket categories, quantities, currency, payment method, and issue receipt.",
        pointsAr: [
          "1. فئات تذاكر الحديقة — اختر فئة التذكرة وحدد العدد المطلوب.",
          "2. مراجعة الإجمالي والعملة — تأكد من السعر الإجمالي قبل التأكيد.",
          "3. إتمام البيع وإصدار التذكرة — يسجل العملية ضمن وردية الحديقة النشطة.",
        ],
        pointsEn: [
          "1. Ticket Categories — Pick ticket type and desired quantity.",
          "2. Verify Price & Currency — Confirm total before checkout.",
          "3. Complete Sale & Print — Records transaction in active park shift.",
        ],
        expectedResultAr: "إصدار تذاكر الحديقة وتسجيل إيرادها في الوردية النشطة.",
        expectedResultEn: "Park tickets are issued and revenue is logged in the shift.",
      }),
    ],
  },
  {
    id: "03_Captain",
    order: 3,
    titleAr: "دورة كابتن الصالة والطاولات",
    titleEn: "Dining Hall Captain & Tables",
    subtitleAr: "خريطة الطاولات، فتح طلبات الطاولة، الإرسال للمطبخ، ومتابعة الطلبات الجاهزة",
    subtitleEn: "Floor Table Map, Creating Table Orders, Kitchen Dispatch & Ready Delivery",
    accentClass: "from-purple-500/15 to-fuchsia-500/10 text-purple-700 dark:text-purple-300 border-purple-500/25",
    badgeClass: "bg-purple-500/12 text-purple-700 dark:text-purple-300 border-purple-500/25",
    sectionZipUrl: "/traning/sections/03_Captain.zip",
    pdfArUrl: "/traning/courses/03_Captain/ar/03_Captain_ar.pdf",
    pdfEnUrl: "/traning/courses/03_Captain/en/03_Captain_en.pdf",
    pptxArUrl: "/traning/courses/03_Captain/ar/03_Captain_ar.pptx",
    pptxEnUrl: "/traning/courses/03_Captain/en/03_Captain_en.pptx",
    videoUrl: "/traning/assets/videos/03_Captain_workflow.mp4",
    videoFileName: "03_Captain_workflow.mp4",
    slides: [
      makeSlide("03_Captain", 1, "cap_01_tables_floor.png", "/captain", {
        titleAr: "الخطوة 1: خريطة الطاولات وحالات الصالة المباشرة",
        titleEn: "Step 1: Live Dining Hall Table Map",
        summaryAr: "متابعة الطاولات المتاحة والمشغولة والمحجوزة وبدء طلب جديد بضغطة واحدة.",
        summaryEn: "Monitor available, occupied, and reserved tables and open a table order.",
        pointsAr: [
          "1. بطاقات الطاولات المرقمة — ألوان واضحة تميز الحالة (متاح / مشغول / محجوز / تنظيف).",
          "2. مؤشر الطلبات النشطة والوقت المنقضي — لمتابعة سرعة الخدمة.",
          "3. رمز QR وفتح الطلب — اضغط على الطاولة لإضافة الأصناف أو استعراض الفاتورة.",
        ],
        pointsEn: [
          "1. Numbered Table Cards — Clear color coding for Available, Occupied, Reserved, Cleaning.",
          "2. Active Order Timers — Track dining duration and service speed.",
          "3. Open Table & QR Controls — Tap any table to start or update an order.",
        ],
        expectedResultAr: "رؤية لحظية لحالة الصالة كاملة وسرعة استجابة لطلبات الضيوف.",
        expectedResultEn: "Real-time floor overview and rapid guest order entry.",
      }),
      makeSlide("03_Captain", 2, "cap_02_captain_order.png", "/captain", {
        titleAr: "الخطوة 2: تسجيل طلب الطاولة وإرساله للمطبخ والكاشير",
        titleEn: "Step 2: Entering Table Order & Sending to Kitchen",
        summaryAr: "اختيار الوجبات وكتابة ملاحظات الطهي وإرسال الطلب مباشرة لشاشة المطبخ.",
        summaryEn: "Select items, attach special cooking notes, and dispatch straight to the kitchen.",
        pointsAr: [
          "1. اختيار الأصناف وتحديد الإضافات — مع كتابة ملاحظات الضيف بوضوح.",
          "2. مراجعة ملخص طلب الطاولة — قبل التأكيد النهائي.",
          "3. زر إرسال للمطبخ — يظهر الطلب فوراً على شاشة الفرن والمطبخ (KDS).",
        ],
        pointsEn: [
          "1. Select Menu Items & Notes — Add guest preferences and modifiers.",
          "2. Review Table Summary — Verify counts and table number.",
          "3. Send to Kitchen button — Dispatches live ticket to the KDS screen.",
        ],
        expectedResultAr: "وصول الطلب لحظياً للمطبخ وتحديث حالة الطاولة إلى مشغولة.",
        expectedResultEn: "Order arrives immediately on KDS and table updates to occupied.",
      }),
      makeSlide("03_Captain", 3, "cap_03_ready_delivery.png", "/captain", {
        titleAr: "الخطوة 3: استلام إشعار الجاهزية وتقديم الطلب للضيف",
        titleEn: "Step 3: Ready Notifications & Serving Guests",
        summaryAr: "متابعة إشعارات المطبخ عند جاهزية الأصناف وتأكيد التسليم للطاولة.",
        summaryEn: "Track kitchen ready alerts and confirm delivery to the guest table.",
        pointsAr: [
          "1. تنبيهات الطلبات الجاهزة — إشعار بصري وصوتي فور تجهيز المطبخ للطلب.",
          "2. تأكيد التقديم وتحويل الحساب للكاشير — لإنهاء الطلب بسلاسة.",
        ],
        pointsEn: [
          "1. Ready Alerts — Visual & audio notification once kitchen marks order ready.",
          "2. Confirm Delivery & Cashier Handover — Smooth transition to payment.",
        ],
        expectedResultAr: "تقديم الطلبات ساخنة في وقتها وتحديث حالة الطاولة بدقة.",
        expectedResultEn: "Timely table service and accurate order completion tracking.",
      }),
    ],
  },
  {
    id: "04_Accountant",
    order: 4,
    titleAr: "دورة المحاسب والإدارة المالية",
    titleEn: "Accountant & Financial Management",
    subtitleAr: "دليل الحسابات، السندات المالية، قيود اليومية، ميزان المراجعة والتقارير",
    subtitleEn: "Financial Hub, Vouchers, Journal Entries, Trial Balance & Financial Reports",
    accentClass: "from-blue-500/15 to-cyan-500/10 text-blue-700 dark:text-blue-300 border-blue-500/25",
    badgeClass: "bg-blue-500/12 text-blue-700 dark:text-blue-300 border-blue-500/25",
    sectionZipUrl: "/traning/sections/04_Accountant.zip",
    pdfArUrl: "/traning/courses/04_Accountant/ar/04_Accountant_ar.pdf",
    pdfEnUrl: "/traning/courses/04_Accountant/en/04_Accountant_en.pdf",
    pptxArUrl: "/traning/courses/04_Accountant/ar/04_Accountant_ar.pptx",
    pptxEnUrl: "/traning/courses/04_Accountant/en/04_Accountant_en.pptx",
    videoUrl: "/traning/assets/videos/04_Accountant_workflow.mp4",
    videoFileName: "04_Accountant_workflow.mp4",
    slides: [
      makeSlide("04_Accountant", 1, "fin_01_ledger_hub.png", "/admin/ledger", {
        titleAr: "الخطوة 1: لوحة الإدارة المالية والأقسام المحاسبية",
        titleEn: "Step 1: Financial Management Hub",
        summaryAr: "الوصول إلى دليل الحسابات، الخزائن، السندات، القيود، والقوائم المالية.",
        summaryEn: "Access Chart of Accounts, Treasuries, Vouchers, Journal Entries, and Statements.",
        pointsAr: [
          "1. التعريفات المالية — شجرة الحسابات، الخزائن والبنوك، الموردون والعملاء.",
          "2. العمليات المحاسبية — سندات القبض والصرف وقيود اليومية والتحويلات.",
          "3. التقارير الختامية — ميزان المراجعة، الأستاذ العام، قائمة الدخل والميزانية.",
        ],
        pointsEn: [
          "1. Definitions — Chart of Accounts, Treasuries, Suppliers & Customers.",
          "2. Operations — Receipt/Payment Vouchers, Journal Entries & Transfers.",
          "3. Reports — Trial Balance, General Ledger, Income Statement & Balance Sheet.",
        ],
        expectedResultAr: "تنظيم كامل للحركة المحاسبية والرقابة على كافة الحسابات.",
        expectedResultEn: "Structured access to all accounting workflows and ledgers.",
      }),
      makeSlide("04_Accountant", 2, "fin_02_vouchers.png", "/admin/ledger?tab=vouchers", {
        titleAr: "الخطوة 2: إصدار سندات القبض والصرف الموثقة",
        titleEn: "Step 2: Issuing Receipt & Payment Vouchers",
        summaryAr: "تسجيل السندات المالية وربطها بالخزينة والحساب المقابل ومركز التكلفة.",
        summaryEn: "Create receipt or payment vouchers linked to treasury, ledger account, and cost center.",
        pointsAr: [
          "1. نوع السند والعملة والمبلغ — قبض أو صرف مع تحديد الخزينة.",
          "2. الحساب المقابل والبيان — لضمان القيد المحاسبي المزدوج التلقائي.",
          "3. حفظ وطباعة السند — يرحّل الأثر المالي فوراً للخزينة والأستاذ العام.",
        ],
        pointsEn: [
          "1. Voucher Type, Currency & Amount — Receipt or Payment with treasury.",
          "2. Counter Account & Description — Automatic double-entry posting.",
          "3. Save & Print Voucher — Immediately updates treasury and ledger balances.",
        ],
        expectedResultAr: "ترحيل السند المالي وإصدار قيد اليومية المرتبط به تلقائياً.",
        expectedResultEn: "Voucher posts automatically to treasury and general ledger.",
      }),
      makeSlide("04_Accountant", 3, "fin_03_journal_entries.png", "/admin/ledger?tab=journal", {
        titleAr: "الخطوة 3: إنشاء ومراجعة قيود اليومية المتوازنة",
        titleEn: "Step 3: Creating Balanced Journal Entries",
        summaryAr: "إدخال أطراف القيد المدين والدائن والتحقق من التوازن المحاسبي قبل الترحيل.",
        summaryEn: "Enter debit and credit lines and verify zero balance difference before posting.",
        pointsAr: [
          "1. سطور القيد (مدين / دائن) — اختر الحساب وأدخل القيمة والبيان.",
          "2. مؤشر التوازن المحاسبي — يمنع ترحيل أي قيد غير متوازن.",
          "3. زر حفظ وترحيل القيد — يدرج القيد في دفتر اليومية والأستاذ العام.",
        ],
        pointsEn: [
          "1. Debit & Credit Lines — Select accounts, amounts, and line memos.",
          "2. Balance Guard — Enforces exact debit = credit balance before posting.",
          "3. Post Entry button — Saves verified entry into General Journal.",
        ],
        expectedResultAr: "تسجيل قيود محاسبية سليمة ومتوازنة 100%.",
        expectedResultEn: "Balanced, audit-ready journal entry posted cleanly.",
      }),
      makeSlide("04_Accountant", 4, "fin_04_reports_export.png", "/admin/ledger?tab=reports", {
        titleAr: "الخطوة 4: استخراج التقارير المالية (ميزان المراجعة والطباعة و Excel)",
        titleEn: "Step 4: Generating Financial Reports (Trial Balance, Print & Excel)",
        summaryAr: "تحديد الفترة المحاسبية ومراجعة الأرصدة متعددة المستويات والطباعة أو التصدير لـ Excel.",
        summaryEn: "Select reporting period, inspect multi-level balances, and print or export Excel.",
        pointsAr: [
          "1. زر طباعة ميزان المراجعة العام — يصدر كشفاً جاهزاً للطباعة بالليزر.",
          "2. زر تصدير Excel — يحمّل جدول التقرير الكامل للمراجعة والتدقيق.",
          "3. جدول الأرصدة التفصيلي — الرصيد الافتتاحي، حركة الفترة، والمجاميع الختامية.",
        ],
        pointsEn: [
          "1. Print Comprehensive Trial Balance — Generates clean laser-print report.",
          "2. Export Excel button — Downloads full financial dataset for audit.",
          "3. Multi-level Ledger Grid — Opening balance, period movements, and closing balances.",
        ],
        expectedResultAr: "إصدار تقارير مالية دقيقة وجاهزة للاعتماد الإداري والمراجعة.",
        expectedResultEn: "Accurate financial statements produced on demand for any period.",
      }),
    ],
  },
  {
    id: "05_Kitchen",
    order: 5,
    titleAr: "دورة المطبخ والفرن (KDS)",
    titleEn: "Kitchen & Oven Display (KDS)",
    subtitleAr: "متابعة شاشة طلبات المطبخ، عرض الوصفات والمقادير ومسببات الحساسية، وتأكيد الجاهزية",
    subtitleEn: "Live KDS Ticket Queue, Recipe & Allergen Modal, and Preparation Status Updates",
    accentClass: "from-amber-500/15 to-orange-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25",
    badgeClass: "bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25",
    sectionZipUrl: "/traning/sections/05_Kitchen.zip",
    pdfArUrl: "/traning/courses/05_Kitchen/ar/05_Kitchen_ar.pdf",
    pdfEnUrl: "/traning/courses/05_Kitchen/en/05_Kitchen_en.pdf",
    pptxArUrl: "/traning/courses/05_Kitchen/ar/05_Kitchen_ar.pptx",
    pptxEnUrl: "/traning/courses/05_Kitchen/en/05_Kitchen_en.pptx",
    videoUrl: "/traning/assets/videos/05_Kitchen_workflow.mp4",
    videoFileName: "05_Kitchen_workflow.mp4",
    slides: [
      makeSlide("05_Kitchen", 1, "kit_01_kds_board.png", "/oven", {
        titleAr: "الخطوة 1: لوحة طلبات المطبخ والفرن المباشرة",
        titleEn: "Step 1: Live Kitchen & Oven Ticket Board",
        summaryAr: "استقبال طلبات الصالة والكاشير فورياً مع مؤقت التحضير وملاحظات الطهي.",
        summaryEn: "Receive live floor and POS orders with elapsed timers and preparation notes.",
        pointsAr: [
          "1. بطاقات الطلبات النشطة — تعرض رقم الطاولة والأصناف والكميات والملاحظات.",
          "2. مؤقت الانتظار — يوضح زمن التحضير لضبط سرعة الخدمة.",
          "3. زر جاهز للتقديم — يرسل إشعاراً فورياً للكابتن والكاشير.",
        ],
        pointsEn: [
          "1. Live Order Tickets — Show table number, quantities, and cooking notes.",
          "2. Preparation Timer — Monitors turnaround speed for every ticket.",
          "3. Mark Ready button — Alerts dining captain and cashier immediately.",
        ],
        expectedResultAr: "تنسيق لحظي بين المطبخ والصالة دون أوراق أو تأخير.",
        expectedResultEn: "Seamless real-time kitchen-to-floor coordination.",
      }),
      makeSlide("05_Kitchen", 2, "kit_02_recipe_modal.png", "/oven", {
        titleAr: "الخطوة 2: عرض الوصفة المعيارية والمقادير ومسببات الحساسية",
        titleEn: "Step 2: Viewing Standard Recipe, Weights & Allergens",
        summaryAr: "فتح نافذة مكونات الصنف لمراجعة الأوزان بالجرام وخطوات التحضير وتحذيرات الحساسية.",
        summaryEn: "Open the recipe dialog to verify gram weights, prep steps, and allergen alerts.",
        pointsAr: [
          "1. جدول المكونات والأوزان الدقيقة — يضمن ثبات الطعم وتكلفة الطعام.",
          "2. خطوات التحضير المعيارية — لضمان جودة موحدة لكل طبق.",
          "3. شارات مسببات الحساسية — تحذير واضح باللون الأحمر لحماية الضيوف.",
        ],
        pointsEn: [
          "1. Exact Ingredient Weights — Maintains consistent taste and food cost.",
          "2. Preparation Steps — Standardizes execution across shifts.",
          "3. Allergen Badges — Clear red warnings to keep guests safe.",
        ],
        expectedResultAr: "تحضير الأطباق بدقة معيارية عالية والتزام كامل بسلامة الغذاء.",
        expectedResultEn: "Consistent dish quality and strict allergen compliance.",
      }),
    ],
  },
  {
    id: "06_Inventory",
    order: 6,
    titleAr: "دورة المخزون والمستودعات",
    titleEn: "Inventory & Warehouse Control",
    subtitleAr: "أرصدة الخامات وحد الطلب، التحويلات المخزنية، المشتريات، وتسجيل الهالك",
    subtitleEn: "Stock Overview & Low-Stock Alerts, Warehouse Transfers, Purchases & Waste Control",
    accentClass: "from-sky-500/15 to-teal-500/10 text-sky-700 dark:text-sky-300 border-sky-500/25",
    badgeClass: "bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25",
    sectionZipUrl: "/traning/sections/06_Inventory.zip",
    pdfArUrl: "/traning/courses/06_Inventory/ar/06_Inventory_ar.pdf",
    pdfEnUrl: "/traning/courses/06_Inventory/en/06_Inventory_en.pdf",
    pptxArUrl: "/traning/courses/06_Inventory/ar/06_Inventory_ar.pptx",
    pptxEnUrl: "/traning/courses/06_Inventory/en/06_Inventory_en.pptx",
    videoUrl: "/traning/assets/videos/06_Inventory_workflow.mp4",
    videoFileName: "06_Inventory_workflow.mp4",
    slides: [
      makeSlide("06_Inventory", 1, "inv_01_stock_overview.png", "/admin/inventory?tab=stock", {
        titleAr: "الخطوة 1: استعراض أرصدة المخزون وتنبيهات النواقص",
        titleEn: "Step 1: Stock Overview & Low-Stock Alerts",
        summaryAr: "متابعة الكميات المتاحة والتكلفة وحد الطلب لكل خامة في المستودع.",
        summaryEn: "Monitor available stock levels, unit costs, and minimum threshold alerts.",
        pointsAr: [
          "1. جدول الخامات والأرصدة — يعرض الكمية المتاحة، الوحدة، والتكلفة.",
          "2. شارات النواقص ونفاد الرصيد — تبرز الأصناف التي وصلت لحد الطلب.",
          "3. البحث والتصفية السريعة — لتحديد أي صنف مخزني فوراً.",
        ],
        pointsEn: [
          "1. Stock Ledger Table — Shows current quantity, unit, and unit cost.",
          "2. Low-Stock & Out-of-Stock Badges — Highlight items needing reorder.",
          "3. Quick Search & Filters — Locate raw materials immediately.",
        ],
        expectedResultAr: "رؤية دقيقة لحالة المخزون ومنع توقف التشغيل بسبب نفاد الخامات.",
        expectedResultEn: "Accurate stock visibility that prevents operational shortages.",
      }),
      makeSlide("06_Inventory", 2, "inv_02_transfers.png", "/admin/inventory?tab=transfers", {
        titleAr: "الخطوة 2: التحويلات المخزنية والصرف للمطبخ",
        titleEn: "Step 2: Warehouse Transfers & Kitchen Issue",
        summaryAr: "نقل الخامات بين المستودع الرئيسي ومخزن المطبخ بأذون صرف موثقة.",
        summaryEn: "Transfer materials between main warehouse and kitchen with documented vouchers.",
        pointsAr: [
          "1. تحديد المستودع المصدر والمستودع المستلم — لضبط العهدة.",
          "2. اختيار الأصناف والكميات المصروفة — يخصم من المصدر ويضيف للمستلم تلقائياً.",
        ],
        pointsEn: [
          "1. Source & Destination Warehouses — Maintains clear custody.",
          "2. Items & Quantities — Automatically deducts source and credits destination.",
        ],
        expectedResultAr: "حركة مخزنية موثقة وتحديث فوري لأرصدة جميع المستودعات.",
        expectedResultEn: "Auditable transfer log and instant multi-warehouse balance update.",
      }),
      makeSlide("06_Inventory", 3, "inv_03_purchases_waste.png", "/admin/inventory?tab=purchases", {
        titleAr: "الخطوة 3: فواتير المشتريات وتسجيل الهالك والتسويات",
        titleEn: "Step 3: Purchase Invoices & Waste Recording",
        summaryAr: "إدخال توريدات الموردين وتسجيل الهالك والتالف لحساب التكلفة الفعلية بدقة.",
        summaryEn: "Record supplier purchases and log waste/spoilage for accurate cost accounting.",
        pointsAr: [
          "1. فواتير المشتريات والتوريد — ترفع أرصدة المستودع وتحدث متوسط التكلفة.",
          "2. تسجيل الهالك والتسويات الجردية — يوثق السبب والكمية ويخصمها من الرصيد.",
        ],
        pointsEn: [
          "1. Purchase Invoices — Increases stock balances and updates unit cost.",
          "2. Waste & Adjustments — Documents reason and deducts spoiled quantity.",
        ],
        expectedResultAr: "ضبط كامل لتكلفة المخزون وتقليل الفاقد التشغيلي.",
        expectedResultEn: "Tight inventory cost control and reduced operational waste.",
      }),
    ],
  },
];

export const ALL_TRAINING_SLIDES: TrainingSlideItem[] = TRAINING_COURSES.flatMap(
  (course) => course.slides,
);

export function getSlideImageUrl(
  slide: TrainingSlideItem,
  lang: TrainingLanguage,
  annotated: boolean,
): string {
  if (annotated) {
    return lang === "ar" ? slide.annotatedArUrl : slide.annotatedEnUrl;
  }
  return lang === "ar" ? slide.rawArUrl : slide.rawEnUrl;
}
