import { toast } from "sonner";

export type CashDrawerSource = "restaurant" | "park";
export type CashDrawerPin = 0 | 1;

export interface NetworkCashDrawerSettings {
  enabled: boolean;
  host: string;
  port: number;
  drawerPin: CashDrawerPin;
}

export interface CashDrawerActionResult {
  success: boolean;
  skipped?: boolean;
  message: string;
}

export const NETWORK_CASH_DRAWER_STORAGE_KEY = "restocash_network_cash_drawer_v1";

export const DEFAULT_NETWORK_CASH_DRAWER_SETTINGS: NetworkCashDrawerSettings = {
  enabled: false,
  host: "",
  port: 9100,
  drawerPin: 0,
};

/** Only private IPv4 LAN addresses are accepted; public hosts and loopback are rejected. */
export function isPrivateLanIPv4(value: string): boolean {
  const host = String(value || "").trim();
  const octets = host.split(".");
  if (octets.length !== 4 || octets.some((part) => !/^\d{1,3}$/.test(part))) return false;

  const numbers = octets.map(Number);
  if (numbers.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [first, second] = numbers;

  return (
    first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168)
  );
}

export function normalizeNetworkCashDrawerSettings(
  input: Partial<NetworkCashDrawerSettings> | null | undefined,
): NetworkCashDrawerSettings {
  const rawPort = Number(input?.port);
  const port = Number.isInteger(rawPort) && rawPort >= 1 && rawPort <= 65535 ? rawPort : 9100;
  return {
    enabled: Boolean(input?.enabled),
    host: String(input?.host || "").trim(),
    port,
    drawerPin: Number(input?.drawerPin) === 1 ? 1 : 0,
  };
}

/** ESC/POS drawer-kick pulse. The pulse is sent to the network receipt printer. */
export function buildCashDrawerKickCommand(pin: CashDrawerPin = 0): number[] {
  return [0x1b, 0x70, pin === 1 ? 1 : 0, 0x19, 0xfa];
}

export function getNetworkCashDrawerSettings(): NetworkCashDrawerSettings {
  if (typeof window === "undefined") return { ...DEFAULT_NETWORK_CASH_DRAWER_SETTINGS };
  try {
    const raw = window.localStorage.getItem(NETWORK_CASH_DRAWER_STORAGE_KEY);
    return raw
      ? normalizeNetworkCashDrawerSettings(JSON.parse(raw))
      : { ...DEFAULT_NETWORK_CASH_DRAWER_SETTINGS };
  } catch {
    return { ...DEFAULT_NETWORK_CASH_DRAWER_SETTINGS };
  }
}

export function saveNetworkCashDrawerSettings(
  settings: Partial<NetworkCashDrawerSettings>,
): NetworkCashDrawerSettings {
  const normalized = normalizeNetworkCashDrawerSettings(settings);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(NETWORK_CASH_DRAWER_STORAGE_KEY, JSON.stringify(normalized));
    } catch (error) {
      console.warn("Could not save local cash drawer settings.", error);
    }
  }
  return normalized;
}

let localDesktopRuntimePromise: Promise<boolean> | null = null;

async function isLocalDesktopRuntime(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (!localDesktopRuntimePromise) {
    localDesktopRuntimePromise = fetch("/api/health", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return false;
        const info = await response.json().catch(() => ({}));
        return info?.mode === "windows-exe" || info?.mode === "offline-desktop";
      })
      .catch(() => false);
  }
  return localDesktopRuntimePromise;
}

/** Manual cashier action. It deliberately ignores the auto-open-after-sale toggle. */
export async function openNetworkCashDrawerManually(): Promise<CashDrawerActionResult> {
  return testNetworkCashDrawer(getNetworkCashDrawerSettings());
}

export async function testNetworkCashDrawer(
  settings: Partial<NetworkCashDrawerSettings>,
): Promise<CashDrawerActionResult> {
  const config = normalizeNetworkCashDrawerSettings(settings);

  if (!isPrivateLanIPv4(config.host)) {
    return {
      success: false,
      message: "أدخل عنوان IPv4 خاص بالشبكة المحلية، مثل 192.168.1.100.",
    };
  }

  if (!(await isLocalDesktopRuntime())) {
    return {
      success: false,
      message:
        "فتح الدرج الشبكي متاح من نسخة Windows المحلية على جهاز الكاشير، وليس من صفحة Vercel داخل المتصفح.",
    };
  }

  try {
    const response = await fetch("/api/cash-drawer/open", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        host: config.host,
        port: config.port,
        drawerPin: config.drawerPin,
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload?.ok !== true) {
      return {
        success: false,
        message: String(payload?.error || "تعذر إرسال أمر فتح الدرج إلى الطابعة الشبكية."),
      };
    }
    return {
      success: true,
      message: "تم إرسال أمر فتح الدرج إلى الطابعة الشبكية.",
    };
  } catch (error) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "تعذر الاتصال بخدمة الدرج المحلية.",
    };
  }
}

const openedSaleKeys = new Set<string>();
const inFlightSales = new Map<string, Promise<CashDrawerActionResult>>();

export async function openCashDrawerForCompletedSale(
  source: CashDrawerSource,
  saleId: string | number | null | undefined,
): Promise<CashDrawerActionResult> {
  const config = getNetworkCashDrawerSettings();
  if (!config.enabled) {
    return { success: true, skipped: true, message: "فتح الدرج التلقائي غير مفعل." };
  }

  const normalizedSaleId = String(saleId ?? "").trim();
  if (!normalizedSaleId) {
    return { success: false, message: "لم يتوفر رقم عملية البيع لمنع تكرار أمر فتح الدرج." };
  }

  const saleKey = `${source}:${normalizedSaleId}`;
  if (openedSaleKeys.has(saleKey)) {
    return { success: true, skipped: true, message: "تم التعامل مع عملية البيع مسبقًا." };
  }
  const pending = inFlightSales.get(saleKey);
  if (pending) return pending;

  const request = testNetworkCashDrawer(config)
    .then((result) => {
      if (result.success) {
        openedSaleKeys.add(saleKey);
        if (openedSaleKeys.size > 100) {
          const oldest = openedSaleKeys.values().next().value;
          if (oldest) openedSaleKeys.delete(oldest);
        }
      } else {
        toast.error(`تعذر فتح درج الكاشير: ${result.message}`);
      }
      return result;
    })
    .catch((error) => ({
      success: false,
      message: error instanceof Error ? error.message : "تعذر فتح درج الكاشير.",
    }))
    .finally(() => {
      inFlightSales.delete(saleKey);
    });

  inFlightSales.set(saleKey, request);
  return request;
}
