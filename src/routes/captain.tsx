import React, { useState, useEffect, useRef, useCallback } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { currentUserHasPermission, signOutCurrentUser } from "@/shared/services/userAuthorization";
import { useSettings } from "@/hooks/use-settings";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  UtensilsCrossed,
  Plus,
  Settings2,
  Trash2,
  Save,
  BellRing,
  Receipt,
  CheckCircle2,
  Clock,
  MapPin,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  initCaptainAudioUnlock,
  isCaptainSoundMuted,
  playCaptainAlertSound,
  setCaptainSoundMuted,
  type CaptainAlertSoundKind,
} from "@/shared/utils/captainAlertSound";
import { TableOrderModal } from "@/components/TableOrderModal";
import { AppMainNavbar } from "@/components/navigation/AppMainNavbar";
import { AppBreadcrumbBar } from "@/components/navigation/AppBreadcrumbBar";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { tableOrdersStore } from "@/shared/services/tableOrdersStore";
import { OrderTimer } from "@/components/OrderTimer";
import { QRCodeSVG } from "qrcode.react";
import { QrCode, Printer } from "lucide-react";
import { useSyncExternalStore } from "react";
import { cleanTableId } from "@/shared/utils/inventoryUtils";
import {
  buildCartLineKey,
  formatOrderAmount,
  resolveOrderCurrencySnapshot,
} from "@/shared/utils/productOptions";
import {
  ensureThirtyRestaurantTables,
  buildAllTablesQrPrintHtml,
} from "@/features/tables/utils/restaurantTables";
import { printRawHtml } from "@/shared/utils/printAccountingDocument";
import { translateToEnglish } from "@/shared/services/translationService";

export const Route = createFileRoute("/captain")({
  head: () => ({ meta: [{ title: "Captain Order" }] }),
  component: CaptainPage,
});

type Table = {
  id: string;
  number: number;
  name: string | null;
  capacity: number;
  status: "available" | "occupied" | "reserved" | "cleaning";
  status_updated_at?: number;
};

const statusLabels: Record<string, string> = {
  available: "متاح",
  occupied: "مشغول",
  reserved: "محجوز",
  cleaning: "تنظيف",
};

const statusColors: Record<string, string> = {
  available: "bg-emerald-100 text-emerald-700 border-emerald-200",
  occupied: "bg-rose-100 text-rose-700 border-rose-200",
  reserved: "bg-amber-100 text-amber-700 border-amber-200",
  cleaning: "bg-sky-100 text-sky-700 border-sky-200",
};

const LOCAL_TABLES_KEY = "restocash_tables_v1";

function getLocalTables(): Table[] {
  try {
    if (typeof window === "undefined" || typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(LOCAL_TABLES_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLocalTables(tables: Table[]) {
  try {
    if (typeof window === "undefined" || typeof localStorage === "undefined") return;
    localStorage.setItem(LOCAL_TABLES_KEY, JSON.stringify(tables));
  } catch (e) {
    console.error("Failed to save local tables:", e);
  }
}

function playCaptainNotificationSound(kind: CaptainAlertSoundKind = "call_captain") {
  playCaptainAlertSound(kind);
}

function extractTableNumberFromOrder(order: any): number {
  if (order?.table_number && Number(order.table_number) > 0 && Number(order.table_number) !== 999) {
    return Number(order.table_number);
  }
  const firstMeta = Array.isArray(order?.items) ? order.items[0]?.meta : null;
  if (
    firstMeta?.table_number &&
    Number(firstMeta.table_number) > 0 &&
    Number(firstMeta.table_number) !== 999
  ) {
    return Number(firstMeta.table_number);
  }
  const notes = String(order?.notes || "");
  const matchBracket = notes.match(/\[طاولة:\s*(\d+)\]/);
  if (matchBracket && Number(matchBracket[1]) > 0) {
    return Number(matchBracket[1]);
  }
  const matchHash = notes.match(/طاولة\s*#?(\d+)/);
  if (matchHash && Number(matchHash[1]) > 0) {
    return Number(matchHash[1]);
  }
  const tblIdStr = String(order?.table_id || firstMeta?.table_id || "");
  const matchId = tblIdStr.match(/^tbl-(\d+)$/);
  if (matchId && Number(matchId[1]) > 0 && Number(matchId[1]) !== 999) {
    return Number(matchId[1]);
  }
  return 0;
}

const EMPTY_ORDERS: any[] = [];

function CaptainPage() {
  const { lang, currency, exchangeRates, updateExchangeRate, formatPrice } = useSettings();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const notifiedOrderIdsRef = useRef<Set<string>>(new Set());

  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => {
    setIsMounted(true);
  }, []);

  const rawTableOrders = useSyncExternalStore(
    tableOrdersStore.subscribe.bind(tableOrdersStore),
    () => tableOrdersStore.getAllOrders(),
    () => EMPTY_ORDERS,
  );
  const tableOrders = isMounted ? rawTableOrders : EMPTY_ORDERS;
  const [paymentStatusMap, setPaymentStatusMap] = useState<Record<string, any>>(() =>
    tableOrdersStore.getAllTablePaymentStatuses(),
  );
  useEffect(() => {
    setPaymentStatusMap({ ...tableOrdersStore.getAllTablePaymentStatuses() });
    const unsub = tableOrdersStore.subscribe(() => {
      setPaymentStatusMap({ ...tableOrdersStore.getAllTablePaymentStatuses() });
    });
    return () => {
      unsub();
    };
  }, []);

  const [selectedTable, setSelectedTable] = useState<Table | null>(null);
  const [isEditMode, setIsEditMode] = useState(false);

  // Unified Captain Assistance & Bill Request Alerts State
  type AssistanceAlert = {
    id: string;
    table_id: string;
    table_number: number | string;
    table_name: string;
    zone?: string;
    request_type: "call_captain" | "request_bill";
    customer_name?: string;
    notes: string;
    created_at: string;
  };

  const ASSISTANCE_STORAGE_KEY = "restocash_captain_assistance_alerts_v1";
  const DISMISSED_ASSISTANCE_KEY = "restocash_dismissed_assistance_ids_v1";

  const getDismissedAssistanceIds = useCallback((): Set<string> => {
    try {
      if (typeof window === "undefined" || typeof localStorage === "undefined") return new Set();
      const raw = localStorage.getItem(DISMISSED_ASSISTANCE_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr : []);
    } catch {
      return new Set();
    }
  }, []);

  const markAssistanceIdDismissed = useCallback(
    (id: string) => {
      try {
        if (typeof window === "undefined" || typeof localStorage === "undefined") return;
        const set = getDismissedAssistanceIds();
        set.add(id);
        const arr = Array.from(set).slice(-200);
        localStorage.setItem(DISMISSED_ASSISTANCE_KEY, JSON.stringify(arr));
      } catch {
        // ignore
      }
    },
    [getDismissedAssistanceIds],
  );

  const [assistanceAlerts, setAssistanceAlerts] = useState<AssistanceAlert[]>(() => {
    try {
      if (typeof window === "undefined" || typeof localStorage === "undefined") return [];
      const dismissed = new Set(
        JSON.parse(localStorage.getItem("restocash_dismissed_assistance_ids_v1") || "[]"),
      );
      const raw = localStorage.getItem("restocash_captain_assistance_alerts_v1");
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((a: any) => a?.id && !dismissed.has(a.id)) : [];
    } catch {
      return [];
    }
  });

  const upsertAssistanceAlert = useCallback(
    (rawAlert: any, shouldNotify = true) => {
      if (!rawAlert || !rawAlert.id) return;
      const dismissed = getDismissedAssistanceIds();
      if (dismissed.has(rawAlert.id)) return;
      if (tableOrdersStore.shouldIgnoreRemoteOrder(rawAlert.id, rawAlert.created_at)) return;

      const notesStr = String(rawAlert.notes || "");
      const firstItem = Array.isArray(rawAlert.items) ? rawAlert.items[0] : null;
      const reqType: "call_captain" | "request_bill" =
        rawAlert.request_type === "request_bill" ||
        firstItem?.request_type === "request_bill" ||
        notesStr.includes("يطلب الفاتورة") ||
        notesStr.includes("الحساب")
          ? "request_bill"
          : "call_captain";

      const tblNum = extractTableNumberFromOrder(rawAlert) || Number(firstItem?.table_number) || 1;
      const zoneMatch = notesStr.match(/\[المكان:\s*([^\]]+)\]/);
      const zoneLabel = rawAlert.zone || firstItem?.zone || (zoneMatch ? zoneMatch[1].trim() : "");
      const cleanNote = notesStr
        .replace(/\[TABLE_ASSISTANCE_CALL\]/g, "")
        .replace(/\[طاولة:\s*[^\]]+\]/g, "")
        .replace(/\[المكان:\s*[^\]]+\]/g, "")
        .trim();

      const normalizedAlert: AssistanceAlert = {
        id: String(rawAlert.id),
        table_id: String(rawAlert.table_id || firstItem?.table_id || `tbl-${tblNum}`),
        table_number: tblNum,
        table_name: rawAlert.table_name || firstItem?.table_name || `طاولة #${tblNum}`,
        zone: zoneLabel,
        request_type: reqType,
        customer_name: rawAlert.customer_name || firstItem?.customer_name || undefined,
        notes:
          cleanNote ||
          (reqType === "request_bill"
            ? `طاولة #${tblNum} تطلب الفاتورة / الحساب`
            : `طاولة #${tblNum} تستدعي الكابتن للمساعدة`),
        created_at: rawAlert.created_at || new Date().toISOString(),
      };

      setAssistanceAlerts((prev) => {
        const exists = prev.some((a) => a.id === normalizedAlert.id);
        if (exists) return prev;
        const next = [normalizedAlert, ...prev].slice(0, 30);
        try {
          localStorage.setItem(ASSISTANCE_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });

      if (!notifiedOrderIdsRef.current.has(normalizedAlert.id)) {
        notifiedOrderIdsRef.current.add(normalizedAlert.id);
        if (shouldNotify) {
          playCaptainNotificationSound(reqType === "request_bill" ? "request_bill" : "call_captain");
          toast({
            title:
              reqType === "request_bill"
                ? `🧾 طلب فاتورة من طاولة #${tblNum}`
                : `🔔 استدعاء كابتن من طاولة #${tblNum}`,
            description: normalizedAlert.notes,
          });
        }
      }
    },
    [getDismissedAssistanceIds, toast],
  );

  const handleDismissAssistanceAlert = useCallback(
    async (alertId: string) => {
      markAssistanceIdDismissed(alertId);
      setAssistanceAlerts((prev) => {
        const next = prev.filter((a) => a.id !== alertId);
        try {
          localStorage.setItem(ASSISTANCE_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      try {
        await supabase.from("orders").update({ status: "served" }).eq("id", alertId);
      } catch {
        // ignore
      }
    },
    [markAssistanceIdDismissed],
  );

  const handleClearAllAssistanceAlerts = useCallback(async () => {
    const idsToDismiss = assistanceAlerts.map((a) => a.id);
    idsToDismiss.forEach((id) => markAssistanceIdDismissed(id));
    setAssistanceAlerts([]);
    try {
      localStorage.setItem(ASSISTANCE_STORAGE_KEY, JSON.stringify([]));
    } catch {
      // ignore
    }
    try {
      if (idsToDismiss.length > 0) {
        await supabase.from("orders").update({ status: "served" }).in("id", idsToDismiss);
      }
    } catch {
      // ignore
    }
    toast({
      title: lang === "ar" ? "تم مسح جميع الإشعارات" : "All alerts cleared",
      description:
        lang === "ar"
          ? "تمت الاستجابة ومسح إشعارات استدعاء الكابتن وطلب الفاتورة."
          : "All captain call and bill request alerts have been cleared.",
    });
  }, [assistanceAlerts, lang, markAssistanceIdDismissed, toast]);

  // Loud Repeating Captain Alert Sound Controller (repeats every 4.5s until responded/acknowledged)
  const [soundMuted, setSoundMuted] = useState<boolean>(() => isCaptainSoundMuted());
  const [acknowledgedOrderIds, setAcknowledgedOrderIds] = useState<string[]>([]);
  const notifiedReadyOrderIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    initCaptainAudioUnlock();
  }, []);

  const unconfirmedSelfOrders = React.useMemo(
    () =>
      tableOrders.filter(
        (o: any) =>
          o &&
          o.id &&
          o.is_self_order &&
          !o.sentToKitchen &&
          !o.sentToCashier &&
          !acknowledgedOrderIds.includes(String(o.id)),
      ),
    [tableOrders, acknowledgedOrderIds],
  );

  // Alert loudly when any kitchen order transitions to ready
  useEffect(() => {
    for (const o of tableOrders) {
      if (o?.id && o.kitchenCompleted && !o.delivered_at && !notifiedReadyOrderIdsRef.current.has(o.id)) {
        notifiedReadyOrderIdsRef.current.add(o.id);
        if (!soundMuted) {
          playCaptainNotificationSound("kitchen_ready");
        }
      }
    }
  }, [tableOrders, soundMuted]);

  const activeUrgentAlertCount = assistanceAlerts.length + unconfirmedSelfOrders.length;

  useEffect(() => {
    if (soundMuted || activeUrgentAlertCount === 0) return;

    const resolveRepeatKind = (): CaptainAlertSoundKind => {
      if (assistanceAlerts.some((a) => a.request_type === "call_captain")) {
        return "call_captain";
      }
      if (assistanceAlerts.some((a) => a.request_type === "request_bill")) {
        return "request_bill";
      }
      return "new_order";
    };

    const repeatTimer = window.setInterval(() => {
      playCaptainNotificationSound(resolveRepeatKind());
    }, 4500);

    return () => {
      window.clearInterval(repeatTimer);
    };
  }, [soundMuted, activeUrgentAlertCount, assistanceAlerts]);

  const handleToggleCaptainSound = () => {
    const nextMuted = !soundMuted;
    setSoundMuted(nextMuted);
    setCaptainSoundMuted(nextMuted);
    if (!nextMuted) {
      playCaptainAlertSound("call_captain", { force: true });
    }
  };

  const handleAcknowledgeAllUrgentAlerts = () => {
    if (unconfirmedSelfOrders.length > 0) {
      setAcknowledgedOrderIds((prev) => [
        ...new Set([...prev, ...unconfirmedSelfOrders.map((o: any) => String(o.id))]),
      ]);
    }
    if (assistanceAlerts.length > 0) {
      handleClearAllAssistanceAlerts();
    }
  };

  // Manage Table State
  const [manageTableOpen, setManageTableOpen] = useState(false);
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [qrTableId, setQrTableId] = useState("");
  const [qrZone, setQrZone] = useState("الصالة الداخلية");
  const [qrMenuLang, setQrMenuLang] = useState<"ar" | "en">("ar");
  const [qrAllowLangSwitch, setQrAllowLangSwitch] = useState<boolean>(true);
  const [qrWelcomeMessage, setQrWelcomeMessage] = useState("أهلاً بك! يمكنك الطلب الآن.");
  const [qrCurrency, setQrCurrency] = useState<string>("USD");
  const [qrExchangeRate, setQrExchangeRate] = useState<string>("1");

  useEffect(() => {
    if (currency) {
      setQrCurrency(currency);
      const currentRate = currency === "USD" ? 1 : Number(exchangeRates?.[currency] || 1);
      setQrExchangeRate(String(currentRate));
    }
  }, [currency, exchangeRates]);
  const DEFAULT_CUSTOMER_MENU_URL = "https://jupa-sep.vercel.app";
  const [customBaseUrl, setCustomBaseUrl] = useState<string>(() => {
    if (typeof window !== "undefined") {
      const saved = window.localStorage.getItem("restocash_qr_base_url_v1");
      if (saved && saved.trim()) {
        try {
          const parsed = new URL(saved.trim());
          const isVercelPreview =
            parsed.hostname.endsWith(".vercel.app") &&
            parsed.hostname !== "jupa-sep.vercel.app";
          const isTemporaryPreview = parsed.hostname.endsWith(".run.app");
          if (parsed.protocol === "https:" && !isVercelPreview && !isTemporaryPreview) {
            return parsed.origin;
          }
        } catch {
          // Ignore invalid or temporary preview URLs saved by older builds.
        }
      }
    }
    return DEFAULT_CUSTOMER_MENU_URL;
  });
  const [editingTable, setEditingTable] = useState<Table | null>(null);
  const [form, setForm] = useState({ number: "", name: "", capacity: "" });
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [tableToDelete, setTableToDelete] = useState<Table | null>(null);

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
      const mergedMap = new Map<number, Table>();

      for (const dt of dbTables) {
        mergedMap.set(Number(dt.number), { ...dt });
      }

      for (const lt of localTables) {
        const existing = mergedMap.get(Number(lt.number));
        if (!existing) {
          mergedMap.set(Number(lt.number), { ...lt });
        } else if (lt.status_updated_at && Date.now() - lt.status_updated_at < 120000) {
          // Preserve recent local status override if DB hasn't caught up or ID is non-UUID
          mergedMap.set(Number(lt.number), {
            ...existing,
            status: lt.status,
            status_updated_at: lt.status_updated_at,
          });
        }
      }

      const { tables: completedTables, missingTables } = ensureThirtyRestaurantTables(
        Array.from(mergedMap.values()),
      );

      if (missingTables.length > 0) {
        try {
          await supabase.from("tables").upsert(
            missingTables.map((mt) => ({
              id: mt.id,
              number: mt.number,
              name: mt.name,
              capacity: mt.capacity || 4,
              status: mt.status || "available",
            })),
            { onConflict: "number", ignoreDuplicates: true },
          );
        } catch {
          // Best-effort DB sync; local storage already preserves all 30 tables cleanly
        }
      }

      saveLocalTables(completedTables);
      return completedTables;
    },
    refetchInterval: 15_000,
  });

  const tablesList = tablesQuery.data || getLocalTables() || [];
  const tablesListRef = useRef<Table[]>(tablesList);
  tablesListRef.current = tablesList;
  const allQrContainerRef = useRef<HTMLDivElement | null>(null);

  const buildTableOrderUrl = useCallback(
    (table?: Table | null) => {
      const cleanBaseUrl = (
        customBaseUrl.trim() || DEFAULT_CUSTOMER_MENU_URL
      ).replace(/\/+$/, "");
      const effectiveQrRate =
        qrCurrency === "USD"
          ? 1
          : Number(qrExchangeRate) > 0
            ? Number(qrExchangeRate)
            : Number(exchangeRates?.[qrCurrency as keyof typeof exchangeRates] || 1);

      const params = new URLSearchParams();
      params.set("page", "menu");
      if (table) {
        const displayNum = cleanTableId(String(table.number)) || String(table.number);
        const displayName = cleanTableId(table.name || "") || `طاولة ${displayNum}`;
        params.set("tableId", table.id);
        params.set("table", String(table.number));
        if (displayName) params.set("tableName", displayName);
        if (qrZone.trim()) params.set("zone", qrZone.trim());
      }
      if (qrCurrency) params.set("currency", qrCurrency);
      params.set("rate", String(effectiveQrRate));
      params.set("lang", qrMenuLang);
      params.set("allowLangSwitch", qrAllowLangSwitch ? "1" : "0");
      if (qrWelcomeMessage.trim()) params.set("welcome", qrWelcomeMessage.trim());

      const isLovableHost = cleanBaseUrl.includes(".lovable.app");
      return isLovableHost
        ? `${cleanBaseUrl}/?${params.toString()}`
        : `${cleanBaseUrl}/menu?${params.toString()}`;
    },
    [
      customBaseUrl,
      DEFAULT_CUSTOMER_MENU_URL,
      qrCurrency,
      qrExchangeRate,
      exchangeRates,
      qrZone,
      qrMenuLang,
      qrAllowLangSwitch,
      qrWelcomeMessage,
    ],
  );

  const handlePrintAllTablesQr = useCallback(() => {
    const sortedTables = [...(tablesListRef.current || [])].sort(
      (a, b) => Number(a.number) - Number(b.number),
    );
    if (sortedTables.length === 0) {
      toast({
        variant: "destructive",
        title: lang === "ar" ? "لا توجد طاولات متاحة للطباعة" : "No tables available to print",
      });
      return;
    }

    const container = allQrContainerRef.current;
    if (!container) {
      toast({
        variant: "destructive",
        title: lang === "ar" ? "جاري تجهيز رموز QR، حاول مرة أخرى" : "QR codes not ready yet",
      });
      return;
    }

    const cards = sortedTables
      .map((tbl) => {
        const wrapper = container.querySelector(`[data-qr-table-id="${tbl.id}"]`);
        const svgEl = wrapper?.querySelector("svg");
        const qrSvgMarkup = svgEl ? svgEl.outerHTML : "";
        if (!qrSvgMarkup) return null;
        return {
          tableNumber: Number(tbl.number),
          tableName: cleanTableId(tbl.name) || `طاولة ${tbl.number}`,
          qrSvgMarkup,
          orderUrl: buildTableOrderUrl(tbl),
        };
      })
      .filter(Boolean) as Array<{
      tableNumber: number;
      tableName: string;
      qrSvgMarkup: string;
      orderUrl: string;
    }>;

    if (cards.length === 0) {
      toast({
        variant: "destructive",
        title: lang === "ar" ? "تعذر توليد رموز QR للطاولات" : "Failed to generate table QR codes",
      });
      return;
    }

    const html = buildAllTablesQrPrintHtml(cards, {
      brandTitle: "Welcome to Dream Park Juba",
      ctaText: "Scan to Order",
      cardsPerPage: 6,
    });
    printRawHtml(html, "Dream Park Juba — All Tables QR (6/Page)");
  }, [buildTableOrderUrl, lang, toast]);



  const handleChangeTableStatus = useCallback(
    async (
      table: { id: string; number: number; name?: string | null; capacity?: number },
      newStatus: Table["status"],
      e?: React.MouseEvent,
    ) => {
      if (e) {
        e.stopPropagation();
      }

      if (newStatus === "available" || newStatus === "occupied") {
        tableOrdersStore.clearTablePaymentStatus({
          tableId: table.id,
          tableNumber: table.number,
        });
      }

      // 1. Update local storage immediately
      const currentLocal = getLocalTables();
      const nowTs = Date.now();
      const idx = currentLocal.findIndex(
        (lt) => lt.id === table.id || Number(lt.number) === Number(table.number),
      );
      if (idx >= 0) {
        currentLocal[idx] = {
          ...currentLocal[idx],
          status: newStatus,
          status_updated_at: nowTs,
        };
      } else {
        currentLocal.push({
          id: table.id,
          number: table.number,
          name: table.name || `طاولة ${table.number}`,
          capacity: table.capacity || 4,
          status: newStatus,
          status_updated_at: nowTs,
        });
      }
      saveLocalTables(currentLocal);

      // Optimistically update React Query cache
      queryClient.setQueryData(["tables"], (old: Table[] | undefined) => {
        if (!Array.isArray(old)) return currentLocal;
        return old.map((t) =>
          t.id === table.id || Number(t.number) === Number(table.number)
            ? { ...t, status: newStatus, status_updated_at: nowTs }
            : t,
        );
      });

      // 2. Sync with Supabase tables (both by UUID if valid and by table number)
      try {
        const validUuid = cleanTableId(table.id);
        if (validUuid) {
          await supabase.from("tables").update({ status: newStatus }).eq("id", validUuid);
        }
        await supabase.from("tables").update({ status: newStatus }).eq("number", table.number);
      } catch (err) {
        console.warn("Supabase table status update warning:", err);
      }

      // 3. Broadcast across tabs
      if (typeof window !== "undefined" && "BroadcastChannel" in window) {
        try {
          const bc = new BroadcastChannel("restocash_self_orders_bc");
          bc.postMessage({
            type: "TABLE_STATUS_CHANGED",
            tableId: table.id,
            tableNumber: table.number,
            status: newStatus,
          });
          bc.close();
        } catch {
          // ignore
        }
      }

      queryClient.invalidateQueries({ queryKey: ["tables"] });

      if (e) {
        const statusEnMap: Record<string, string> = {
          available: "Available",
          occupied: "Occupied",
          reserved: "Reserved",
          cleaning: "Cleaning",
        };
        toast({
          title:
            lang === "ar"
              ? `طاولة #${table.number}: ${statusLabels[newStatus] || newStatus}`
              : `Table #${table.number}: ${statusEnMap[newStatus] || newStatus}`,
          description:
            lang === "ar" ? "تم تحديث حالة الطاولة بنجاح." : "Table status updated.",
        });
      }
    },
    [lang, queryClient, toast],
  );

  const handleCancelSingleTableOrder = useCallback(
    async (table: Table, activeOrder: any, e: React.MouseEvent) => {
      e.stopPropagation();
      await tableOrdersStore.cancelTableOrder({
        orderId: activeOrder?.id,
        kitchenOrderId: activeOrder?.kitchenOrderId,
        tableId: table.id,
        tableNumber: table.number,
      });
      await handleChangeTableStatus(table, "available");
      toast({
        title: lang === "ar" ? `تم إلغاء ومسح طلب طاولة #${table.number}` : `Table #${table.number} Order Cancelled`,
        description:
          lang === "ar"
            ? "تم حذف الطلب من الطاولة وقاعدة البيانات وإعادة الطاولة إلى متاح."
            : "Order cleared and table marked available.",
      });
    },
    [handleChangeTableStatus, lang, toast],
  );

  const handleConfirmCustomerDelivery = useCallback(
    async (table: Table, activeOrder: any, e: React.MouseEvent) => {
      e.stopPropagation();
      if (!activeOrder) return;
      const nowIso = new Date().toISOString();
      tableOrdersStore.markDeliveredByOrderOrTable({
        orderId: activeOrder.id,
        tableId: table.id,
        tableNumber: table.number,
      });

      const uuidRegex =
        /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
      const dbId =
        activeOrder.kitchenOrderId ||
        (activeOrder.id && uuidRegex.test(activeOrder.id) ? activeOrder.id : null);

      if (dbId) {
        try {
          const res1 = await (supabase as any)
            .from("orders")
            .update({ status: "delivered", delivered_at: nowIso })
            .eq("id", dbId);
          if (res1.error) {
            const res2 = await (supabase as any)
              .from("orders")
              .update({ status: "served", delivered_at: nowIso })
              .eq("id", dbId);
            if (res2.error) {
              await supabase.from("orders").update({ status: "served" }).eq("id", dbId);
            }
          }
        } catch (err) {
          console.warn("Supabase delivery update warning:", err);
        }
      }

      if (typeof window !== "undefined" && "BroadcastChannel" in window) {
        try {
          const bc = new BroadcastChannel("restocash_self_orders_bc");
          bc.postMessage({
            type: "ORDER_DELIVERED",
            payload: {
              orderId: dbId || activeOrder.id,
              tableId: table.id,
              tableNumber: table.number,
              delivered_at: nowIso,
            },
          });
          bc.close();
        } catch {
          // ignore
        }
      }

      toast({
        title: lang === "ar" ? `تم تأكيد تسليم طلب طاولة #${table.number}` : `Table #${table.number} Order Delivered`,
        description:
          lang === "ar"
            ? "تم تسجيل وقت التسليم الفعلي للعميل وتنبيه صفحة التتبع بالتقييم."
            : "Customer delivery time recorded.",
      });
    },
    [lang, toast],
  );

  const handleClearAllPendingOrders = useCallback(async () => {
    await tableOrdersStore.clearAllPendingOrders();
    setAssistanceAlerts([]);
    try {
      localStorage.removeItem(ASSISTANCE_STORAGE_KEY);
    } catch {
      // ignore
    }
    const currentTables = getLocalTables();
    const nowTs = Date.now();
    const resetLocal = currentTables.map((t) => ({
      ...t,
      status: "available" as const,
      status_updated_at: nowTs,
    }));
    saveLocalTables(resetLocal);
    queryClient.setQueryData(["tables"], resetLocal);
    try {
      await supabase
        .from("tables")
        .update({ status: "available" })
        .neq("status", "available");
    } catch {
      // ignore
    }
    queryClient.invalidateQueries({ queryKey: ["tables"] });
    toast({
      title: lang === "ar" ? "تم مسح جميع الطلبات المعلقة 🧹" : "All Pending Orders Cleared",
      description:
        lang === "ar"
          ? "تم مسح كافة الطلبات المعلقة نهائياً من الجهاز وقاعدة البيانات وإعادة جميع الطاولات إلى متاح."
          : "All pending orders have been permanently cleared.",
    });
  }, [lang, queryClient, toast]);

  // Sync incoming customer QR self-orders & table status directly onto Table Cards
  useEffect(() => {
    const attachIncomingSelfOrderToTable = (order: any, shouldNotify = true) => {
      if (!order || order.is_table_call) return;
      const notesStr = String(order.notes || "");

      if (
        notesStr.includes("[TABLE_ASSISTANCE_CALL]") ||
        order.request_type === "call_captain" ||
        order.request_type === "request_bill" ||
        (Array.isArray(order.items) && order.items[0]?.is_assistance_call)
      ) {
        if (order.status !== "served" && order.status !== "cancelled") {
          upsertAssistanceAlert(order, shouldNotify);
        }
        return;
      }

      if (
        notesStr.includes("[CASHIER_PAID]") ||
        notesStr.includes("[CANCELLED_BY_CAPTAIN]") ||
        order.status === "cancelled" ||
        (order.status === "served" &&
          !notesStr.includes("[SENT_TO_CASHIER]") &&
          !order.delivered_at)
      ) {
        const tblNum = extractTableNumberFromOrder(order);
        tableOrdersStore.completeCashierOrder({
          orderId: order.id,
          kitchenOrderId: order.id,
          tableId: order.table_id || null,
          tableNumber: tblNum || null,
        });
        return;
      }

      // Skip any order that was cancelled, paid at cashier, or cleared via "مسح الطلبات المعلقة"
      if (
        tableOrdersStore.isPaidAtCashier(order.id) ||
        tableOrdersStore.shouldIgnoreRemoteOrder(order.id, order.created_at)
      ) {
        return;
      }

      const extractedNum = extractTableNumberFromOrder(order);
      const rawId = order.table_id || order.items?.[0]?.meta?.table_id || "";
      const hasExplicitTableAssignment = Boolean(rawId && rawId !== "tbl-999") || extractedNum > 0;
      const tblMatch =
        tablesListRef.current.find(
          (t) =>
            (rawId && t.id === rawId) ||
            (extractedNum > 0 && Number(t.number) === Number(extractedNum)),
        ) || null;

      // Never attach an order from the general menu to the first table.
      const finalTblId = tblMatch ? tblMatch.id : hasExplicitTableAssignment ? rawId || `tbl-${extractedNum}` : "";
      const finalTblNum = tblMatch ? tblMatch.number : extractedNum > 0 ? extractedNum : 999;
      const finalTblName =
        tblMatch?.name || order.table_name || (hasExplicitTableAssignment ? `طاولة ${finalTblNum}` : "طلب عام / بدون طاولة");

      const normalizedItems = (Array.isArray(order.items) ? order.items : []).map((rawLine: any) => {
        const baseItem = rawLine?.item || {
          id: rawLine?.id || rawLine?.menu_item_id || `item-${Math.random()}`,
          name_ar: rawLine?.name_ar || rawLine?.name || "صنف",
          price: Number(rawLine?.price ?? 0),
          category_id: rawLine?.category_id || "all",
          image_url: rawLine?.image_url || null,
          requires_oven: Boolean(rawLine?.requires_oven ?? rawLine?.item?.requires_oven),
        };
        const lineNotes = rawLine?.notes || rawLine?.note || "";
        const selectedOptions = rawLine?.selectedOptions || [];
        const selectedAdditions = rawLine?.selectedAdditions || [];
        return {
          lineKey:
            rawLine?.lineKey ||
            buildCartLineKey({
              itemId: String(baseItem.id),
              selectedOptions,
              selectedAdditions,
              notes: lineNotes,
            }),
          item: baseItem,
          quantity: Number(rawLine?.quantity ?? 1),
          notes: lineNotes,
          selectedOptions,
          selectedAdditions,
        };
      });

      const existingLocal = tableOrdersStore.getOrderByTableId(finalTblId, finalTblNum);
      const isAlreadyInStore = Boolean(
        existingLocal &&
          (existingLocal.id === order.id || existingLocal.kitchenOrderId === order.id),
      );

      const sentToKitchenFlag =
        Boolean(existingLocal?.sentToKitchen) ||
        notesStr.includes("[SENT_TO_KITCHEN]") ||
        order.status === "preparing" ||
        order.status === "in_kitchen" ||
        order.status === "ready" ||
        order.status === "delivered";
      const kitchenCompletedFlag =
        Boolean(existingLocal?.kitchenCompleted) ||
        order.status === "ready" ||
        order.status === "delivered" ||
        Boolean(order.delivered_at);
      const sentToCashierFlag =
        Boolean(existingLocal?.sentToCashier) ||
        existingLocal?.status === "sent_to_cashier" ||
        notesStr.includes("[SENT_TO_CASHIER]");

      const kitchenStartMatch = notesStr.match(/\[KITCHEN_START:([^\]]+)\]/);
      const resolvedKitchenStartedAt =
        existingLocal?.kitchen_started_at ||
        order.kitchen_started_at ||
        (kitchenStartMatch ? kitchenStartMatch[1] : undefined) ||
        (sentToKitchenFlag ? order.updated_at || order.created_at || new Date().toISOString() : undefined);
      const resolvedReadyAt =
        existingLocal?.ready_at ||
        order.ready_at ||
        (kitchenCompletedFlag ? order.updated_at || new Date().toISOString() : undefined);
      const resolvedDeliveredAt =
        existingLocal?.delivered_at ||
        order.delivered_at ||
        (order.status === "delivered" ? order.updated_at || new Date().toISOString() : undefined);

      // Avoid redundant saveOrder on every 2.5s poll so OrderTimer never resets or flickers
      if (
        isAlreadyInStore &&
        Boolean(existingLocal?.sentToKitchen) === sentToKitchenFlag &&
        Boolean(existingLocal?.kitchenCompleted) === kitchenCompletedFlag &&
        Boolean(existingLocal?.sentToCashier) === sentToCashierFlag &&
        Boolean(existingLocal?.delivered_at) === Boolean(resolvedDeliveredAt) &&
        (existingLocal?.payment_currency || "") === (order.payment_currency || existingLocal?.payment_currency || "") &&
        Number(existingLocal?.payment_exchange_rate ?? 0) ===
          Number(order.payment_exchange_rate ?? existingLocal?.payment_exchange_rate ?? 0) &&
        Number(existingLocal?.total ?? 0) === Number(order.total ?? 0)
      ) {
        return;
      }

      tableOrdersStore.saveOrder(
        {
          id: order.id,
          kitchenOrderId: order.id,
          table_id: finalTblId,
          table_number: finalTblNum,
          table_name: finalTblName,
          items: existingLocal ? existingLocal.items : normalizedItems,
          order_type: order.order_type || "dine_in",
          notes: order.notes || `طاولة #${finalTblNum}`,
          selectedAdditions: existingLocal?.selectedAdditions || [],
          subtotal: Number(order.subtotal ?? order.total ?? 0),
          tax: Number(order.tax ?? 0),
          total: Number(order.total ?? 0),
          pricing_currency: order.pricing_currency || existingLocal?.pricing_currency || "USD",
          payment_currency: order.payment_currency || existingLocal?.payment_currency,
          payment_exchange_rate:
            order.payment_exchange_rate ?? existingLocal?.payment_exchange_rate,
          payment_amount: order.payment_amount ?? existingLocal?.payment_amount,
          status: sentToCashierFlag ? "sent_to_cashier" : "draft",
          sentToKitchen: sentToKitchenFlag,
          kitchenCompleted: kitchenCompletedFlag,
          sentToCashier: sentToCashierFlag,
          submitted_at: order.submitted_at || existingLocal?.submitted_at || order.created_at,
          captain_confirmed_at:
            order.captain_confirmed_at ||
            existingLocal?.captain_confirmed_at ||
            (sentToKitchenFlag || sentToCashierFlag ? order.updated_at : undefined),
          kitchen_started_at: resolvedKitchenStartedAt,
          ready_at: resolvedReadyAt,
          delivered_at: resolvedDeliveredAt,
          is_self_order:
            notesStr.includes("[SELF_ORDER") ||
            Boolean(order.is_self_order || existingLocal?.is_self_order),
          created_at: order.created_at || existingLocal?.created_at || new Date().toISOString(),
        },
        { skipRemoteSync: true, skipBroadcast: true },
      );

      if (!isAlreadyInStore && order.id && !notifiedOrderIdsRef.current.has(order.id)) {
        notifiedOrderIdsRef.current.add(order.id);
        if (hasExplicitTableAssignment && finalTblId) {
          handleChangeTableStatus({ id: finalTblId, number: finalTblNum, name: finalTblName }, "occupied");
        }
        if (shouldNotify) {
          playCaptainNotificationSound("new_order");
          toast({
            title:
              lang === "ar"
                ? `🔔 طلب جديد على طاولة #${finalTblNum}`
                : `🔔 New Order on Table #${finalTblNum}`,
            description:
              lang === "ar"
                ? `وصل طلب (${normalizedItems.length} أصناف) على مربع طاولة #${finalTblNum}. اضغط على الطاولة لعرضه وإرساله للمطبخ أو الكاشير.`
                : `Received order (${normalizedItems.length} items) on Table #${finalTblNum}. Tap the table to send to Kitchen or Cashier.`,
          });
        }
      }
    };

    const syncRecentSelfOrdersFromDb = async (isInitial = false) => {
      try {
        const { data, error } = await supabase
          .from("orders")
          .select("*")
          .in("status", ["pending", "preparing", "in_kitchen", "ready", "delivered", "served", "cancelled"])
          .order("created_at", { ascending: false })
          .limit(25);

        if (error || !Array.isArray(data)) return;

        for (const row of data) {
          const notes = String(row.notes || "");
          const isSelfOrTableOrder =
            notes.includes("[SELF_ORDER_PENDING_CAPTAIN]") ||
            notes.includes("[SELF_ORDER_ACTIVE]") ||
            notes.includes("[SENT_TO_KITCHEN]") ||
            notes.includes("[SENT_TO_CASHIER]") ||
            notes.includes("[TABLE_ASSISTANCE_CALL]");
          if (!isSelfOrTableOrder) continue;
          attachIncomingSelfOrderToTable(row, !isInitial);
        }
      } catch {
        // Ignore transient network errors
      }
    };

    syncRecentSelfOrdersFromDb(true);
    const pollTimer = setInterval(() => syncRecentSelfOrdersFromDb(false), 15_000);

    const handlePendingOrdersClearedLocal = (detail?: any) => {
      if (detail?.clearedBeforeTs || detail?.cancelledIds) {
        tableOrdersStore.applyRemoteClearedBeforeTs(detail.clearedBeforeTs, detail.cancelledIds);
      }
      setAssistanceAlerts([]);
      notifiedOrderIdsRef.current.clear();
      const resetLocal = getLocalTables().map((t) => ({
        ...t,
        status: "available" as const,
        status_updated_at: detail?.clearedBeforeTs || Date.now(),
      }));
      saveLocalTables(resetLocal);
      queryClient.setQueryData(["tables"], resetLocal);
      queryClient.invalidateQueries({ queryKey: ["tables"] });
    };

    const channel = supabase
      .channel("orders_channel")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, (payload) => {
        if (payload.new) {
          attachIncomingSelfOrderToTable(payload.new, true);
        }
      })
      .on("broadcast", { event: "NEW_ORDER" }, (msg: any) => {
        if (msg?.payload) {
          attachIncomingSelfOrderToTable(msg.payload, true);
        }
      })
      .on("broadcast", { event: "NEW_SELF_ORDER" }, (msg: any) => {
        if (msg?.payload) {
          attachIncomingSelfOrderToTable(msg.payload, true);
        }
      })
      .on("broadcast", { event: "PENDING_ORDERS_CLEARED" }, (msg: any) => {
        handlePendingOrdersClearedLocal(msg?.payload);
      })
      .subscribe();

    const handleLocalStorageAssistanceUpdate = () => {
      try {
        const raw = localStorage.getItem(ASSISTANCE_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) {
          parsed.forEach((item) => upsertAssistanceAlert(item, true));
        }
      } catch {
        // ignore
      }
    };
    const onPendingClearedEvent = (ev: Event) => {
      handlePendingOrdersClearedLocal((ev as CustomEvent)?.detail);
    };
    window.addEventListener("captain-assistance-updated", handleLocalStorageAssistanceUpdate);
    window.addEventListener("restocash-pending-orders-cleared", onPendingClearedEvent);

    let bc: BroadcastChannel | null = null;
    if (typeof window !== "undefined" && "BroadcastChannel" in window) {
      try {
        bc = new BroadcastChannel("restocash_self_orders_bc");
        bc.onmessage = (ev) => {
          if (ev.data?.type === "PENDING_ORDERS_CLEARED") {
            handlePendingOrdersClearedLocal(ev.data?.payload);
          } else if (
            (ev.data?.type === "NEW_SELF_ORDER" || ev.data?.type === "NEW_ORDER") &&
            (ev.data?.order || ev.data?.payload)
          ) {
            attachIncomingSelfOrderToTable(ev.data.order || ev.data.payload, true);
          } else if (ev.data?.type === "TABLE_ASSISTANCE_REQUEST" && ev.data?.payload) {
            upsertAssistanceAlert(ev.data.payload, true);
          } else if (ev.data?.type === "ORDER_READY_FROM_KITCHEN" && ev.data?.payload) {
            const p = ev.data.payload;
            tableOrdersStore.markKitchenCompletedByTableId(
              p.tableId || "",
              p.tableNumber,
              p.orderId,
            );
            queryClient.invalidateQueries({ queryKey: ["tables"] });
          } else if (ev.data?.type === "ORDER_DELIVERED" && ev.data?.payload) {
            tableOrdersStore.markDeliveredByOrderOrTable(ev.data.payload);
            queryClient.invalidateQueries({ queryKey: ["tables"] });
          } else if (ev.data?.type === "TABLE_PAID_AND_CLEANING") {
            tableOrdersStore.setTablePaymentStatus({
              tableId: ev.data?.tableId,
              tableNumber: ev.data?.tableNumber,
              status: "paid",
            });
            queryClient.invalidateQueries({ queryKey: ["tables"] });
          } else if (
            ev.data?.type === "TABLE_STATUS_CHANGED" ||
            ev.data?.type === "ORDER_COMPLETED_BY_CASHIER"
          ) {
            if (ev.data?.type === "ORDER_COMPLETED_BY_CASHIER" && ev.data?.payload) {
              const p = ev.data.payload;
              if (p.tableId || p.tableNumber) {
                tableOrdersStore.setTablePaymentStatus({
                  tableId: p.tableId,
                  tableNumber: p.tableNumber,
                  status: "paid",
                });
              }
            }
            queryClient.invalidateQueries({ queryKey: ["tables"] });
          }
        };
      } catch {
        // Ignore BroadcastChannel errors
      }
    }

    return () => {
      clearInterval(pollTimer);
      supabase.removeChannel(channel);
      window.removeEventListener("captain-assistance-updated", handleLocalStorageAssistanceUpdate);
      window.removeEventListener("restocash-pending-orders-cleared", onPendingClearedEvent);
      if (bc) {
        try {
          bc.close();
        } catch {
          // Ignore close error
        }
      }
    };
  }, [queryClient, toast, handleChangeTableStatus, upsertAssistanceAlert]);

  useEffect(() => {
    const channel = supabase
      .channel("tables_realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "tables" }, () => {
        queryClient.invalidateQueries({ queryKey: ["tables"] });
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [queryClient]);

  const saveTable = useMutation({
    mutationFn: async (values: {
      id?: string;
      number: number;
      name: string | null;
      capacity: number;
    }) => {
      const tableId = values.id || `tbl_local_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
      const newTableObj: Table = {
        id: tableId,
        number: values.number,
        name: values.name,
        capacity: values.capacity,
        status: "available",
      };

      try {
        if (values.id) {
          const { error } = await supabase
            .from("tables")
            .update({
              number: values.number,
              name: values.name,
              capacity: values.capacity,
            })
            .eq("id", values.id);
          if (error) console.warn("Supabase update table warning:", error);
        } else {
          const { error } = await supabase.from("tables").insert({
            id: tableId,
            number: values.number,
            name: values.name,
            capacity: values.capacity,
            status: "available",
          });
          if (error) console.warn("Supabase insert table warning:", error);
        }
      } catch (dbErr) {
        console.warn("Supabase connection failed, relying on local table storage:", dbErr);
      }

      const currentLocal = getLocalTables();
      const existingIdx = currentLocal.findIndex(
        (t) => t.id === tableId || t.number === values.number,
      );
      if (existingIdx >= 0) {
        currentLocal[existingIdx] = { ...currentLocal[existingIdx], ...newTableObj };
      } else {
        currentLocal.push(newTableObj);
      }
      saveLocalTables(currentLocal);
      return newTableObj;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["tables"] });
      setManageTableOpen(false);
      setEditingTable(null);
      toast({
        title: "تم حفظ الطاولة بنجاح",
      });
    },
    onError: (err: any) => {
      toast({
        title: "خطأ",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const deleteTable = useMutation({
    mutationFn: async (id: string) => {
      try {
        await supabase.from("tables").delete().eq("id", id);
      } catch (e) {
        console.warn("Supabase delete table failed:", e);
      }
      const currentLocal = getLocalTables().filter((t) => t.id !== id);
      saveLocalTables(currentLocal);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["tables"] });
      setDeleteConfirmOpen(false);
      setTableToDelete(null);
      setManageTableOpen(false);
      toast({
        title: "تم الحذف بنجاح",
      });
    },
    onError: (err: any) => {
      toast({
        title: "خطأ",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const handleOpenManage = (t?: Table) => {
    if (t) {
      setEditingTable(t);
      setForm({
        number: String(t.number),
        name: t.name || "",
        capacity: String(t.capacity),
      });
    } else {
      setEditingTable(null);
      setForm({ number: "", name: "", capacity: "" });
    }
    setManageTableOpen(true);
  };

  const handleSaveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.number) return;
    saveTable.mutate({
      id: editingTable?.id,
      number: Number(form.number),
      name: form.name || null,
      capacity: Number(form.capacity) || 4,
    });
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      {/* 1. Permanent Fixed Main Top Bar */}
      <AppMainNavbar />

      {/* 2. Contextual Breadcrumb Bar */}
      <AppBreadcrumbBar />

      {/* Contextual Captain Action Bar */}
      <div className="bg-card/95 backdrop-blur border-b border-border px-4 sm:px-6 py-2.5">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <UtensilsCrossed size={18} className="text-amber-500 shrink-0" />
            <div>
              <h1 className="text-sm sm:text-base font-black text-foreground leading-tight">
                {lang === "ar" ? "إدارة الصالة وطلبات الكابتن" : "Captain & Dining Hall Orders"}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Button
              size="sm"
              variant={soundMuted ? "outline" : "default"}
              onClick={handleToggleCaptainSound}
              className={`font-bold gap-1.5 h-8 text-xs shadow-2xs ${
                soundMuted
                  ? "border-rose-300 text-rose-700 hover:bg-rose-50"
                  : "bg-amber-600 hover:bg-amber-700 text-white"
              }`}
              title={lang === "ar" ? "تشغيل أو كتم صوت تنبيهات الكابتن" : "Toggle Captain Alert Sound"}
            >
              {soundMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              {soundMuted
                ? lang === "ar"
                  ? "الصوت مكتوم"
                  : "Sound Muted"
                : lang === "ar"
                  ? "التنبيه الصوتي مُفعّل"
                  : "Loud Alerts On"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => playCaptainAlertSound("call_captain", { force: true })}
              className="font-bold gap-1.5 h-8 text-xs shadow-2xs"
              title={lang === "ar" ? "اختبار صوت الجرس المرتفع" : "Test Loud Bell Sound"}
            >
              <BellRing size={14} className="text-amber-600" />
              {lang === "ar" ? "اختبار الصوت" : "Test Sound"}
            </Button>
            {tableOrders.length > 0 && (
              <Button
                size="sm"
                variant="destructive"
                onClick={handleClearAllPendingOrders}
                className="font-bold gap-1.5 h-8 text-xs shadow-2xs"
              >
                <Trash2 size={14} />
                {lang === "ar" ? "مسح الطلبات المعلقة" : "Clear Pending Orders"}
              </Button>
            )}
            <Button
              size="sm"
              onClick={handlePrintAllTablesQr}
              className="bg-slate-900 hover:bg-slate-800 text-white font-bold gap-1.5 h-8 text-xs shadow-2xs"
              data-testid="print-all-tables-qr-btn"
              title={
                lang === "ar"
                  ? "طباعة جميع رموز QR للطاولات (6 طاولات في كل صفحة)"
                  : "Print all table QR codes (6 per page)"
              }
            >
              <Printer size={14} />
              {lang === "ar" ? "طباعة QR كل الطاولات" : "Print All Tables QR"}
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setQrTableId("");
                setIsQrModalOpen(true);
              }}
              className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold gap-1.5 h-8 text-xs shadow-2xs"
            >
              <QrCode size={14} />
              {lang === "ar" ? "باركود عام للمنيو" : "General Menu QR"}
            </Button>
            <Button
              size="sm"
              onClick={() => handleOpenManage()}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold gap-1.5 h-8 text-xs shadow-2xs"
            >
              <Plus size={14} />
              {lang === "ar" ? "إضافة طاولة" : "Add Table"}
            </Button>
            <Button
              size="sm"
              variant={isEditMode ? "secondary" : "outline"}
              className={`gap-1.5 h-8 text-xs ${isEditMode ? "bg-amber-500 text-white hover:bg-amber-600 border-amber-500" : ""}`}
              onClick={() => setIsEditMode(!isEditMode)}
            >
              <Settings2 size={16} />
              {isEditMode
                ? lang === "ar"
                  ? "إنهاء التعديل"
                  : "Done Editing"
                : lang === "ar"
                  ? "تعديل الطاولات"
                  : "Edit Tables"}
            </Button>
          </div>
        </div>
      </div>

      <main className="flex-1 max-w-7xl mx-auto w-full p-3 sm:p-4 overflow-auto space-y-3">
        {activeUrgentAlertCount > 0 && (
          <div className="rounded-xl border-2 border-rose-500 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-sm">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-black bg-rose-600 text-white">
                <BellRing size={14} />
                <span>{activeUrgentAlertCount}</span>
              </span>
              <span className="text-xs sm:text-sm font-black text-rose-900 dark:text-rose-200">
                {lang === "ar"
                  ? `يوجد ${activeUrgentAlertCount} تنبيه/طلب بانتظار الاستجابة — يتكرر صوت الجرس تلقائياً كل 4.5 ثانية حتى الاستجابة`
                  : `${activeUrgentAlertCount} urgent alert(s) waiting — chime repeats every 4.5s until acknowledged`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {unconfirmedSelfOrders.map((ord: any) => {
                const ordTable = tablesList.find(
                  (t) => t.id === ord.table_id || Number(t.number) === Number(ord.table_number),
                );
                return (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => {
                      setAcknowledgedOrderIds((prev) => [...new Set([...prev, String(ord.id)])]);
                      if (ordTable) setSelectedTable(ordTable);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-xs font-black cursor-pointer hover:bg-slate-800"
                  >
                    {lang === "ar"
                      ? `فتح طلب طاولة #${ord.table_number || "?"}`
                      : `Open Table #${ord.table_number || "?"}`}
                  </button>
                );
              })}
              <Button
                size="sm"
                onClick={handleAcknowledgeAllUrgentAlerts}
                className="h-8 text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
              >
                <CheckCircle2 size={14} />
                {lang === "ar" ? "تم الاستلام / إيقاف الصوت" : "Acknowledge & Silence"}
              </Button>
            </div>
          </div>
        )}
        {assistanceAlerts.length > 0 && (
          <div className="rounded-xl border border-amber-400 bg-amber-50/90 px-3 py-2 flex flex-wrap items-center justify-between gap-2 shadow-2xs">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-black bg-amber-500 text-white">
                <BellRing size={13} />
                <span>{assistanceAlerts.length}</span>
              </span>
              {assistanceAlerts.map((alert) => {
                const isBill = alert.request_type === "request_bill";
                const matchedTable =
                  tablesList.find(
                    (t) =>
                      t.id === alert.table_id ||
                      Number(t.number) === Number(alert.table_number),
                  ) || null;
                return (
                  <div
                    key={alert.id}
                    className="inline-flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-xs font-bold shadow-2xs"
                  >
                    <span className="font-black text-slate-900">
                      {lang === "ar" ? `طاولة #${alert.table_number}` : `Table #${alert.table_number}`}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-black ${
                        isBill ? "bg-indigo-100 text-indigo-900" : "bg-amber-100 text-amber-900"
                      }`}
                    >
                      {isBill
                        ? lang === "ar"
                          ? "طلب فاتورة"
                          : "Bill Request"
                        : lang === "ar"
                          ? "استدعاء"
                          : "Call"}
                    </span>
                    {matchedTable && (
                      <button
                        type="button"
                        onClick={() => setSelectedTable(matchedTable)}
                        className="px-2 py-0.5 rounded bg-slate-900 text-white text-[10px] font-black cursor-pointer"
                      >
                        {lang === "ar" ? "فتح" : "Open"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDismissAssistanceAlert(alert.id)}
                      className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-black cursor-pointer"
                    >
                      {lang === "ar" ? "تم" : "Done"}
                    </button>
                  </div>
                );
              })}
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={handleClearAllAssistanceAlerts}
              className="h-7 text-[11px] font-black bg-white hover:bg-emerald-50 text-emerald-700 border-emerald-300 gap-1"
            >
              <CheckCircle2 size={12} />
              {lang === "ar" ? "إغلاق الكل" : "Dismiss All"}
            </Button>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5">
          {(tablesQuery.data ?? []).map((t) => {
            const activeOrder = tableOrders.find(
              (o) =>
                (o.table_id === t.id || Number(o.table_number) === Number(t.number)) &&
                (o.status === "draft" ||
                  o.status === "sent_to_cashier" ||
                  o.status === "in_checkout"),
            );
            const tableAlerts = assistanceAlerts.filter(
              (a) => a.table_id === t.id || Number(a.table_number) === Number(t.number),
            );
            const hasBillAlert = tableAlerts.some((a) => a.request_type === "request_bill");
            const hasCallAlert = tableAlerts.some((a) => a.request_type === "call_captain");
            const totalItemsCount = Array.isArray(activeOrder?.items)
              ? activeOrder.items.reduce(
                  (sum: number, line: any) => sum + Number(line?.quantity || 1),
                  0,
                )
              : 0;
            const rawCleanedNote = activeOrder?.notes
              ? String(activeOrder.notes).replace(/\[[^\]]+\]/g, "").trim()
              : "";
            const itemsSummaryText =
              Array.isArray(activeOrder?.items) && activeOrder.items.length > 0
                ? activeOrder.items
                    .map((line: any) => {
                      const rawNm = line?.item?.name_ar || line?.name_ar || "صنف";
                      const rawEn = line?.item?.name_en || line?.name_en;
                      const displayNm =
                        lang === "en"
                          ? rawEn && !/[\u0600-\u06FF]/.test(String(rawEn))
                            ? String(rawEn)
                            : translateToEnglish(rawNm)
                          : rawNm;
                      return `${displayNm} ×${line?.quantity || 1}`;
                    })
                    .join(lang === "ar" ? "، " : ", ")
                : rawCleanedNote
                  ? lang === "en"
                    ? translateToEnglish(rawCleanedNote)
                    : rawCleanedNote
                  : lang === "ar"
                    ? "مسودة محفوظة بدون أصناف"
                    : "Saved empty draft";

            const paymentNotice =
              (isMounted
                ? paymentStatusMap[`id:${t.id}`] || paymentStatusMap[`num:${t.number}`]
                : null) || null;
            const orderCurrSnap = activeOrder
              ? resolveOrderCurrencySnapshot(activeOrder, currency, exchangeRates)
              : null;

            const tableDisplayName = t.name
              ? lang === "en"
                ? translateToEnglish(t.name)
                : t.name
              : lang === "ar"
                ? `طاولة ${t.number}`
                : `Table ${t.number}`;

            const statusEnLabels: Record<string, string> = {
              available: "Available",
              occupied: "Occupied",
              reserved: "Reserved",
              cleaning: "Cleaning",
            };

            return (
              <div
                key={t.id}
                className={`h-[255px] bg-white border-2 rounded-2xl p-4 shadow-sm hover:shadow-md transition-all flex flex-col justify-between cursor-pointer relative overflow-hidden group ${
                  isEditMode
                    ? "border-amber-400 ring-2 ring-amber-400/20"
                    : tableAlerts.length > 0
                      ? "border-amber-500 ring-2 ring-amber-500/30 bg-amber-50/40"
                      : activeOrder
                        ? "border-rose-400 ring-2 ring-rose-400/20 bg-rose-50/40"
                        : statusColors[t.status]
                }`}
                onClick={() => {
                  if (isEditMode) {
                    handleOpenManage(t);
                  } else {
                    setSelectedTable(t);
                  }
                }}
              >
                <div className="absolute -right-4 -bottom-4 opacity-10 group-hover:scale-110 transition-transform pointer-events-none">
                  <UtensilsCrossed size={80} />
                </div>

                {/* Top Header Row — Fixed Height (h-9) */}
                <div className="h-9 shrink-0 flex items-center justify-between gap-2 relative z-10">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-black text-2xl text-slate-900 shrink-0">#{t.number}</span>
                    <span className="font-bold text-sm text-slate-800 truncate">
                      {tableDisplayName}
                    </span>
                    <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-white/85 border border-current shrink-0">
                      {lang === "ar" ? statusLabels[t.status] : statusEnLabels[t.status] || t.status}
                    </span>
                    {!activeOrder && paymentNotice === "paid" && (
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-emerald-600 text-white shrink-0 shadow-2xs">
                        {lang === "ar" ? "✓ تم الدفع" : "✓ Paid"}
                      </span>
                    )}
                    {hasBillAlert && (
                      <span className="text-[10px] font-black px-1.5 py-0.5 rounded-md bg-indigo-600 text-white animate-pulse shrink-0">
                        {lang === "ar" ? "🧾 فاتورة" : "🧾 Bill"}
                      </span>
                    )}
                    {hasCallAlert && !hasBillAlert && (
                      <span className="text-[10px] font-black px-1.5 py-0.5 rounded-md bg-amber-500 text-white animate-pulse shrink-0">
                        {lang === "ar" ? "🔔 استدعاء" : "🔔 Call"}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[11px] font-bold text-slate-700 bg-white/70 px-2 py-0.5 rounded-lg border border-black/10">
                      {t.capacity} {lang === "ar" ? "أفراد" : "pax"}
                    </span>
                    {isEditMode ? (
                      <div className="bg-amber-100 text-amber-700 p-1.5 rounded-lg">
                        <Settings2 size={15} />
                      </div>
                    ) : (
                      <button
                        type="button"
                        title={lang === "ar" ? "باركود هذه الطاولة" : "QR for this table"}
                        onClick={(e) => {
                          e.stopPropagation();
                          setQrTableId(t.id);
                          setIsQrModalOpen(true);
                        }}
                        className="p-1.5 rounded-lg bg-white/90 hover:bg-indigo-50 text-indigo-600 border border-indigo-200 transition-colors cursor-pointer"
                      >
                        <QrCode size={15} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Middle Content Box — Strictly Fixed Height (h-[120px]) so all Table Cards have identical height */}
                {activeOrder ? (
                  <div className="h-[120px] shrink-0 relative z-10 p-2.5 rounded-xl bg-white/95 border border-slate-200 shadow-2xs flex flex-col justify-between overflow-hidden">
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        className={`text-[11px] font-black px-2 py-0.5 rounded-md truncate ${
                          activeOrder.is_self_order
                            ? "bg-indigo-100 text-indigo-900"
                            : "bg-amber-100 text-amber-900"
                        }`}
                      >
                        {activeOrder.is_self_order
                          ? lang === "ar"
                            ? "طلب عميل QR 🔔"
                            : "QR Customer Order 🔔"
                          : totalItemsCount > 0
                            ? lang === "ar"
                              ? `طلب بالطاولة (${totalItemsCount})`
                              : `Table Order (${totalItemsCount})`
                            : lang === "ar"
                              ? "مسودة 📝"
                              : "Draft 📝"}
                      </span>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-black text-xs text-slate-900 tabular-nums">
                          {orderCurrSnap
                            ? formatOrderAmount(
                                Number(activeOrder.total ?? 0),
                                orderCurrSnap.paymentCurrency,
                                orderCurrSnap.paymentExchangeRate,
                                lang,
                              )
                            : formatPrice(Number(activeOrder.total ?? 0))}
                        </span>
                        {orderCurrSnap && (
                          <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700">
                            {orderCurrSnap.paymentCurrency}
                            {orderCurrSnap.paymentCurrency !== "USD"
                              ? ` ×${orderCurrSnap.paymentExchangeRate}`
                              : ""}
                          </span>
                        )}
                        <button
                          type="button"
                          title={lang === "ar" ? "إلغاء ومسح الطلب" : "Cancel Order"}
                          onClick={(e) => handleCancelSingleTableOrder(t, activeOrder, e)}
                          className="p-1 rounded-md bg-rose-50 hover:bg-rose-600 text-rose-600 hover:text-white border border-rose-200 transition-colors cursor-pointer"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>

                    <div className="text-[11px] font-bold text-slate-700 truncate">
                      {itemsSummaryText}
                    </div>

                    {/* Status / Live Oven Timer Strip */}
                    {activeOrder.sentToKitchen && !activeOrder.kitchenCompleted ? (
                      <div className="h-7 flex justify-between items-center bg-orange-100 border border-orange-300 px-2 rounded-lg">
                        <span className="text-[11px] font-black text-orange-900 truncate">
                          {lang === "ar" ? "في الفرن/المطبخ 👨‍🍳" : "In Kitchen/Oven 👨‍🍳"}
                        </span>
                        <OrderTimer
                          createdAt={activeOrder.kitchen_started_at || activeOrder.created_at}
                        />
                      </div>
                    ) : activeOrder.delivered_at ? (
                      <div className="h-7 flex justify-between items-center bg-teal-100 border border-teal-300 px-2 rounded-lg">
                        <span className="text-[11px] font-black text-teal-900 truncate">
                          {lang === "ar" ? "تم التسليم للعميل ✓" : "Delivered ✓"}
                        </span>
                        <span className="text-[10px] font-bold text-teal-800">
                          {activeOrder.status === "sent_to_cashier" || activeOrder.sentToCashier
                            ? lang === "ar"
                              ? "في انتظار الدفع 💰"
                              : "Awaiting Payment 💰"
                            : lang === "ar"
                              ? "جاهز للتحصيل"
                              : "Ready to Pay"}
                        </span>
                      </div>
                    ) : activeOrder.kitchenCompleted ? (
                      <div className="h-7 flex justify-between items-center bg-emerald-100 border border-emerald-300 px-1.5 rounded-lg gap-1">
                        <span className="text-[11px] font-black text-emerald-900 truncate">
                          {lang === "ar" ? "جاهز من الفرن ✅" : "Kitchen Ready ✅"}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => handleConfirmCustomerDelivery(t, activeOrder, e)}
                          className="px-2 py-0.5 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-black shrink-0 cursor-pointer"
                        >
                          {lang === "ar" ? "تأكيد التسليم" : "Confirm Delivery"}
                        </button>
                      </div>
                    ) : activeOrder.status === "sent_to_cashier" ||
                      activeOrder.status === "in_checkout" ||
                      activeOrder.sentToCashier ? (
                      <div className="h-7 flex justify-between items-center bg-emerald-50 border border-emerald-300 px-2 rounded-lg">
                        <span className="text-[11px] font-black text-emerald-800 truncate">
                          {lang === "ar"
                            ? "في انتظار الدفع 💰 (مرسل للكاشير)"
                            : "Awaiting Payment 💰 (Sent to Cashier)"}
                        </span>
                      </div>
                    ) : (
                      <div className="h-7 flex items-center justify-center bg-indigo-50 border border-indigo-200 px-2 rounded-lg text-[11px] font-extrabold text-indigo-800">
                        {lang === "ar"
                          ? "اضغط لفتح الطلب (للمطبخ / للكاشير)"
                          : "Tap to open order (Kitchen / Cashier)"}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="h-[120px] shrink-0 relative z-10 px-3 rounded-xl border border-dashed border-current/25 bg-white/45 flex flex-col items-center justify-center text-center gap-1">
                    {paymentNotice === "paid" ? (
                      <>
                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-600 text-white text-xs font-black shadow-2xs">
                          {lang === "ar" ? "✓ تم الدفع" : "✓ Paid"}
                        </span>
                        <span className="text-xs font-bold text-slate-700">
                          {t.status === "cleaning"
                            ? lang === "ar"
                              ? "الطاولة قيد التنظيف بعد الدفع"
                              : "Table cleaning after payment"
                            : lang === "ar"
                              ? "تم تحصيل الفاتورة بالكاشير"
                              : "Bill settled at Cashier"}
                        </span>
                        <span className="text-[10px] font-semibold text-slate-600">
                          {lang === "ar"
                            ? "اضغط على الطاولة لإضافة طلب جديد"
                            : "Tap table to start a new order"}
                        </span>
                      </>
                    ) : (
                      <>
                        <UtensilsCrossed size={18} className=" opacity-50" />
                        <span className="text-xs font-bold text-slate-700">
                          {lang === "ar" ? "لا يوجد طلب حالي على الطاولة" : "No active order on table"}
                        </span>
                        <span className="text-[10px] font-semibold text-slate-600">
                          {lang === "ar"
                            ? "اضغط على الطاولة لإضافة طلب جديد"
                            : "Tap table to start a new order"}
                        </span>
                      </>
                    )}
                  </div>
                )}

                {/* Bottom Manual Table Status Control — Fixed Height (h-9) */}
                {!isEditMode ? (
                  <div
                    className="h-9 shrink-0 pt-1.5 border-t border-black/10 relative z-10 flex items-center gap-1.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {(
                      [
                        {
                          key: "available",
                          label: lang === "ar" ? "متاح" : "Available",
                          activeCls: "bg-emerald-600 text-white border-emerald-600",
                        },
                        {
                          key: "occupied",
                          label: lang === "ar" ? "مشغول" : "Occupied",
                          activeCls: "bg-rose-600 text-white border-rose-600",
                        },
                        {
                          key: "cleaning",
                          label: lang === "ar" ? "تنظيف" : "Cleaning",
                          activeCls: "bg-sky-600 text-white border-sky-600",
                        },
                      ] as const
                    ).map((st) => {
                      const isActive = t.status === st.key;
                      return (
                        <button
                          key={st.key}
                          type="button"
                          onClick={(e) => handleChangeTableStatus(t, st.key, e)}
                          className={`flex-1 h-7 rounded-lg text-[11px] font-black border transition-all cursor-pointer ${
                            isActive
                              ? `${st.activeCls} shadow-2xs`
                              : "bg-white/85 hover:bg-white text-slate-700 border-slate-300"
                          }`}
                        >
                          {st.label}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="h-9 shrink-0 pt-1.5 border-t border-amber-300/60 relative z-10 flex items-center justify-center text-xs font-black text-amber-800">
                    {lang === "ar"
                      ? "اضغط لتعديل بيانات أو حذف الطاولة"
                      : "Tap to edit or delete table"}
                  </div>
                )}
              </div>
            );
          })}

          {isEditMode && (
            <div
              className="h-[255px] bg-slate-100 border-2 border-dashed border-slate-300 rounded-2xl p-4 shadow-sm hover:shadow-md hover:bg-slate-200 hover:border-slate-400 transition-all flex flex-col items-center justify-center cursor-pointer"
              onClick={() => handleOpenManage()}
            >
              <div className="bg-white p-3 rounded-full shadow-sm mb-2 text-slate-600">
                <Plus size={24} />
              </div>
              <span className="font-bold text-slate-700">
                {lang === "ar" ? "إضافة طاولة" : "Add Table"}
              </span>
            </div>
          )}

          {tablesQuery.data?.length === 0 && !isEditMode && (
            <div className="col-span-full py-12 text-center text-slate-500 font-bold">
              {lang === "ar"
                ? "لا توجد طاولات مضافة في النظام حالياً"
                : "No tables added to the system"}
            </div>
          )}
        </div>
      </main>

      {selectedTable && (
        <TableOrderModal
          table={selectedTable}
          isOpen={true}
          onClose={() => setSelectedTable(null)}
          onOrderSent={() => setSelectedTable(null)}
          onChangeTableStatus={(status) => {
            handleChangeTableStatus(selectedTable, status);
            setSelectedTable((prev) => (prev ? { ...prev, status } : null));
          }}
        />
      )}

      {/* Manage Table Dialog */}
      <Dialog open={manageTableOpen} onOpenChange={setManageTableOpen}>
        <DialogContent className="sm:max-w-[425px]" dir={lang === "ar" ? "rtl" : "ltr"}>
          <DialogHeader>
            <DialogTitle>
              {editingTable
                ? lang === "ar"
                  ? "تعديل الطاولة"
                  : "Edit Table"
                : lang === "ar"
                  ? "إضافة طاولة جديدة"
                  : "Add New Table"}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSaveSubmit} className="space-y-4 py-4">
            <div className="space-y-2 text-right">
              <Label className="font-bold">
                {lang === "ar" ? "رقم الطاولة *" : "Table Number *"}
              </Label>
              <Input
                type="number"
                required
                value={form.number}
                onChange={(e) => setForm((s) => ({ ...s, number: e.target.value }))}
                className="text-right"
              />
            </div>

            <div className="space-y-2 text-right">
              <Label className="font-bold">
                {lang === "ar" ? "اسم الطاولة (اختياري)" : "Table Name (Optional)"}
              </Label>
              <Input
                value={form.name}
                onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))}
                placeholder={lang === "ar" ? "مثال: طاولة العائلات 1" : "e.g. Family Table 1"}
                className="text-right"
              />
            </div>

            <div className="space-y-2 text-right">
              <Label className="font-bold">
                {lang === "ar" ? "السعة (أفراد) *" : "Capacity (Pax) *"}
              </Label>
              <Input
                type="number"
                required
                value={form.capacity}
                onChange={(e) => setForm((s) => ({ ...s, capacity: e.target.value }))}
                className="text-right"
              />
            </div>

            <DialogFooter className="pt-4 flex items-center justify-between sm:justify-between w-full">
              {editingTable ? (
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => {
                    setTableToDelete(editingTable);
                    setDeleteConfirmOpen(true);
                  }}
                  className="gap-2"
                >
                  <Trash2 size={16} />
                  {lang === "ar" ? "حذف" : "Delete"}
                </Button>
              ) : (
                <div></div>
              )}

              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => setManageTableOpen(false)}>
                  {lang === "ar" ? "إلغاء" : "Cancel"}
                </Button>
                <Button type="submit" disabled={saveTable.isPending} className="gap-2">
                  <Save size={16} />
                  {lang === "ar" ? "حفظ" : "Save"}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <AlertDialogContent dir={lang === "ar" ? "rtl" : "ltr"}>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-right">
              {lang === "ar" ? "تأكيد الحذف" : "Confirm Deletion"}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-right">
              {lang === "ar"
                ? `هل أنت متأكد من حذف الطاولة رقم ${tableToDelete?.number}؟ لا يمكن التراجع عن هذا الإجراء.`
                : `Are you sure you want to delete table #${tableToDelete?.number}? This action cannot be undone.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-row-reverse sm:justify-start">
            <AlertDialogCancel>{lang === "ar" ? "تراجع" : "Cancel"}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive hover:bg-destructive/90 text-white mr-2"
              disabled={deleteTable.isPending}
              onClick={() => {
                if (tableToDelete) deleteTable.mutate(tableToDelete.id);
              }}
            >
              {lang === "ar" ? "نعم، احذف" : "Yes, Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Self-Ordering QR Code Generator */}
      <Dialog open={isQrModalOpen} onOpenChange={setIsQrModalOpen}>
        <DialogContent
          dir={lang === "ar" ? "rtl" : "ltr"}
          className="sm:max-w-3xl bg-white p-4 rounded-2xl"
        >
          <DialogHeader className={lang === "ar" ? "text-right" : "text-left"}>
            <DialogTitle className="flex items-center gap-2 text-base font-black">
              <QrCode className="text-indigo-600" size={18} />
              {lang === "ar" ? "باركود الطلب الذاتي" : "Self-Ordering QR Code"}
            </DialogTitle>
          </DialogHeader>

          {(() => {
            const selectedT = tablesList.find((t) => t.id === qrTableId);
            const displayedTableNumber = selectedT ? selectedT.number : "";
            const displayedTableName = selectedT?.name || "";
            const cleanBaseUrl = (customBaseUrl || DEFAULT_CUSTOMER_MENU_URL)
              .trim()
              .replace(/\/+$/, "")
              .replace(/\/menu$/i, "");

            const effectiveQrRate =
              qrCurrency === "USD"
                ? 1
                : Number(qrExchangeRate) > 0
                  ? Number(qrExchangeRate)
                  : Number(exchangeRates?.[qrCurrency as keyof typeof exchangeRates] || 1);

            const params = new URLSearchParams();
            params.set("page", "menu");
            if (selectedT) {
              params.set("tableId", selectedT.id);
              params.set("table", String(selectedT.number));
              if (displayedTableName) params.set("tableName", displayedTableName);
              if (qrZone.trim()) params.set("zone", qrZone.trim());
            }
            if (qrCurrency) params.set("currency", qrCurrency);
            params.set("rate", String(effectiveQrRate));
            params.set("lang", qrMenuLang);
            params.set("allowLangSwitch", qrAllowLangSwitch ? "1" : "0");
            if (qrWelcomeMessage.trim()) params.set("welcome", qrWelcomeMessage.trim());

            const isLovableHost = cleanBaseUrl.includes(".lovable.app");
            const qrUrl = isLovableHost
              ? `${cleanBaseUrl}/?${params.toString()}`
              : `${cleanBaseUrl}/menu?${params.toString()}`;
            const directPreviewPath = `/menu?${params.toString()}`;

            return (
              <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
                  <div className="md:col-span-7 space-y-2.5 print:hidden">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <Label className="text-xs font-bold text-slate-700">
                          {lang === "ar" ? "رابط المنصة" : "Domain URL"}
                        </Label>
                        {typeof window !== "undefined" &&
                          window.location.origin &&
                          !window.location.origin.includes("localhost") && (
                            <button
                              type="button"
                              onClick={() => {
                                setCustomBaseUrl(DEFAULT_CUSTOMER_MENU_URL);
                                window.localStorage.setItem("restocash_qr_base_url_v1", DEFAULT_CUSTOMER_MENU_URL);
                              }}
                              className="text-[11px] font-bold text-indigo-600 hover:underline cursor-pointer"
                            >
                              {lang === "ar" ? "استخدام الرابط الحالي" : "Use current domain"}
                            </button>
                          )}
                      </div>
                      <Input
                        value={customBaseUrl}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCustomBaseUrl(val);
                          if (typeof window !== "undefined") {
                            window.localStorage.setItem(
                              "restocash_qr_base_url_v1",
                              val.trim().replace(/\/+$/, ""),
                            );
                          }
                        }}
                        placeholder="https://jupa-sep.vercel.app"
                        className="h-8 text-xs font-mono"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-xs font-bold text-slate-700">
                          {lang === "ar" ? "وجهة الباركود" : "QR Destination"}
                        </Label>
                        <div className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 flex items-center text-xs font-bold text-slate-700">
                          {selectedT
                            ? (lang === "ar" ? `طاولة #${selectedT.number} — ${displayedTableName}` : `Table #${selectedT.number} — ${displayedTableName}`)
                            : (lang === "ar" ? "منيو عام — بدون ربط بطاولة" : "General menu — no table assigned")}
                        </div>
                      </div>

                      {selectedT && <div className="space-y-1">
                        <Label className="text-xs font-bold text-slate-700">
                          {lang === "ar" ? "القسم" : "Zone"}
                        </Label>
                        <Input
                          list="captain-qr-zones"
                          value={qrZone}
                          onChange={(e) => setQrZone(e.target.value)}
                          placeholder={lang === "ar" ? "الصالة الداخلية" : "Indoor Hall"}
                          className="h-8 text-xs font-semibold"
                        />
                        <datalist id="captain-qr-zones">
                          <option value="الصالة الداخلية" />
                          <option value="التراس الخارجي" />
                          <option value="قسم العائلات" />
                          <option value="الحديقة" />
                          <option value="VIP" />
                        </datalist>
                      </div>}
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div className="space-y-1">
                        <Label className="text-xs font-bold text-slate-700">
                          {lang === "ar" ? "اللغة" : "Language"}
                        </Label>
                        <select
                          value={qrMenuLang}
                          onChange={(e) => {
                            const nextLang = e.target.value as "ar" | "en";
                            setQrMenuLang(nextLang);
                            if (
                              nextLang === "en" &&
                              qrWelcomeMessage === "أهلاً بك! يمكنك الطلب الآن."
                            ) {
                              setQrWelcomeMessage("Welcome! Scan to order directly.");
                            } else if (
                              nextLang === "ar" &&
                              qrWelcomeMessage === "Welcome! Scan to order directly."
                            ) {
                              setQrWelcomeMessage("أهلاً بك! يمكنك الطلب الآن.");
                            }
                          }}
                          className="w-full h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold"
                        >
                          <option value="ar">{lang === "ar" ? "العربية" : "Arabic"}</option>
                          <option value="en">English</option>
                        </select>
                      </div>

                      <div className="space-y-1">
                        <Label className="text-xs font-bold text-slate-700">
                          {lang === "ar" ? "العملة" : "Currency"}
                        </Label>
                        <select
                          value={qrCurrency}
                          onChange={(e) => {
                            const nextCurr = e.target.value;
                            setQrCurrency(nextCurr);
                            if (nextCurr === "USD") {
                              setQrExchangeRate("1");
                            } else if (nextCurr === "EGP") {
                              setQrExchangeRate(String(exchangeRates?.EGP || 50));
                            } else if (nextCurr === "SSP") {
                              setQrExchangeRate(String(exchangeRates?.SSP || 100));
                            }
                          }}
                          className="w-full h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold"
                        >
                          <option value="USD">USD $</option>
                          <option value="EGP">EGP</option>
                          <option value="SSP">SSP</option>
                          <option value="SAR">SAR</option>
                          <option value="AED">AED</option>
                          <option value="EUR">EUR</option>
                        </select>
                      </div>

                      <div className="space-y-1">
                        <Label className="text-xs font-bold text-indigo-800">
                          {lang === "ar" ? "المعامل" : "Rate"}
                        </Label>
                        <Input
                          type="number"
                          step="any"
                          min="0.0001"
                          disabled={qrCurrency === "USD"}
                          value={qrCurrency === "USD" ? "1" : qrExchangeRate}
                          onChange={(e) => {
                            const val = e.target.value;
                            setQrExchangeRate(val);
                            const num = parseFloat(val);
                            if (!isNaN(num) && num > 0 && (qrCurrency === "EGP" || qrCurrency === "SSP")) {
                              updateExchangeRate(qrCurrency, num);
                            }
                          }}
                          className="h-8 text-xs font-black font-mono text-center border-indigo-300 bg-indigo-50/40"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 items-end">
                      <div className="space-y-1">
                        <Label className="text-xs font-bold text-slate-700">
                          {lang === "ar" ? "رسالة الترحيب" : "Welcome"}
                        </Label>
                        <Input
                          value={qrWelcomeMessage}
                          onChange={(e) => setQrWelcomeMessage(e.target.value)}
                          className="h-8 text-xs"
                        />
                      </div>
                      <label className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-lg px-2.5 h-8 cursor-pointer">
                        <span className="text-[11px] font-bold text-slate-700">
                          {lang === "ar" ? "تبديل اللغة للعميل" : "Language Switch"}
                        </span>
                        <input
                          type="checkbox"
                          checked={qrAllowLangSwitch}
                          onChange={(e) => setQrAllowLangSwitch(e.target.checked)}
                          className="h-3.5 w-3.5 accent-indigo-600 rounded"
                        />
                      </label>
                    </div>
                  </div>

                  <div
                    className="md:col-span-5 flex flex-col items-center justify-center p-3 bg-slate-50 rounded-xl border border-slate-200"
                    id="print-qr-area"
                  >
                    <h3 className="text-xs font-black text-slate-800 mb-0.5 text-center">
                      {qrWelcomeMessage || (qrMenuLang === "en" ? "Welcome!" : "أهلاً بك!")}
                    </h3>
                    {selectedT && (
                      <p className="text-xs font-bold text-indigo-700 mb-2" id="print-table-number">
                        {[
                          displayedTableNumber
                            ? qrMenuLang === "en"
                              ? `Table #${displayedTableNumber}`
                              : `طاولة رقم ${displayedTableNumber}`
                            : "",
                          qrZone,
                        ]
                          .filter(Boolean)
                          .join(" — ")}
                      </p>
                    )}
                    <div
                      className="bg-white p-2 rounded-xl shadow-xs border border-slate-200"
                      id="print-qr-svg"
                    >
                      <QRCodeSVG value={qrUrl} size={135} level={"M"} includeMargin={true} />
                    </div>
                    <div className="flex items-center gap-1.5 w-full mt-2 print:hidden">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          if (typeof navigator !== "undefined" && navigator.clipboard) {
                            navigator.clipboard.writeText(qrUrl);
                            toast({
                              title: lang === "ar" ? "تم نسخ رابط الباركود" : "QR Link Copied",
                            });
                          }
                        }}
                        className="flex-1 h-7 text-[11px] font-bold rounded-lg px-2"
                      >
                        {lang === "ar" ? "نسخ الرابط" : "Copy Link"}
                      </Button>
                      <Link
                        to={directPreviewPath as any}
                        className="flex-1 inline-flex items-center justify-center h-7 px-2 text-[11px] font-bold rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100"
                      >
                        {lang === "ar" ? "معاينة" : "Preview"}
                      </Link>
                    </div>
                  </div>
                </div>

                <DialogFooter className="sm:justify-between pt-2 border-t border-slate-100 flex-row gap-2">
                  <Button
                    variant="outline"
                    onClick={() => setIsQrModalOpen(false)}
                    className="print:hidden h-8 text-xs rounded-xl"
                  >
                    {lang === "ar" ? "إغلاق" : "Close"}
                  </Button>
                  <Button
                    className="bg-indigo-600 hover:bg-indigo-700 text-white gap-1.5 print:hidden h-8 text-xs rounded-xl"
                    onClick={() => window.print()}
                  >
                    <Printer size={14} />
                    {lang === "ar" ? "طباعة الباركود" : "Print QR"}
                  </Button>
                </DialogFooter>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>
      {/* Offscreen hidden container holding crisp SVG QR codes for one-click bulk A4 print (6 tables per page) */}
      <div ref={allQrContainerRef} className="hidden" aria-hidden="true">
        {tablesList
          .slice()
          .sort((a, b) => Number(a.number) - Number(b.number))
          .map((tbl) => (
            <div key={tbl.id} data-qr-table-id={tbl.id} data-table-number={tbl.number}>
              <QRCodeSVG
                value={buildTableOrderUrl(tbl)}
                size={180}
                level="M"
                includeMargin={false}
              />
            </div>
          ))}
      </div>
    </div>
  );
}
