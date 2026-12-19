import { describe, expect, it } from "vitest";
import { createSupabaseAuthStorage } from "./client";

function createMemoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.has(key) ? values.get(key)! : null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  } as Storage;
}

function createStorageWindow() {
  return {
    localStorage: createMemoryStorage(),
    sessionStorage: createMemoryStorage(),
  } as Pick<Window, "localStorage" | "sessionStorage">;
}

describe("Supabase auth token storage", () => {
  const tokenKey = "sb-myqtvbfibvgxkqwxvuru-auth-token";

  it("uses the current session token and removes stale local tokens when Remember me is off", () => {
    const storageWindow = createStorageWindow();
    storageWindow.localStorage.setItem("remember_me", "false");
    storageWindow.localStorage.setItem(tokenKey, "expired-local-token");
    storageWindow.sessionStorage.setItem(tokenKey, "current-session-token");

    const storage = createSupabaseAuthStorage(storageWindow);
    expect(storage.getItem(tokenKey)).toBe("current-session-token");

    storage.setItem(tokenKey, "refreshed-session-token");
    expect(storageWindow.localStorage.getItem(tokenKey)).toBeNull();
    expect(storageWindow.sessionStorage.getItem(tokenKey)).toBe("refreshed-session-token");
  });

  it("keeps persistent tokens in localStorage only when Remember me is enabled", () => {
    const storageWindow = createStorageWindow();
    storageWindow.localStorage.setItem("remember_me", "true");
    storageWindow.localStorage.setItem(tokenKey, "persistent-token");
    storageWindow.sessionStorage.setItem(tokenKey, "stale-session-token");

    const storage = createSupabaseAuthStorage(storageWindow);
    expect(storage.getItem(tokenKey)).toBe("persistent-token");

    storage.setItem(tokenKey, "rotated-persistent-token");
    expect(storageWindow.localStorage.getItem(tokenKey)).toBe("rotated-persistent-token");
    expect(storageWindow.sessionStorage.getItem(tokenKey)).toBeNull();
  });

  it("clears both storage locations on sign out", () => {
    const storageWindow = createStorageWindow();
    storageWindow.localStorage.setItem("remember_me", "true");
    storageWindow.localStorage.setItem(tokenKey, "local-token");
    storageWindow.sessionStorage.setItem(tokenKey, "session-token");

    createSupabaseAuthStorage(storageWindow).removeItem(tokenKey);
    expect(storageWindow.localStorage.getItem(tokenKey)).toBeNull();
    expect(storageWindow.sessionStorage.getItem(tokenKey)).toBeNull();
  });
  it("migrates an existing session from the temporary Vercel-derived key", () => {
    const storageWindow = createStorageWindow();
    storageWindow.localStorage.setItem("remember_me", "true");
    storageWindow.localStorage.setItem("sb-juba-aug-auth-token", "proxy-session-token");

    const storage = createSupabaseAuthStorage(storageWindow);
    expect(storage.getItem(tokenKey)).toBe("proxy-session-token");
    expect(storageWindow.localStorage.getItem(tokenKey)).toBe("proxy-session-token");
    expect(storageWindow.localStorage.getItem("sb-juba-aug-auth-token")).toBeNull();
  });

  it("migrates an existing session from the correct Jupa Sep proxy key", () => {
    const storageWindow = createStorageWindow();
    storageWindow.localStorage.setItem("remember_me", "true");
    storageWindow.localStorage.setItem("sb-jupa-sep-auth-token", "jupa-sep-session-token");

    const storage = createSupabaseAuthStorage(storageWindow);
    expect(storage.getItem(tokenKey)).toBe("jupa-sep-session-token");
    expect(storageWindow.localStorage.getItem(tokenKey)).toBe("jupa-sep-session-token");
    expect(storageWindow.localStorage.getItem("sb-jupa-sep-auth-token")).toBeNull();
  });

  it("does not restore a legacy local token when Remember me is disabled", () => {
    const storageWindow = createStorageWindow();
    storageWindow.localStorage.setItem("remember_me", "false");
    storageWindow.localStorage.setItem("sb-juba-aug-auth-token", "stale-local-token");

    const storage = createSupabaseAuthStorage(storageWindow);
    expect(storage.getItem(tokenKey)).toBeNull();
    expect(storageWindow.localStorage.getItem("sb-juba-aug-auth-token")).toBe("stale-local-token");
  });

});
