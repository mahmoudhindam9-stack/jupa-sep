import {
  AlertChannelId,
  initGlobalAlertAudioUnlock,
  playAlertSound,
} from "@/shared/services/alertSounds";

export type CaptainAlertSoundKind =
  | "call_captain"
  | "new_order"
  | "request_bill"
  | "kitchen_ready";

const CAPTAIN_AUDIO_MUTED_KEY = "restocash_captain_sound_muted_v1";

function isAllowedCaptainAudioPath(): boolean {
  if (typeof window === "undefined") return false;
  const p = window.location.pathname || "";
  return (
    p.startsWith("/captain") ||
    p.startsWith("/admin/restaurant") ||
    p.startsWith("/pos") ||
    p.startsWith("/oven")
  );
}

export function isCaptainSoundMuted(): boolean {
  try {
    if (typeof window === "undefined" || typeof localStorage === "undefined") return false;
    return localStorage.getItem(CAPTAIN_AUDIO_MUTED_KEY) === "1";
  } catch {
    return false;
  }
}

export function setCaptainSoundMuted(muted: boolean): void {
  try {
    if (typeof window === "undefined" || typeof localStorage === "undefined") return;
    localStorage.setItem(CAPTAIN_AUDIO_MUTED_KEY, muted ? "1" : "0");
  } catch {
    // ignore storage errors
  }
}

export function initCaptainAudioUnlock(): void {
  initGlobalAlertAudioUnlock();
}

const KIND_TO_CHANNEL: Record<CaptainAlertSoundKind, AlertChannelId> = {
  call_captain: "captain_call",
  new_order: "captain_new_order",
  request_bill: "captain_bill",
  kitchen_ready: "captain_kitchen_ready",
};

/**
 * Plays a loud, crystal-clear multi-harmonic restaurant bell / alert chime
 * using the central developer-customizable alertSounds engine.
 */
export function playCaptainAlertSound(
  kind: CaptainAlertSoundKind = "call_captain",
  options?: { force?: boolean },
): boolean {
  try {
    if (typeof window === "undefined") return false;
    if (!options?.force && !isAllowedCaptainAudioPath()) return false;
    if (!options?.force && isCaptainSoundMuted()) return false;

    const channel = KIND_TO_CHANNEL[kind] || "captain_call";
    return playAlertSound(channel, {
      force: options?.force,
      vibratePattern: [180, 90, 220],
    });
  } catch {
    return false;
  }
}
