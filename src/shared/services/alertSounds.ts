export type AlertChannelId =
  | "kitchen_new_order"
  | "chat_message"
  | "captain_new_order"
  | "captain_call"
  | "captain_bill"
  | "captain_kitchen_ready";

export type SoundPresetId =
  | "kitchen_alarm_bell"
  | "urgent_siren"
  | "chat_bubble_marimba"
  | "messenger_pop"
  | "service_bell"
  | "order_fanfare"
  | "cash_chime"
  | "ready_ding"
  | "crystal_triad";

export interface AlertSoundChannelConfig {
  id: AlertChannelId;
  enabled: boolean;
  preset: SoundPresetId;
  volume: number; // 0..1
  pitchMultiplier: number; // 0.6..1.5
  repeatCount: number; // 1..5
  customAudioDataUrl?: string | null;
  customAudioName?: string | null;
}

export type AlertSoundsSettingsMap = Record<AlertChannelId, AlertSoundChannelConfig>;

export interface SoundPresetMeta {
  id: SoundPresetId;
  labelAr: string;
  labelEn: string;
  descriptionAr: string;
}

export const SOUND_PRESETS: SoundPresetMeta[] = [
  {
    id: "kitchen_alarm_bell",
    labelAr: "جرس المطبخ القوي (مرتفع وواضح)",
    labelEn: "Kitchen Loud Bell",
    descriptionAr: "نغمة جرس معدنية صاعدة تقطع ضوضاء المطبخ وتُسمع في الجيب",
  },
  {
    id: "urgent_siren",
    labelAr: "إنذار مزدوج عالي الانتباه",
    labelEn: "Urgent Dual Chime",
    descriptionAr: "تنبيه متكرر ثنائي التردد لطلبات المطبخ المستعجلة",
  },
  {
    id: "chat_bubble_marimba",
    labelAr: "نغمة شات ماريمبا مميزة",
    labelEn: "Chat Marimba Pop",
    descriptionAr: "نغمة دردشة ناعمة ومميزة مختلفة تماماً عن أجراس المطبخ والصالة",
  },
  {
    id: "messenger_pop",
    labelAr: "فقاعة شات سريعة",
    labelEn: "Messenger Quick Pop",
    descriptionAr: "صوت إشعار رسالة قصير وسريع",
  },
  {
    id: "service_bell",
    labelAr: "جرس استدعاء الصالة",
    labelEn: "Service Desk Bell",
    descriptionAr: "جرس مزدوج حاد لاستدعاء الكابتن",
  },
  {
    id: "order_fanfare",
    labelAr: "نغمة طلبات الكابتن المتصاعدة",
    labelEn: "Order Fanfare",
    descriptionAr: "تتابع موسيقي صاعد عند وصول طلب طاولة جديد",
  },
  {
    id: "cash_chime",
    labelAr: "رنين الفاتورة والكاشير",
    labelEn: "Cashier Bill Chime",
    descriptionAr: "رنين ثلاثي واضح لطلب الحساب",
  },
  {
    id: "ready_ding",
    labelAr: "جرس جاهزية الطبق",
    labelEn: "Dish Ready Chime",
    descriptionAr: "رنين واضح لانتهاء تجهيز الطلب في المطبخ",
  },
  {
    id: "crystal_triad",
    labelAr: "رنين كريستال ثلاثي ناعم",
    labelEn: "Crystal Triad",
    descriptionAr: "ثلاث نغمات صافية ومتناغمة",
  },
];

export interface AlertChannelMeta {
  id: AlertChannelId;
  titleAr: string;
  titleEn: string;
  subtitleAr: string;
  category: "kitchen" | "chat" | "captain";
}

export const ALERT_CHANNELS_META: AlertChannelMeta[] = [
  {
    id: "kitchen_new_order",
    titleAr: "تنبيه المطبخ — أوردر جديد",
    titleEn: "Kitchen — New Order Alert",
    subtitleAr: "يعمل عند وصول أي طلب جديد إلى شاشة الفرن والمطبخ (يدعم الشاشة المقفولة)",
    category: "kitchen",
  },
  {
    id: "chat_message",
    titleAr: "تنبيه الشات — رسالة جديدة",
    titleEn: "Internal Chat — New Message",
    subtitleAr: "صوت مميز خاص بوصول رسائل الدردشة الداخلية بين الموظفين",
    category: "chat",
  },
  {
    id: "captain_new_order",
    titleAr: "تنبيه الكابتن — طلب عميل جديد (QR)",
    titleEn: "Captain — New Customer QR Order",
    subtitleAr: "يعمل عند إرسال العميل طلباً من باركود الطاولة",
    category: "captain",
  },
  {
    id: "captain_call",
    titleAr: "تنبيه الكابتن — استدعاء للطاولة",
    titleEn: "Captain — Call Captain Alert",
    subtitleAr: "يعمل عند ضغط العميل على زر استدعاء الكابتن",
    category: "captain",
  },
  {
    id: "captain_bill",
    titleAr: "تنبيه الكابتن — طلب الفاتورة",
    titleEn: "Captain — Bill Request Alert",
    subtitleAr: "يعمل عند طلب العميل للحساب أو الشيك",
    category: "captain",
  },
  {
    id: "captain_kitchen_ready",
    titleAr: "تنبيه الكابتن — جاهزية الطلب من المطبخ",
    titleEn: "Captain — Kitchen Ready Alert",
    subtitleAr: "يعمل عند ضغط الشيف على تم التجهيز في شاشة المطبخ",
    category: "captain",
  },
];

export const DEFAULT_ALERT_SOUNDS_CONFIG: AlertSoundsSettingsMap = {
  kitchen_new_order: {
    id: "kitchen_new_order",
    enabled: true,
    preset: "kitchen_alarm_bell",
    volume: 0.98,
    pitchMultiplier: 1.0,
    repeatCount: 2,
    customAudioDataUrl: null,
    customAudioName: null,
  },
  chat_message: {
    id: "chat_message",
    enabled: true,
    preset: "chat_bubble_marimba",
    volume: 0.78,
    pitchMultiplier: 1.0,
    repeatCount: 1,
    customAudioDataUrl: null,
    customAudioName: null,
  },
  captain_new_order: {
    id: "captain_new_order",
    enabled: true,
    preset: "order_fanfare",
    volume: 0.92,
    pitchMultiplier: 1.0,
    repeatCount: 1,
    customAudioDataUrl: null,
    customAudioName: null,
  },
  captain_call: {
    id: "captain_call",
    enabled: true,
    preset: "service_bell",
    volume: 0.95,
    pitchMultiplier: 1.0,
    repeatCount: 1,
    customAudioDataUrl: null,
    customAudioName: null,
  },
  captain_bill: {
    id: "captain_bill",
    enabled: true,
    preset: "cash_chime",
    volume: 0.9,
    pitchMultiplier: 1.0,
    repeatCount: 1,
    customAudioDataUrl: null,
    customAudioName: null,
  },
  captain_kitchen_ready: {
    id: "captain_kitchen_ready",
    enabled: true,
    preset: "ready_ding",
    volume: 0.92,
    pitchMultiplier: 1.0,
    repeatCount: 1,
    customAudioDataUrl: null,
    customAudioName: null,
  },
};

export const ALERT_SOUNDS_STORAGE_KEY = "restocash_alert_sound_settings_v1";
export const ALERT_SOUNDS_UPDATED_EVENT = "alert_sounds_updated";
const ALERT_SOUNDS_BC_NAME = "restocash_alert_sounds_bc";

let sharedAudioCtx: AudioContext | null = null;
let sharedCompressor: DynamicsCompressorNode | null = null;
let sharedMasterGain: GainNode | null = null;
let audioUnlockBound = false;

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, val));
}

export function getAlertSoundsConfig(): AlertSoundsSettingsMap {
  const base: AlertSoundsSettingsMap = {
    kitchen_new_order: { ...DEFAULT_ALERT_SOUNDS_CONFIG.kitchen_new_order },
    chat_message: { ...DEFAULT_ALERT_SOUNDS_CONFIG.chat_message },
    captain_new_order: { ...DEFAULT_ALERT_SOUNDS_CONFIG.captain_new_order },
    captain_call: { ...DEFAULT_ALERT_SOUNDS_CONFIG.captain_call },
    captain_bill: { ...DEFAULT_ALERT_SOUNDS_CONFIG.captain_bill },
    captain_kitchen_ready: { ...DEFAULT_ALERT_SOUNDS_CONFIG.captain_kitchen_ready },
  };

  try {
    if (typeof window === "undefined" || typeof localStorage === "undefined") return base;
    const raw = localStorage.getItem(ALERT_SOUNDS_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return base;

    (Object.keys(base) as AlertChannelId[]).forEach((ch) => {
      const incoming = parsed[ch];
      if (!incoming || typeof incoming !== "object") return;
      base[ch] = {
        ...base[ch],
        enabled: typeof incoming.enabled === "boolean" ? incoming.enabled : base[ch].enabled,
        preset: SOUND_PRESETS.some((p) => p.id === incoming.preset)
          ? incoming.preset
          : base[ch].preset,
        volume:
          typeof incoming.volume === "number"
            ? clamp(incoming.volume, 0, 1)
            : base[ch].volume,
        pitchMultiplier:
          typeof incoming.pitchMultiplier === "number"
            ? clamp(incoming.pitchMultiplier, 0.6, 1.5)
            : base[ch].pitchMultiplier,
        repeatCount:
          typeof incoming.repeatCount === "number"
            ? Math.round(clamp(incoming.repeatCount, 1, 5))
            : base[ch].repeatCount,
        customAudioDataUrl:
          typeof incoming.customAudioDataUrl === "string" && incoming.customAudioDataUrl.startsWith("data:audio/")
            ? incoming.customAudioDataUrl
            : null,
        customAudioName:
          typeof incoming.customAudioName === "string" ? incoming.customAudioName : null,
      };
    });
  } catch {
    // ignore storage parse failures
  }

  return base;
}

export function getChannelSoundConfig(channel: AlertChannelId): AlertSoundChannelConfig {
  const all = getAlertSoundsConfig();
  return all[channel] || { ...DEFAULT_ALERT_SOUNDS_CONFIG[channel] };
}

function broadcastSoundConfigUpdate() {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(ALERT_SOUNDS_UPDATED_EVENT));
    if ("BroadcastChannel" in window) {
      const bc = new BroadcastChannel(ALERT_SOUNDS_BC_NAME);
      bc.postMessage({ type: ALERT_SOUNDS_UPDATED_EVENT });
      bc.close();
    }
  } catch {
    // ignore
  }
}

export function saveAlertSoundsConfig(next: AlertSoundsSettingsMap): AlertSoundsSettingsMap {
  try {
    if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
      localStorage.setItem(ALERT_SOUNDS_STORAGE_KEY, JSON.stringify(next));
      broadcastSoundConfigUpdate();
    }
  } catch (e) {
    console.warn("Could not save alert sound settings:", e);
  }
  return next;
}

export function updateChannelSoundConfig(
  channel: AlertChannelId,
  patch: Partial<AlertSoundChannelConfig>,
): AlertSoundsSettingsMap {
  const current = getAlertSoundsConfig();
  const prevCh = current[channel] || DEFAULT_ALERT_SOUNDS_CONFIG[channel];
  const updated: AlertSoundChannelConfig = {
    ...prevCh,
    ...patch,
    id: channel,
    volume:
      patch.volume !== undefined ? clamp(Number(patch.volume), 0, 1) : prevCh.volume,
    pitchMultiplier:
      patch.pitchMultiplier !== undefined
        ? clamp(Number(patch.pitchMultiplier), 0.6, 1.5)
        : prevCh.pitchMultiplier,
    repeatCount:
      patch.repeatCount !== undefined
        ? Math.round(clamp(Number(patch.repeatCount), 1, 5))
        : prevCh.repeatCount,
  };
  const next = { ...current, [channel]: updated };
  return saveAlertSoundsConfig(next);
}

export function resetAlertSoundsToDefaults(): AlertSoundsSettingsMap {
  const defaults: AlertSoundsSettingsMap = {
    kitchen_new_order: { ...DEFAULT_ALERT_SOUNDS_CONFIG.kitchen_new_order },
    chat_message: { ...DEFAULT_ALERT_SOUNDS_CONFIG.chat_message },
    captain_new_order: { ...DEFAULT_ALERT_SOUNDS_CONFIG.captain_new_order },
    captain_call: { ...DEFAULT_ALERT_SOUNDS_CONFIG.captain_call },
    captain_bill: { ...DEFAULT_ALERT_SOUNDS_CONFIG.captain_bill },
    captain_kitchen_ready: { ...DEFAULT_ALERT_SOUNDS_CONFIG.captain_kitchen_ready },
  };
  return saveAlertSoundsConfig(defaults);
}

export function getOrCreateSharedAudioContext(): {
  ctx: AudioContext;
  output: AudioNode;
} | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
    sharedAudioCtx = new AudioCtx();
    sharedCompressor = sharedAudioCtx.createDynamicsCompressor();
    sharedCompressor.threshold.setValueAtTime(-14, sharedAudioCtx.currentTime);
    sharedCompressor.knee.setValueAtTime(12, sharedAudioCtx.currentTime);
    sharedCompressor.ratio.setValueAtTime(6, sharedAudioCtx.currentTime);
    sharedCompressor.attack.setValueAtTime(0.003, sharedAudioCtx.currentTime);
    sharedCompressor.release.setValueAtTime(0.15, sharedAudioCtx.currentTime);

    sharedMasterGain = sharedAudioCtx.createGain();
    sharedMasterGain.gain.setValueAtTime(0.95, sharedAudioCtx.currentTime);

    sharedCompressor.connect(sharedMasterGain);
    sharedMasterGain.connect(sharedAudioCtx.destination);
  }

  if (sharedAudioCtx.state === "suspended") {
    sharedAudioCtx.resume().catch(() => {});
  }

  return sharedCompressor ? { ctx: sharedAudioCtx, output: sharedCompressor } : null;
}

export function initGlobalAlertAudioUnlock(): void {
  if (typeof window === "undefined" || audioUnlockBound) return;
  audioUnlockBound = true;

  const unlock = () => {
    const nodes = getOrCreateSharedAudioContext();
    if (nodes && nodes.ctx.state === "suspended") {
      nodes.ctx.resume().catch(() => {});
    }
  };

  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock, { passive: true });
  window.addEventListener("touchstart", unlock, { passive: true });
}

type SynthNoteSpec = {
  freq: number;
  endFreq?: number;
  offset: number;
  duration: number;
  wave?: OscillatorType;
  gain?: number;
  metallic?: boolean;
};

const PRESET_PATTERNS: Record<SoundPresetId, { cycleSec: number; notes: SynthNoteSpec[] }> = {
  kitchen_alarm_bell: {
    cycleSec: 0.95,
    notes: [
      { freq: 987.77, offset: 0.0, duration: 0.24, wave: "triangle", gain: 0.9, metallic: true },
      { freq: 1318.51, offset: 0.14, duration: 0.26, wave: "triangle", gain: 0.95, metallic: true },
      { freq: 1760.0, offset: 0.28, duration: 0.45, wave: "triangle", gain: 0.98, metallic: true },
    ],
  },
  urgent_siren: {
    cycleSec: 1.0,
    notes: [
      { freq: 1244.51, endFreq: 1567.98, offset: 0.0, duration: 0.28, wave: "sawtooth", gain: 0.65, metallic: true },
      { freq: 1567.98, endFreq: 1174.66, offset: 0.3, duration: 0.28, wave: "sawtooth", gain: 0.65, metallic: true },
      { freq: 1760.0, offset: 0.6, duration: 0.34, wave: "triangle", gain: 0.9, metallic: true },
    ],
  },
  chat_bubble_marimba: {
    cycleSec: 0.55,
    notes: [
      { freq: 523.25, endFreq: 659.25, offset: 0.0, duration: 0.13, wave: "sine", gain: 0.62 },
      { freq: 783.99, offset: 0.11, duration: 0.16, wave: "sine", gain: 0.68 },
      { freq: 1046.5, offset: 0.22, duration: 0.26, wave: "sine", gain: 0.52 },
    ],
  },
  messenger_pop: {
    cycleSec: 0.48,
    notes: [
      { freq: 587.33, endFreq: 932.33, offset: 0.0, duration: 0.14, wave: "sine", gain: 0.55 },
      { freq: 1174.66, offset: 0.09, duration: 0.24, wave: "triangle", gain: 0.42 },
    ],
  },
  service_bell: {
    cycleSec: 1.15,
    notes: [
      { freq: 1174.66, offset: 0.0, duration: 0.28, wave: "triangle", gain: 0.9, metallic: true },
      { freq: 1567.98, offset: 0.16, duration: 0.34, wave: "triangle", gain: 0.92, metallic: true },
      { freq: 1174.66, offset: 0.48, duration: 0.28, wave: "triangle", gain: 0.9, metallic: true },
      { freq: 1567.98, offset: 0.64, duration: 0.42, wave: "triangle", gain: 0.95, metallic: true },
    ],
  },
  order_fanfare: {
    cycleSec: 1.05,
    notes: [
      { freq: 880.0, offset: 0.0, duration: 0.24, wave: "triangle", gain: 0.86, metallic: true },
      { freq: 1174.66, offset: 0.16, duration: 0.26, wave: "triangle", gain: 0.9, metallic: true },
      { freq: 1567.98, offset: 0.32, duration: 0.42, wave: "triangle", gain: 0.95, metallic: true },
      { freq: 1760.0, offset: 0.56, duration: 0.44, wave: "triangle", gain: 0.92, metallic: true },
    ],
  },
  cash_chime: {
    cycleSec: 0.88,
    notes: [
      { freq: 1046.5, offset: 0.0, duration: 0.26, wave: "triangle", gain: 0.88, metallic: true },
      { freq: 1318.51, offset: 0.18, duration: 0.28, wave: "triangle", gain: 0.92, metallic: true },
      { freq: 1567.98, offset: 0.36, duration: 0.42, wave: "triangle", gain: 0.92, metallic: true },
    ],
  },
  ready_ding: {
    cycleSec: 0.9,
    notes: [
      { freq: 987.77, offset: 0.0, duration: 0.22, wave: "triangle", gain: 0.86, metallic: true },
      { freq: 1318.51, offset: 0.16, duration: 0.26, wave: "triangle", gain: 0.9, metallic: true },
      { freq: 1975.53, offset: 0.34, duration: 0.45, wave: "triangle", gain: 0.94, metallic: true },
    ],
  },
  crystal_triad: {
    cycleSec: 0.85,
    notes: [
      { freq: 659.25, offset: 0.0, duration: 0.24, wave: "sine", gain: 0.6 },
      { freq: 830.61, offset: 0.16, duration: 0.26, wave: "sine", gain: 0.65 },
      { freq: 1318.51, offset: 0.32, duration: 0.42, wave: "sine", gain: 0.7 },
    ],
  },
};

function schedulePresetCycle(
  ctx: AudioContext,
  output: AudioNode,
  preset: SoundPresetId,
  baseOffsetSec: number,
  volumeScale: number,
  pitchScale: number,
): number {
  const pattern = PRESET_PATTERNS[preset] || PRESET_PATTERNS.kitchen_alarm_bell;
  for (const spec of pattern.notes) {
    const start = ctx.currentTime + baseOffsetSec + spec.offset;
    const end = start + spec.duration;
    const startFreq = clamp(spec.freq * pitchScale, 120, 6000);
    const targetGain = clamp((spec.gain ?? 0.8) * volumeScale, 0.001, 1.0);

    const oscMain = ctx.createOscillator();
    const gainMain = ctx.createGain();
    oscMain.type = spec.wave || "triangle";
    oscMain.frequency.setValueAtTime(startFreq, start);
    if (spec.endFreq) {
      oscMain.frequency.exponentialRampToValueAtTime(
        clamp(spec.endFreq * pitchScale, 120, 6000),
        end,
      );
    }

    gainMain.gain.setValueAtTime(0.0001, start);
    gainMain.gain.linearRampToValueAtTime(targetGain, start + 0.012);
    gainMain.gain.exponentialRampToValueAtTime(0.001, end);

    oscMain.connect(gainMain);
    gainMain.connect(output);
    oscMain.start(start);
    oscMain.stop(end + 0.02);

    if (spec.metallic) {
      const oscHarmonic = ctx.createOscillator();
      const gainHarmonic = ctx.createGain();
      oscHarmonic.type = "sine";
      oscHarmonic.frequency.setValueAtTime(clamp(startFreq * 2, 200, 9000), start);

      gainHarmonic.gain.setValueAtTime(0.0001, start);
      gainHarmonic.gain.linearRampToValueAtTime(targetGain * 0.42, start + 0.01);
      gainHarmonic.gain.exponentialRampToValueAtTime(0.001, start + spec.duration * 0.75);

      oscHarmonic.connect(gainHarmonic);
      gainHarmonic.connect(output);
      oscHarmonic.start(start);
      oscHarmonic.stop(end + 0.02);
    }
  }
  return pattern.cycleSec;
}

function playCustomAudioFile(
  dataUrl: string,
  volume: number,
  repeatCount: number,
  onFallback: () => void,
): boolean {
  try {
    let remaining = Math.max(1, Math.round(repeatCount));
    const playOnce = () => {
      try {
        const audio = new Audio(dataUrl);
        audio.volume = clamp(volume, 0, 1);
        audio.onended = () => {
          remaining -= 1;
          if (remaining > 0) {
            window.setTimeout(playOnce, 180);
          }
        };
        const playPromise = audio.play();
        if (playPromise && typeof playPromise.catch === "function") {
          playPromise.catch(() => {
            onFallback();
          });
        }
      } catch {
        onFallback();
      }
    };
    playOnce();
    return true;
  } catch {
    return false;
  }
}

export function playAlertSound(
  channel: AlertChannelId,
  options?: {
    force?: boolean;
    overrideConfig?: AlertSoundChannelConfig;
    vibratePattern?: number[];
  },
): boolean {
  try {
    if (typeof window === "undefined") return false;
    const cfg = options?.overrideConfig || getChannelSoundConfig(channel);
    if (!options?.force && !cfg.enabled) return false;
    if (cfg.volume <= 0.001) return false;

    const repeatCount = Math.round(clamp(cfg.repeatCount || 1, 1, 5));

    const playSynthesized = () => {
      const nodes = getOrCreateSharedAudioContext();
      if (!nodes) return false;
      const { ctx, output } = nodes;
      let offset = 0;
      for (let i = 0; i < repeatCount; i++) {
        const cycleLen = schedulePresetCycle(
          ctx,
          output,
          cfg.preset,
          offset,
          cfg.volume,
          cfg.pitchMultiplier,
        );
        offset += cycleLen + 0.18;
      }
      return true;
    };

    if (options?.vibratePattern && typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      try {
        navigator.vibrate(options.vibratePattern);
      } catch {
        // ignore vibration failure
      }
    }

    if (cfg.customAudioDataUrl && cfg.customAudioDataUrl.startsWith("data:audio/")) {
      return playCustomAudioFile(cfg.customAudioDataUrl, cfg.volume, repeatCount, () => {
        playSynthesized();
      });
    }

    return playSynthesized();
  } catch {
    return false;
  }
}

/**
 * Generates an inaudible 1-second PCM WAV data URL used only to keep mobile browser
 * MediaSession & AudioContext active when the chef locks the phone screen in their pocket.
 */
export function buildSilentKeepAliveWavDataUrl(): string {
  const sampleRate = 8000;
  const numSamples = sampleRate; // 1 second
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  // Micro-level dither (+/-1 LSB) prevents OS audio hardware auto-suspend on some phones
  for (let i = 0; i < numSamples; i++) {
    view.setInt16(44 + i * 2, i % 2 === 0 ? 1 : -1, true);
  }

  let binary = "";
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `data:audio/wav;base64,${btoa(binary)}`;
}

/**
 * Fires an OS-level Notification via Service Worker (or Notification fallback) so
 * mobile phones wake up / chime / vibrate in the chef's pocket even with screen locked.
 */
export async function showKitchenSystemNotification(payload: {
  title: string;
  body: string;
  tag?: string;
}): Promise<boolean> {
  if (typeof window === "undefined" || !("Notification" in window)) return false;
  if (Notification.permission !== "granted") return false;

  const notifOptions: NotificationOptions & Record<string, any> = {
    body: payload.body,
    icon: "/icons/pwa-192x192.png",
    badge: "/icons/pwa-192x192.png",
    tag: payload.tag || `kitchen-order-${Date.now()}`,
    renotify: true,
    requireInteraction: true,
    silent: false,
    vibrate: [350, 120, 350, 120, 500],
    data: { url: "/oven" },
  };

  try {
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === "function") {
        await reg.showNotification(payload.title, notifOptions);
        return true;
      }
    }
  } catch {
    // Fall back to direct Notification constructor below
  }

  try {
    const n = new Notification(payload.title, notifOptions);
    n.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore
      }
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}
