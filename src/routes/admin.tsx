// @ts-nocheck
import { createFileRoute, Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import {
  LayoutDashboard,
  UtensilsCrossed,
  Grid3X3,
  ClipboardList,
  Package,
  BarChart3,
  Users,
  ArrowLeft,
  ArrowRight,
  LogOut,
  RefreshCw,
  Landmark,
  BookOpen,
  Wallet,
  UserCheck,
  Receipt,
  FileSpreadsheet,
  Menu,
  Utensils,
  Store,
  Building2,
  Settings,
  ShieldCheck,
  Trees,
  ChevronDown,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { authService } from "@/features/auth/services/authService";
import { erpStore, SystemUser } from "@/shared/services/erpStore";
import { resolveCanonicalManagedUserRole } from "@/shared/services/erpDefaults";
import { selectDirectoryUserByIdentity } from "@/features/auth/services/userIdentityResolver";
import { Button } from "@/components/ui/button";
import { RestocashLogo } from "@/components/RestocashLogo";
import { CurrencySwitcher } from "@/components/CurrencySwitcher";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { CURRENT_VERSION } from "@/shared/config/version";
import { AppMainNavbar } from "@/components/navigation/AppMainNavbar";
import { AppBreadcrumbBar } from "@/components/navigation/AppBreadcrumbBar";
import { extractTabParam } from "@/components/navigation/navigationRegistry";
import { isAiStudioPreview, isHostedDeployment } from "@/shared/services/previewAccess";
import {
  isDefaultTemporaryPassword,
  isUrlPasswordRecoveryCallback,
} from "@/features/auth/services/managedUserValidation";
import {
  PERMISSIONS_UPDATED_EVENT,
  getDefaultPermissionsForRole,
  hasAnyRequestedPermission,
  hydratePagePermissions,
  isDepartmentPermitted,
} from "@/shared/services/userAuthorization";
// TEMP_ROLE_PREVIEW: Remove this import when disabling the temporary demo role switcher
import {
  clearTempRolePreview,
  getTempRolePreviewPreset,
} from "@/features/auth/services/tempRolePreview";
import {
  getCachedSupabaseAuthValidation,
  invalidateAuthSessionCache,
  peekValidAuthSessionCache,
  refreshCachedSupabaseToken,
  setCachedLocalAuthValidation,
  setCachedSupabaseAuthValidation,
} from "@/features/auth/services/authSessionCache";
import { readDeletedUsernames } from "@/features/auth/services/userDirectorySync";

export const Route = createFileRoute("/admin")({
  head: () => ({ meta: [{ title: "لوحة الإدارة" }] }),
  component: () => <AdminLayout />,
});

const nav = [
  {
    to: "/admin",
    label: "لوحة الأقسام الرئيسية",
    icon: LayoutDashboard,
    exact: true,
    permissionKeys: [
      "page_restaurant",
      "page_mall",
      "page_park",
      "page_finance",
      "page_hr",
      "page_inventory",
      "page_shift_audit",
      "page_audit_logs",
      "page_developer",
      "orders",
      "pos",
      "captain",
      "kitchen",
      "delivery",
      "inventory",
      "accounting",
      "treasury",
      "hr",
      "reports",
      "mall_manage_shops",
      "purchasing",
    ],
  },
  {
    to: "/admin/restaurant",
    label: "إدارة المطعم",
    icon: Store,
    permissionKeys: [
      "page_restaurant",
      "orders",
      "pos",
      "captain",
      "kitchen",
      "delivery",
      "restaurant_open_shift",
      "production",
    ],
  },
  {
    to: "/admin/mall",
    label: "إدارة المول",
    icon: Building2,
    permissionKeys: ["page_mall", "mall_manage_shops", "mall_garden_finance"],
  },
  {
    to: "/admin/park",
    label: "إدارة الحديقة",
    icon: Trees,
    permissionKeys: [
      "page_park",
      "manage_park_shifts",
      "delete_park_shifts",
      "park_reports",
      "mall_garden_finance",
    ],
  },
  {
    to: "/admin/ledger",
    label: "الإدارة المالية",
    icon: Landmark,
    permissionKeys: ["page_finance", "accounting", "accounting_view", "treasury", "reports"],
  },
  {
    to: "/admin/hr",
    label: "الموارد البشرية والمستخدمين",
    icon: UserCheck,
    permissionKeys: [
      "page_hr",
      "hr",
      "hr_view_attendance",
      "hr_manage_payroll_loans",
      "users_roles",
      "system_manage_users",
    ],
  },
  {
    to: "/admin/inventory",
    label: "المخزون والمستودعات",
    icon: Package,
    permissionKeys: [
      "page_inventory",
      "inventory",
      "inventory_view",
      "purchasing",
      "purchasing_view",
    ],
  },
  {
    to: "/admin",
    search: { tab: "shift_audit" },
    label: "تدقيق الورديات وسجل العمليات",
    icon: ShieldCheck,
    permissionKeys: [
      "page_shift_audit",
      "shift_audit",
      "manage_park_shifts",
      "restaurant_open_shift",
      "page_audit_logs",
      "audit_logs",
      "system_audit_logs",
      "super_admin_full_access",
    ],
  },
  {
    to: "/admin/system-update",
    label: "خيارات المطور والنسخ الاحتياطي",
    icon: Settings,
    permissionKeys: ["page_developer", "system_backup_update", "developer_options", "branch_mgmt"],
  },
];

function defaultPermissionsForRole(role: string): Record<string, boolean> {
  return getDefaultPermissionsForRole(role);
}

function hasExplicitPermissionMap(obj: Record<string, any> | null | undefined): boolean {
  return Boolean(obj && typeof obj === "object" && Object.keys(obj).length > 0);
}

function permissionsForUser(
  user: {
    email?: string;
    username?: string;
    role?: string;
    permissions?: Record<string, any>;
    permissionsManaged?: boolean;
  } | null,
): Record<string, boolean> {
  const current = user?.permissions || {};
  const normalizedRole = String(user?.role || "cashier").trim().toLowerCase();
  const normalizedUsername = String(user?.username || "").trim().toLowerCase();

  const isAdmin =
    normalizedRole === "admin" ||
    normalizedRole === "super_admin" ||
    normalizedUsername === "admin";

  if (hasExplicitPermissionMap(current)) {
    if (isAdmin || current.super_admin_full_access === true) {
      return {
        ...defaultPermissionsForRole("super_admin"),
        ...current,
        super_admin_full_access: true,
        users_roles: true,
        system_manage_users: true,
      };
    }
    return current as Record<string, boolean>;
  }

  if (isAdmin || current.super_admin_full_access === true) {
    return defaultPermissionsForRole("super_admin");
  }

  return defaultPermissionsForRole(normalizedRole);
}

function hasAnyPermission(
  user: {
    email?: string;
    username?: string;
    role?: string;
    permissions?: Record<string, any>;
    permissionsManaged?: boolean;
  } | null,
  keys: string[] = [],
): boolean {
  if (!user) return false;
  if (keys.length === 0) return true;

  const permissions = permissionsForUser(user);
  return hasAnyRequestedPermission(permissions, keys);
}

function localUsernameFromStorage(value: string): string {
  return String(value || "")
    .split("@")[0]
    .toLowerCase();
}

function resolveLocalDirectoryAdminUser(storedUser: string) {
  const normalized = String(storedUser || "")
    .trim()
    .toLowerCase();
  if (!normalized) return null;
  const username = localUsernameFromStorage(normalized);
  const deleted = new Set(readDeletedUsernames());
  const state: any = erpStore.getState();
  const usersList: any[] = Array.isArray(state.users) ? state.users : [];
  const localRecord = selectDirectoryUserByIdentity(usersList, normalized);

  if (localRecord) {
    const recUname = String(localRecord.username || "").trim().toLowerCase();
    if (recUname && deleted.has(recUname)) {
      return null;
    }
  } else if (deleted.has(normalized) || deleted.has(username)) {
    return null;
  }

  const explicitPerms =
    (localRecord && hasExplicitPermissionMap(localRecord.permissions) ? localRecord.permissions : null) ||
    (localRecord && hasExplicitPermissionMap(state.userPermissions?.[localRecord.username])
      ? state.userPermissions[localRecord.username]
      : null) ||
    (hasExplicitPermissionMap(state.userPermissions?.[username])
      ? state.userPermissions[username]
      : null) ||
    (hasExplicitPermissionMap(state.userPermissions?.[normalized])
      ? state.userPermissions[normalized]
      : null);

  if (!localRecord) {
    const isRootAdmin =
      normalized === "admin" ||
      normalized === "mahmoud.admin" ||
      normalized === "mahmoudhindam9@gmail.com" ||
      normalized.startsWith("admin@") ||
      username === "admin";
    if (isRootAdmin && (!Array.isArray(state.users) || state.users.length === 0)) {
      const explicitAdminPerms =
        explicitPerms ||
        (hasExplicitPermissionMap(state.userPermissions?.["admin"]) ? state.userPermissions["admin"] : null);
      return {
        email: storedUser.includes("@") ? storedUser : "admin@restocash.com",
        username: username || "admin",
        role: "super_admin",
        permissions: explicitAdminPerms
          ? { ...defaultPermissionsForRole("admin"), ...explicitAdminPerms, super_admin_full_access: true }
          : defaultPermissionsForRole("admin"),
        permissionsManaged: true,
      };
    }
    return null;
  }

  const role = String(localRecord.role || "cashier").trim().toLowerCase();
  const resolvedUsername = String(localRecord.username || username).toLowerCase();

  if (role === "admin" || role === "super_admin" || resolvedUsername === "admin") {
    return {
      id: String(localRecord.id || ""),
      full_name: String(localRecord.full_name || resolvedUsername),
      email: localRecord.email || storedUser,
      username: resolvedUsername,
      role: "super_admin",
      permissions: explicitPerms
        ? { ...defaultPermissionsForRole("admin"), ...explicitPerms, super_admin_full_access: true }
        : defaultPermissionsForRole("admin"),
      permissionsManaged: true,
    };
  }

  return {
    id: String(localRecord.id || ""),
    full_name: String(localRecord.full_name || resolvedUsername),
    email: localRecord.email || storedUser,
    username: resolvedUsername,
    role,
    permissions: explicitPerms || defaultPermissionsForRole(role),
    permissionsManaged: true,
  };
}

function getInitialCachedAdminUser() {
  if (typeof window === "undefined") return null;
  const localUser =
    sessionStorage.getItem("restocash_auth_user") || localStorage.getItem("restocash_auth_user");
  const cached = peekValidAuthSessionCache({
    requiresSupabaseSession: false,
    currentLocalAuthKey: localUser,
  });
  if (cached?.activeUser) {
    const deleted = new Set(readDeletedUsernames());
    const uname = String(cached.activeUser.username || "").trim().toLowerCase();
    if (!uname || !deleted.has(uname)) {
      return {
        ...cached.activeUser,
        role: resolveCanonicalManagedUserRole(cached.activeUser),
      };
    }
  }
  if (localUser) {
    const resolved = resolveLocalDirectoryAdminUser(localUser);
    if (resolved) {
      setCachedLocalAuthValidation({
        localAuthKey: localUser,
        activeUser: resolved,
      });
      return resolved;
    }
  }
  return null;
}

function AdminLayout({ children }: { children?: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const pathname = location.pathname;
  const [user, setUser] = useState<{
    id?: string;
    full_name?: string;
    email?: string;
    username?: string;
    role?: string;
    permissions?: Record<string, any>;
    permissionsManaged?: boolean;
  } | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isMounted, setIsMounted] = useState(false);
  // TEMP_ROLE_PREVIEW: Triggers re-evaluation of effectiveUser when switching preview role
  const [tempPreviewTick, setTempPreviewTick] = useState(0);

  useEffect(() => {
    setIsMounted(true);
    const immediateCached = getInitialCachedAdminUser();
    if (immediateCached) {
      setUser(immediateCached);
      setAuthChecking(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    const readLocalUser = (storedUser: string) => resolveLocalDirectoryAdminUser(storedUser);

    const loadHostedProfile = async (session: any): Promise<boolean> => {
      if (!session?.user?.id) {
        return false;
      }
      const isTransientNetworkError = (err: unknown): boolean => {
        const raw =
          err instanceof Error
            ? `${err.name} ${err.message}`
            : typeof err === "object" && err !== null
              ? `${String((err as any).message || "")} ${String((err as any).details || "")} ${String((err as any).code || "")}`
              : String(err || "");
        const lower = raw.toLowerCase();
        return (
          lower.includes("timed out") ||
          lower.includes("timeout") ||
          lower.includes("abort") ||
          lower.includes("failed to fetch") ||
          lower.includes("network") ||
          lower.includes("offline") ||
          lower.includes("load failed")
        );
      };

      const applySessionMetadataFallback = () => {
        const storedLocal =
          sessionStorage.getItem("restocash_auth_user") ||
          localStorage.getItem("restocash_auth_user");
        const fallbackCandidate = storedLocal
          ? readLocalUser(storedLocal)
          : readLocalUser(
              session.user.email || String(session.user.user_metadata?.username || ""),
            );
        if (!fallbackCandidate) return false;
        setCachedSupabaseAuthValidation({
          session,
          activeUser: fallbackCandidate,
          profile: null,
        });
        if (mounted) {
          setUser((prev) => prev || fallbackCandidate);
        }
        return true;
      };

      try {
        const profile: any = await authService.getProfile(session.user.id);
        if (!profile?.id || !profile?.username) {
          return false;
        }
        const activeUsername = String(profile.username).toLowerCase();
        // Use the same root-admin identity rule as local login/directory hydration.
        // A stale hosted "admin" role must not downgrade the canonical owner label.
        const activeRole = resolveCanonicalManagedUserRole(profile);
        const rawPerms = (profile.permissions || {}) as Record<string, any>;
        const explicitPerms = hasExplicitPermissionMap(rawPerms)
          ? rawPerms
          : (hasExplicitPermissionMap(erpStore.getState().userPermissions?.[activeUsername])
              ? erpStore.getState().userPermissions[activeUsername]
              : null);

        const resolvedPermissions =
          activeRole === "admin" || activeRole === "super_admin" || activeUsername === "admin"
            ? (explicitPerms
                ? { ...defaultPermissionsForRole("admin"), ...explicitPerms, super_admin_full_access: true }
                : defaultPermissionsForRole("admin"))
            : (explicitPerms || defaultPermissionsForRole(activeRole));

        const activeUser = {
          id: String(profile.id),
          full_name: String(profile.full_name || activeUsername),
          email: profile.email || session.user.email || profile.username,
          username: activeUsername,
          role: activeRole,
          permissions: resolvedPermissions,
          permissionsManaged: true,
        };
        if (!mounted) return true;
        erpStore.updateUserPermission(activeUser.username, activeUser.permissions);
        erpStore.upsertUser({
          id: profile.id,
          full_name: profile.full_name || activeUser.username,
          username: activeUser.username,
          email: profile.email || session.user.email || "",
          phone: profile.phone || "",
          role: activeUser.role,
          permissions: activeUser.permissions,
          created_at: profile.created_at || new Date().toISOString(),
        } as SystemUser);
        setCachedSupabaseAuthValidation({
          session,
          activeUser,
          profile: { ...profile, role: activeRole },
        });
        setUser(activeUser);
        return true;
      } catch (error) {
        if (isTransientNetworkError(error)) {
          // Offline or slow Supabase reachability is expected in local/desktop/preview modes:
          // silently fall back to verified local/cached session without surfacing an App Error.
          console.debug("Hosted profile check timed out or offline; using local session fallback.");
          return applySessionMetadataFallback();
        }
        console.warn("Hosted account profile check failed; falling back to local profile.", error);
        return applySessionMetadataFallback();
      }
    };

    const checkAuth = async () => {
      if (typeof window !== "undefined" && isUrlPasswordRecoveryCallback()) {
        window.location.replace(
          `/reset-password${window.location.search || ""}${window.location.hash || ""}`,
        );
        return;
      }
      const localUser =
        sessionStorage.getItem("restocash_auth_user") ||
        localStorage.getItem("restocash_auth_user");
      const existingCache = peekValidAuthSessionCache({
        requiresSupabaseSession: false,
        currentLocalAuthKey: localUser,
      });

      if (existingCache) {
        setUser(existingCache.activeUser);
        setAuthChecking(false);
        return;
      }

      if (localUser) {
        const immediateLocal = readLocalUser(localUser);
        if (immediateLocal) {
          setCachedLocalAuthValidation({
            localAuthKey: localUser,
            activeUser: immediateLocal,
          });
          setUser(immediateLocal);
          setAuthChecking(false);
          return;
        }
      }

      try {
        // Safe timeout for Supabase getSession (max 2000ms)
        const sessionPromise = supabase.auth.getSession();
        const timeoutPromise = new Promise<{ data: { session: null } }>((resolve) =>
          setTimeout(() => resolve({ data: { session: null } }), 2000),
        );
        const {
          data: { session },
        } = await Promise.race([sessionPromise, timeoutPromise]);
        if (!mounted) return;

        // 1. Prefer Supabase Auth session ONLY when it matches the active local user (or when no local user is stored)
        const sessionEmail = String(session?.user?.email || "").trim().toLowerCase();
        const sessionUname = String(
          session?.user?.user_metadata?.username || localUsernameFromStorage(sessionEmail),
        )
          .trim()
          .toLowerCase();
        const storedNorm = String(localUser || "").trim().toLowerCase();
        const sessionMatchesLocal =
          !storedNorm ||
          (!!sessionEmail && sessionEmail === storedNorm) ||
          (!!sessionUname && sessionUname === localUsernameFromStorage(storedNorm));

        if (session?.user?.id && sessionMatchesLocal) {
          const validSupabaseCache = getCachedSupabaseAuthValidation(session);
          if (validSupabaseCache) {
            setUser(validSupabaseCache.activeUser);
            setAuthChecking(false);
            return;
          }

          const profilePromise = loadHostedProfile(session);
          const profileTimeout = new Promise<boolean>((resolve) =>
            setTimeout(() => resolve(false), 1500),
          );
          const loaded = await Promise.race([profilePromise, profileTimeout]);
          if (loaded) {
            return;
          }

          // Fallback using verified Supabase session metadata / local cache if profile RPC was slow
          const fallbackUser = localUser
            ? readLocalUser(localUser)
            : readLocalUser(
                session.user.email || String(session.user.user_metadata?.username || ""),
              );
          if (fallbackUser) {
            setCachedSupabaseAuthValidation({
              session,
              activeUser: fallbackUser,
              profile: null,
            });
            setUser(fallbackUser);
            return;
          }
        }

        if (localUser) {
          const local = readLocalUser(localUser);
          if (local) {
            setCachedLocalAuthValidation({
              localAuthKey: localUser,
              activeUser: local,
            });
            setUser(local);
            return;
          }
        }

        invalidateAuthSessionCache("unauthenticated");
        localStorage.removeItem("restocash_auth_user");
        localStorage.removeItem("restocash_user_role");
        sessionStorage.removeItem("restocash_auth_user");
        sessionStorage.removeItem("restocash_user_role");
        setUser(null);
        navigate({ to: "/login" });
      } catch (error) {
        console.error("Auth check failed:", error);
        if (!mounted) return;
        if (localUser) {
          const local = readLocalUser(localUser);
          if (local) {
            setCachedLocalAuthValidation({
              localAuthKey: localUser,
              activeUser: local,
            });
            setUser(local);
            return;
          }
        }
        invalidateAuthSessionCache("auth_check_error");
        setUser(null);
        navigate({ to: "/login" });
      } finally {
        if (mounted) setAuthChecking(false);
      }
    };

    // Hard safety timeout: auth checking must never block the UI for more than 1200ms
    const safetyTimer = setTimeout(() => {
      if (mounted) {
        setAuthChecking(false);
      }
    }, 1200);

    void checkAuth();

    const refreshCurrentPermissions = () => {
      if (!mounted) return;
      const storedUser =
        sessionStorage.getItem("restocash_auth_user") ||
        localStorage.getItem("restocash_auth_user");
      if (storedUser) {
        const local = readLocalUser(storedUser);
        if (local) {
          setUser((prev) => {
            if (!prev) return local;

            const prevId = String(prev.id || "").trim().toLowerCase();
            const localId = String(local.id || "").trim().toLowerCase();
            const prevUsername = String(prev.username || "").trim().toLowerCase();
            const localUsername = String(local.username || "").trim().toLowerCase();
            const prevEmail = String(prev.email || "").trim().toLowerCase();
            const localEmail = String(local.email || "").trim().toLowerCase();
            const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
            const bothIdsAreStableUuids = uuidPattern.test(prevId) && uuidPattern.test(localId);
            const sameActiveUser = bothIdsAreStableUuids
              ? prevId === localId
              : (!!prevId && !!localId && prevId === localId) ||
                (!!prevUsername && prevUsername === localUsername) ||
                (!!prevEmail && prevEmail === localEmail);

            // An unrelated local-directory row must never replace the identity
            // already validated against the active Supabase session.
            if (!sameActiveUser) return prev;

            const next = {
              ...prev,
              ...local,
              id: local.id || prev.id,
              full_name: local.full_name || prev.full_name,
              username: local.username || prev.username,
              email: local.email || prev.email,
              role: local.role || prev.role,
              permissions: local.permissions || prev.permissions,
              permissionsManaged: local.permissionsManaged ?? prev.permissionsManaged,
            };
            if (
              next.username === prev.username &&
              next.full_name === prev.full_name &&
              next.role === prev.role &&
              JSON.stringify(next.permissions) === JSON.stringify(prev.permissions)
            ) {
              return prev;
            }
            return next;
          });
        }
      }
    };

    const handlePermissionsEvent = () => {
      if (!mounted) return;
      // TEMP_ROLE_PREVIEW: Force effectiveUser refresh when preview role or permissions update
      setTempPreviewTick((t) => t + 1);
      refreshCurrentPermissions();
    };

    const unsubscribeStore = erpStore.subscribe(refreshCurrentPermissions);
    window.addEventListener(PERMISSIONS_UPDATED_EVENT, handlePermissionsEvent);

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      const currentStoredLocalUser =
        sessionStorage.getItem("restocash_auth_user") ||
        localStorage.getItem("restocash_auth_user");
      if (event === "SIGNED_OUT" && !currentStoredLocalUser) {
        invalidateAuthSessionCache("signed_out");
        setUser(null);
        navigate({ to: "/login" });
        return;
      }
      if (session?.user?.id) {
        // Never allow a leftover cloud session from a different user to overwrite the currently signed-in local user
        if (currentStoredLocalUser) {
          const sessionEmail = String(session.user.email || "").trim().toLowerCase();
          const storedNorm = currentStoredLocalUser.trim().toLowerCase();
          const sessionMatchesCurrent =
            sessionEmail === storedNorm ||
            localUsernameFromStorage(sessionEmail) === localUsernameFromStorage(storedNorm);
          if (!sessionMatchesCurrent) {
            return;
          }
        }
        // On routine token refresh for the same already-validated user, update cached token
        // metadata in place without triggering a redundant profile validation round-trip.
        if (event === "TOKEN_REFRESHED" && refreshCachedSupabaseToken(session)) {
          return;
        }
        // Security-sensitive events always invalidate and revalidate against the server profile.
        if (event === "USER_UPDATED" || event === "PASSWORD_RECOVERY") {
          invalidateAuthSessionCache(event.toLowerCase());
          void Promise.resolve().then(() => loadHostedProfile(session));
          return;
        }
        // If we already hold a valid cached validation for this exact Supabase user & token, reuse it.
        const existingValid = getCachedSupabaseAuthValidation(session);
        if (existingValid) {
          setUser(existingValid.activeUser);
          return;
        }
        // Avoid redundant background Supabase profile round-trips on INITIAL_SESSION when the local session is already active.
        if (
          event === "INITIAL_SESSION" &&
          currentStoredLocalUser &&
          peekValidAuthSessionCache({
            requiresSupabaseSession: false,
            currentLocalAuthKey: currentStoredLocalUser,
          })
        ) {
          return;
        }
        void Promise.resolve().then(() => loadHostedProfile(session));
        return;
      }
      if (currentStoredLocalUser) {
        const local = readLocalUser(currentStoredLocalUser);
        if (local) {
          setUser(local);
        } else {
          invalidateAuthSessionCache("invalid_local_user");
          setUser(null);
          navigate({ to: "/login" });
        }
      } else if (!session) {
        invalidateAuthSessionCache("no_session");
        setUser(null);
        navigate({ to: "/login" });
      }
    });
    return () => {
      mounted = false;
      clearTimeout(safetyTimer);
      unsubscribeStore();
      window.removeEventListener(PERMISSIONS_UPDATED_EVENT, handlePermissionsEvent);
      authListener?.subscription?.unsubscribe();
    };
  }, [navigate]);

  const handleSignOut = async () => {
    // TEMP_ROLE_PREVIEW: Clear temporary preview role on sign-out
    clearTempRolePreview();
    invalidateAuthSessionCache("sign_out");
    localStorage.removeItem("restocash_auth_user");
    localStorage.removeItem("restocash_user_role");
    sessionStorage.removeItem("restocash_auth_user");
    sessionStorage.removeItem("restocash_user_role");
    erpStore.setCurrentUser("");
    try {
      await supabase.auth.signOut({ scope: "local" });
    } catch {
      // ignore
    }
    setUser(null);
    navigate({ to: "/login" });
  };

  if (!isMounted || authChecking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-6">
        <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
          <RestocashLogo size={32} />
          <p className="mt-4 text-sm font-bold text-foreground">جاري التحقق من جلسة الدخول والصلاحيات…</p>
          <p className="mt-2 text-xs text-muted-foreground">يرجى الانتظار لحظات.</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-6">
        <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
          <RestocashLogo size={32} />
          <p className="mt-4 text-sm font-bold text-foreground">يرجى تسجيل الدخول للمتابعة</p>
          <button
            onClick={() => navigate({ to: "/login" })}
            className="mt-4 px-4 py-2 bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl text-xs font-bold transition cursor-pointer"
          >
            الانتقال لتسجيل الدخول
          </button>
        </div>
      </div>
    );
  }

  const activeTabParam = extractTabParam(location.search, (location as any).searchStr);
  const hasRouteSearch = Boolean(activeTabParam);
  const isNavItemActive = (item: (typeof nav)[number]) => {
    if (item.search) {
      return pathname === item.to && activeTabParam === item.search.tab;
    }
    if (item.exact) {
      // Do not mark the base dashboard active while a tab-specific view is open.
      return pathname === item.to && !hasRouteSearch;
    }
    return pathname.startsWith(item.to);
  };
  const activeNavItem = nav.find(isNavItemActive);
  const isStudioRoute = pathname.startsWith("/admin/studio");

  // TEMP_ROLE_PREVIEW: Apply temporary role perspective without touching real session
  const tempPreset = tempPreviewTick >= 0 ? getTempRolePreviewPreset() : null;
  const effectiveUser = tempPreset
    ? {
        ...user,
        role: tempPreset.role,
        full_name: tempPreset.labelAr,
        permissions: hydratePagePermissions(tempPreset.rawPermissions),
        permissionsManaged: true,
      }
    : user;

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col bg-background text-foreground w-full max-w-full">
      {/* 1. Permanent Fixed Main Top Bar (Brand, Quick Departments, Temp Role Switcher, Language, Currency, Theme, User) */}
      <AppMainNavbar
        user={effectiveUser}
        onSignOut={handleSignOut}
        hasDepartmentPermission={(dept) => isDepartmentPermitted(permissionsForUser(effectiveUser), dept)}
        showSystemVersionLink={hasAnyPermission(effectiveUser, [
          "system_backup_update",
          "developer_options",
          "super_admin_full_access",
        ])}
      />

      {/* 2. Contextual Breadcrumb & 3-Subsection Navigation Bar */}
      {!isStudioRoute && (
        <AppBreadcrumbBar
          hasDepartmentPermission={(dept) => isDepartmentPermitted(permissionsForUser(effectiveUser), dept)}
        />
      )}

      {/* Main Content Area - Full-bleed edge-to-edge on Studio route, standard container on other admin pages */}
      <main
        className={
          isStudioRoute
            ? "flex-1 w-full min-w-0 min-h-0 overflow-hidden flex flex-col"
            : "flex-1 w-full min-w-0 lg:overflow-y-auto"
        }
      >
        <div
          className={
            isStudioRoute
              ? "flex-1 w-full h-full min-h-0 p-0 max-w-none flex flex-col"
              : "px-3 sm:px-5 lg:px-6 pb-8 pt-0 max-w-7xl mx-auto w-full"
          }
        >
          {children || <Outlet />}
        </div>
      </main>
    </div>
  );
}
