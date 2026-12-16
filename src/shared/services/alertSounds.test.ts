import { describe, it, expect, beforeEach } from "vitest";
import {
  ALERT_CHANNELS_META,
  ALERT_SOUNDS_STORAGE_KEY,
  DEFAULT_ALERT_SOUNDS_CONFIG,
  SOUND_PRESETS,
  buildSilentKeepAliveWavDataUrl,
  getAlertSoundsConfig,
  getChannelSoundConfig,
  resetAlertSoundsToDefaults,
  updateChannelSoundConfig,
} from "./alertSounds";

describe("Alert Sounds Configuration & Keep-Alive Engine", () => {
  beforeEach(() => {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(ALERT_SOUNDS_STORAGE_KEY);
    }
    resetAlertSoundsToDefaults();
  });

  it("provides distinct default presets for Kitchen vs Internal Chat vs Captain channels", () => {
    const cfg = getAlertSoundsConfig();
    expect(cfg.kitchen_new_order.preset).toBe("kitchen_alarm_bell");
    expect(cfg.kitchen_new_order.repeatCount).toBe(2);
    expect(cfg.chat_message.preset).toBe("chat_bubble_marimba");
    expect(cfg.chat_message.repeatCount).toBe(1);

    // Ensure Kitchen and Chat sound clearly different by default
    expect(cfg.kitchen_new_order.preset).not.toBe(cfg.chat_message.preset);
    expect(cfg.captain_call.preset).not.toBe(cfg.chat_message.preset);
    expect(ALERT_CHANNELS_META).toHaveLength(6);
    expect(SOUND_PRESETS.length).toBeGreaterThanOrEqual(8);
  });

  it("persists developer edits cleanly and clamps volume, pitch, and repeat bounds", () => {
    updateChannelSoundConfig("kitchen_new_order", {
      preset: "urgent_siren",
      volume: 1.9,
      pitchMultiplier: 3.5,
      repeatCount: 12,
      enabled: true,
    });

    const kitchenCfg = getChannelSoundConfig("kitchen_new_order");
    expect(kitchenCfg.preset).toBe("urgent_siren");
    expect(kitchenCfg.volume).toBe(1);
    expect(kitchenCfg.pitchMultiplier).toBe(1.5);
    expect(kitchenCfg.repeatCount).toBe(5);

    updateChannelSoundConfig("chat_message", {
      preset: "messenger_pop",
      volume: -0.4,
      pitchMultiplier: 0.2,
      repeatCount: 0,
      customAudioDataUrl: "data:audio/mp3;base64,AAAA",
      customAudioName: "chat-custom.mp3",
    });

    const chatCfg = getChannelSoundConfig("chat_message");
    expect(chatCfg.preset).toBe("messenger_pop");
    expect(chatCfg.volume).toBe(0);
    expect(chatCfg.pitchMultiplier).toBe(0.6);
    expect(chatCfg.repeatCount).toBe(1);
    expect(chatCfg.customAudioDataUrl).toBe("data:audio/mp3;base64,AAAA");
    expect(chatCfg.customAudioName).toBe("chat-custom.mp3");
  });

  it("rejects unsafe non-audio data URLs and resets back to factory defaults", () => {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(
        ALERT_SOUNDS_STORAGE_KEY,
        JSON.stringify({
          chat_message: {
            preset: "non_existent",
            customAudioDataUrl: "javascript:alert(1)",
            volume: 0.5,
          },
        }),
      );
    }

    const sanitized = getChannelSoundConfig("chat_message");
    expect(sanitized.preset).toBe(DEFAULT_ALERT_SOUNDS_CONFIG.chat_message.preset);
    expect(sanitized.customAudioDataUrl).toBeNull();

    const reset = resetAlertSoundsToDefaults();
    expect(reset.kitchen_new_order).toEqual(DEFAULT_ALERT_SOUNDS_CONFIG.kitchen_new_order);
    expect(reset.chat_message).toEqual(DEFAULT_ALERT_SOUNDS_CONFIG.chat_message);
  });

  it("generates a valid PCM WAV RIFF/WAVE keep-alive data URL for pocket screen-lock playback", () => {
    const url = buildSilentKeepAliveWavDataUrl();
    expect(url.startsWith("data:audio/wav;base64,")).toBe(true);
    const b64 = url.slice("data:audio/wav;base64,".length);
    const decoded = atob(b64);
    expect(decoded.slice(0, 4)).toBe("RIFF");
    expect(decoded.slice(8, 12)).toBe("WAVE");
    expect(decoded.slice(12, 16)).toBe("fmt ");
    expect(decoded.length).toBe(44 + 8000 * 2);
  });
});
