import React, { useEffect, useRef, useState } from "react";
import {
  ALERT_CHANNELS_META,
  ALERT_SOUNDS_UPDATED_EVENT,
  AlertChannelId,
  AlertSoundChannelConfig,
  AlertSoundsSettingsMap,
  SOUND_PRESETS,
  SoundPresetId,
  getAlertSoundsConfig,
  initGlobalAlertAudioUnlock,
  playAlertSound,
  resetAlertSoundsToDefaults,
  updateChannelSoundConfig,
} from "@/shared/services/alertSounds";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import {
  BellRing,
  ChefHat,
  MessageCircle,
  Music,
  Play,
  RotateCcw,
  Sliders,
  Trash2,
  Upload,
  UtensilsCrossed,
  Volume2,
  VolumeX,
} from "lucide-react";

const MAX_CUSTOM_AUDIO_BYTES = 1_500_000; // 1.5 MB to keep localStorage responsive

export function AlertSoundsManagerCard() {
  const { toast } = useToast();
  const [config, setConfig] = useState<AlertSoundsSettingsMap>(() => getAlertSoundsConfig());
  const fileInputsRef = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    initGlobalAlertAudioUnlock();
    const syncFromStorage = () => {
      setConfig(getAlertSoundsConfig());
    };
    window.addEventListener(ALERT_SOUNDS_UPDATED_EVENT, syncFromStorage);
    window.addEventListener("storage", syncFromStorage);

    let bc: BroadcastChannel | null = null;
    if (typeof window !== "undefined" && "BroadcastChannel" in window) {
      try {
        bc = new BroadcastChannel("restocash_alert_sounds_bc");
        bc.onmessage = syncFromStorage;
      } catch {
        // ignore
      }
    }

    return () => {
      window.removeEventListener(ALERT_SOUNDS_UPDATED_EVENT, syncFromStorage);
      window.removeEventListener("storage", syncFromStorage);
      if (bc) {
        try {
          bc.close();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const handlePatch = (
    channel: AlertChannelId,
    patch: Partial<AlertSoundChannelConfig>,
  ) => {
    const next = updateChannelSoundConfig(channel, patch);
    setConfig(next);
  };

  const handlePreview = (channel: AlertChannelId) => {
    initGlobalAlertAudioUnlock();
    const ok = playAlertSound(channel, {
      force: true,
      overrideConfig: config[channel],
      vibratePattern: [160, 70, 160],
    });
    if (!ok) {
      toast({
        title: "تعذر تشغيل الصوت",
        description: "تأكد من رفع مستوى الصوت في الجهاز أو أن المتصفح يدعم الصوت.",
        variant: "destructive",
      });
    }
  };

  const handleUploadAudio = (
    channel: AlertChannelId,
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (!file.type.startsWith("audio/")) {
      toast({
        title: "ملف غير صالح",
        description: "يرجى اختيار ملف صوتي صالح (MP3 / WAV / OGG / M4A).",
        variant: "destructive",
      });
      return;
    }

    if (file.size > MAX_CUSTOM_AUDIO_BYTES) {
      toast({
        title: "حجم الملف كبير جداً",
        description: "الحد الأقصى لحجم النغمة المخصصة هو 1.5 ميجابايت حتى يعمل بسرعة وبدون بطء.",
        variant: "destructive",
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      if (!result.startsWith("data:audio/")) {
        toast({
          title: "تعذر قراءة الملف الصوتي",
          description: "تأكد من أن الصيغة مدعومة وحاول مرة أخرى.",
          variant: "destructive",
        });
        return;
      }
      const next = updateChannelSoundConfig(channel, {
        customAudioDataUrl: result,
        customAudioName: file.name,
        enabled: true,
      });
      setConfig(next);
      playAlertSound(channel, {
        force: true,
        overrideConfig: next[channel],
      });
      toast({
        title: "تم حفظ النغمة المخصصة",
        description: `تم تعيين "${file.name}" لهذا التنبيه وتجربته بنجاح.`,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleResetAll = () => {
    const defaults = resetAlertSoundsToDefaults();
    setConfig(defaults);
    toast({
      title: "تمت استعادة الأصوات الافتراضية",
      description: "تم إرجاع جميع أصوات المطبخ والشات والكابتن للإعدادات الأصلية.",
    });
  };

  const renderCategoryIcon = (category: "kitchen" | "chat" | "captain") => {
    if (category === "kitchen") return <ChefHat size={18} className="text-orange-600" />;
    if (category === "chat") return <MessageCircle size={18} className="text-sky-600" />;
    return <UtensilsCrossed size={18} className="text-emerald-600" />;
  };

  const renderCategoryBadge = (category: "kitchen" | "chat" | "captain") => {
    if (category === "kitchen") {
      return (
        <Badge className="bg-orange-100 text-orange-800 border-orange-200 font-bold text-[10px]">
          المطبخ والفرن
        </Badge>
      );
    }
    if (category === "chat") {
      return (
        <Badge className="bg-sky-100 text-sky-800 border-sky-200 font-bold text-[10px]">
          الدردشة الداخلية
        </Badge>
      );
    }
    return (
      <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 font-bold text-[10px]">
        الكابتن والصالة
      </Badge>
    );
  };

  return (
    <Card className="border-border/80 shadow-sm rounded-2xl overflow-hidden bg-card" dir="rtl">
      <CardHeader className="border-b border-border/50 pb-4 bg-muted/20">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="text-base sm:text-lg font-black text-foreground flex items-center gap-2">
              <Sliders size={20} className="text-orange-600" />
              تخصيص وتعديل أصوات التنبيهات (المطبخ، الشات، والكابتن)
            </CardTitle>
            <CardDescription className="text-xs font-medium">
              تحكم في نغمة كل تنبيه، درجة الصوت، السرعة والحدة، عدد التكرار، أو ارفع ملف نغمة خاصة
              (MP3/WAV) مع المعاينة الفورية.
            </CardDescription>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleResetAll}
            className="gap-1.5 text-xs font-black rounded-xl border-amber-300 text-amber-800 hover:bg-amber-50 cursor-pointer shrink-0"
          >
            <RotateCcw size={14} />
            إعادة ضبط الكل للافتراضي
          </Button>
        </div>
      </CardHeader>

      <CardContent className="p-4 sm:p-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {ALERT_CHANNELS_META.map((meta) => {
            const chCfg = config[meta.id];
            const volumePct = Math.round((chCfg?.volume ?? 0.9) * 100);
            const pitchVal = Number((chCfg?.pitchMultiplier ?? 1).toFixed(2));
            const repeatVal = chCfg?.repeatCount ?? 1;
            const hasCustom = Boolean(chCfg?.customAudioDataUrl);

            return (
              <div
                key={meta.id}
                className={`rounded-2xl border-2 p-4 space-y-4 transition-colors ${
                  chCfg.enabled
                    ? "border-border/80 bg-background shadow-2xs"
                    : "border-border/40 bg-muted/30 opacity-80"
                }`}
              >
                {/* Header */}
                <div className="flex items-start justify-between gap-3 border-b border-border/50 pb-3">
                  <div className="flex items-start gap-2.5">
                    <div className="p-2 rounded-xl bg-muted border border-border/60 shrink-0 mt-0.5">
                      {renderCategoryIcon(meta.category)}
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-black text-sm text-foreground">{meta.titleAr}</h3>
                        {renderCategoryBadge(meta.category)}
                      </div>
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        {meta.subtitleAr}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Label
                      htmlFor={`switch-${meta.id}`}
                      className="text-[11px] font-bold text-muted-foreground cursor-pointer"
                    >
                      {chCfg.enabled ? "مفعل" : "معطل"}
                    </Label>
                    <Switch
                      id={`switch-${meta.id}`}
                      checked={chCfg.enabled}
                      onCheckedChange={(checked) => handlePatch(meta.id, { enabled: checked })}
                    />
                  </div>
                </div>

                {/* Preset Selector + Preview */}
                <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2.5 items-end">
                  <div className="space-y-1">
                    <label
                      htmlFor={`preset-${meta.id}`}
                      className="text-xs font-bold text-foreground flex items-center gap-1.5"
                    >
                      <BellRing size={13} className="text-primary" />
                      نغمة التنبيه المدمجة
                    </label>
                    <select
                      id={`preset-${meta.id}`}
                      value={chCfg.preset}
                      disabled={hasCustom}
                      onChange={(e) =>
                        handlePatch(meta.id, { preset: e.target.value as SoundPresetId })
                      }
                      className="w-full h-9 rounded-xl border border-input bg-background px-3 text-xs font-bold text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60"
                    >
                      {SOUND_PRESETS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.labelAr}
                        </option>
                      ))}
                    </select>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handlePreview(meta.id)}
                    className="h-9 gap-1.5 font-black text-xs rounded-xl bg-slate-900 hover:bg-slate-800 text-white cursor-pointer"
                  >
                    <Play size={13} />
                    تجربة الصوت
                  </Button>
                </div>

                {/* Volume, Pitch, Repeat */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-muted/30 border border-border/50 rounded-xl p-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold">
                      <span className="flex items-center gap-1 text-foreground">
                        {volumePct === 0 ? <VolumeX size={12} /> : <Volume2 size={12} />}
                        مستوى الصوت
                      </span>
                      <span className="font-mono text-primary">{volumePct}%</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      step={5}
                      value={volumePct}
                      onChange={(e) =>
                        handlePatch(meta.id, { volume: Number(e.target.value) / 100 })
                      }
                      className="w-full accent-orange-600 cursor-pointer"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold">
                      <span className="text-foreground">حدة النغمة (Pitch)</span>
                      <span className="font-mono text-primary">{pitchVal}x</span>
                    </div>
                    <input
                      type="range"
                      min={0.65}
                      max={1.45}
                      step={0.05}
                      value={pitchVal}
                      disabled={hasCustom}
                      onChange={(e) =>
                        handlePatch(meta.id, { pitchMultiplier: Number(e.target.value) })
                      }
                      className="w-full accent-orange-600 cursor-pointer disabled:opacity-50"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold">
                      <span className="text-foreground">عدد الرنات بالمرة</span>
                      <span className="font-mono text-primary">{repeatVal}×</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={5}
                      step={1}
                      value={repeatVal}
                      onChange={(e) =>
                        handlePatch(meta.id, { repeatCount: Number(e.target.value) })
                      }
                      className="w-full accent-orange-600 cursor-pointer"
                    />
                  </div>
                </div>

                {/* Custom Uploaded Audio File */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border/50">
                  <div className="flex items-center gap-2 min-w-0">
                    <Music size={14} className="text-purple-600 shrink-0" />
                    {hasCustom ? (
                      <span className="text-[11px] font-bold text-purple-800 bg-purple-50 border border-purple-200 px-2 py-0.5 rounded-lg truncate max-w-[200px]">
                        ملف مخصص: {chCfg.customAudioName || "نغمة مرفوعة"}
                      </span>
                    ) : (
                      <span className="text-[11px] text-muted-foreground font-medium">
                        يمكنك رفع ملف نغمة خاصة (MP3 / WAV)
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      ref={(el) => {
                        fileInputsRef.current[meta.id] = el;
                      }}
                      type="file"
                      accept="audio/*"
                      className="hidden"
                      onChange={(e) => handleUploadAudio(meta.id, e)}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => fileInputsRef.current[meta.id]?.click()}
                      className="h-7 px-2.5 text-[11px] font-bold gap-1 rounded-lg cursor-pointer"
                    >
                      <Upload size={12} />
                      {hasCustom ? "تغيير الملف" : "رفع نغمة"}
                    </Button>
                    {hasCustom && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          handlePatch(meta.id, {
                            customAudioDataUrl: null,
                            customAudioName: null,
                          })
                        }
                        className="h-7 px-2 text-[11px] font-bold text-rose-600 hover:bg-rose-50 gap-1 rounded-lg cursor-pointer"
                      >
                        <Trash2 size={12} />
                        إزالة
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
