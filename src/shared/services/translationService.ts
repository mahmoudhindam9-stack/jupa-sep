export type AppLanguage = "ar" | "en";

// Comprehensive Dictionary for the Entire ERP & POS Suite
export const AR_TO_EN_DICTIONARY: Record<string, string> = {
  // Brand & Application Names
  "نظام إدارة المطاعم والمحاسبة ERP": "Restaurant & Accounting ERP System",
  "نظام الإدارة المتكامل": "Integrated Management System",
  "نظام Restocash المتكامل": "Restocash Integrated System",
  "إدارة المطعم (البرنامج الشامل)": "Restaurant Management (Full Suite)",
  "إدارة المول والحديقة": "Mall & Park Management",
  "تصميم وإدارة الإيصالات والسندات": "Receipts & Vouchers Designer",
  "المستخدمين وحساباتهم": "Users & Access Accounts",
  "شاشة المطبخ والتحضير": "Kitchen & Prep Screen",
  "شاشة الكابتن": "Captain Ordering Screen",
  "نقطة بيع المطعم": "Restaurant POS",
  "نقطة بيع تذاكر الحديقة": "Park Tickets POS",
  "العودة لنقطة البيع": "Back to POS",
  "العودة للمطعم": "Back to Restaurant",
  "العودة للرئيسية": "Back to Home",
  "فتح القائمة الجانبية": "Open Sidebar Menu",
  "عملة عرض اللوحة:": "Display Currency:",
  "عملة العرض:": "Display Currency:",
  "لغة التطبيق:": "App Language:",
  "خيارات المطور": "Developer Options",
  "تسجيل الخروج": "Sign Out",
  "تسجيل الدخول": "Sign In",

  // Navigation Items
  "لوحة التحكم": "Dashboard",
  "لوحة الإدارة": "Admin Panel",
  "لوحة التحكم الرئيسية": "Main Control Panel",
  الرئيسية: "Home / Dashboard",
  "إدارة المطعم": "Restaurant",
  "إدارة الحديقة": "Park Management",
  "إدارة الخزائن": "Treasuries",
  "إدارة الحسابات": "Accounts",
  "حساب الأستاذ": "General Ledger",
  "الموارد البشرية": "HR",
  "إدارة الموارد البشرية": "Human Resources",
  "إدارة المخزون": "Inventory",
  "إدارة الطاولات": "Tables Management",
  "إدارة المنيو": "Menu Management",
  التقارير: "Reports",
  "التقارير المالية": "Financial Reports",
  المستخدمين: "Users",
  المخازن: "Warehouses",
  الموردين: "Suppliers",
  المشتريات: "Purchases",

  // General Controls & Actions
  "بحث بالسرعة (تاريخ، رقم قيد MM/NN، رقم فاتورة)...":
    "Quick search (Date, Journal #, Invoice #)...",
  "بحث بالسرعة": "Quick Search",
  "بحث سريع...": "Quick search...",
  "بحث...": "Search...",
  بحث: "Search",
  تصفية: "Filter",
  "حفظ التغييرات": "Save Changes",
  "حفظ البيانات": "Save Data",
  حفظ: "Save",
  إلغاء: "Cancel",
  تعديل: "Edit",
  حذف: "Delete",
  "إضافة جديد": "Add New",
  إضافة: "Add",
  تأكيد: "Confirm",
  "إغلاق النافذة": "Close Window",
  إغلاق: "Close",
  "طباعة المستند": "Print Document",
  "طباعة التقرير": "Print Report",
  "طباعة الفاتورة": "Print Invoice",
  "طباعة الإيصال": "Print Receipt",
  "طباعة السند": "Print Voucher",
  طباعة: "Print",
  "تصدير Excel": "Export Excel",
  "تصدير PDF": "Export PDF",
  تصدير: "Export",
  استيراد: "Import",
  تحديث: "Refresh",
  "عرض التفاصيل": "View Details",
  "عرض السجل:": "View Log:",
  عرض: "View",
  معاينة: "Preview",
  تفاصيل: "Details",
  الإجراءات: "Actions",
  العمليات: "Operations",
  الحالة: "Status",
  الكل: "All",
  التاريخ: "Date",
  الوقت: "Time",
  العملة: "Currency",
  المبلغ: "Amount",
  الإجمالي: "Total",
  المجموع: "Total",
  "المجموع الفرعي": "Subtotal",
  الضريبة: "Tax",
  الخصم: "Discount",
  الصافي: "Net",
  الرصيد: "Balance",
  ملاحظات: "Notes",
  البيان: "Description / Memo",
  العميل: "Customer",
  المورد: "Supplier",
  الموظف: "Employee",
  الكاشير: "Cashier",
  "اسم الكاشير": "Cashier Name",
  "أمين الصندوق": "Cashier",
  "رقم الهاتف": "Phone Number",
  العنوان: "Address",
  "البريد الإلكتروني": "Email",

  // Dates & Presets
  "تحديد التاريخ من التقويم": "Pick Date from Calendar",
  "تصفية حسب التاريخ": "Filter by Date",
  "مسح تصفية التاريخ": "Clear Date Filter",
  "مسح التاريخ": "Clear Date",
  مسح: "Clear",
  اليوم: "Today",
  أمس: "Yesterday",
  "هذا الأسبوع": "This Week",
  "هذا الشهر": "This Month",
  "الشهر السابق": "Last Month",
  "هذا العام": "This Year",
  "من تاريخ": "From Date",
  "إلى تاريخ": "To Date",
  "كل الفترات": "All Dates",

  // Mall, Park & Shifts
  "حركات الفواتير والتذاكر": "Invoice & Ticket Transactions",
  "القيود المحاسبية (MM/NN)": "Journal Entries (MM/NN)",
  "القيود المحاسبية": "Journal Entries",
  "الورديات المغلقة": "Closed Shifts",
  "الورديات المفتوحة": "Open Shifts",
  "تذاكر الحديقة": "Park Tickets",
  "الرقم الفعلي (النظام)": "Actual # (System)",
  "الرقم الآخر (قابل للتعديل)": "Other # (Editable)",
  "الرقم الآخر (رقم السند أو الإيصال اليدوي القابل للتعديل):":
    "Other # (Editable Voucher/Manual Receipt #):",
  "المعامل (إذا كانت غير الدولار)": "Exchange Rate (Non-USD)",
  "المبلغ بالعملة": "Amount in Currency",
  "المعادل ($)": "USD Equivalent ($)",
  "المعادل بالدولار ($)": "USD Equivalent ($)",
  "العميل / البيان": "Customer / Description",
  "رقم القيد (MM/NN)": "Journal Ref (MM/NN)",
  "فتح وردية جديدة": "Open New Shift",
  "إغلاق الوردية": "Close Shift",
  "تقرير الوردية": "Shift Report",
  "تقرير إغلاق الوردية": "Shift Closing Report",
  "تقرير ومعاينة إغلاق الوردية": "Shift Closing Report & Preview",
  "تقرير الوردية المغلقة والقيود المحاسبية": "Closed Shift Report & Journal Entries",
  "تأكيد إغلاق الوردية وترحيل الأرصدة وتوليد القيود":
    "Confirm Shift Close, Transfer & Post Journals",
  "تأكيد إغلاق الوردية وتوليد القيود": "Confirm Shift Close & Generate Journals",
  "اختيار الوردية للاستعراض والتقرير:": "Select Shift for Review & Report:",
  "إجمالي المبيعات": "Gross Sales",
  "إجمالي المرتجعات": "Total Refunds",
  "صافي الإيراد المحصل": "Net Collected Revenue",
  "الخزائن التشغيلية": "Operational Treasuries",
  "الخزائن الرئيسية": "Main Treasuries",
  "الخزينة التشغيلية": "Operational Treasury",
  "الخزينة الرئيسية": "Main Treasury",
  "الرصيد المحصل": "Collected Balance",
  "تحويلات الخزائن المنجزة إلى الخزائن الرئيسية:": "Completed Transfers to Main Treasuries:",
  "المحلات والمستأجرين": "Shops & Tenants",
  المحلات: "Shops",
  المستأجرين: "Tenants",
  "عقود الإيجار": "Lease Contracts",
  "إنشاء عقد جديد": "Create New Contract",
  "اسم المستأجر": "Tenant Name",
  "رقم المحل / الوحدة": "Shop / Unit #",
  "رقم المحل": "Shop #",
  "نوع النشاط التجاري": "Business Activity",
  الطابق: "Floor",
  "المساحة (متر مربع)": "Area (sqm)",
  "تاريخ بداية العقد": "Contract Start Date",
  "تاريخ نهاية العقد": "Contract End Date",
  "الإيجار الشهري ($)": "Monthly Rent ($)",
  "الإيجار الشهري": "Monthly Rent",
  "مبلغ التأمين ($)": "Security Deposit ($)",
  "مبلغ التأمين": "Security Deposit",
  "تاريخ الاستحقاق": "Payment Due Date",
  "مدة الإيجار": "Lease Term",
  "خيار التجديد": "Renewal Option",
  "رسوم الخدمات": "Service Charges",
  "الزيادة السنوية": "Annual Escalation",
  "المرافق المشمولة": "Utilities Included",
  الكهرباء: "Electricity",
  المياه: "Water",
  "رسوم أخرى": "Other Charges",
  "بنود وشروط العقد": "Contract Terms & Conditions",
  "معاينة وطباعة العقد": "Preview & Print Contract",
  "سند قبض إيجار": "Rent Receipt Voucher",
  "سند صرف": "Payment Voucher",
  "سند قبض": "Receipt Voucher",

  // Accounting & Financial
  "شجرة الحسابات": "Chart of Accounts",
  "دليل الحسابات": "Chart of Accounts",
  "قيود اليومية العامة": "General Journal Entries",
  "قيد يومية جديد": "New Journal Entry",
  "رقم القيد": "Journal Ref #",
  "الرقم المرجعي": "Reference #",
  المرجع: "Reference",
  "تاريخ القيد": "Entry Date",
  "حساب المدين": "Debit Account",
  "حساب الدائن": "Credit Account",
  مدين: "Debit",
  دائن: "Credit",
  "إجمالي المدين": "Total Debit",
  "إجمالي الدائن": "Total Credit",
  "الفرق (التوازن)": "Balance Difference",
  "القيد متوازن": "Balanced",
  "القيد غير متوازن": "Unbalanced",
  "ميزان المراجعة": "Trial Balance",
  "قائمة الدخل (الأرباح والخسائر)": "Income Statement (P&L)",
  "قائمة المركز المالي (الميزانية العمومية)": "Balance Sheet",
  "كشف حساب": "Statement of Account",
  "الأصول المتداولة": "Current Assets",
  "الأصول الثابتة": "Fixed Assets",
  الأصول: "Assets",
  "الخصوم المتداولة": "Current Liabilities",
  الخصوم: "Liabilities",
  "حقوق الملكية": "Equity",
  "إيرادات النشاط": "Operating Revenues",
  الإيرادات: "Revenues",
  "تكلفة المبيعات": "Cost of Goods Sold (COGS)",
  "المصروفات التشغيلية": "Operating Expenses",
  المصروفات: "Expenses",
  "صافي الربح / الخسارة": "Net Profit / Loss",
  "ترحيل القيود": "Post Entries",
  مرحل: "Posted",
  "غير مرحل": "Unposted",

  // Treasury & Cashier
  "خزينة الكاشير": "Cashier Treasury",
  "الخزائن التشغيلية الثمانية": "8 Operational Treasuries",
  "الخزينة الرئيسية بالدولار": "Main USD Treasury",
  "الخزينة الرئيسية بالجنوب سوداني": "Main SSP Treasury",
  "الخزينة الرئيسية بالمصري": "Main EGP Treasury",
  "تحويل بين الخزائن": "Inter-Treasury Transfer",
  "حركة الخزينة": "Treasury Transaction",
  إيداع: "Deposit",
  سحب: "Withdrawal",
  تحويل: "Transfer",
  "الرصيد الافتتاحي": "Opening Balance",
  "الرصيد الحالي": "Current Balance",
  "الرصيد النهائي": "Ending Balance",
  "سعر الصرف اليومي": "Daily Exchange Rate",
  "سعر الصرف": "Exchange Rate",
  "أسعار الصرف": "Exchange Rates",

  // POS & Restaurant
  "نقطة البيع": "Point of Sale",
  "السلة والطلب": "Cart & Order",
  "سلة المشتريات فارغة": "Cart is empty",
  "داخل المطعم": "Dine-in",
  صالة: "Dine-in",
  سفري: "Takeaway",
  توصيل: "Delivery",
  "إضافة للطلب": "Add to Order",
  "تأكيد وإرسال الطلب": "Confirm & Send Order",
  "تأكيد الطلب والدفع": "Confirm & Pay",
  "طلب جديد": "New Order",
  "رقم الطلب": "Order #",
  "رقم الفاتورة": "Invoice #",
  "رقم الطاولة": "Table #",
  "اختر طاولة": "Choose Table",
  "نوع الطلب": "Order Type",
  "طريقة الدفع": "Payment Method",
  نقدي: "Cash",
  بطاقة: "Card / POS",
  "فيزا / بطاقة": "Card",
  محفظة: "Digital Wallet",
  "محفظة إلكترونية": "E-Wallet",
  "ملاحظات الطلب والطلبات الخاصة": "Order Notes & Requests",
  "مثال: بدون بصل، زيادة كاتشب...": "e.g., No onions, extra sauce...",
  "الإضافات المتوفرة": "Available Additions",
  "اختر الإضافات...": "Select Additions...",
  الأصناف: "Items",
  المنيو: "Menu",
  "قائمة الطعام": "Food Menu",
  الطاولات: "Tables",
  الطلبات: "Orders",
  "متابعة الطلبات": "Orders Tracking",
  "المطبخ / الفرن": "Kitchen / Oven",
  التحضير: "Preparing",
  جاهز: "Ready",
  "تم التقديم": "Served",
  معلق: "Pending",
  ملغي: "Cancelled",
  مدفوع: "Paid",
  مكتمل: "Completed",
  "تم الاستلام": "Received",
  "قيد التحضير": "In Progress",

  // HR & Employees
  "إضافة موظف": "Add Employee",
  "اسم الموظف": "Employee Name",
  "المسمى الوظيفي": "Job Title",
  القسم: "Department",
  "الراتب الأساسي": "Base Salary",
  "الحوافز والمكافآت": "Incentives & Bonuses",
  "الخصومات والجزاءات": "Deductions & Penalties",
  "صافي الراتب": "Net Salary",
  "سجل الحضور والانصراف": "Attendance Log",
  "صرف الرواتب": "Disburse Salaries",
  "اسم المستخدم": "Username",
  "كلمة المرور": "Password",
  الصلاحيات: "Permissions",
  "مدير عام": "Super Admin",
  كاشير: "Cashier",
  "كابتن صالة": "Floor Captain",
  محاسب: "Accountant",
  "أمين مخزن": "Storekeeper",

  // Receipts, Printing & Invoices
  "فاتورة ضريبية مبسطة": "Simplified Tax Invoice",
  "إيصال استلام نقدية": "Cash Receipt Voucher",
  "إيصال صرف نقدية": "Cash Payment Voucher",
  "سند قبض رسمي": "Official Receipt Voucher",
  "سند صرف رسمي": "Official Payment Voucher",
  "شكراً لزيارتكم — نتشرّف بخدمتكم دائماً": "Thank you for your visit — Always at your service",
  "شكراً لزيارتكم": "Thank you for your visit",
  "نسخة العميل": "Customer Copy",
  "نسخة الإدارة": "Management Copy",
  "نسخة الحسابات": "Accounts Copy",
  التوقيع: "Signature",
  الختم: "Stamp / Seal",
  المستلم: "Receiver",
  "المحاسب المسؤول": "Accountant in Charge",
  "المدير المالي": "Finance Manager",
  "أمين الخزينة": "Treasurer / Cashier",

  "بانتظار الكابتن": "Waiting for the Captain",
  "العملة المعتمدة": "Approved Currency",
  "إضافة ملاحظة...": "Add note...",
  "التزامات / خصوم": "Liabilities",
  "حركات هذا الشهر": "This month's transactions",
  "الحساب التحليلي": "Analytical Account",
  "الرصيد التراكمي": "Cumulative Balance",
  "الوردية الحالية": "Current Shift",
  "كاش دولار (USD)": "Cash Dollar (USD)",
  "الحركات المضمنة": "Included Transactions",
  "مرتجع / استرداد": "Return / Refund",
  "العملة والمعامل": "Currency and Rate",
  "المحاسب المراجع": "Reviewing Accountant",
  "فشل حذف الوردية": "Failed to delete shift",
  "ملاحظات الوردية": "Shift Notes",
  "مسترجعة / ملغاة": "Returned / Cancelled",
  "إضافة عميل جديد": "Add New Customer",
  "الكاشير المسؤول": "Responsible Cashier",
  "💵 نقدًا (Cash)": "💵 Cash",
  "جاري التحويل...": "Transferring...",
  "ملاحظات التحويل": "Transfer Notes",
  "لا توجد ملاحظات": "No notes",
  "إجمالي الموردين": "Total Suppliers",
  "تم إنشاء المخزن": "Warehouse created",
  "تم تحديث المخزن": "Warehouse updated",
  "جاري الإنشاء...": "Creating...",
  "إضافة مخزن جديد": "Add New Warehouse",
  "صدور دجاج مخلية": "Boneless Chicken Breasts",
  "شاي بنعناع طازج": "Fresh Mint Tea",
  "قشطة بلدي طازجة": "Fresh Baladi Cream",
  "برجر المطعم الخاص": "House Signature Burger",
  "عصير مانجو طازج": "Fresh Mango Juice",
  "تم تحديث الحالة": "Status updated",
  "إضافة حساب جديد": "Add New Account",
  "إجمالي الحسابات": "Total Accounts",
  "جنيه مصري (EGP)": "Egyptian Pound (EGP)",
  "تم تسجيل الحضور": "Attendance recorded",
  "الصالة والتوصيل": "Dine-in and Delivery",
  "أدخل رقم الجوال": "Enter mobile number",
  "إضافة موظف جديد": "Add New Employee",
  "شهر صرف الرواتب": "Payroll Month",
  "العملة الأساسية": "Base Currency",
  "الاسم بالكامل *": "Full Name *",
  "القسم الإداري *": "Administrative Department *",
  "تاريخ التعيين *": "Hire Date *",
  "EGP - جنيه مصري": "EGP - Egyptian Pound",
  "ملاحظات ومبررات": "Notes and Justifications",
  "المصدر المحاسبي": "Accounting Source",
  "لا توجد إيرادات": "No revenues",
  "قيد محاسبي مسجل": "Registered Journal Entry",
  "💳 بطاقة / فيزا": "💳 Card / Visa",
  "استعلام الخزينة": "Safe Inquiry",
  "EGP (جنيه مصري)": "EGP (Egyptian Pound)",
  "التفاصيل والوصف": "Details and Description",
  "الوعاء / العملة": "Vessel / Currency",
  "إغلاق الاستعلام": "Close Inquiry",
  "تم تسجيل الحركة": "Transaction recorded",
  "جاري الترقية...": "Upgrading...",
  "الكمية المطلوبة": "Required Quantity",
  "🧊 مجمد (-18°م)": "🧊 Frozen (-18°C)",
  "الاسم (إنجليزي)": "Name (English)",
  "الكمية المفقودة": "Missing Quantity",
  "رقم قيد اليومية": "Journal Entry Number",
  "الكمية الدفترية": "Book Quantity",
  "صنف مخزني مجهول": "Unknown Inventory Item",
  "الكمية المتوفرة": "Available Quantity",
  "جنية مصري (EGP)": "Egyptian Pound (EGP)",
  "الخزينة المخصصة": "Dedicated Safe",
  "المخزن المستهدف": "Target Warehouse",
  "الخزينة والمورد": "Safe and Supplier",
  "المستلمة مسبقاً": "Previously Received",
  "الكمية المشطوبة": "Written-off Quantity",
  "خطأ في الحسابات": "Accounting Error",
  "القوائم المالية": "Financial Statements",
  "الفلترة بالعملة": "Filter by Currency",
  "البيان التفصيلي": "Detailed Statement",
  "طباعة سند القيد": "Print Journal Voucher",
  "القيود المحفوظة": "Saved Entries",
  "نعم، احذف القيد": "Yes, delete the entry",
  "مصري / Egyptian": "Egyptian / مصري",
  "تعديل هذا الرقم": "Edit this number",
  "مثال: سنة واحدة": "Example: One year",
  "ملاحظات التسليم": "Delivery Notes",
  "المستحق/المتبقي": "Due / Remaining",
  "الإيجار المستحق": "Rent Due",
  "القيمة المتبقية": "Remaining Value",
  "القيمة المستحقة": "Due Value",
  "رقم سند الإيصال": "Receipt Voucher Number",
  "الشروط والأحكام": "Terms and Conditions",
  "تصفية حسب المحل": "Filter by Shop",
  "المتبقي/المستحق": "Remaining / Due",
  "القيمة المتأخرة": "Overdue Value",
  "4°م ثلاجة مبردة": "4°C Chilled Refrigerator",
  "🔥 الأكثر طلباً": "🔥 Most Popular",
  "الفئات والترتيب": "Categories and Ordering",
  "غير متاح مؤقتاً": "Temporarily Unavailable",
  "فشل تعديل الطلب": "Failed to modify order",
  "خط الخط والنصوص": "Font and Texts",
  "إظهار اسم الفرع": "Show Branch Name",
  "لا توجد تعديلات": "No modifications",
  "شيف / مطبخ وبار": "Chef / Kitchen and Bar",
  "مثال: أحمد محمد": "Example: Ahmed Mohamed",
  "🔒 مقفلة حالياً": "🔒 Currently Locked",
  "🔴 مغلقة ومرحلة": "🔴 Closed and Posted",
  "جاري التحديث...": "Updating...",
  "السعة (أفراد) *": "Capacity (People) *",
  "خطأ في المزامنة": "Sync Error",
  "حساب نشط ومراقب": "Active and Monitored Account",
  "مفتوحة للاستلام": "Open for Receiving",
  "تاريخ آخر تحديث": "Last Update Date",
  "تم إرسال الطلب!": "Order Sent!",
  "إضافات اختيارية": "Optional Add-ons",
  "فشل تحديث الطلب": "Failed to update order",
  "فشل حذف الطلبات": "Failed to delete orders",
  "تنبيه نقص مخزون": "Low Stock Alert",
  "خدمة الصالة (%)": "Dine-in Service (%)",
  "اصول عدد وادوات": "Tools and Equipment Assets",
  "صيانة وقطع غيار": "Maintenance and Spare Parts",
  "تشطيبات - ابواب": "Finishes - Doors",
  "خزينة بالسوداني": "Sudanese Safe",
  "دكتور احمد بهجت": "Dr. Ahmed Bahgat",
  "مقابل حق انتفاع": "Usufruct Fee",
  "اطراف ذات علاقة": "Related Parties",
  "مقاول بروك فيلد": "Brookfield Contractor",
  "اشرف عبد العزيز": "Ashraf Abdel Aziz",
  "جاري الشريك 16%": "Partner Current Account 16%",
  "مصروفات الاذاعة": "Broadcasting Expenses",
  "فرق تحويل عملات": "Currency Exchange Difference",
  "ايراد ايجار ارض": "Land Rent Revenue",
  "ايرادات الاذاعة": "Broadcasting Revenues",
  "السياحة الدولية": "International Tourism",
  "نقابة المهندسين": "Engineers Syndicate",
  "توريدات النظافة": "Cleaning Supplies",
  "إضافة مورد جديد": "Add New Supplier",
  "تسجيل حركة مورد": "Record Supplier Transaction",
  "تحديث حالة حساب": "Update Account Status",
  "حذف حساب محاسبي": "Delete Accounting Account",
  "القيد غير موجود": "Entry does not exist",
  "حسابات الموردين": "Supplier Accounts",
  "تأمين ومقدم عقد": "Insurance and Contract Deposit",
  "حذف إيراد حديقة": "Delete Garden Revenue",
  "إضافة نوع تذكرة": "Add Ticket Type",
  "حذف وردية تذاكر": "Delete Ticket Shift",
  "التذكرة / الصنف": "Ticket / Item",
  "جنيه جنوب سوداني": "South Sudanese Pound",
  "جاري تجهيز الطلب": "Preparing order",
  "تم إنهاء الطلب": "Order completed",
  "تم إلغاء الطلب": "Order cancelled",
  "الحالة الحالية": "Current Status",
  "الدولار الأمريكي": "US Dollar",
  "متوازن بالعملة ✓": "Balanced by Currency ✓",
  "Rate (المعامل)": "Rate",
  "عرض بطاقات مصورة": "View Image Cards",
  "بحث بالمنيو...": "Search menu...",
  "غير متوفر حالياً": "Currently Unavailable",
  "تم حفظ المسودة": "Draft saved",
  "الإجمالي الكلي": "Grand Total",
  "المستوى الثاني": "Second Level",
  "المستوى الثالث": "Third Level",
  "المستوى الرابع": "Fourth Level",
  "التاريخ والتوقيت": "Date and Time",
  "البيان / الشرح": "Statement / Explanation",
  "التاريخ والوقت": "Date and Time",
  "الرصيد الختامي": "Closing Balance",
  "كاش جنيه (EGP)": "Cash Pound (EGP)",
  "إجمالي الحركات": "Total Transactions",
  "الدفع / العملة": "Payment / Currency",
  "● متوازن دفترياً": "● Book Balanced",
  "الأصناف والتذاكر": "Items and Tickets",
  "الشرح / البيان": "Explanation / Statement",
  "إخفاء الخيارات": "Hide Options",
  "نعم، تأكيد الحذف": "Yes, confirm deletion",
  "آجل على الحساب": "On Account / Credit",
  "مرافق وخدمات VIP": "VIP Facilities and Services",
  "مكتملة ومقبولة": "Completed and Accepted",
  "(مطلوب إجباري)": "(Required)",
  "المرجع / التأكيد": "Reference / Confirmation",
  "[رمز QR ZATCA]": "[ZATCA QR Code]",
  "السعر الرسمي ($)": "Official Price ($)",
  "التاريخ الجديد": "New Date",
  "صنف تالف أو بارد": "Damaged or Cold Item",
  "المبلغ المسترد": "Refunded Amount",
  "في درج الكاشير": "In Cashier Drawer",
  "متزنة محاسبياً ✓": "Accounting Balanced ✓",
  "ثابت في التقارير": "Fixed in Reports",
  "ملاحظات الجلسة": "Session Notes",
  "سبب التحويل...": "Reason for transfer...",
  "من مخزن (المصدر)": "From Warehouse (Source)",
  "الكمية المحولة": "Transferred Quantity",
  "إجمالي الكميات": "Total Quantities",
  "24010 (الموردون)": "24010 (Suppliers)",
  "اختر المورد...": "Select supplier...",
  "فشل تسجيل الحركة": "Failed to record transaction",
  "التوجيه المحاسبي": "Accounting Posting",
  "فشلت عملية النقل": "Transfer process failed",
  "اسم المخزن مطلوب": "Warehouse name is required",
  "الموقع / الفرع": "Location / Branch",
  "المخزن الرئيسي": "Main Warehouse",
  "خيار مخلل مقطع": "Sliced Pickled Cucumber",
  "عصير برتقال طازج": "Fresh Orange Juice",
  "المخزن غير موجود": "Warehouse does not exist",
  "المشويات واللحوم": "Grills and Meats",
  "مشاوي كباب وكفته": "Kebab and Kofta Grills",
  "بيبسي / كوكاكولا": "Pepsi / Coca-Cola",
  "ابحث عن صنف...": "Search for an item...",
  "تنبيهات المخزن": "Warehouse Alerts",
  "خطأ في التعديل": "Edit Error",
  "الخزينة الإضافية": "Additional Safe",
  "جميع المستويات": "All Levels",
  "طباعة كشف الحساب": "Print Statement of Account",
  "إعداد مسؤول HR": "HR Manager Setup",
  "خطأ في الإدخال": "Input Error",
  "تم التحديث بنجاح": "Updated successfully",
  "خطأ في التحديث": "Update Error",
  "تم الحذف بنجاح": "Deleted successfully",
  "تعذر حذف الموظف.": "Could not delete employee.",
  "خطأ في التوليد": "Generation Error",
  "صرف سلفة لموظف": "Disburse advance to employee",
  "المطبخ (Kitchen)": "Kitchen",
  "تاريخ رصد الحضور": "Attendance Tracking Date",
  "خصم قسط السلفة": "Deduct Advance Installment",
  "صرف الراتب نقداً": "Pay Salary in Cash",
  "المستند والطباعة": "Document and Printing",
  "ملاحظات إضافية": "Additional Notes",
  "الموظف المستحق": "Eligible Employee",
  "اختر خزينة الصرف": "Select Disbursement Safe",
  "رواتب الموظفين": "Employee Salaries",
  "إجمالي المصروفات": "Total Expenses",
  "من دليل الحسابات": "From Chart of Accounts",
  "جرد دفتري دائم": "Perpetual Inventory",
  "مطابقة جرد سريعة": "Quick Inventory Reconciliation",
  "مثال: أحمد علي": "Example: Ahmed Ali",
  "الكهرباء والمياه": "Electricity and Water",
  "الدعاية والتسويق": "Advertising and Marketing",
  "البيان / الوصف": "Statement / Description",
  "متوازن دفترياً": "Book Balanced",
  "البيان / السبب": "Statement / Reason",
  "البيان والتفاصيل": "Statement and Details",
  "التوقيت والتاريخ": "Time and Date",
  "الخزينة/الحساب": "Safe / Account",
  "الرصيد الدفتري": "Book Balance",
  "تنبيه محاسبي آمن": "Secure Accounting Alert",
  "💵 كاش / صندوق": "💵 Cash / Fund",
  "الفترة الزمنية": "Time Period",
  "الإجمالي المعادل": "Equivalent Total",
  "خطأ في الترقية": "Upgrade Error",
  "إضافة صنف للمخزن": "Add Item to Warehouse",
  "تم التحويل بنجاح": "Transferred successfully",
  "مثال: ITEM-001": "Example: ITEM-001",
  "الكمية الفعلية": "Actual Quantity",
  "حرجة للغاية 🟡": "Highly Critical 🟡",
  "❄️ ثلاجة (4°م)": "❄️ Refrigerator (4°C)",
  "♨️ سخان (60°م)": "♨️ Heater (60°C)",
  "الكمية الحالية": "Current Quantity",
  "القيمة الإجمالية": "Total Value",
  "إجمالي الاستهلاك": "Total Consumption",
  "تكلفة المكونات": "Ingredients Cost",
  "نسبة التكلفة %": "Cost Percentage %",
  "إعدادات المخزن": "Warehouse Settings",
  "المخزن المعروض": "Displayed Warehouse",
  "الاسم بالعربية *": "Name in Arabic *",
  "وقت المعاملة *": "Transaction Time *",
  "القيمة والعملة": "Value and Currency",
  "متابعة التعديل": "Continue Editing",
  "سعر تكلفة الوحدة": "Unit Cost Price",
  "التكلفة للوحدة": "Cost per Unit",
  "تصفية حسب المخزن": "Filter by Warehouse",
  "بحث في الدفعات": "Search in Payments",
  "تاريخ الانتهاء": "Expiry Date",
  "إدارة الموردين": "Supplier Management",
  "كيلو جرام (kg)": "Kilogram (kg)",
  "حد إعادة الطلب": "Reorder Point",
  "اسم المادة الخام": "Raw Material Name",
  "الكمية والعملة": "Quantity and Currency",
  "خطأ في الاستيراد": "Import Error",
  "خطأ في المبالغ": "Amounts Error",
  "القيد غير متزن": "Entry is unbalanced",
  "تعذر حفظ القيد": "Could not save entry",
  "تم التصدير بنجاح": "Exported successfully",
  "بيان القيد العام": "General Journal Entry Statement",
  "المعرف الداخلي": "Internal ID",
  "رفع قيود Excel": "Upload Excel Entries",
  "الصافي / الفرق": "Net / Difference",
  "الشرح التوضيحي": "Explanatory Note",
  "تأكيد وحفظ القيد": "Confirm and Save Entry",
  "كشف حساب الأستاذ": "Ledger Statement",
  "لصق نصي للقيود": "Paste Entries Text",
  "حالة اتزان القيد": "Entry Balance Status",
  "ترتيب عرض القيود": "Entries Display Order",
  "لا توجد التزامات": "No liabilities",
  "العملة / المعامل": "Currency / Rate",
  "جاهز للاستيراد": "Ready for Import",
  "غير متزن بفارق": "Unbalanced by difference of",
  "حركة خزينة فورية": "Instant Treasury Transaction",
  "حساب جديد مضاف ✓": "New Account Added ✓",
  "شرح وتوضيح القيد": "Explanation and Clarification of Entry",
  "تم التعديل بنجاح": "Edited successfully",
  "صيانة وإصلاحات": "Maintenance and Repairs",
  "+ إضافة بند جديد": "+ Add New Line",
  "النشاط والمستأجر": "Activity and Tenant",
  "المبلغ المدفوع": "Amount Paid",
  "القيمة المسددة": "Paid Value",
  "المحل / الوحدة": "Shop / Unit",
  "إدارة المول": "Mall Management",
  "1. أطراف العقد": "1. Parties to the Contract",
  "2. العين المؤجرة": "2. Leased Property",
  "النشاط المصرح به": "Authorized Activity",
  "الأجرة الشهرية": "Monthly Rent",
  "الأجرة السنوية": "Annual Rent",
  "9. لوائح المول": "9. Mall Regulations",
  "طباعة وفسخ تعاقد": "Print and Terminate Contract",
  "إجمالي المحلات": "Total Shops",
  "تاريخ ووقت البدء": "Start Date and Time",
  "ملاحظات السداد": "Payment Notes",
  "حفظ وطباعة السند": "Save and Print Voucher",
  "التأمين الأصلي": "Security Deposit",
  "فترة سريان العقد": "Contract Validity Period",
  "وضع تتبع المخزون": "Inventory Tracking Mode",
  "الوحدة بالوصفة": "Unit by Recipe",
  "زجاجة (bottle)": "Bottle (bottle)",
  "فشل تحديث الحالة": "Failed to update status",
  "إجمالي الإيرادات": "Total Revenue",
  "حذف جميع الطلبات": "Delete all orders",
  "الطاولة / العميل": "Table / Customer",
  "العنوان التفصيلي": "Detailed Address",
  "حجم خط الإيصال": "Receipt Font Size",
  "صغير (مدمج جداً)": "Small (Very Compact)",
  "نسبة مئوية (%)": "Percentage (%)",
  "مبلغ نقدي ثابت": "Fixed Cash Amount",
  "الوقت: 02:45 م": "Time: 02:45 PM",
  "الإجمالي النهائي": "Grand Total",
  "المبلغ المقبوض": "Amount Received",
  "المبلغ المصروف": "Amount Spent",
  "زبون طاولة #04": "Table Customer #04",
  "توقيع المستأجر": "Tenant's Signature",
  "الكمية المبيعة": "Quantity Sold",
  "مفتوحة للتسجيل": "Open for Registration",
  "التدفقات النقدية": "Cash Flows",
  "الوصف / البيان": "Description / Statement",
  "المخزن والمستودع": "Store and Warehouse",
  "تم حفظ التعديلات": "Changes saved",
  "خطأ في التنزيل": "Download error",
  "متزامن لحظياً 🟢": "Instantly Synced 🟢",
  "تحميل ملف .sql": "Download .sql file",
  "وضع التعديل مفعل": "Edit mode enabled",
  "تفعيل كامل القسم": "Enable entire section",
  "طلب ذاتي جديد!": "New self-order!",
  "طباعة الباركود": "Print Barcode",
  "بانتظار الدفع 💰": "Awaiting Payment 💰",
  "مسحوبات / مصاريف": "Withdrawals / Expenses",
  "جاري المزامنة...": "Syncing...",
  "طباعة شيفت اليوم": "Print Today's Shift",
  "الوارد اليوم (+)": "Incoming Today (+)",
  "الصادر اليوم (-)": "Outgoing Today (-)",
  "الحالة التشغيلية": "Operational Status",
  "إجراء مرتجع مالي": "Process Refund",
  "معاينة التقرير": "Preview Report",
  "جنيه ج.س (SSP)": "Sudanese Pound (SSP)",
  "مكونات الوجبات": "Meal Ingredients",
  "تأخير في الاتصال": "Connection Delay",
  "رسوم التوصيل: 20": "Delivery Fees: 20",
  "عنصر غير معروف": "Unknown Item",
  "نعم، احذف الكل": "Yes, delete all",
  "إجمالي الطلبات": "Total Orders",
  "إجمالي الضريبة": "Total Tax",
  "تصفير المبيعات": "Reset Sales",
  "تعذر حفظ الطلب": "Unable to save order",
  "إعداد أول مدير": "Setup First Admin",
  "الاصول الثابتة": "Fixed Assets",
  "اصول اعمال مبانى": "Building Works Assets",
  "اصول اعمال زراعة": "Agricultural Works Assets",
  "تليفون وكروت شحن": "Telephone and Recharge Cards",
  "متنوعة واكراميات": "Miscellaneous and Tips",
  "تجهيزات كهربائية": "Electrical Equipment",
  "تجهيزات زراعية": "Agricultural Equipment",
  "مشروعات سنتر بوب": "Center Pop Projects",
  "خزينة بالدولار": "Dollar Safe",
  "محمد شريف - مصري": "Mohamed Sherif - Egyptian",
  "أ/دينق المحامى": "Mr. Deng the Lawyer",
  "الشركة الصينية": "The Chinese Company",
  "ارصدة مدينة اخرى": "Other Debit Balances",
  "تسويات عاطف راشد": "Atef Rashed Adjustments",
  "تسويات احمد حسام": "Ahmed Hosam Adjustments",
  "تسويات محمد شريف": "Mohamed Sherif Adjustments",
  "حقوق ملكية مول": "Mall Equity",
  "مجمع اهلاك المول": "Mall Accumulated Depreciation",
  "الشركة المصرية": "The Egyptian Company",
  "نيو انترناشيونال": "New International",
  "الكهوا - مولد 60": "Al-Kahwa - Generator 60",
  "سالم حكمت سالم": "Salem Hikmat Salem",
  "مصروفات مستحقة": "Accrued Expenses",
  "ارصدة دائنة اخري": "Other Credit Balances",
  "قرض البنك الاهلي": "National Bank Loan",
  "مصروفات قضائية": "Judicial Expenses",
  "مصروفات زراعية": "Agricultural Expenses",
  "مصروفات تشغيل FM": "FM Operating Expenses",
  "ايرادات متنوعة": "Miscellaneous Revenues",
  "ايرادات النشاط": "Activity Revenues",
  "المحاسب المالي": "Financial Accountant",
  "النقابات المهنية": "Professional Syndicates",
  "وحدة تجارية B6": "Commercial Unit B6",
  "مسح قيود اليومية": "Clear Journal Entries",
  "إضافة فرع جديد": "Add New Branch",
  "المورد غير موجود": "Supplier does not exist",
  "الحساب غير موجود": "Account does not exist",
  "تعديل قيد محاسبي": "Edit Journal Entry",
  "إيرادات المبيعات": "Sales Revenues",
  "إيجارات الفروع": "Branch Rents",
  "الهدر والمفقودات": "Waste and Losses",
  "إنشاء أمر شراء": "Create Purchase Order",
  "عكس حركة الخزينة": "Reverse Cash Transaction",
  "إلغاء أمر الشراء": "Cancel Purchase Order",
  "إنشاء سند مالي": "Create Financial Voucher",
  "حذف محل من المول": "Delete Shop from Mall",
  "تسجيل دفعة إيجار": "Record Rent Payment",
  "حذف دفعة إيجار": "Delete Rent Payment",
  "إضافة عميل تذاكر": "Add Ticket Customer",
  "حذف وردية مطعم": "Delete Restaurant Shift",
  "إغلاق وردية مطعم": "Close Restaurant Shift",
  "تسجيل حركة مرتجع": "Record Return Transaction",
  "إيرادات المطعم": "Restaurant Revenues",
  "لا توجد بيانات": "No data available",
  "القيود المتزنة": "Balanced Entries",
  "الخزينة / الحساب": "Safe / Account",
  "الفترة المحددة": "Specified Period",
  "جاري معالجة الطلب": "Processing order...",
  "الجنيه المصري": "Egyptian Pound",
  "غير متوازن ⚠️": "Unbalanced ⚠️",
  "عملة التطبيق: USD": "App Currency: USD",
  "بحث عن صنف...": "Search for item...",
  "سلة الطلب للطاولة": "Table Order Cart",
  "إرسال للكاشير": "Send to Cashier",
  "ملخص سجل العمليات": "Operations Log Summary",
  "المستوى الأول": "First Level",
  "سحب / مصروفات": "Withdrawal / Expenses",
  "الفرع الرئيسي": "Main Branch",
  "سجل القيود الكامل": "Full Journal Log",
  "المرجع / الفاتورة": "Reference / Invoice",
  "المسؤول / الكاشير": "Responsible / Cashier",
  "كشف حركات الخزينة": "Safe Transactions Statement",
  "إجمالي الوارد (+)": "Total Incoming (+)",
  "إجمالي الصادر (-)": "Total Outgoing (-)",
  "إيداعات نقدية": "Cash Deposits",
  "تحويلات واردة": "Incoming Transfers",
  "تحويلات صادرة": "Outgoing Transfers",
  "تاريخ الإصدار": "Issue Date",
  "البيان والملاحظات": "Statement and Notes",
  "التوقيع والاعتماد": "Signature and Approval",
  "المراجعة والتدقيق": "Review and Audit",
  "🔒 [مغلقة ومرحلة]": "🔒 [Closed and Posted]",
  "مبيعات وترحيل": "Sales and Posting",
  "تعديل رقم الوردية": "Edit Shift Number",
  "كاشير الحديقة": "Garden Cashier",
  "المبلغ المرحل": "Posted Amount",
  "المبلغ المحول": "Transferred Amount",
  "فريد لا يتكرر": "Unique (Non-repeatable)",
  "حفظ التعديلات": "Save Changes",
  "تحذير أمني للمدير": "Security Warning for Admin",
  "الوردية مغلقة": "Shift is Closed",
  "باقة عائلية شاملة": "Comprehensive Family Package",
  "تذكرة دخول نظامية": "Regular Entry Ticket",
  "اسم العميل...": "Customer Name...",
  "اسم الشركة...": "Company Name...",
  "تم التحديث بنجاح!": "Updated successfully!",
  "أيام عادية - فردي": "Regular Days - Single",
  "عميل نقدي عام": "General Cash Customer",
  "إدارة العملاء": "Customer Management",
  "أسعار التذاكر": "Ticket Prices",
  "سلة التذاكر فارغة": "Ticket Cart is Empty",
  "مجموع الطلبات": "Total Orders",
  "إضافة واختيار": "Add and Select",
  "تذاكر دخول ومرافق": "Entry and Companion Tickets",
  "مخصص / خدمات أخرى": "Custom / Other Services",
  "تأكيد حذف التذكرة": "Confirm Ticket Deletion",
  "تأكيد الإرجاع": "Confirm Return",
  "العملة وسعر الصرف": "Currency and Exchange Rate",
  "إرجاع بطلب العميل": "Return by Customer Request",
  "بعد خصم المرتجعات": "After Deducting Returns",
  "عهدة بداية الجلسة": "Session Start Custody",
  "حركات المرتجع": "Return Transactions",
  "اسم / رقم الوردية": "Shift Name / Number",
  "الصنف مضاف مسبقاً": "Item already added",
  "تأكيد التحويل": "Confirm Transfer",
  "إلى مخزن (الوجهة)": "To Store (Destination)",
  "اختر الصنف...": "Select Item...",
  "سجل التحويلات": "Transfer Log",
  "مستند تحويل مخزني": "Store Transfer Document",
  "عملة الفاتورة": "Invoice Currency",
  "جنيه سوداني (SSP)": "Sudanese Pound (SSP)",
  "خطأ في المبلغ": "Amount Error",
  "(مدين - عليه)": "(Debtor - Owed)",
  "المستوى في الشجرة": "Level in Tree",
  "المبلغ المسجل": "Registered Amount",
  "تم حذف المخزن": "Store Deleted",
  "حفظ وإنشاء المخزن": "Save and Create Store",
  "جاري الحفظ...": "Saving...",
  "تحويل بين المخازن": "Transfer Between Stores",
  "تشيز برجر دبل": "Double Cheeseburger",
  "فرخة مشوية عالفحم": "Charcoal Grilled Chicken",
  "كنافة بالقشطة": "Kunafa with Cream",
  "نظام إدارة المطعم": "Restaurant Management System",
  "الصفحة غير موجودة": "Page Not Found",
  "تعذر تحميل الصفحة": "Unable to Load Page",
  "أصول (Assets)": "Assets (Assets)",
  "حركة أوراكل مرحلة": "Posted Oracle Transaction",
  "اسم الحساب (عربي)": "Account Name (Arabic)",
  "حساب رئيسي (Root)": "Root Account",
  "الرصيد الجاري": "Current Balance",
  "🗑️ تم حذف الحساب": "🗑️ Account Deleted",
  "خزينة الدولار": "Dollar Safe",
  "مديونيات الموردين": "Supplier Debts",
  "جاري الاستيراد...": "Importing...",
  "إيرادات (Revenue)": "Revenue (Revenue)",
  "مصروفات (Expense)": "Expense (Expense)",
  "عملة الحساب *": "Account Currency *",
  "متعدد (MULTI)": "Multi (MULTI)",
  "حفظ وإنشاء الحساب": "Save and Create Account",
  "خطأ في صرف السلفة": "Error in paying advance",
  "تم صرف الراتب": "Salary Paid",
  "المكافآت والبدلات": "Bonuses and Allowances",
  "البيان والوصف": "Statement and Description",
  "تاريخ التعيين": "Hiring Date",
  "الراتب المقوم": "Valued Salary",
  "بانتظار الصرف": "Pending Disbursement",
  "الحالة العامة": "General Status",
  "مسددة بالكامل": "Fully Paid",
  "حالة الموظف *": "Employee Status *",
  "عملة الراتب *": "Salary Currency *",
  "عملة السلفة *": "Advance Currency *",
  "تاريخ المستند": "Document Date",
  "خزينة / بنك الصرف": "Disbursement Safe / Bank",
  "صنف غير معروف": "Unknown Item",
  "اسم الخزينة مطلوب": "Safe Name is Required",
  "من دليل المصروفات": "From Expense Directory",
  "إجمالي الأصول": "Total Assets",
  "حساب بنكي آمن": "Secure Bank Account",
  "● مفتوحة للاستلام": "● Open for Receiving",
  "إغلاق الخزينة": "Close Safe",
  "شراء مستلزمات هدر": "Purchase of Waste Supplies",
  "إيراد تشغيل حفلات": "Party Operation Revenue",
  "بيع مخلفات المطبخ": "Kitchen Waste Sale",
  "تأكيد فتح الخزينة": "Confirm Opening Safe",
  "الجداول المحاسبية": "Accounting Tables",
  "متزامن لحظياً": "Instantly Synced",
  "الخزينة/البنك": "Safe/Bank",
  "المبلغ المالي": "Financial Amount",
  "سندات & Excel": "Vouchers & Excel",
  "تأكيد التأسيس": "Confirm Establishment",
  "الفارق المالي": "Financial Difference",
  "سحب كاش مباشر (-)": "Direct Cash Withdrawal (-)",
  "اختر خزينة مستلمة": "Select Receiving Safe",
  "المبلغ النقدي": "Cash Amount",
  "البيان والسبب": "Statement and Reason",
  "خزينة الصرف/القبض": "Disbursement/Receipt Safe",
  "تنبيه الإغلاق": "Closing Alert",
  "أوعية الخزينة": "Safe Vessels",
  "المستخدم غير مسجل": "User Not Registered",
  "خامات ومواد أولية": "Raw Materials",
  "تحديث صنف بالمخزن": "Update Item in Store",
  "حذف صنف من المخزن": "Delete Item from Store",
  "تسجيل حركة مخزنية": "Record Inventory Transaction",
  "تم اعتماد المستند": "Document Approved",
  "تحويل مخزني داخلي": "Internal Store Transfer",
  "غير معروف / كاشير": "Unknown / Cashier",
  "المخزن الفرعي": "Sub-Store",
  "مثال: Minced Beef": "Example: Minced Beef",
  "مواد تعبئة وتغليف": "Packaging Materials",
  "طازجة / صالحة": "Fresh / Valid",
  "☀️ جاف / غرفة": "☀️ Dry / Room",
  "القيمة الكلية": "Total Value",
  "المورد/الحساب": "Supplier/Account",
  "بحث باسم الصنف...": "Search by Item Name...",
  "المخزن المحدد": "Selected Store",
  "الصنف المخزني": "Store Item",
  "الاسم بالإنجليزية": "English Name",
  "الكمية الافتتاحية": "Opening Quantity",
  "نعم، إلغاء وإغلاق": "Yes, Cancel and Close",
  "اختر صنف مخزني...": "Select Store Item...",
  "حالة الصلاحية": "Validity Status",
  "الصنف والمخزن": "Item and Store",
  "مطابق للرقابة": "Compliant with Control",
  "مدير العمليات": "Operations Manager",
  "المستلمة الآن": "Received Now",
  "الحسابات وأكوادها": "Accounts and Their Codes",
  "[تسوية القيد]": "[Entry Adjustment]",
  "فشل حذف القيد": "Failed to Delete Entry",
  "متزن فقط (✓ متزن)": "Balanced Only (✓ Balanced)",
  "SSP - جنيه سوداني": "SSP - Sudanese Pound",
  "إجمالي القيود": "Total Entries",
  "المركز المالي": "Financial Position",
  "إجمالي الالتزامات": "Total Liabilities",
  "تحميل المستند": "Download Document",
  "إعداد المحاسب": "Accountant Setup",
  "نوع وتصنيف الحساب": "Account Type and Classification",
  "نقدي بالخزينة": "Cash in Safe",
  "مبلغ وقدره المحصل": "Collected Amount",
  "مرتجع / ملغاة": "Returned / Cancelled",
  "الممثل المفوض": "Authorized Representative",
  "مثال: 5 من كل شهر": "Example: 5th of every month",
  "تاريخ البداية": "Start Date",
  "تاريخ النهاية": "End Date",
  "اختر المحل...": "Select shop...",
  "توقيع إدارة المول": "Mall Management Signature",
  "المدفوع للشهر": "Paid for the month",
  "هاتف المستأجر": "Tenant Phone",
  "تفاصيل السداد": "Payment Details",
  "السنة / الشهر": "Year / Month",
  "المساحة التقريبية": "Approximate Area",
  "تاريخ بدء الإيجار": "Lease Start Date",
  "15. القوة القاهرة": "15. Force Majeure",
  "16. الإخطارات": "16. Notices",
  "الشروط الخاصة": "Special Conditions",
  "السنة المالية": "Fiscal Year",
  "تقرير الإغلاق": "Closing Report",
  "سداد جزئي / مرتجع": "Partial Payment / Return",
  "لم يتم السداد": "Unpaid",
  "حفظ وتأكيد السداد": "Save and Confirm Payment",
  "تصنيف الإيراد": "Revenue Classification",
  "تصنيف المصروف": "Expense Classification",
  "فاتورة كهرباء": "Electricity Bill",
  "تأكيد حذف المصروف": "Confirm Expense Deletion",
  "رقم المحل والوحدة": "Shop and Unit Number",
  "رقم هاتف المستأجر": "Tenant Phone Number",
  "قيمة مبلغ التأمين": "Security Deposit Amount",
  "تفاصيل الدفعة": "Payment Details",
  "المبلغ المسدد": "Paid Amount",
  "المكونات المسحوبة": "Withdrawn Ingredients",
  "توفير الصنف للبيع": "Make Item Available for Sale",
  "معاينة الصورة": "Preview Image",
  "هامش الربح الفعلي": "Actual Profit Margin",
  "كيلوجرام (kg)": "Kilogram (kg)",
  "فشل حذف الطلب": "Failed to delete order",
  "فلترة بالحالة": "Filter by status",
  "ملاحظات الطلب": "Order Notes",
  "وجبة بيتزا سوبريم": "Supreme Pizza Meal",
  "طباعة تجريبية": "Test Print",
  "إيصال الكاشير": "Cashier Receipt",
  "المرتجعات والمخزن": "Returns and Warehouse",
  "طاولة رقم: 04": "Table No: 04",
  "بطاطس مقرمشة كبير": "Large Crispy Fries",
  "عصير برتقال طبيعي": "Natural Orange Juice",
  "12,500.00 ج.م": "12,500.00 EGP",
  "طريقة الإيداع": "Deposit Method",
  "اعتماد المدير": "Manager Approval",
  "توقيع المستلم": "Recipient's Signature",
  "الصنف والبيان": "Item and Description",
  "عند النقر على": "When clicking on",
  "تاريخ التأسيس": "Establishment Date",
  "الحساب البنكي": "Bank Account",
  "حالة الاعتماد": "Approval Status",
  "الخزينة والشيفتات": "Safe and Shifts",
  "المطبخ والفرن": "Kitchen and Oven",
  "طلبات الكابتن": "Captain Orders",
  "خطأ في رفع الحزمة": "Error uploading package",
  "إعادة المزامنة...": "Resyncing...",
  "مشرف / محاسب مالي": "Supervisor / Financial Accountant",
  "كاشير صالة وتوصيل": "Dine-in and Delivery Cashier",
  "حدث خطأ غير معروف": "An unknown error occurred",
  "إضافة مستخدم جديد": "Add New User",
  "إلغاء تفعيل القسم": "Deactivate Department",
  "الدور الوظيفي": "Job Role",
  "تم رفض الطلب.": "Order was rejected.",
  "إنهاء التعديل": "Finish Editing",
  "تعديل الطاولة": "Edit Table",
  "إضافة طاولة جديدة": "Add New Table",
  "رسالة الترحيب": "Welcome Message",
  "لا توجد حركات": "No transactions",
  "حركات الخزينة": "Safe Transactions",
  "كاش (جنوب سوداني)": "Cash (South Sudanese)",
  "ملئ ذكي وسريع": "Smart and Fast Fill",
  "إلغاء التصفية": "Clear Filter",
  "تصدير للاكسيل": "Export to Excel",
  "جاري الاسترجاع...": "Retrieving...",
  "الخزينة المستهدفة": "Target Safe",
  "اختر وعاء الخزينة": "Select Safe Vessel",
  "جاري التحميل…": "Loading...",
  "رسوم توصيل: 20.00": "Delivery Fees: 20.00",
  "الطلب جاهز! 👨‍🍳": "Order is ready! 👨‍🍳",
  "تجاهل التنبيه": "Ignore Alert",
  "الخصم المباشر": "Direct Discount",
  "👨‍🍳 مرسل للمطبخ": "👨‍🍳 Sent to Kitchen",
  "جاري الإنشاء…": "Creating...",
  "اصول ثابتة FM": "Fixed Assets FM",
  "الات ومعدات اذاعة": "Broadcasting Machinery and Equipment",
  "بدل اعاشة امن": "Security Subsistence Allowance",
  "مصروفات سيارة": "Car Expenses",
  "مصروفات نظافة": "Cleaning Expenses",
  "اختبار تربة اف ام": "Soil Testing FM",
  "اعمال كرنفال وينر": "Winner Carnival Works",
  "اعمال مباني سكنية": "Residential Building Works",
  "خزينة دولار - 501": "USD Safe - 501",
  "تحويلات بنكية": "Bank Transfers",
  "سلف عاملين اجمالى": "Total Employee Advances",
  "نتالينا عاملة": "Natalina Worker",
  "عهد عاملين FM": "Employee Custody FM",
  "صالح اسماعيل حافظ": "Saleh Ismail Hafez",
  "تسويات الشويخ": "Shuwaikh Settlements",
  "تسويات على الصورى": "Settlements on Al-Souri",
  "FM حقوق ملكية": "FM Equity",
  "دريم انترناشيونال": "Dream International",
  "المستشار القانوني": "Legal Advisor",
  "مصلحة الضرائب": "Tax Authority",
  "دائنون متنوعة": "Sundry Creditors",
  "مخصصات متنوعة": "Miscellaneous Provisions",
  "مصروفات المول": "Mall Expenses",
  "صيانة صرف صحى": "Sewage Maintenance",
  "مكافأة نهاية خدمة": "End of Service Gratuity",
  "بدل اعاشة اداريين": "Administrative Subsistence Allowance",
  "عمولات متنوعة": "Miscellaneous Commissions",
  "خصومات متنوعة": "Miscellaneous Discounts",
  "مصروفات عمومية FM": "General Expenses FM",
  "اجور ومرتبات شرطة": "Police Wages and Salaries",
  "مصروفات اقامة": "Residency Expenses",
  "سولار وكهرباء": "Diesel and Electricity",
  "ايرادات المول": "Mall Revenues",
  "جمال عطا الله": "Jamal Attallah",
  "وزارة التربية": "Ministry of Education",
  "شركة الكهرباء": "Electricity Company",
  "إغلاق وردية تذاكر": "Close Ticket Shift",
  "ترحيل خزينة تذاكر": "Transfer Ticket Safe",
  "الإدارة دولار": "Management USD",
  "دولار الإدارة": "Management USD",
  "فاتورة مبيعات": "Sales Invoice",
  "تعديل بيانات مورد": "Edit Supplier Details",
  "إضافة حساب محاسبي": "Add Accounting Account",
  "تعديل حساب محاسبي": "Edit Accounting Account",
  "ثلاجة مبردة (4°م)": "Refrigerated Fridge (4°C)",
  "إلغاء مستند مخزني": "Cancel Inventory Document",
  "تعديل بيانات موظف": "Edit Employee Details",
  "صرف راتب موظف": "Disburse Employee Salary",
  "السلفة غير موجودة": "Advance does not exist",
  "صرف سلفة موظف": "Disburse Employee Advance",
  "إضافة محلات المول": "Add Mall Shops",
  "فسخ عقد إيجار": "Terminate Lease Agreement",
  "إضافة إيراد حديقة": "Add Park Revenue",
  "فسخ عقد إيجار محل": "Terminate Shop Lease Agreement",
  "حذف نوع تذكرة": "Delete Ticket Type",
  "ربط خزينة تشغيلية": "Link Operational Safe",
  "اصدار تذاكر حديقة": "Issue Park Tickets",
  "إرجاع تذاكر حديقة": "Return Park Tickets",
  "افتتاح وردية مطعم": "Open Restaurant Shift",
  "النوع / الفئة": "Type / Category",
  "تاريخ الطباعة": "Print Date",
  "النطاق الزمني": "Time Range",
  "💳 فيزا (USD)": "💳 Visa (USD)",
  "مسح الاختيار": "Clear Selection",
  "دولار أمريكي": "US Dollar",
  "إجمالي القيد": "Total Entry",
  "طباعة / حفظ كـ PDF": "Print / Save as PDF",
  "مقهى كلاسيكي": "Classic Cafe",
  "جميع الأقسام": "All Departments",
  "خطأ في إرسال الطلب": "Error sending order",
  "السلة فارغة حالياً": "Cart is currently empty",
  "ملاحظة للصنف": "Item Note",
  "حذف الملاحظة": "Delete Note",
  "إضافات سريعة": "Quick Add-ons",
  "إرسال للمطبخ": "Send to Kitchen",
  "ملاحظة خاصة بالصنف": "Special Note for Item",
  "خيارات سريعة شائعة": "Common Quick Options",
  "حار جداً 🌶️": "Very Hot 🌶️",
  "حفظ الملاحظة": "Save Note",
  "تبديل المظهر": "Toggle Theme",
  "كل المستويات": "All Levels",
  "طباعة السجل الكامل": "Print Full Log",
  "مصروفات عامة": "General Expenses",
  "بدون ملاحظات": "No Notes",
  "حالة اتزان اليومية": "Daily Balance Status",
  "البيان / الملاحظات": "Description / Notes",
  "البيان العام": "General Description",
  "جميع الخزائن": "All Safes",
  "الشهر الماضي": "Last Month",
  "جميع أنواع الحركات": "All Transaction Types",
  "سحب ومصروفات": "Withdrawals and Expenses",
  "صافي التغير المالي": "Net Financial Change",
  "مغلقة ومرحلة": "Closed and Posted",
  "🟢 [مفتوحة حالياً]": "🟢 [Currently Open]",
  "ستتولد عند الإغلاق": "Will be generated upon closing",
  "اسم الحساب / الشرح": "Account Name / Description",
  "إجمالي توازن القيد": "Total Entry Balance",
  "الرقم الفعلي": "Actual Number",
  "وردية مفتوحة": "Open Shift",
  "إلغاء وإغلاق": "Cancel and Close",
  "رقم / مسمى الوردية": "Shift Number / Name",
  "إضافة ملاحظة": "Add Note",
  "اسم الشركة / الجهة": "Company / Entity Name",
  "أيام عادية - عائلي": "Regular Days - Family",
  "مخصص / خدمات": "Provision / Services",
  "معطلة مؤقتاً": "Temporarily Disabled",
  "رقم القيد المحاسبي": "Accounting Entry Number",
  "نوع الفاتورة": "Invoice Type",
  "حالة التفعيل": "Activation Status",
  "الوقت الجديد": "New Time",
  "اسم الحساب / الوصف": "Account Name / Description",
  "كاشير المطعم": "Restaurant Cashier",
  "بطاقة / شبكة": "Card / Network",
  "وردية مغلقة ومرحلة": "Closed and Posted Shift",
  "مسمى الوردية": "Shift Name",
  "تعذر تفعيل الوردية": "Could not activate shift",
  "إخفاء خيارات الفتح": "Hide Open Options",
  "صافي الإيراد": "Net Revenue",
  "تم التحويل بنجاح ✅": "Transferred successfully ✅",
  "تم استرجاع الكميات": "Quantities retrieved",
  "خطأ في الحذف": "Error deleting",
  "فشل الاستلام": "Failed to receive",
  "تأكيد وترحيل القيد": "Confirm and Post Entry",
  "سداد للمورد (مدين)": "Payment to Supplier (Debit)",
  "بيانات ناقصة": "Missing Data",
  "إجراء التحويل الآن": "Perform Transfer Now",
  "اسم المخزن *": "Warehouse Name *",
  "اختر مخزن الهدف...": "Select Target Warehouse...",
  "مخزن الفرن والمطبخ": "Oven and Kitchen Warehouse",
  "شرائح بيبروني بقرى": "Beef Pepperoni Slices",
  "خضروات مشكلة طازجة": "Fresh Mixed Vegetables",
  "قهوة تركي بن مطحون": "Ground Turkish Coffee",
  "سميد وبسبوسة": "Semolina and Basbousa",
  "المشروبات والعصائر": "Drinks and Juices",
  "الحلويات والمقبلات": "Sweets and Appetizers",
  "الموظفين وحساباتهم": "Employees and Their Accounts",
  "إيرادات (Revenues)": "Revenues",
  "مصروفات (Expenses)": "Expenses",
  "فشل استيراد أوراكل": "Oracle Import Failed",
  "فشلت عملية الإضافة": "Addition process failed",
  "تعذر حفظ التعديلات": "Could not save changes",
  "⚠️ تم تعطيل الحساب": "⚠️ Account has been disabled",
  "خزينة الإدارة مصري": "Management Safe EGP",
  "تعديل الحساب": "Edit Account",
  "ربط لحظي نشط": "Active Real-time Link",
  "أصول (Asset)": "Assets (Asset)",
  "جميع الحالات": "All Statuses",
  "نوع الحساب *": "Account Type *",
  "دولار أمريكي (USD)": "US Dollar (USD)",
  "كود الحساب *": "Account Code *",
  "تعذر إضافة الموظف.": "Could not add employee.",
  "توليد مسير الرواتب": "Generate Payroll",
  "صافي المستحق للصرف": "Net Amount Payable",
  "حضور وانصراف اليوم": "Today's Attendance and Departure",
  "احتساب كشف الرواتب": "Calculate Payroll",
  "صافي المستحق للقبض": "Net Amount Receivable",
  "تاريخ السلفة": "Advance Date",
  "مبلغ السلفة الأصلي": "Original Advance Amount",
  "القسط الشهري": "Monthly Installment",
  "جاري التحصيل": "Collection in Progress",
  "USD - دولار أمريكي": "USD - US Dollar",
  "نشط (Active)": "Active",
  "غير نشط (Inactive)": "Inactive",
  "اعتماد وصرف السلفة": "Approve and Disburse Advance",
  "صافي المستحق": "Net Due",
  "اختر خزينة الصرف *": "Select Disbursement Safe *",
  "حالة التوثيق": "Verification Status",
  "✅ تم التأسيس بنجاح": "✅ Successfully Established",
  "صافي النتيجة": "Net Result",
  "دفتر الأستاذ": "General Ledger",
  "القيود متزنة": "Entries are balanced",
  "متزامن مع الحسابات": "Synchronized with Accounts",
  "تمت التسوية بنجاح!": "Settled successfully!",
  "إيجار الفروع": "Branch Rent",
  "رأسمال إضافي": "Additional Capital",
  "بطاقة / فيزا": "Card / Visa",
  "بطاقة بنكية / فيزا": "Bank Card / Visa",
  "سحب / مصاريف": "Withdrawal / Expenses",
  "الفرع الحالي": "Current Branch",
  "سجل العمليات": "Activity Log",
  "ميزان الحركة": "Transaction Balance",
  "بطاقة / فيزا (USD)": "Card / Visa (USD)",
  "طباعة مستند الحركة": "Print Transaction Document",
  "اسم الحساب/الخزينة": "Account/Safe Name",
  "نوع الحساب والعملة": "Account Type and Currency",
  "USD (دولار أمريكي)": "USD (US Dollar)",
  "الجرد الفعلي": "Physical Inventory",
  "اختر الخزينة": "Select Safe",
  "مركز التكلفة": "Cost Center",
  "مطور (وضع التطوير)": "Developer (Development Mode)",
  "نجاح الترقية": "Upgrade Success",
  "تم حذف الصنف": "Item deleted",
  "خطأ في حفظ المستند": "Error saving document",
  "مثال: 622123456789": "Example: 622123456789",
  "إضافة الصنف للمخزن": "Add Item to Warehouse",
  "منتهية الصلاحية 🔴": "Expired 🔴",
  "صنف غير معرف": "Undefined Item",
  "تالف / منتهي": "Damaged / Expired",
  "جميع المخازن": "All Warehouses",
  "الاسم (عربي)": "Name (Arabic)",
  "تكلفة الوحدة": "Unit Cost",
  "إجمالي الربح": "Gross Profit",
  "رقم المعاملة": "Transaction Number",
  "توقيت تسجيل النظام": "System Logging Time",
  "تحت المراجعة": "Under Review",
  "توريد وإدخال": "Supply and Entry",
  "كود / باركود": "Code / Barcode",
  "قيمة المخزون": "Inventory Value",
  "الباركود (Barcode)": "Barcode",
  "حالة الصنف بالمخزن": "Item Status in Warehouse",
  "دفعات صالحة وطازجة": "Valid and Fresh Batches",
  "🔴 منتهية الصلاحية": "🔴 Expired",
  "شرط الحفظ والتخزين": "Storage and Preservation Condition",
  "إجراء الجودة": "Quality Procedure",
  "⚡ صرف أولاً (FEFO)": "⚡ First Expired, First Out (FEFO)",
  "أوامر الشراء": "Purchase Orders",
  "المادة الخام": "Raw Material",
  "إجمالي البند": "Item Total",
  "سبب الإعدام والهدر": "Reason for write-off and waste",
  "مجموع المدين": "Total Debit",
  "مجموع الدائن": "Total Credit",
  "طبيعة الرصيد": "Nature of Balance",
  "طباعة القيود": "Print Entries",
  "طباعة مستند محاسبي": "Print Accounting Document",
  "حالة الاتزان": "Balance Status",
  "اختر الترتيب": "Select Sorting",
  "النظام الآلي": "Automated System",
  "شرح القيد...": "Entry Description...",
  "مستند محاسبي": "Accounting Document",
  "شرح وتفاصيل الحركة": "Transaction Description and Details",
  "جميع القيود (الكل)": "All Entries (All)",
  "جميع العملات": "All Currencies",
  "قيود متزنة ✓": "Balanced Entries ✓",
  "غير متزنة ⚠️": "Unbalanced ⚠️",
  "سند قيد يومية عامة": "General Journal Voucher",
  "مرحل ومتزن ✓": "Posted and Balanced ✓",
  "طرف القيد / الحساب": "Entry Party / Account",
  "شرح القيد المحاسبي": "Accounting Entry Description",
  "مسدد بالكامل": "Fully Paid",
  "مبلغ وقدره (مرتجع)": "Amount of (Returned)",
  "سند قبض إيجار وحدة": "Unit Rent Receipt Voucher",
  "مبلغ وقدره (مرترد)": "Amount of (Refunded)",
  "طريقة السداد": "Payment Method",
  "طباعة العقد الرسمي": "Print Official Contract",
  "صورة العقد المرفقة": "Attached Contract Image",
  "العقد المرفق": "Attached Contract",
  "حساب الأستاذ العام": "General Ledger Account",
  "فترة التعاقد": "Contract Period",
  "رقم الهوية/التسجيل": "ID/Registration Number",
  "فترة التجهيز": "Preparation Period",
  "تاريخ وطريقة الدفع": "Payment Date and Method",
  "● جارية الآن": "● Ongoing Now",
  "تاريخ ووقت الإغلاق": "Closing Date and Time",
  "مستفيد / مدفوع إلى": "Beneficiary / Paid To",
  "رقم المحل/الوحدة *": "Shop/Unit Number *",
  "رقم الحساب *": "Account Number *",
  "تاريخ السداد": "Payment Date",
  "طباعة السند الرسمي": "Print Official Voucher",
  "تذاكر دخول الحديقة": "Park Entry Tickets",
  "مواقف سيارات": "Car Parking",
  "إيرادات أخرى": "Other Revenues",
  "وصف البيان *": "Statement Description *",
  "مصروفات أخرى": "Other Expenses",
  "صورة العقد الموقّع": "Signed Contract Image",
  "لا توجد صورة مرفقة": "No Attached Image",
  "صورة تحقيق الشخصية": "ID Image",
  "قيمة الإيجار": "Rent Value",
  "اسم النشاط والوحدة": "Activity and Unit Name",
  "قيمة المستحق": "Amount Due",
  "إضافة الصنف للمنيو": "Add Item to Menu",
  "وصفة مفقودة!": "Missing Recipe!",
  "فئة المنيو *": "Menu Category *",
  "لا توجد صورة مضافة": "No Image Added",
  "قيد الانتظار": "Pending",
  "جاري التحضير": "In Preparation",
  "ملغي / مرتجع": "Cancelled / Returned",
  "جاهز للتسليم": "Ready for Delivery",
  "الوقت والمدة": "Time and Duration",
  "سندات القبض والصرف": "Receipt and Payment Vouchers",
  "ورق متوسط A5": "Medium Paper A5",
  "3,400.00 ج.م": "3,400.00 EGP",
  "المدير العام": "General Manager",
  "مرتجع للطلب الأصلي": "Return of Original Order",
  "تطبيق وحفظ التصميم": "Apply and Save Design",
  "مغلقة ومؤمنة": "Closed and Secured",
  "اسم الحساب / البند": "Account / Item Name",
  "العملة ميزان": "Currency Balance",
  "الميزانية العمومية": "Balance Sheet",
  "سندات الصرف والقبض": "Payment and Receipt Vouchers",
  "مكتمل ومعتمد": "Completed and Approved",
  "تصنيف الحساب": "Account Classification",
  "قفل الفترة الحالية": "Close Current Period",
  "مبيعات سريعة": "Quick Sales",
  "لم تقم بأي تعديلات": "You have not made any changes",
  "خطأ في الحفظ": "Error Saving",
  "تم الاستعادة": "Restored",
  "ملف غير صالح": "Invalid File",
  "فشل استيراد الحزمة": "Package Import Failed",
  "تحديث النظام": "System Update",
  "استعادة JSON": "Restore JSON",
  "كابتن صالة وطاولات": "Floor Captain & Waiter",
  "الاسم الكامل": "Full Name",
  "تأكيد حذف المستخدم": "Confirm User Deletion",
  "طلب ذاتي من العميل": "Customer Self-Order",
  "🟢 المزامنة مكتملة": "🟢 Sync Completed",
  "✅ تم تصدير التقرير": "✅ Report Exported",
  "نقدي (دولار)": "Cash (USD)",
  "الفرع المالي": "Financial Branch",
  "جميع الأوقات": "All Times",
  "مرتجع ومُلغى": "Returned and Cancelled",
  "توصيل / أخرى": "Delivery / Other",
  "تحميل التقرير الأن": "Download Report Now",
  "المبيعات حسب الفئة": "Sales by Category",
  "طباعة الشيفت": "Print Shift",
  "طباعة الفترة": "Print Period",
  "Excel للفترة": "Excel for Period",
  "بطاقة بنكية (فيزا)": "Bank Card (Visa)",
  "لا توجد صورة": "No Image",
  طلب: "Order",
  طلبات: "Orders",
  مبيعات: "Sales",
  المبيعات: "Sales",
  الخزينة: "Treasury",
  خزينة: "Treasury",
  مرتجع: "Return",
  رقم: "Number",
  تم: "Done",
  الدفع: "Payment",
  الحركات: "Transactions",
  حركات: "Transactions",
  حركة: "Transaction",
  خطأ: "Error",
  إرسال: "Send",
  ملاحظة: "Note",
  طاولة: "Table",
  الطاولة: "Table",
  صنف: "Item",
  أصناف: "Items",
  الصنف: "Item",
  بدون: "Without",
  للمطبخ: "To Kitchen",
  فارغة: "Empty",
  على: "On",
  صوص: "Sauce",
  السلة: "Cart",
  سلة: "Cart",
  الإرسال: "Sending",
  واحد: "One",
  بنجاح: "Successfully",
  برجاء: "Please",
  الأقل: "At least",
  اختيار: "Select",
  إضافي: "Additional",
  للكاشير: "To Cashier",
  للطاولة: "To Table",
  قبل: "Before",
  سريعة: "Fast",
  حار: "Spicy",
  فاتورة: "Invoice",
  ايصال: "Receipt",
  سند: "Voucher",
  تقرير: "Report",
  تقارير: "Reports",
  سندات: "Vouchers",
  ايصالات: "Receipts",
  "نظام الحسابات والـ ERP الشامل": "Comprehensive Accounting & ERP System",
  "إشراف مركزي متكامل على فروع المؤسسة، الخزائن النقدية، الحسابات البنكية، السندات والرقابة العامة":
    "Integrated central supervision over company branches, cash treasuries, bank accounts, vouchers, and general control",
  "إدارة المطعم - النظام الشامل": "Restaurant Management - Full System",
  "نظام إدارة المطاعم المتقدم": "Advanced Restaurant Management System",
  "إدارة تشغيل المطعم بالكامل": "Complete Restaurant Operations Management",
  "منصة مركزية متكاملة للكاشير، نقاط البيع، المطبخ، المنيو والمخزن. اختر القسم الذي تريد فتحه مباشرة.":
    "Centralized platform for cashier, POS, kitchen, menu, and inventory. Choose the module to open directly.",
  "فتح نقطة البيع الآن": "Open Point of Sale Now",
  "أقسام نظام تشغيل المطعم": "Restaurant Operations Modules",
  "أقسام أساسية": "Core Modules",
  "نقطة البيع (POS)": "Point of Sale (POS)",
  "شاشة البيع السريعة لإدخال الطلبات، الدفع، وطباعة الفواتير":
    "Fast sales screen for order entry, payment, and receipt printing",
  "شاشة الكاشير والخزينة": "Cashier & Treasury Screen",
  "إدارة النقدية اليومية، فتح وإغلاق الشيفتات، وحركات الخزينة":
    "Daily cash management, shift opening/closing, and treasury transactions",
  مالي: "Financial",
  "شاشة المطبخ (الفرن)": "Kitchen Screen (Oven)",
  "متابعة الطلبات الواردة للمطبخ والفرن وأوقات التجهيز الفعلي":
    "Monitor incoming orders to kitchen and oven, and actual prep times",
  تشغيل: "Operations",
  "شاشة طلبات العملاء (Captain)": "Customer Orders Screen (Captain)",
  "تسجيل طلبات الطاولات والصالة بواسطة الكابتن والويتر":
    "Table and hall order entry by Captain and Waiter",
  الصالة: "Dine-in",
  "إدارة الطلبات والفواتير": "Orders & Invoices Management",
  "سجل كامل للطلبات، متابعة الحالات، وتعديل أو إلغاء الطلبات":
    "Complete order log, status tracking, and order editing or cancellation",
  متابعة: "Tracking",
  "طلب مسجل": "Registered Order",
  "إدارة المنيو والأصناف": "Menu & Items Management",
  "إضافة وتعديل الأقسام، الأسعار، الشعارات، والمكونات":
    "Add and edit categories, prices, badges, and ingredients",
  القائمة: "Menu",
  "صنف في المنيو": "Item in Menu",
  "متابعة أرصدة المواد الخام، الوارد والصادر، وجرد المستودع":
    "Monitor raw material balances, in/out, and warehouse inventory",
  مخزون: "Inventory",
  "صنف مخزني": "Inventory Item",
  "فتح الواجهة": "Open Interface",
  "غير محدد": "Not specified",
  "اسم الحساب": "Account Name",
  "كود الحساب": "Account Code",
  "رقم الحساب": "Account Number",
  "سنتر بوب": "Center Pop",
  كيلو: "Kilo",
  الوحدة: "Unit",
  المول: "The Mall",
  الكمية: "Quantity",
  "نوع الحركة": "Transaction Type",
  المسؤول: "Person in Charge",
  البند: "Item",
  القيمة: "Value",
  كاش: "Cash",
  "تحويل بنكي": "Bank Transfer",
  المستأجر: "Tenant",
  "نوع الحساب": "Account Type",
  تنبيه: "Alert",
  الفرع: "Branch",
  الوصف: "Description",
  بقيمة: "with value",
  "قيد رقم": "Journal No",
  الإدارة: "Management",
  المستوى: "Level",
  الفترة: "Period",
  النوع: "Type",
  مثال: "Example",
  // Dialogs & Messages
  "هل أنت متأكد؟": "Are you sure?",
  "تم الحفظ بنجاح": "Saved successfully",
  "تمت العملية بنجاح": "Operation completed successfully",
  "حدث خطأ أثناء العملية": "An error occurred",
  "يرجى ملء جميع الحقول المطلوبة": "Please fill all required fields",
  "جاري التحميل...": "Loading...",
  "لا توجد بيانات متاحة": "No data available",
  "لا توجد سجلات مطابقة": "No matching records found",
  "عرض المزيد": "View More",
  رجوع: "Back",
  التالي: "Next",
  السابق: "Previous",

  // Redirect, Auth & Shell
  "جاري تحويلك إلى شاشة تسجيل الدخول...": "Redirecting to Sign In...",
  "جاري تحويلك إلى النظام…": "Redirecting to workspace…",
  "صفحة تسجيل الدخول": "Sign In Page",
  "الانتقال لتسجيل الدخول": "Go to Sign In",
  "يرجى تسجيل الدخول للمتابعة": "Please sign in to continue",
  "جاري التحقق من جلسة الدخول والصلاحيات…": "Verifying session & permissions…",
  "يرجى الانتظار لحظات.": "Please wait a moment.",
  "جاري تحميل الصفحة…": "Loading page…",
  "إعادة المحاولة": "Try Again",
  "تسجيل الدخول للإدارة": "Executive Portal Sign In",
  "أدخل بيانات الحساب المعتمدة للوصول إلى منظومة الإدارة ونقاط البيع":
    "Enter your authorized credentials to access the ERP & POS suite",
  "اسم المستخدم أو البريد الإلكتروني": "Username or Email Address",
  "تذكرني على هذا الجهاز": "Keep me signed in",
  "تذكرني": "Remember me",
  "جاري الدخول…": "Signing in…",
  "دخول": "Sign In",
  "اسم المستخدم أو كلمة المرور غير صحيحة. تأكد من إدخال البيانات المسجلة في صفحة المستخدمين.":
    "Invalid username or password. Please check the credentials registered in the Users page.",
  "تعذر تسجيل الدخول. تحقق من الاتصال والإعدادات ثم حاول مرة أخرى.":
    "Unable to sign in. Check your connection and try again.",
  "تهيئة حساب المدير الأول": "Initialize First Admin Account",
  "اسم المستخدم داخل النظام": "System Username",
  "تأكيد كلمة المرور": "Confirm Password",

  // Top Navbar, Breadcrumbs & Main Hub
  "لوحة الأقسام الرئيسية": "Main Departments Hub",
  "الأقسام الرئيسية": "System Modules",
  "الأقسام": "Modules",
  "لوحة الأقسام": "Modules Hub",
  "العودة إلى لوحة الأقسام الرئيسية": "Return to Main Departments Hub",
  "العودة إلى شبكة الأقسام الرئيسية": "Back to Main Departments Grid",
  "العودة للوحة الأقسام": "Back to Modules Hub",
  "الانتقال السريع بين أقسام النظام": "Quick Switch Between System Modules",
  "الانتقال السريع لقسم رئيسي آخر": "Quick Switch to Another Main Module",
  "القسم الفرعي الحالي — انقر للتبديل السريع إلى قسم فرعي آخر":
    "Current Sub-module — Click to switch quickly",
  "عرض الأقسام والوظائف الداخلية": "View Internal Sub-modules & Functions",
  "فتح القسم": "Open Module",
  "أقسام وتفاصيل": "Sub-modules & Views",
  "لم يتم تفعيل أقسام لهذا الحساب بعد": "No modules enabled for this account yet",
  "يرجى مراجعة مدير النظام لتفعيل الصلاحيات والأقسام المسموح بها لهذا الحساب، أو إعادة تسجيل الدخول بحساب مدير النظام.":
    "Please contact the System Administrator to enable permissions for this account, or sign in with an administrator account.",
  "تبديل الحساب / تسجيل الدخول": "Switch Account / Sign In",
  "مدير النظام": "System Admin",
  "المدير العام (System Admin)": "System Admin",
  "مشرف النظام": "System Supervisor",
  "محاسب / مشرف": "Accountant / Supervisor",
  "شيف المطبخ": "Kitchen Chef",
  "استدعاء طاولة / طلبات QR": "Table Call / QR Orders",
  "طلبات عملاء QR": "Customer QR Orders",
  "تحديثات النظام": "System Updates",

  // DepartmentsGridHub Cards & Sub-sections
  "المنظومة التشغيلية الشاملة": "Complete Operational Suite",
  "نقطة البيع السريعة POS، الكابتن أوردر للطاولات، شاشة المطبخ والفرن، وتتبع الطلبات وإغلاق وردية الكاشير.":
    "Fast POS checkout, table captain ordering, smart kitchen/oven KDS, live order tracking, and cashier shift closing.",
  "8 وظائف تشغيلية": "8 Operational Modules",
  "مطعم وصالة": "Restaurant & Dine-in",
  "نقطة البيع (POS) الكاشير": "Cashier Point of Sale (POS)",
  "تسجيل المبيعات والفواتير السريعة": "Fast sales checkout & instant invoicing",
  "شاشة الكابتن أوردر للطاولات": "Captain Table Ordering Screen",
  "أوردرات الصالة وخدمة الطاولات": "Dine-in hall orders & table service",
  "شاشة المطبخ والفرن الذكية": "Smart Kitchen & Oven Display (KDS)",
  "متابعة تجهيز الأطباق والطلبات": "Live dish preparation & order tickets",
  "متابعة الطلبات والديليفري": "Orders & Delivery Tracking",
  "الطلبات الجارية والتوصيل": "Active orders & delivery dispatch",
  "إدارة الطاولات والباركود QR": "Tables & QR Code Management",
  "تخطيط الصالة والباركود الذكي": "Floor layout & smart QR self-ordering",
  "قائمة الطعام والوجبات (المنيو)": "Food Menu & Categories",
  "تعديل الأصناف والأسعار": "Manage menu items, categories & pricing",
  "مستودع وخامات المطعم": "Restaurant Pantry & Ingredients",
  "المخزون الداخلي السريع": "Internal kitchen stock & recipes",
  "إغلاق وردية كاشير المطعم": "Restaurant Cashier Shift Closing",
  "تقارير وتصفية وردية الكاشير": "Cashier shift reports & reconciliation",

  "المحلات والوحدات الاستثمارية": "Commercial Units & Leasing",
  "دليل المحلات والمستأجرين، عقود الإيجار السنوية والشهرية، متابعة التحصيل والدفعات، ومصروفات وتشغيل المول.":
    "Shops & tenants directory, annual/monthly lease contracts, rent collection tracking, and mall operating expenses.",
  "4 أقسام فرعية": "4 Sub-modules",
  "عقود وإيجارات": "Leases & Rents",
  "دليل المحلات والمستأجرين والعقود": "Shops, Tenants & Contracts Directory",
  "قائمة الوحدات والمستأجرين والعقود": "Commercial units, tenants & active leases",
  "متابعة الإيجارات والدفعات الشهرية": "Monthly Rent & Installments Tracking",
  "سجل التحصيل الشهري والمستحقات": "Monthly collection log & due balances",
  "مصروفات وتشغيل وصيانة المول": "Mall Operations & Maintenance Expenses",
  "تكاليف التشغيل والصيانة والأمن": "Utilities, maintenance & security costs",
  "التقارير المالية ونسب الإشغال": "Financial Reports & Occupancy Rates",
  "الملخص الإحصائي والمالي للمول": "Statistical & financial mall summary",

  "المرافق الترفيهية والتذاكر": "Entertainment Facilities & Ticketing",
  "نقطة بيع تذاكر الدخول والألعاب (POS)، فتح وإغلاق ورديات الكاشير، الخزائن التشغيلية الثمانية، وتقارير الإيرادات.":
    "Entry & rides ticket POS, cashier shift management, the 8 operational safes, and park revenue analytics.",
  "قسم الحديقة المستقل": "Standalone Park Suite",
  "تذاكر وألعاب": "Tickets & Rides",
  "نقطة بيع تذاكر الدخول والألعاب (POS)": "Park Entry & Rides Ticket POS",
  "إصدار تذاكر الدخول والباركود": "Issue entry tickets & barcode passes",
  "فتح وردية كاشير جديدة": "Open New Cashier Shift",
  "إطلاق وردية كاشير مع العهدة النقدية": "Start cashier shift with opening custody",
  "إغلاق وتسوية وردية الكاشير": "Close & Reconcile Cashier Shift",
  "تقارير الوردية والتسوية المالية": "Shift reports & cash handover settlement",
  "الخزائن التشغيلية الثمانية (8)": "The 8 Operational Treasuries",
  "متابعة أرصدة صناديق الحديقة": "Monitor balances across 8 park safes",
  "إدارة العملاء واشتراكات الزوار": "Visitor Directory & Subscriptions",
  "سجل الزوار والعملاء الدائمين": "Visitors log & regular memberships",
  "أسعار التذاكر وفئات الألعاب": "Ticket Pricing & Ride Categories",
  "تحديد تعرفة الدخول والألعاب": "Configure gate & ride ticket tariffs",
  "تقارير إيرادات الحديقة والورديات": "Park Revenue & Shifts Reports",
  "إحصائيات المبيعات والتحصيل": "Sales statistics & collection analytics",

  "المنظومة المحاسبية الموحدة": "Unified Financial & Accounting Suite",
  "كشف حساب الأستاذ العام، دفتر اليومية العامة، دليل وشجرة الحسابات، إدارة الخزائن، والتقارير المالية والميزانية.":
    "General Ledger statements, double-entry General Journal, Chart of Accounts, Treasury & Bank management, and Balance Sheet.",
  "ضم الحسابات والخزائن والتقارير": "Ledger, Treasuries & Statements",
  "حسابات موحدة": "Unified Accounting",
  "المركز المالي الشامل والميزانية": "Comprehensive Financial Position & Balance Sheet",
  "عرض الأصول والخصوم وقائمة الدخل الموحدة": "Unified Assets, Liabilities & Income Statement",
  "كشف حساب الأستاذ العام": "General Ledger Statement",
  "كشف حساب مفصل وأرصدة الحسابات": "Detailed account statements & running balances",
  "دفتر اليومية العامة والقيود المزدوجة": "General Journal & Double-Entry Posting",
  "تسجيل وترحيل قيود اليومية": "Record and post daily journal entries",
  "إدارة الخزائن والحسابات البنكية": "Treasuries & Bank Accounts Management",
  "الصناديق النقدية وحركات الخزينة": "Cash safes & inter-treasury movements",
  "دليل وشجرة الحسابات (Oracle)": "Chart of Accounts Tree (Oracle)",
  "شجرة الحسابات بالأصول والخصوم": "Hierarchical chart of assets & liabilities",
  "سندات الصرف والقبض المرحّلة": "Posted Payment & Receipt Vouchers",
  "سندات الإيرادات والمصروفات": "Official revenue & expense vouchers",
  "ميزان المراجعة المحاسبي": "Accounting Trial Balance",
  "توازن الأرصدة والمجاميع": "Debit/Credit balances & totals verification",
  "التقارير والميزانية العمومية": "Financial Reports & Balance Sheet",
  "قائمة الدخل والمركز المالي": "Income statement & financial position",
  "نماذج الطباعة الرسمية": "Official print & receipt templates",

  "شؤون الموظفين والصلاحيات": "Personnel, Payroll & Access Control",
  "دليل الموظفين، الحضور والانصراف، مسيرات الرواتب والسلف، وإدارة حسابات المستخدمين وتحديد أدوار الصلاحيات.":
    "Employee directory, attendance tracking, monthly payroll & loans, and user accounts with granular role permissions.",
  "ضم إدارة المستخدمين": "HR & User Access Control",
  "موارد ومستخدمين": "HR & Users",
  "سجل وبيانات الموظفين": "Employee Records & Profiles",
  "الملفات الشخصية والوظائف": "Staff profiles, roles & base salaries",
  "تسجيل الحضور والانصراف": "Daily Attendance & Time Tracking",
  "متابعة أوقات العمل والورديات": "Track daily check-ins, shifts & leaves",
  "مسيرات الرواتب الشهرية والبدلات": "Monthly Payroll & Allowances",
  "احتساب المستحقات الشهرية": "Calculate monthly salaries & deductions",
  "السلف والخصومات والمكافآت": "Employee Loans, Deductions & Bonuses",
  "حركات السلف والاستقطاعات": "Manage staff advances & installments",
  "إدارة مستخدمي النظام والصلاحيات": "System Users & Role Permissions (ACL)",
  "تحديد أدوار الوصول وحسابات الدخول": "Configure login accounts & access rights",

  "إدارة المخزون والمستودعات": "Inventory & Warehouses Management",
  "سلاسل الإمداد والمشتريات": "Supply Chain, Purchasing & Stock Control",
  "إدارة المستودعات، أصناف المخزون، التحويلات الداخلية، فواتير المشتريات والموردين، وتسويات الهالك والتوالف.":
    "Multi-warehouse stock, barcode items, internal transfers, purchase invoices, supplier ledgers, and waste write-offs.",
  "5 أقسام فرعية": "5 Sub-modules",
  "مستودعات وتوريد": "Warehouses & Supply",
  "أصناف المخزون وجرد المستودع": "Inventory Items & Stock Count",
  "متابعة أرصدة المواد وتنبيهات النواقص": "Monitor stock balances & low-stock alerts",
  "التحويلات الداخلية بين المستودعات": "Inter-Warehouse Stock Transfers",
  "نقل الخامات بين الفروع والمخازن": "Transfer materials between branches & stores",
  "فواتير المشتريات وسندات الاستلام": "Purchase Invoices & Receiving Notes",
  "تسجيل فواتير الشراء الواردة": "Record incoming supplier purchase bills",
  "إدارة الموردين والشركات": "Suppliers & Vendors Directory",
  "بيانات وحسابات الموردين": "Supplier profiles & payable balances",
  "تسويات الهالك والتوالف": "Waste, Spoilage & Stock Write-offs",
  "إثبات الفاقد وتكلفة الهدر": "Record damaged stock & waste cost",

  "تدقيق الورديات": "Shift Audit & Reconciliation",
  "مطابقة ورديات الكاشير والتحصيل": "Cashier Shift Matching & Cash Verification",
  "فحص ومطابقة جميع ورديات المطعم والحديقة والكاشير، تدقيق العجز والزيادة النقدية، ومراجعة سجلات الإغلاق في قاعدة البيانات.":
    "Inspect and reconcile all restaurant and park cashier shifts, audit cash shortage/surplus, and verify closing logs.",
  "رقابة الورديات": "Shift Control",
  "مطابقة سحابية ومحلية": "Cloud & Local Sync",
  "عرض ومطابقة الورديات المسجلة": "View & Reconcile Recorded Shifts",
  "فحص تقارير الإغلاق وحالات الترحيل": "Inspect closing reports & posting status",
  "فحص العجز والزيادة النقدية": "Cash Shortage & Surplus Variance Check",
  "مقارنة المبيعات المسجلة مع النقد الفعلي": "Compare book sales against actual cash",

  "الرقابة وتتبع الأنشطة الشاملة": "Comprehensive Activity & Security Audit",
  "السجل الرقابي الموثق لكافة العمليات المالية، فواتير المبيعات، حركات الخزائن، وتعديلات المستخدمين والصلاحيات لحظياً.":
    "Immutable audit trail for all financial transactions, sales invoices, treasury movements, and user permission updates.",
  "سجل رقابي وأمني": "Security Audit Log",
  "تتبع لحظي موثق": "Real-time Verified Log",
  "استعراض سجل الأحداث والأنشطة": "Browse Events & Activity Trail",
  "سجل زمني لجميع الحركات والتعديلات": "Chronological log of all system actions",
  "تصفية الحركات والرقابة الأمنية": "Filter Transactions & Security Control",
  "تتبع دقيق لكشف التلاعب ومطابقة التغييرات": "Detailed inspection of before/after changes",

  "خيارات المطور والنسخ الاحتياطي": "Developer Studio & System Backup",
  "المطور والنسخ الاحتياطي": "Developer & Backup",
  "تحديثات النظام وإدارة الإصدارات": "System Updates, Backups & Visual Studio",
  "فحص المزامنة مع GitHub، سجل التحديثات التلقائية للنظام، والتحكم في إعدادات التطوير والنسخ الاحتياطي.":
    "GitHub synchronization check, automated version updates, database backups, and Developer Studio Pro.",
  "تحديثات ونسخ": "Updates & Backups",
  "تحديث وتطوير": "System & DevTools",
  "استوديو المطور Pro (المحرر البصري)": "Developer Studio Pro (Visual Editor)",
  "تصميم الواجهات والمسودات والنشر الآمن": "Visual UI customization, drafts & safe publishing",
  "تحديثات النظام ومزامنة GitHub": "System Updates & GitHub Sync",
  "الإصدار والتحديثات التلقائية": "Version control & live updates",
  "فحص الاتصال والنسخ الاحتياطي": "Connection Diagnostics & Database Backup",
  "فحص حالة قاعدة البيانات والتخزين": "Database health check & backup export",

  // Navigation Registry Sub-items
  "لوحة إدارة المطعم": "Restaurant Management Hub",
  "نقطة بيع الكاشير (POS)": "Cashier Point of Sale (POS)",
  "شاشة الكابتن والصالة": "Captain & Dine-in Screen",
  "شاشة المطبخ والفرن (KDS)": "Kitchen & Oven Display (KDS)",
  "سجل الطلبات والفواتير": "Orders & Invoices Log",
  "إدارة المنيو وقائمة الطعام": "Menu & Food Categories",
  "ورديات كاشير المطعم": "Restaurant Cashier Shifts",
  "مصروفات وتسويات المطعم": "Restaurant Expenses & Adjustments",
  "لوحة إدارة المول": "Mall Management Hub",
  "دليل المحلات والمستأجرين": "Shops & Tenants Directory",
  "متابعة عقود الإيجار والدفعات": "Lease Contracts & Rent Payments",
  "مصروفات وتشغيل المول": "Mall Operations & Expenses",
  "سندات الصرف والقبض للمول": "Mall Payment & Receipt Vouchers",
  "التقارير المالية وإشغال المول": "Mall Financial & Occupancy Reports",
  "الحديقة والمرافق الترفيهية": "Park & Entertainment Facilities",
  "لوحة إدارة الحديقة": "Park Management Hub",
  "نقطة بيع تذاكر الحديقة (POS)": "Park Tickets POS",
  "ورديات كاشير الحديقة": "Park Cashier Shifts",
  "سندات الصرف والقبض للحديقة": "Park Payment & Receipt Vouchers",
  "أسعار وتصنيفات التذاكر": "Ticket Prices & Categories",
  "دليل عملاء الحديقة": "Park Customers Directory",
  "تقارير مبيعات وإيرادات الحديقة": "Park Sales & Revenue Reports",
  "المركز المالي ولوحة المحاسبة": "Financial Position & Accounting Hub",
  "قائمة المركز المالي الشامل": "Comprehensive Financial Position",
  "دفتر اليومية العامة": "General Journal",
  "إدارة الخزائن والصناديق": "Treasuries & Safes Management",
  "دليل وشجرة الحسابات": "Chart of Accounts Tree",
  "ميزان المراجعة بالأرصدة والمجاميع": "Trial Balance (Balances & Totals)",
  "القوائم المالية الختامية": "Final Financial Statements",
  "التقارير والتحليلات المالية": "Financial Reports & Analytics",
  "لوحة الموارد البشرية": "Human Resources Hub",
  "دليل الكادر والموظفين": "Staff & Employees Directory",
  "مسيرات الأجور والرواتب": "Payroll & Wage Sheets",
  "القروض والسلف المالية": "Financial Loans & Advances",
  "المستخدمين والصلاحيات (ACL)": "Users & Permissions (ACL)",
  "لوحة المخزون والمستودعات": "Inventory & Warehouses Hub",
  "إدارة المخازن والفروع": "Warehouses & Branches Management",
  "الأصناف المخزنية والباركود": "Stock Items & Barcodes",
  "التحويلات بين المخازن": "Inter-Warehouse Transfers",
  "سجل حركات المخزن والتسويات": "Stock Movements & Adjustments Log",
  "صلاحية وتتبع الدفعات": "Batch Expiry & Shelf-Life Tracking",
  "فواتير وأوامر الشراء": "Purchase Invoices & Orders",
  "إدارة الشركات والموردين": "Suppliers & Vendors Management",
  "الهالك والفاقد والتسويات الجردية": "Waste, Spoilage & Stock Audits",
  "تقارير وتحليلات المخزون": "Inventory Reports & Analytics",
  "لوحة تدقيق ومزامنة الورديات (الحديقة والمطعم)":
    "Shift Audit & Sync Hub (Park & Restaurant)",
  "سجل العمليات والرقابة الشاملة": "Comprehensive Operations & Audit Log",
  "تحديث السيستم والنظام المباشر": "Live System Update & Maintenance",
  "حزمة قاعدة بيانات أكسس (MS Access)": "MS Access Database Package",
  "فحص سلامة قواعد البيانات": "Database Integrity Diagnostics",
  "مزامنة GitHub وتحديثات النظام": "GitHub Sync & System Updates",
  "معلومات وحالة الخادم": "Server Status & Diagnostics",

  // ComprehensiveFinancialPositionCard & Executive Dashboard
  "المركز المالي الموحد المستقل ERP": "Unified ERP Financial Position",
  "مزامنة حية": "Live Sync",
  "الميزانية متزنة (الأصول = الخصوم + الملكية)":
    "Balance Sheet Balanced (Assets = Liabilities + Equity)",
  "فارق اتزان": "Balance Variance",
  "المركز المالي الشامل (الميزانية وقائمة الدخل الموحدة)":
    "Comprehensive Financial Position (Unified Balance Sheet & P&L)",
  "تجميع وتزامن لحظي لكافة المستجدات المالية في المول التجاري، حديقة الألعاب، المطعم ونقاط البيع، سندات المقبوضات والمدفوعات، ودفتر اليومية العامة ودليل الحسابات.":
    "Real-time financial aggregation across the Commercial Mall, Amusement Park, Restaurant & POS, Receipt/Payment Vouchers, General Journal, and Chart of Accounts.",
  "تحديث المزامنة": "Sync Now",
  "صافي الأرباح / النتيجة": "Net Profit / Result",
  "الإيرادات − المصروفات": "Revenues − Expenses",
  "إجمالي إيرادات القطاعات:": "Total Sector Revenues:",
  "إجمالي الأصول والموجودات": "Total Assets & Holdings",
  "الخزائن + البنوك + العهد + الأصول الثابتة": "Safes + Banks + Custody + Fixed Assets",
  "الالتزامات والخصوم": "Liabilities & Payables",
  "مديونيات الموردين والالتزامات القصيرة والاحتياطيات":
    "Supplier payables, short-term liabilities & provisions",
  "حقوق الملكية ورأس المال": "Owner's Equity & Capital",
  "رأس المال + الأرباح المبقاة ونتائج الفترة": "Capital + Retained Earnings & Period Result",
  "المستجدات اللحظية المباشرة للقطاعات التشغيلية المربوطة":
    "Live Financial Breakdown by Connected Operational Sector",
  "تزامن تلقائي مع كل عملية بيع أو تحصيل أو صرف سند":
    "Automatically synchronized with every sale, collection, or voucher",
  "قطاع المول التجاري": "Commercial Mall Sector",
  "إيجارات ومحلات والمرافق": "Shop leases, rents & utilities",
  "محل نشط": "Active Shops",
  "تحصيل الإيجارات:": "Rent Collections:",
  "إيرادات أخرى ومرافق:": "Other & Utility Revenues:",
  "مصروفات وصيانة:": "Expenses & Maintenance:",
  "صافي أرباح المول:": "Net Mall Profit:",
  "الحديقة والألعاب": "Amusement Park & Rides",
  "تذاكر وورديات ترفيهية": "Entry tickets & entertainment shifts",
  "مبيعات التذاكر والألعاب:": "Tickets & Rides Sales:",
  "مقبوضات ورديات الحديقة:": "Park Shift Collections:",
  "عدد الورديات المنفذة:": "Completed Shifts:",
  "إجمالي إيراد الحديقة:": "Total Park Revenue:",
  "المطعم ونقطة البيع": "Restaurant & Point of Sale",
  "طلبات الصالة والفرن والدليفري": "Dine-in, oven & delivery orders",
  "مبيعات الكاش النقدية:": "Cash Sales:",
  "مبيعات البطاقات (Visa/Card):": "Card / Visa Sales:",
  "إجمالي الطلبات المسجلة:": "Total Recorded Orders:",
  "مبيعات المطعم الموحدة:": "Unified Restaurant Sales:",
  "المقبوضات والمدفوعات المباشرة": "Direct receipts & disbursements",
  "سندات القبض (+):": "Receipt Vouchers (+):",
  "سندات الصرف (-):": "Payment Vouchers (-):",
  "إجمالي السندات النشطة:": "Total Active Vouchers:",
  "صافي تدفق السندات:": "Net Vouchers Cashflow:",
  "✓ الميزانية متزنة 100%": "✓ 100% Balanced",
  "معادلة الميزانية الموحدة: الأصول": "Unified Balance Equation: Assets",
  "الخصوم والملكية": "Liabilities & Equity",
  "المركز المالي الموحد": "Unified Financial Position",
  "نفس مصدر البيانات المستخدم في دليل الحسابات وحساب الأستاذ والخزائن.":
    "Driven by the same single source of truth as Chart of Accounts, General Ledger, and Treasuries.",
  "نتيجة موجبة": "Positive Net",
  "نتيجة سالبة": "Negative Net",
  "مصدر محاسبي": "Accounting Source",
  "إجمالي القيود المسجلة": "Total Recorded Entries",
  "مرتبط مباشرة بدليل الحسابات": "Directly linked to Chart of Accounts",
  "مبيعات اليوم التشغيلية": "Today's Operating Sales",
  "من دليل الحسابات المحاسبي": "From Accounting Ledger",
  "متزامن مع حساب الأستاذ": "Synced with General Ledger",
  "إجمالي أرصدة الخزائن (كاش)": "Total Cash Safes Balance",
  "الرصيد المحاسبي للخزائن النقدية": "Book balance of cash treasuries",
  "آمن ومتوازن": "Secure & Balanced",
  "الحسابات البنكية والودائع": "Bank Accounts & Deposits",
  "حسابات البنوك الظاهرة في دليل الحسابات": "Bank accounts in Chart of Accounts",
  "تقييم المخزون الحالي": "Current Inventory Valuation",
  "إجمالي أصول المواد بالمستودع": "Total warehouse stock assets",
  "تفاصيل أرصدة الخزائن والصناديق النقدية بالفرع":
    "Branch Cash Safes & Treasury Balances Breakdown",
  "خزائن ودفاتر": "Treasuries & Ledgers",
  "تطور الإيرادات والمبيعات التشغيلية لآخر 7 أيام":
    "Operating Revenue & Sales Trend (Last 7 Days)",

  // Internal Messenger (Chatbot.tsx)
  "الدردشة الداخلية": "Internal Team Messenger",
  "جميع موظفي المؤسسة": "All Organization Staff",
  "الزملاء": "Colleagues",
  "مجموعات الأقسام": "Department Groups",
  "ابحث بالاسم أو الرقم الوظيفي أو الوظيفة...": "Search by name, employee ID, or role...",
  "أونلاين": "Online",
  "أوفلاين": "Offline",
  "ابدأ المحادثة مع": "Start conversation with",
  "مدير التشغيل العام": "General Operations Manager",
  "مشرف الفروع": "Branches Supervisor",
  "فتح محادثات فريق العمل الداخلية": "Open Internal Team Messenger",
  "اكتب رسالتك هنا...": "Type your message here...",

  // Users & Permissions (UsersPageView.tsx)
  "المدير العام (Super Admin) - كامل الصلاحيات": "Super Admin — Full System Access",
  "مدير النظام / مدير فرع": "System Admin / Branch Manager",
  "1. مربع قسم: إدارة المطعم": "1. Module: Restaurant Management",
  "2. مربع قسم: إدارة المول": "2. Module: Mall Management",
  "3. مربع قسم: إدارة الحديقة": "3. Module: Park Management",
  "4. مربع قسم: الإدارة المالية": "4. Module: Financial Management",
  "5. مربع قسم: الموارد البشرية والمستخدمين": "5. Module: HR & Users Management",
  "6. مربع قسم: إدارة المخزون والمستودعات": "6. Module: Inventory & Warehouses",
  "7. مربع قسم: تدقيق الورديات": "7. Module: Shift Audit & Reconciliation",
  "8. مربع قسم: سجل العمليات": "8. Module: Operations & Security Log",
  "9. مربع قسم: خيارات المطور والنسخ الاحتياطي": "9. Module: Developer & System Backup",
  "الدخول إلى صفحة إدارة المطعم": "Access Restaurant Management Module",
  "الدخول إلى صفحة نقطة البيع (POS) الكاشير": "Access Cashier POS Screen",
  "الدخول إلى صفحة الكابتن أوردر للطاولات": "Access Captain Table Ordering Screen",
  "الدخول إلى صفحة المطبخ والفرن الذكية (KDS)": "Access Smart Kitchen & Oven Screen (KDS)",
  "الدخول إلى صفحة متابعة الطلبات والفواتير": "Access Orders & Invoices Tracking",
  "الدخول إلى صفحة طلبات التوصيل الخارجي (الديليفري)": "Access External Delivery Orders",
  "الدخول إلى صفحة إدارة الطاولات والباركود QR": "Access Tables & QR Code Management",
  "الدخول إلى صفحة قائمة الطعام والوجبات (المنيو)": "Access Food Menu & Items Management",
  "الدخول إلى صفحة مستودع وخامات المطعم": "Access Restaurant Pantry & Ingredients",
  "الدخول إلى صفحة سندات الصرف والقبض للمطعم": "Access Restaurant Vouchers",
  "الدخول إلى صفحة الكاشير والخزينة": "Access Cashier & Treasury Screen",
  "الدخول إلى صفحة ورديات كاشير المطعم وإغلاقها": "Access Restaurant Cashier Shifts",
  "الدخول إلى صفحة إدارة المول": "Access Mall Management Module",
  "الدخول إلى صفحة دليل المحلات والمستأجرين والعقود": "Access Mall Shops, Tenants & Contracts",
  "الدخول إلى صفحة متابعة الإيجارات والدفعات الشهرية": "Access Monthly Rent Payments",
  "الدخول إلى صفحة مصروفات وتشغيل وصيانة المول": "Access Mall Operations & Expenses",
  "الدخول إلى صفحة سندات الصرف والقبض للمول": "Access Mall Vouchers",
  "الدخول إلى صفحة التقارير المالية ونسب الإشغال للمول": "Access Mall Financial & Occupancy Reports",
  "الدخول إلى صفحة إدارة الحديقة": "Access Park Management Module",
  "الدخول إلى صفحة نقطة بيع تذاكر الدخول والألعاب (POS)": "Access Park Tickets POS",
  "الدخول إلى صفحة ورديات كاشير الحديقة والتشغيل": "Access Park Cashier Shifts",
  "الدخول إلى صفحة الخزائن التشغيلية الثمانية (8)": "Access The 8 Operational Treasuries",
  "الدخول إلى صفحة سجل التذاكر واسترجاعها": "Access Tickets Log & Refunds",
  "الدخول إلى صفحة إدارة العملاء واشتراكات الزوار": "Access Park Visitors & Subscriptions",
  "الدخول إلى صفحة أسعار التذاكر وفئات الألعاب": "Access Ticket Prices & Ride Categories",
  "الدخول إلى صفحة سندات الصرف والقبض للحديقة": "Access Park Vouchers",
  "الدخول إلى صفحة تقارير إيرادات الحديقة والورديات": "Access Park Revenue & Shift Reports",
  "الدخول إلى صفحة الإدارة المالية": "Access Financial Management Module",
  "الدخول إلى صفحة المركز المالي الشامل والميزانية": "Access Comprehensive Financial Position",
  "الدخول إلى صفحة كشف حساب الأستاذ العام": "Access General Ledger Statement",
  "الدخول إلى صفحة دفتر اليومية العامة والقيود المزدوجة": "Access General Journal & Double-Entry",
  "الدخول إلى صفحة سندات الصرف والقبض المرحّلة": "Access Posted Payment & Receipt Vouchers",
  "الدخول إلى صفحة دليل وشجرة الحسابات": "Access Chart of Accounts Tree",
  "الدخول إلى صفحة إدارة الخزائن والحسابات البنكية": "Access Treasuries & Bank Accounts",
  "الدخول إلى صفحة التقارير المالية والميزانية العمومية": "Access Financial Reports & Balance Sheet",
  "الدخول إلى صفحة ميزان المراجعة المحاسبي": "Access Accounting Trial Balance",
  "الدخول إلى صفحة القوائم المالية الختامية": "Access Final Financial Statements",
  "الدخول إلى صفحة تصميم وإدارة الإيصالات والسندات": "Access Receipts & Vouchers Designer",
  "الدخول إلى صفحة الموارد البشرية والمستخدمين": "Access HR & Users Module",
  "الدخول إلى صفحة سجل وبيانات الموظفين": "Access Employee Records & Profiles",
  "الدخول إلى صفحة تسجيل الحضور والانصراف": "Access Attendance & Time Tracking",
  "الدخول إلى صفحة مسيرات الرواتب الشهرية والبدلات": "Access Monthly Payroll Sheets",
  "الدخول إلى صفحة السلف والخصومات والقروض المالية": "Access Employee Loans & Deductions",
  "الدخول إلى صفحة إدارة مستخدمي النظام والصلاحيات": "Access System Users & Permissions",
  "الدخول إلى صفحة إدارة المخزون والمستودعات": "Access Inventory & Warehouses Module",
  "الدخول إلى صفحة إدارة المخازن والفروع": "Access Warehouses & Branches",
  "الدخول إلى صفحة أصناف المخزون وجرد المستودع والباركود": "Access Inventory Items & Barcodes",
  "الدخول إلى صفحة التحويلات الداخلية بين المستودعات": "Access Inter-Warehouse Transfers",
  "الدخول إلى صفحة فواتير المشتريات وسندات الاستلام": "Access Purchase Invoices & Receiving",
  "الدخول إلى صفحة إدارة الموردين والشركات": "Access Suppliers & Vendors",
  "الدخول إلى صفحة سجل حركات المخزن والتسويات": "Access Stock Movements & Adjustments",
  "الدخول إلى صفحة صلاحية وتتبع الدفعات": "Access Batch Expiry Tracking",
  "الدخول إلى صفحة تسويات الهالك والتوالف": "Access Waste & Spoilage Write-offs",
  "الدخول إلى صفحة تقارير وتحليلات المخزون": "Access Inventory Reports & Analytics",
  "الدخول إلى صفحة إعدادات المخزن": "Access Warehouse Settings",
  "الدخول إلى صفحة تدقيق الورديات": "Access Shift Audit Module",
  "الدخول إلى صفحة عرض ومطابقة الورديات المسجلة": "Access Recorded Shifts Reconciliation",
  "الدخول إلى صفحة فحص العجز والزيادة النقدية": "Access Cash Variance Inspection",
  "الدخول إلى صفحة سجل العمليات": "Access Operations Audit Log Module",
  "الدخول إلى صفحة تصفية وتصدير سجلات الرقابة الأمنية": "Access Security Audit Log Export",
  "الدخول إلى صفحة خيارات المطور والنسخ الاحتياطي": "Access Developer & Backup Module",
  "الدخول إلى صفحة استوديو المطور Pro (المحرر البصري)": "Access Developer Studio Pro",
  "الدخول إلى صفحة النسخ الاحتياطي واستعادة البيانات": "Access System Backup & Restore",

  // === Employee Custody (العهد المسلّمة) ===
  "العهد المسلّمة للموظفين (Employee Custodies)": "Employee Custodies",
  "العهد المسلّمة للموظفين": "Employee Custodies",
  "متابعة العهد النقدية المسلّمة، تسجيل المشتريات والمستندات بنفس عملة العهدة، والتسوية والترحيل المحاسبي التلقائي": "Track issued cash custodies, record purchases & receipts in the custody currency, and auto-settle with accounting journals",
  "إجمالي العهد المفتوحة:": "Total Open Custodies:",
  "صرف عهدة جديدة (سند صرف)": "Disburse New Custody (Payment Voucher)",
  "العهد المفتوحة": "Open Custodies",
  "العهد المُسوّاة": "Settled Custodies",
  "لا توجد عهد مفتوحة حالياً": "No open custodies currently",
  "لا توجد عهد مُسوّاة بعد": "No settled custodies yet",
  "لم يتم صرف أي عهد موظفين بعد": "No employee custodies have been disbursed yet",
  "لصرف عهدة جديدة، افتح «إصدار سند مالي ← سند صرف»، اختر الموظف ثم حدّد خيار «صرف عهدة موظف».": "To disburse a new custody, open Issue Financial Voucher -> Payment Voucher, select an employee, and check Disburse Employee Custody.",
  "مُسوّاة ومُرحّلة": "Settled & Posted",
  "مفتوحة قيد التنفيذ": "Open / In Progress",
  "تاريخ الصرف": "Disbursement Date",
  "مبلغ العهدة": "Custody Amount",
  "قيمة العهدة": "Custody Amount",
  "مبلغ العهدة المنصرف": "Disbursed Custody Amount",
  "متبقي للخزينة": "Return to Treasury",
  "مستحق للموظف": "Due to Employee",
  "الفرق": "Difference",
  "صافي الفرق": "Net Difference",
  "تسجيل المشتريات": "Record Purchases",
  "تسوية العهدة": "Settle Custody",
  "صرف عهدة موظف (فتح سجل عهدة قابل للتسوية)": "Disburse Employee Custody (Open Settleable Custody Record)",
  "مُفعّل — حساب العهد 15010900": "Enabled — Custody Account 15010900",
  "عند الحفظ سيتم تسجيل العهدة في مربع العهد بصفحة الإدارة المالية لإضافة المشتريات والمستندات وتسويتها محاسبياً.": "On save, this custody will appear in Financial Management -> Employee Custodies for purchases, receipts, and accounting settlement.",
  "اختر الموظف مستلم العهدة من القائمة أعلاه أولاً لتفعيل مربع تحديد صرف العهدة.": "Select the receiving employee above first to enable the Disburse Custody checkbox.",
  "صرف عهدة موظف": "Employee Custody Disbursement",
  "بيان / غرض العهدة": "Custody Purpose / Statement",
  "ملاحظات إضافية على العهدة": "Additional Custody Notes",
  "كشف المشتريات": "Purchases Statement",
  "إضافة سطر مشتريات": "Add Purchase Row",
  "البيان / الصنف أو المصروف": "Item / Expense Description",
  "سعر الوحدة": "Unit Price",
  "مستندات وفواتير المشتريات": "Purchase Receipts & Documents",
  "ارفع صور الفواتير أو ملفات PDF ليتم حفظها داخل العهدة وطباعتها مع مستند التسوية": "Upload invoice images or PDF files to save inside the custody and include on the printed settlement document",
  "رفع مستندات / صور فواتير": "Upload Documents / Receipts",
  "إجمالي المشتريات المسجلة": "Total Recorded Purchases",
  "المتبقي (يرد إلى الخزينة عند التسوية)": "Remaining (Returns to Treasury on Settlement)",
  "الفرق (يُصرف للموظف عند التسوية)": "Difference (Paid to Employee on Settlement)",
  "متطابق تماماً بدون فرق": "Exact Match — Zero Difference",
  "حفظ المشتريات والمستندات في العهدة": "Save Purchases & Documents in Custody",
  "حفظ والانتقال لتسوية العهدة": "Save & Proceed to Settlement",
  "إجراء التسوية المالية المطلوب الموافقة عليه:": "Financial Settlement Action Requiring Approval:",
  "الخزينة المستلمة لباقي العهدة": "Treasury Receiving Remaining Cash",
  "الخزينة التي سيتم صرف الفرق منها للموظف": "Treasury Paying Difference to Employee",
  "ملاحظات التسوية (اختياري)": "Settlement Notes (Optional)",
  "موافقة وتسوية العهدة وطباعة المستند": "Approve, Settle Custody & Print Document",
  "تسوية وإقفال العهدة": "Settle & Close Custody",
  "تسجيل مشتريات ومستندات العهدة": "Record Custody Purchases & Documents",
  "تعديل بيانات العهدة": "Edit Custody Details",
  "مفتوحة": "Open",
  "مُسوّاة": "Settled",
  "مستندات": "Documents",
  "عهد الموظفين النقدية": "Employee Cash Custodies",
  "مصروفات ومشتريات العهد": "Custody Purchases & Expenses",

  // === Vouchers, Phone Country Code & Auto-WhatsApp ===
  "الموظف (سلفة / راتب / عهدة)": "Employee (Loan / Salary / Custody)",
  "-- بدون موظف / اختر الموظف --": "-- No Employee / Select Employee --",
  "رقم الهاتف في السند (واتساب)": "Voucher Phone Number (WhatsApp)",
  "إشعار واتساب التلقائي": "Automatic WhatsApp Notification",
  "إرسال رسالة واتساب تلقائياً عند الحفظ": "Auto-send WhatsApp message on save",
  "أضف رقم هاتف لتفعيل الإرسال التلقائي": "Add a phone number to enable auto-send",
  "كود الدولة": "Country Code",
  "بدون أول صفر": "Without leading zero",
  "إصدار سند مالي (قبض / صرف)": "Issue Financial Voucher (Receipt / Payment)",
  "تسجيل سندات القبض والصرف والترحيل التلقائي للخزائن والحسابات": "Record receipt & payment vouchers with automatic posting to treasuries and accounts",
  "إنشاء قيد يومية": "Create Journal Entry",
  "إدخال قيد مزدوج متزن متعدد العملات والترحيل المباشر للأستاذ العام": "Post balanced multi-currency double-entry journals directly to General Ledger",
  "مسودات قيود محفوظة": "Saved Journal Drafts",

  // === Captain Order Loud Alerts ===
  "التنبيه الصوتي مُفعّل": "Loud Alerts On",
  "الصوت مكتوم": "Sound Muted",
  "اختبار الصوت": "Test Sound",
  "تم الاستلام / إيقاف الصوت": "Acknowledge & Silence",
  "استدعاء كابتن": "Captain Call",
  "طلب فاتورة": "Bill Request",
  "استدعاء": "Call",
  "إغلاق الكل": "Dismiss All",
  "باركود عام للمنيو": "General Menu QR",
  "مسح الطلبات المعلقة": "Clear Pending Orders",
  "إضافة طاولة": "Add Table",
  "تعديل الطاولات": "Edit Tables",

  // === Training & Practical Simulation Exams ===
  "التدريب والاختبارات": "Training & Exams",
  "مركز التدريب والاختبارات": "Training & Exams Center",
  "قسم الاختبارات": "Exams Section",
  "الاختبارات التطبيقية": "Practical Simulation Exams",
  "بدء اختبار جديد": "Start New Exam",
  "نتائج الاختبارات": "Exam Results",
  "سجل نتائج الاختبارات": "Exam Results Log",
  "اختبار تطبيقي (محاكاة)": "Practical Simulation Exam",
  "مستوى الصعوبة": "Difficulty Level",
  "سهل": "Easy",
  "مبتدئ": "Beginner",
  "متوسط": "Intermediate",
  "صعب": "Hard",
  "متقدم": "Advanced",
  "الوقت المتبقي": "Time Remaining",
  "مدة الاختبار": "Exam Duration",
  "بدء الاختبار": "Start Exam",
  "إنهاء الاختبار وعرض النتيجة": "Finish Exam & View Result",
  "نتيجة الاختبار": "Exam Result",
  "ناجح": "Passed",
  "راسب": "Failed",
  "نسبة النجاح": "Pass Rate",
  "التخصص": "Specialty",

  // === Offline-First & Auto-Sync ===
  "مزامنة...": "Syncing...",
  "تثبيت التطبيق": "Install App",
  "تثبيت": "Install",
  "وضع العمل بدون إنترنت": "Offline Mode",
  "متصل ومُزامَن": "Online & Synced",
  "مزامنة فورية": "Instant Sync",
  "مزامنة فورية مع قاعدة البيانات و Vercel": "Instant Sync with Supabase & Vercel",
  "التنقل السريع بين الأقسام": "Quick Module Switcher",

  // === Reports, Stocktake (الجرد), Vouchers, Shifts & Reservations ===
  "استمارة ومحضر الجرد الذكي للمخزون": "Smart Inventory Stocktake Form & Report",
  "قائمة الجرد الذكي للمخزون": "Smart Inventory Stocktake List",
  "نظام إدارة المستودعات والرقابة المخزنية الذكية": "Smart Warehouse & Inventory Control System",
  "نموذج جرد أعمى للمطابقة الميدانية (بدون إظهار الرصيد الدفتري)": "Blind Stocktake Form (Book Balance Hidden)",
  "نموذج جرد تفصيلي بالمقارنة مع الرصيد الدفتري": "Detailed Stocktake Form (With Book Balance Comparison)",
  "رقم محضر الجرد:": "Stocktake Sheet No.:",
  "تاريخ وتوقيت الإصدار:": "Issue Date & Time:",
  "الفرع:": "Branch:",
  "المستودع / المخزن المستهدف:": "Target Warehouse:",
  "جميع المخازن (جرد شامل)": "All Warehouses (Full Stocktake)",
  "إجمالي عدد الأصناف بالقائمة:": "Total Items in List:",
  "أصناف دون الحد الأدنى:": "Items Below Minimum Level:",
  "مسؤول الجرد الميداني:": "Field Stocktake Officer:",
  "إجمالي القيمة الدفترية:": "Total Book Value:",
  "لجنة الجرد": "Stocktake Committee",
  "تعليمات الجرد الذكي:": "Stocktake Instructions:",
  "ضع علامة (✓) في مربع الفحص": "Check (✓) the inspection box",
  "بجانب كل صنف فور عده، واكتب الكمية الفعلية وحالة الصلاحية بدقة.": "next to each item after counting, and accurately record the actual quantity and expiry condition.",
  "تاريخ الجرد الفعلي:": "Actual Stocktake Date:",
  "فحص": "Check",
  "كود الصنف": "Item Code",
  "اسم الصنف المخزني": "Inventory Item Name",
  "التصنيف": "Category",
  "الكمية الفعلية المعدودة": "Actual Counted Qty",
  "الفرق (عجز / +زيادة)": "Variance (-Short / +Over)",
  "حالة الصنف والصلاحية": "Condition & Expiry",
  "لا توجد أصناف مخزنية مسجلة في هذا النطاق": "No inventory items recorded in this scope",
  "ملاحظات لجنة الجرد والتسويات المقترحة (تلف / عجز / زيادة):": "Stocktake Committee Notes & Proposed Adjustments (Damage / Shortage / Surplus):",
  "أمين المستودع المسؤول": "Warehouse Keeper",
  "عضو / رئيس لجنة الجرد الميداني": "Stocktake Committee Lead",
  "مراجعة واعتماد المدير المالي": "Financial Manager Approval",
  "الاسم والتوقيع": "Name & Signature",
  "الاسم والتوقيع والختم": "Name, Signature & Stamp",
  "استمارة جرد ذكية معتمدة صادرة من نظام Restocash ERP": "Official Smart Stocktake Form Issued by Restocash ERP",
  "رقم المرجع:": "Reference No.:",
  "يرجى حفظ الأصل الموقّع في أرشيف الرقابة المخزنية": "Please retain the signed original in the inventory control archive",
  "سليم": "Good",
  "تالف": "Damaged",
  "منتهي": "Expired",
  "منخفض": "Low",
  "تقرير الجرد": "Stocktake Report",
  "تقرير المخزون": "Inventory Report",
  "تقرير حركة المخزون": "Inventory Movements Report",
  "تقرير الأصناف الناقصة": "Low Stock Report",
  "تقرير الهالك والتالف": "Waste & Damaged Stock Report",
  "تقرير تكلفة الطعام": "Food Cost Report",
  "تقرير إغلاق وردية كاشير المطعم والحركات المحاسبية": "Restaurant Cashier Shift Closing & Accounting Report",
  "نظام إدارة المطعم ونقاط البيع المتكامل — ترحيل القيود اليومية والمبيعات والمرتجعات": "Integrated Restaurant POS — Daily Journal Entries, Sales & Refunds",
  "Restocash ERP — تقرير إغلاق وردية تذاكر ومرافق الحديقة": "Restocash ERP — Park Tickets & Facilities Shift Closing Report",
  "وثيقة محاسبية رسمية معتمدة ومرفق بها قيود الإقفال وحركات المبيعات والمرتجع": "Official Accounting Shift Closing Document with Journal Entries, Sales & Refunds",
  "مستند رقم:": "Document No.:",
  "تاريخ الطباعة:": "Print Date:",
  "سند وتقرير مالي رسمي - Restocash ERP": "Official Financial Voucher & Report - Restocash ERP",
  "نظام الإدارة المالية والمحاسبية الشامل — Restocash ERP": "Comprehensive Financial & Accounting System — Restocash ERP",
  "نظام الإدارة المالية والتشغيلية الشامل — Restocash ERP": "Comprehensive Financial & Operations System — Restocash ERP",
  "إعداد المحاسب / المسؤول": "Prepared By Accountant",
  "اعتماد الإدارة المالية": "Financial Management Approval",
  "مستند محاسبي صادر من نظام Restocash ERP": "Official Accounting Document Issued by Restocash ERP",
  "صفحة 1 من 1": "Page 1 of 1",
  "لا توجد بيانات ضمن الفترة المحددة": "No data available for the selected period",
  "معاينة وطباعة المستند المالي": "Financial Document Print Preview",
  "معاينة حية للتقرير قبل الطباعة — جاهز للطباعة المباشرة أو الحفظ كملف PDF": "Live Report Preview — Ready to Print or Save as PDF",
  "طباعة التقرير الآن / حفظ PDF": "Print Now / Save PDF",
  "فتح في نافذة مستقلة": "Open in New Window",
  "تنزيل التقرير": "Download Report",
  "إغلاق المعاينة": "Close Preview",
  "سند رسمي صادر من نظام Restocash ERP — نموذج نصف ورقة A4 (210×148mm)": "Official Voucher — Restocash ERP — Top Half-A4 Format (210×148mm)",
  "معتمد ومرحّل محاسبياً": "Approved & Posted",
  "المبلغ المقبوض:": "Amount Received:",
  "المبلغ المصروف:": "Amount Paid:",
  "معامل الصرف:": "Exchange Rate:",
  "إجمالي الفاتورة:": "Invoice Total:",
  "متبقي آجل:": "Remaining Credit:",
  "استلمنا من": "Received From",
  "يصرف إلى": "Paid To",
  "المودِع / الدافع": "Payer / Depositor",
  "أمين الخزينة / المحاسب": "Cashier / Accountant",
  "اعتماد الإدارة": "Management Approval",
  "البند / التصنيف": "Category / Item",
  "الحساب المحاسبي": "Ledger Account",
  "متزن ✓": "Balanced ✓",
  "مدين (Debit)": "Debit",
  "دائن (Credit)": "Credit",
  "مسمى الوردية:": "Shift Name:",
  "الكاشير المسؤول:": "Cashier:",
  "وقت البدء:": "Start Time:",
  "وقت الإغلاق:": "Close Time:",
  "عميل نقدي": "Walk-in Customer",
  "فيزا": "Visa",
  "آجل": "Credit",
  "تيك أواي": "Takeaway",
  "الحجوزات الحالية": "Current Reservations",
  "فتح حجز جديد": "New Reservation",
  "تعديل الحجز": "Edit Reservation",
  "إيصال استلام حجز": "Reservation Deposit Receipt",
  "تصفية الحجز": "Reservation Settlement",
  "المبلغ الفعلي المستلم": "Actual Cash Received",
  "مبلغ الوردية الحالي": "Current Shift Amount",
  "مبلغ الحجز المضاف": "Applied Reservation Amount",
  "الإجمالي العام للوردية": "Shift Grand Total",
  "عجز الوردية": "Shift Deficit",
  "حجز تذاكر الدخول (الحديقة)": "Park Entry Tickets Allocation",
  "حجز المطعم": "Restaurant Allocation",
  "إجمالي مبلغ الحجز": "Total Reservation Amount",
  "تاريخ ووقت الانتهاء": "End Date & Time",
  "تحت التصفية": "Active / Pending Settlement",
  "تصفية جزئية": "Partially Settled",
  "تمت التصفية": "Settled",
};

const ARABIC_CHAR_REGEX = /[\u0600-\u06FF]/;

function normalizeArabicKey(str: string): string {
  return str
    .trim()
    .replace(/[\u064B-\u065F\u0670]/g, "") // strip diacritics
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ");
}

const NORMALIZED_AR_TO_EN: Record<string, string> = {};
Object.entries(AR_TO_EN_DICTIONARY).forEach(([ar, en]) => {
  const norm = normalizeArabicKey(ar);
  if (norm && !NORMALIZED_AR_TO_EN[norm]) {
    NORMALIZED_AR_TO_EN[norm] = en;
  }
});

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Separate multi-word / long phrases from short single-word entries so short words
// never replace substrings inside longer Arabic words (e.g. "تم" inside "اعتماد").
const PHRASE_ENTRIES: [string, string][] = [];
const WORD_REGEX_ENTRIES: [RegExp, string, string][] = [];

Object.entries(AR_TO_EN_DICTIONARY)
  .sort((a, b) => b[0].length - a[0].length)
  .forEach(([ar, en]) => {
    const trimmed = ar.trim();
    if (!trimmed) return;
    const isSingleShortWord = !trimmed.includes(" ") && trimmed.length <= 7;
    if (isSingleShortWord) {
      const regex = new RegExp(
        `(?<![\\u0600-\\u06FF])${escapeRegExp(trimmed)}(?![\\u0600-\\u06FF])`,
        "g",
      );
      WORD_REGEX_ENTRIES.push([regex, en, trimmed]);
    } else {
      PHRASE_ENTRIES.push([ar, en]);
    }
  });

// Map to remember original text on DOM nodes
const nodeOriginalTextMap = new WeakMap<Node, string>();
const nodeLastTranslatedMap = new WeakMap<Node, string>();
const elementOriginalAttributesMap = new WeakMap<
  HTMLElement,
  { placeholder?: string; title?: string; ariaLabel?: string }
>();

export class TranslationService {
  private currentLang: AppLanguage = "ar";
  private isObserving = false;
  private isTranslating = false;
  private observer: MutationObserver | null = null;
  private listeners: Set<(lang: AppLanguage) => void> = new Set();

  constructor() {
    if (typeof window !== "undefined") {
      const stored = localStorage.getItem("app_lang") as AppLanguage;
      this.currentLang = stored === "en" ? "en" : "ar";
    }
  }

  getLanguage(): AppLanguage {
    return this.currentLang;
  }

  subscribe(listener: (lang: AppLanguage) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setLanguage(lang: AppLanguage): void {
    this.currentLang = lang;
    this.listeners.forEach((fn) => {
      try {
        fn(lang);
      } catch {}
    });
    if (typeof window !== "undefined") {
      localStorage.setItem("app_lang", lang);
      document.documentElement.lang = lang;
      document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";

      if (lang === "en") {
        this.applyFullTranslation();
        // Re-sweep after React commits any async portals / tab updates
        window.setTimeout(() => {
          if (this.currentLang === "en") this.applyFullTranslation();
        }, 60);
        window.setTimeout(() => {
          if (this.currentLang === "en") this.applyFullTranslation();
        }, 280);
      } else {
        this.restoreFullArabic();
      }

      window.dispatchEvent(new CustomEvent("app_lang_changed", { detail: { lang } }));
    }
  }

  // React translation helper function
  t(text: string, forceLang?: AppLanguage): string {
    if (!text || typeof text !== "string") return text;
    const targetLang = forceLang || this.currentLang;
    if (targetLang === "ar") return text;
    return this.translateTextString(text);
  }

  translateTextString(arabicText: string): string {
    if (!arabicText || !arabicText.trim()) return arabicText;
    if (!ARABIC_CHAR_REGEX.test(arabicText)) return arabicText;

    const trimmed = arabicText.trim();
    const directHit =
      AR_TO_EN_DICTIONARY[trimmed] || NORMALIZED_AR_TO_EN[normalizeArabicKey(trimmed)];
    if (directHit) {
      const idx = arabicText.indexOf(trimmed);
      const leading = idx >= 0 ? arabicText.slice(0, idx) : "";
      const trailing = idx >= 0 ? arabicText.slice(idx + trimmed.length) : "";
      return `${leading}${directHit}${trailing}`;
    }

    let translated = arabicText;
    for (const [arPhrase, enPhrase] of PHRASE_ENTRIES) {
      if (translated.includes(arPhrase)) {
        translated = translated.split(arPhrase).join(enPhrase);
      }
    }

    if (ARABIC_CHAR_REGEX.test(translated)) {
      for (const [wordRegex, enWord, rawWord] of WORD_REGEX_ENTRIES) {
        if (translated.includes(rawWord)) {
          translated = translated.replace(wordRegex, enWord);
        }
      }
    }

    return translated;
  }

  /**
   * Translates a full printable HTML document (for iframes / PDF reports / stocktake sheets)
   * into clean LTR English when targetLang is "en" (or current language is "en").
   */
  translateHtmlDocument(html: string, forceLang?: AppLanguage): string {
    const targetLang = forceLang || this.currentLang;
    if (targetLang !== "en" || !html) return html;

    let result = html
      .replace(/<html([^>]*?)\blang=["']ar["']/gi, '<html$1lang="en"')
      .replace(/<html([^>]*?)\bdir=["']rtl["']/gi, '<html$1dir="ltr"')
      .replace(/direction\s*:\s*rtl/gi, "direction: ltr")
      .replace(/text-align\s*:\s*right/gi, "text-align: left")
      .replace(/border-right\s*:/gi, "border-left:")
      .replace(/padding-right\s*:/gi, "padding-left:")
      .replace(/margin-right\s*:/gi, "margin-left:");

    // Ensure <html ...> has dir="ltr" lang="en" if not present
    if (!/<html[^>]*dir=/i.test(result)) {
      result = result.replace(/<html/i, '<html lang="en" dir="ltr"');
    }

    // Use DOMParser in browser environments for exact safe text-node translation (skipping <style>/<script>)
    if (typeof window !== "undefined" && typeof DOMParser !== "undefined") {
      try {
        const parser = new DOMParser();
        const doc = parser.parseFromString(result, "text/html");
        doc.documentElement.lang = "en";
        doc.documentElement.dir = "ltr";

        if (doc.title && ARABIC_CHAR_REGEX.test(doc.title)) {
          doc.title = this.translateTextString(doc.title);
        }

        const walker = doc.createTreeWalker(doc.body || doc.documentElement, NodeFilter.SHOW_TEXT);
        let node: Node | null;
        while ((node = walker.nextNode())) {
          const parent = node.parentElement;
          if (
            parent &&
            (parent.tagName === "STYLE" ||
              parent.tagName === "SCRIPT" ||
              parent.tagName === "NOSCRIPT" ||
              parent.closest(".no-translate"))
          ) {
            continue;
          }
          const val = node.nodeValue || "";
          if (val && ARABIC_CHAR_REGEX.test(val)) {
            node.nodeValue = this.translateTextString(val);
          }
        }
        return "<!doctype html>\n" + doc.documentElement.outerHTML;
      } catch {
        // Fallback to regex tag-safe text translation below
      }
    }

    // Safe non-DOM fallback (e.g. Node/Vitest without DOMParser): translate text outside <style>/<script> tags
    const parts = result.split(/(<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<[^>]+>)/gi);
    return parts
      .map((part) => {
        if (!part || part.startsWith("<")) return part;
        return ARABIC_CHAR_REGEX.test(part) ? this.translateTextString(part) : part;
      })
      .join("");
  }

  private translateSingleTextNode(textNode: Text): void {
    const parentEl = textNode.parentElement;
    if (
      parentEl &&
      (parentEl.tagName === "SCRIPT" ||
        parentEl.tagName === "STYLE" ||
        parentEl.tagName === "NOSCRIPT" ||
        parentEl.closest(".no-translate"))
    ) {
      return;
    }

    const currentVal = textNode.nodeValue || "";
    if (!currentVal.trim()) return;

    const lastTranslated = nodeLastTranslatedMap.get(textNode);
    // If React dynamically updated this text node with new Arabic content, refresh original text
    if (!nodeOriginalTextMap.has(textNode) || (currentVal !== lastTranslated && ARABIC_CHAR_REGEX.test(currentVal))) {
      nodeOriginalTextMap.set(textNode, currentVal);
    }

    const origText = nodeOriginalTextMap.get(textNode) || currentVal;
    const translated = this.translateTextString(origText);
    if (translated !== currentVal) {
      nodeLastTranslatedMap.set(textNode, translated);
      textNode.nodeValue = translated;
    }
  }

  translateNode(node: Node): void {
    if (node.nodeType === Node.TEXT_NODE) {
      this.translateSingleTextNode(node as Text);
      return;
    }

    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement;
      if (
        el.tagName === "SCRIPT" ||
        el.tagName === "STYLE" ||
        el.tagName === "NOSCRIPT" ||
        el.classList?.contains("no-translate") ||
        el.closest?.(".no-translate")
      ) {
        return;
      }

      // Handle input / textarea placeholders on el and its descendants
      const inputs = el.querySelectorAll ? Array.from(el.querySelectorAll("input, textarea")) : [];
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) inputs.push(el);

      inputs.forEach((inputEl) => {
        const input = inputEl as HTMLInputElement | HTMLTextAreaElement;
        if (input.closest?.(".no-translate")) return;
        const existing = elementOriginalAttributesMap.get(input) || {};
        if (existing.placeholder === undefined || ARABIC_CHAR_REGEX.test(input.placeholder || "")) {
          existing.placeholder = input.placeholder;
          elementOriginalAttributesMap.set(input, existing);
        }
        if (existing.placeholder) {
          const nextPlaceholder = this.translateTextString(existing.placeholder);
          if (input.placeholder !== nextPlaceholder) {
            input.placeholder = nextPlaceholder;
          }
        }
      });

      // Handle title & aria-label on el and its descendants
      const attrElements = el.querySelectorAll
        ? Array.from(el.querySelectorAll("[title], [aria-label]"))
        : [];
      if (el.title || el.getAttribute?.("aria-label")) attrElements.push(el);

      attrElements.forEach((attrEl) => {
        const tEl = attrEl as HTMLElement;
        if (tEl.closest?.(".no-translate")) return;
        const existing = elementOriginalAttributesMap.get(tEl) || {};
        if (tEl.title && (existing.title === undefined || ARABIC_CHAR_REGEX.test(tEl.title))) {
          existing.title = tEl.title;
        }
        const aria = tEl.getAttribute("aria-label");
        if (aria && (existing.ariaLabel === undefined || ARABIC_CHAR_REGEX.test(aria))) {
          existing.ariaLabel = aria;
        }
        elementOriginalAttributesMap.set(tEl, existing);

        if (existing.title) {
          const nextTitle = this.translateTextString(existing.title);
          if (tEl.title !== nextTitle) tEl.title = nextTitle;
        }
        if (existing.ariaLabel) {
          const nextAria = this.translateTextString(existing.ariaLabel);
          if (tEl.getAttribute("aria-label") !== nextAria) {
            tEl.setAttribute("aria-label", nextAria);
          }
        }
      });

      // Traverse text nodes
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let currTextNode: Node | null;
      while ((currTextNode = walker.nextNode())) {
        this.translateSingleTextNode(currTextNode as Text);
      }
    }
  }

  restoreNode(node: Node): void {
    if (node.nodeType === Node.TEXT_NODE) {
      const textNode = node as Text;
      if (nodeOriginalTextMap.has(textNode)) {
        const orig = nodeOriginalTextMap.get(textNode);
        if (orig !== undefined && textNode.nodeValue !== orig) {
          textNode.nodeValue = orig;
        }
      }
      return;
    }

    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement;
      const inputs = el.querySelectorAll ? Array.from(el.querySelectorAll("input, textarea")) : [];
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) inputs.push(el);

      inputs.forEach((inputEl) => {
        const input = inputEl as HTMLInputElement | HTMLTextAreaElement;
        if (elementOriginalAttributesMap.has(input)) {
          const orig = elementOriginalAttributesMap.get(input);
          if (orig?.placeholder) {
            input.placeholder = orig.placeholder;
          }
        }
      });

      const attrElements = el.querySelectorAll
        ? Array.from(el.querySelectorAll("[title], [aria-label]"))
        : [];
      if (el.title || el.getAttribute?.("aria-label")) attrElements.push(el);

      attrElements.forEach((attrEl) => {
        const tEl = attrEl as HTMLElement;
        if (elementOriginalAttributesMap.has(tEl)) {
          const orig = elementOriginalAttributesMap.get(tEl);
          if (orig?.title) {
            tEl.title = orig.title;
          }
          if (orig?.ariaLabel) {
            tEl.setAttribute("aria-label", orig.ariaLabel);
          }
        }
      });

      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let currTextNode: Node | null;
      while ((currTextNode = walker.nextNode())) {
        const textNode = currTextNode as Text;
        if (nodeOriginalTextMap.has(textNode)) {
          const orig = nodeOriginalTextMap.get(textNode);
          if (orig !== undefined && textNode.nodeValue !== orig) {
            textNode.nodeValue = orig;
          }
        }
      }
    }
  }

  applyFullTranslation(): void {
    if (typeof document === "undefined") return;
    this.isTranslating = true;
    try {
      this.translateNode(document.body);
    } finally {
      this.isTranslating = false;
    }
  }

  restoreFullArabic(): void {
    if (typeof document === "undefined") return;
    this.isTranslating = true;
    try {
      this.restoreNode(document.body);
    } finally {
      this.isTranslating = false;
    }
  }

  start(): void {
    if (typeof window === "undefined" || this.isObserving) return;

    const stored = localStorage.getItem("app_lang") as AppLanguage;
    this.currentLang = stored === "en" ? "en" : "ar";
    document.documentElement.lang = this.currentLang;
    document.documentElement.dir = this.currentLang === "ar" ? "rtl" : "ltr";

    this.observer = new MutationObserver((mutations: MutationRecord[]) => {
      if (this.currentLang !== "en" || this.isTranslating) return;
      this.isTranslating = true;
      try {
        mutations.forEach((mutation) => {
          if (mutation.type === "childList") {
            mutation.addedNodes.forEach((node) => {
              this.translateNode(node);
            });
          } else if (mutation.type === "characterData") {
            this.translateNode(mutation.target);
          } else if (mutation.type === "attributes") {
            this.translateNode(mutation.target);
          }
        });
      } finally {
        this.isTranslating = false;
      }
    });

    this.observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["placeholder", "title", "aria-label"],
    });

    // Re-translate automatically after client-side route transitions
    const scheduleRouteSweep = () => {
      if (this.currentLang !== "en") return;
      window.setTimeout(() => {
        if (this.currentLang === "en") this.applyFullTranslation();
      }, 80);
      window.setTimeout(() => {
        if (this.currentLang === "en") this.applyFullTranslation();
      }, 320);
    };
    window.addEventListener("popstate", scheduleRouteSweep);
    window.addEventListener("hashchange", scheduleRouteSweep);

    if (this.currentLang === "en") {
      this.applyFullTranslation();
      scheduleRouteSweep();
    }
    this.isObserving = true;
  }
}

export const translator = new TranslationService();

