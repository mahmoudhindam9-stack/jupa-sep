import type { PosCashSettlementResult } from "../utils/posCashSettlement";

export interface Branch {
  id: string;
  name: string;
  name_ar: string;
  code: string;
}

export interface TreasuryContainer {
  id: string;
  name: string;
  currency: string;
  balance?: number;
}

export type Treasury = TreasuryAccount;

export interface TreasuryAccount {
  id: string;
  account_code?: string;
  containers?: TreasuryContainer[];
  linked_to_restaurant?: boolean;
  branch_id: string;
  name_ar: string;
  type: "cash" | "bank";
  currency: string;
  balance: number;
  is_open: boolean;
  opening_balance: number;
  available_balance?: number;
  balance_usd?: number;
  currency_balances?: Record<string, number>;
  responsible_employee?: string;
  status?: "active" | "inactive" | "closed";
  deleted?: boolean;
  denominations_by_currency?: Record<string, Record<string, number>>;
}

export type SupplierCategory = "restaurant" | "park" | "maintenance" | "other";

export interface Supplier {
  id: string;
  name_ar: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
  category?: SupplierCategory;
  balance: number;
  opening_balance?: number;
  account_code?: string;
  currency?: string;
  deleted?: boolean;
}

export interface InventorySettings {
  allowNegativeStock: boolean;
  defaultUnit: string;
}

export interface ExtendedInventoryItem {
  id: string;
  item_code: string;
  barcode: string;
  name_en: string;
  category: string;
  preferred_supplier_id?: string;
  average_cost: number;
  last_purchase_price: number;
  status: "active" | "inactive";
  max_level?: number;
  storage_location?: string;
  notes?: string;
  image_url?: string;
  updated_at?: string;
}

export interface MenuItemQualitySpecs {
  menu_item_id: string;
  shelf_life_hours: number;
  storage_condition: "chilled_4c" | "frozen_18c" | "hot_hold_60c" | "room_temp";
  storage_condition_label?: string;
  prep_instructions?: string;
  allergens?: string[];
  quality_checklist?: string[];
  max_display_hours?: number;
}

export interface InventoryDocumentItem {
  inventory_id: string;
  quantity: number;
  unit_cost: number;
  counted_quantity?: number;
  difference?: number;
}

export interface InventoryDocument {
  id: string;
  doc_number: string;
  /** Stable source link used to prevent duplicate receipts from the same employee custody. */
  source_custody_id?: string;
  type:
    | "goods_receipt"
    | "goods_issue"
    | "stock_transfer"
    | "stock_adjustment"
    | "inventory_count"
    | "opening_balance";
  date: string;
  branch_id: string;
  to_branch_id?: string;
  supplier_id?: string;
  items: InventoryDocumentItem[];
  notes?: string;
  status: "draft" | "approved" | "cancelled";
  created_at: string;
}

export interface PurchaseOrder {
  id: string;
  branch_id: string;
  supplier_id: string;
  order_date: string;
  status: "draft" | "sent" | "received" | "returned" | "cancelled";
  items: {
    inventory_id: string;
    quantity: number;
    unit_cost: number;
    received_quantity?: number;
    returned_quantity?: number;
  }[];
  subtotal: number;
  tax: number;
  total: number;
  currency?: "USD" | "SSP" | string;
  exchange_rate?: number;
  total_base_usd?: number;
  notes?: string;
  received_date?: string;
}

export interface TreasuryTransaction {
  id: string;
  branch_id: string;
  treasury_id: string;
  type:
    | "deposit"
    | "withdrawal"
    | "transfer_in"
    | "transfer_out"
    | "sales"
    | "purchase"
    | "expense"
    | "reconciliation";
  amount: number;
  currency: string;
  related_entity_id?: string;
  payment_method?: string;
  note: string;
  cash_denominations?: Record<string, number>;
  created_at: string;
  /** Legacy ERP snapshots may still expose the transaction date separately. */
  date?: string;
  /** True for standalone imported treasury movements intentionally unlinked from GL accounts. */
  unlinked_to_gl?: boolean;
  /** Optional spreadsheet category/label kept purely for reference without GL account posting. */
  source_category?: string;
  /** Optional deterministic batch identifier for idempotent historical imports. */
  import_batch?: string;
  /** True for read-only historical reference entries that must NEVER alter live treasury balances. */
  is_historical_reference?: boolean;
  /** Explicitly false when a transaction is kept purely for history/search and excluded from balances. */
  affects_balance?: boolean;
}

export interface VoucherPurchaseItem {
  inventory_id: string;
  name_ar: string;
  unit: string;
  quantity: number;
  unit_price: number;
  total: number;
}

export interface VoucherSplitLine {
  id: string;
  category: string;
  account_code: string;
  account_name?: string;
  description?: string;
  amount: number;
}

export interface VoucherAuditEntry {
  id: string;
  action: "created" | "updated" | "reverted" | "deleted";
  timestamp: string;
  user: string;
  summary: string;
  previous_values?: Record<string, any>;
}

export interface CustomVoucherCategory {
  id: string;
  type: "receipt" | "payment";
  department: "mall" | "park" | "restaurant" | "admin" | "all";
  name: string;
  account_code: string;
  created_at: string;
}

export interface Voucher {
  /** Immutable device-scoped internal identity; never shown as the paper number. */
  id: string;
  /** Stable origin signature for the installation that first created this voucher. */
  origin_device_id?: string;
  /** Stable internal voucher code, unique across installations even if paper numbers collide. */
  internal_code?: string;
  /** Original locally issued paper reference; kept for audit and historical links. */
  reference_number?: string;
  expense_batch_id?: string;
  expense_batch_reference?: string;
  expense_batch_line_number?: number;
  expense_batch_line_count?: number;
  branch_id: string;
  type: "receipt" | "payment" | "transfer";
  department?: "mall" | "park" | "restaurant" | "admin";
  category: string;
  amount: number;
  currency: string;
  payment_method: string;
  treasury_id: string;
  description: string;
  beneficiary?: string;
  beneficiary_phone?: string;
  employee_id?: string;
  employee_name?: string;
  employee_loan_id?: string;
  loan_repayment_months?: number;
  notes?: string;
  status: "pending" | "approved" | "rejected";
  created_at: string;
  updated_at?: string;
  updated_by?: string;
  cost_center?: string;
  attachment?: string;
  deleted?: boolean;
  exchange_rate?: number;
  base_amount?: number;
  journal_entry_id?: string;
  journal_reference?: string;
  account_code?: string;
  custom_category?: string;
  custom_cost_center?: string;
  supplier_id?: string;
  supplier_name?: string;
  supplier_account_code?: string;
  customer_id?: string;
  customer_name?: string;
  customer_account_code?: string;
  invoice_total?: number;
  paid_amount?: number;
  remaining_credit?: number;
  purchase_items?: VoucherPurchaseItem[];
  split_lines?: VoucherSplitLine[];
  audit_history?: VoucherAuditEntry[];
  reverted?: boolean;
  reverted_at?: string;
  reverted_reason?: string;
  deleted_at?: string;
  deleted_by?: string;
  deleted_reason?: string;
  is_custody?: boolean;
  custody_id?: string;
  is_event_reservation?: boolean;
  linked_reservation_id?: string;
  linked_reservation_number?: string;
  event_start_datetime?: string;
  event_end_datetime?: string;
  issued_lang?: "ar" | "en";
  mall_shop_id?: string;
  mall_shop_number?: string;
  mall_shop_account_code?: string;
  mall_rent_year?: number;
  mall_rent_month?: number;
  cash_denominations?: Record<string, number>;
  loan_deduction_frequency?: "daily" | "monthly";
  loan_deduction_start_date?: string;
  loan_repayment_days?: number;
}

export interface Account {
  code: string;
  name_ar: string;
  name_en?: string;
  type: "asset" | "liability" | "equity" | "revenue" | "expense";
  balance: number;
  parent_code?: string;
  level: number;
  status: "active" | "inactive";
  initial_balance?: number;
  /** Original currency of the opening balance, retained when account.currency becomes MULTI. */
  initial_balance_currency?: string;
  system_binding?:
    | "none"
    | "treasury_main"
    | "treasury_cib"
    | "treasury_extra"
    | "treasury_usd"
    | "suppliers_payable"
    | "sales_revenue"
    | "operating_expenses"
    | "warehouse_main_value"
    | "warehouse_kitchen_value"
    | "expired_inventory_value"
    | "disposed_waste_value"
    | string;
  currency?: string;
  currency_balances?: Record<string, number>;
  balance_usd?: number;
  sync_status?: "pending" | "synced";
}

export function isLevel4Account(account?: { level?: number; code: string } | null): boolean {
  if (!account) return false;
  if (Number(account.level) === 4) return true;
  if (!account.level && account.code && account.code.length >= 6) return true;
  return false;
}

export interface JournalLine {
  account_code: string;
  account_name?: string;
  debit: number;
  credit: number;
  currency?: string;
  rate?: number;
  cost_center?: string;
  description?: string;
  id?: string;
}

export interface JournalEntry {
  id: string;
  branch_id?: string;
  date: string;
  description: string;
  lines: JournalLine[];
  total_debit?: number;
  total_credit?: number;
  status?: string;
  created_at?: string;
  reference?: string;
  currency?: string;
  created_by: string;
  is_approved?: boolean;
  sequence?: number;
  attachments?: string[];
}

export interface AuditLog {
  id: string;
  user_email: string;
  action: string;
  details: string;
  created_at: string;
  before_value?: string;
  after_value?: string;
  ip_address?: string;
  action_type: "CREATE" | "UPDATE" | "DELETE" | "TRANSACTION" | "SYSTEM";
}

export interface TreasuryReconciliation {
  id: string;
  treasury_id: string;
  date: string;
  ledger_balance: number;
  actual_balance: number;
  difference: number;
  reconciled_by: string;
  notes: string;
}

export interface SystemUser {
  id: string;
  employee_code?: string;
  full_name: string;
  full_name_en?: string;
  username: string;
  email?: string;
  phone: string;
  role: string;
  permission_tier_id?: string;
  password?: string;
  must_change_password?: boolean;
  password_changed_at?: string;
  permissions?: UserPermission;
  created_at: string;
  updated_at?: string;
}

export interface PermissionTier {
  id: string;
  nameAr: string;
  nameEn?: string;
  descriptionAr?: string;
  baseRole: "super_admin" | "admin" | "manager" | "cashier" | "captain" | "kitchen" | string;
  permissions: UserPermission;
  isSystem?: boolean;
  updated_at?: string;
}

export interface UserPermission {
  orders?: boolean;
  pos?: boolean;
  captain?: boolean;
  kitchen?: boolean;
  delivery?: boolean;
  inventory?: boolean;
  hr?: boolean;
  purchasing?: boolean;
  production?: boolean;
  treasury?: boolean;
  accounting?: boolean;
  journal_approval?: boolean;
  expense_approval?: boolean;
  revenue_approval?: boolean;
  reports?: boolean;
  cost_centers?: boolean;
  branch_mgmt?: boolean;
  audit_logs?: boolean;
  users_roles?: boolean;
  developer_options?: boolean;
  restaurant_open_shift?: boolean;
  restaurant_returns?: boolean;
  park_open_shift?: boolean;
  park_returns?: boolean;
  approval_journals?: boolean;
  approval_expenses?: boolean;
  approval_revenues?: boolean;
  orders_view?: boolean;
  orders_create_custom?: boolean;
  orders_cancel_modify?: boolean;
  orders_manage_carts?: boolean;
  orders_generate_qr?: boolean;
  pos_access?: boolean;
  pos_create_custom_order?: boolean;
  pos_apply_discounts?: boolean;
  pos_void_items?: boolean;
  captain_access?: boolean;
  captain_create_order?: boolean;
  captain_transfer_tables?: boolean;
  captain_modify_items?: boolean;
  kitchen_view?: boolean;
  kitchen_change_status?: boolean;
  kitchen_modify_order?: boolean;
  delivery_view?: boolean;
  delivery_update_status?: boolean;
  inventory_view?: boolean;
  inventory_adjust_transfer?: boolean;
  inventory_waste_dispose?: boolean;
  purchasing_view?: boolean;
  purchasing_add_invoice?: boolean;
  purchasing_returns?: boolean;
  production_view?: boolean;
  production_execute?: boolean;
  hr_view_attendance?: boolean;
  hr_manage_payroll_loans?: boolean;
  messenger_broadcast?: boolean;
  treasury_view?: boolean;
  treasury_open_close?: boolean;
  treasury_transfer_reconcile?: boolean;
  accounting_view?: boolean;
  accounting_post_journal?: boolean;
  accounting_lock_period?: boolean;
  mall_manage_shops?: boolean;
  mall_garden_finance?: boolean;
  reports_view_sales?: boolean;
  reports_view_financials?: boolean;
  super_admin_full_access?: boolean;
  system_manage_users?: boolean;
  system_backup_update?: boolean;
  system_audit_logs?: boolean;
  manage_park_shifts?: boolean;
  delete_park_shifts?: boolean;
  park_reports?: boolean;
  // Main section page entry permissions
  page_restaurant?: boolean;
  page_mall?: boolean;
  page_park?: boolean;
  page_finance?: boolean;
  page_hr?: boolean;
  page_inventory?: boolean;
  page_shift_audit?: boolean;
  page_audit_logs?: boolean;
  page_developer?: boolean;
  // Sub-section page entry permissions
  page_restaurant_tables?: boolean;
  page_restaurant_menu?: boolean;
  page_restaurant_inventory?: boolean;
  page_restaurant_vouchers?: boolean;
  page_restaurant_cashier_treasury?: boolean;
  page_restaurant_rep_shifts?: boolean;
  page_restaurant_quality?: boolean;
  page_restaurant_shift_audit?: boolean;
  restaurant_open_shifts_box?: boolean;
  page_mall_shops?: boolean;
  page_mall_edit_shops?: boolean;
  page_mall_contracts?: boolean;
  page_mall_new_contract?: boolean;
  page_mall_terminate_contract?: boolean;
  page_mall_archive?: boolean;
  page_mall_payments?: boolean;
  page_mall_expenses?: boolean;
  page_mall_vouchers?: boolean;
  page_mall_reports?: boolean;
  page_park_pos?: boolean;
  page_park_shifts?: boolean;
  park_open_shifts_box?: boolean;
  page_park_treasury?: boolean;
  page_park_cashier_treasury?: boolean;
  page_park_tickets_log?: boolean;
  page_park_customers?: boolean;
  page_park_prices?: boolean;
  page_park_vouchers?: boolean;
  page_finance_position?: boolean;
  page_finance_ledger?: boolean;
  page_finance_journal?: boolean;
  page_finance_vouchers?: boolean;
  page_finance_accounts?: boolean;
  page_finance_suppliers?: boolean;
  page_finance_customers?: boolean;
  page_finance_treasury?: boolean;
  page_finance_reports?: boolean;
  page_finance_trial?: boolean;
  page_finance_statements?: boolean;
  page_finance_receipts?: boolean;
  page_finance_rep_voucher_register?: boolean;
  page_finance_rep_journal_register?: boolean;
  page_finance_rep_account_statements?: boolean;
  page_finance_rep_treasury_movements?: boolean;
  page_finance_rep_party_statements?: boolean;
  page_finance_rep_analytical?: boolean;
  page_finance_rep_multi_account?: boolean;
  page_hr_employees?: boolean;
  page_hr_permissions?: boolean;
  page_hr_attendance?: boolean;
  page_hr_payroll?: boolean;
  page_hr_loans?: boolean;
  page_hr_rep_payroll?: boolean;
  page_hr_rep_attendance?: boolean;
  page_hr_rep_loans?: boolean;
  page_inventory_warehouses?: boolean;
  page_inventory_items?: boolean;
  page_inventory_transfers?: boolean;
  page_inventory_purchases?: boolean;
  page_inventory_suppliers?: boolean;
  page_inventory_transactions?: boolean;
  page_inventory_expiry?: boolean;
  page_inventory_waste?: boolean;
  page_inventory_reports?: boolean;
  page_inventory_settings?: boolean;
  page_inventory_rep_stock?: boolean;
  page_inventory_rep_valuation?: boolean;
  page_inventory_rep_movement?: boolean;
  page_inventory_rep_low_stock?: boolean;
  page_inventory_rep_waste?: boolean;
  page_inventory_rep_food_cost?: boolean;
  page_shift_audit_rules?: boolean;
  page_audit_log_rules?: boolean;
  page_shift_audit_matching?: boolean;
  page_shift_audit_variance?: boolean;
  page_system_github?: boolean;
  page_system_github_config?: boolean;
  page_system_access_db?: boolean;
  page_system_tables_report?: boolean;
  page_system_status?: boolean;
  page_system_sql_preview?: boolean;
  // Granular action permissions for Chart of Accounts & Inventory
  acc_create_account?: boolean;
  acc_edit_account?: boolean;
  acc_delete_account?: boolean;
  inv_manage_suppliers?: boolean;
  inv_manage_waste?: boolean;
  inv_print_smart_count?: boolean;
  [key: string]: boolean | undefined;
}

export interface Employee {
  id: string;
  employee_code: string;
  name: string;
  name_en?: string;
  job_title: string;
  department: string;
  phone: string;
  email?: string;
  linked_user_id?: string;
  linked_username?: string;
  hire_date: string;
  salary: number;
  salary_period?: "daily" | "weekly" | "biweekly" | "monthly";
  currency: string;
  status: "active" | "inactive" | "suspended";
  photo_url?: string;
}

export interface AttendanceRecord {
  id: string;
  employee_id: string;
  date: string;
  status: "present" | "absent" | "leave" | "late";
  check_in?: string;
  check_out?: string;
  notes?: string;
}

export interface EmployeeLoan {
  id: string;
  employee_id: string;
  amount: number;
  date: string;
  currency: string;
  exchange_rate?: number;
  salary_currency?: string;
  equivalent_in_salary_currency?: number;
  repayment_months: number;
  deduction_frequency?: "daily" | "monthly";
  deduction_start_date?: string;
  repayment_days?: number;
  daily_deduction?: number;
  paid_amount: number;
  status: "active" | "paid";
  treasury_id?: string;
  linked_voucher_id?: string;
  created_at?: string;
  updated_at?: string;
  updated_by?: string;
  notes?: string;
}

export interface PayrollRecord {
  id: string;
  employee_id: string;
  month: string;
  basic_salary: number;
  salary_period?: "daily" | "weekly" | "biweekly" | "monthly";
  currency: string;
  bonuses: number;
  deductions: number;
  loan_deduction: number;
  loan_deduction_allocations?: Array<{
    loan_id: string;
    amount: number;
    currency: string;
  }>;
  net_salary: number;
  payment_date?: string;
  payment_treasury_id?: string;
  status: "draft" | "paid";
  notes?: string;
}

export type MallShopConstructionStatus =
  | "finished"
  | "red_brick"
  | "fitted"
  | "not_fitted"
  | "under_construction"
  | "other";

export type MallShopLocationZone =
  | "central"
  | "park"
  | "ground_floor"
  | "first_floor"
  | "roof"
  | "other";

export type MallCustomFieldType =
  | "text"
  | "number"
  | "date"
  | "dropdown"
  | "multiple_choice"
  | "checkbox";

export interface MallCustomFieldDefinition {
  id: string;
  key: string;
  name_ar: string;
  name_en?: string;
  label_ar?: string;
  label_en?: string;
  type: MallCustomFieldType;
  options?: string[];
  order: number;
  enabled: boolean;
  archived?: boolean;
  required?: boolean;
  placeholder?: string;
  created_at?: string;
}

export interface MallShopsSyncReport {
  timestamp: string;
  previousCount: number;
  finalCount: number;
  addedShops: string[];
  recoveredFromOracle: string[];
  recoveredFromArchiveOrPayments: string[];
  updatedShops: string[];
  duplicatesResolved: string[];
  preservedContractsCount: number;
  preservedPaymentsCount: number;
  discrepancies: Array<{ account_number: string; oracle_name: string; reason: string }>;
}

export interface MallShop {
  id: string;
  serial_number?: string;
  shop_number: string;
  name_ar: string;
  account_number: string;
  tenant_name: string;
  phone: string;
  monthly_rent: number;
  status: "rented" | "vacant" | "maintenance";
  construction_status?: MallShopConstructionStatus;
  location_zone?: MallShopLocationZone;
  location_override?: boolean;
  custom_fields?: Record<string, any>;
  space_sqm?: number;
  notes?: string;
  contract?: {
    agreement_date?: string;
    start_date: string; // Shop handover / contract start date
    grace_period_days?: number; // Free fit-out grace period in days (no rent charged)
    rent_start_date?: string; // Computed date when paid rent starts accruing
    end_date: string;
    deposit_amount: number;
    advance_months?: number;
    advance_payment?: number;
    advance_payment_remaining?: number;
    advance_treasury_id?: string;
    advance_journal_entry_id?: string;
    auto_deduct_advance?: boolean;
    accrued_rent_periods?: Array<{
      period_key: string;
      year: number;
      month: number;
      start_date: string;
      end_date: string;
      amount: number;
      deducted_from_advance: number;
      remaining_due: number;
      currency: string;
      journal_entry_id?: string;
      journal_reference?: string;
      payment_id?: string;
      created_at: string;
    }>;
    // Lessor (1st Party) official contract details
    lessor_company_name?: string;
    lessor_reg_no?: string;
    lessor_rep_name?: string;
    lessor_rep_nationality?: string;
    lessor_rep_id?: string;
    lessor_rep_capacity?: string;
    mall_name?: string;
    mall_address?: string;
    // Tenant (2nd Party) official contract details
    nationality?: string;
    id_number?: string;
    tenant_reg_no?: string;
    tenant_rep_name?: string;
    tenant_rep_capacity?: string;
    authorized_representative?: string;
    tenant_address?: string;
    // Premises details
    floor?: string;
    indoor_area?: string;
    outdoor_area?: string;
    area?: string;
    lease_term?: string;
    renewal_option?: string;
    currency?: string;
    payment_due_date?: string;
    payment_method?: string;
    service_charge?: number;
    electricity_included?: boolean;
    water_included?: boolean;
    other_charges?: string;
    annual_escalation?: string;
    fit_out_period?: string;
    custom_shop_name?: string;
    custom_activity?: string;
    terms?: string;
    contract_image?: string;
    id_image?: string;
    language: "ar" | "en";
    created_at: string;
  };
}

export interface TerminatedContractRecord {
  id: string;
  shop_id: string;
  shop_number: string;
  shop_name: string;
  tenant_name: string;
  phone: string;
  monthly_rent: number;
  deposit_amount: number;
  refund_amount: number;
  start_date: string;
  end_date: string;
  termination_date: string;
  contract_image?: string;
  termination_image: string;
  notes?: string;
}

export interface MallRentalPayment {
  id: string;
  shop_id: string;
  year: number;
  month: number;
  amount_due: number;
  amount_paid: number;
  status: "paid" | "partial" | "unpaid";
  payment_date?: string;
  payment_method?: string;
  receipt_number?: string;
  voucher_id?: string;
  voucher_reference?: string;
  currency?: string;
  amount_usd?: number;
  notes?: string;
}

export interface MallGardenRevenue {
  id: string;
  year: number;
  month: number;
  category: "garden_ticket" | "garden_event" | "parking" | "other";
  description: string;
  amount: number;
  date: string;
  receipt_number?: string;
  notes?: string;
}

export interface MallGardenExpense {
  id: string;
  year: number;
  month: number;
  category: "maintenance" | "electricity" | "water" | "security" | "cleaning" | "salary" | "other";
  title: string;
  amount: number;
  date: string;
  paid_to?: string;
  notes?: string;
}

export interface ParkTicketItem {
  id: string;
  name_ar: string;
  name_en?: string;
  type: "single_regular" | "family_regular" | "single_holiday" | "family_holiday" | "custom";
  price_usd: number;
  persons_count?: number;
  is_active: boolean;
}

export interface ParkCustomer {
  id: string;
  name_ar: string;
  phone?: string;
  email?: string;
  address?: string;
  company?: string;
  account_code?: string;
  currency?: string;
  opening_balance?: number;
  notes?: string;
}

export interface ParkOperationalTreasury {
  id: string;
  name_ar: string;
  payment_method: "cash" | "visa" | "bank_transfer" | "credit";
  currency: "USD" | "SSP";
  linked_real_treasury_id: string;
  balance: number;
}

export interface RestaurantOperationalTreasury {
  id: string;
  name_ar: string;
  payment_method: "cash";
  currency: "USD" | "SSP";
  linked_real_treasury_id: string;
  balance: number;
  updated_at?: string;
}

export interface ParkTicketCartItem {
  ticket_id: string;
  name_ar: string;
  price_usd: number;
  quantity: number;
  note?: string;
}

export interface ParkTicketTransaction {
  id: string;
  tx_number: string;
  manual_tx_number?: string;
  shift_id: string;
  shift_number: string;
  items: ParkTicketCartItem[];
  subtotal_usd: number;
  discount_usd?: number;
  discount_type?: "percent" | "fixed";
  discount_value?: number;
  discount_currency?: "USD" | "SSP" | "EGP";
  employee_id?: string;
  employee_name?: string;
  employee_discount_usd?: number;
  employee_discount_item_id?: string;
  employee_discount_item_name?: string;
  total_usd: number;
  currency: "USD" | "SSP" | "EGP";
  exchange_rate: number;
  total_paid_in_currency: number;
  payment_method: "cash" | "visa" | "bank_transfer" | "credit";
  reference_number?: string;
  customer_id?: string;
  customer_name?: string;
  operational_treasury_id: string;
  linked_real_treasury_id: string;
  status: "completed" | "refunded";
  refund_reason?: string;
  refund_tx_id?: string;
  refund_journal_ref?: string;
  refund_at?: string;
  transaction_date: string;
  transaction_time: string;
  system_timestamp: string;
  journal_entry_ref?: string;
  created_by?: string;
  notes?: string;
  cash_settlement?: PosCashSettlementResult;
}

export interface ParkShift {
  id: string;
  shift_number: string;
  auto_shift_number?: string;
  start_at: string;
  opened_at?: string;
  end_at?: string;
  status: "open" | "closed";
  cashier_name: string;
  cashier_id?: string;
  cashier_username?: string;
  cashier_type?: "hr" | "manual" | "account";
  currency?: "USD" | "SSP" | "EGP" | string;
  exchange_rate?: number;
  ssp_exchange_rate?: number;
  opening_balance?: number;
  opening_balance_usd?: number;
  opening_balance_ssp?: number;
  opening_deductions?: Array<{
    currency: "USD" | "SSP";
    amount: number;
    real_treasury_id: string;
    real_treasury_name?: string;
    real_treasury_account_code?: string;
    real_treasury_currency?: string;
    op_wallet_id: string;
    treasury_tx_id?: string;
    journal_ref?: string;
    journal_currency?: "USD" | "SSP";
    journal_amount?: number;
    rate?: number;
  }>;
  opening_notes?: string;
  operational_treasury_balances_at_close?: Record<string, number>;
  destination_transfers?: Array<{
    op_treasury_id: string;
    op_treasury_name: string;
    real_treasury_id: string;
    real_treasury_name: string;
    currency: "USD" | "SSP";
    amount: number;
    journal_ref?: string;
  }>;
  generated_journal_refs?: string[];
  notes?: string;
  total_revenue_usd?: number;
  total_transactions_count?: number;
  expected_shift_amount?: number;
  actual_received_amount?: number;
  reservation_settlement_amount?: number;
  reservation_settlement_id?: string;
  reservation_settlement_ref?: string;
  reservation_settlement_customer?: string;
  grand_total_amount?: number;
  cash_variance?: number;
}

export interface RestaurantShift {
  id: string;
  shift_number: string;
  auto_shift_number?: string;
  start_at: string;
  end_at?: string;
  status: "open" | "closed";
  cashier_name: string;
  cashier_id?: string;
  cashier_username?: string;
  cashier_type?: "hr" | "manual" | "account";
  currency?: "EGP" | "USD" | "SSP" | string;
  exchange_rate?: number;
  ssp_exchange_rate?: number;
  opening_balance?: number;
  opening_balance_usd?: number;
  opening_balance_ssp?: number;
  opening_deductions?: Array<{
    currency: "USD" | "SSP";
    amount: number;
    real_treasury_id: string;
    real_treasury_name?: string;
    real_treasury_account_code?: string;
    real_treasury_currency?: string;
    op_wallet_id: string;
    treasury_tx_id?: string;
    journal_ref?: string;
    journal_currency?: "USD" | "SSP";
    journal_amount?: number;
    rate?: number;
  }>;
  opening_notes?: string;
  closing_notes?: string;
  total_sales?: number;
  total_tax?: number;
  total_discount?: number;
  total_service_fee?: number;
  total_delivery_fee?: number;
  total_refunds?: number;
  net_total?: number;
  orders_count?: number;
  refunds_count?: number;
  payment_breakdown?: {
    cash?: number;
    card?: number;
    wallet?: number;
  };
  generated_journal_refs?: string[];
  notes?: string;
  expected_shift_amount?: number;
  actual_received_amount?: number;
  reservation_settlement_amount?: number;
  reservation_settlement_id?: string;
  reservation_settlement_ref?: string;
  reservation_settlement_customer?: string;
  grand_total_amount?: number;
  cash_variance?: number;
  waived_orders_count?: number;
  total_waived_amount?: number;
  wallet_links?: Record<string, string>;
  wallet_movements?: Record<
    string,
    {
      usd: number;
      ssp: number;
      currency: string;
      amount: number;
      reversed?: boolean;
    }
  >;
  operational_treasury_balances_at_close?: Record<string, number>;
  destination_transfers?: Array<{
    op_treasury_id: string;
    op_treasury_name: string;
    real_treasury_id: string;
    real_treasury_name: string;
    currency: "USD" | "SSP";
    amount: number;
    journal_ref?: string;
  }>;
}

export interface RestaurantRefundRecord {
  id: string;
  order_number: number;
  shift_id: string;
  shift_number: string;
  refund_amount: number;
  amount?: number;
  refund_reason: string;
  reason?: string;
  created_at: string;
  refunded_at?: string;
  refunded_by?: string;
  journal_ref?: string;
  cashier_name: string;
  payment_method: "cash" | "card" | "wallet";
  currency: string;
  items_summary?: string;
}

export interface EmployeeCustodyPurchaseLine {
  id: string;
  line_number: number;
  description: string;
  /** Expense rows retain the historical behavior; inventory rows become stock receipts. */
  line_type?: "expense" | "inventory";
  inventory_id?: string;
  warehouse_id?: string;
  unit?: string;
  account_code?: string;
  quantity: number;
  unit_price: number;
  total: number;
  receipt_number?: string;
  purchase_date?: string;
  notes?: string;
}

export interface EmployeeCustodyAttachment {
  id: string;
  name: string;
  mime_type: string;
  data_url: string;
  size?: number;
  uploaded_at: string;
}

export interface EmployeeCustody {
  id: string;
  custody_number: string;
  voucher_id?: string;
  voucher_reference?: string;
  employee_id: string;
  employee_name: string;
  employee_phone?: string;
  treasury_id: string;
  treasury_name: string;
  amount: number;
  currency: string;
  purpose: string;
  cost_center?: string;
  department?: "mall" | "park" | "restaurant" | "admin";
  custody_account_code: string;
  expense_account_code?: string;
  status: "open" | "settled";
  purchase_lines: EmployeeCustodyPurchaseLine[];
  attachments: EmployeeCustodyAttachment[];
  total_purchases: number;
  difference_amount: number;
  settlement_action?: "return_to_treasury" | "pay_employee" | "exact_match";
  settlement_treasury_id?: string;
  settlement_treasury_name?: string;
  settlement_notes?: string;
  settlement_journal_id?: string;
  settlement_journal_reference?: string;
  inventory_receipt_document_id?: string;
  inventory_receipt_reference?: string;
  inventory_received_at?: string;
  settled_at?: string;
  settled_by?: string;
  notes?: string;
  created_at: string;
  created_by?: string;
  updated_at?: string;
  updated_by?: string;
}

export interface ReservationSettlementRecord {
  id: string;
  department: "park" | "restaurant";
  shift_id: string;
  shift_number: string;
  amount_in_reservation_currency: number;
  amount_usd: number;
  settled_at: string;
  settled_by: string;
  journal_ref?: string;
  notes?: string;
}

export interface GateScanLogEntry {
  id: string;
  scanned_at: string;
  raw_code: string;
  reservation_id?: string;
  reservation_number?: string;
  customer_name?: string;
  issued_lang: "ar" | "en";
  accepted: boolean;
  reason_code: "VALID" | "NOT_STARTED" | "EXPIRED" | "INVALID_CODE" | "CANCELLED";
  reason_message: string;
  scanner_operator?: string;
}

export interface FinancialReservation {
  id: string;
  reservation_number: string;
  customer_id: string;
  customer_name: string;
  customer_phone: string;
  currency: "USD" | "SSP" | "EGP" | string;
  exchange_rate: number;
  treasury_id: string;
  treasury_name: string;
  park_tickets_amount: number;
  restaurant_amount: number;
  total_amount: number;
  total_amount_usd: number;
  park_settled_amount: number;
  restaurant_settled_amount: number;
  settled_amount: number;
  remaining_amount: number;
  remaining_amount_usd: number;
  start_datetime: string;
  end_datetime: string;
  statement: string;
  status: "active" | "partially_settled" | "settled";
  issued_lang?: "ar" | "en";
  qr_pass_code?: string;
  welcome_lines?: string[];
  gate_scan_count?: number;
  treasury_transaction_id?: string;
  treasury_delta_posted?: number;
  treasury_currency_posted?: string;
  journal_entry_ref?: string;
  reservation_type?: "general" | "event";
  linked_voucher_id?: string;
  linked_voucher_ref?: string;
  settlements: ReservationSettlementRecord[];
  created_at: string;
  created_by: string;
  updated_at?: string;
  updated_by?: string;
}

export interface ERPStoreState {
  branches: Branch[];
  currentBranchId: string;
  treasuries: TreasuryAccount[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  treasuryTransactions: TreasuryTransaction[];
  gateScanLogs?: GateScanLogEntry[];
  vouchers: Voucher[];
  employeeCustodies?: EmployeeCustody[];
  reservations?: FinancialReservation[];
  accounts: Account[];
  journalEntries: JournalEntry[];
  auditLogs: AuditLog[];
  inventoryExpiry: {
    id: string;
    inventory_id: string;
    branch_id: string;
    warehouse_id?: string;
    storage_condition?: string;
    batch_no: string;
    quantity: number;
    expiry_date: string;
    created_at?: string;
  }[];
  menuQualitySpecs?: Record<string, MenuItemQualitySpecs>;
  costCenters: string[];
  isAccountingPeriodLocked: boolean;
  extendedInventoryItems: Record<string, ExtendedInventoryItem>;
  inventoryDocuments: InventoryDocument[];
  reconciliations: TreasuryReconciliation[];
  userPermissions: Record<string, UserPermission>;
  permissionTiers?: PermissionTier[];
  deletedPermissionTierIds?: string[];
  currentUser: string;
  users: SystemUser[];
  fiscalYearStatus: "open" | "closed";
  inventorySettings?: InventorySettings;
  totalDisposedExpiryValue?: number;
  mock_data_cleared_v6?: boolean;
  employees?: Employee[];
  attendance?: AttendanceRecord[];
  loans?: EmployeeLoan[];
  payrolls?: PayrollRecord[];
  mallShops: MallShop[];
  mallCustomFieldDefinitions?: MallCustomFieldDefinition[];
  lastMallSyncReport?: MallShopsSyncReport | null;
  mallPayments: MallRentalPayment[];
  mallGardenRevenues: MallGardenRevenue[];
  mallGardenExpenses: MallGardenExpense[];
  mallTerminatedContractsArchive: TerminatedContractRecord[];
  parkTicketItems?: ParkTicketItem[];
  parkCustomers?: ParkCustomer[];
  parkOperationalTreasuries?: ParkOperationalTreasury[];
  parkTicketTransactions?: ParkTicketTransaction[];
  parkShifts?: ParkShift[];
  parkActiveShift?: ParkShift | null;
  park_shifts_cleared_2026_09_03_clean?: boolean;
  park_shifts_v2_hard_reset_2026_09_03?: boolean;
  park_sales_hard_zero_reset_v4_2026_09_03?: boolean;
  restaurantShifts?: RestaurantShift[];
  restaurantActiveShift?: RestaurantShift | null;
  restaurantRefundRecords?: RestaurantRefundRecord[];
  restaurantOperationalTreasuries?: RestaurantOperationalTreasury[];
  deletedEmployeeIds?: string[];
  production_golive_reset_2026_12_06?: boolean;
  productionResetEpoch?: number;
  pre_dec4_cleanup_2026_12_04?: boolean;
}
