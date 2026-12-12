import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  currentUserHasPermission,
  signOutCurrentUser,
  getCurrentUserIdentitySync,
  canCurrentUserCloseShift,
  canCurrentUserEditExchangeRate,
} from "@/shared/services/userAuthorization";
import { shiftAuditService } from "@/features/shifts/services/shiftAuditService";
import { RestocashLogo } from "@/components/RestocashLogo";
import { ChefDishIcon } from "@/components/icons/ChefDishIcon";
import {
  DEFAULT_RECEIPT_SETTINGS,
  getReceiptDesignSettings,
  saveReceiptDesignSettings,
} from "@/shared/services/receiptSettings";
import React, { useMemo, useState, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Banknote,
  CreditCard,
  FileSpreadsheet,
  Loader2,
  Minus,
  Plus,
  Printer,
  Search,
  ShoppingCart,
  Smartphone,
  Trash2,
  UtensilsCrossed,
  X,
  Car,
  Package,
  Bell,
  Wallet,
  Sparkles,
  FileText,
  CheckCircle2,
  Lock,
  Play,
  UserCheck,
  Eye,
  AlertCircle,
  type LucideIcon,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Label } from "@/components/ui/label";
import { convertToInventoryUnit, cleanTableId } from "@/shared/utils/inventoryUtils";
import { erpStore, RestaurantShift } from "@/shared/services/erpStore";
import { RestaurantShiftLauncherModal } from "@/components/restaurant/RestaurantShiftLauncherModal";
import { RestaurantShiftClosingReportModal } from "@/components/restaurant/RestaurantShiftClosingReportModal";
import { RestaurantCashierTreasuryModal } from "@/components/restaurant/RestaurantCashierTreasuryModal";
import { printerService } from "@/shared/services/printerService";
import * as XLSX from "xlsx";
import { useSettings, translations } from "@/hooks/use-settings";
import { menuService } from "@/features/menu/services/menuService";
import { inventoryService } from "@/features/inventory/services/inventoryService";
import { localWarehouseStore } from "@/features/inventory/services/warehouseStore";
import { useToast } from "@/hooks/use-toast";
import { useTableOrders } from "@/shared/hooks/useTableOrders";
import {
  tableOrdersStore,
  TableOrder,
  generatePermanentOrderUuid,
} from "@/shared/services/tableOrdersStore";
import { MenuExportModal } from "@/components/MenuExportModal";
import { AppMainNavbar } from "@/components/navigation/AppMainNavbar";
import { AppBreadcrumbBar } from "@/components/navigation/AppBreadcrumbBar";
import {
  ProductCustomizationModal,
  ConfiguredCartSelection,
} from "@/components/ProductCustomizationModal";
import {
  buildCartLineKey,
  getLineUnitPrice,
  getAdditionsUnitPrice,
  resolveOrderCurrencySnapshot,
  formatOrderAmount,
} from "@/shared/utils/productOptions";
import { getRawMaterialSpec } from "@/shared/data/defaultRecipes";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

export const Route = createFileRoute("/pos")({
  head: () => ({
    meta: [
      { title: "Restocash — نقطة البيع" },
      {
        name: "description",
        content: "نظام نقطة بيع Restocash لإدارة الأصناف والطلبات والفواتير.",
      },
    ],
  }),
  component: Index,
});

type Category = { id: string; name_ar: string; sort_order: number };
type MenuItem = {
  id: string;
  name_ar: string;
  price: number;
  category_id: string;
  image_url: string | null;
  badge?: string | null;
  requires_oven?: boolean;
  quick_options?: any[];
  additions?: any[];
  ingredients?: any;
  inventory_tracking?: string;
};
type Table = { id: string; number: number; name: string | null; status: string };
type CartLine = {
  lineKey: string;
  item: MenuItem;
  quantity: number;
  notes?: string;
  selectedOptions?: any[];
  selectedAdditions?: any[];
};
type PaymentMethod = "cash" | "card" | "wallet";
type OrderType = "dine_in" | "takeaway" | "delivery";
type CompletedOrder = {
  order_number: number;
  subtotal: number;
  discount?: number;
  service_fee?: number;
  delivery_fee?: number;
  tax: number;
  tax_rate?: number;
  total: number;
  pricing_currency?: string;
  payment_currency?: string;
  payment_exchange_rate?: number;
  payment_amount?: number;
  notes?: string | null;
  payment_method: PaymentMethod;
  order_type: OrderType;
  table_id: string | null;
  status: string;
  items: {
    name_ar: string;
    price: number;
    quantity: number;
    selectedOptions?: any[];
    selectedAdditions?: any[];
    notes?: string;
  }[];
  created_at: string;
};

const orderTypeOptions: { key: OrderType; label: string; icon: LucideIcon }[] = [
  { key: "dine_in", label: "داخل المطعم", icon: UtensilsCrossed },
  { key: "takeaway", label: "Takeaway", icon: Package },
  { key: "delivery", label: "توصيل", icon: Car },
];



function Index() {
  const navigate = useNavigate();
  const [user, setUser] = useState<{ email?: string } | null>(null);
  const [selectedCardItemId, setSelectedCardItemId] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    const storedUser =
      localStorage.getItem("restocash_auth_user") || sessionStorage.getItem("restocash_auth_user");
    if (storedUser) setUser({ email: storedUser });
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (mounted && data.session?.user?.email) setUser({ email: data.session.user.email });
      })
      .catch((error) => console.error("Could not load active POS identity.", error));
    return () => {
      mounted = false;
    };
  }, []);

  const {
    lang,
    currency,
    exchangeRates,
    changeLang,
    changeCurrency,
    updateExchangeRate,
    formatPrice,
  } = useSettings();
  const { toast } = useToast();
  const t = translations[lang];

  const queryClient = useQueryClient();
  const [mounted, setMounted] = useState(false);
  const [erpState, setErpState] = useState(() => erpStore.getState());
  const [isMobileCartOpen, setIsMobileCartOpen] = useState(false);
  const [isShiftLauncherOpen, setIsShiftLauncherOpen] = useState(false);
  const [closingShift, setClosingShift] = useState<RestaurantShift | null>(null);
  const [isCashierTreasuryModalOpen, setIsCashierTreasuryModalOpen] = useState(false);

  useEffect(() => {
    setMounted(true);
    void shiftAuditService.syncOpenShiftsFromSupabase(erpStore);
    return erpStore.subscribe(() => {
      setErpState({ ...erpStore.getState() });
    });
  }, []);

  const currentIdentity = getCurrentUserIdentitySync();
  const isCashier = currentIdentity.isCashier;
  const canCloseShifts = canCurrentUserCloseShift();
  const canEditExchangeRate = canCurrentUserEditExchangeRate();
  const activeRestaurantShift = erpStore.getActiveRestaurantShift();
  const openRestaurantShifts = isCashier
    ? (() => {
        const ownShift = erpStore.getCashierOpenRestaurantShift();
        return ownShift ? [ownShift] : [];
      })()
    : (erpState.restaurantShifts || []).filter((s) => s.status === "open");

  const [cart, setCart] = useState<CartLine[]>([]);
  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [isMenuExportOpen, setIsMenuExportOpen] = useState(false);
  const [invoice, setInvoice] = useState<CompletedOrder | null>(null);
  const [payment, setPayment] = useState<PaymentMethod>("cash");

  const initialTreasury =
    erpStore.getState().treasuries.find((t) => t.linked_to_restaurant)?.id || "tr-1";
  const [selectedTreasury, setSelectedTreasury] = useState<string>(initialTreasury);
  const [authNumber, setAuthNumber] = useState("");
  const [mobileNumber, setMobileNumber] = useState("");
  const [selectedContainer, setSelectedContainer] = useState<string>("");

  const [lockedOrderCurrency, setLockedOrderCurrency] = useState<string | null>(null);
  const [lockedOrderRate, setLockedOrderRate] = useState<number | null>(null);
  const [checkoutCurrencyOverride, setCheckoutCurrencyOverride] = useState<"USD" | "SSP" | null>(
    null,
  );
  const effectiveCurrency = checkoutCurrencyOverride || lockedOrderCurrency || currency;

  const shiftSspRate = useMemo(() => {
    return erpStore.getActiveRestaurantShiftSspRate(activeRestaurantShift);
  }, [activeRestaurantShift, erpState.restaurantActiveShift, erpState.restaurantShifts, exchangeRates]);

  const mainCurrencyRate = useMemo(() => {
    if (effectiveCurrency === "USD") return 1;
    if (effectiveCurrency === "SSP") return shiftSspRate;
    return Number(
      erpStore.getExchangeRate(effectiveCurrency) || exchangeRates[effectiveCurrency] || 1,
    );
  }, [effectiveCurrency, shiftSspRate, exchangeRates]);

  const [checkoutExchangeRate, setCheckoutExchangeRate] = useState<number>(mainCurrencyRate);

  useEffect(() => {
    if (checkoutOpen) {
      // Reset per-order currency override only when opening a fresh checkout
      setCheckoutCurrencyOverride(
        lockedOrderCurrency === "SSP"
          ? "SSP"
          : lockedOrderCurrency === "USD"
            ? "USD"
            : currency === "SSP"
              ? "SSP"
              : "USD",
      );
    }
  }, [checkoutOpen]);

  useEffect(() => {
    if (effectiveCurrency === "USD") {
      setCheckoutExchangeRate(1);
    } else if (effectiveCurrency === "SSP") {
      setCheckoutExchangeRate(shiftSspRate);
    } else if (lockedOrderCurrency && lockedOrderRate && lockedOrderRate > 0) {
      setCheckoutExchangeRate(Number(lockedOrderRate));
    } else {
      setCheckoutExchangeRate(mainCurrencyRate);
    }
  }, [effectiveCurrency, shiftSspRate, mainCurrencyRate, checkoutOpen, lockedOrderCurrency, lockedOrderRate]);

  const effectiveCheckoutRate =
    effectiveCurrency === "USD"
      ? 1
      : canEditExchangeRate && Number(checkoutExchangeRate) > 0
        ? Number(checkoutExchangeRate)
        : effectiveCurrency === "SSP"
          ? shiftSspRate
          : mainCurrencyRate;

  const isCheckoutRateWarning = useMemo(() => {
    if (effectiveCurrency === "USD" || mainCurrencyRate <= 0) return false;
    return Math.abs(effectiveCheckoutRate - mainCurrencyRate) / mainCurrencyRate > 0.1;
  }, [effectiveCurrency, effectiveCheckoutRate, mainCurrencyRate]);

  const formatCheckoutPrice = (amountUsd: number) =>
    formatOrderAmount(amountUsd, effectiveCurrency, effectiveCheckoutRate, lang);

  useEffect(() => {
    const treasury = erpStore.getState().treasuries.find((t) => t.id === selectedTreasury);
    if (treasury && treasury.containers) {
      if (payment === "cash" && effectiveCurrency === "SSP") setSelectedContainer("cnt-cash-ssp");
      else if (payment === "wallet" && effectiveCurrency === "SSP") setSelectedContainer("cnt-wallet-ssp");
      else if (payment === "card" && effectiveCurrency === "SSP") setSelectedContainer("cnt-card-ssp");
      else if (payment === "cash" && effectiveCurrency === "USD") setSelectedContainer("cnt-cash-usd");
      else if (payment === "card" && effectiveCurrency === "USD") setSelectedContainer("cnt-card-usd");
      else if (payment === "wallet" && effectiveCurrency === "USD") setSelectedContainer("cnt-wallet-usd");
      else if (payment === "cash" && effectiveCurrency === "EGP") setSelectedContainer("cnt-cash-egp");
      else if (payment === "card" && effectiveCurrency === "EGP") setSelectedContainer("cnt-card-egp");
      else if (payment === "wallet" && effectiveCurrency === "EGP") setSelectedContainer("cnt-wallet-egp");
      else setSelectedContainer("");
    }
  }, [payment, effectiveCurrency, selectedTreasury]);

  const [orderType, setOrderType] = useState<OrderType>("dine_in");
  const { pendingCashierOrders, updateStatus, removeOrder } = useTableOrders();
  const [selectedTable, setSelectedTable] = useState<string>("");
  const [orderNotes, setOrderNotes] = useState("");
  const [customizingItem, setCustomizingItem] = useState<MenuItem | null>(null);
  const [editingCartLine, setEditingCartLine] = useState<CartLine | null>(null);
  const [activeTableOrderSentToKitchen, setActiveTableOrderSentToKitchen] =
    useState<boolean>(false);
  const [activeTableOrderKitchenCompleted, setActiveTableOrderKitchenCompleted] =
    useState<boolean>(false);
  const [activeTableKitchenOrderId, setActiveTableKitchenOrderId] = useState<string | null>(null);
  const [activeTableOrderId, setActiveTableOrderId] = useState<string | null>(null);
  const [activeTableNumber, setActiveTableNumber] = useState<number | null>(null);

  // Sync any orders sent to cashier via BroadcastChannel, Supabase Realtime, and polling fallback
  useEffect(() => {
    let active = true;

    const ingestIncomingCashierOrder = (row: any) => {
      if (!active || !row) return;
      const orderId = row.kitchenOrderId || row.id;
      if (!orderId) return;
      const notesStr = String(row.notes || "");
      if (
        notesStr.includes("[CASHIER_PAID]") ||
        notesStr.includes("[CANCELLED_BY_CAPTAIN]") ||
        row.status === "cancelled" ||
        tableOrdersStore.isPaidAtCashier(orderId) ||
        tableOrdersStore.shouldIgnoreRemoteOrder(orderId, row.created_at)
      ) {
        return;
      }

      const currentLocal = tableOrdersStore.getAllOrders();
      const existingLocal = currentLocal.find(
        (lo) => lo.id === orderId || lo.kitchenOrderId === orderId,
      );

      // Update if missing OR if it was still a local "draft" before Captain sent it to Cashier
      if (
        existingLocal &&
        existingLocal.status === "sent_to_cashier" &&
        Number(existingLocal.total ?? 0) === Number(row.total ?? existingLocal.total ?? 0) &&
        (existingLocal.items?.length ?? 0) === (Array.isArray(row.items) ? row.items.length : 0)
      ) {
        return;
      }

      const tableMatch = notesStr.match(/\[طاولة:\s*([^\]]+)\]/);
      const parsedNum = tableMatch ? parseInt(tableMatch[1].trim(), 10) : NaN;
      const rawTableNum = Number(row.table_number ?? 0);
      const tableNum =
        rawTableNum > 0 && rawTableNum !== 999
          ? rawTableNum
          : !isNaN(parsedNum) && parsedNum > 0
            ? parsedNum
            : 999;
      const tableId = row.table_id || `tbl-${tableNum}`;

      tableOrdersStore.saveOrder(
        {
          id: orderId,
          kitchenOrderId: orderId,
          table_id: tableId,
          table_number: tableNum,
          table_name: row.table_name || (tableNum !== 999 ? `طاولة ${tableNum}` : "طلب سفري / عام"),
          items: (Array.isArray(row.items) ? row.items : []).map((line: any, idx: number) => {
            const selectedOpts = line?.selectedOptions || [];
            const selectedAdds = line?.selectedAdditions || [];
            const addsSum = getAdditionsUnitPrice(selectedAdds);
            const rawPrice = Number(line?.price ?? line?.item?.price ?? 0);
            const inferredBasePrice =
              line?.base_price !== undefined
                ? Number(line.base_price)
                : line?.item?.price !== undefined
                  ? Number(line.item.price)
                  : Math.max(0, Number((rawPrice - addsSum).toFixed(2)));
            const itemObj = line?.item || {
              id: line?.menu_item_id || line?.id || `item-${idx}`,
              name_ar: line?.name_ar || line?.name || "صنف",
              price: inferredBasePrice,
              category_id: line?.category_id || "all",
              image_url: line?.image_url || null,
              requires_oven: Boolean(line?.requires_oven),
            };
            const lineNote = line?.notes || line?.note || "";
            return {
              ...line,
              lineKey:
                line?.lineKey ||
                buildCartLineKey({
                  itemId: itemObj.id,
                  selectedOptions: selectedOpts,
                  selectedAdditions: selectedAdds,
                  notes: lineNote,
                }),
              item: itemObj,
              quantity: Number(line?.quantity ?? 1),
              notes: lineNote,
              selectedOptions: selectedOpts,
              selectedAdditions: selectedAdds,
            };
          }),
          order_type: (row.order_type as OrderType) || "dine_in",
          notes: notesStr,
          selectedAdditions: [],
          subtotal: Number(row.subtotal ?? row.total ?? 0),
          tax: Number(row.tax ?? 0),
          total: Number(row.total ?? 0),
          pricing_currency: (row as any).pricing_currency || "USD",
          payment_currency: (row as any).payment_currency || undefined,
          payment_exchange_rate:
            (row as any).payment_exchange_rate != null
              ? Number((row as any).payment_exchange_rate)
              : undefined,
          payment_amount:
            (row as any).payment_amount != null
              ? Number((row as any).payment_amount)
              : undefined,
          status: "sent_to_cashier",
          sentToKitchen:
            Boolean(row.sentToKitchen) ||
            notesStr.includes("[SENT_TO_KITCHEN]") ||
            row.status === "preparing" ||
            row.status === "ready",
          kitchenCompleted:
            Boolean(row.kitchenCompleted) ||
            row.status === "ready" ||
            row.status === "delivered",
          sentToCashier: true,
          is_self_order:
            Boolean(row.is_self_order) ||
            notesStr.includes("[SELF_ORDER_ACTIVE]") ||
            notesStr.includes("[SELF_ORDER_PENDING_CAPTAIN]"),
        },
        { skipRemoteSync: true, skipBroadcast: true },
      );
    };

    const syncRemoteCashierOrders = async () => {
      try {
        const { data, error } = await (supabase as any)
          .from("orders")
          .select("*")
          .in("status", ["pending", "preparing", "ready"])
          .ilike("notes", "%[SENT_TO_CASHIER]%")
          .order("created_at", { ascending: false })
          .limit(30);

        if (error || !active || !Array.isArray(data)) return;
        for (const row of data) {
          ingestIncomingCashierOrder(row);
        }
      } catch {
        // ignore polling error
      }
    };

    // Instant same-device cross-tab listener
    let bc: BroadcastChannel | null = null;
    if (typeof window !== "undefined" && "BroadcastChannel" in window) {
      try {
        bc = new BroadcastChannel("restocash_self_orders_bc");
        bc.onmessage = (ev) => {
          if (ev.data?.type === "NEW_CASHIER_ORDER" && ev.data?.payload) {
            ingestIncomingCashierOrder(ev.data.payload);
          } else if (ev.data?.type === "PENDING_ORDERS_CLEARED") {
            tableOrdersStore.applyRemoteClearedBeforeTs(
              ev.data?.payload?.clearedBeforeTs,
              ev.data?.payload?.cancelledIds,
            );
            queryClient.invalidateQueries({ queryKey: ["orders"] });
            queryClient.invalidateQueries({ queryKey: ["tables"] });
          }
        };
      } catch {
        // ignore BroadcastChannel errors
      }
    }

    // Instant cross-device Supabase Realtime listener (broadcast + postgres_changes)
    const channel = supabase
      .channel("orders_channel")
      .on("broadcast", { event: "NEW_CASHIER_ORDER" }, (msg: any) => {
        if (msg?.payload) {
          ingestIncomingCashierOrder(msg.payload);
        }
      })
      .on("broadcast", { event: "PENDING_ORDERS_CLEARED" }, (msg: any) => {
        tableOrdersStore.applyRemoteClearedBeforeTs(
          msg?.payload?.clearedBeforeTs,
          msg?.payload?.cancelledIds,
        );
        queryClient.invalidateQueries({ queryKey: ["orders"] });
        queryClient.invalidateQueries({ queryKey: ["tables"] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, (payload: any) => {
        const row = payload?.new;
        if (row && String(row.notes || "").includes("[SENT_TO_CASHIER]")) {
          ingestIncomingCashierOrder(row);
        }
      })
      .subscribe();

    void syncRemoteCashierOrders();
    const timer = setInterval(syncRemoteCashierOrders, 3000);
    return () => {
      active = false;
      clearInterval(timer);
      supabase.removeChannel(channel);
      if (bc) {
        try {
          bc.close();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const handleLoadTableOrderToCart = (tableOrder: TableOrder) => {
    const normalizedItems: CartLine[] = (tableOrder.items || []).map((line: any, idx: number) => {
      const selectedOpts = line?.selectedOptions || [];
      const selectedAdds = line?.selectedAdditions || [];
      const addsSum = getAdditionsUnitPrice(selectedAdds);
      const rawPrice = Number(line?.price ?? 0);
      const inferredBasePrice =
        line?.base_price !== undefined
          ? Number(line.base_price)
          : Math.max(0, Number((rawPrice - addsSum).toFixed(2)));
      const itemObj = line?.item || {
        id: line?.menu_item_id || line?.id || `item-${idx}`,
        name_ar: line?.name_ar || line?.name || "صنف",
        price: inferredBasePrice,
        category_id: line?.category_id || "all",
        image_url: line?.image_url || null,
      };
      const lineNote = line?.notes || line?.note || "";
      return {
        lineKey:
          line?.lineKey ||
          buildCartLineKey({
            itemId: itemObj.id,
            selectedOptions: selectedOpts,
            selectedAdditions: selectedAdds,
            notes: lineNote,
          }),
        item: itemObj,
        quantity: Number(line?.quantity ?? 1),
        notes: lineNote,
        selectedOptions: selectedOpts,
        selectedAdditions: selectedAdds,
      };
    });

    const cleanedNotes = String(tableOrder.notes || "")
      .replace(/\[SELF_ORDER_PENDING_CAPTAIN\]/g, "")
      .replace(/\[SELF_ORDER_ACTIVE\]/g, "")
      .replace(/\[SENT_TO_KITCHEN\]/g, "")
      .replace(/\[SENT_TO_CASHIER\]/g, "")
      .replace(/\[CASHIER_PAID\]/g, "")
      .trim();

    const uuidRegex = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
    const resolvedDbOrderId =
      tableOrder.kitchenOrderId ||
      (tableOrder.id && uuidRegex.test(tableOrder.id) ? tableOrder.id : null);

    const snapshot = resolveOrderCurrencySnapshot(tableOrder, currency, exchangeRates);
    const hasExplicitOrderCurrency = Boolean(
      tableOrder.payment_currency ||
        (tableOrder as any).currency ||
        String(tableOrder.notes || "").match(/العملة:\s*[A-Za-z]+/),
    );
    if (hasExplicitOrderCurrency) {
      setLockedOrderCurrency(snapshot.paymentCurrency);
      setLockedOrderRate(snapshot.paymentExchangeRate);
      setCheckoutExchangeRate(snapshot.paymentExchangeRate);
    } else {
      setLockedOrderCurrency(null);
      setLockedOrderRate(null);
      setCheckoutExchangeRate(
        currency === "USD"
          ? 1
          : Number(erpStore.getExchangeRate(currency) || exchangeRates[currency] || 1),
      );
    }

    setCart(normalizedItems);
    setSelectedTable(tableOrder.table_id || "");
    setOrderType(tableOrder.order_type || "dine_in");
    setOrderNotes(cleanedNotes);
    setActiveTableOrderSentToKitchen(!!tableOrder.sentToKitchen);
    setActiveTableOrderKitchenCompleted(!!tableOrder.kitchenCompleted);
    setActiveTableKitchenOrderId(resolvedDbOrderId);
    setActiveTableOrderId(tableOrder.id);
    setActiveTableNumber(tableOrder.table_number || null);

    updateStatus(tableOrder.id, "in_checkout");

    toast({
      title: lang === "ar" ? "تم تحويل الطلب إلى السلة 🛒" : "Order Loaded to Cart 🛒",
      description:
        lang === "ar"
          ? tableOrder.sentToKitchen
            ? `تم نقل طلب طاولة #${tableOrder.table_number} للسلة (${snapshot.paymentCurrency}). (الطلب مرسل للمطبخ سابقاً ولن يتكرر بالمطبخ عند الدفع)`
            : `تم نقل تفاصيل طلب طاولة #${tableOrder.table_number} إلى السلة بنجاح (${snapshot.paymentCurrency}). يمكنك استكمال الدفع والتسديد الآن.`
          : `Order for table #${tableOrder.table_number} loaded into cart (${snapshot.paymentCurrency}).`,
    });
  };

  const categoriesQuery = useQuery({
    queryKey: ["menu_categories"],
    queryFn: () => menuService.getCategories(),
  });

  const itemsQuery = useQuery({
    queryKey: ["menu_items"],
    queryFn: () => menuService.getMenuItems(true),
  });

  const LOCAL_TABLES_KEY = "restocash_tables_v1";

  const getLocalTables = (): Table[] => {
    try {
      if (typeof window === "undefined" || typeof localStorage === "undefined") return [];
      const raw = localStorage.getItem(LOCAL_TABLES_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  };

  const tablesQuery = useQuery({
    queryKey: ["tables"],
    queryFn: async () => {
      let dbTables: Table[] = [];
      try {
        const { data, error } = await supabase.from("tables").select("*").order("number");
        if (!error && data) {
          dbTables = data as Table[];
        }
      } catch (err) {
        console.warn("Could not fetch tables from Supabase, using local fallback:", err);
      }

      const localTables = getLocalTables();
      const dbIds = new Set(dbTables.map((t) => t.id));
      const uniqueLocal = localTables.filter((lt) => !dbIds.has(lt.id));
      const merged = [...dbTables, ...uniqueLocal].sort((a, b) => a.number - b.number);

      if (merged.length === 0) {
        const defaultTables: Table[] = [
          { id: "tbl-1", number: 1, name: "طاولة 1", status: "available" },
          { id: "tbl-2", number: 2, name: "طاولة 2", status: "available" },
          { id: "tbl-3", number: 3, name: "طاولة 3", status: "available" },
          { id: "tbl-4", number: 4, name: "طاولة 4", status: "available" },
        ];
        return defaultTables;
      }

      return merged;
    },
    refetchInterval: 3000,
  });

  useEffect(() => {
    const channel = supabase
      .channel("tables_realtime_pos")
      .on("postgres_changes", { event: "*", schema: "public", table: "tables" }, () => {
        queryClient.invalidateQueries({ queryKey: ["tables"] });
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [queryClient]);

  const upsertCustomizedCartLine = (
    selection: ConfiguredCartSelection,
    replaceLineKey?: string,
  ) => {
    setCart((prev) => {
      const base = replaceLineKey ? prev.filter((c) => c.lineKey !== replaceLineKey) : prev;
      const existingIdx = base.findIndex((c) => c.lineKey === selection.lineKey);
      if (existingIdx >= 0) {
        const next = [...base];
        next[existingIdx] = {
          ...next[existingIdx],
          quantity: next[existingIdx].quantity + selection.quantity,
        };
        return next;
      }
      return [
        ...base,
        {
          lineKey: selection.lineKey,
          item: selection.item as MenuItem,
          quantity: selection.quantity,
          notes: selection.notes,
          selectedOptions: selection.selectedOptions,
          selectedAdditions: selection.selectedAdditions,
        },
      ];
    });
  };

  const updateQuantity = (lineKey: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => {
          if (c.lineKey === lineKey) {
            const newQty = c.quantity + delta;
            return newQty > 0 ? { ...c, quantity: newQty } : null;
          }
          return c;
        })
        .filter((c): c is CartLine => c !== null),
    );
  };

  const removeFromCart = (lineKey: string) =>
    setCart((prev) => prev.filter((c) => c.lineKey !== lineKey));

  const updateItemNotes = (lineKey: string, notes: string) => {
    setCart((prev) =>
      prev.map((c) => {
        if (c.lineKey !== lineKey) return c;
        const newKey = buildCartLineKey({
          itemId: c.item.id,
          selectedOptions: c.selectedOptions,
          selectedAdditions: c.selectedAdditions,
          notes,
        });
        return { ...c, notes, lineKey: newKey };
      }),
    );
  };
  const [receiptSettings, setReceiptSettings] = useState<any>(DEFAULT_RECEIPT_SETTINGS);

  useEffect(() => {
    const refreshSettings = () => {
      setReceiptSettings(getReceiptDesignSettings());
    };
    refreshSettings();

    const handleSettingsUpdate = (e: any) => {
      if (e?.detail) setReceiptSettings(e.detail);
      else refreshSettings();
    };

    window.addEventListener("receipt_settings_updated", handleSettingsUpdate);
    window.addEventListener("storage", refreshSettings);
    window.addEventListener("focus", refreshSettings);

    return () => {
      window.removeEventListener("receipt_settings_updated", handleSettingsUpdate);
      window.removeEventListener("storage", refreshSettings);
      window.removeEventListener("focus", refreshSettings);
    };
  }, []);

  // Financial rates & fees linked directly to receiptSettings
  const taxRatePercent = receiptSettings.defaultTaxRate ?? 14;
  const enableTax = receiptSettings.enableTax ?? true;

  const [discountType, setDiscountType] = useState<"percent" | "fixed">(
    () => receiptSettings.defaultDiscountType ?? "percent",
  );
  const [discountValue, setDiscountValue] = useState<number>(
    () => receiptSettings.defaultDiscountValue ?? 0,
  );

  const dineInServiceRate = receiptSettings.dineInServiceRate ?? 12;
  const enableDineInService = receiptSettings.enableDineInService ?? true;

  const deliveryFeeValue = receiptSettings.deliveryFee ?? 20;
  const enableDeliveryFee = receiptSettings.enableDeliveryFee ?? true;

  const handleDineInServiceRateChange = (newRate: number) => {
    const rate = Math.max(0, isNaN(newRate) ? 0 : newRate);
    const updated = { ...getReceiptDesignSettings(), dineInServiceRate: rate };
    saveReceiptDesignSettings(updated);
  };

  const handleEnableDineInServiceChange = (enabled: boolean) => {
    const updated = { ...getReceiptDesignSettings(), enableDineInService: enabled };
    saveReceiptDesignSettings(updated);
  };

  const handleDeliveryFeeChange = (val: number) => {
    const fee = Math.max(0, isNaN(val) ? 0 : val);
    const updated = { ...getReceiptDesignSettings(), deliveryFee: fee };
    saveReceiptDesignSettings(updated);
  };

  const handleEnableDeliveryFeeChange = (enabled: boolean) => {
    const updated = { ...getReceiptDesignSettings(), enableDeliveryFee: enabled };
    saveReceiptDesignSettings(updated);
  };

  const itemsSubtotal = cart.reduce(
    (acc, c) => acc + getLineUnitPrice(c.item.price, c.selectedAdditions) * c.quantity,
    0,
  );

  // Discount calculation (cart prices are in USD; fixed discounts entered in effectiveCurrency convert to USD)
  let discountAmount = 0;
  if (discountValue > 0) {
    if (discountType === "percent") {
      discountAmount = (itemsSubtotal * discountValue) / 100;
    } else {
      discountAmount =
        effectiveCurrency === "USD" ? discountValue : discountValue / effectiveCheckoutRate;
    }
  }
  discountAmount = Math.min(discountAmount, itemsSubtotal);
  const subtotalAfterDiscount = itemsSubtotal - discountAmount;

  // Service Charges
  let dineInServiceAmount = 0;
  if (orderType === "dine_in" && enableDineInService && dineInServiceRate > 0) {
    dineInServiceAmount = (subtotalAfterDiscount * dineInServiceRate) / 100;
  }

  let deliveryServiceAmount = 0;
  if (orderType === "delivery" && enableDeliveryFee && deliveryFeeValue > 0) {
    deliveryServiceAmount =
      effectiveCurrency === "USD" ? deliveryFeeValue : deliveryFeeValue / effectiveCheckoutRate;
  }

  const taxableAmount = subtotalAfterDiscount + dineInServiceAmount + deliveryServiceAmount;

  // Tax Calculation
  let tax = 0;
  if (enableTax && taxRatePercent > 0) {
    tax = (taxableAmount * taxRatePercent) / 100;
  }

  const subTotal = itemsSubtotal;
  const total = taxableAmount + tax;
  const itemCount = cart.reduce((a, c) => a + c.quantity, 0);

  const filteredItems = useMemo(() => {
    const items = itemsQuery.data ?? [];
    return items.filter((i) => {
      const matchCat = activeCategory === "all" || i.category_id === activeCategory;
      const matchSearch = !search.trim() || i.name_ar.includes(search.trim());
      return matchCat && matchSearch;
    });
  }, [itemsQuery.data, activeCategory, search]);

  const placeOrder = useMutation({
    mutationFn: async () => {
      const currentShift = erpStore.getActiveRestaurantShift();
      if (!currentShift || currentShift.status !== "open") {
        throw new Error(
          lang === "ar"
            ? "لا توجد وردية مطعم مفتوحة حالياً! يجب فتح وردية أولاً لتسجيل المبيعات."
            : "No active restaurant shift! Please open a shift first to record sales.",
        );
      }

      // 1. Instant synchronous read of operational warehouse & inventory levels (zero network blocking!)
      const warehouses = localWarehouseStore.getWarehouses();
      const kitchenWh = warehouses.find(
        (w) =>
          w.id === "wh-sub-kitchen" ||
          w.name.includes("المطبخ") ||
          w.name.includes("الفرن") ||
          w.name.includes("تشغيل"),
      );
      const OPERATIONAL_WH = kitchenWh?.id || "wh-sub-kitchen";
      const allWhInv = localWarehouseStore.getWarehouseInventory();
      const kitchenInv = allWhInv.filter((r) => r.warehouse_id === OPERATIONAL_WH);
      const mainStoreInv = allWhInv.filter((r) => r.warehouse_id === "wh-main-default");

      const kitchenInvMap = Object.fromEntries((kitchenInv ?? []).map((i) => [i.inventory_id, i]));
      const mainInvMap = Object.fromEntries((mainStoreInv ?? []).map((i) => [i.inventory_id, i]));

      const allInv = localWarehouseStore.getInventory();
      const allInvMap = Object.fromEntries((allInv ?? []).map((i) => [i.id, i]));

      // 2. Load recipes/ingredients synchronously from localStorage + already-loaded itemsQuery.data
      let localRecipes: Record<string, any[]> = {};
      try {
        localRecipes = JSON.parse(localStorage.getItem("local_menu_ingredients") || "{}");
      } catch (e) {
        console.error("Error reading local recipes:", e);
      }

      const menuItems = itemsQuery.data ?? [];
      const menuMap = Object.fromEntries(menuItems.map((m) => [m.id, m]));

      // 3. Aggregate required ingredient quantities and costs for this order
      const requiredByWarehouse: Record<
        string,
        {
          warehouseId: string;
          invId: string;
          name: string;
          required: number;
          subAvailable: number;
          mainAvailable: number;
          unit: string;
          costPerUnit: number;
        }
      > = {};

      const allInvByName = new Map((allInv ?? []).map((i) => [i.name_ar.trim(), i]));
      const pushRequiredInv = (masterInvItem: any, rawWeight: number, rawUnit?: string, lineQty = 1) => {
        if (!masterInvItem || !Number.isFinite(rawWeight) || rawWeight <= 0) return;
        const subInvItem = kitchenInvMap[masterInvItem.id];
        const mainInvItem = mainInvMap[masterInvItem.id];
        const convertedWeight = convertToInventoryUnit(
          rawWeight,
          rawUnit || masterInvItem.unit,
          masterInvItem.unit,
        );
        const totalNeeded = convertedWeight * lineQty;
        const key = `${OPERATIONAL_WH}:${masterInvItem.id}`;
        if (!requiredByWarehouse[key]) {
          requiredByWarehouse[key] = {
            warehouseId: OPERATIONAL_WH,
            invId: masterInvItem.id,
            name: masterInvItem.name_ar,
            required: 0,
            subAvailable: Number(subInvItem?.quantity ?? 0),
            mainAvailable: Number(mainInvItem?.quantity ?? 0),
            unit: masterInvItem.unit,
            costPerUnit: masterInvItem.cost || 0,
          };
        }
        requiredByWarehouse[key].required += totalNeeded;
      };

      for (const cartItem of cart) {
        const menuItem = menuMap[cartItem.item.id] || cartItem.item;

        let ingredients =
          Array.isArray((menuItem as any)?.ingredients) && (menuItem as any).ingredients.length > 0
            ? ((menuItem as any).ingredients as any[])
            : localRecipes[cartItem.item.id] || [];

        if (
          ingredients.length === 0 &&
          (menuItem as any)?.inventory_tracking &&
          (menuItem as any).inventory_tracking !== "not_tracked"
        ) {
          ingredients = [
            {
              inventory_id: (menuItem as any).inventory_tracking,
              weight: 1,
              unit: "unit",
            },
          ];
        }

        for (const ing of ingredients) {
          const masterInvItem = allInvMap[ing.inventory_id];
          pushRequiredInv(masterInvItem, Number(ing.weight), ing.unit, cartItem.quantity);
        }

        const lineAdds = Array.isArray(cartItem.selectedAdditions) ? cartItem.selectedAdditions : [];
        for (const add of lineAdds) {
          if (!add || typeof add !== "object") continue;
          const deductQty = Number(add.deduct_qty || 0);
          if (deductQty <= 0) continue;
          let masterInvItem = add.inventory_id ? allInvMap[add.inventory_id] : undefined;
          if (!masterInvItem && add.materialKey) {
            const spec = getRawMaterialSpec(add.materialKey);
            if (spec) masterInvItem = allInvByName.get(spec.name_ar.trim());
          }
          if (masterInvItem) {
            pushRequiredInv(masterInvItem, deductQty, add.deduct_unit || masterInvItem.unit, cartItem.quantity);
          }
        }
      }

      // 4. Validate stock synchronously
      const insufficient: { name: string; required: number; available: number; unit: string }[] = [];
      for (const [, detail] of Object.entries(requiredByWarehouse)) {
        if (detail.required > detail.subAvailable) {
          insufficient.push({
            name: detail.name,
            required: detail.required,
            available: detail.subAvailable,
            unit: detail.unit,
          });
        }
      }

      const erpState = erpStore.getState();
      const allowNegative = erpState.inventorySettings?.allowNegativeStock ?? true;

      if (insufficient.length > 0) {
        const warnings = insufficient
          .map(
            (item) =>
              `• ${item.name}: المطلوب ${item.required.toFixed(2)}، المتاح في مخزن الفرن والمطبخ ${item.available.toFixed(2)} ${item.unit}`,
          )
          .join("\n");

        if (!allowNegative) {
          throw new Error(
            lang === "ar"
              ? `عذراً، المخزون في مخزن الفرن والمطبخ غير كافٍ للمكونات التالية:\n${warnings}`
              : `Sorry, insufficient stock in Kitchen Warehouse for the following ingredients:\n${warnings}`,
          );
        } else {
          setTimeout(() => {
            toast({
              title: lang === "ar" ? "تنبيه نقص مخزون" : "Stock Shortage Warning",
              description:
                lang === "ar"
                  ? "بعض المكونات غير متوفرة في مخزن الفرن والمطبخ. سيتم الخصم بالسالب."
                  : "Some ingredients are low in Kitchen Warehouse. Stocks will go negative.",
              variant: "destructive",
            });
          }, 100);
        }
      }

      const combinedNotes = [
        orderNotes
          ? `${lang === "ar" ? "الطلبات الخاصة: " : "Special Requests: "}${orderNotes}`
          : "",
      ]
        .filter(Boolean)
        .join(" | ");

      let finalNotes = combinedNotes || "";
      if (payment === "card" && authNumber)
        finalNotes += (finalNotes ? " | " : "") + "AUTH#: " + authNumber;
      if (payment === "wallet" && mobileNumber)
        finalNotes += (finalNotes ? " | " : "") + "رقم الموبايل: " + mobileNumber;

      const txCurrency = effectiveCurrency || "USD";
      const txRate = txCurrency === "USD" ? 1 : effectiveCheckoutRate;

      if (txCurrency)
        finalNotes += (finalNotes ? " | " : "") + "العملة: " + txCurrency;
      if (txCurrency !== "USD")
        finalNotes += (finalNotes ? " | " : "") + "المعامل: " + txRate;

      const finalSubtotal = Number(subTotal.toFixed(2));
      const finalDiscount = Number(discountAmount.toFixed(2));
      const finalServiceFee = Number(dineInServiceAmount.toFixed(2));
      const finalDeliveryFee = Number(deliveryServiceAmount.toFixed(2));
      const finalTax = Number(tax.toFixed(2));
      const finalTotal = Number(total.toFixed(2));

      const paymentSubtotal = Number((finalSubtotal * txRate).toFixed(2));
      const paymentTax = Number((finalTax * txRate).toFixed(2));
      const paymentAmount = Number((finalTotal * txRate).toFixed(2));

      if (finalDiscount > 0)
        finalNotes +=
          (finalNotes ? " | " : "") + "الخصم: " + (finalDiscount * txRate).toFixed(2);
      if (finalServiceFee > 0)
        finalNotes +=
          (finalNotes ? " | " : "") + "خدمة صالة: " + (finalServiceFee * txRate).toFixed(2);
      if (finalDeliveryFee > 0)
        finalNotes +=
          (finalNotes ? " | " : "") + "رسوم توصيل: " + (finalDeliveryFee * txRate).toFixed(2);

      const payload = {
        subtotal: finalSubtotal,
        tax: finalTax,
        total: finalTotal,
        pricing_currency: "USD",
        payment_currency: txCurrency,
        payment_exchange_rate: txRate,
        payment_amount: paymentAmount,
        payment_method: payment,
        order_type: orderType,
        table_id: orderType === "dine_in" ? cleanTableId(selectedTable) : null,
        status: activeTableOrderSentToKitchen ? "served" : "pending",
        notes: finalNotes || null,

        items: cart.map((c) => {
          const menuItem = menuMap[c.item.id] || c.item;
          let ingredients =
            Array.isArray((menuItem as any)?.ingredients) && (menuItem as any).ingredients.length > 0
              ? ((menuItem as any).ingredients as any[])
              : localRecipes[c.item.id] || [];

          if (
            ingredients.length === 0 &&
            (menuItem as any)?.inventory_tracking &&
            (menuItem as any).inventory_tracking !== "not_tracked"
          ) {
            ingredients = [
              {
                inventory_id: (menuItem as any).inventory_tracking,
                weight: 1,
                unit: "unit",
              },
            ];
          }

          let singleItemCost = 0;
          for (const ing of ingredients) {
            const masterInvItem = allInvMap[ing.inventory_id];
            if (masterInvItem) {
              const convertedWeight = convertToInventoryUnit(
                Number(ing.weight),
                ing.unit,
                masterInvItem.unit,
              );
              singleItemCost += convertedWeight * (masterInvItem.cost || 0);
            }
          }

          const lineAdds = Array.isArray(c.selectedAdditions) ? c.selectedAdditions : [];
          for (const add of lineAdds) {
            if (!add || typeof add !== "object") continue;
            const deductQty = Number(add.deduct_qty || 0);
            if (deductQty <= 0) continue;
            let masterInvItem = add.inventory_id ? allInvMap[add.inventory_id] : undefined;
            if (!masterInvItem && add.materialKey) {
              const spec = getRawMaterialSpec(add.materialKey);
              if (spec) masterInvItem = allInvByName.get(spec.name_ar.trim());
            }
            if (masterInvItem) {
              const convertedWeight = convertToInventoryUnit(
                deductQty,
                add.deduct_unit || masterInvItem.unit,
                masterInvItem.unit,
              );
              singleItemCost += convertedWeight * (masterInvItem.cost || 0);
            }
          }

          return {
            id: c.item.id,
            menu_item_id: c.item.id,
            lineKey: c.lineKey,
            name_ar: c.item.name_ar,
            price: Number(getLineUnitPrice(c.item.price, c.selectedAdditions).toFixed(2)),
            quantity: c.quantity,
            notes: c.notes || "",
            selectedOptions: c.selectedOptions || [],
            selectedAdditions: lineAdds,
            requires_oven: (c.item as any).requires_oven || false,
            cost_price: Number(singleItemCost.toFixed(2)),
          };
        }),
      };

      const uuidRegex =
        /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
      const existingSupabaseOrderId =
        (activeTableKitchenOrderId && uuidRegex.test(activeTableKitchenOrderId)
          ? activeTableKitchenOrderId
          : null) ||
        (activeTableOrderId && uuidRegex.test(activeTableOrderId) ? activeTableOrderId : null);

      const permanentOrderId = existingSupabaseOrderId || generatePermanentOrderUuid();

      // Determine table number label for kitchen/captain routing
      const matchedTableForNotes = (tablesQuery.data || []).find(
        (t) =>
          (selectedTable && t.id === selectedTable) ||
          (activeTableNumber && Number(t.number) === Number(activeTableNumber)),
      );
      const resolvedTableNumForNotes =
        activeTableNumber ||
        matchedTableForNotes?.number ||
        parseInt(String(selectedTable || "").replace(/^tbl-/, ""), 10) ||
        0;

      // Keep order in 'preparing' status for the kitchen/oven unless the kitchen already marked it completed!
      const targetOrderStatus = activeTableOrderKitchenCompleted ? "served" : "preparing";
      const shouldSendToOven = !activeTableOrderKitchenCompleted;

      let enrichedNotes = payload.notes || "";
      if (
        orderType === "dine_in" &&
        resolvedTableNumForNotes > 0 &&
        !enrichedNotes.includes("[طاولة:")
      ) {
        enrichedNotes = `[طاولة: ${resolvedTableNumForNotes}]${enrichedNotes ? " | " + enrichedNotes : ""}`;
      }
      if (shouldSendToOven && !enrichedNotes.includes("[SENT_TO_KITCHEN]")) {
        enrichedNotes = `[SENT_TO_KITCHEN]${enrichedNotes ? " | " + enrichedNotes : ""}`;
      }
      if (!enrichedNotes.includes("[CASHIER_PAID]")) {
        enrichedNotes = `${enrichedNotes ? enrichedNotes + " | " : ""}[CASHIER_PAID]`;
      }

      const nowIso = new Date().toISOString();

      // Generate immediate sequential local order number (1001, 1002, ...)
      let nextOrderNumber = 1001;
      try {
        const prevLocal = JSON.parse(localStorage.getItem("pos_local_orders") || "[]");
        if (Array.isArray(prevLocal) && prevLocal.length > 0) {
          const maxNum = prevLocal.reduce((mx: number, o: any) => {
            const n = Number(o?.order_number || 0);
            return Number.isFinite(n) && n > mx ? n : mx;
          }, 1000);
          nextOrderNumber = maxNum + 1;
        }
      } catch {
        nextOrderNumber = 1000 + Math.floor(Math.random() * 9000);
      }

      const basePaidPayload: Record<string, any> = {
        id: permanentOrderId,
        subtotal: payload.subtotal,
        tax: payload.tax,
        total: payload.total,
        payment_method: payload.payment_method,
        order_type: payload.order_type,
        table_id: payload.table_id,
        status: targetOrderStatus,
        notes: enrichedNotes || null,
        items: payload.items,
      };

      const paidPayload: Record<string, any> = {
        ...basePaidPayload,
        pricing_currency: payload.pricing_currency,
        payment_currency: payload.payment_currency,
        payment_exchange_rate: payload.payment_exchange_rate,
        payment_amount: payload.payment_amount,
      };

      const instantOrderData: Record<string, any> = {
        ...paidPayload,
        id: permanentOrderId,
        order_number: nextOrderNumber,
        table_number: resolvedTableNumForNotes || null,
        shift_id: currentShift.id,
        shift_number: currentShift.shift_number,
        created_at: nowIso,
        kitchen_started_at: shouldSendToOven ? nowIso : undefined,
      };

      // 5. Persist to localStorage FIRST (before broadcasting!) so Oven/Reports read it immediately
      try {
        const existing = JSON.parse(localStorage.getItem("pos_local_orders") || "[]");
        const filteredExisting = Array.isArray(existing)
          ? existing.filter(
              (o: any) =>
                o?.id !== instantOrderData.id &&
                o?.order_number !== instantOrderData.order_number,
            )
          : [];
        localStorage.setItem(
          "pos_local_orders",
          JSON.stringify([instantOrderData, ...filteredExisting]),
        );
        window.dispatchEvent(new Event("force_oven_refresh"));
      } catch (lErr) {
        console.warn("Local storage save error:", lErr);
      }

      // 6. Broadcast to Kitchen/Oven IMMEDIATELY via BOTH BroadcastChannel AND Supabase Realtime
      if (shouldSendToOven) {
        tableOrdersStore.broadcastOvenPayload({
          id: instantOrderData.id,
          order_id: instantOrderData.id,
          order_number: instantOrderData.order_number,
          table_id: instantOrderData.table_id,
          table_number: resolvedTableNumForNotes || null,
          order_type: instantOrderData.order_type,
          status: instantOrderData.status,
          notes: instantOrderData.notes,
          items: instantOrderData.items,
          subtotal: instantOrderData.subtotal,
          tax: instantOrderData.tax,
          total: instantOrderData.total,
          created_at: instantOrderData.created_at,
          kitchen_started_at: nowIso,
        });
      }

      // 7. Post to ERP automated journal entries & treasury balances synchronously
      try {
        erpStore.postSalesInvoiceJournal(
          instantOrderData.order_number,
          paymentAmount,
          paymentSubtotal,
          paymentTax,
          instantOrderData.payment_method,
          erpStore.getState().currentBranchId,
          txCurrency,
          selectedTreasury,
          selectedContainer,
        );
      } catch (erpErr) {
        console.error("Error posting sales to ERP system from POS:", erpErr);
      }

      // 8. Switch table to "cleaning" locally and notify Captain instantaneously
      let resolvedTblIdForBg = "";
      let resolvedTblNumForBg = 0;
      if (selectedTable || activeTableNumber) {
        const matchedTableObj = (tablesQuery.data || []).find(
          (t) =>
            (selectedTable && t.id === selectedTable) ||
            (activeTableNumber && Number(t.number) === Number(activeTableNumber)),
        );
        resolvedTblNumForBg =
          activeTableNumber ||
          matchedTableObj?.number ||
          parseInt(String(selectedTable || "").replace(/^tbl-/, ""), 10) ||
          0;
        resolvedTblIdForBg = selectedTable || matchedTableObj?.id || "";

        try {
          if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
            const rawLocal = localStorage.getItem(LOCAL_TABLES_KEY);
            const currentLocal: any[] = rawLocal ? JSON.parse(rawLocal) : [];
            const nowTs = Date.now();
            let updatedLocal = false;
            const nextLocal = currentLocal.map((lt) => {
              if (
                (resolvedTblIdForBg && lt.id === resolvedTblIdForBg) ||
                (resolvedTblNumForBg > 0 && Number(lt.number) === Number(resolvedTblNumForBg))
              ) {
                updatedLocal = true;
                return { ...lt, status: "cleaning", status_updated_at: nowTs };
              }
              return lt;
            });
            if (!updatedLocal && (resolvedTblIdForBg || resolvedTblNumForBg > 0)) {
              nextLocal.push({
                id: resolvedTblIdForBg || `tbl-${resolvedTblNumForBg}`,
                number: resolvedTblNumForBg || 1,
                name: matchedTableObj?.name || `طاولة ${resolvedTblNumForBg || 1}`,
                capacity: 4,
                status: "cleaning",
                status_updated_at: nowTs,
              });
            }
            localStorage.setItem(LOCAL_TABLES_KEY, JSON.stringify(nextLocal));
          }
        } catch (localErr) {
          console.warn("Local table status cleaning update warning:", localErr);
        }

        if (typeof window !== "undefined" && "BroadcastChannel" in window) {
          try {
            const bc = new BroadcastChannel("restocash_self_orders_bc");
            bc.postMessage({
              type: "TABLE_PAID_AND_CLEANING",
              tableId: resolvedTblIdForBg,
              tableNumber: resolvedTblNumForBg,
              orderId: activeTableOrderId,
            });
            bc.close();
          } catch {
            // ignore BroadcastChannel error
          }
        }
      }

      // Capture snapshots for non-blocking background persistence & inventory deduction
      const bgIdsToClose = Array.from(
        new Set([activeTableKitchenOrderId, activeTableOrderId, existingSupabaseOrderId]),
      ).filter((id): id is string => Boolean(id && uuidRegex.test(id) && id !== permanentOrderId));
      const bgTableUuid = cleanTableId(resolvedTblIdForBg);

      // 9. Fire-and-forget background cloud sync & inventory deduction (NEVER blocks UI/Receipt!)
      void (async () => {
        try {
          let syncedRemoteOrder: any = null;
          const firstTry = await (supabase as any)
            .from("orders")
            .upsert(paidPayload, { onConflict: "id" })
            .select("*")
            .single();

          if (!firstTry.error && firstTry.data) {
            syncedRemoteOrder = firstTry.data;
          } else {
            const fallbackTry = await (supabase as any)
              .from("orders")
              .upsert(basePaidPayload, { onConflict: "id" })
              .select("*")
              .single();
            if (!fallbackTry.error && fallbackTry.data) {
              syncedRemoteOrder = fallbackTry.data;
            } else {
              tableOrdersStore.enqueueOfflineOrderSync({
                id: permanentOrderId,
                operation: "upsert",
                payload: { ...paidPayload, created_at: nowIso },
              });
            }
          }

          // Update local order record if Supabase assigned an official DB order_number
          if (syncedRemoteOrder?.order_number) {
            try {
              const curr = JSON.parse(localStorage.getItem("pos_local_orders") || "[]");
              if (Array.isArray(curr)) {
                const updated = curr.map((o: any) =>
                  o?.id === permanentOrderId
                    ? { ...o, order_number: syncedRemoteOrder.order_number }
                    : o,
                );
                localStorage.setItem("pos_local_orders", JSON.stringify(updated));
              }
            } catch {
              // ignore
            }
          }
        } catch (sbErr) {
          console.warn("Background Supabase order sync queued offline:", sbErr);
          tableOrdersStore.enqueueOfflineOrderSync({
            id: permanentOrderId,
            operation: "upsert",
            payload: { ...paidPayload, created_at: nowIso },
          });
        }

        // Deduct ingredients asynchronously from operational warehouse
        try {
          const deductionResult = await inventoryService.deductOrderIngredients(
            permanentOrderId,
            payload.items,
            nextOrderNumber,
            allowNegative,
          );
          if (!deductionResult.success) {
            console.error("Background inventory deduction warning:", deductionResult.error);
          }
        } catch (invErr) {
          console.warn("Background inventory deduction error:", invErr);
        }

        // Sync linked order UUIDs if any
        for (const closeId of bgIdsToClose) {
          try {
            await supabase
              .from("orders")
              .update({ status: targetOrderStatus, notes: enrichedNotes })
              .eq("id", closeId);
          } catch {
            // ignore
          }
        }

        // Sync table status to Supabase in background
        try {
          if (bgTableUuid) {
            await supabase.from("tables").update({ status: "cleaning" }).eq("id", bgTableUuid);
          }
          if (resolvedTblNumForBg > 0) {
            await supabase
              .from("tables")
              .update({ status: "cleaning" })
              .eq("number", resolvedTblNumForBg);
          }
        } catch {
          // ignore
        }

        queryClient.invalidateQueries({ queryKey: ["orders"] });
        queryClient.invalidateQueries({ queryKey: ["admin", "inventory"] });
        queryClient.invalidateQueries({ queryKey: ["admin", "inventory_transactions"] });
      })();

      return {
        ...instantOrderData,
        pricing_currency: "USD",
        payment_currency: txCurrency,
        payment_exchange_rate: Number(txRate),
        payment_amount: Number(paymentAmount),
        discount: finalDiscount,
        service_fee: finalServiceFee,
        delivery_fee: finalDeliveryFee,
        tax_rate: taxRatePercent,
      } as unknown as CompletedOrder;
    },
    onSuccess: (order) => {
      const completedOrderId = (order as CompletedOrder & { id?: string })?.id || null;
      tableOrdersStore.completeCashierOrder({
        orderId: activeTableOrderId || completedOrderId,
        kitchenOrderId: activeTableKitchenOrderId || completedOrderId,
        tableId: selectedTable || null,
        tableNumber: activeTableNumber,
        keepInKitchen: !activeTableOrderKitchenCompleted,
      });
      setActiveTableOrderSentToKitchen(false);
      setActiveTableOrderKitchenCompleted(false);
      setActiveTableKitchenOrderId(null);
      setActiveTableOrderId(null);
      setActiveTableNumber(null);
      setLockedOrderCurrency(null);
      setLockedOrderRate(null);
      setInvoice(order);
      setCart([]);
      setSelectedTable("");
      setOrderNotes("");
      setAuthNumber("");
      setMobileNumber("");
      setCheckoutOpen(false);
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      queryClient.invalidateQueries({ queryKey: ["captain-self-orders"] });
      queryClient.invalidateQueries({ queryKey: ["tables"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "tables"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "stats"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "reports", "orders"] });
    },
  });

  const handleResetSalesAndPendingOrders = async () => {
    try {
      // 1. Permanently clear all pending/local orders, offline queue, held orders, and sync watermark across all devices
      await tableOrdersStore.clearAllPendingOrders({ includeCompletedLocalPosOrders: true });

      // 2. Also delete any remaining historical orders in Supabase `orders` table (update-before-delete safe)
      await supabase
        .from("orders")
        .update({ status: "cancelled", notes: "[CANCELLED_BY_CAPTAIN] [CASHIER_PAID]" })
        .in("status", ["pending", "preparing", "in_kitchen", "ready"]);
      const { error } = await supabase
        .from("orders")
        .delete()
        .neq("id", "00000000-0000-0000-0000-000000000000");
      if (error) console.warn("Supabase orders delete warning:", error);

      // 3. Clear sales counters & held orders in localStorage
      localStorage.removeItem("restocash_sales_v1");
      localStorage.removeItem("pos_sales_counter");
      localStorage.removeItem("completed_orders_v1");
      localStorage.removeItem("daily_sales_v1");
      localStorage.removeItem("pos_held_orders");
      localStorage.removeItem("pending_cashier_order");

      toast({
        title: "تم تصفير المبيعات وحذف كافة الطلبات المعلقة نهائياً 🧹",
        description: "تم مسح جميع الطلبات والعمليات المعلقة من النظام وقاعدة البيانات ومزامنة المسح مع كل الأجهزة.",
      });

      setCart([]);
      setSelectedTable("");

      queryClient.invalidateQueries({ queryKey: ["orders"] });
      queryClient.invalidateQueries({ queryKey: ["tables"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "stats"] });
    } catch (err: any) {
      toast({
        title: "خطأ",
        description: err.message || "حدث خطأ أثناء التصفير",
        variant: "destructive",
      });
    }
  };

  const exportOrdersToExcel = async () => {
    const { data, error } = await supabase
      .from("orders")
      .select("order_number,subtotal,tax,total,payment_method,order_type,status,items,created_at")
      .order("created_at", { ascending: false });
    if (error) {
      alert("تعذر تحميل الطلبات: " + error.message);
      return;
    }
    const orders = (data ?? []) as CompletedOrder[];
    if (orders.length === 0) {
      alert("لا توجد طلبات لتصديرها");
      return;
    }
    const payLabelMap: Record<PaymentMethod, string> = {
      cash: "نقدي",
      card: "بطاقة",
      wallet: "محفظة",
    };
    const typeLabelMap: Record<OrderType, string> = {
      dine_in: "داخل المطعم",
      takeaway: "Takeaway",
      delivery: "توصيل",
    };
    const parseItems = (raw: any): any[] => {
      if (Array.isArray(raw)) return raw;
      if (typeof raw === "string") {
        try {
          const parsed = JSON.parse(raw);
          return Array.isArray(parsed) ? parsed : [];
        } catch {
          return [];
        }
      }
      return [];
    };

    const summary = orders.map((o) => {
      const itemsList = parseItems(o.items);
      return {
        "رقم الطلب": o.order_number,
        التاريخ: new Date(o.created_at).toLocaleString("ar-EG"),
        "نوع الطلب": typeLabelMap[o.order_type],
        "عدد الأصناف": itemsList.reduce((a, it) => a + (it.quantity || 1), 0),
        "المجموع الفرعي": Number(o.subtotal),
        الضريبة: Number(o.tax),
        الإجمالي: Number(o.total),
        "طريقة الدفع": payLabelMap[o.payment_method],
        الحالة: o.status,
      };
    });
    const details = orders.flatMap((o) => {
      const itemsList = parseItems(o.items);
      return itemsList.map((it) => ({
        "رقم الطلب": o.order_number,
        التاريخ: new Date(o.created_at).toLocaleString("ar-EG"),
        الصنف: it.name_ar || it.name || "صنف",
        السعر: Number(it.price || 0),
        الكمية: it.quantity || 1,
        الإجمالي: Number(it.price || 0) * (it.quantity || 1),
      }));
    });
    const totals = {
      "إجمالي الطلبات": orders.length,
      "إجمالي المبيعات": orders.reduce((a, o) => a + Number(o.total), 0),
      "إجمالي الضريبة": orders.reduce((a, o) => a + Number(o.tax), 0),
      نقدي: orders
        .filter((o) => o.payment_method === "cash")
        .reduce((a, o) => a + Number(o.total), 0),
      بطاقة: orders
        .filter((o) => o.payment_method === "card")
        .reduce((a, o) => a + Number(o.total), 0),
      محفظة: orders
        .filter((o) => o.payment_method === "wallet")
        .reduce((a, o) => a + Number(o.total), 0),
    };
    const wb = XLSX.utils.book_new();
    const wsSummary = XLSX.utils.json_to_sheet(summary);
    wsSummary["!views"] = [{ RTL: true }];
    XLSX.utils.book_append_sheet(wb, wsSummary, "الطلبات");
    const wsDetails = XLSX.utils.json_to_sheet(details);
    wsDetails["!views"] = [{ RTL: true }];
    XLSX.utils.book_append_sheet(wb, wsDetails, "تفاصيل الأصناف");
    const wsTotals = XLSX.utils.json_to_sheet([totals]);
    wsTotals["!views"] = [{ RTL: true }];
    XLSX.utils.book_append_sheet(wb, wsTotals, "الملخص");
    const stamp = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `restocash-orders-${stamp}.xlsx`);
  };

  const allTables = tablesQuery.data ?? [];

  if (!user) return null;

  return (
    <div
      className="h-screen overflow-hidden flex flex-col bg-background text-foreground animate-fade-in"
      dir={lang === "ar" ? "rtl" : "ltr"}
    >
      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        {/* 1. Permanent Fixed Main Top Bar */}
        <AppMainNavbar user={user} />

        {/* 2. Contextual Breadcrumb Bar */}
        <AppBreadcrumbBar />

        {/* 3. Secondary Blue Operational Navigation & Cart Toolbar */}
        <div
          data-testid="restaurant-pos-secondary-toolbar"
          className="px-3 sm:px-6 lg:px-8 py-2.5 bg-slate-900 border-b border-slate-800 shadow-md flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 text-white shrink-0 z-20 w-full max-w-full"
        >
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 w-full sm:w-auto max-w-2xl flex-wrap">
            <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[180px]">
              <Search
                className={`absolute ${lang === "ar" ? "right-3.5" : "left-3.5"} top-1/2 -translate-y-1/2 text-emerald-400 pointer-events-none`}
                size={16}
              />
              <input
                type="text"
                placeholder={t.search}
                className={`w-full bg-slate-800/90 border border-slate-700 rounded-xl h-9 ${lang === "ar" ? "pr-10 pl-8" : "pl-10 pr-8"} text-xs sm:text-sm font-semibold text-white placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 focus:bg-slate-800 transition`}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className={`absolute ${lang === "ar" ? "left-2.5" : "right-2.5"} top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-1 cursor-pointer`}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {/* Active Shift / Preview Mode Indicator Badge */}
            {activeRestaurantShift ? (
              <div className="flex items-center gap-2 bg-emerald-950/90 border border-emerald-700/80 text-emerald-200 px-3 py-1.5 rounded-xl text-xs font-bold max-w-full">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                <span className="truncate">{activeRestaurantShift.shift_number}</span>
                <span className="text-slate-400">•</span>
                <span className="flex items-center gap-1 truncate">
                  <UserCheck size={13} className="text-emerald-400 shrink-0" />
                  <span className="truncate">{activeRestaurantShift.cashier_name}</span>
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2 bg-amber-950/90 border border-amber-700/80 text-amber-200 px-3 py-1.5 rounded-xl text-xs font-bold">
                <Eye size={14} className="text-amber-400 shrink-0" />
                <span>
                  {lang === "ar"
                    ? "وضع المعاينة (الوردية مغلقة)"
                    : "Preview Mode (Shift Closed)"}
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap w-full lg:w-auto justify-start lg:justify-end">
            {activeRestaurantShift ? (
              <>
                <button
                  type="button"
                  onClick={() => setIsShiftLauncherOpen(true)}
                  className="inline-flex items-center gap-1.5 bg-teal-950/90 hover:bg-teal-900 border border-teal-700/80 rounded-xl px-3 h-9 transition text-xs font-bold text-teal-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play size={13} className="text-teal-400 shrink-0" />
                  <span>
                    {isCashier
                      ? lang === "ar"
                        ? "بيانات الوردية النشطة"
                        : "Active Shift"
                      : lang === "ar"
                        ? "تبديل / إدارة الوردية"
                        : "Manage Shift"}
                  </span>
                </button>
                {canCloseShifts && (
                  <button
                    type="button"
                    onClick={() => setClosingShift(activeRestaurantShift)}
                    className="inline-flex items-center gap-1.5 bg-rose-950/90 hover:bg-rose-900 border border-rose-700/80 rounded-xl px-3 h-9 transition text-xs font-bold text-rose-200 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Lock size={13} className="text-rose-400 shrink-0" />
                    <span>{lang === "ar" ? "إغلاق الوردية" : "Close Shift"}</span>
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={() => setIsShiftLauncherOpen(true)}
                className="inline-flex items-center gap-1.5 bg-emerald-950/90 hover:bg-emerald-900 border border-emerald-700/80 text-emerald-200 rounded-xl px-3.5 h-9 transition text-xs font-black whitespace-nowrap shrink-0 shadow-xs cursor-pointer"
              >
                <Plus size={14} className="text-emerald-400 shrink-0" />
                <span>
                  {openRestaurantShifts.length > 0
                    ? isCashier
                      ? lang === "ar"
                        ? "الدخول للوردية النشطة"
                        : "Enter Active Shift"
                      : `دخول وردية مفتوحة (${openRestaurantShifts.length}) / فتح جديدة`
                    : lang === "ar"
                      ? "فتح وردية جديدة"
                      : "Open New Shift"}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsCashierTreasuryModalOpen(true)}
              className="inline-flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-xl px-3 h-9 transition text-xs font-bold text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Wallet size={14} className="text-emerald-400 shrink-0" />
              <span>{lang === "ar" ? "خزينة الكاشير" : "Cashier Treasury"}</span>
            </button>

            <AlertDialog>
              <AlertDialogTrigger asChild>
                <button
                  type="button"
                  className="bg-rose-950/90 hover:bg-rose-900 text-rose-200 border border-rose-700/80 text-xs font-bold px-3 h-9 rounded-xl transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  title={
                    lang === "ar" ? "تصفير عداد المبيعات وحذف الطلبات المعلقة" : "Reset Sales"
                  }
                >
                  <Trash2 size={13} className="text-rose-400 shrink-0" />
                  <span>{lang === "ar" ? "تصفير المبيعات" : "Reset Sales"}</span>
                </button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle className="text-right">
                    {lang === "ar" ? "تأكيد تصفير المبيعات والطلبات" : "Confirm Sales Reset"}
                  </AlertDialogTitle>
                  <AlertDialogDescription className="text-right">
                    {lang === "ar"
                      ? "هل أنت متأكد من رغبتك في تصفير عداد المبيعات وحذف كافة الطلبات المعلقة في الكاشير والفرن نهائياً؟ (سيتم حذفها بالكامل من النظام ولن يمكن استرجاعها)."
                      : "Are you sure you want to reset sales counters and delete all pending cashier and oven orders permanently?"}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter className="flex-row-reverse sm:justify-start">
                  <AlertDialogCancel>{lang === "ar" ? "تراجع" : "Cancel"}</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={handleResetSalesAndPendingOrders}
                    className="bg-rose-600 hover:bg-rose-700 text-white mr-2 font-bold"
                  >
                    {lang === "ar" ? "نعم، قم بالحذف والتصفير" : "Yes, Reset & Delete"}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>

            {/* Integrated High-Contrast Shopping Cart Button */}
            <button
              type="button"
              data-testid="restaurant-pos-cart-button"
              onClick={() => setIsMobileCartOpen(true)}
              className="relative inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-black text-xs px-3.5 h-9 rounded-xl border border-emerald-400/50 shadow-md transition-all cursor-pointer whitespace-nowrap shrink-0"
              title={lang === "ar" ? "فتح سلة الطلبات" : "Open Cart"}
            >
              <ShoppingCart size={17} className="text-white shrink-0" />
              <span>{lang === "ar" ? "سلة الطلبات" : "Cart"}</span>
              {itemCount > 0 && (
                <span
                  data-testid="restaurant-pos-cart-badge"
                  className="bg-rose-600 text-white text-[11px] font-black min-w-[22px] h-[22px] rounded-full flex items-center justify-center px-1.5 border-2 border-white shadow-sm tabular-nums"
                >
                  {itemCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Pending Table Orders Notification Bar */}
        {pendingCashierOrders.length > 0 && (
          <div className="px-3 sm:px-6 lg:px-8 py-3 bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 text-white shadow-md animate-in slide-in-from-top-2 border-b border-orange-600/30">
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-white/20 backdrop-blur flex items-center justify-center font-black shrink-0">
                  <Bell size={20} className="animate-bounce" />
                </div>
                <div>
                  <h3 className="font-black text-sm flex items-center gap-2">
                    <span>
                      {lang === "ar"
                        ? `تنبيه: يوجد (${pendingCashierOrders.length}) طلبات جديدة قادمة من الكابتن!`
                        : `Alert: (${pendingCashierOrders.length}) new order(s) sent from Captain tables!`}
                    </span>
                  </h3>
                  <p className="text-xs text-amber-100 mt-0.5">
                    {lang === "ar"
                      ? "اضغط على 'دفع الأوردر' لنقل الطلب تلقائياً لسلة الكاشير وإتمام عملية التسديد."
                      : "Click 'Pay Order' to transfer order into cashier cart for payment."}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2.5 flex-wrap">
                {pendingCashierOrders.map((pOrder) => (
                  <div
                    key={pOrder.id}
                    className="bg-white/20 backdrop-blur border border-white/30 rounded-2xl px-4 py-2 flex items-center gap-3 text-xs font-bold shadow-sm"
                  >
                    <div className="flex flex-col">
                      <span className="font-black text-white text-sm flex items-center gap-1.5">
                        <span>
                          {lang === "ar"
                            ? `طاولة #${pOrder.table_number}`
                            : `Table #${pOrder.table_number}`}
                        </span>
                        {pOrder.sentToKitchen && (
                          <span className="text-[10px] bg-amber-950/70 text-amber-200 px-1.5 py-0.5 rounded-md font-black border border-amber-400/40">
                            👨‍🍳 مرسل للمطبخ
                          </span>
                        )}
                      </span>
                      <span className="text-[11px] text-amber-100">
                        {pOrder.items.length} {lang === "ar" ? "أصناف" : "items"} •{" "}
                        {(() => {
                          const snap = resolveOrderCurrencySnapshot(pOrder, currency, exchangeRates);
                          return `${formatOrderAmount(pOrder.total, snap.paymentCurrency, snap.paymentExchangeRate, lang)}${snap.paymentCurrency !== "USD" ? ` (${snap.paymentCurrency} • ${snap.paymentExchangeRate})` : ""}`;
                        })()}
                      </span>
                    </div>

                    <button
                      onClick={() => handleLoadTableOrderToCart(pOrder)}
                      className="bg-white hover:bg-amber-50 text-orange-600 font-black text-xs px-3.5 py-1.5 rounded-xl shadow transition active:scale-95 flex items-center gap-1.5 cursor-pointer"
                    >
                      <ShoppingCart size={14} />
                      <span>{lang === "ar" ? "دفع الأوردر" : "Pay Order"}</span>
                    </button>

                    <button
                      onClick={() => removeOrder(pOrder.id)}
                      className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10 transition cursor-pointer"
                      title={lang === "ar" ? "تجاهل التنبيه" : "Dismiss"}
                    >
                      <X size={16} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        <div className="px-3 sm:px-6 lg:px-8 py-2.5 sm:py-3.5 border-b border-border bg-card shrink-0">
          <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
            <CategoryPill
              label={t.all}
              active={activeCategory === "all"}
              onClick={() => setActiveCategory("all")}
            />
            {(categoriesQuery.data ?? []).map((c) => (
              <CategoryPill
                key={c.id}
                label={c.name_ar}
                active={activeCategory === c.id}
                onClick={() => setActiveCategory(c.id)}
              />
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 sm:p-6 lg:p-8 pb-24 lg:pb-8">
          {itemsQuery.isLoading ? (
            <div className="flex items-center justify-center h-64 text-muted-foreground">
              <Loader2 className="animate-spin" />
            </div>
          ) : (itemsQuery.data ?? []).length === 0 ? (
            <div className="max-w-2xl mx-auto text-center py-16 px-6 bg-card border border-border rounded-3xl shadow-sm space-y-6">
              <div className="w-20 h-20 mx-auto rounded-full bg-primary/10 flex items-center justify-center text-primary">
                <UtensilsCrossed size={36} />
              </div>
              <div className="space-y-2">
                <div className="flex justify-center mb-4">
                  <RestocashLogo size={40} />
                </div>
                <h3 className="text-2xl font-black">مرحباً بك في نظام نقاط البيع</h3>
                <p className="text-muted-foreground text-sm max-w-md mx-auto">
                  المنيو فارغ حالياً. للبدء في استخدام نظام الكاشير ونقاط البيع، يرجى التوجه إلى
                  لوحة الإدارة لإضافة فئات وأصناف جديدة للمنيو.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
                <Link
                  to="/admin"
                  className="w-full sm:w-auto px-6 py-3 bg-primary text-primary-foreground font-bold rounded-2xl shadow hover:opacity-95 transition"
                >
                  الذهاب للوحة الإدارة ⚙️
                </Link>
                <Link
                  to="/login"
                  className="w-full sm:w-auto px-6 py-3 bg-muted text-muted-foreground font-semibold rounded-2xl hover:bg-muted/80 transition"
                >
                  تسجيل الدخول / الحسابات 👤
                </Link>
              </div>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="text-center text-muted-foreground py-20">{t.no_items}</div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4 lg:gap-5">
              {filteredItems.map((item) => {
                const itemTotalQty = cart
                  .filter((c) => c.item.id === item.id)
                  .reduce((sum, c) => sum + c.quantity, 0);
                const isSelectedCard = selectedCardItemId === item.id;
                return (
                  <div
                    key={item.id}
                    data-testid={`pos-item-card-${item.id}`}
                    onClick={() => {
                      setSelectedCardItemId(item.id);
                      setEditingCartLine(null);
                      setCustomizingItem(item);
                    }}
                    className={`group bg-card rounded-2xl sm:rounded-3xl overflow-hidden border transition-all flex flex-col justify-between select-none cursor-pointer ${
                      lang === "ar" ? "text-right" : "text-left"
                    } ${
                      itemTotalQty > 0
                        ? "border-primary ring-2 ring-primary/30 shadow-md"
                        : isSelectedCard
                          ? "border-amber-500 ring-2 ring-amber-400/35 shadow-md"
                          : "border-border hover:border-primary/40"
                    }`}
                    style={{ boxShadow: "var(--shadow-card)" }}
                  >
                    <div className="relative aspect-[4/3] overflow-hidden bg-muted">
                      {item.image_url ? (
                        <img
                          src={item.image_url}
                          alt={item.name_ar}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 pointer-events-none"
                          loading="lazy"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-primary/60">
                          <ChefDishIcon size={34} />
                        </div>
                      )}
                      <div className="absolute top-2.5 left-2.5 bg-primary text-primary-foreground text-[11px] sm:text-xs font-bold px-2.5 py-1 rounded-full shadow">
                        {formatPrice(item.price)}
                      </div>
                      {(itemTotalQty > 0 || isSelectedCard) && (
                        <div
                          className={`absolute bottom-2.5 right-2.5 flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-black shadow-md ${
                            itemTotalQty > 0
                              ? "bg-emerald-600 text-white"
                              : "bg-amber-500 text-slate-950"
                          }`}
                        >
                          <ChefDishIcon size={14} />
                          <span>
                            {itemTotalQty > 0 ? `${itemTotalQty} في الطلب` : "محدد"}
                          </span>
                        </div>
                      )}
                      {item.badge && (
                        <div className="absolute top-0 right-0 bg-slate-900/90 backdrop-blur-md text-white text-[11px] font-black px-3 py-1 rounded-bl-2xl shadow-md z-10">
                          {item.badge}
                        </div>
                      )}
                    </div>
                    <div className="p-3 sm:p-4 flex flex-col gap-2.5 flex-1 justify-between">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="font-bold text-xs sm:text-sm text-card-foreground line-clamp-2 leading-snug">
                          {item.name_ar}
                        </h4>
                        <span className="shrink-0 rounded-lg bg-primary/10 p-1.5 text-primary">
                          <ChefDishIcon size={16} />
                        </span>
                      </div>
                      <button
                        type="button"
                        data-testid={`pos-add-button-${item.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedCardItemId(item.id);
                          setEditingCartLine(null);
                          setCustomizingItem(item);
                        }}
                        className="mt-1 w-full py-2.5 px-3 rounded-xl bg-primary hover:bg-primary/90 active:scale-[0.97] text-primary-foreground font-black text-xs sm:text-sm flex items-center justify-center gap-2 shadow-sm hover:shadow transition-all cursor-pointer"
                      >
                        <Plus size={18} strokeWidth={3} />
                        <ChefDishIcon size={17} />
                        <span>{t.add_to_order}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <MenuExportModal isOpen={isMenuExportOpen} onClose={() => setIsMenuExportOpen(false)} />

      <RestaurantShiftLauncherModal
        isOpen={isShiftLauncherOpen}
        onClose={() => setIsShiftLauncherOpen(false)}
        onPreviewPOS={() => setIsShiftLauncherOpen(false)}
        onRequestCloseShift={
          canCloseShifts
            ? (shift) => {
                setIsShiftLauncherOpen(false);
                setClosingShift(shift);
              }
            : undefined
        }
      />

      {closingShift && canCloseShifts && (
        <RestaurantShiftClosingReportModal
          isOpen={!!closingShift}
          onClose={() => setClosingShift(null)}
          shift={closingShift}
          onReportCompleted={() => {
            setClosingShift(null);
          }}
        />
      )}

      {checkoutOpen && (
        <Modal onClose={() => setCheckoutOpen(false)} maxWidth="max-w-3xl">
          <div className="p-4 sm:p-5">
            <div className="flex items-center justify-between mb-3 pb-2.5 border-b border-border/60">
              <h3 className="text-base font-black">
                {lang === "ar" ? "تفاصيل إتمام الطلب" : "Checkout Details"}
              </h3>
              <button
                onClick={() => setCheckoutOpen(false)}
                className="w-8 h-8 rounded-full hover:bg-muted flex items-center justify-center"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Right Column: Order Type, Table, Payment Method, Currency & Exchange Rate */}
              <div className="space-y-3">
                {/* Order Type */}
                <div>
                  <Label className="text-xs font-bold block mb-1">{t.order_type}</Label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {orderTypeOptions.map((ot) => {
                      const Icon = ot.icon;
                      const label =
                        ot.key === "dine_in"
                          ? t.dine_in
                          : ot.key === "takeaway"
                            ? t.takeaway
                            : t.delivery;
                      return (
                        <button
                          key={ot.key}
                          onClick={() => setOrderType(ot.key)}
                          className={`flex items-center justify-center gap-1.5 py-2 rounded-xl border text-xs font-bold transition ${
                            orderType === ot.key
                              ? "border-primary bg-primary/10 text-primary"
                              : "border-border hover:border-primary/40"
                          }`}
                        >
                          <Icon size={14} />
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Table Selection */}
                {orderType === "dine_in" && (
                  <div>
                    <Label className="text-xs font-bold">{t.table}</Label>
                    <select
                      className="w-full mt-1 h-9 rounded-xl border border-input bg-background px-2.5 text-xs font-bold focus:outline-none focus:border-primary cursor-pointer"
                      value={selectedTable}
                      onChange={(e) => setSelectedTable(e.target.value)}
                    >
                      <option value="">{t.choose_table}</option>
                      {allTables.map((tItem) => (
                        <option key={tItem.id} value={tItem.id}>
                          {tItem.name ||
                            (lang === "ar" ? `طاولة ${tItem.number}` : `Table ${tItem.number}`)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Payment Method */}
                <div>
                  <Label className="text-xs font-bold block mb-1">{t.payment_method}</Label>
                  <div className="grid grid-cols-3 gap-2">
                    <PayOption
                      icon={<Banknote size={18} />}
                      label={t.cash}
                      active={payment === "cash"}
                      onClick={() => setPayment("cash")}
                    />
                    <PayOption
                      icon={<CreditCard size={18} />}
                      label={t.card}
                      active={payment === "card"}
                      onClick={() => setPayment("card")}
                    />
                    <PayOption
                      icon={<Smartphone size={18} />}
                      label={t.wallet}
                      active={payment === "wallet"}
                      onClick={() => setPayment("wallet")}
                    />
                  </div>
                </div>

                {payment === "card" && (
                  <div>
                    <Label className="text-xs font-bold block mb-1">AUTH#</Label>
                    <input
                      type="text"
                      value={authNumber}
                      onChange={(e) => setAuthNumber(e.target.value)}
                      placeholder="Enter AUTH Number"
                      className="w-full h-8 rounded-xl border border-input bg-background px-2.5 text-xs focus:outline-none focus:border-primary"
                    />
                  </div>
                )}

                {payment === "wallet" && (
                  <div>
                    <Label className="text-xs font-bold block mb-1">رقم الموبايل</Label>
                    <input
                      type="text"
                      value={mobileNumber}
                      onChange={(e) => setMobileNumber(e.target.value)}
                      placeholder="Enter Mobile Number"
                      className="w-full h-8 rounded-xl border border-input bg-background px-2.5 text-xs focus:outline-none focus:border-primary"
                    />
                  </div>
                )}

                {/* Currency & Exchange Rate (المعامل) */}
                <div className="p-2.5 rounded-xl bg-primary/5 border border-primary/20 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-xs font-bold flex items-center gap-1.5">
                      <span>{lang === "ar" ? "عملة الدفع للطلب" : "Payment Currency"}</span>
                    </Label>
                    <div
                      className="inline-flex items-center gap-1 rounded-xl bg-background p-0.5 border border-border"
                      data-testid="restaurant-checkout-currency-switcher"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setCheckoutCurrencyOverride("USD");
                          setLockedOrderCurrency(null);
                          setLockedOrderRate(null);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-xs font-black transition cursor-pointer ${
                          effectiveCurrency === "USD"
                            ? "bg-primary text-primary-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        دولار (USD $)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCheckoutCurrencyOverride("SSP");
                          setLockedOrderCurrency(null);
                          setLockedOrderRate(null);
                          setCheckoutExchangeRate(shiftSspRate);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-xs font-black transition cursor-pointer ${
                          effectiveCurrency === "SSP"
                            ? "bg-primary text-primary-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        سوداني (SSP)
                      </button>
                    </div>
                  </div>

                  {effectiveCurrency !== "USD" && (
                    <div className="space-y-1.5 pt-1.5 border-t border-primary/15">
                      <div className="flex items-center justify-between gap-2">
                        <Label className="text-[11px] font-bold flex items-center gap-1">
                          {!canEditExchangeRate && <Lock size={11} className="text-amber-600" />}
                          <span>
                            {lang === "ar"
                              ? `معامل الوردية ($1 = ${shiftSspRate} ${effectiveCurrency}):`
                              : `Shift Rate ($1 = ${shiftSspRate} ${effectiveCurrency}):`}
                          </span>
                        </Label>
                        <div className="flex items-center gap-1">
                          <input
                            data-testid="restaurant-checkout-exchange-rate-input"
                            type="number"
                            step="any"
                            min="0.0001"
                            value={effectiveCheckoutRate}
                            readOnly={!canEditExchangeRate}
                            disabled={!canEditExchangeRate}
                            onChange={(e) => {
                              if (!canEditExchangeRate) return;
                              setCheckoutExchangeRate(parseFloat(e.target.value) || 0);
                            }}
                            className={`w-24 h-8 rounded-lg border border-input px-2 text-xs font-mono font-bold text-center focus:outline-none focus:border-primary ${
                              !canEditExchangeRate
                                ? "bg-muted text-muted-foreground cursor-not-allowed"
                                : "bg-background"
                            }`}
                          />
                          <span className="text-[11px] font-bold text-muted-foreground">
                            {effectiveCurrency}
                          </span>
                        </div>
                      </div>

                      {!canEditExchangeRate ? (
                        <div className="text-[10px] font-bold text-muted-foreground flex items-center gap-1">
                          <Lock size={10} className="text-amber-600 shrink-0" />
                          <span>
                            تم تثبيت المعامل من بداية الوردية — تعديل المعامل من صلاحيات المدير فقط
                          </span>
                        </div>
                      ) : (
                        <div className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                          صلاحية المدير: يمكنك تعديل المعامل لهذا الطلب فقط
                        </div>
                      )}

                      {isCheckoutRateWarning && (
                        <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-400 text-[11px] font-bold flex items-start gap-1.5">
                          <AlertCircle size={13} className="shrink-0 mt-0.5" />
                          <span>
                            تنبيه: المعامل الجديد ({effectiveCheckoutRate}) يتخطى 10% من معامل
                            الوردية ({mainCurrencyRate})
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

              </div>

              {/* Left Column: Notes, Discounts/Taxes/Service, Totals & Confirm Button */}
              <div className="flex flex-col justify-between space-y-3">
                <div className="space-y-2.5">
                  {/* Special Notes Section */}
                  <div>
                    <Label className="text-xs font-bold">{t.order_notes}</Label>
                    <input
                      type="text"
                      className="w-full mt-1 h-8 rounded-xl border border-input bg-background px-2.5 text-xs focus:outline-none focus:border-primary"
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                      placeholder={t.notes_placeholder}
                    />
                  </div>

                  {/* Discount, Tax & Service Charges Section */}
                  <div className="space-y-2 p-2.5 rounded-xl bg-muted/40 border border-border/70">
                    {/* Discount Controls */}
                    <div className="flex items-center justify-between gap-2">
                      <Label className="text-xs font-bold shrink-0">
                        {lang === "ar" ? "الخصم المباشر:" : "Discount:"}
                      </Label>
                      <div className="flex items-center gap-1.5 flex-1 justify-end">
                        <div className="flex rounded-lg border border-input p-0.5 bg-background text-[11px] font-bold">
                          <button
                            type="button"
                            onClick={() => setDiscountType("percent")}
                            className={`px-2 py-0.5 rounded-md transition ${discountType === "percent" ? "bg-primary text-primary-foreground shadow-xs" : "text-muted-foreground"}`}
                          >
                            %
                          </button>
                          <button
                            type="button"
                            onClick={() => setDiscountType("fixed")}
                            className={`px-2 py-0.5 rounded-md transition ${discountType === "fixed" ? "bg-primary text-primary-foreground shadow-xs" : "text-muted-foreground"}`}
                          >
                            {effectiveCurrency}
                          </button>
                        </div>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={discountValue}
                          onChange={(e) =>
                            setDiscountValue(Math.max(0, parseFloat(e.target.value) || 0))
                          }
                          className="w-16 h-7 rounded-lg border border-input bg-background px-1.5 text-xs font-mono font-bold text-center"
                          placeholder="0"
                        />
                      </div>
                    </div>

                    {/* Dine-in Service Charge Control */}
                    {orderType === "dine_in" && (
                      <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-1.5">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            id="enable-dinein-service"
                            checked={enableDineInService}
                            onChange={(e) => handleEnableDineInServiceChange(e.target.checked)}
                            className="rounded border-input text-primary focus:ring-primary w-3.5 h-3.5"
                          />
                          <Label
                            htmlFor="enable-dinein-service"
                            className="text-xs font-bold cursor-pointer"
                          >
                            {lang === "ar" ? "خدمة الصالة (%):" : "Dine-in Service (%):"}
                          </Label>
                        </div>
                        {enableDineInService && (
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="0.5"
                            value={dineInServiceRate}
                            onChange={(e) =>
                              handleDineInServiceRateChange(parseFloat(e.target.value) || 0)
                            }
                            className="w-16 h-7 rounded-lg border border-input bg-background px-1.5 text-xs font-mono font-bold text-center"
                            placeholder="12"
                          />
                        )}
                      </div>
                    )}

                    {/* Delivery Fee Control */}
                    {orderType === "delivery" && (
                      <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-1.5">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            id="enable-delivery-fee"
                            checked={enableDeliveryFee}
                            onChange={(e) => handleEnableDeliveryFeeChange(e.target.checked)}
                            className="rounded border-input text-primary focus:ring-primary w-3.5 h-3.5"
                          />
                          <Label
                            htmlFor="enable-delivery-fee"
                            className="text-xs font-bold cursor-pointer"
                          >
                            {lang === "ar"
                              ? `رسوم التوصيل (${effectiveCurrency}):`
                              : `Delivery Fee (${effectiveCurrency}):`}
                          </Label>
                        </div>
                        {enableDeliveryFee && (
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={deliveryFeeValue}
                            onChange={(e) =>
                              handleDeliveryFeeChange(parseFloat(e.target.value) || 0)
                            }
                            className="w-16 h-7 rounded-lg border border-input bg-background px-1.5 text-xs font-mono font-bold text-center"
                            placeholder="20"
                          />
                        )}
                      </div>
                    )}

                    {/* Tax Rate Info */}
                    <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-1.5 text-[11px] text-muted-foreground">
                      <span>{lang === "ar" ? "ضريبة القيمة المضافة:" : "VAT Rate:"}</span>
                      <span className="font-mono font-bold text-foreground">
                        {enableTax ? `${taxRatePercent}%` : lang === "ar" ? "معطلة" : "Disabled"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="rounded-xl bg-muted p-3 space-y-1.5 font-mono text-xs">
                    <Row label={t.subtotal} value={formatCheckoutPrice(subTotal)} />
                    {discountAmount > 0 && (
                      <div className="flex justify-between text-xs font-bold text-emerald-600">
                        <span>
                          {lang === "ar" ? "الخصم" : "Discount"} (
                          {discountType === "percent" ? `${discountValue}%` : effectiveCurrency}):
                        </span>
                        <span>-{formatCheckoutPrice(discountAmount)}</span>
                      </div>
                    )}
                    {dineInServiceAmount > 0 && (
                      <Row
                        label={
                          lang === "ar"
                            ? `خدمة الصالة (${dineInServiceRate}%)`
                            : `Dine-in Service (${dineInServiceRate}%)`
                        }
                        value={`+${formatCheckoutPrice(dineInServiceAmount)}`}
                      />
                    )}
                    {deliveryServiceAmount > 0 && (
                      <Row
                        label={lang === "ar" ? "خدمة التوصيل" : "Delivery Fee"}
                        value={`+${formatCheckoutPrice(deliveryServiceAmount)}`}
                      />
                    )}
                    {enableTax && (
                      <Row
                        label={`${t.tax} (${taxRatePercent}%)`}
                        value={formatCheckoutPrice(tax)}
                      />
                    )}
                    <div className="h-px border-t border-dashed border-border my-1" />
                    <div className="flex justify-between items-baseline font-sans">
                      <span className="font-bold text-xs">{t.total}</span>
                      <span className="text-lg font-black text-primary">
                        {formatCheckoutPrice(total)}
                      </span>
                    </div>
                  </div>

                  {placeOrder.isError && (
                    <p className="text-xs text-destructive">
                      {lang === "ar" ? "تعذر حفظ الطلب:" : "Could not place order:"}{" "}
                      {(placeOrder.error as Error).message}
                    </p>
                  )}
                  <button
                    disabled={
                      placeOrder.isPending ||
                      (orderType === "dine_in" && !selectedTable) ||
                      (payment === "card" && !authNumber) ||
                      (payment === "wallet" && !mobileNumber)
                    }
                    onClick={() => placeOrder.mutate()}
                    className="w-full py-3 rounded-xl text-primary-foreground font-bold text-sm disabled:opacity-60 flex items-center justify-center gap-2 shadow-lg cursor-pointer"
                    style={{
                      background: "var(--gradient-primary)",
                      boxShadow: "var(--shadow-elegant)",
                    }}
                  >
                    {placeOrder.isPending ? <Loader2 size={16} className="animate-spin" /> : null}
                    {t.confirm_order}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* Full Cart Slide-Over Drawer on the Left */}
      {isMobileCartOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex animate-in fade-in"
          onClick={() => setIsMobileCartOpen(false)}
        >
          <div
            dir={lang === "ar" ? "rtl" : "ltr"}
            className="w-full max-w-md bg-card h-full flex flex-col shadow-2xl animate-in slide-in-from-left duration-300 border-r border-border"
            style={{ marginLeft: 0, marginRight: "auto", boxShadow: "var(--shadow-elegant)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-5 border-b border-border flex items-center justify-between bg-card">
              <div className="flex items-center gap-2.5">
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center text-primary-foreground shadow"
                  style={{ background: "var(--gradient-primary)" }}
                >
                  <ShoppingCart size={20} />
                </div>
                <div>
                  <h2 className="font-black text-base leading-none">{t.cart}</h2>
                  <p className="text-xs text-muted-foreground mt-1">
                    {itemCount} {lang === "ar" ? "صنف" : "items"}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {cart.length > 0 && (
                  <button
                    onClick={() => {
                      setCart([]);
                      setLockedOrderCurrency(null);
                      setLockedOrderRate(null);
                    }}
                    className="text-xs text-destructive hover:underline px-2 py-1 font-bold"
                  >
                    {lang === "ar" ? "مسح الكل" : "Clear All"}
                  </button>
                )}
                <button
                  onClick={() => setIsMobileCartOpen(false)}
                  className="w-9 h-9 rounded-full bg-muted hover:bg-muted/80 flex items-center justify-center text-foreground transition cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-2">
              {cart.length === 0 ? (
                <div className="text-center py-16 px-4">
                  <div className="w-16 h-16 mx-auto rounded-full bg-muted flex items-center justify-center text-muted-foreground mb-3">
                    <ShoppingCart size={26} />
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {t.empty_cart}
                    <br />
                    <span className="text-xs">
                      {lang === "ar" ? "اضغط على الأصناف لإضافتها" : "Click on items to add them"}
                    </span>
                  </p>
                </div>
              ) : (
                cart.map((c) => {
                  const unitPrice = getLineUnitPrice(c.item.price, c.selectedAdditions);
                  const hasCustom =
                    Boolean(c.notes?.trim()) ||
                    (Array.isArray(c.selectedOptions) && c.selectedOptions.length > 0) ||
                    (Array.isArray(c.selectedAdditions) && c.selectedAdditions.length > 0);
                  return (
                    <div
                      key={c.lineKey}
                      className="flex gap-3 p-3 rounded-2xl bg-muted/50 hover:bg-muted transition group"
                    >
                      {c.item.image_url && (
                        <img
                          src={c.item.image_url}
                          alt=""
                          className="w-14 h-14 rounded-xl object-cover shrink-0"
                          referrerPolicy="no-referrer"
                        />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <h5 className="font-bold text-sm line-clamp-1">{c.item.name_ar}</h5>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCartLine(c);
                                setCustomizingItem(c.item);
                              }}
                              className={`p-1 rounded-md transition cursor-pointer ${
                                hasCustom
                                  ? "bg-amber-100 text-amber-800 hover:bg-amber-200"
                                  : "text-muted-foreground hover:text-foreground hover:bg-muted"
                              }`}
                              title={lang === "ar" ? "تعديل الخيارات والإضافات" : "Customize options"}
                            >
                              <FileText size={14} />
                            </button>
                            <button
                              onClick={() => removeFromCart(c.lineKey)}
                              className="text-muted-foreground hover:text-destructive transition p-1"
                              title={lang === "ar" ? "حذف الصنف" : "Remove item"}
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </div>

                        {Array.isArray(c.selectedOptions) && c.selectedOptions.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {c.selectedOptions.map((opt: any, idx: number) => (
                              <span
                                key={idx}
                                className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-sky-50 border border-sky-200 text-sky-900 text-[10px] font-bold"
                              >
                                {typeof opt === "string"
                                  ? opt
                                  : lang === "ar"
                                    ? opt.label_ar
                                    : opt.label_en || opt.label_ar}
                              </span>
                            ))}
                          </div>
                        )}

                        {Array.isArray(c.selectedAdditions) && c.selectedAdditions.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {c.selectedAdditions.map((add: any, idx: number) => (
                              <span
                                key={idx}
                                className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-900 text-[10px] font-bold"
                              >
                                +{typeof add === "string" ? add : add.name_ar || add.name}
                              </span>
                            ))}
                          </div>
                        )}

                        {c.notes ? (
                          <div className="mt-1.5 flex items-center justify-between gap-1.5 bg-amber-50 border border-amber-200 text-amber-950 rounded-lg px-2 py-1 text-[11px] font-bold">
                            <div
                              className="flex-1 min-w-0 truncate cursor-pointer hover:underline flex items-center gap-1"
                              onClick={() => {
                                setEditingCartLine(c);
                                setCustomizingItem(c.item);
                              }}
                            >
                              <span className="text-amber-700 font-extrabold shrink-0">ملاحظة:</span>
                              <span className="truncate">{c.notes}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => updateItemNotes(c.lineKey, "")}
                              className="text-amber-700 hover:text-rose-600 p-0.5 rounded transition shrink-0"
                              title="حذف الملاحظة"
                            >
                              <X size={12} />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCartLine(c);
                              setCustomizingItem(c.item);
                            }}
                            className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-muted-foreground hover:text-primary transition cursor-pointer"
                          >
                            <Plus size={11} />
                            <span>
                              {lang === "ar"
                                ? "تخصيص الخيارات والملاحظة..."
                                : "Customize options & note..."}
                            </span>
                          </button>
                        )}

                        <div className="flex items-center justify-between mt-2">
                          <span className="text-sm font-black text-primary tabular-nums">
                            {formatCheckoutPrice(unitPrice * c.quantity)}
                          </span>
                          <div
                            className="flex items-center gap-1.5 bg-card rounded-lg border border-border p-0.5"
                            dir="ltr"
                          >
                            <button
                              onClick={() => updateQuantity(c.lineKey, -1)}
                              className="w-7 h-7 rounded-md hover:bg-muted flex items-center justify-center transition"
                            >
                              <Minus size={14} />
                            </button>
                            <span className="text-xs font-bold w-6 text-center tabular-nums">
                              {c.quantity}
                            </span>
                            <button
                              onClick={() => updateQuantity(c.lineKey, 1)}
                              className="w-7 h-7 rounded-md bg-primary text-primary-foreground hover:opacity-90 flex items-center justify-center transition"
                            >
                              <Plus size={14} />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="border-t border-border p-5 space-y-3 bg-card mt-auto pb-8">
              <div className="flex justify-between items-baseline">
                <span className="font-bold text-sm">
                  {lang === "ar" ? "مجموع الطلبات" : t.subtotal}
                </span>
                <span className="text-2xl font-black text-primary">
                  {formatCheckoutPrice(subTotal)}
                </span>
              </div>
              {activeRestaurantShift ? (
                <button
                  disabled={cart.length === 0}
                  onClick={() => {
                    setIsMobileCartOpen(false);
                    setCheckoutOpen(true);
                  }}
                  className="w-full py-4 rounded-2xl text-primary-foreground font-bold text-sm disabled:opacity-40 disabled:cursor-not-allowed hover:opacity-95 active:scale-[0.99] transition shadow cursor-pointer"
                  style={{
                    background: "var(--gradient-primary)",
                    boxShadow: "var(--shadow-elegant)",
                  }}
                >
                  {lang === "ar" ? "إتمام الطلب" : "Place Order"} • {formatCheckoutPrice(subTotal)}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileCartOpen(false);
                    setIsShiftLauncherOpen(true);
                  }}
                  className="w-full py-4 rounded-2xl bg-amber-600 hover:bg-amber-700 text-white font-black text-sm active:scale-[0.99] transition shadow flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Lock size={16} />
                  <span>
                    {lang === "ar"
                      ? "يجب فتح وردية أولاً (اضغط لفتح وردية)"
                      : "Open Shift Required"}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {invoice && (
        <Modal onClose={() => setInvoice(null)}>
          <InvoiceView invoice={invoice} onClose={() => setInvoice(null)} />
        </Modal>
      )}

      <ProductCustomizationModal
        item={(customizingItem || editingCartLine?.item || null) as any}
        categoryNameAr={
          (categoriesQuery.data ?? []).find(
            (cat) => cat.id === (customizingItem || editingCartLine?.item)?.category_id,
          )?.name_ar
        }
        isOpen={Boolean(customizingItem || editingCartLine)}
        lang={lang}
        formatPrice={formatPrice}
        initialQuantity={editingCartLine?.quantity || 1}
        initialOptions={editingCartLine?.selectedOptions || []}
        initialAdditions={editingCartLine?.selectedAdditions || []}
        initialNotes={editingCartLine?.notes || ""}
        confirmLabel={
          editingCartLine
            ? lang === "ar"
              ? "حفظ تعديل الصنف"
              : "Update Item"
            : lang === "ar"
              ? "إضافة للطلب"
              : "Add to Order"
        }
        onClose={() => {
          setCustomizingItem(null);
          setEditingCartLine(null);
        }}
        onConfirm={(selection) => {
          upsertCustomizedCartLine(selection, editingCartLine?.lineKey);
          setCustomizingItem(null);
          setEditingCartLine(null);
        }}
      />

      <RestaurantCashierTreasuryModal
        isOpen={isCashierTreasuryModalOpen}
        onClose={() => setIsCashierTreasuryModalOpen(false)}
        onOpenShiftClose={
          canCloseShifts && activeRestaurantShift
            ? () => setClosingShift(activeRestaurantShift)
            : undefined
        }
      />
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between text-sm text-muted-foreground">
      <span>{label}</span>
      <span className="font-semibold text-foreground">{value}</span>
    </div>
  );
}

function CategoryPill({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={
        "px-4 py-2 rounded-full text-sm font-bold whitespace-nowrap transition border " +
        (active
          ? "bg-primary text-primary-foreground border-primary shadow"
          : "bg-card text-foreground border-border hover:border-primary/40")
      }
    >
      {label}
    </button>
  );
}

function PayOption({
  icon,
  label,
  active,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={
        "flex flex-col items-center gap-2 py-4 rounded-2xl border-2 transition " +
        (active
          ? "border-primary bg-primary/5 text-primary"
          : "border-border bg-card text-muted-foreground hover:border-primary/40")
      }
    >
      {icon}
      <span className="text-sm font-bold">{label}</span>
    </button>
  );
}

function Modal({
  children,
  onClose,
  maxWidth = "max-w-md",
}: {
  children: React.ReactNode;
  onClose: () => void;
  maxWidth?: string;
}) {
  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in"
      onClick={onClose}
    >
      <div
        className={`bg-card rounded-3xl w-full ${maxWidth} max-h-[92vh] overflow-y-auto shadow-2xl`}
        style={{ boxShadow: "var(--shadow-elegant)" }}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}

function InvoiceView({ invoice, onClose }: { invoice: CompletedOrder; onClose: () => void }) {
  const { lang, currency: globalCurrency, exchangeRates } = useSettings();
  const { toast } = useToast();
  const t = translations[lang];
  const receiptSettings = getReceiptDesignSettings();
  const invoiceSnapshot = resolveOrderCurrencySnapshot(invoice, globalCurrency, exchangeRates);
  const currency = invoiceSnapshot.paymentCurrency;
  const invoiceRate = invoiceSnapshot.paymentExchangeRate;
  const formatInvoiceAmount = (usdAmount: number) =>
    formatOrderAmount(usdAmount, currency, invoiceRate, lang);

  const rawItems = invoice?.items;
  const itemsList: any[] = Array.isArray(rawItems)
    ? rawItems
    : typeof rawItems === "string"
      ? (() => {
          try {
            return JSON.parse(rawItems);
          } catch {
            return [];
          }
        })()
      : [];

  const payLabel: Record<PaymentMethod, string> = {
    cash: t.cash,
    card: t.card,
    wallet: t.wallet,
  };
  const typeLabel: Record<OrderType, string> = {
    dine_in: t.dine_in,
    takeaway: t.takeaway,
    delivery: t.delivery,
  };
  const statusLabel: Record<string, string> = {
    pending: t.status_pending,
    preparing: t.status_preparing,
    ready: t.status_ready,
    served: t.status_served,
    cancelled: t.status_cancelled,
  };

  const calculatedItemsSubtotal = itemsList.reduce(
    (sum, it) => sum + Number(it?.price || 0) * Number(it?.quantity || 0),
    0,
  );
  const displaySubtotal =
    Number(invoice.subtotal) > 0 ? Number(invoice.subtotal) : calculatedItemsSubtotal;
  const displayDiscount = Number(invoice.discount) || 0;
  const displayServiceFee = Number(invoice.service_fee) || 0;
  const displayDeliveryFee = Number(invoice.delivery_fee) || 0;
  const taxRateForDisplay = Number(invoice.tax_rate ?? receiptSettings.defaultTaxRate ?? 14);
  const displayTax =
    Number(invoice.tax) > 0
      ? Number(invoice.tax)
      : Number(((displaySubtotal * taxRateForDisplay) / 100).toFixed(2));
  const displayTotal =
    Number(invoice.total) > 0
      ? Number(invoice.total)
      : Math.max(
          0,
          displaySubtotal - displayDiscount + displayServiceFee + displayDeliveryFee + displayTax,
        );

  const toCurrencyAmt = (usdVal: number) => Number((Number(usdVal || 0) * invoiceRate).toFixed(2));

  const handlePrint = () => {
    const isConnected = printerService.isPrinterConnected();
    const totalInCurr =
      invoiceSnapshot.paymentAmount > 0 ? invoiceSnapshot.paymentAmount : toCurrencyAmt(displayTotal);
    const receiptData = {
      storeName: receiptSettings.storeName || t.title,
      storeSubtitle: receiptSettings.storeSubtitle || t.invoice_title,
      taxNumber: receiptSettings.taxNumber,
      orderNumber: invoice.order_number,
      orderType: typeLabel[invoice.order_type],
      paymentMethod: payLabel[invoice.payment_method],
      date: new Date(invoice.created_at).toLocaleString(lang === "ar" ? "ar-EG" : "en-US"),
      items: itemsList.map((it) => ({
        name: it.name_ar || it.name,
        quantity: it.quantity,
        price: toCurrencyAmt(it.price),
      })),
      subtotal: toCurrencyAmt(displaySubtotal),
      discount: displayDiscount ? toCurrencyAmt(displayDiscount) : undefined,
      serviceFee: displayServiceFee ? toCurrencyAmt(displayServiceFee) : undefined,
      deliveryFee: displayDeliveryFee ? toCurrencyAmt(displayDeliveryFee) : undefined,
      tax: toCurrencyAmt(displayTax),
      taxRate: invoice.tax_rate ?? receiptSettings.defaultTaxRate,
      total: totalInCurr,
      totalPaidInCurrency: totalInCurr,
      currency,
      exchangeRate: invoiceRate,
      thankYouMessage: receiptSettings.thankYouMessage,
      footerNotes: receiptSettings.footerNotesText,
    };

    if (isConnected) {
      toast({
        title: "طباعة مباشرة",
        description: "تم إرسال الإيصال مباشرة إلى الطابعة الحرارية المتصلة 🖨️",
      });
    } else {
      toast({
        title: "جاري إرسال أمر الطباعة",
        description: "جاري فتح نافذة طباعة الإيصال 🖨️",
      });
    }
    void printerService.printReceipt(receiptData);
  };

  return (
    <div className="p-8" id="invoice" dir={lang === "ar" ? "rtl" : "ltr"}>
      <div className="text-center mb-6">
        {receiptSettings.showLogo && (
          <div
            className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center text-white mb-3 font-bold"
            style={{ backgroundColor: receiptSettings.accentColor || "#10b981" }}
          >
            <UtensilsCrossed size={24} />
          </div>
        )}
        <h3 className="text-2xl font-black">{receiptSettings.storeName || t.title}</h3>
        <p className="text-xs text-muted-foreground mt-1">
          {receiptSettings.storeSubtitle || t.invoice_title}
        </p>
        {receiptSettings.showTaxNumber && (
          <p className="text-[11px] text-muted-foreground font-mono mt-0.5">
            الرقم الضريبي: {receiptSettings.taxNumber} | سجل تجاري:{" "}
            {receiptSettings.commercialRegister}
          </p>
        )}
      </div>

      <div className="border-y border-dashed border-border py-3 mb-4 flex justify-between text-sm">
        <div>
          <div className="text-muted-foreground text-xs">{t.invoice_order}</div>
          <div className="font-black text-lg text-primary">#{invoice.order_number}</div>
        </div>
        <div className={lang === "ar" ? "text-left" : "text-right"}>
          <div className="text-muted-foreground text-xs">{t.invoice_date}</div>
          <div className="font-semibold">
            {new Date(invoice.created_at).toLocaleString(lang === "ar" ? "ar-EG" : "en-US", {
              dateStyle: "short",
              timeStyle: "short",
            })}
          </div>
        </div>
      </div>

      <div className="space-y-1 text-sm mb-4 text-muted-foreground">
        {receiptSettings.showOrderType && (
          <div className="flex justify-between">
            <span>{t.order_type}</span>
            <span className="font-semibold text-foreground">{typeLabel[invoice.order_type]}</span>
          </div>
        )}
        {receiptSettings.showPaymentMethod && (
          <div className="flex justify-between">
            <span>{t.payment_method}</span>
            <span className="font-semibold text-foreground">
              {payLabel[invoice.payment_method]}
            </span>
          </div>
        )}
        <div className="flex justify-between">
          <span>{t.invoice_status}</span>
          <span className="font-semibold text-foreground">
            {statusLabel[invoice.status] || invoice.status}
          </span>
        </div>
        <div className="flex justify-between">
          <span>{lang === "ar" ? "عملة السداد" : "Payment Currency"}</span>
          <span className="font-mono font-bold text-foreground">
            {currency}
            {currency !== "USD" ? ` (1$ = ${invoiceRate})` : ""}
          </span>
        </div>
      </div>

      <div className="space-y-2 mb-4">
        {itemsList.map((it, i) => (
          <div key={it.lineKey || i} className="space-y-0.5">
            <div className="flex justify-between text-sm">
              <span className="flex-1">
                <span className="text-muted-foreground mx-1">×{it.quantity}</span>
                {it.name_ar || it.name}
              </span>
              <span className="font-bold">
                {formatInvoiceAmount(Number(it.price || 0) * Number(it.quantity || 0))}
              </span>
            </div>
            {Array.isArray(it.selectedOptions) && it.selectedOptions.length > 0 && (
              <div className="flex flex-wrap gap-1 mr-3">
                {it.selectedOptions.map((opt: any, idx: number) => (
                  <span
                    key={idx}
                    className="text-[10px] bg-sky-50 border border-sky-200 text-sky-900 rounded px-1.5 py-0.5 font-bold"
                  >
                    {typeof opt === "string" ? opt : opt.label_ar || opt.label_en}
                  </span>
                ))}
              </div>
            )}
            {Array.isArray(it.selectedAdditions) && it.selectedAdditions.length > 0 && (
              <div className="flex flex-wrap gap-1 mr-3">
                {it.selectedAdditions.map((add: any, idx: number) => (
                  <span
                    key={idx}
                    className="text-[10px] bg-emerald-50 border border-emerald-200 text-emerald-900 rounded px-1.5 py-0.5 font-bold"
                  >
                    +{typeof add === "string" ? add : add.name_ar || add.name}
                    {typeof add === "object" && Number(add?.price || 0) > 0
                      ? ` (${formatInvoiceAmount(Number(add.price))})`
                      : ""}
                  </span>
                ))}
              </div>
            )}
            {Boolean(it.notes || it.note) && (
              <div className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5 font-bold mr-3 inline-block">
                ملاحظة: {it.notes || it.note}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="border-t border-dashed border-border pt-3 space-y-2 font-mono">
        <Row label={t.subtotal} value={formatInvoiceAmount(displaySubtotal)} />
        {Boolean(invoice.discount && invoice.discount > 0) && (
          <Row label="الخصم" value={`-${formatInvoiceAmount(Number(invoice.discount))}`} />
        )}
        {Boolean(invoice.service_fee && invoice.service_fee > 0) && (
          <Row label="خدمة الصالة" value={`+${formatInvoiceAmount(Number(invoice.service_fee))}`} />
        )}
        {Boolean(invoice.delivery_fee && invoice.delivery_fee > 0) && (
          <Row label="رسوم التوصيل" value={`+${formatInvoiceAmount(Number(invoice.delivery_fee))}`} />
        )}
        {receiptSettings.showTaxBreakdown && (
          <Row
            label={`${t.tax} (${invoice.tax_rate ?? receiptSettings.defaultTaxRate ?? 14}%)`}
            value={formatInvoiceAmount(displayTax)}
          />
        )}
        <div className="flex justify-between items-baseline pt-2 border-t border-border font-sans">
          <span className="font-bold">{t.total}</span>
          <span className="text-2xl font-black text-primary">
            {formatInvoiceAmount(displayTotal)}
          </span>
        </div>
      </div>

      <div className="text-center text-xs text-muted-foreground mt-6 px-4 space-y-1">
        {receiptSettings.showThankYouMsg && (
          <p className="font-semibold text-foreground">
            {receiptSettings.thankYouMessage || t.thank_you}
          </p>
        )}
        {receiptSettings.showFooterNotes && (
          <p className="text-[11px] text-muted-foreground">{receiptSettings.footerNotesText}</p>
        )}
        {receiptSettings.showWifiPass && (
          <p className="text-[10px] text-muted-foreground font-mono">
            {receiptSettings.wifiPasswordText}
          </p>
        )}
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 print:hidden">
        <button
          onClick={handlePrint}
          className="py-3 rounded-2xl border border-border font-bold text-sm flex items-center justify-center gap-2 hover:bg-muted"
        >
          <Printer size={16} />
          {t.print}
        </button>
        <button
          onClick={onClose}
          className="py-3 rounded-2xl text-primary-foreground font-bold text-sm"
          style={{ background: "var(--gradient-primary)" }}
        >
          {t.new_order}
        </button>
      </div>
    </div>
  );
}
