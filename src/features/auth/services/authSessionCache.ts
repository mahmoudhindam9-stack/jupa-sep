import type { Profile } from "@/shared/types";
import { resolveCanonicalManagedUserRole } from "@/shared/services/erpDefaults";

export interface CachedActiveUser {
  id?: string;
  email?: string;
  username?: string;
  full_name?: string;
  role?: string;
  permissions?: Record<string, any>;
  permissionsManaged?: boolean;
}

export interface AuthSessionCacheEntry {
  mode: "supabase" | "local";
  /** Supabase auth.users UUID when mode === "supabase" */
  supabaseUserId: string | null;
  /** Current Supabase JWT access token (used to detect session/token rotation) */
  accessToken: string | null;
  /** Normalized local storage user identifier when mode === "local" */
  localAuthKey: string | null;
  /** Epoch ms when this cache entry expires (aligned with Supabase session expires_at) */
  expiresAtMs: number;
  /** Epoch ms when validation succeeded */
  validatedAtMs: number;
  activeUser: CachedActiveUser;
  profile: Profile | null;
}

const DEFAULT_SUPABASE_TTL_MS = 15 * 60 * 1000; // 15 minutes max if expires_at missing
const DEFAULT_LOCAL_TTL_MS = 30 * 60 * 1000; // 30 minutes for non-hosted local mode
const EXPIRY_CLOCK_SKEW_MS = 10 * 1000; // 10s safety skew before token expiry

/**
 * In-memory session validation cache.
 * Intentionally NOT stored in localStorage/sessionStorage so it cannot be forged
 * across page reloads or tampered with as an unchecked persistent bypass flag.
 */
let cachedEntry: AuthSessionCacheEntry | null = null;
let cacheVersion = 0;

/**
 * Auth caches are restored by several independent flows (login, permissions,
 * layout remounts, and token refresh). Canonicalize the first administrator at
 * the cache boundary so none of those restore paths can reapply a stale "admin"
 * value after the verified profile has already been resolved as super_admin.
 */
function normalizeCachedActiveUser(
  activeUser: CachedActiveUser,
  profile?: Profile | null,
): CachedActiveUser {
  const profileRecord = (profile || {}) as Record<string, any>;
  const userRecord = activeUser as Record<string, any>;
  const identity = {
    ...profileRecord,
    ...userRecord,
    id: profileRecord.id || userRecord.id,
    username: profileRecord.username || userRecord.username,
    email: profileRecord.email || userRecord.email,
    full_name: profileRecord.full_name || userRecord.full_name,
    full_name_en: profileRecord.full_name_en || userRecord.full_name_en,
    // Prefer the Auth-bound profile role when it exists; retain the already
    // validated active role when the profile is unavailable.
    role: profileRecord.role || userRecord.role,
  };
  const role = resolveCanonicalManagedUserRole(
    identity,
    String(userRecord.role || profileRecord.role || "cashier"),
  );
  return {
    ...activeUser,
    role,
    permissions: activeUser.permissions ? { ...activeUser.permissions } : undefined,
  };
}

function normalizeCachedProfileRole(
  profile: Profile | null | undefined,
  activeUser: CachedActiveUser,
): Profile | null {
  if (!profile) return null;
  const normalizedActiveUser = normalizeCachedActiveUser(activeUser, profile);
  return {
    ...profile,
    role: normalizedActiveUser.role,
  } as Profile;
}

function normalizeIdentifier(value: string | null | undefined): string {
  return String(value || "")
    .trim()
    .toLowerCase();
}

function resolveSupabaseExpiryMs(session: { expires_at?: number | null } | null | undefined): number {
  const now = Date.now();
  if (session?.expires_at && Number.isFinite(session.expires_at)) {
    const tokenExpiryMs = Number(session.expires_at) * 1000 - EXPIRY_CLOCK_SKEW_MS;
    // Never cache past the actual JWT expiration
    return Math.min(tokenExpiryMs, now + DEFAULT_SUPABASE_TTL_MS);
  }
  return now + DEFAULT_SUPABASE_TTL_MS;
}

export function isAuthCacheEntryExpired(entry: AuthSessionCacheEntry | null, now = Date.now()): boolean {
  if (!entry) return true;
  return now >= entry.expiresAtMs;
}

export function setCachedSupabaseAuthValidation(params: {
  session: {
    user: { id: string; email?: string | null };
    access_token?: string | null;
    expires_at?: number | null;
  };
  activeUser: CachedActiveUser;
  profile?: Profile | null;
}): AuthSessionCacheEntry {
  const now = Date.now();
  const entry: AuthSessionCacheEntry = {
    mode: "supabase",
    supabaseUserId: params.session.user.id,
    accessToken: params.session.access_token || null,
    localAuthKey: null,
    expiresAtMs: resolveSupabaseExpiryMs(params.session),
    validatedAtMs: now,
    activeUser: normalizeCachedActiveUser(params.activeUser, params.profile),
    profile: normalizeCachedProfileRole(params.profile, params.activeUser),
  };
  cachedEntry = entry;
  cacheVersion += 1;
  return entry;
}

export function setCachedLocalAuthValidation(params: {
  localAuthKey: string;
  activeUser: CachedActiveUser;
}): AuthSessionCacheEntry {
  const now = Date.now();
  const entry: AuthSessionCacheEntry = {
    mode: "local",
    supabaseUserId: null,
    accessToken: null,
    localAuthKey: normalizeIdentifier(params.localAuthKey),
    expiresAtMs: now + DEFAULT_LOCAL_TTL_MS,
    validatedAtMs: now,
    activeUser: normalizeCachedActiveUser(params.activeUser),
    profile: null,
  };
  cachedEntry = entry;
  cacheVersion += 1;
  return entry;
}

/**
 * Returns the cached entry if it is still valid for the given Supabase session.
 * Fails closed (returns null) if user ID changed, access token changed, or expired.
 */
export function getCachedSupabaseAuthValidation(
  session: {
    user?: { id?: string | null } | null;
    access_token?: string | null;
    expires_at?: number | null;
  } | null | undefined,
  now = Date.now(),
): AuthSessionCacheEntry | null {
  if (!cachedEntry || cachedEntry.mode !== "supabase") return null;
  if (isAuthCacheEntryExpired(cachedEntry, now)) {
    cachedEntry = null;
    return null;
  }
  const userId = session?.user?.id;
  if (!userId || cachedEntry.supabaseUserId !== userId) {
    return null;
  }
  const incomingToken = session?.access_token || null;
  if (cachedEntry.accessToken && incomingToken && cachedEntry.accessToken !== incomingToken) {
    return null;
  }
  // Revalidate the effective first-admin role on every cache read. This
  // covers entries created by background permission checks or older restore
  // branches that may otherwise reintroduce the legacy "admin" label.
  cachedEntry = {
    ...cachedEntry,
    activeUser: normalizeCachedActiveUser(cachedEntry.activeUser, cachedEntry.profile),
    profile: normalizeCachedProfileRole(cachedEntry.profile, cachedEntry.activeUser),
  };
  return cachedEntry;
}

/**
 * Updates token metadata on TOKEN_REFRESHED for the same already-validated Supabase user
 * without forcing an extra profile query or full UI re-check.
 */
export function refreshCachedSupabaseToken(session: {
  user?: { id?: string | null } | null;
  access_token?: string | null;
  expires_at?: number | null;
}): boolean {
  if (!cachedEntry || cachedEntry.mode !== "supabase") return false;
  if (!session?.user?.id || cachedEntry.supabaseUserId !== session.user.id) return false;
  cachedEntry = {
    ...cachedEntry,
    accessToken: session.access_token || cachedEntry.accessToken,
    expiresAtMs: resolveSupabaseExpiryMs(session),
  };
  return true;
}

/**
 * Synchronously peeks at an active, non-expired validated session cache for instant
 * layout remounts (e.g. navigating between /admin/restaurant, /pos, /captain, /oven).
 */
export function peekValidAuthSessionCache(params: {
  requiresSupabaseSession: boolean;
  currentLocalAuthKey?: string | null;
  now?: number;
}): AuthSessionCacheEntry | null {
  const now = params.now ?? Date.now();
  if (!cachedEntry || isAuthCacheEntryExpired(cachedEntry, now)) {
    if (cachedEntry) cachedEntry = null;
    return null;
  }
  if (params.requiresSupabaseSession) {
    return cachedEntry.mode === "supabase" ? cachedEntry : null;
  }
  if (cachedEntry.mode === "supabase") {
    cachedEntry = {
      ...cachedEntry,
      activeUser: normalizeCachedActiveUser(cachedEntry.activeUser, cachedEntry.profile),
      profile: normalizeCachedProfileRole(cachedEntry.profile, cachedEntry.activeUser),
    };
    return cachedEntry;
  }
  cachedEntry = {
    ...cachedEntry,
    activeUser: normalizeCachedActiveUser(cachedEntry.activeUser),
  };
  const expectedLocalKey = normalizeIdentifier(params.currentLocalAuthKey);
  if (!expectedLocalKey || cachedEntry.localAuthKey !== expectedLocalKey) {
    return null;
  }
  return cachedEntry;
}

/**
 * Updates cached permissions in place when the current user's permissions are updated
 * cleanly, or clears the cache if another security-sensitive change occurred.
 */
export function invalidateAuthSessionCache(_reason?: string): void {
  cachedEntry = null;
  cacheVersion += 1;
}

export function getAuthSessionCacheVersion(): number {
  return cacheVersion;
}
