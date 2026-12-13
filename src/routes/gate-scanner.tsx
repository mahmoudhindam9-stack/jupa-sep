import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import jsQR from "jsqr";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  ImageUp,
  Keyboard,
  RefreshCw,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  Volume2,
  VolumeX,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { erpStore } from "@/shared/services/erpStore";
import { translator } from "@/shared/services/translationService";
import type { GateScanLogEntry } from "@/shared/services/erpTypes";
import {
  DREAM_PARK_LOGO_URL,
  formatPassDateTime,
  validateGatePassScan,
  type GateValidationResult,
} from "@/shared/services/reservationPassService";

export const Route = createFileRoute("/gate-scanner")({
  component: GateSecurityScannerPage,
});

interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (options?: { formats?: string[] }) => BarcodeDetectorLike;
  }
}

function playGateFeedbackTone(accepted: boolean): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    if (accepted) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(740, now);
      osc.frequency.exponentialRampToValueAtTime(1046.5, now + 0.14);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.3);
      window.setTimeout(() => {
        ctx.close().catch(() => {});
      }, 450);
    } else {
      [0, 0.16].forEach((offset) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(240, now + offset);
        gain.gain.setValueAtTime(0.12, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.12);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.13);
      });
      window.setTimeout(() => {
        ctx.close().catch(() => {});
      }, 500);
    }
  } catch {
    // Ignore audio context restrictions
  }
}

function GateSecurityScannerPage() {
  const [uiLang, setUiLang] = useState<"ar" | "en">(() =>
    translator.getLanguage() === "en" ? "en" : "ar",
  );
  const [storeVersion, setStoreVersion] = useState(0);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [manualInput, setManualInput] = useState("");
  const [lastResult, setLastResult] = useState<GateValidationResult | null>(null);
  const [logFilter, setLogFilter] = useState<"all" | "accepted" | "rejected">("all");
  const [confirmClear, setConfirmClear] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const [clockText, setClockText] = useState<string>("");

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const detectorRef = useRef<BarcodeDetectorLike | null>(null);
  const lastScannedRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const soundEnabledRef = useRef(soundEnabled);
  const uiLangRef = useRef(uiLang);

  soundEnabledRef.current = soundEnabled;
  uiLangRef.current = uiLang;

  const isEn = uiLang === "en";
  const dir = isEn ? "ltr" : "rtl";

  useEffect(() => {
    const unsubStore = erpStore.subscribe(() => setStoreVersion((v) => v + 1));
    const unsubLang = translator.subscribe((nextLang) => {
      setUiLang(nextLang === "en" ? "en" : "ar");
    });

    const updateClock = () => {
      setClockText(
        new Date().toLocaleTimeString(uiLangRef.current === "en" ? "en-US" : "ar-EG", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }),
      );
    };
    updateClock();
    const clockTimer = window.setInterval(updateClock, 1000);

    return () => {
      unsubStore();
      unsubLang();
      window.clearInterval(clockTimer);
    };
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.title = isEn
      ? "Gate Security Scanner — Dream Park Juba"
      : "ماسح أمن البوابة — Dream Park Juba";
  }, [isEn]);

  const reservations = useMemo(() => {
    void storeVersion;
    return erpStore.getReservations({ includeSettled: true });
  }, [storeVersion]);

  const scanLogs = useMemo<GateScanLogEntry[]>(() => {
    void storeVersion;
    return erpStore.getGateScanLogs();
  }, [storeVersion]);

  const stats = useMemo(() => {
    const total = scanLogs.length;
    const accepted = scanLogs.filter((l) => l.accepted).length;
    const rejected = total - accepted;
    return { total, accepted, rejected };
  }, [scanLogs]);

  const filteredLogs = useMemo(() => {
    if (logFilter === "accepted") return scanLogs.filter((l) => l.accepted);
    if (logFilter === "rejected") return scanLogs.filter((l) => !l.accepted);
    return scanLogs;
  }, [scanLogs, logFilter]);

  const processScannedCode = useCallback((rawCode: string, fromCamera: boolean) => {
    const clean = String(rawCode || "").trim();
    if (!clean) return;

    const nowMs = Date.now();
    if (
      fromCamera &&
      lastScannedRef.current.code === clean &&
      nowMs - lastScannedRef.current.at < 3000
    ) {
      return;
    }
    lastScannedRef.current = { code: clean, at: nowMs };

    const latestReservations = erpStore.getReservations({ includeSettled: true });
    const result = validateGatePassScan(
      clean,
      latestReservations,
      new Date(),
      uiLangRef.current,
    );

    erpStore.recordGateScan({
      raw_code: clean.slice(0, 240),
      reservation_id: result.reservation?.id,
      reservation_number: result.reservation_number,
      customer_name: result.customer_name,
      issued_lang: result.issued_lang,
      accepted: result.accepted,
      reason_code: result.reason_code,
      reason_message: result.reason_message,
    });

    setLastResult(result);

    if (soundEnabledRef.current) {
      playGateFeedbackTone(result.accepted);
    }

    if (result.accepted) {
      toast.success(result.reason_message);
    } else {
      toast.error(result.reason_message);
    }
  }, []);

  const stopCamera = useCallback(() => {
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setCameraStarting(false);
  }, []);

  const startCamera = useCallback(
    async (requestedFacing: "environment" | "user" = facingMode) => {
      stopCamera();
      setCameraError(null);
      setCameraStarting(true);

      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        setCameraStarting(false);
        setCameraError(
          uiLangRef.current === "en"
            ? "Camera API is unavailable on this device. Use manual/USB barcode input or upload a QR photo."
            : "واجهة الكاميرا غير متوفرة على هذا الجهاز. يمكنك استخدام الإدخال اليدوي/جهاز الباركود أو رفع صورة الكود.",
        );
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: requestedFacing },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch {
          // Fallback to any available webcam (desktop / laptop)
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        if (typeof window !== "undefined" && window.BarcodeDetector && !detectorRef.current) {
          try {
            detectorRef.current = new window.BarcodeDetector({
              formats: ["qr_code", "code_128", "ean_13"],
            });
          } catch {
            detectorRef.current = null;
          }
        }

        setCameraActive(true);
        setCameraStarting(false);

        let busy = false;
        scanTimerRef.current = window.setInterval(async () => {
          if (busy) return;
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (!video || !canvas || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
            return;
          }

          busy = true;
          try {
            if (detectorRef.current) {
              try {
                const found = await detectorRef.current.detect(video);
                const firstVal = found?.[0]?.rawValue?.trim();
                if (firstVal) {
                  processScannedCode(firstVal, true);
                  return;
                }
              } catch {
                // Fall through to jsQR canvas decode
              }
            }

            const targetW = Math.min(video.videoWidth, 720);
            const scale = targetW / video.videoWidth;
            const targetH = Math.round(video.videoHeight * scale);
            canvas.width = targetW;
            canvas.height = targetH;
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, targetW, targetH);
              const imageData = ctx.getImageData(0, 0, targetW, targetH);
              const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
                inversionAttempts: "dontInvert",
              });
              if (decoded?.data) {
                processScannedCode(decoded.data, true);
              }
            }
          } finally {
            busy = false;
          }
        }, 180);
      } catch (err) {
        stopCamera();
        const msg = err instanceof Error ? err.message : "";
        setCameraError(
          uiLangRef.current === "en"
            ? `Could not open camera (${msg || "Permission denied or no camera detected"}).`
            : `تعذر فتح الكاميرا (${msg || "تم رفض الصلاحية أو لا توجد كاميرا متصلة"}).`,
        );
      }
    },
    [facingMode, processScannedCode, stopCamera],
  );

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const handleToggleFacing = () => {
    const next = facingMode === "environment" ? "user" : "environment";
    setFacingMode(next);
    if (cameraActive) {
      void startCamera(next);
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    processScannedCode(manualInput, false);
    setManualInput("");
  };

  const handleDecodeImageFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const maxDim = 1024;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: "attemptBoth",
        });
        if (decoded?.data) {
          processScannedCode(decoded.data, false);
        } else {
          toast.error(
            isEn
              ? "No QR code could be detected in the selected image."
              : "لم يتم العثور على رمز QR واضح في الصورة المحددة.",
          );
        }
      };
      if (typeof reader.result === "string") {
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
  };

  const handleClearLogs = () => {
    erpStore.clearGateScanLogs();
    setLastResult(null);
    setConfirmClear(false);
    toast.success(
      isEn ? "Gate scan counters and log have been reset." : "تم تصفير عدادات وسجل المسح بنجاح.",
    );
  };

  const BackIcon = isEn ? ArrowLeft : ArrowRight;

  return (
    <div
      dir={dir}
      lang={uiLang}
      className="min-h-screen bg-[#F5F7F6] text-slate-900"
      style={{
        fontFamily: isEn
          ? "'Plus Jakarta Sans', 'Segoe UI', system-ui, sans-serif"
          : "'Cairo', 'IBM Plex Sans Arabic', Tahoma, sans-serif",
      }}
    >
      {/* Top Gate Control Bar */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 overflow-hidden rounded-full border border-[#C59B27] bg-white shrink-0 flex items-center justify-center">
              {!logoFailed ? (
                <img
                  src={DREAM_PARK_LOGO_URL}
                  alt="Dream Park Juba"
                  className="h-full w-full object-cover"
                  onError={() => setLogoFailed(true)}
                />
              ) : (
                <span className="text-xs font-black text-[#064E3B]">DPJ</span>
              )}
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-black text-slate-900 leading-tight">
                {isEn ? "Dream Park Juba — Gate Security Scanner" : "أمن البوابة — ماسح باركود الحجوزات"}
              </h1>
              <p className="text-xs text-slate-500">
                {isEn
                  ? `Local offline verification · ${reservations.length} reservations loaded`
                  : `فحص محلي فوري بدون إنترنت · ${reservations.length} حجز محمّل`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-bold text-slate-600 tabular-nums px-2">
              {clockText}
            </span>

            <button
              type="button"
              onClick={() => setSoundEnabled((s) => !s)}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              aria-label={isEn ? "Toggle sound alerts" : "تبديل تنبيه الصوت"}
            >
              {soundEnabled ? (
                <Volume2 className="h-3.5 w-3.5 text-[#064E3B]" aria-hidden="true" />
              ) : (
                <VolumeX className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              )}
              <span>{soundEnabled ? (isEn ? "Sound On" : "الصوت مفعل") : (isEn ? "Muted" : "صامت")}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const next = isEn ? "ar" : "en";
                translator.setLanguage(next);
                setUiLang(next);
              }}
              className="inline-flex min-h-9 items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {isEn ? "العربية" : "English"}
            </button>

            <Link
              to="/admin/financial"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 no-underline"
            >
              <BackIcon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isEn ? "Reservations" : "الحجوزات"}</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 space-y-6">
        {/* 3 Live Tabular Counter Cards */}
        <section
          aria-label={isEn ? "Gate Scan Summary Counters" : "ملخص عدادات المسح"}
          className="grid grid-cols-1 sm:grid-cols-3 gap-4"
        >
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span>{isEn ? "Total Scanned" : "إجمالي المسح"}</span>
              <ScanLine className="h-4 w-4 text-slate-400" aria-hidden="true" />
            </div>
            <p className="mt-2 font-mono text-3xl font-black text-slate-900 tabular-nums">
              {stats.total}
            </p>
          </div>

          <div className="rounded-xl border border-emerald-200 bg-white p-4">
            <div className="flex items-center justify-between text-xs font-bold text-emerald-700">
              <span>{isEn ? "Accepted / Entry Granted" : "ناجح / مسموح بالدخول"}</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            </div>
            <p className="mt-2 font-mono text-3xl font-black text-emerald-700 tabular-nums">
              {stats.accepted}
            </p>
          </div>

          <div className="rounded-xl border border-rose-200 bg-white p-4">
            <div className="flex items-center justify-between text-xs font-bold text-rose-700">
              <span>{isEn ? "Rejected / Denied" : "مرفوض / غير مسموح"}</span>
              <XCircle className="h-4 w-4 text-rose-600" aria-hidden="true" />
            </div>
            <p className="mt-2 font-mono text-3xl font-black text-rose-700 tabular-nums">
              {stats.rejected}
            </p>
          </div>
        </section>

        {/* Main Workspace: Camera Scanner + Instant Validation Result */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left / Primary: Camera & Input Panel */}
          <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-[#064E3B]" aria-hidden="true" />
                <h2 className="text-base font-extrabold text-slate-900">
                  {isEn ? "QR Camera Scanner" : "كاميرا مسح الباركود"}
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!cameraActive ? (
                  <button
                    type="button"
                    disabled={cameraStarting}
                    onClick={() => void startCamera()}
                    className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#064E3B] px-4 py-2 text-sm font-extrabold text-white shadow-xs transition-colors hover:bg-[#053E2F] disabled:opacity-60 cursor-pointer"
                  >
                    <Camera className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {cameraStarting
                        ? isEn
                          ? "Opening Camera..."
                          : "جاري فتح الكاميرا..."
                        : isEn
                          ? "Open Camera Scanner"
                          : "فتح كاميرا السكانر"}
                    </span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={handleToggleFacing}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{isEn ? "Switch Camera" : "تبديل الكاميرا"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-sm font-extrabold text-white transition-colors hover:bg-rose-700 cursor-pointer"
                    >
                      <CameraOff className="h-4 w-4" aria-hidden="true" />
                      <span>{isEn ? "Stop Camera" : "إيقاف الكاميرا"}</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Live Video Viewport */}
            <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-950 aspect-video flex items-center justify-center">
              <video
                ref={videoRef}
                playsInline
                muted
                className={`h-full w-full object-cover ${cameraActive ? "block" : "hidden"}`}
              />
              <canvas ref={canvasRef} className="hidden" />

              {cameraActive ? (
                <div
                  className="pointer-events-none absolute inset-0 flex items-center justify-center"
                  aria-hidden="true"
                >
                  <div className="h-48 w-48 sm:h-56 sm:w-56 rounded-2xl border-2 border-emerald-400/90 shadow-[0_0_0_9999px_rgba(15,23,42,0.42)]" />
                </div>
              ) : (
                <div className="px-6 py-10 text-center text-slate-300 space-y-3">
                  <Camera className="mx-auto h-10 w-10 text-slate-400" aria-hidden="true" />
                  <p className="text-sm font-bold text-white">
                    {isEn
                      ? "Camera is ready — click 'Open Camera Scanner' to start scanning guest QR passes"
                      : "الكاميرا جاهزة — اضغط على «فتح كاميرا السكانر» لبدء مسح بطاقات الضيوف"}
                  </p>
                  <p className="text-xs text-slate-400">
                    {isEn
                      ? "Automatically rejects early arrivals before the scheduled event start time."
                      : "يرفض النظام تلقائياً أي دخول قبل حلول موعد بدء الإيفنت أو بعد انتهائه."}
                  </p>
                </div>
              )}
            </div>

            {cameraError ? (
              <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs font-semibold text-amber-900">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" aria-hidden="true" />
                <span>{cameraError}</span>
              </div>
            ) : null}

            {/* Manual / USB Handheld Scanner Input + Image Upload Fallback */}
            <div className="pt-2 border-t border-slate-100 space-y-3">
              <form onSubmit={handleManualSubmit} className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Keyboard
                    className={`pointer-events-none absolute top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 ${
                      isEn ? "left-3" : "right-3"
                    }`}
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={manualInput}
                    onChange={(e) => setManualInput(e.target.value)}
                    placeholder={
                      isEn
                        ? "Scan with USB scanner or type reservation / pass code..."
                        : "امسح بجهاز الباركود أو اكتب رقم الحجز / كود البطاقة..."
                    }
                    className={`w-full min-h-10 rounded-xl border border-slate-200 bg-slate-50 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#064E3B] focus:bg-white focus:outline-none ${
                      isEn ? "pl-9 pr-3" : "pr-9 pl-3"
                    }`}
                  />
                </div>
                <button
                  type="submit"
                  className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-extrabold text-white hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <ScanLine className="h-4 w-4" aria-hidden="true" />
                  <span>{isEn ? "Verify Code" : "فحص الكود"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
                >
                  <ImageUp className="h-4 w-4" aria-hidden="true" />
                  <span>{isEn ? "Scan Image" : "مسح صورة"}</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleDecodeImageFile}
                  className="hidden"
                />
              </form>
            </div>
          </div>

          {/* Right: Live Instant Verification Result Panel (Strictly in reservation's issued_lang!) */}
          <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="text-base font-extrabold text-slate-900">
              {isEn ? "Latest Verification Result" : "نتيجة الفحص الفورية"}
            </h2>

            {lastResult ? (
              <div
                dir={lastResult.issued_lang === "en" ? "ltr" : "rtl"}
                lang={lastResult.issued_lang}
                className={`rounded-2xl border-2 p-5 space-y-4 ${
                  lastResult.accepted
                    ? "border-emerald-600 bg-emerald-50/70"
                    : "border-rose-600 bg-rose-50/80"
                }`}
              >
                <div className="flex items-start gap-3">
                  {lastResult.accepted ? (
                    <CheckCircle2 className="h-9 w-9 shrink-0 text-emerald-700" aria-hidden="true" />
                  ) : (
                    <XCircle className="h-9 w-9 shrink-0 text-rose-700" aria-hidden="true" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-lg font-black ${
                        lastResult.accepted ? "text-emerald-900" : "text-rose-900"
                      }`}
                    >
                      {lastResult.accepted
                        ? lastResult.issued_lang === "en"
                          ? "ENTRY APPROVED"
                          : "مسموح بالدخول"
                        : lastResult.issued_lang === "en"
                          ? "ENTRY REJECTED"
                          : "دخول مرفوض"}
                    </p>
                    <p
                      className={`mt-1 text-sm font-bold leading-relaxed ${
                        lastResult.accepted ? "text-emerald-800" : "text-rose-800"
                      }`}
                    >
                      {lastResult.reason_message}
                    </p>
                  </div>
                </div>

                {(lastResult.customer_name || lastResult.reservation_number || lastResult.start_datetime) ? (
                  <dl className="divide-y divide-slate-200/80 rounded-xl bg-white/90 px-3.5 py-2 text-xs">
                    {lastResult.customer_name ? (
                      <div className="flex items-center justify-between gap-2 py-2">
                        <dt className="font-semibold text-slate-500">
                          {lastResult.issued_lang === "en" ? "Guest / Booking" : "الاسم / الحجز"}
                        </dt>
                        <dd className="font-extrabold text-slate-900">
                          {lastResult.customer_name}
                        </dd>
                      </div>
                    ) : null}
                    {lastResult.reservation_number ? (
                      <div className="flex items-center justify-between gap-2 py-2">
                        <dt className="font-semibold text-slate-500">
                          {lastResult.issued_lang === "en" ? "Reservation #" : "رقم الحجز"}
                        </dt>
                        <dd className="font-mono font-bold text-slate-800 tabular-nums">
                          {lastResult.reservation_number}
                        </dd>
                      </div>
                    ) : null}
                    {lastResult.start_datetime ? (
                      <div className="flex items-center justify-between gap-2 py-2">
                        <dt className="font-semibold text-slate-500">
                          {lastResult.issued_lang === "en" ? "Scheduled Start" : "بداية الموعد"}
                        </dt>
                        <dd className="font-mono font-bold text-slate-900 tabular-nums">
                          {formatPassDateTime(lastResult.start_datetime, lastResult.issued_lang)}
                        </dd>
                      </div>
                    ) : null}
                    {lastResult.end_datetime ? (
                      <div className="flex items-center justify-between gap-2 py-2">
                        <dt className="font-semibold text-slate-500">
                          {lastResult.issued_lang === "en" ? "Scheduled End" : "نهاية الموعد"}
                        </dt>
                        <dd className="font-mono font-bold text-slate-700 tabular-nums">
                          {formatPassDateTime(lastResult.end_datetime, lastResult.issued_lang)}
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                ) : null}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-5 py-10 text-center space-y-2">
                <Clock className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
                <p className="text-sm font-bold text-slate-700">
                  {isEn ? "Waiting for first gate scan..." : "بانتظار أول عملية مسح على البوابة..."}
                </p>
                <p className="text-xs text-slate-500 leading-relaxed">
                  {isEn
                    ? "Results and rejection reasons automatically appear in the language the reservation was issued in."
                    : "تظهر نتيجة القبول أو سبب الرفض فوراً بنفس اللغة التي تم بها إصدار الحجز."}
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Live Gate Scan History Table */}
        <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <div className="flex flex-wrap items-center gap-4">
              <h2 className="text-base font-extrabold text-slate-900">
                {isEn ? "Gate Scan Activity Log" : "سجل عمليات المسح على البوابة"}
              </h2>
              <div className="flex items-center gap-1 border border-slate-200 rounded-lg p-0.5 bg-slate-50">
                {(["all", "accepted", "rejected"] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setLogFilter(tab)}
                    className={`rounded-md px-3 py-1 text-xs font-bold transition-colors cursor-pointer ${
                      logFilter === tab
                        ? "bg-white text-slate-900 shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {tab === "all"
                      ? isEn
                        ? `All (${stats.total})`
                        : `الكل (${stats.total})`
                      : tab === "accepted"
                        ? isEn
                          ? `Accepted (${stats.accepted})`
                          : `ناجح (${stats.accepted})`
                        : isEn
                          ? `Rejected (${stats.rejected})`
                          : `مرفوض (${stats.rejected})`}
                  </button>
                ))}
              </div>
            </div>

            {stats.total > 0 ? (
              confirmClear ? (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-rose-700">
                    {isEn ? "Reset counters & log?" : "تأكيد تصفير العدادات والسجل؟"}
                  </span>
                  <button
                    type="button"
                    onClick={handleClearLogs}
                    className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-rose-700 cursor-pointer"
                  >
                    {isEn ? "Confirm Reset" : "تأكيد التصفير"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    {isEn ? "Cancel" : "إلغاء"}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isEn ? "Reset Counter" : "تصفير العداد"}</span>
                </button>
              )
            ) : null}
          </div>

          {filteredLogs.length === 0 ? (
            <div className="px-5 py-10 text-center text-sm text-slate-500">
              {isEn ? "No gate scans recorded yet." : "لا توجد عمليات مسح مسجلة حتى الآن."}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-extrabold text-slate-600">
                    <th className="px-4 py-3 text-start">{isEn ? "Time" : "الوقت"}</th>
                    <th className="px-4 py-3 text-start">{isEn ? "Guest / Reservation" : "الضيف / الحجز"}</th>
                    <th className="px-4 py-3 text-start">{isEn ? "Result" : "الحالة"}</th>
                    <th className="px-4 py-3 text-start">{isEn ? "Message / Reason" : "النتيجة / سبب الرفض"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLogs.slice(0, 100).map((entry) => {
                    const entryIsEn = entry.issued_lang === "en";
                    const timeStr = new Date(entry.scanned_at).toLocaleTimeString(
                      isEn ? "en-US" : "ar-EG",
                      { hour: "2-digit", minute: "2-digit", second: "2-digit" },
                    );
                    return (
                      <tr key={entry.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-600 whitespace-nowrap tabular-nums">
                          {timeStr}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900">
                            {entry.customer_name || (isEn ? "Unknown Pass" : "كود غير معرف")}
                          </div>
                          {entry.reservation_number ? (
                            <div className="font-mono text-xs text-slate-500 tabular-nums">
                              {entry.reservation_number}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 text-xs font-extrabold ${
                              entry.accepted ? "text-emerald-700" : "text-rose-700"
                            }`}
                          >
                            {entry.accepted ? (
                              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                            ) : (
                              <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                            )}
                            <span>
                              {entry.accepted
                                ? entryIsEn
                                  ? "Accepted"
                                  : "ناجح"
                                : entryIsEn
                                  ? "Rejected"
                                  : "مرفوض"}
                            </span>
                          </span>
                        </td>
                        <td
                          dir={entryIsEn ? "ltr" : "rtl"}
                          className="px-4 py-3 text-xs font-medium text-slate-700"
                        >
                          {entry.reason_message}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
