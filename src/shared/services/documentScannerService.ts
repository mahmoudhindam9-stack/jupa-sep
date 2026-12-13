export type ScanColorMode = "color" | "gray" | "bw";
export type PageVisualFilter = "original" | "document" | "grayscale" | "bw";

export interface ScannerDeviceInfo {
  id: string;
  name: string;
  manufacturer?: string;
  backend: "wia" | "sane";
}

export interface ScannedPageItem {
  id: string;
  name: string;
  dataUrl: string;
  originalDataUrl: string;
  mimeType: string;
  size: number;
  source: "scanner" | "camera" | "file";
  rotation: number; // 0 | 90 | 180 | 270
  filter: PageVisualFilter;
  scannedAt: string;
  deviceName?: string;
}

export interface DetectScannersResponse {
  available: boolean;
  platform?: string;
  backend?: "wia" | "sane";
  devices: ScannerDeviceInfo[];
  reason?: "no_local_bridge" | "no_scanner_found" | "error";
}

export interface HardwareScanResponse {
  ok: boolean;
  reason?: "no_local_bridge" | "no_scanner_found" | "no_page" | "scan_error";
  message?: string;
  deviceName?: string;
  pages: ScannedPageItem[];
}

export function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) return dataUrl.length;
  const base64Len = dataUrl.length - commaIdx - 1;
  return Math.max(0, Math.round((base64Len * 3) / 4));
}

export function createScannedPageFromDataUrl(
  dataUrl: string,
  options?: {
    id?: string;
    name?: string;
    mimeType?: string;
    source?: "scanner" | "camera" | "file";
    deviceName?: string;
    pageNumber?: number;
  },
): ScannedPageItem {
  const nowIso = new Date().toISOString();
  const mimeMatch = /^data:([^;]+);/i.exec(dataUrl);
  const mimeType = options?.mimeType || mimeMatch?.[1] || "image/png";
  const pageIdx = options?.pageNumber || 1;
  return {
    id: options?.id || `scan-pg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: options?.name || `مستند-ممسوح-${pageIdx}.${mimeType.includes("jpeg") ? "jpg" : "png"}`,
    dataUrl,
    originalDataUrl: dataUrl,
    mimeType,
    size: estimateDataUrlBytes(dataUrl),
    source: options?.source || "scanner",
    rotation: 0,
    filter: "original",
    scannedAt: nowIso,
    deviceName: options?.deviceName,
  };
}

/**
 * Probes the desktop local server bridge for physically connected USB/network scanners (WIA / SANE).
 */
export async function detectLocalScanners(): Promise<DetectScannersResponse> {
  if (typeof window === "undefined" || typeof fetch !== "function") {
    return { available: false, devices: [], reason: "no_local_bridge" };
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch("/api/scanner/devices", {
      method: "GET",
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) {
      return { available: false, devices: [], reason: "no_local_bridge" };
    }
    const contentType = res.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) {
      return { available: false, devices: [], reason: "no_local_bridge" };
    }
    const data = await res.json();
    const devices: ScannerDeviceInfo[] = Array.isArray(data?.devices) ? data.devices : [];
    return {
      available: true,
      platform: data?.platform,
      backend: data?.backend,
      devices,
      reason: devices.length === 0 ? "no_scanner_found" : undefined,
    };
  } catch {
    return { available: false, devices: [], reason: "no_local_bridge" };
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Triggers an automatic physical scan (single page or multi-page ADF batch) via the local desktop scanner bridge.
 */
export async function triggerHardwareScan(options?: {
  deviceId?: string;
  mode?: ScanColorMode;
  dpi?: number;
  batchAdf?: boolean;
  startPageIndex?: number;
}): Promise<HardwareScanResponse> {
  if (typeof window === "undefined" || typeof fetch !== "function") {
    return {
      ok: false,
      reason: "no_local_bridge",
      message: "Local scanner bridge is unavailable in this environment.",
      pages: [],
    };
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), options?.batchAdf ? 120000 : 75000);
  try {
    const res = await fetch("/api/scanner/scan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      signal: controller.signal,
      body: JSON.stringify({
        deviceId: options?.deviceId || "",
        mode: options?.mode || "color",
        dpi: options?.dpi || 200,
        batchAdf: Boolean(options?.batchAdf),
      }),
    });
    const contentType = res.headers.get("content-type") || "";
    if (!res.ok || !contentType.includes("application/json")) {
      return {
        ok: false,
        reason: "no_local_bridge",
        message: "Local desktop scanner service is not running on this host.",
        pages: [],
      };
    }
    const data = await res.json();
    if (!data?.ok || !Array.isArray(data?.pages) || data.pages.length === 0) {
      return {
        ok: false,
        reason: data?.reason || "no_scanner_found",
        message: data?.message || "No connected scanner was found.",
        pages: [],
      };
    }
    const baseIdx = Math.max(1, options?.startPageIndex || 1);
    const pages: ScannedPageItem[] = data.pages.map((p: any, idx: number) =>
      createScannedPageFromDataUrl(String(p.dataUrl || ""), {
        id: p.id,
        name: p.name || `مستند-سكانر-${baseIdx + idx}.png`,
        mimeType: p.mimeType || "image/png",
        source: "scanner",
        deviceName: p.deviceName || data.deviceName,
        pageNumber: baseIdx + idx,
      }),
    );
    return {
      ok: true,
      deviceName: data.deviceName,
      pages,
    };
  } catch (err) {
    return {
      ok: false,
      reason: "no_local_bridge",
      message: err instanceof Error ? err.message : "Could not reach local scanner bridge.",
      pages: [],
    };
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Applies rotation (0/90/180/270) and visual enhancement filter (original/document/grayscale/bw)
 * to a scanned image data URL using HTML5 Canvas.
 */
export async function applyImageTransformsToDataUrl(
  sourceDataUrl: string,
  rotation: number,
  filter: PageVisualFilter,
): Promise<string> {
  if (typeof document === "undefined") return sourceDataUrl;
  const normalizedRot = ((rotation % 360) + 360) % 360;
  if (normalizedRot === 0 && filter === "original") {
    return sourceDataUrl;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const swapAxes = normalizedRot === 90 || normalizedRot === 270;
        const maxDim = 1800;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const drawW = Math.max(1, Math.round(img.width * scale));
        const drawH = Math.max(1, Math.round(img.height * scale));

        const canvas = document.createElement("canvas");
        canvas.width = swapAxes ? drawH : drawW;
        canvas.height = swapAxes ? drawW : drawH;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(sourceDataUrl);
          return;
        }

        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        ctx.save();
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate((normalizedRot * Math.PI) / 180);
        ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();

        if (filter !== "original") {
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const d = imageData.data;
          for (let i = 0; i < d.length; i += 4) {
            const r = d[i];
            const g = d[i + 1];
            const b = d[i + 2];
            if (filter === "grayscale") {
              const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
              d[i] = lum;
              d[i + 1] = lum;
              d[i + 2] = lum;
            } else if (filter === "bw") {
              const lum = 0.299 * r + 0.587 * g + 0.114 * b;
              const bw = lum > 158 ? 255 : 0;
              d[i] = bw;
              d[i + 1] = bw;
              d[i + 2] = bw;
            } else if (filter === "document") {
              // Document clarity boost: brighten paper background + deepen ink contrast
              const factor = 1.28;
              d[i] = Math.min(255, Math.max(0, Math.round((r - 128) * factor + 142)));
              d[i + 1] = Math.min(255, Math.max(0, Math.round((g - 128) * factor + 142)));
              d[i + 2] = Math.min(255, Math.max(0, Math.round((b - 128) * factor + 142)));
            }
          }
          ctx.putImageData(imageData, 0, 0);
        }

        resolve(canvas.toDataURL("image/jpeg", 0.9));
      } catch {
        resolve(sourceDataUrl);
      }
    };
    img.onerror = () => resolve(sourceDataUrl);
    img.src = sourceDataUrl;
  });
}

/**
 * Stitches multiple scanned pages vertically into a single crisp composite image
 * for single-image fields (e.g. Lease Contract image / Handover doc) so existing viewers & printouts work seamlessly.
 */
export async function stitchPagesIntoSingleImage(pages: ScannedPageItem[]): Promise<string> {
  if (pages.length === 0) return "";
  if (pages.length === 1 || typeof document === "undefined") {
    return pages[0].dataUrl;
  }

  const loadedImages = await Promise.all(
    pages.map(
      (p) =>
        new Promise<HTMLImageElement | null>((resolve) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => resolve(null);
          img.src = p.dataUrl;
        }),
    ),
  );
  const validImages = loadedImages.filter(Boolean) as HTMLImageElement[];
  if (validImages.length === 0) return pages[0].dataUrl;
  if (validImages.length === 1) return pages[0].dataUrl;

  const targetWidth = 1200;
  const gap = 24;
  const scaledHeights = validImages.map((img) =>
    Math.max(100, Math.round((img.height / Math.max(1, img.width)) * targetWidth)),
  );
  const totalHeight =
    scaledHeights.reduce((sum, h) => sum + h, 0) + gap * (validImages.length - 1);

  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = Math.min(12000, totalHeight);
  const ctx = canvas.getContext("2d");
  if (!ctx) return pages[0].dataUrl;

  ctx.fillStyle = "#e2e8f0";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  let y = 0;
  validImages.forEach((img, idx) => {
    const h = scaledHeights[idx];
    if (y + h <= canvas.height) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, y, targetWidth, h);
      ctx.drawImage(img, 0, y, targetWidth, h);
    }
    y += h + gap;
  });

  return canvas.toDataURL("image/jpeg", 0.88);
}

/**
 * Helpers to safely store/retrieve multiple scanned data URLs inside a single string field (e.g. voucher.attachment)
 * while staying 100% backwards-compatible with legacy single URL / text / single data URL attachments.
 */
const MULTI_DOC_PREFIX = "RESTOCASH_DOCS_V1:";

export function parseAttachmentFieldToList(raw?: string | null): string[] {
  const clean = String(raw || "").trim();
  if (!clean) return [];
  if (clean.startsWith(MULTI_DOC_PREFIX)) {
    try {
      const parsed = JSON.parse(clean.slice(MULTI_DOC_PREFIX.length));
      if (Array.isArray(parsed)) {
        return parsed.map((v) => String(v || "").trim()).filter(Boolean);
      }
    } catch {
      return [];
    }
  }
  return [clean];
}

export function serializeAttachmentListToField(items: string[]): string {
  const cleaned = items.map((v) => String(v || "").trim()).filter(Boolean);
  if (cleaned.length === 0) return "";
  if (cleaned.length === 1) return cleaned[0];
  return `${MULTI_DOC_PREFIX}${JSON.stringify(cleaned)}`;
}

export function dataUrlToFile(dataUrl: string, fileName = "scanned-document.png"): File {
  const [header, base64] = dataUrl.split(",");
  const mimeMatch = /data:([^;]+);/i.exec(header || "");
  const mime = mimeMatch?.[1] || "image/png";
  const binary = atob(base64 || "");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], fileName, { type: mime });
}
