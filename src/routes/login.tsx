import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { Eye, EyeOff } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { RestocashLogo } from "@/components/RestocashLogo";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { ThemeToggle } from "@/components/ThemeToggle";
import { isFirstAdminAliasUser, isMahmoudHendamName } from "@/shared/services/erpDefaults";
import { erpStore, SystemUser, ROOT_DEFAULT_ADMIN, type UserPermission } from "@/shared/services/erpStore";
import { selectDirectoryUserByIdentity } from "@/features/auth/services/userIdentityResolver";
import { authService } from "@/features/auth/services/authService";
import { isSupabaseAuthUnavailable } from "@/features/auth/services/authErrors";
import { verifyOfflineUserPassword } from "@/features/auth/services/offlineLogin";
import {
  DEFAULT_NEW_USER_PASSWORD,
  FORCE_PASSWORD_RESET_SESSION_KEY,
  isDefaultTemporaryPassword,
  isUrlPasswordRecoveryCallback,
  normalizeManagedDigits,
  validateManagedUserForm,
  userValidationErrorMessage,
} from "@/features/auth/services/managedUserValidation";
import {
  readDeletedUsernames,
  resetLocalManagedUserDirectoryForBootstrap,
  syncUsersDirectoryWithDatabase,
} from "@/features/auth/services/userDirectorySync";
import { useSettings } from "@/hooks/use-settings";
import { isAiStudioPreview, isHostedDeployment } from "@/shared/services/previewAccess";
import { requiresHostedAuthenticationBeforeLogin } from "@/features/auth/services/hostedLoginPolicy";
import {
  getDefaultPermissionsForRole,
  hasAnyEnabledPermission,
  notifyPermissionsUpdated,
} from "@/shared/services/userAuthorization";
import {
  invalidateAuthSessionCache,
  setCachedLocalAuthValidation,
  setCachedSupabaseAuthValidation,
} from "@/features/auth/services/authSessionCache";

export const Route = createFileRoute("/login")({
  head: () => ({ meta: [{ title: "تسجيل الدخول" }] }),
  component: LoginRouteEntry,
});

// Helper to normalize eastern Arabic/Persian digits to western ASCII digits
function normalizeDigits(str: string): string {
  return normalizeManagedDigits(str);
}

function isDeletedDirectoryUsername(usernameOrEmail: string): boolean {
  const norm = normalizeDigits(String(usernameOrEmail || "").trim().toLowerCase());
  if (!norm) return false;
  const base = norm.includes("@") ? norm.split("@")[0] : norm;
  const deleted = new Set(readDeletedUsernames());
  return deleted.has(norm) || deleted.has(base);
}

function localLoginUsers(): SystemUser[] {
  const deleted = new Set(readDeletedUsernames());
  return erpStore
    .getUsers()
    .filter((user) => {
      const uname = typeof user.username === "string" ? user.username.trim().toLowerCase() : "";
      return uname.length > 0 && !deleted.has(uname);
    });
}

function safeInternalRedirect(value: string | null): string {
  return value && value.startsWith("/") && !value.startsWith("//") ? value : "/admin";
}

function hasCompletedPersonalPasswordChange(username: string): boolean {
  if (typeof window === "undefined" || !username) return false;
  return localStorage.getItem(`restocash_pwd_changed_${username.trim().toLowerCase()}`) === "1";
}

function doesUserRequireFirstLoginReset(params: {
  username: string;
  passwordUsed?: string;
  localUser?: SystemUser | null;
  supabaseUser?: any;
}): boolean {
  const uname = String(params.username || "").trim().toLowerCase();
  const role = String(
    params.localUser?.role || params.supabaseUser?.user_metadata?.role || "",
  )
    .trim()
    .toLowerCase();

  // Primary admin accounts should never be trapped on a forced first-login reset screen
  if (
    uname === "admin" ||
    uname === "mahmoud.admin" ||
    role === "admin" ||
    role === "super_admin"
  ) {
    return params.localUser?.must_change_password === true;
  }

  if (hasCompletedPersonalPasswordChange(uname)) {
    return false;
  }
  if (params.passwordUsed && isDefaultTemporaryPassword(params.passwordUsed)) {
    return true;
  }
  if (
    params.localUser?.must_change_password === true ||
    isDefaultTemporaryPassword(params.localUser?.password)
  ) {
    return true;
  }
  if (params.supabaseUser?.user_metadata?.must_change_password === true) {
    return true;
  }
  return false;
}

function findMatchingLocalUser(
  rawUsernameOrEmail: string,
  directoryUsers: SystemUser[] = localLoginUsers(),
): SystemUser | undefined {
  const normalized = normalizeDigits(String(rawUsernameOrEmail || "").trim().toLowerCase());
  if (!normalized) return undefined;
  const inputBaseUsername = normalized.includes("@") ? normalized.split("@")[0] : normalized;
  const normalizedName = normalized
    .replace(/\s+/g, " ")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه");
  const digitsOnly = normalized.replace(/\D/g, "");

  const exactMatch = selectDirectoryUserByIdentity(directoryUsers, normalized);

  if (exactMatch) return exactMatch;

  // Allow unique match by full name (Arabic/English) or phone number registered on the Users page
  const nameMatches = directoryUsers.filter((user) => {
    const arName = normalizeDigits(String(user.full_name || "").trim().toLowerCase())
      .replace(/\s+/g, " ")
      .replace(/[أإآ]/g, "ا")
      .replace(/ة/g, "ه");
    const enName = normalizeDigits(String((user as any).full_name_en || "").trim().toLowerCase())
      .replace(/\s+/g, " ");
    return (
      (Boolean(arName) && arName === normalizedName) ||
      (Boolean(enName) && enName === normalizedName)
    );
  });
  if (nameMatches.length === 1) return nameMatches[0];

  if (digitsOnly.length >= 8) {
    const phoneMatches = directoryUsers.filter((user) => {
      const storedPhoneDigits = normalizeDigits(String(user.phone || "")).replace(/\D/g, "");
      return Boolean(storedPhoneDigits) && storedPhoneDigits === digitsOnly;
    });
    if (phoneMatches.length === 1) return phoneMatches[0];
  }

  // If signing in with consolidated first-admin aliases (e.g. admin / mahmoud.admin / محمود هندام),
  // resolve cleanly to the single canonical Mahmoud Hendam admin record in the directory.
  const isAdminAlias =
    normalized === "admin" ||
    normalized === "mahmoud.admin" ||
    normalized === "mahmoud.hendam" ||
    normalized === "mahmoudhindam9" ||
    normalized === "admin@restocash.com" ||
    normalized === "admin@juba.com" ||
    normalized === "mahmoudhindam9@gmail.com" ||
    isMahmoudHendamName(normalized);
  if (isAdminAlias) {
    const canonicalFirstAdmins = directoryUsers.filter((u) => isFirstAdminAliasUser(u));
    if (canonicalFirstAdmins.length === 1) {
      return canonicalFirstAdmins[0];
    }
    const adminUsers = directoryUsers.filter((u) => {
      const r = String(u.role || "").trim().toLowerCase();
      return r === "super_admin" || r === "admin";
    });
    if (adminUsers.length === 1) {
      return adminUsers[0];
    }
  }

  return undefined;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function signInHostedUser(username: string, password: string) {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return null;
  }

  const normalized = username.trim().toLowerCase();
  if (isDeletedDirectoryUsername(normalized)) {
    return null;
  }
  const matchedLocalUser = findMatchingLocalUser(normalized);

  const candidates: string[] = normalized.includes("@")
    ? [
        normalized,
        ...(normalized === "admin@restocash.com" ||
        normalized === "admin@juba.com" ||
        normalized === "admin@restocash.local"
          ? ["mahmoudhindam9@gmail.com", "admin@restocash.com"]
          : []),
      ]
    : [
        ...(matchedLocalUser?.email ? [matchedLocalUser.email.trim().toLowerCase()] : []),
        ...(normalized === "admin" || normalized === "mahmoud.admin"
          ? ["mahmoudhindam9@gmail.com", "admin@restocash.com", "admin@juba.com"]
          : []),
        `${normalized}@restocash.com`,
        `${normalized}@juba.com`,
      ];

  const uniqueCandidates = Array.from(new Set(candidates.filter(Boolean))).slice(0, 4);
  if (uniqueCandidates.length === 0) return null;

  const buildFallbackProfile = (sessionUser: any, emailUsed: string, loadedProfile?: any) => {
    const meta = (sessionUser?.user_metadata || {}) as Record<string, any>;
    const fallbackUsername = String(
      loadedProfile?.username ||
        meta.username ||
        matchedLocalUser?.username ||
        emailUsed.split("@")[0] ||
        normalized.split("@")[0] ||
        "admin",
    )
      .trim()
      .toLowerCase();
    const fallbackRole = String(
      loadedProfile?.role ||
        meta.role ||
        matchedLocalUser?.role ||
        (fallbackUsername === "admin" ||
        fallbackUsername === "mahmoud.admin" ||
        emailUsed === "mahmoudhindam9@gmail.com"
          ? "super_admin"
          : "cashier"),
    )
      .trim()
      .toLowerCase();
    return {
      id: sessionUser.id,
      username: fallbackUsername,
      email: sessionUser.email || emailUsed,
      full_name:
        loadedProfile?.full_name ||
        meta.full_name ||
        matchedLocalUser?.full_name ||
        fallbackUsername,
      phone: loadedProfile?.phone || meta.phone || matchedLocalUser?.phone || "",
      role: fallbackRole,
      permissions:
        loadedProfile?.permissions && Object.keys(loadedProfile.permissions).length > 0
          ? loadedProfile.permissions
          : matchedLocalUser?.permissions || getDefaultPermissionsForRole(fallbackRole),
      created_at:
        loadedProfile?.created_at || sessionUser.created_at || new Date().toISOString(),
    };
  };

  let winner: { session: any; email: string } | null = null;

  // Try the exact Users-directory email first, then legacy aliases one by one.
  // Parallel attempts can overload an unhealthy Auth service and the old 1.3s
  // race reported a false "wrong password" while valid requests were still pending.
  for (const email of uniqueCandidates) {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      if (isSupabaseAuthUnavailable(error)) throw error;
      continue;
    }
    if (!data?.session?.user?.id) continue;
    winner = { session: data.session, email };
    break;
  }

  if (!winner?.session?.user?.id) return null;

  let profile: any = null;
  try {
    const profileTimeout = new Promise<null>((resolve) =>
      setTimeout(() => resolve(null), 500),
    );
    profile = await Promise.race([
      authService.getProfile(winner.session.user.id),
      profileTimeout,
    ]);
  } catch {
    profile = null;
  }

  const resolvedProfile =
    profile?.id && profile?.username
      ? profile
      : buildFallbackProfile(winner.session.user, winner.email, profile);

  return {
    session: winner.session,
    email: winner.email,
    profile: resolvedProfile,
  };
}

function LoginRouteEntry() {
  return <LoginPage />;
}

function LoginPage() {
  const { lang } = useSettings();
  const navigate = useNavigate();
  const [isMounted, setIsMounted] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [hasLocalAccounts, setHasLocalAccounts] = useState(() => localLoginUsers().length > 0);
  const [isBootstrapChecked, setIsBootstrapChecked] = useState(true);
  const [bootstrapAvailable, setBootstrapAvailable] = useState(false);
  const [bootstrapCheckFailed, setBootstrapCheckFailed] = useState(false);
  const [bootstrapFullName, setBootstrapFullName] = useState("");
  const [bootstrapUsername, setBootstrapUsername] = useState("");
  const [bootstrapEmail, setBootstrapEmail] = useState("");
  const [bootstrapPassword, setBootstrapPassword] = useState("");
  const [bootstrapConfirm, setBootstrapConfirm] = useState("");
  const [showBootstrapPassword, setShowBootstrapPassword] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [showRecoveryForm, setShowRecoveryForm] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [recoveryLoading, setRecoveryLoading] = useState(false);
  const [recoveryError, setRecoveryError] = useState("");
  const [recoveryNotice, setRecoveryNotice] = useState("");
  const [bootstrapWorkflowRequired, setBootstrapWorkflowRequired] = useState(false);

  useEffect(() => {
    setIsMounted(true);
    const savedRemember = localStorage.getItem("remember_me") !== "false";
    setRememberMe(savedRemember);
    if (savedRemember) {
      const savedUser = localStorage.getItem("restocash_saved_username");
      if (savedUser) setUsername(savedUser);
    }
    // Remove any plaintext password left by older versions, regardless of remember-me state.
    localStorage.removeItem("restocash_saved_password");

    const currentLocalUsers = localLoginUsers();
    const alreadyHasUsers = currentLocalUsers.length > 0;
    setHasLocalAccounts(alreadyHasUsers);
    setIsBootstrapChecked(true);

    // Sync the Users Directory quietly in the background without blocking login form rendering
    if (!isHostedDeployment()) {
      void syncUsersDirectoryWithDatabase()
        .then(() => {
          setHasLocalAccounts(localLoginUsers().length > 0);
        })
        .catch(() => undefined);
      return;
    }

    if (alreadyHasUsers) {
      // Directory already populated locally -> refresh in background without wiping local users
      if (typeof navigator === "undefined" || navigator.onLine !== false) {
        void syncUsersDirectoryWithDatabase()
          .then((syncResult) => {
            setHasLocalAccounts(syncResult.users.length > 0 || localLoginUsers().length > 0);
          })
          .catch(() => undefined);
      }
      return;
    }

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setHasLocalAccounts(localLoginUsers().length > 0);
      setIsBootstrapChecked(true);
      return;
    }

    let bootstrapSettled = false;
    const bootstrapTimeout = window.setTimeout(() => {
      if (!bootstrapSettled) {
        bootstrapSettled = true;
        setBootstrapAvailable(false);
        setIsBootstrapChecked(true);
      }
    }, 1000);

    void authService
      .isInitialAdminSetupAvailable()
      .then(async (available) => {
        if (bootstrapSettled) return;
        const stillEmptyLocally = localLoginUsers().length === 0;
        if (available && stillEmptyLocally) {
          setBootstrapAvailable(true);
          resetLocalManagedUserDirectoryForBootstrap();
          setHasLocalAccounts(false);
          return;
        }

        const syncResult = await syncUsersDirectoryWithDatabase();
        setHasLocalAccounts(
          syncResult.users.length > 0 || localLoginUsers().length > 0,
        );
      })
      .catch((cause) => {
        if (bootstrapSettled) return;
        console.warn("Could not verify hosted Supabase user directory; using cached directory.", cause);
        setBootstrapCheckFailed(false);
      })
      .finally(() => {
        bootstrapSettled = true;
        window.clearTimeout(bootstrapTimeout);
        setIsBootstrapChecked(true);
      });
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined" && isUrlPasswordRecoveryCallback()) {
      window.location.replace(
        `/reset-password${window.location.search || ""}${window.location.hash || ""}`,
      );
      return;
    }

    const params = new URLSearchParams(window.location.search);
    if (params.get("logout") === "1") {
      localStorage.removeItem("restocash_auth_user");
      localStorage.removeItem("restocash_user_role");
      sessionStorage.removeItem("restocash_auth_user");
      sessionStorage.removeItem("restocash_user_role");
      sessionStorage.removeItem(FORCE_PASSWORD_RESET_SESSION_KEY);
      erpStore.setCurrentUser("");
      void supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
      return;
    }

    const redirectTo = safeInternalRedirect(params.get("redirect"));
    // The active tab session always outranks the remembered account on this device.
    const storedLocalUser =
      sessionStorage.getItem("restocash_auth_user") || localStorage.getItem("restocash_auth_user");
    const storedRole =
      sessionStorage.getItem("restocash_user_role") || localStorage.getItem("restocash_user_role");

    const checkStoredLocalSession = () => {
      if (!storedLocalUser) return false;
      const active = storedLocalUser.trim().toLowerCase();
      if (isDeletedDirectoryUsername(active)) {
        localStorage.removeItem("restocash_auth_user");
        localStorage.removeItem("restocash_user_role");
        sessionStorage.removeItem("restocash_auth_user");
        sessionStorage.removeItem("restocash_user_role");
        return false;
      }
      const storedUsername = active.split("@")[0];
      const directoryUsers = localLoginUsers();
      const matchedUser = findMatchingLocalUser(active, directoryUsers);
      const isRootAdmin =
        active === "admin" ||
        storedUsername === "admin" ||
        active === "mahmoud.admin" ||
        active === "mahmoudhindam9@gmail.com" ||
        active.startsWith("admin@");
      // Strictly require an existing user in the Users table (or verified root admin when directory is empty)
      if (matchedUser || (isRootAdmin && directoryUsers.length === 0)) {
        const effectiveUsername = matchedUser
          ? String(matchedUser.username).trim().toLowerCase()
          : storedUsername;
        erpStore.setCurrentUser(effectiveUsername);
        if (
          sessionStorage.getItem(FORCE_PASSWORD_RESET_SESSION_KEY) ||
          doesUserRequireFirstLoginReset({
            username: effectiveUsername,
            localUser: matchedUser,
          })
        ) {
          sessionStorage.setItem(
            FORCE_PASSWORD_RESET_SESSION_KEY,
            JSON.stringify({
              id: matchedUser?.id || effectiveUsername,
              username: effectiveUsername,
              email: matchedUser?.email || storedLocalUser,
              fullName: matchedUser?.full_name || effectiveUsername,
              role: matchedUser?.role || storedRole || "cashier",
              redirect: redirectTo,
            }),
          );
          navigate({ to: "/reset-password" as any, search: { mode: "first-login" } as any });
          return true;
        }
        navigate({ to: redirectTo as any });
        return true;
      }
      // Stale session for a removed user -> clean up immediately
      localStorage.removeItem("restocash_auth_user");
      localStorage.removeItem("restocash_user_role");
      sessionStorage.removeItem("restocash_auth_user");
      sessionStorage.removeItem("restocash_user_role");
      return false;
    };

    const hostedOnline = requiresHostedAuthenticationBeforeLogin(
      isHostedDeployment(),
      typeof navigator === "undefined" || navigator.onLine !== false,
    );

    // A local username stored by an older hosted build is not proof of a live
    // Supabase identity. Restore the shortcut only when a matching Auth session
    // is present; otherwise keep the credentials on screen for a real cloud login.
    if (storedLocalUser && hostedOnline) {
      let cancelled = false;
      const sessionTimeout = new Promise<{ data: { session: null } }>((resolve) => {
        window.setTimeout(() => resolve({ data: { session: null } }), 2500);
      });

      void Promise.race([supabase.auth.getSession(), sessionTimeout])
        .then(({ data }) => {
          if (cancelled || !data?.session?.user?.id) return;

          const active = storedLocalUser.trim().toLowerCase();
          if (isDeletedDirectoryUsername(active)) return;

          const directoryUsers = localLoginUsers();
          const matchedUser = findMatchingLocalUser(active, directoryUsers);
          const sessionUser = data.session.user;
          const sessionEmail = String(sessionUser.email || "").trim().toLowerCase();
          const metadataUsername = String(sessionUser.user_metadata?.username || "")
            .trim()
            .toLowerCase();
          const matchedUsername = String(matchedUser?.username || "").trim().toLowerCase();
          const isRootAdmin =
            active === "admin" ||
            active.split("@")[0] === "admin" ||
            active === "mahmoud.admin" ||
            active === "mahmoudhindam9@gmail.com" ||
            active.startsWith("admin@");
          const sessionRole = String(
            sessionUser.user_metadata?.role || matchedUser?.role || storedRole || "",
          ).trim().toLowerCase();

          const sameDirectoryIdentity = Boolean(
            matchedUser &&
              (String(matchedUser.id) === String(sessionUser.id) ||
                (matchedUser.email &&
                  String(matchedUser.email).trim().toLowerCase() === sessionEmail) ||
                (metadataUsername && metadataUsername === matchedUsername)),
          );
          const sameStoredEmail = Boolean(sessionEmail && sessionEmail === active);
          const rootAdminEmails = new Set([
            "mahmoudhindam9@gmail.com",
            "admin@restocash.com",
            "admin@juba.com",
            "admin@restocash.local",
          ]);
          const rootAdminUsernames = new Set([
            "admin",
            "mahmoud.admin",
            "mahmoud.hendam",
            "mahmoudhindam9",
          ]);
          const sameRootAdminIdentity = Boolean(
            isRootAdmin &&
              (rootAdminEmails.has(sessionEmail) || rootAdminUsernames.has(metadataUsername)),
          );

          if (!sameDirectoryIdentity && !sameStoredEmail && !sameRootAdminIdentity) return;

          const effectiveUsername =
            matchedUsername || metadataUsername || active.split("@")[0];
          const effectiveRole =
            String(matchedUser?.role || sessionRole || "cashier").trim().toLowerCase();
          const effectivePermissions =
            matchedUser?.permissions || getDefaultPermissionsForRole(effectiveRole);

          setCachedSupabaseAuthValidation({
            session: data.session,
            activeUser: {
              id: sessionUser.id,
              email: sessionEmail || active,
              username: effectiveUsername,
              full_name: matchedUser?.full_name || sessionUser.user_metadata?.full_name || effectiveUsername,
              role: effectiveRole,
              permissions: effectivePermissions,
              permissionsManaged: true,
            },
          });

          checkStoredLocalSession();
        })
        .catch(() => undefined);

      return () => {
        cancelled = true;
      };
    }

    if (checkStoredLocalSession()) {
      return;
    }
  }, [navigate]);

  useEffect(() => {
    return erpStore.subscribe(() => setHasLocalAccounts(localLoginUsers().length > 0));
  }, []);

  const createFirstLocalAdmin = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isHostedDeployment()) return;
    if (localLoginUsers().length > 0) {
      setHasLocalAccounts(true);
      setError("توجد حسابات بالفعل في صفحة المستخدمين؛ سجّل الدخول بأحدها.");
      return;
    }

    const fullName = bootstrapFullName.trim();
    const newUsername = normalizeDigits(bootstrapUsername.trim().toLowerCase());
    const newPassword = normalizeDigits(bootstrapPassword);
    const confirmation = normalizeDigits(bootstrapConfirm);
    try {
      validateManagedUserForm({
        fullName,
        username: newUsername,
        password: newPassword,
        passwordConfirmation: confirmation,
        role: "admin",
        hosted: false,
        requirePassword: true,
        requirePasswordConfirmation: true,
      });
    } catch (validationError) {
      setError(userValidationErrorMessage(validationError));
      return;
    }

    const permissions = {
      super_admin_full_access: true,
      users_roles: true,
      system_manage_users: true,
      system_backup_update: true,
    };
    const firstUser: SystemUser = {
      id: `u-${Date.now()}`,
      full_name: fullName,
      username: newUsername,
      email: `${newUsername}@restocash.com`,
      phone: "",
      role: "super_admin",
      password: newPassword,
      permissions,
      created_at: new Date().toISOString(),
    };
    erpStore.upsertUser(firstUser);
    erpStore.updateUserPermission(newUsername, permissions);
    erpStore.setCurrentUser(newUsername);
    localStorage.setItem("remember_me", "true");
    localStorage.setItem("restocash_auth_user", `${newUsername}@restocash.com`);
    localStorage.setItem("restocash_user_role", "super_admin");
    setHasLocalAccounts(true);
    navigate({ to: "/admin/users" });
  };

  const createFirstHostedAdmin = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setBootstrapWorkflowRequired(false);
    setLoading(true);

    const fullName = bootstrapFullName.trim();
    const email = bootstrapEmail.trim().toLowerCase();
    const newUsername = normalizeDigits(bootstrapUsername.trim().toLowerCase());
    const newPassword = normalizeDigits(bootstrapPassword);
    const confirmation = normalizeDigits(bootstrapConfirm);

    try {
      validateManagedUserForm({
        fullName,
        username: newUsername,
        email,
        password: newPassword,
        passwordConfirmation: confirmation,
        role: "admin",
        hosted: true,
        requirePassword: true,
        requirePasswordConfirmation: true,
      });

      // Re-check at submit time. The database trigger also serializes first-user creation.
      if (!(await authService.isInitialAdminSetupAvailable())) {
        setBootstrapAvailable(false);
        throw new Error("تم إنشاء المدير الأول بالفعل. استخدم البريد وكلمة المرور لتسجيل الدخول.");
      }

      const { data, error: signUpError } = await supabase.auth.signUp({
        email,
        password: newPassword,
        options: {
          data: {
            username: newUsername,
            full_name: fullName,
            phone: "",
            role: "admin",
            bootstrap_first_admin: true,
          },
          emailRedirectTo: `${window.location.origin}/login`,
        },
      });
      if (signUpError) throw signUpError;
      if (!data.user?.id) {
        throw new Error("لم تُرجع Supabase معرّف الحساب. لم يتم تأكيد إنشاء المدير الأول.");
      }
      if (Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        throw new Error("هذا البريد الإلكتروني مسجّل بالفعل في Supabase. استخدم بريدًا آخر.");
      }

      setBootstrapAvailable(false);
      setBootstrapEmail("");
      setBootstrapPassword("");
      setBootstrapConfirm("");

      if (!data.session?.user?.id) {
        setUsername(email);
        setNotice(
          "تم تسجيل الحساب الأول. افتح رسالة التأكيد التي أُرسلت إلى بريدك، ثم سجّل الدخول باستخدام البريد نفسه.",
        );
        return;
      }

      const profile = await authService.getProfile(data.session.user.id);
      if (
        !profile?.id ||
        !["admin", "super_admin"].includes(String(profile.role || "").trim().toLowerCase()) ||
        profile.permissions?.super_admin_full_access !== true
      ) {
        await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
        throw new Error(
          "أنشأت Supabase حساب Auth، لكن لم يُنشأ ملف المدير الأول بصلاحياته. تحقق من تطبيق آخر ترحيل قاعدة بيانات.",
        );
      }

      localStorage.setItem("remember_me", "true");
      localStorage.removeItem("restocash_auth_user");
      sessionStorage.removeItem("restocash_auth_user");
      localStorage.removeItem("restocash_user_role");
      sessionStorage.removeItem("restocash_user_role");
      localStorage.setItem("restocash_auth_user", email);
      localStorage.setItem("restocash_user_role", "admin");

      const activeUsername = String(profile.username || newUsername)
        .trim()
        .toLowerCase();
      const permissions = profile.permissions || {};
      erpStore.updateUserPermission(activeUsername, permissions);
      erpStore.upsertUser({
        id: profile.id,
        full_name: profile.full_name || fullName,
        username: activeUsername,
        email,
        phone: profile.phone || "",
        role: profile.role,
        permissions,
        created_at: profile.created_at || new Date().toISOString(),
      } as SystemUser);
      erpStore.setCurrentUser(activeUsername);
      navigate({ to: "/admin/users" });
    } catch (cause: any) {
      const message = String(cause?.message || "");
      if (/signups?\s+not allowed|signup.*disabled/i.test(message)) {
        setError(null);
        setNotice(
          "التسجيل العام في Supabase مغلق لحماية النظام. لا تفتح التسجيل للعامة؛ أنشئ المدير الأول من مسار Bootstrap الآمن في GitHub Actions، ثم ارجع وسجّل الدخول بحساب admin.",
        );
        setBootstrapWorkflowRequired(true);
      } else {
        setError(userValidationErrorMessage(cause) || "تعذر إنشاء المدير الأول في Supabase.");
      }
    } finally {
      setLoading(false);
    }
  };

  const sendPasswordRecovery = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setRecoveryError("");
    setRecoveryNotice("");
    const email = recoveryEmail.trim().toLowerCase();
    if (!email || !email.includes("@")) {
      setRecoveryError(
        lang === "en"
          ? "Please enter the email address linked to your account."
          : "أدخل البريد الإلكتروني المرتبط بحساب المستخدم.",
      );
      return;
    }

    setRecoveryLoading(true);
    try {
      const { error: recoveryRequestError } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (recoveryRequestError) throw recoveryRequestError;
      setRecoveryNotice(
        lang === "en"
          ? "If this email is linked to an account, a recovery link has been sent. Open the latest email on this device."
          : "لو كان البريد مرتبطًا بحساب، ستصلك رسالة استعادة. افتح أحدث رسالة على نفس الجهاز أو المتصفح.",
      );
    } catch (cause: any) {
      setRecoveryError(
        cause?.message ||
          (lang === "en"
            ? "Could not send recovery link. Please try again."
            : "تعذر إرسال رابط الاستعادة. حاول مرة أخرى."),
      );
    } finally {
      setRecoveryLoading(false);
    }
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setLoading(true);
    const normalizedUsername = normalizeDigits(username.trim().toLowerCase());
    const normalizedPassword = normalizeDigits(password);
    const destination = safeInternalRedirect(
      new URLSearchParams(window.location.search).get("redirect"),
    );
    localStorage.setItem("remember_me", rememberMe ? "true" : "false");
    let hostedAuthUnavailable = false;

    const persistRememberedCredentials = (canonicalUsername = username.trim()) => {
      if (rememberMe) {
        localStorage.setItem("restocash_saved_username", canonicalUsername);
        localStorage.removeItem("restocash_saved_password");
      } else {
        localStorage.removeItem("restocash_saved_username");
        localStorage.removeItem("restocash_saved_password");
      }
    };

    try {
      // 1. Check the Users Directory (exact same source of truth as /admin/users) for instant 0ms offline/online sign-in
      const directoryUsers = localLoginUsers();
      const foundUser = findMatchingLocalUser(normalizedUsername, directoryUsers);

      // Block deleted accounts only when they do not resolve to an active directory user
      // (so consolidated aliases like old "admin" still resolve cleanly to the retained Mahmoud Hendam account).
      if (!foundUser && isDeletedDirectoryUsername(normalizedUsername)) {
        setError(
          lang === "en"
            ? "This user account has been removed from the Users directory."
            : "تم حذف هذا الحساب من جدول المستخدمين ولا يمكن تسجيل الدخول به.",
        );
        return;
      }

      const passwordMatches = verifyOfflineUserPassword(
        foundUser,
        normalizedPassword,
        Boolean(
          foundUser?.username &&
            hasCompletedPersonalPasswordChange(String(foundUser.username)),
        ),
      );

      const hostedOnline = requiresHostedAuthenticationBeforeLogin(
        isHostedDeployment(),
        typeof navigator === "undefined" || navigator.onLine !== false,
      );

      // In hosted web builds, a locally cached password must not create an
      // application session before Supabase Auth confirms the cloud identity.
      // This deliberately falls through to the awaited signInHostedUser path below.
      if (foundUser && passwordMatches && !hostedOnline) {
        const activeUsername = String(foundUser.username).trim().toLowerCase();
        const activeRole = isFirstAdminAliasUser(foundUser) ? "super_admin" : String(foundUser.role || "cashier").trim().toLowerCase();
        const activeEmail =
          foundUser.email ||
          (activeUsername.includes("@")
            ? activeUsername
            : `${activeUsername}@restocash.com`);

        // Offline sign-in is fully local: do not call Supabase Auth or wait for a network timeout.
        // Online, clear a lingering Auth session belonging to a different local user.
        invalidateAuthSessionCache("local_login_switch");
        const isBrowserOffline =
          typeof navigator !== "undefined" && navigator.onLine === false;
        if (!isBrowserOffline) {
          try {
            const {
              data: { session: existingCloudSession },
            } = await Promise.race([
              supabase.auth.getSession(),
              new Promise<{ data: { session: null } }>((resolve) =>
                setTimeout(() => resolve({ data: { session: null } }), 300),
              ),
            ]);
            if (existingCloudSession?.user?.id) {
              const sessionEmail = String(existingCloudSession.user.email || "").trim().toLowerCase();
              const sessionUname = String(
                existingCloudSession.user.user_metadata?.username || sessionEmail.split("@")[0] || "",
              )
                .trim()
                .toLowerCase();
              const localId = String(foundUser.id || "").trim().toLowerCase();
              const cloudId = String(existingCloudSession.user.id || "").trim().toLowerCase();
              const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
              const bothIdsAreStableUuids = uuidPattern.test(localId) && uuidPattern.test(cloudId);
              const sameIdentity = bothIdsAreStableUuids
                ? localId === cloudId
                : sessionEmail === activeEmail.toLowerCase() ||
                  sessionUname === activeUsername ||
                  (!!localId && localId === cloudId);
              if (!sameIdentity) {
                await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
              }
            }
          } catch {
            // Hosted Auth can be unavailable; the verified local session remains active.
          }
        }

        localStorage.removeItem("restocash_auth_user");
        sessionStorage.removeItem("restocash_auth_user");
        localStorage.removeItem("restocash_user_role");
        sessionStorage.removeItem("restocash_user_role");
        if (rememberMe) {
          localStorage.setItem("restocash_auth_user", activeEmail);
          localStorage.setItem("restocash_user_role", activeRole);
        }
        sessionStorage.setItem("restocash_auth_user", activeEmail);
        sessionStorage.setItem("restocash_user_role", activeRole);
        persistRememberedCredentials(activeUsername);
        const statePermissions = erpStore.getState().userPermissions;
        const hasExplicitMap = (p: any): p is Record<string, boolean> =>
          Boolean(p && typeof p === "object" && Object.keys(p).length > 0);
        const customAdminPerms =
          (hasExplicitMap(foundUser.permissions) ? foundUser.permissions : null) ||
          (hasExplicitMap(statePermissions?.[activeUsername])
            ? statePermissions[activeUsername]
            : null);
        const permissions =
          activeRole === "admin" || activeRole === "super_admin" || activeUsername === "admin"
            ? (customAdminPerms
                ? {
                    ...getDefaultPermissionsForRole("admin"),
                    ...customAdminPerms,
                    super_admin_full_access: true,
                  }
                : getDefaultPermissionsForRole("admin"))
            : (hasExplicitMap(foundUser.permissions) ? foundUser.permissions : null) ||
              (hasExplicitMap(statePermissions?.[activeUsername])
                ? statePermissions[activeUsername]
                : null) ||
              (hasExplicitMap(statePermissions?.[activeRole])
                ? statePermissions[activeRole]
                : null) ||
              getDefaultPermissionsForRole(activeRole);
        erpStore.updateUserPermission(activeUsername, permissions);
        erpStore.setCurrentUser(activeUsername);
        notifyPermissionsUpdated();
        const role = activeRole;
        const finalDestination = new URLSearchParams(window.location.search).has("redirect")
          ? destination
          : role === "captain"
            ? "/captain"
            : role === "kitchen"
              ? "/oven"
              : "/admin";

        const mustResetFirstLogin = doesUserRequireFirstLoginReset({
          username: activeUsername,
          passwordUsed: normalizedPassword,
          localUser: foundUser,
        });

        if (mustResetFirstLogin) {
          localStorage.removeItem(`restocash_pwd_changed_${activeUsername}`);
          sessionStorage.setItem(
            FORCE_PASSWORD_RESET_SESSION_KEY,
            JSON.stringify({
              id: foundUser.id,
              username: activeUsername,
              email: activeEmail,
              fullName: foundUser.full_name || activeUsername,
              role: activeRole,
              redirect: finalDestination,
            }),
          );
          navigate({ to: "/reset-password" as any, search: { mode: "first-login" } as any });
          return;
        }

        sessionStorage.removeItem(FORCE_PASSWORD_RESET_SESSION_KEY);
        setCachedLocalAuthValidation({
          localAuthKey: activeEmail,
          activeUser: {
            id: foundUser.id,
            email: activeEmail,
            username: activeUsername,
            full_name: foundUser.full_name || activeUsername,
            role: activeRole,
            permissions,
            permissionsManaged: true,
          },
        });

        // Hydrate Supabase Auth session quietly in the background ONLY for cloud-linked/admin accounts
        const isCloudLinkedUser =
          UUID_REGEX.test(String(foundUser.id || "")) ||
          activeRole === "admin" ||
          activeRole === "super_admin";
        if (isCloudLinkedUser && (typeof navigator === "undefined" || navigator.onLine !== false)) {
          void signInHostedUser(normalizedUsername, normalizedPassword)
            .then((authenticated) => {
              if (authenticated?.session?.user?.id) {
                setCachedSupabaseAuthValidation({
                  session: authenticated.session,
                  activeUser: {
                    id: authenticated.profile?.id || foundUser.id,
                    email: authenticated.session.user.email || activeEmail,
                    username: activeUsername,
                    full_name:
                      authenticated.profile?.full_name || foundUser.full_name || activeUsername,
                    role: activeRole,
                    permissions,
                    permissionsManaged: true,
                  },
                  profile: authenticated.profile,
                });
              }
            })
            .catch(() => undefined);
        }

        navigate({ to: finalDestination as any });
        return;
      }

      // Fast-fail for any Users-table account with a locally cached password when offline or non-admin local-only
      const isBrowserOffline =
        typeof navigator !== "undefined" && navigator.onLine === false;
      const isLocalOnlyAccountWithStoredPassword =
        Boolean(foundUser) &&
        Boolean(String(foundUser?.password || "").trim()) &&
        (isBrowserOffline ||
          (!UUID_REGEX.test(String(foundUser?.id || "")) &&
            String(foundUser?.role || "").toLowerCase() !== "super_admin" &&
            String(foundUser?.role || "").toLowerCase() !== "admin"));

      if (isLocalOnlyAccountWithStoredPassword) {
        setError(
          lang === "en"
            ? "Incorrect password. Please check the password you entered and try again."
            : "كلمة المرور غير صحيحة. يرجى التأكد من كلمة المرور والمحاولة مرة أخرى.",
        );
        return;
      }

      // An offline device cannot validate a user it has never cached. Fail locally instead
      // of waiting on a Supabase Auth request that cannot succeed without a connection.
      if (isBrowserOffline) {
        setError(
          foundUser
            ? (lang === "en"
                ? "Incorrect password. This device can verify only the password already saved for this user."
                : "كلمة المرور غير صحيحة. هذا الجهاز يتحقق فقط من كلمة المرور المحفوظة محليًا لهذا المستخدم.")
            : (lang === "en"
                ? "This user is not cached on this device yet. Connect once to sync the Users directory, then offline login will be available."
                : "هذا الحساب غير محفوظ على هذا الجهاز حتى الآن. اتصل بالإنترنت مرة واحدة لمزامنة دليل المستخدمين، وبعدها سيعمل تسجيل الدخول دون اتصال.")
        );
        return;
      }

      // 2. Fast parallel Supabase Auth check (when password was updated in cloud or signing in from a fresh browser)
      try {
        const authenticated = await signInHostedUser(normalizedUsername, normalizedPassword);
        if (authenticated && "session" in authenticated && authenticated.session?.user?.id) {
          const { session, profile, email } = authenticated;
          const activeUsername = String(
            profile.username || normalizedUsername.split("@")[0] || "admin",
          )
            .trim()
            .toLowerCase();

          // Never allow a deleted Users-table account to re-enter via a leftover cloud Auth record
          if (isDeletedDirectoryUsername(activeUsername) || isDeletedDirectoryUsername(email)) {
            void supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
            setError(
              lang === "en"
                ? "This user account has been removed from the Users directory."
                : "تم حذف هذا الحساب من جدول المستخدمين ولا يمكن تسجيل الدخول به.",
            );
            return;
          }

          const activeEmail = session.user.email || email;
          localStorage.removeItem("restocash_auth_user");
          sessionStorage.removeItem("restocash_auth_user");
          localStorage.removeItem("restocash_user_role");
          sessionStorage.removeItem("restocash_user_role");
          const existingLocal = findMatchingLocalUser(activeUsername, directoryUsers);
          const activeRole = isFirstAdminAliasUser(existingLocal || profile) ? "super_admin" : String(existingLocal?.role || profile.role || "cashier")
            .trim()
            .toLowerCase();
          if (rememberMe) {
            localStorage.setItem("restocash_auth_user", activeEmail);
            localStorage.setItem("restocash_user_role", activeRole);
          }
          sessionStorage.setItem("restocash_auth_user", activeEmail);
          sessionStorage.setItem("restocash_user_role", activeRole);
          persistRememberedCredentials(activeUsername);
          const mergedPerms =
            (hasAnyEnabledPermission(existingLocal?.permissions) ? existingLocal?.permissions : null) ||
            (hasAnyEnabledPermission(profile.permissions) ? profile.permissions : null);
          const permissions =
            activeRole === "admin" || activeRole === "super_admin" || activeUsername === "admin"
              ? (mergedPerms
                  ? {
                      ...getDefaultPermissionsForRole("admin"),
                      ...mergedPerms,
                      super_admin_full_access: true,
                    }
                  : getDefaultPermissionsForRole("admin"))
              : mergedPerms || getDefaultPermissionsForRole(activeRole);
          const mustResetFirstLogin = doesUserRequireFirstLoginReset({
            username: activeUsername,
            passwordUsed: normalizedPassword,
            localUser: existingLocal,
            supabaseUser: session.user,
          });
          erpStore.updateUserPermission(activeUsername, permissions);
          erpStore.upsertUser({
            ...existingLocal,
            id: profile.id,
            full_name: existingLocal?.full_name || profile.full_name || activeUsername,
            username: activeUsername,
            email: profile.email || session.user.email || "",
            phone: existingLocal?.phone || profile.phone || "",
            role: activeRole,
            password: normalizedPassword,
            must_change_password: mustResetFirstLogin,
            permissions,
            created_at: existingLocal?.created_at || profile.created_at || new Date().toISOString(),
          } as SystemUser);
          erpStore.setCurrentUser(activeUsername);
          notifyPermissionsUpdated();
          const role = activeRole;
          const finalDestination = new URLSearchParams(window.location.search).has("redirect")
            ? destination
            : role === "captain"
              ? "/captain"
              : role === "kitchen"
                ? "/oven"
                : "/admin";

          if (mustResetFirstLogin) {
            localStorage.removeItem(`restocash_pwd_changed_${activeUsername}`);
            sessionStorage.setItem(
              FORCE_PASSWORD_RESET_SESSION_KEY,
              JSON.stringify({
                id: profile.id,
                username: activeUsername,
                email: profile.email || session.user.email || activeEmail,
                fullName: existingLocal?.full_name || profile.full_name || activeUsername,
                role: activeRole,
                redirect: finalDestination,
              }),
            );
            navigate({ to: "/reset-password" as any, search: { mode: "first-login" } as any });
            return;
          }

          sessionStorage.removeItem(FORCE_PASSWORD_RESET_SESSION_KEY);
          setCachedSupabaseAuthValidation({
            session,
            activeUser: {
              id: profile.id,
              email: activeEmail,
              username: activeUsername,
              full_name: existingLocal?.full_name || profile.full_name || activeUsername,
              role: activeRole,
              permissions,
              permissionsManaged: true,
            },
            profile,
          });
          navigate({ to: finalDestination as any });
          return;
        }
      } catch (hostedErr) {
        hostedAuthUnavailable = isSupabaseAuthUnavailable(hostedErr);
        console.warn("Supabase authentication check did not complete:", hostedErr);
      }

      if (hostedAuthUnavailable) {
        setError(
          lang === "en"
            ? "The sign-in service is temporarily unavailable. Your password was not rejected. Please try again when the connection is restored."
            : "خدمة تسجيل الدخول غير متاحة مؤقتًا. لم يتم رفض كلمة المرور. أعد المحاولة عند عودة الاتصال بالخادم.",
        );
        return;
      }

      const isKnownAccount =
        Boolean(foundUser) ||
        normalizedUsername === "admin" ||
        normalizedUsername === "mahmoud.admin" ||
        normalizedUsername === "admin@restocash.com" ||
        normalizedUsername === "mahmoudhindam9@gmail.com";

      if (isKnownAccount) {
        setError(
          lang === "en"
            ? "Incorrect password. Please check the password you entered and try again."
            : "كلمة المرور غير صحيحة. يرجى التأكد من كلمة المرور والمحاولة مرة أخرى.",
        );
      } else {
        setError(
          lang === "en"
            ? "Incorrect username or password. Make sure the user exists in the Users directory and try again."
            : "اسم المستخدم أو كلمة المرور غير صحيحة. تأكد من وجود الحساب في جدول المستخدمين وحاول مرة أخرى.",
        );
      }
    } catch (cause) {
      console.error("Login failed", cause);
      setError(
        lang === "en"
          ? "Could not sign in. Please check your credentials and try again."
          : "تعذر تسجيل الدخول. تحقق من البيانات والمحاولة مرة أخرى.",
      );
    } finally {
      setLoading(false);
    }
  };

  if (isMounted && isHostedDeployment() && isBootstrapChecked && bootstrapCheckFailed) {
    return (
      <div
        className="min-h-screen flex items-center justify-center bg-background p-4"
        dir={lang === "ar" ? "rtl" : "ltr"}
      >
        <div className="w-full max-w-lg space-y-5 bg-card border border-destructive/30 p-7 rounded-2xl shadow-sm">
          <div className="flex justify-center">
            <RestocashLogo size={48} />
          </div>
          <h1 className="text-xl font-black text-foreground text-center">
            إعداد Supabase غير مكتمل
          </h1>
          <p
            role="alert"
            className="text-sm text-destructive bg-destructive/10 p-3 rounded-lg border border-destructive/20"
          >
            {error || "تعذر التحقق من حسابات الدخول."}
          </p>
          <p className="text-sm text-muted-foreground">
            لن نعرض نموذج إنشاء المدير قبل تأكيد حالة قاعدة البيانات من الخادم؛ هذا يمنع منح صلاحيات
            مدير بطريقة غير آمنة.
          </p>
          <a
            className="block w-full text-center rounded-lg border border-border p-3 font-bold text-primary hover:bg-muted"
            href="https://github.com/mahmoudhindam9-stack/jupa-sep/blob/main/supabase/migrations/20261012120000_reset_users_and_bootstrap_first_admin.sql"
            target="_blank"
            rel="noreferrer"
          >
            فتح ترحيل إعداد المدير الأول
          </a>
          <Button type="button" className="w-full" onClick={() => window.location.reload()}>
            إعادة الفحص بعد تطبيق الترحيل
          </Button>
        </div>
      </div>
    );
  }

  if (isMounted && isHostedDeployment() && !isBootstrapChecked) {
    return (
      <div
        className="min-h-screen flex items-center justify-center bg-background p-4"
        dir={lang === "ar" ? "rtl" : "ltr"}
      >
        <div className="w-full max-w-md space-y-4 bg-card border border-border p-7 rounded-2xl text-center">
          <RestocashLogo size={48} />
          <p className="text-sm text-muted-foreground">جارٍ التحقق من وجود حسابات في Supabase…</p>
        </div>
      </div>
    );
  }

  if (
    isMounted &&
    ((isHostedDeployment() && bootstrapAvailable) || (!isHostedDeployment() && !hasLocalAccounts))
  ) {
    return (
      <div
        className="min-h-screen flex flex-col bg-background p-4 sm:p-6"
        dir={lang === "ar" ? "rtl" : "ltr"}
      >
        <div className="flex justify-end mb-4">
          <LanguageSwitcher />
        </div>
        <div className="flex-1 flex items-center justify-center">
        <form
          onSubmit={isHostedDeployment(isMounted) ? createFirstHostedAdmin : createFirstLocalAdmin}
          className="w-full max-w-md space-y-5 bg-card border border-border p-5 sm:p-7 rounded-2xl shadow-elegant"
        >
          <div className="text-center space-y-2">
            <RestocashLogo size={52} />
            <h1 className="text-2xl font-black text-foreground">تهيئة حساب المدير الأول</h1>
            <p className="text-sm text-muted-foreground">
              {isHostedDeployment(isMounted)
                ? "لم يتم العثور على أي مستخدم في Supabase. أنشئ حساب المدير الأول ببريد حقيقي، وسيُمنح صلاحيات الإدارة مرة واحدة فقط."
                : "تم حذف حسابات الدخول الافتراضية القديمة. أنشئ حساب المدير الأول، ثم أدرج باقي الحسابات وصلاحياتها من صفحة المستخدمين."}
            </p>
          </div>
          <div className="space-y-1.5">
            <Label>الاسم الكامل</Label>
            <Input
              required
              value={bootstrapFullName}
              onChange={(e) => setBootstrapFullName(e.target.value)}
              autoComplete="name"
            />
          </div>
          {isHostedDeployment(isMounted) && (
            <div className="space-y-1.5">
              <Label>البريد الإلكتروني الحقيقي في Supabase</Label>
              <Input
                required
                type="email"
                value={bootstrapEmail}
                onChange={(e) => setBootstrapEmail(e.target.value)}
                autoComplete="email"
                placeholder="name@example.com"
                dir="ltr"
              />
            </div>
          )}
          <div className="space-y-1.5">
            <Label>اسم المستخدم داخل النظام</Label>
            <Input
              required
              value={bootstrapUsername}
              onChange={(e) => setBootstrapUsername(e.target.value)}
              autoComplete="username"
              minLength={3}
              maxLength={32}
              pattern="[A-Za-z0-9._-]{3,32}"
              placeholder="مثال: admin"
              dir="ltr"
            />
          </div>
          <div className="space-y-1.5">
            <Label>كلمة المرور الجديدة (8 أحرف على الأقل، مع تطبيق سياسة Supabase)</Label>
            <div className="relative">
              <Input
                required
                type={showBootstrapPassword ? "text" : "password"}
                minLength={8}
                value={bootstrapPassword}
                onChange={(e) => setBootstrapPassword(e.target.value)}
                autoComplete="new-password"
                dir="ltr"
                className="pl-10 [&::-ms-reveal]:hidden [&::-ms-clear]:hidden"
              />
              <button
                type="button"
                data-perm-studio-ignore="true"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setShowBootstrapPassword((prev) => !prev);
                }}
                className="absolute inset-y-0 left-0 z-30 flex items-center justify-center w-10 text-foreground/70 hover:text-foreground transition-colors cursor-pointer select-none pointer-events-auto [&_svg]:pointer-events-none"
                aria-label={showBootstrapPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
                aria-pressed={showBootstrapPassword}
                title={showBootstrapPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
              >
                {showBootstrapPassword ? (
                  <EyeOff className="w-4 h-4 pointer-events-none" />
                ) : (
                  <Eye className="w-4 h-4 pointer-events-none" />
                )}
              </button>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>تأكيد كلمة المرور</Label>
            <div className="relative">
              <Input
                required
                type={showBootstrapPassword ? "text" : "password"}
                minLength={8}
                value={bootstrapConfirm}
                onChange={(e) => setBootstrapConfirm(e.target.value)}
                autoComplete="new-password"
                dir="ltr"
                className="pl-10 [&::-ms-reveal]:hidden [&::-ms-clear]:hidden"
              />
              <button
                type="button"
                data-perm-studio-ignore="true"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setShowBootstrapPassword((prev) => !prev);
                }}
                className="absolute inset-y-0 left-0 z-30 flex items-center justify-center w-10 text-foreground/70 hover:text-foreground transition-colors cursor-pointer select-none pointer-events-auto [&_svg]:pointer-events-none"
                aria-label={showBootstrapPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
                aria-pressed={showBootstrapPassword}
                title={showBootstrapPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
              >
                {showBootstrapPassword ? (
                  <EyeOff className="w-4 h-4 pointer-events-none" />
                ) : (
                  <Eye className="w-4 h-4 pointer-events-none" />
                )}
              </button>
            </div>
          </div>
          {error && (
            <p
              role="alert"
              className="text-sm text-destructive bg-destructive/10 p-3 rounded-lg border border-destructive/20"
            >
              {error}
            </p>
          )}
          <Button type="submit" className="w-full" disabled={loading}>
            {loading
              ? "جارٍ إنشاء حساب المدير…"
              : isHostedDeployment(isMounted)
                ? "إنشاء أول مدير في Supabase"
                : "إنشاء حساب المدير والمتابعة إلى إدارة المستخدمين"}
          </Button>
        </form>
        </div>
      </div>
    );
  }

  const isEn = lang === "en";

  return (
    <div
      className="min-h-screen flex flex-col bg-background relative overflow-x-hidden"
      dir={isEn ? "ltr" : "rtl"}
    >
      {/* Subtle architectural ambient glow */}
      <div className="pointer-events-none fixed -top-32 -right-32 h-80 w-80 sm:h-96 sm:w-96 rounded-full bg-primary/10 blur-3xl" />
      <div className="pointer-events-none fixed -bottom-32 -left-32 h-80 w-80 sm:h-96 sm:w-96 rounded-full bg-emerald-500/10 blur-3xl" />

      <header className="w-full max-w-5xl mx-auto px-4 pt-4 pb-2 flex items-center justify-between gap-2 flex-wrap relative z-10">
        <RestocashLogo size={26} showDeveloper={false} />
        <div className="flex items-center gap-2 shrink-0">
          <ThemeToggle />
          <LanguageSwitcher />
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-6 sm:p-6 relative z-10">
      <div className="w-full max-w-md bg-card border border-border p-5 sm:p-8 rounded-2xl shadow-xl space-y-6">
        <div className="space-y-2 text-center">
          <div className="flex justify-center mb-3">
            <RestocashLogo size={36} showDeveloper={true} />
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-foreground">
            {isEn ? "Executive Portal Sign In" : "تسجيل الدخول للإدارة"}
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            {isEn
              ? "Enter your authorized credentials to access the ERP & POS suite"
              : "أدخل بيانات الحساب المعتمدة للوصول إلى منظومة الإدارة ونقاط البيع"}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="login-username" className="text-sm font-bold">
              {isEn ? "Username or Email Address" : "اسم المستخدم أو البريد الإلكتروني"}
            </Label>
            <Input
              id="login-username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              placeholder={
                isEn ? "Username, email, or phone" : "اسم المستخدم أو البريد الإلكتروني أو الهاتف"
              }
              autoComplete="username"
              dir="ltr"
              className="h-11 rounded-xl bg-muted/40 focus:bg-background font-mono text-sm"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="login-password" className="text-sm font-bold">
              {isEn ? "Password" : "كلمة المرور"}
            </Label>
            <div className="relative flex items-center">
              <Input
                id="login-password"
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                placeholder="••••••••"
                autoComplete="current-password"
                dir="ltr"
                className="h-11 rounded-xl bg-muted/40 focus:bg-background font-mono text-sm pl-12 [&::-ms-reveal]:hidden [&::-ms-clear]:hidden"
              />
              <button
                type="button"
                data-testid="login-password-toggle"
                data-perm-studio-ignore="true"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute inset-y-0 left-0 z-30 flex items-center justify-center w-11 text-foreground/75 hover:text-primary focus-visible:outline-none focus-visible:text-primary transition-colors cursor-pointer select-none pointer-events-auto"
                aria-label={
                  showPassword
                    ? isEn
                      ? "Hide password"
                      : "إخفاء كلمة المرور"
                    : isEn
                      ? "Show password"
                      : "إظهار كلمة المرور"
                }
                aria-pressed={showPassword}
                title={
                  showPassword
                    ? isEn
                      ? "Hide password"
                      : "إخفاء كلمة المرور"
                    : isEn
                      ? "Show password"
                      : "إظهار كلمة المرور"
                }
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4 pointer-events-none" aria-hidden="true" />
                ) : (
                  <Eye className="w-4 h-4 pointer-events-none" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <div className="flex items-center gap-2">
              <Checkbox
                id="remember"
                checked={rememberMe}
                onCheckedChange={(checked) => {
                  const val = Boolean(checked);
                  setRememberMe(val);
                  localStorage.setItem("remember_me", val ? "true" : "false");
                  if (!val) {
                    localStorage.removeItem("restocash_saved_username");
                    localStorage.removeItem("restocash_saved_password");
                  }
                }}
              />
              <Label htmlFor="remember" className="text-xs font-semibold cursor-pointer">
                {isEn ? "Keep me signed in" : "تذكرني على هذا الجهاز"}
              </Label>
            </div>
          </div>

          {notice && (
            <div
              role="status"
              className="text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 p-3 rounded-xl border border-emerald-500/20 text-center font-semibold space-y-2"
            >
              <p>{notice}</p>
              {bootstrapWorkflowRequired && (
                <a
                  href="https://github.com/mahmoudhindam9-stack/jupa-sep/actions/workflows/bootstrap-admin.yml"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center rounded-lg border border-current px-3 py-2 font-extrabold underline underline-offset-2"
                >
                  فتح مسار إنشاء المدير الآمن في GitHub
                </a>
              )}
            </div>
          )}
          {error && (
            <p className="text-xs text-destructive bg-destructive/10 p-3 rounded-xl border border-destructive/20 text-center font-bold">
              {error}
            </p>
          )}
          <Button
            type="submit"
            className="w-full h-11 rounded-xl font-extrabold text-sm shadow-sm cursor-pointer"
            disabled={loading}
          >
            {loading
              ? isEn
                ? "Signing in…"
                : "جاري الدخول…"
              : isEn
                ? "Sign In to Workspace"
                : "تسجيل الدخول"}
          </Button>
        </form>

        {!showRecoveryForm ? (
          <div className="text-center -mt-2">
            <button
              type="button"
              onClick={() => {
                setRecoveryEmail(username.includes("@") ? username.trim() : "");
                setRecoveryError("");
                setRecoveryNotice("");
                setShowRecoveryForm(true);
              }}
              className="text-sm font-semibold text-primary hover:underline"
            >
              {isEn ? "Forgot your password?" : "نسيت كلمة المرور؟"}
            </button>
          </div>
        ) : (
          <form onSubmit={sendPasswordRecovery} className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
            <div className="space-y-1 text-center">
              <p className="font-bold">{isEn ? "Recover account" : "استعادة الحساب"}</p>
              <p className="text-xs text-muted-foreground">
                {isEn
                  ? "Enter the email linked to the account. The link will return to this app."
                  : "اكتب البريد المرتبط بالحساب. رابط الاستعادة سيعود إلى هذه الصفحة داخل التطبيق."}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="recovery-email">{isEn ? "Account email" : "البريد الإلكتروني للحساب"}</Label>
              <Input
                id="recovery-email"
                type="email"
                value={recoveryEmail}
                onChange={(event) => setRecoveryEmail(event.target.value)}
                autoComplete="email"
                required
                dir="ltr"
                className="h-10 bg-background"
                placeholder="name@example.com"
              />
            </div>
            {recoveryError && (
              <p role="alert" className="rounded-lg border border-destructive/20 bg-destructive/10 p-2 text-xs text-destructive">
                {recoveryError}
              </p>
            )}
            {recoveryNotice && (
              <p role="status" className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-2 text-xs text-emerald-700 dark:text-emerald-300">
                {recoveryNotice}
              </p>
            )}
            <Button type="submit" className="w-full" disabled={recoveryLoading}>
              {recoveryLoading
                ? (isEn ? "Sending…" : "جارٍ إرسال الرابط…")
                : (isEn ? "Send recovery link" : "إرسال رابط الاستعادة")}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => setShowRecoveryForm(false)}
              disabled={recoveryLoading}
            >
              {isEn ? "Back to sign in" : "العودة لتسجيل الدخول"}
            </Button>
          </form>
        )}
      </div>
      </main>
    </div>
  );
}
