export type CaptainAlertSoundKind =
  | "call_captain"
  | "new_order"
  | "request_bill"
  | "kitchen_ready";

const CAPTAIN_AUDIO_MUTED_KEY = "restocash_captain_sound_muted_v1";

let sharedAudioCtx: AudioContext | null = null;
let sharedCompressor: DynamicsCompressorNode | null = null;
let sharedMasterGain: GainNode | null = null;
let unlockBound = false;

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

function getOrCreateAudioNodes(): {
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

export function initCaptainAudioUnlock(): void {
  if (typeof window === "undefined" || unlockBound) return;
  unlockBound = true;

  const unlock = () => {
    const nodes = getOrCreateAudioNodes();
    if (nodes && nodes.ctx.state === "suspended") {
      nodes.ctx.resume().catch(() => {});
    }
  };

  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock, { passive: true });
  window.addEventListener("touchstart", unlock, { passive: true });
}

function scheduleBellTone(
  ctx: AudioContext,
  output: AudioNode,
  freq: number,
  startOffset: number,
  duration: number,
  volume = 0.82,
) {
  const start = ctx.currentTime + startOffset;
  const end = start + duration;

  // Fundamental bright triangle wave (cuts clearly through restaurant noise)
  const oscMain = ctx.createOscillator();
  const gainMain = ctx.createGain();
  oscMain.type = "triangle";
  oscMain.frequency.setValueAtTime(freq, start);

  // Crisp upper metallic harmonic (bell shimmer)
  const oscHarmonic = ctx.createOscillator();
  const gainHarmonic = ctx.createGain();
  oscHarmonic.type = "sine";
  oscHarmonic.frequency.setValueAtTime(freq * 2, start);

  // Presence overtone
  const oscThird = ctx.createOscillator();
  const gainThird = ctx.createGain();
  oscThird.type = "sine";
  oscThird.frequency.setValueAtTime(freq * 3, start);

  // Fast percussive attack + clean ring decay
  gainMain.gain.setValueAtTime(0.0001, start);
  gainMain.gain.linearRampToValueAtTime(volume, start + 0.012);
  gainMain.gain.exponentialRampToValueAtTime(0.001, end);

  gainHarmonic.gain.setValueAtTime(0.0001, start);
  gainHarmonic.gain.linearRampToValueAtTime(volume * 0.45, start + 0.01);
  gainHarmonic.gain.exponentialRampToValueAtTime(0.001, start + duration * 0.78);

  gainThird.gain.setValueAtTime(0.0001, start);
  gainThird.gain.linearRampToValueAtTime(volume * 0.22, start + 0.008);
  gainThird.gain.exponentialRampToValueAtTime(0.001, start + duration * 0.45);

  oscMain.connect(gainMain);
  gainMain.connect(output);

  oscHarmonic.connect(gainHarmonic);
  gainHarmonic.connect(output);

  oscThird.connect(gainThird);
  gainThird.connect(output);

  oscMain.start(start);
  oscHarmonic.start(start);
  oscThird.start(start);

  oscMain.stop(end + 0.02);
  oscHarmonic.stop(end + 0.02);
  oscThird.stop(end + 0.02);
}

/**
 * Plays a loud, crystal-clear multi-harmonic restaurant bell / alert chime.
 */
export function playCaptainAlertSound(
  kind: CaptainAlertSoundKind = "call_captain",
  options?: { force?: boolean },
): boolean {
  try {
    if (typeof window === "undefined") return false;
    if (!options?.force && !isAllowedCaptainAudioPath()) return false;
    if (!options?.force && isCaptainSoundMuted()) return false;

    const nodes = getOrCreateAudioNodes();
    if (!nodes) return false;

    const { ctx, output } = nodes;

    if (kind === "call_captain") {
      // Urgent repeating double service-bell burst (unmistakable across a busy hall)
      scheduleBellTone(ctx, output, 1174.66, 0.0, 0.28, 0.9); // D6
      scheduleBellTone(ctx, output, 1567.98, 0.16, 0.34, 0.92); // G6
      scheduleBellTone(ctx, output, 1174.66, 0.48, 0.28, 0.9); // D6
      scheduleBellTone(ctx, output, 1567.98, 0.64, 0.42, 0.95); // G6
    } else if (kind === "new_order") {
      // Bright 3-note ascending order bell fanfare
      scheduleBellTone(ctx, output, 880.0, 0.0, 0.24, 0.86); // A5
      scheduleBellTone(ctx, output, 1174.66, 0.16, 0.26, 0.9); // D6
      scheduleBellTone(ctx, output, 1567.98, 0.32, 0.42, 0.95); // G6
      scheduleBellTone(ctx, output, 1760.0, 0.56, 0.44, 0.92); // A6
    } else if (kind === "request_bill") {
      // Clear cash-register / bill request chime
      scheduleBellTone(ctx, output, 1046.5, 0.0, 0.26, 0.88); // C6
      scheduleBellTone(ctx, output, 1318.51, 0.18, 0.28, 0.92); // E6
      scheduleBellTone(ctx, output, 1567.98, 0.36, 0.42, 0.92); // G6
    } else {
      // Kitchen ready-to-serve chime
      scheduleBellTone(ctx, output, 987.77, 0.0, 0.22, 0.86); // B5
      scheduleBellTone(ctx, output, 1318.51, 0.16, 0.26, 0.9); // E6
      scheduleBellTone(ctx, output, 1975.53, 0.34, 0.45, 0.94); // B6
    }

    // Subtle vibration on supported tablets/phones
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      try {
        navigator.vibrate([180, 90, 220]);
      } catch {
        // ignore
      }
    }

    return true;
  } catch {
    return false;
  }
}
