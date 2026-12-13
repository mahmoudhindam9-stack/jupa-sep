import React, { useCallback, useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  Wifi,
  WifiOff,
  Copy,
  Check,
  Share2,
  Power,
  ShieldCheck,
  RefreshCw,
  ExternalLink,
  Laptop,
  ScanLine,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { translator, type AppLanguage } from "@/shared/services/translationService";

export interface LanServerStatus {
  ok: boolean;
  enabled: boolean;
  running: boolean;
  port: number;
  primaryIp: string;
  lanUrl: string | null;
  gateScannerUrl: string | null;
  addresses: Array<{ name: string; address: string; url: string }>;
  connectedClientsCount: number;
  hostname?: string;
  error?: string;
}

const CUSTOM_LAN_IP_KEY = "restocash_custom_lan_ip_v1";

export function OfflineLanNetworkCard() {
  const { toast } = useToast();
  const [lang, setLang] = useState<AppLanguage>(() => translator.getLanguage());
  const isEn = lang === "en";

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [serverMode, setServerMode] = useState<"checking" | "desktop_server" | "web_preview">("checking");
  const [lanStatus, setLanStatus] = useState<LanServerStatus | null>(null);
  const [isToggling, setIsToggling] = useState(false);
  const [copiedField, setCopiedField] = useState<"main" | "gate" | null>(null);
  const [customIp, setCustomIp] = useState<string>(() => {
    try {
      return window.localStorage.getItem(CUSTOM_LAN_IP_KEY) || "";
    } catch {
      return "";
    }
  });
  const [webFallbackActive, setWebFallbackActive] = useState(false);

  useEffect(() => {
    const unsub = translator.subscribe((next) => setLang(next));
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      unsub();
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const fetchLanStatus = useCallback(async () => {
    try {
      const res = await fetch(`/api/lan/status?_t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) {
        setServerMode("web_preview");
        return;
      }
      const ct = res.headers.get("content-type") || "";
      if (!ct.includes("application/json")) {
        setServerMode("web_preview");
        return;
      }
      const data = (await res.json()) as LanServerStatus;
      if (data && typeof data.running === "boolean") {
        setLanStatus(data);
        setServerMode("desktop_server");
      } else {
        setServerMode("web_preview");
      }
    } catch {
      setServerMode("web_preview");
    }
  }, []);

  useEffect(() => {
    void fetchLanStatus();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchLanStatus();
      }
    }, 8000);
    return () => window.clearInterval(timer);
  }, [fetchLanStatus]);

  const handleStartLan = async () => {
    setIsToggling(true);
    try {
      if (serverMode === "desktop_server") {
        const res = await fetch("/api/lan/start", { method: "POST" });
        const data = (await res.json()) as LanServerStatus;
        setLanStatus(data);
        if (data.ok && data.running) {
          toast({
            title: isEn ? "Local Network Started" : "تم إنشاء وتشغيل الشبكة المحلية بنجاح",
            description: isEn
              ? `Other devices on the same Wi-Fi/Router can now connect via ${data.lanUrl}`
              : `يمكن الآن لأي جهاز على نفس الواي فاي أو الراوتر الدخول عبر الرابط: ${data.lanUrl}`,
          });
        } else {
          toast({
            title: isEn ? "Could not start LAN Server" : "تعذر تشغيل خادم الشبكة المحلية",
            description: data.error || "",
            variant: "destructive",
          });
        }
      } else {
        setWebFallbackActive(true);
        toast({
          title: isEn ? "Shareable Access Link Ready" : "تم توليد رابط الشبكة والمشاركة",
          description: isEn
            ? "Copy or scan the link below. On the installed Windows/FydeOS Desktop App, this starts the built-in offline LAN server automatically."
            : "يمكنك نسخ الرابط أو مشاركته الآن. وعلى النسخة المثبتة للكمبيوتر (Windows / FydeOS) يقوم هذا الزر بتشغيل خادم الشبكة المحلية أوفلاين تلقائياً.",
        });
      }
    } catch (err: any) {
      toast({
        title: isEn ? "LAN Error" : "خطأ في الشبكة المحلية",
        description: err?.message || "",
        variant: "destructive",
      });
    } finally {
      setIsToggling(false);
    }
  };

  const handleStopLan = async () => {
    setIsToggling(true);
    try {
      if (serverMode === "desktop_server") {
        const res = await fetch("/api/lan/stop", { method: "POST" });
        const data = (await res.json()) as LanServerStatus;
        setLanStatus(data);
      } else {
        setWebFallbackActive(false);
      }
      toast({
        title: isEn ? "Local Network Stopped" : "تم إيقاف الشبكة المحلية",
        description: isEn
          ? "External LAN connections are now disabled."
          : "تم إغلاق مشاركة الشبكة المحلية مع الأجهزة الأخرى.",
      });
    } finally {
      setIsToggling(false);
    }
  };

  const isRunning = serverMode === "desktop_server" ? Boolean(lanStatus?.running) : webFallbackActive;

  const activeMainUrl = (() => {
    if (serverMode === "desktop_server" && lanStatus?.lanUrl) {
      return lanStatus.lanUrl;
    }
    const trimmedIp = customIp.trim();
    if (trimmedIp) {
      const normalized = trimmedIp.startsWith("http://") || trimmedIp.startsWith("https://")
        ? trimmedIp.replace(/\/+$/, "")
        : `http://${trimmedIp.includes(":") ? trimmedIp : `${trimmedIp}:4174`}`;
      return normalized;
    }
    return typeof window !== "undefined" ? window.location.origin : "http://192.168.1.10:4174";
  })();

  const activeGateUrl = `${activeMainUrl.replace(/\/+$/, "")}/gate-scanner`;

  const copyLink = async (url: string, field: "main" | "gate") => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedField(field);
      toast({
        title: isEn ? "Link Copied" : "تم نسخ الرابط",
        description: url,
      });
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      toast({
        title: isEn ? "Copy manually" : "انسخ الرابط يدوياً",
        description: url,
      });
    }
  };

  const shareLink = async (url: string, titleText: string) => {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: titleText,
          text: isEn
            ? "Connect to Restocash ERP on the Local Network using your assigned user account:"
            : "رابط الدخول إلى برنامج Restocash ERP على الشبكة المحلية بحسب صلاحيات حسابك:",
          url,
        });
        return;
      } catch {
        // user cancelled or share unsupported
      }
    }
    await copyLink(url, "main");
  };

  return (
    <Card
      className="border-border/80 shadow-xs rounded-2xl overflow-hidden bg-card"
      dir={isEn ? "ltr" : "rtl"}
    >
      <CardHeader className="border-b border-border/60 pb-4 bg-muted/20">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
                isRunning
                  ? "border-emerald-600/30 bg-emerald-600/10 text-emerald-700 dark:text-emerald-400"
                  : "border-teal-600/25 bg-teal-600/10 text-teal-700 dark:text-teal-400"
              }`}
            >
              {isRunning ? <Wifi className="h-5 w-5" /> : <WifiOff className="h-5 w-5" />}
            </div>
            <div>
              <CardTitle className="text-base font-black text-foreground">
                {isEn
                  ? "Offline Local Network (LAN) Host"
                  : "إنشاء شبكة محلية للعمل أوفلاين (LAN)"}
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                {isEn
                  ? "Share the app over local Wi-Fi/Router without internet. Every user logs in with their own permissions."
                  : "شغّل البرنامج على شبكة الواي فاي أو الراوتر المحلي بدون إنترنت، ويدخل كل موظف عبر الرابط بحسابه وصلاحياته المعتمدة."}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isRunning ? (
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={isToggling}
                onClick={handleStopLan}
                className="rounded-xl font-black text-xs gap-1.5 whitespace-nowrap"
              >
                <Power className="h-3.5 w-3.5" />
                {isEn ? "Stop Local Network" : "إيقاف الشبكة المحلية"}
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                disabled={isToggling}
                onClick={handleStartLan}
                className="rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-black text-xs gap-1.5 whitespace-nowrap"
              >
                <Wifi className="h-3.5 w-3.5" />
                {isEn ? "Create Local Network (LAN)" : "عمل شبكة محلية وتوليد الرابط"}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void fetchLanStatus()}
              className="rounded-xl h-8 w-8 p-0"
              title={isEn ? "Refresh status" : "تحديث الحالة"}
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-5 space-y-5">
        {/* Clean metadata summary row */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground border-b border-border/50 pb-3">
          <span className="font-semibold text-foreground">
            {isEn ? "Connection:" : "حالة الاتصال:"}{" "}
            <strong className={isOnline ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}>
              {isOnline ? (isEn ? "Online (Cloud + LAN Ready)" : "متصل بالإنترنت (سحابي + محلي)") : (isEn ? "Offline Mode (LAN Ready)" : "وضع أوفلاين (جاهز للشبكة المحلية)")}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {isEn ? "LAN Server:" : "حالة الشبكة المحلية:"}{" "}
            <strong className={isRunning ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"}>
              {isRunning ? (isEn ? "Active" : "نشطة الآن") : (isEn ? "Standby" : "متوقفة")}
            </strong>
          </span>
          {serverMode === "desktop_server" && lanStatus && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {isEn ? "Connected Devices:" : "الأجهزة المتصلة:"}{" "}
                <strong className="text-foreground">{lanStatus.connectedClientsCount}</strong>
              </span>
              {lanStatus.hostname && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{lanStatus.hostname}</span>
                </>
              )}
            </>
          )}
        </div>

        {!isRunning ? (
          <div className="rounded-xl border border-dashed border-border bg-muted/20 p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-sm font-black text-foreground flex items-center gap-2">
                <Laptop className="h-4 w-4 text-teal-700" />
                {isEn
                  ? "Ready to host Restocash ERP on your Local Network"
                  : "جاهز لتحويل هذا الجهاز إلى خادم شبكة محلية للبرنامج"}
              </p>
              <p className="text-xs text-muted-foreground leading-relaxed max-w-2xl">
                {isEn
                  ? "Click 'Create Local Network (LAN)' to generate a shareable local link and QR code. Cashiers, captains, kitchen screens, and gate security can connect over Wi-Fi with zero internet, sign in according to their role permissions, and sync automatically when internet returns."
                  : "اضغط على «عمل شبكة محلية وتوليد الرابط» لفتح الوصول لجميع الأجهزة المتصلة بنفس الراوتر أو الواي فاي بدون إنترنت. يدخل كل مستخدم بحسابه وصلاحياته (كاشير، كابتن، مطبخ، أمن البوابة) وتتزامن البيانات لحظياً ثم تُرفع تلقائياً إلى Supabase عند عودة الإنترنت."}
              </p>
            </div>
            <Button
              type="button"
              onClick={handleStartLan}
              disabled={isToggling}
              className="rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-black text-xs px-5 h-10 gap-2 shrink-0"
            >
              <Wifi className="h-4 w-4" />
              {isEn ? "Start LAN & Generate Link" : "تشغيل الشبكة المحلية الآن"}
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
            {/* Links & Actions */}
            <div className="lg:col-span-2 space-y-4">
              {serverMode === "web_preview" && (
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-muted-foreground block">
                    {isEn
                      ? "Optional Local Host IP (when sharing from Desktop PC on Wi-Fi, e.g. 192.168.1.25):"
                      : "عنوان IP الجهاز المحلي (اختياري — يُكتشف تلقائياً في نسخة الكمبيوتر المثبتة):"}
                  </label>
                  <Input
                    dir="ltr"
                    value={customIp}
                    onChange={(e) => {
                      setCustomIp(e.target.value);
                      try {
                        window.localStorage.setItem(CUSTOM_LAN_IP_KEY, e.target.value);
                      } catch {}
                    }}
                    placeholder="192.168.1.25:4174"
                    className="h-9 text-xs font-mono"
                  />
                </div>
              )}

              {/* Primary App LAN Link */}
              <div className="space-y-1.5">
                <label className="text-xs font-black text-foreground flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  {isEn
                    ? "Local Network Access Link (Role-Based Login):"
                    : "رابط الدخول للبرنامج عبر الشبكة المحلية (حسب الصلاحيات):"}
                </label>
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                  <Input
                    dir="ltr"
                    readOnly
                    value={activeMainUrl}
                    className="h-10 font-mono text-sm font-bold bg-muted/40 select-all"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void copyLink(activeMainUrl, "main")}
                    className="h-10 px-3.5 rounded-xl text-xs font-black gap-1.5 shrink-0"
                  >
                    {copiedField === "main" ? (
                      <Check className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                    {isEn ? "Copy" : "نسخ"}
                  </Button>
                  <Button
                    type="button"
                    onClick={() => void shareLink(activeMainUrl, "Restocash ERP — Local Network")}
                    className="h-10 px-3.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-black gap-1.5 shrink-0"
                  >
                    <Share2 className="h-4 w-4" />
                    {isEn ? "Share" : "مشاركة"}
                  </Button>
                </div>
              </div>

              {/* Direct Gate Security Scanner Local Link */}
              <div className="space-y-1.5 pt-2 border-t border-border/60">
                <label className="text-xs font-black text-foreground flex items-center gap-1.5">
                  <ScanLine className="h-4 w-4 text-teal-700" />
                  {isEn
                    ? "Gate Security QR Scanner Local Link:"
                    : "رابط صفحة أمن البوابة (سكانر الكيو آر المحلي):"}
                </label>
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                  <Input
                    dir="ltr"
                    readOnly
                    value={activeGateUrl}
                    className="h-9 font-mono text-xs font-bold bg-muted/40 select-all"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void copyLink(activeGateUrl, "gate")}
                    className="h-9 px-3 rounded-xl text-xs font-bold gap-1.5 shrink-0"
                  >
                    {copiedField === "gate" ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {isEn ? "Copy" : "نسخ"}
                  </Button>
                  <a
                    href="/gate-scanner"
                    className="inline-flex items-center justify-center h-9 px-3 rounded-xl border border-teal-700/30 bg-teal-600/10 text-teal-800 dark:text-teal-300 text-xs font-black gap-1.5 hover:bg-teal-600/20 transition-colors shrink-0 no-underline"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    {isEn ? "Open Scanner" : "فتح صفحة الأمن"}
                  </a>
                </div>
              </div>

              {/* Additional detected LAN interfaces if multiple */}
              {serverMode === "desktop_server" && lanStatus && lanStatus.addresses.length > 1 && (
                <div className="pt-2 border-t border-border/50 text-xs text-muted-foreground space-y-1">
                  <span className="font-bold text-foreground">
                    {isEn ? "Other Local Network Interfaces:" : "عناوين شبكة محلية إضافية:"}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {lanStatus.addresses.map((item) => (
                      <button
                        key={item.address}
                        type="button"
                        onClick={() => void copyLink(item.url, "main")}
                        className="font-mono text-[11px] px-2.5 py-1 rounded-lg border border-border bg-background hover:bg-muted transition-colors"
                      >
                        {item.name}: {item.url}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Scannable QR Code for instant phone/tablet LAN connection */}
            <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-white p-4 text-center space-y-2">
              <QRCodeSVG value={activeMainUrl} size={148} level="M" includeMargin />
              <div className="text-xs font-black text-slate-900">
                {isEn ? "Scan to Join Local Network" : "امسح الكود للدخول من الجوال"}
              </div>
              <div className="text-[11px] text-slate-500 font-mono truncate max-w-full" dir="ltr">
                {activeMainUrl}
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
