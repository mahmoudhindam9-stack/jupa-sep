import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FilePlus2,
  Files,
  FolderUp,
  Loader2,
  Maximize2,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ScanLine,
  SlidersHorizontal,
  Trash2,
  X,
  XCircle,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { toast } from "sonner";
import { translator } from "@/shared/services/translationService";
import {
  applyImageTransformsToDataUrl,
  createScannedPageFromDataUrl,
  detectLocalScanners,
  triggerHardwareScan,
  type PageVisualFilter,
  type ScanColorMode,
  type ScannedPageItem,
  type ScannerDeviceInfo,
} from "@/shared/services/documentScannerService";

export interface DocumentScannerModalProps {
  open: boolean;
  onClose: () => void;
  /** Called when the user clicks "تم الانتهاء" (Finish) with the final ordered pages */
  onFinish: (pages: ScannedPageItem[]) => void;
  /** Optional title context (e.g. "سند صرف", "قيد محاسبي", "عقد إيجار") */
  documentContextLabel?: string;
  /** Optional pre-loaded pages when editing already-scanned documents */
  initialPages?: ScannedPageItem[];
  /** Auto-trigger physical scanner immediately on open when no initialPages are given (default: true) */
  autoScanOnOpen?: boolean;
  /** Allow scanning multiple pages into one file (default: true) */
  allowMultiPage?: boolean;
}

export const DocumentScannerModal: React.FC<DocumentScannerModalProps> = ({
  open,
  onClose,
  onFinish,
  documentContextLabel,
  initialPages,
  autoScanOnOpen = true,
  allowMultiPage = true,
}) => {
  const [isEn, setIsEn] = useState(() => translator.getLanguage() === "en");
  const dir = isEn ? "ltr" : "rtl";

  useEffect(() => {
    return translator.subscribe((nextLang) => {
      setIsEn(nextLang === "en");
    });
  }, []);

  const [pages, setPages] = useState<ScannedPageItem[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [devices, setDevices] = useState<ScannerDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState("");
  const [isDetectingScanners, setIsDetectingScanners] = useState(false);
  const [scanMode, setScanMode] = useState<ScanColorMode>("color");
  const [scanDpi, setScanDpi] = useState<number>(200);
  const [isScanning, setIsScanning] = useState(false);
  const [scanStatusText, setScanStatusText] = useState<string>("");
  const [bridgeReason, setBridgeReason] = useState<string | null>(null);
  const [isTransforming, setIsTransforming] = useState(false);
  const [showEditTools, setShowEditTools] = useState(false);
  const [zoomPercent, setZoomPercent] = useState<number>(100);

  // Built-in Live Camera Capture inside the Scanner Studio
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileFallbackRef = useRef<HTMLInputElement | null>(null);
  const wasOpenRef = useRef(false);
  const pagesCountRef = useRef(0);
  const initialPagesRef = useRef(initialPages);

  pagesCountRef.current = pages.length;
  initialPagesRef.current = initialPages;
  const selectedDeviceIdRef = useRef(selectedDeviceId);
  selectedDeviceIdRef.current = selectedDeviceId;

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOpen(false);
  }, []);

  const refreshConnectedScanners = useCallback(async () => {
    setIsDetectingScanners(true);
    try {
      const detected = await detectLocalScanners();
      const availableDevices = Array.isArray(detected.devices) ? detected.devices : [];
      setDevices(availableDevices);
      setSelectedDeviceId((current) =>
        availableDevices.some((device) => device.id === current)
          ? current
          : availableDevices[0]?.id || "",
      );
      setBridgeReason(
        !detected.available
          ? "no_local_bridge"
          : availableDevices.length === 0
            ? "no_scanner_found"
            : null,
      );
      return { ...detected, devices: availableDevices };
    } catch {
      setDevices([]);
      setSelectedDeviceId("");
      setBridgeReason("no_local_bridge");
      return { available: false, devices: [], reason: "no_local_bridge" as const };
    } finally {
      setIsDetectingScanners(false);
    }
  }, []);

  const runPhysicalScan = useCallback(
    async (opts: { replaceExisting?: boolean; batchAdf?: boolean; deviceIdOverride?: string }) => {
      stopCamera();
      setIsScanning(true);
      setBridgeReason(null);
      setScanStatusText(
        opts.batchAdf
          ? isEn
            ? "Scanning multiple pages from connected scanner (ADF)..."
            : "جاري مسح عدة أوراق تلقائياً من السكانر الموصل..."
          : isEn
            ? "Scanning page automatically from connected scanner..."
            : "جاري المسح التلقائي من السكانر الموصل بالكمبيوتر...",
      );

      const startIdx = opts.replaceExisting ? 1 : pagesCountRef.current + 1;
      const res = await triggerHardwareScan({
        deviceId: opts.deviceIdOverride ?? selectedDeviceIdRef.current,
        mode: scanMode,
        dpi: scanDpi,
        batchAdf: Boolean(opts.batchAdf),
        startPageIndex: startIdx,
      });

      setIsScanning(false);
      setScanStatusText("");

      if (res.ok && res.pages.length > 0) {
        setBridgeReason(null);
        setZoomPercent(100);
        setPages((prev) => {
          const next = opts.replaceExisting ? res.pages : [...prev, ...res.pages];
          setSelectedIndex(next.length - 1);
          return next;
        });
        toast.success(
          isEn
            ? `Scanned ${res.pages.length} page(s) successfully.`
            : res.pages.length === 1
              ? "تم مسح الورقة من السكانر بنجاح."
              : `تم مسح ${res.pages.length} أوراق من السكانر بنجاح.`,
        );
      } else {
        setBridgeReason(res.reason || "no_scanner_found");
        if (res.reason === "no_scanner_found") {
          toast.error(
            isEn
              ? "No physical scanner detected on this computer. Check USB connection or use Camera/Import."
              : "لم يتم العثور على سكانر موصل بالكمبيوتر حالياً. تأكد من التوصيل أو استخدم الكاميرا / استيراد أوراق.",
          );
        }
      }
    },
    [isEn, scanDpi, scanMode, selectedDeviceId, stopCamera],
  );

  // Initialize ONLY on open transition (false -> true) so scanned/imported pages are NEVER wiped
  useEffect(() => {
    if (!open) {
      if (wasOpenRef.current) {
        stopCamera();
        wasOpenRef.current = false;
      }
      return;
    }

    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    const seed =
      Array.isArray(initialPagesRef.current) && initialPagesRef.current.length > 0
        ? initialPagesRef.current
        : [];
    setPages(seed);
    setSelectedIndex(0);
    setShowEditTools(false);
    setZoomPercent(100);
    setBridgeReason(null);
    setCameraError(null);

    let cancelled = false;
    (async () => {
      const detected = await refreshConnectedScanners();
      if (cancelled) return;
      const preferredId = detected.devices.some((device) => device.id === selectedDeviceId)
        ? selectedDeviceId
        : detected.devices[0]?.id || "";

      if (seed.length === 0 && autoScanOnOpen) {
        if (!detected.available) {
          setBridgeReason("no_local_bridge");
          return;
        }
        if (detected.devices.length === 0) {
          setBridgeReason("no_scanner_found");
          return;
        }
        await runPhysicalScan({
          replaceExisting: true,
          batchAdf: false,
          deviceIdOverride: preferredId,
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, autoScanOnOpen, refreshConnectedScanners, runPhysicalScan, selectedDeviceId, stopCamera]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        stopCamera();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, onClose, stopCamera]);

  if (!open || typeof document === "undefined") return null;

  const currentPage = pages[selectedIndex] || null;

  // Action: تجاهل (Discard current scanned page without closing the studio)
  const handleDiscardCurrent = () => {
    if (!currentPage) return;
    setPages((prev) => {
      const next = prev.filter((_, idx) => idx !== selectedIndex);
      setSelectedIndex(Math.max(0, Math.min(selectedIndex, next.length - 1)));
      return next;
    });
    toast.info(isEn ? "Scanned page discarded." : "تم تجاهل الورقة الممسوحة.");
  };

  // Action: حذف (Delete specific page by index)
  const handleDeletePageAt = (indexToDelete: number) => {
    setPages((prev) => {
      const next = prev.filter((_, idx) => idx !== indexToDelete);
      setSelectedIndex((curr) => {
        if (next.length === 0) return 0;
        if (curr >= next.length) return next.length - 1;
        return curr;
      });
      return next;
    });
    toast.info(isEn ? "Page deleted." : "تم حذف الصفحة.");
  };

  // Action: مسح جديد (Clear all & perform a brand new scan)
  const handleNewFreshScan = () => {
    setPages([]);
    setSelectedIndex(0);
    setZoomPercent(100);
    void runPhysicalScan({ replaceExisting: true, batchAdf: false });
  };

  // Retry must rediscover the physical device first. This handles scanners that were
  // powered on or connected after the document scanner window was opened.
  const handleRetryPhysicalScanner = async () => {
    setPages([]);
    setSelectedIndex(0);
    setZoomPercent(100);
    const detected = await refreshConnectedScanners();
    if (!detected.available || detected.devices.length === 0) {
      toast.error(
        isEn
          ? "No scanner is available through the local desktop scanner service."
          : "لم يتم العثور على سكانر. تأكد من تشغيله وتوصيله ثم اضغط إعادة البحث.",
      );
      return;
    }
    const preferred =
      detected.devices.find((device) => device.id === selectedDeviceId) || detected.devices[0];
    if (!preferred) return;
    setSelectedDeviceId(preferred.id);
    await runPhysicalScan({
      replaceExisting: true,
      batchAdf: false,
      deviceIdOverride: preferred.id,
    });
  };

  // Action: إضافة ورقة لهذا الملف (Scan & append one more sheet)
  const handleAddPageFromScanner = () => {
    void runPhysicalScan({ replaceExisting: false, batchAdf: false });
  };

  // Action: مسح ملف (عدة أوراق) (Batch ADF multi-page scan)
  const handleBatchMultiPageScan = () => {
    void runPhysicalScan({ replaceExisting: false, batchAdf: true });
  };

  // Action: تعديل (Rotate / Enhance Filter on selected page)
  const handleTransformCurrentPage = async (nextRotation: number, nextFilter: PageVisualFilter) => {
    if (!currentPage) return;
    setIsTransforming(true);
    try {
      const normalizedRot = ((nextRotation % 360) + 360) % 360;
      const transformedUrl = await applyImageTransformsToDataUrl(
        currentPage.originalDataUrl,
        normalizedRot,
        nextFilter,
      );
      setPages((prev) =>
        prev.map((pg, idx) =>
          idx === selectedIndex
            ? {
                ...pg,
                rotation: normalizedRot,
                filter: nextFilter,
                dataUrl: transformedUrl,
              }
            : pg,
        ),
      );
    } finally {
      setIsTransforming(false);
    }
  };

  // Camera document capture fallback (works offline/cloud when physical USB scanner isn't attached)
  const handleOpenCameraCapture = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        isEn
          ? "Camera is unavailable on this browser. You can import scanned sheets from your device."
          : "الكاميرا غير متوفرة في هذا المتصفح. يمكنك استيراد الأوراق الممسوحة من الجهاز.",
      );
      return;
    }
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1600 },
            height: { ideal: 1200 },
          },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      streamRef.current = stream;
      setCameraOpen(true);
      window.setTimeout(() => {
        if (videoRef.current && streamRef.current) {
          videoRef.current.srcObject = streamRef.current;
          videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch {
      setCameraError(
        isEn
          ? "Camera permission denied or no camera found."
          : "تم رفض صلاحية الكاميرا أو لا توجد كاميرا متصلة.",
      );
    }
  };

  const handleCaptureCameraFrame = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
    const newPage = createScannedPageFromDataUrl(dataUrl, {
      source: "camera",
      pageNumber: pages.length + 1,
      name: isEn
        ? `scanned-camera-page-${pages.length + 1}.jpg`
        : `ورقة-ممسوحة-${pages.length + 1}.jpg`,
    });
    setZoomPercent(100);
    setPages((prev) => {
      const next = allowMultiPage ? [...prev, newPage] : [newPage];
      setSelectedIndex(next.length - 1);
      return next;
    });
    stopCamera();
    toast.success(
      isEn ? "Page captured and added to document." : "تم التقاط الورقة وإضافتها إلى الملف.",
    );
  };

  const handleImportScannedFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length === 0) return;

    const loaded = await Promise.all(
      files.map(
        (file, idx) =>
          new Promise<ScannedPageItem | null>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => {
              const result = typeof reader.result === "string" ? reader.result : "";
              if (!result) return resolve(null);
              resolve(
                createScannedPageFromDataUrl(result, {
                  name: file.name,
                  mimeType: file.type || "image/png",
                  source: "file",
                  pageNumber: pagesCountRef.current + idx + 1,
                }),
              );
            };
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(file);
          }),
      ),
    );

    const valid = loaded.filter(Boolean) as ScannedPageItem[];
    if (valid.length === 0) return;
    setZoomPercent(100);
    setPages((prev) => {
      const next = allowMultiPage ? [...prev, ...valid] : [valid[0]];
      setSelectedIndex(next.length - 1);
      return next;
    });
    toast.success(
      isEn
        ? `Added ${valid.length} scanned page(s) to file.`
        : `تمت إضافة ${valid.length} ورقة إلى الملف.`,
    );
  };

  const handleDownloadPage = (page: ScannedPageItem) => {
    const a = document.createElement("a");
    a.href = page.dataUrl;
    a.download = page.name || "scanned-document.png";
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleFinishAndApply = () => {
    if (pages.length === 0) {
      toast.error(
        isEn
          ? "Scan or add at least one page before finishing."
          : "يرجى مسح أو إضافة ورقة واحدة على الأقل قبل الضغط على تم الانتهاء.",
      );
      return;
    }
    stopCamera();
    onFinish(pages);
    onClose();
  };

  const handleCancelAll = () => {
    stopCamera();
    onClose();
  };

  // Render via Portal directly on document.body at z-[9999] with full-screen w-screen h-screen layout
  // so it works reliably even when triggered inside Radix UI <Dialog> modals and shows sheets full-page.
  return createPortal(
    <div
      dir={dir}
      lang={isEn ? "en" : "ar"}
      data-scanner-portal="true"
      className="fixed inset-0 z-[9999] flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground pointer-events-auto"
      role="dialog"
      aria-modal="true"
      aria-label={isEn ? "Full-Page Document Scanner Studio" : "الماسح الضوئي التلقائي للمستندات"}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Compact Top Studio Header */}
      <header className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border bg-card px-4 py-2.5 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-700 text-white">
            <ScanLine className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-black text-foreground truncate">
              {isEn
                ? `Document Scanner${documentContextLabel ? ` · ${documentContextLabel}` : ""}`
                : `المسح التلقائي من السكانر${documentContextLabel ? ` · ${documentContextLabel}` : ""}`}
            </h3>
            <p className="text-[11px] text-muted-foreground font-mono tabular-nums">
              {isEn
                ? `${pages.length} page(s) in file${devices.length > 0 ? ` · ${devices[0].name}` : ""}`
                : `${pages.length} ورقة في الملف الحالي${devices.length > 0 ? ` · ${devices[0].name}` : ""}`}
            </p>
          </div>
        </div>

        {/* Primary Scanning Modes + Hardware Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={isScanning}
            onClick={handleNewFreshScan}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-teal-700 px-3 text-xs font-extrabold text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {isScanning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            <span>{isEn ? "New Scan" : "مسح جديد"}</span>
          </button>

          {allowMultiPage && (
            <>
              <button
                type="button"
                disabled={isScanning}
                onClick={handleAddPageFromScanner}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-teal-600/40 bg-teal-500/10 px-2.5 text-xs font-extrabold text-teal-800 dark:text-teal-300 hover:bg-teal-500/20 disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                <span>{isEn ? "Add Page" : "إضافة ورقة للملف"}</span>
              </button>

              <button
                type="button"
                disabled={isScanning}
                onClick={handleBatchMultiPageScan}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-indigo-600/40 bg-indigo-500/10 px-2.5 text-xs font-extrabold text-indigo-800 dark:text-indigo-300 hover:bg-indigo-500/20 disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                <Files className="h-3.5 w-3.5" />
                <span>{isEn ? "Scan Multi-Page" : "مسح ملف (عدة أوراق)"}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => void handleOpenCameraCapture()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-bold text-foreground hover:bg-muted cursor-pointer whitespace-nowrap"
          >
            <Camera className="h-3.5 w-3.5 text-primary" />
            <span>{isEn ? "Camera" : "كاميرا"}</span>
          </button>

          <button
            type="button"
            onClick={() => fileFallbackRef.current?.click()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-bold text-foreground hover:bg-muted cursor-pointer whitespace-nowrap"
          >
            <FolderUp className="h-3.5 w-3.5 text-primary" />
            <span>{isEn ? "Import Sheets" : "استيراد أوراق"}</span>
          </button>
          <input
            ref={fileFallbackRef}
            type="file"
            accept="image/*,.pdf"
            multiple={allowMultiPage}
            onChange={handleImportScannedFiles}
            className="hidden"
          />

          <button
            type="button"
            disabled={isScanning || isDetectingScanners}
            onClick={() => void refreshConnectedScanners()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-teal-600/40 bg-teal-500/10 px-2.5 text-xs font-bold text-teal-800 dark:text-teal-300 hover:bg-teal-500/20 disabled:opacity-60 cursor-pointer whitespace-nowrap"
            title={isEn ? "Search connected scanners again" : "إعادة البحث عن أجهزة السكانر المتصلة"}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isDetectingScanners ? "animate-spin" : ""}`} />
            <span>{isDetectingScanners ? (isEn ? "Searching..." : "جاري البحث") : isEn ? "Find Scanner" : "بحث عن السكانر"}</span>
          </button>

          {devices.length > 0 && (
            <select
              value={selectedDeviceId}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
              disabled={isScanning}
              className="h-8 max-w-52 rounded-lg border border-border bg-background px-2 text-xs font-bold text-foreground disabled:opacity-60"
              aria-label={isEn ? "Select scanner device" : "اختيار جهاز السكانر"}
            >
              {devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          )}

          <select
            value={scanMode}
            onChange={(e) => setScanMode(e.target.value as ScanColorMode)}
            className="h-8 rounded-lg border border-border bg-background px-2 text-xs font-bold text-foreground"
            aria-label={isEn ? "Scan color mode" : "وضع ألوان المسح"}
          >
            <option value="color">{isEn ? "Color" : "ملون"}</option>
            <option value="gray">{isEn ? "Grayscale" : "رمادي"}</option>
            <option value="bw">{isEn ? "B&W" : "أبيض وأسود"}</option>
          </select>

          <select
            value={scanDpi}
            onChange={(e) => setScanDpi(Number(e.target.value))}
            className="h-8 rounded-lg border border-border bg-background px-2 font-mono text-xs font-bold text-foreground tabular-nums"
            aria-label={isEn ? "Scan resolution DPI" : "دقة المسح DPI"}
          >
            <option value={150}>150 DPI</option>
            <option value={200}>200 DPI</option>
            <option value={300}>300 DPI</option>
          </select>

          <button
            type="button"
            onClick={handleCancelAll}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
            aria-label={isEn ? "Close scanner" : "إغلاق الماسح"}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Full-Page Main Canvas + Compact Multi-Page Thumbnails Rail */}
      <div className="flex flex-1 min-h-0 flex-col md:flex-row overflow-hidden">
        {/* Full-Page Document Display Stage */}
        <div className="flex flex-1 flex-col min-h-0 bg-slate-900/95 dark:bg-slate-950 overflow-hidden">
          {isScanning ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-white">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-teal-600/20 text-teal-300">
                <Loader2 className="h-8 w-8 animate-spin" />
              </div>
              <p className="text-base font-black">{scanStatusText}</p>
              <p className="text-xs text-slate-300 max-w-md">
                {isEn
                  ? "Please keep the paper placed cleanly inside the scanner glass or feeder until transfer completes."
                  : "يرجى إبقاء الورقة داخل السكانر أو وحدة تلقيم الأوراق حتى يكتمل النقل وتظهر الورقة بملء الشاشة تلقائياً."}
              </p>
            </div>
          ) : cameraOpen ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-4 min-h-0">
              <div className="relative flex-1 w-full max-w-5xl min-h-0 overflow-hidden rounded-xl border border-slate-700 bg-black flex items-center justify-center">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className="h-full w-full object-contain"
                />
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={handleCaptureCameraFrame}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-teal-600 px-5 py-2 text-xs font-black text-white hover:bg-teal-700 cursor-pointer"
                >
                  <Camera className="h-4 w-4" />
                  <span>{isEn ? "Capture Page Now" : "التقاط الورقة الآن"}</span>
                </button>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-600 bg-slate-800 px-4 py-2 text-xs font-bold text-white hover:bg-slate-700 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                  <span>{isEn ? "Close Camera" : "إغلاق الكاميرا"}</span>
                </button>
              </div>
            </div>
          ) : currentPage ? (
            <>
              {/* Edge-to-Edge Full-Page Document Viewport */}
              <div className="relative flex flex-1 min-h-0 items-center justify-center overflow-auto p-2 sm:p-4">
                {isTransforming && (
                  <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-950/60 backdrop-blur-2xs">
                    <Loader2 className="h-8 w-8 animate-spin text-teal-400" />
                  </div>
                )}
                {currentPage.mimeType.startsWith("image/") ? (
                  <img
                    src={currentPage.dataUrl}
                    alt={currentPage.name}
                    style={
                      zoomPercent === 100
                        ? undefined
                        : {
                            width: `${zoomPercent}%`,
                            maxWidth: "none",
                            maxHeight: "none",
                          }
                    }
                    className={
                      zoomPercent === 100
                        ? "h-full w-full max-h-full max-w-full rounded bg-white object-contain shadow-2xl"
                        : "rounded bg-white object-contain shadow-2xl"
                    }
                  />
                ) : (
                  <div className="rounded-xl border border-slate-700 bg-slate-800 p-10 text-center space-y-2 text-white">
                    <Files className="mx-auto h-12 w-12 text-teal-400" />
                    <p className="text-sm font-bold">{currentPage.name}</p>
                    <p className="text-xs text-slate-300">
                      {Math.max(1, Math.round(currentPage.size / 1024))} KB
                    </p>
                  </div>
                )}
              </div>

              {/* Compact Page Navigation, Zoom & Direct Edit / Discard / Delete Controls */}
              <div className="border-t border-border bg-card px-4 py-2 space-y-2 shrink-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={selectedIndex <= 0}
                      onClick={() => setSelectedIndex((i) => Math.max(0, i - 1))}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background text-foreground hover:bg-muted disabled:opacity-40 cursor-pointer"
                      aria-label={isEn ? "Previous page" : "الصفحة السابقة"}
                    >
                      {isEn ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                    </button>
                    <span className="font-mono text-xs font-extrabold text-foreground tabular-nums px-1">
                      {isEn
                        ? `Page ${selectedIndex + 1} of ${pages.length}`
                        : `ورقة ${selectedIndex + 1} من ${pages.length}`}
                    </span>
                    <button
                      type="button"
                      disabled={selectedIndex >= pages.length - 1}
                      onClick={() => setSelectedIndex((i) => Math.min(pages.length - 1, i + 1))}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background text-foreground hover:bg-muted disabled:opacity-40 cursor-pointer"
                      aria-label={isEn ? "Next page" : "الصفحة التالية"}
                    >
                      {isEn ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
                    </button>

                    {currentPage.mimeType.startsWith("image/") && (
                      <div className="ms-2 flex items-center gap-1 border-s border-border ps-2">
                        <button
                          type="button"
                          onClick={() => setZoomPercent((z) => Math.max(50, z - 25))}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background text-foreground hover:bg-muted cursor-pointer"
                          title={isEn ? "Zoom out" : "تصغير"}
                        >
                          <ZoomOut className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setZoomPercent(100)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-background px-2 font-mono text-[11px] font-bold text-foreground hover:bg-muted cursor-pointer tabular-nums"
                          title={isEn ? "Fit full page" : "ملء الصفحة"}
                        >
                          <Maximize2 className="h-3 w-3" />
                          <span>{zoomPercent === 100 ? (isEn ? "Full Page" : "ملء الصفحة") : `${zoomPercent}%`}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setZoomPercent((z) => Math.min(250, z + 25))}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background text-foreground hover:bg-muted cursor-pointer"
                          title={isEn ? "Zoom in" : "تكبير"}
                        >
                          <ZoomIn className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {currentPage.mimeType.startsWith("image/") && (
                      <button
                        type="button"
                        onClick={() => setShowEditTools((s) => !s)}
                        className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-bold cursor-pointer ${
                          showEditTools
                            ? "border-teal-600 bg-teal-500/10 text-teal-800 dark:text-teal-300"
                            : "border-border bg-background text-foreground hover:bg-muted"
                        }`}
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        <span>{isEn ? "Edit Page" : "تعديل الورقة"}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleDownloadPage(currentPage)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-xs font-bold text-foreground hover:bg-muted cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{isEn ? "Save Copy" : "حفظ نسخة"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleDiscardCurrent}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 text-xs font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      <span>{isEn ? "Discard" : "تجاهل"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeletePageAt(selectedIndex)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{isEn ? "Delete" : "حذف"}</span>
                    </button>
                  </div>
                </div>

                {/* Expandable Rotate & Document Enhancement Bar */}
                {showEditTools && currentPage.mimeType.startsWith("image/") && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3 py-1.5">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isTransforming}
                        onClick={() =>
                          void handleTransformCurrentPage(
                            currentPage.rotation - 90,
                            currentPage.filter,
                          )
                        }
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-xs font-bold text-foreground hover:bg-muted cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>{isEn ? "Rotate Left" : "تدوير يسار"}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isTransforming}
                        onClick={() =>
                          void handleTransformCurrentPage(
                            currentPage.rotation + 90,
                            currentPage.filter,
                          )
                        }
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-xs font-bold text-foreground hover:bg-muted cursor-pointer"
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                        <span>{isEn ? "Rotate Right" : "تدوير يمين"}</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      {(
                        [
                          { id: "original", ar: "أصلي", en: "Original" },
                          { id: "document", ar: "تحسين مستند", en: "Enhance Doc" },
                          { id: "grayscale", ar: "رمادي", en: "Grayscale" },
                          { id: "bw", ar: "أبيض وأسود", en: "B&W" },
                        ] as Array<{ id: PageVisualFilter; ar: string; en: string }>
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          disabled={isTransforming}
                          onClick={() =>
                            void handleTransformCurrentPage(currentPage.rotation, f.id)
                          }
                          className={`h-7 rounded-md px-2.5 text-[11px] font-bold transition-colors cursor-pointer ${
                            currentPage.filter === f.id
                              ? "bg-teal-700 text-white"
                              : "bg-background text-muted-foreground border border-border hover:text-foreground"
                          }`}
                        >
                          {isEn ? f.en : f.ar}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            /* Empty / Scanner Ready or Browser Preview Info */
            <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center bg-slate-100/90 dark:bg-slate-950">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-border bg-card text-teal-700 shadow-xs">
                <ScanLine className="h-8 w-8" />
              </div>
              <div className="space-y-2 max-w-xl">
                <h4 className="text-lg font-black text-foreground">
                  {bridgeReason === "no_local_bridge"
                    ? isEn
                      ? "Direct USB Scanner Works Automatically in the Desktop App"
                      : "المسح المباشر من السكانر يعمل تلقائياً في نسخة الكمبيوتر المثبتة"
                    : bridgeReason === "no_scanner_found"
                      ? isEn
                        ? "No Connected Scanner Detected Right Now"
                        : "لم يتم اكتشاف سكانر موصل بالكمبيوتر حالياً"
                      : isEn
                        ? "Ready to Scan Your Document Full-Page"
                        : "جاهز لمسح المستندات وعرضها بملء الصفحة"}
                </h4>
                <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                  {bridgeReason === "no_local_bridge"
                    ? isEn
                      ? "Cloud browser previews cannot access a local USB scanner for browser security reasons. When running the installed Windows or Linux/FydeOS desktop app, clicking Scan automatically pulls pages from your connected scanner (WIA/SANE). Right now in browser preview, you can test full-page scanning using Camera or Import Sheets below."
                      : "المتصفحات السحابية لا تملك صلاحية الاتصال المباشر بجهاز السكانر USB لأسباب أمان المتصفح. عند تشغيل البرنامج من نسخة الكمبيوتر (ويندوز أو لينكس/FydeOS) يقوم الزر بسحب الأوراق تلقائياً من السكانر الموصل (WIA / SANE). ويمكنك الآن فوراً استخدام «التقاط بالكاميرا» أو «استيراد أوراق» لعرضها وتعديلها وحفظها بملء الصفحة."
                    : isEn
                      ? "Make sure your scanner is powered on and connected via USB or Wi-Fi, then click Retry Physical Scanner — or use Camera Scan / Import Sheets below."
                      : "تأكد من تشغيل السكانر وتوصيله بالكمبيوتر ثم اضغط «إعادة المسح من السكانر»، أو استخدم «التقاط بالكاميرا» أو «استيراد أوراق» بالأسفل."}
                </p>
                {cameraError && (
                  <p className="text-xs font-bold text-rose-600 pt-1">{cameraError}</p>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => void handleRetryPhysicalScanner()}
                  disabled={isDetectingScanners || isScanning}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-xs font-black text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
                >
                  {isDetectingScanners ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ScanLine className="h-4 w-4" />
                  )}
                  <span>{isDetectingScanners ? (isEn ? "Searching for scanner..." : "جاري البحث عن السكانر...") : isEn ? "Find and Scan" : "ابحث وابدأ المسح"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleOpenCameraCapture()}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-border bg-card px-4 py-2 text-xs font-bold text-foreground hover:bg-muted cursor-pointer"
                >
                  <Camera className="h-4 w-4 text-primary" />
                  <span>{isEn ? "Capture with Camera" : "التقاط بالكاميرا"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileFallbackRef.current?.click()}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-border bg-card px-4 py-2 text-xs font-bold text-foreground hover:bg-muted cursor-pointer"
                >
                  <FolderUp className="h-4 w-4 text-primary" />
                  <span>{isEn ? "Import Scanned Sheet(s)" : "استيراد أوراق ممسوحة"}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Compact Multi-Page Thumbnails Rail */}
        {pages.length > 0 && (
          <aside className="w-full md:w-48 shrink-0 border-t md:border-t-0 md:border-s border-border bg-card overflow-y-auto p-2.5 space-y-2 max-h-36 md:max-h-none">
            <div className="flex items-center justify-between text-xs font-extrabold text-muted-foreground px-1">
              <span>{isEn ? "Scanned Pages" : "أوراق الملف"}</span>
              <span className="font-mono tabular-nums">{pages.length}</span>
            </div>
            <div className="flex md:grid md:grid-cols-1 gap-2 overflow-x-auto md:overflow-x-visible pb-1 md:pb-0">
              {pages.map((pg, idx) => {
                const isActive = idx === selectedIndex;
                return (
                  <div
                    key={pg.id}
                    onClick={() => {
                      setSelectedIndex(idx);
                      setZoomPercent(100);
                    }}
                    className={`group relative shrink-0 w-24 md:w-full cursor-pointer rounded-xl border p-1.5 transition-colors ${
                      isActive
                        ? "border-teal-600 bg-teal-500/10"
                        : "border-border bg-background hover:bg-muted/50"
                    }`}
                  >
                    <div className="aspect-[4/3] w-full overflow-hidden rounded-lg bg-white border border-border/60 flex items-center justify-center">
                      {pg.mimeType.startsWith("image/") ? (
                        <img
                          src={pg.dataUrl}
                          alt={pg.name}
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <Files className="h-6 w-6 text-teal-700" />
                      )}
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-1 px-0.5">
                      <span className="font-mono text-[11px] font-bold text-foreground tabular-nums truncate">
                        {isEn ? `Page ${idx + 1}` : `ورقة ${idx + 1}`}
                      </span>
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          handleDeletePageAt(idx);
                        }}
                        className="rounded p-0.5 text-rose-600 hover:bg-rose-500/10 cursor-pointer"
                        title={isEn ? "Delete page" : "حذف الورقة"}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>
        )}
      </div>

      {/* Compact Footer Decision Bar: إلغاء | حذف الكل | تم الانتهاء */}
      <footer className="flex flex-wrap items-center justify-between gap-2.5 border-t border-border bg-card px-4 py-2.5 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCancelAll}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-border bg-background px-4 py-1.5 text-xs font-extrabold text-foreground hover:bg-muted cursor-pointer"
          >
            <X className="h-4 w-4" />
            <span>{isEn ? "Cancel" : "إلغاء"}</span>
          </button>

          {pages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setPages([]);
                setSelectedIndex(0);
                toast.info(
                  isEn ? "All scanned pages cleared." : "تم مسح جميع الأوراق الممسوحة.",
                );
              }}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-1.5 text-xs font-extrabold text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{isEn ? "Clear All" : "حذف الكل"}</span>
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={pages.length === 0 || isScanning || isTransforming}
          onClick={handleFinishAndApply}
          className="inline-flex min-h-9 items-center gap-2 rounded-xl bg-emerald-700 px-6 py-1.5 text-xs sm:text-sm font-black text-white shadow-sm hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
        >
          <CheckCircle2 className="h-4 w-4" />
          <span>
            {isEn
              ? `Finish & Attach Pages (${pages.length})`
              : `تم الانتهاء وعرض الأوراق (${pages.length})`}
          </span>
        </button>
      </footer>
    </div>,
    document.body,
  );
};
