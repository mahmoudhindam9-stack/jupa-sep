import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Printer,
  Share2,
  ShieldCheck,
  Sparkles,
  User,
} from "lucide-react";
import { toast } from "sonner";
import { erpStore } from "@/shared/services/erpStore";
import {
  DREAM_PARK_FACEBOOK_URL,
  DREAM_PARK_LOGO_URL,
  buildReservationPassPayload,
  buildReservationQrTokenFromPayload,
  decodeReservationPassPayload,
  formatPassDateTime,
  normalizeWelcomeLines,
  type ReservationPassPayload,
} from "@/shared/services/reservationPassService";

export const Route = createFileRoute("/invite")({
  component: DreamParkInvitationPage,
});

function DreamParkInvitationPage() {
  const [searchText, setSearchText] = useState<string>(() =>
    typeof window !== "undefined" ? window.location.search : "",
  );
  const [logoFailed, setLogoFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [, setStoreVersion] = useState(0);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setSearchText(window.location.search);
    }
    const unsub = erpStore.subscribe(() => setStoreVersion((v) => v + 1));
    const timer = window.setInterval(() => setNowTick(Date.now()), 30000);
    return () => {
      unsub();
      window.clearInterval(timer);
    };
  }, []);

  const payload = useMemo<ReservationPassPayload | null>(() => {
    const params = new URLSearchParams(searchText || "");
    const rawP = params.get("p");
    const rawCode = params.get("code");

    let decoded = rawP ? decodeReservationPassPayload(rawP) : null;
    const localReservations = erpStore.getReservations({ includeSettled: true });

    if (decoded) {
      const liveMatch = localReservations.find(
        (r) =>
          r.id === decoded?.id ||
          r.reservation_number.toLowerCase() === decoded?.no.toLowerCase() ||
          (r.qr_pass_code && r.qr_pass_code.toLowerCase() === decoded?.code.toLowerCase()),
      );
      if (liveMatch) {
        return buildReservationPassPayload(liveMatch);
      }
      return decoded;
    }

    if (rawCode) {
      const needle = rawCode.trim().toLowerCase();
      const found = localReservations.find(
        (r) =>
          r.reservation_number.toLowerCase() === needle ||
          (r.qr_pass_code && r.qr_pass_code.toLowerCase() === needle) ||
          r.id.toLowerCase() === needle,
      );
      if (found) {
        return buildReservationPassPayload(found);
      }
    }

    return null;
  }, [searchText]);

  const lang: "ar" | "en" = payload?.lang === "en" ? "en" : "ar";
  const isEn = lang === "en";
  const dir = isEn ? "ltr" : "rtl";

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.title = isEn
      ? "Dream Park Juba — Official Event Invitation"
      : "Dream Park Juba — دعوة دخول رسمية";
  }, [isEn]);

  const qrValue = useMemo(() => {
    if (!payload) return "";
    return buildReservationQrTokenFromPayload(payload);
  }, [payload]);

  const welcomeLines = useMemo(() => {
    if (!payload) return [];
    return normalizeWelcomeLines(payload.lines, lang);
  }, [payload, lang]);

  const scheduleState = useMemo<"upcoming" | "open" | "ended">(() => {
    if (!payload) return "upcoming";
    const startMs = new Date(payload.start).getTime();
    const endMs = new Date(payload.end).getTime();
    if (!Number.isNaN(startMs) && nowTick < startMs) return "upcoming";
    if (!Number.isNaN(endMs) && nowTick > endMs) return "ended";
    return "open";
  }, [payload, nowTick]);

  const handleCopyLink = async () => {
    if (typeof window === "undefined") return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      toast.success(
        isEn ? "Invitation link copied to clipboard." : "تم نسخ رابط الدعوة بنجاح.",
      );
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error(
        isEn ? "Could not copy link automatically." : "تعذر نسخ الرابط تلقائياً.",
      );
    }
  };

  const handleShare = async () => {
    if (typeof window === "undefined") return;
    const shareTitle = isEn
      ? "Dream Park Juba — Official Event Invitation"
      : "Dream Park Juba — دعوة دخول رسمية";
    const shareText = isEn
      ? `You are invited to Dream Park Juba! Present this QR pass at the gate.`
      : `أهلاً بكم في Dream Park Juba! يرجى إبراز بطاقة الدخول هذه عند البوابة.`;
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: window.location.href,
        });
        return;
      } catch {
        // user cancelled or unavailable -> fallback to copy
      }
    }
    await handleCopyLink();
  };

  if (!payload) {
    return (
      <main
        dir="rtl"
        className="no-translate min-h-screen bg-[#FAF8F3] px-4 py-12 text-slate-900 flex items-center justify-center"
      >
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto mb-4 h-20 w-20 overflow-hidden rounded-full border-2 border-[#C59B27] bg-white shadow-xs flex items-center justify-center">
            {!logoFailed ? (
              <img
                src={DREAM_PARK_LOGO_URL}
                alt="Dream Park Juba"
                className="h-full w-full object-cover"
                onError={() => setLogoFailed(true)}
              />
            ) : (
              <span className="text-lg font-black text-[#064E3B]">DPJ</span>
            )}
          </div>
          <h1 className="text-xl font-black text-[#064E3B]">Dream Park Juba</h1>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            رابط الدعوة غير مكتمل أو غير صالح. يرجى التأكد من فتح الرابط الكامل المرسل من إدارة الحجوزات.
          </p>
          <p className="mt-2 text-xs text-slate-500" dir="ltr">
            This invitation link is incomplete or invalid. Please open the full link provided by Dream Park Juba.
          </p>
        </div>
      </main>
    );
  }

  const startFormatted = formatPassDateTime(payload.start, lang);
  const endFormatted = formatPassDateTime(payload.end, lang);
  const DirectionArrow = isEn ? ArrowRight : ArrowLeft;

  return (
    <div
      dir={dir}
      lang={lang}
      className="no-translate min-h-screen bg-[#FAF8F3] text-slate-900 px-4 py-6 sm:py-10 print:bg-white print:p-0"
      style={{
        fontFamily: isEn
          ? "'Plus Jakarta Sans', 'Segoe UI', system-ui, sans-serif"
          : "'Cairo', 'IBM Plex Sans Arabic', Tahoma, sans-serif",
      }}
    >
      <main className="mx-auto w-full max-w-xl">
        {/* Main Hospitality Pass Card */}
        <article className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_20px_50px_-24px_rgba(6,78,59,0.22)] print:shadow-none print:border-slate-300">
          {/* Crown Header: Deep Emerald with Brushed Gold hairline */}
          <header className="relative bg-[#064E3B] px-6 pt-8 pb-7 text-center text-white border-b-4 border-[#C59B27]">
            <div className="mx-auto mb-4 h-24 w-24 overflow-hidden rounded-full border-2 border-[#E5C158] bg-white shadow-md flex items-center justify-center">
              {!logoFailed ? (
                <img
                  src={DREAM_PARK_LOGO_URL}
                  alt="Dream Park Juba Official Logo"
                  className="h-full w-full object-cover"
                  onError={() => setLogoFailed(true)}
                />
              ) : (
                <span className="text-2xl font-black tracking-tight text-[#064E3B]">DPJ</span>
              )}
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
              Dream Park Juba
            </h1>
            <p className="mt-1.5 text-sm font-semibold text-emerald-100/95">
              {isEn ? "Official Event & Gate Entry Invitation" : "بطاقة دعوة ودخول رسمية للحدث"}
            </p>
            <p className="mt-2 font-mono text-xs font-semibold tracking-wider text-[#F4D97B] tabular-nums">
              {payload.no} · {payload.code}
            </p>
          </header>

          {/* Welcome Lines Section */}
          <section className="px-6 pt-7 pb-5 text-center border-b border-slate-100">
            <div className="mx-auto mb-2.5 inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#9A7415]">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isEn ? "Warm Welcome" : "رسالة ترحيب خاصة"}</span>
            </div>
            <div className="space-y-2">
              {welcomeLines.map((line, index) => (
                <p
                  key={`${index}-${line.slice(0, 12)}`}
                  className={
                    index === 0
                      ? "text-xl sm:text-2xl font-extrabold text-slate-900 leading-snug"
                      : "text-sm sm:text-base font-medium text-slate-600 leading-relaxed"
                  }
                >
                  {line}
                </p>
              ))}
            </div>
          </section>

          {/* Scannable QR Pass Stage */}
          <section className="px-6 py-7 bg-slate-50/70 border-b border-slate-100 flex flex-col items-center text-center">
            <div className="rounded-2xl border-2 border-[#064E3B] bg-white p-4 shadow-xs">
              <QRCodeSVG
                value={qrValue}
                size={216}
                level="M"
                bgColor="#FFFFFF"
                fgColor="#0F172A"
                includeMargin={false}
              />
            </div>

            <div className="mt-4 flex items-center gap-2 text-sm font-bold text-[#064E3B]">
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {isEn
                  ? "Show this QR code to Security at the Gate"
                  : "يرجى إبراز رمز QR هذا لأمن البوابة عند الوصول"}
              </span>
            </div>

            <p className="mt-1.5 font-mono text-xs font-bold tracking-wider text-slate-500 tabular-nums">
              {payload.code}
            </p>

            {/* Real-time schedule window status (plain text + semantic color, zero pill chrome) */}
            <div
              className={`mt-3 inline-flex items-center gap-1.5 text-xs font-bold ${
                scheduleState === "open"
                  ? "text-emerald-700"
                  : scheduleState === "ended"
                    ? "text-rose-700"
                    : "text-amber-700"
              }`}
            >
              <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {scheduleState === "open"
                  ? isEn
                    ? "Gate entry window is currently open"
                    : "موعد الدخول مفتوح الآن عند البوابة"
                  : scheduleState === "ended"
                    ? isEn
                      ? "This reservation time window has ended"
                      : "انتهى الموعد المحدد لهذا الحجز"
                    : isEn
                      ? "Gate opens automatically at the scheduled start time"
                      : "يُفتح الدخول تلقائياً عند حلول موعد بدء الحجز"}
              </span>
            </div>
          </section>

          {/* Guest & Schedule Details */}
          <section className="px-6 py-6 border-b border-slate-100">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-extrabold text-slate-900">
              <CalendarClock className="h-4 w-4 text-[#064E3B]" aria-hidden="true" />
              <span>{isEn ? "Reservation & Event Schedule" : "تفاصيل ومواعيد الحجز"}</span>
            </h2>

            <dl className="divide-y divide-slate-100 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <dt className="flex items-center gap-1.5 font-semibold text-slate-500">
                  <User className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isEn ? "Guest / Booking" : "الاسم / صاحب الحجز"}</span>
                </dt>
                <dd className="font-extrabold text-slate-900">{payload.name}</dd>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <dt className="font-semibold text-slate-500">
                  {isEn ? "Starts At" : "موعد البدء"}
                </dt>
                <dd className="font-mono text-xs sm:text-sm font-bold text-[#064E3B] tabular-nums">
                  {startFormatted}
                </dd>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <dt className="font-semibold text-slate-500">
                  {isEn ? "Ends At" : "موعد الانتهاء"}
                </dt>
                <dd className="font-mono text-xs sm:text-sm font-bold text-slate-800 tabular-nums">
                  {endFormatted}
                </dd>
              </div>

              {payload.stmt ? (
                <div className="flex flex-wrap items-start justify-between gap-2 py-2.5">
                  <dt className="font-semibold text-slate-500">
                    {isEn ? "Notes" : "البيان"}
                  </dt>
                  <dd className="max-w-xs font-medium text-slate-700 text-end">
                    {payload.stmt}
                  </dd>
                </div>
              ) : null}
            </dl>
          </section>

          {/* Facebook Community Invitation & Encouraging CTA with Directional Arrows */}
          <section className="px-6 py-6 bg-[#F0F6FF] border-b border-blue-100">
            <div className="text-center">
              <p className="text-xs font-extrabold uppercase tracking-wider text-[#1877F2]">
                {isEn ? "Join Our Official Community" : "انضموا إلى صفحتنا الرسمية"}
              </p>
              <h2 className="mt-1.5 text-lg font-black text-slate-900">
                {isEn
                  ? "Follow Dream Park Juba & Share Your Happy Moments!"
                  : "تابعونا على فيسبوك وشاركوا أجمل لحظاتكم في Dream Park Juba!"}
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                {isEn
                  ? "Tap the button below to visit our official Facebook page, discover upcoming events, and share your photos with friends and family."
                  : "اضغطوا على الرابط بالأسفل لزيارة صفحتنا الرسمية على فيسبوك، ومتابعة أحدث الفعاليات والعروض، ومشاركة صوركم وذكرياتكم الجميلة معنا."}
              </p>

              {/* Prominent Directional Arrows pointing directly to the Facebook link */}
              <div className="mt-5 flex items-center justify-center gap-3">
                <div
                  className="hidden sm:flex items-center gap-0.5 text-[#1877F2] motion-safe:animate-pulse"
                  aria-hidden="true"
                >
                  <DirectionArrow className="h-5 w-5 stroke-[2.75]" />
                  <DirectionArrow className="h-5 w-5 stroke-[2.75]" />
                </div>

                <a
                  href={DREAM_PARK_FACEBOOK_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-12 items-center justify-center gap-2.5 rounded-xl bg-[#1877F2] px-6 py-3 text-sm sm:text-base font-extrabold text-white shadow-sm transition-colors hover:bg-[#1465D1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1877F2] focus-visible:ring-offset-2 no-underline"
                >
                  <DirectionArrow className="h-4 w-4 shrink-0 sm:hidden" aria-hidden="true" />
                  <span>
                    {isEn
                      ? "Visit & Follow on Facebook"
                      : "زيارة ومتابعة صفحتنا على فيسبوك"}
                  </span>
                  <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
                </a>

                <div
                  className="hidden sm:flex items-center gap-0.5 text-[#1877F2] motion-safe:animate-pulse"
                  aria-hidden="true"
                >
                  {isEn ? (
                    <>
                      <ArrowLeft className="h-5 w-5 stroke-[2.75]" />
                      <ArrowLeft className="h-5 w-5 stroke-[2.75]" />
                    </>
                  ) : (
                    <>
                      <ArrowRight className="h-5 w-5 stroke-[2.75]" />
                      <ArrowRight className="h-5 w-5 stroke-[2.75]" />
                    </>
                  )}
                </div>
              </div>

              <a
                href={DREAM_PARK_FACEBOOK_URL}
                target="_blank"
                rel="noopener noreferrer"
                dir="ltr"
                className="mt-2.5 inline-block font-mono text-xs font-semibold text-[#1877F2] underline underline-offset-4 hover:text-[#1465D1]"
              >
                facebook.com/southsudanofficial
              </a>
            </div>
          </section>

          {/* Footer Utility Actions (Hidden when printing) */}
          <footer className="px-6 py-4 bg-white flex flex-wrap items-center justify-between gap-2.5 print:hidden">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleShare}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#064E3B] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#053E2F] cursor-pointer"
              >
                <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isEn ? "Share Invitation" : "مشاركة الدعوة"}</span>
              </button>

              <button
                type="button"
                onClick={handleCopyLink}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>
                  {copied
                    ? isEn
                      ? "Copied"
                      : "تم النسخ"
                    : isEn
                      ? "Copy Link"
                      : "نسخ الرابط"}
                </span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isEn ? "Print Pass" : "طباعة البطاقة"}</span>
            </button>
          </footer>
        </article>
      </main>
    </div>
  );
}
