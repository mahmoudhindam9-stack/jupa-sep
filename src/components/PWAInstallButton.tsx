import React, { useState } from "react";
import { Download, X } from "lucide-react";
import { usePWAInstall } from "@/shared/hooks/usePWAInstall";
import { useSettings } from "@/hooks/use-settings";

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { lang } = useSettings();
  const isAr = (lang || "ar") === "ar";
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors shrink-0 whitespace-nowrap cursor-pointer"
        title={isAr ? "تثبيت التطبيق للعمل أوفلاين على الجهاز" : "Install App for Offline Desktop Use"}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden xl:inline">{isAr ? "تثبيت التطبيق" : "Install App"}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-border bg-background hover:bg-muted text-foreground text-xs font-bold transition-colors shrink-0 whitespace-nowrap cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 shrink-0 text-primary" />
          <span className="hidden xl:inline">{isAr ? "تثبيت التطبيق" : "Install App"}</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div
              className="w-full max-w-sm rounded-2xl bg-card border border-border p-5 shadow-xl text-foreground"
              dir={isAr ? "rtl" : "ltr"}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-black">
                  {isAr ? "تثبيت Restocash على iPhone / iPad" : "Install Restocash on iOS"}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 rounded-lg hover:bg-muted cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="mt-3 text-xs leading-6 text-muted-foreground">
                {isAr ? (
                  <>
                    1. اضغط على زر <strong>المشاركة (Share)</strong> في شريط Safari.
                    <br />
                    2. اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.
                  </>
                ) : (
                  <>
                    1. Tap the <strong>Share</strong> button in Safari.
                    <br />
                    2. Tap <strong>Add to Home Screen</strong>.
                  </>
                )}
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full h-9 rounded-xl bg-primary text-primary-foreground text-xs font-black cursor-pointer"
              >
                {isAr ? "حسناً" : "Got it"}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
