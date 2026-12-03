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
import { erpStore, SystemUser, ROOT_DEFAULT_ADMIN, type UserPermission } from "@/shared/services/erpStore";
import { authService } from "@/features/auth/services/authService";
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
  resetLocalManagedUserDirectoryForBootstrap,
  syncUsersDirectoryWithDatabase,
} from "@/features/auth/services/userDirectorySync";
import { useSettings } from "@/hooks/use-settings";
import { isAiStudioPreview, isHostedDeployment } from "@/shared/services/previewAccess";
import {
  getDefaultPermissionsForRole,
  hasAnyEnabledPermission,
  notifyPermissionsUpdated,
} from "@/shared/services/userAuthorization";
import {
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


function localLoginUsers(): SystemUser[] {
  return erpStore
    .getUsers()
    .filter((user) => typeof user.username === "string" && user.username.trim().length > 0);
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
  if (params.passwordUsed && isDefaultTemporaryPassword(params.passwordUsed)) {
    return true;
  }
  if (hasCompletedPersonalPasswordChange(uname)) {
    return false;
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

async function signInHostedUser(username: string, password: string) {
  const normalized = username.trim().toLowerCase();
  const matchedLocalUser = localLoginUsers().find((u) => {
    const uName = String(u.username || "").trim().toLowerCase();
    const uEmail = String(u.email || "").trim().toLowerCase();
    return uName === normalized || (Boolean(uEmail) && uEmail === normalized);
  });

  const candidates: string[] = normalized.includes("@")
    ? [normalized]
    : [
        ...(matchedLocalUser?.email ? [matchedLocalUser.email.trim().toLowerCase()] : []),
        `${normalized}@restocash.com`,
        `${normalized}@juba.com`,
        `${normalized}@restocash.local`,
        ...(normalized === "admin" || normalized === "mahmoud.admin"
          ? ["admin@restocash.com", "admin@juba.com", "mahmoudhindam9@gmail.com"]
          : []),
      ];

  // The Users directory is private before authentication. Resolve a single username
  // through a narrowly scoped RPC so login works on a clean browser without exposing
  // profiles or depending on a stale localStorage cache.
  if (!normalized.includes("@")) {
    try {
      const { data: resolvedEmail, error: resolveError } = await (supabase as any).rpc(
        "resolve_managed_login_email",
        { p_username: normalized },
      );
      if (!resolveError && typeof resolvedEmail === "string" && resolvedEmail.includes("@")) {
        candidates.unshift(resolvedEmail.trim().toLowerCase());
      }
    } catch (resolveError) {
      console.warn("Could not resolve username for hosted sign-in.", resolveError);
    }
  }

  for (const email of Array.from(new Set(candidates))) {
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error || !data?.session?.user?.id) continue;
      let profile: any = null;
      try {
        profile = await authService.getProfile(data.session.user.id);
      } catch (err) {
        console.warn("Could not load hosted user profile.", err);
      }
      if (!profile?.id || !profile?.username) {
        const meta = (data.session.user.user_metadata || {}) as Record<string, any>;
        const fallbackUsername = String(
          profile?.username ||
            meta.username ||
            matchedLocalUser?.username ||
            email.split("@")[0] ||
            normalized.split("@")[0] ||
            "user",
        )
          .trim()
          .toLowerCase();
        const fallbackRole = String(
          profile?.role ||
            meta.role ||
            matchedLocalUser?.role ||
            (fallbackUsername === "admin" ? "super_admin" : "cashier"),
        )
          .trim()
          .toLowerCase();
        profile = {
          id: data.session.user.id,
          username: fallbackUsername,
          email: data.session.user.email || email,
          full_name:
            profile?.full_name ||
            meta.full_name ||
            matchedLocalUser?.full_name ||
            fallbackUsername,
          phone: profile?.phone || meta.phone || matchedLocalUser?.phone || "",
          role: fallbackRole,
          permissions:
            profile?.permissions && Object.keys(profile.permissions).length > 0
              ? profile.permissions
              : matchedLocalUser?.permissions || getDefaultPermissionsForRole(fallbackRole),
          created_at:
            profile?.created_at || data.session.user.created_at || new Date().toISOString(),
        };
      }
      return { session: data.session, email, profile };
    } catch {
      // Try the next supported email candidate.
    }
  }

  return null;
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
  const [hasLocalAccounts, setHasLocalAccounts] = useState(true);
  const [isBootstrapChecked, setIsBootstrapChecked] = useState(false);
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
    setHasLocalAccounts(currentLocalUsers.length > 0);

    // On hosted deployments, Supabase is authoritative. A stale browser cache
    // must never hide the first-admin form after the last remote account is deleted.
    // Check the server before syncing/using the local directory.
    if (!isHostedDeployment()) {
      void syncUsersDirectoryWithDatabase().then(() => {
        setHasLocalAccounts(localLoginUsers().length > 0);
      });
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
    }, 6000);

    void authService
      .isInitialAdminSetupAvailable()
      .then(async (available) => {
        if (bootstrapSettled) return;
        setBootstrapAvailable(available);

        if (available) {
          // The server confirms both auth.users and profiles are empty. Discard
          // stale local users and pending directory writes so they cannot mask or
          // interfere with the one-time first-admin bootstrap flow.
          resetLocalManagedUserDirectoryForBootstrap();
          setHasLocalAccounts(false);
          return;
        }

        // Only hydrate the local directory after Supabase confirms the system
        // already has an account. Local storage is never used to decide bootstrap.
        const syncResult = await syncUsersDirectoryWithDatabase();
        setHasLocalAccounts(
          syncResult.users.length > 0 || localLoginUsers().length > 0,
        );
      })
      .catch((cause) => {
        if (bootstrapSettled) return;
        console.error("Could not verify the hosted Supabase user directory.", cause);
        setError(
          "تعذر التحقق من حسابات Supabase. تحقق من الاتصال ثم أعد تحميل الصفحة؛ لن نستخدم حسابات محلية قديمة لتجاوز تسجيل الدخول.",
        );
        setBootstrapCheckFailed(true);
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
      void supabase.auth.signOut().catch(() => undefined);
      return;
    }

    const redirectTo = safeInternalRedirect(params.get("redirect"));
    const hosted = isHostedDeployment();
    const storedLocalUser =
      localStorage.getItem("restocash_auth_user") || sessionStorage.getItem("restocash_auth_user");
    const storedRole =
      localStorage.getItem("restocash_user_role") || sessionStorage.getItem("restocash_user_role");

    const checkStoredLocalSession = () => {
      if (!storedLocalUser) return false;
      const active = storedLocalUser.trim().toLowerCase();
      const storedUsername = active.split("@")[0];
      const matchedUser = localLoginUsers().find((user) => {
        const candidate = String(user.username || "")
          .trim()
          .toLowerCase();
        const candidateEmail = String(user.email || "")
          .trim()
          .toLowerCase();
        return (
          candidate === active ||
          candidate === storedUsername ||
          (Boolean(candidateEmail) && candidateEmail === active)
        );
      });
      const isAdmin =
        active === "admin" ||
        storedUsername === "admin" ||
        active.startsWith("admin@") ||
        active.includes("admin") ||
        storedRole === "admin" ||
        storedRole === "super_admin";
      if (matchedUser || isAdmin || Boolean(storedRole)) {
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
      return false;
    };

    const continueWithHostedSession = async () => {
      if (isUrlPasswordRecoveryCallback()) return false;
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.user?.id) return false;
      const profile = await authService.getProfile(session.user.id);
      if (!profile?.id || !profile?.username) {
        await supabase.auth.signOut().catch(() => undefined);
        return false;
      }
      const activeUsername = String(profile.username).trim().toLowerCase();
      const activeRole = String(profile.role || "cashier").trim().toLowerCase();
      const existingLocal = localLoginUsers().find(
        (u) => String(u.username || "").trim().toLowerCase() === activeUsername,
      );
      const customAdminPerms =
        hasAnyEnabledPermission(profile.permissions) ? profile.permissions : null;
      const resolvedPerms =
        activeRole === "admin" || activeRole === "super_admin" || activeUsername === "admin"
          ? (customAdminPerms
              ? { ...getDefaultPermissionsForRole("admin"), ...customAdminPerms, super_admin_full_access: true }
              : getDefaultPermissionsForRole("admin"))
          : hasAnyEnabledPermission(profile.permissions)
            ? profile.permissions
            : getDefaultPermissionsForRole(activeRole);
      const isRemembered = localStorage.getItem("remember_me") !== "false";
      if (isRemembered) {
        localStorage.setItem("restocash_auth_user", session.user.email || activeUsername);
        localStorage.setItem("restocash_user_role", activeRole);
      }
      sessionStorage.setItem("restocash_auth_user", session.user.email || activeUsername);
      sessionStorage.setItem("restocash_user_role", activeRole);
      erpStore.updateUserPermission(
        activeUsername,
        (resolvedPerms || {}) as Partial<UserPermission>,
      );
      erpStore.upsertUser({
        ...existingLocal,
        id: profile.id,
        full_name: profile.full_name || activeUsername,
        username: activeUsername,
        email: profile.email || session.user.email || "",
        phone: profile.phone || "",
        role: activeRole,
        permissions: (resolvedPerms || {}) as Partial<UserPermission>,
        created_at: profile.created_at || new Date().toISOString(),
      } as SystemUser);
      erpStore.setCurrentUser(activeUsername);
      if (
        sessionStorage.getItem(FORCE_PASSWORD_RESET_SESSION_KEY) ||
        doesUserRequireFirstLoginReset({
          username: activeUsername,
          localUser: existingLocal,
          supabaseUser: session.user,
        })
      ) {
        sessionStorage.setItem(
          FORCE_PASSWORD_RESET_SESSION_KEY,
          JSON.stringify({
            id: profile.id,
            username: activeUsername,
            email: profile.email || session.user.email || "",
            fullName: profile.full_name || activeUsername,
            role: activeRole,
            redirect: redirectTo,
          }),
        );
        navigate({ to: "/reset-password" as any, search: { mode: "first-login" } as any });
        return true;
      }
      setCachedSupabaseAuthValidation({
        session,
        activeUser: {
          id: profile.id,
          email: session.user.email || profile.email || activeUsername,
          username: activeUsername,
          full_name: profile.full_name || activeUsername,
          role: activeRole,
          permissions: (resolvedPerms || {}) as Record<string, boolean>,
          permissionsManaged: true,
        },
        profile,
      });
      navigate({ to: redirectTo as any });
      return true;
    };

    if (hosted) {
      const timeoutPromise = new Promise<boolean>((resolve) =>
        window.setTimeout(() => resolve(false), 1500),
      );
      void Promise.race([continueWithHostedSession(), timeoutPromise])
        .then((restored) => {
          if (!restored) {
            // Hosted authentication must always be backed by a live Supabase session.
            // Never let stale localStorage/sessionStorage bypass a deleted or disabled account.
            localStorage.removeItem("restocash_auth_user");
            localStorage.removeItem("restocash_user_role");
            sessionStorage.removeItem("restocash_auth_user");
            sessionStorage.removeItem("restocash_user_role");
            erpStore.setCurrentUser("");
          }
        })
        .catch((cause) => {
          console.warn("Hosted Supabase session restoration failed.", cause);
          localStorage.removeItem("restocash_auth_user");
          localStorage.removeItem("restocash_user_role");
          sessionStorage.removeItem("restocash_auth_user");
          sessionStorage.removeItem("restocash_user_role");
          erpStore.setCurrentUser("");
        });
      return;
    }

    checkStoredLocalSession();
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
      role: "admin",
      password: newPassword,
      permissions,
      created_at: new Date().toISOString(),
    };
    erpStore.upsertUser(firstUser);
    erpStore.updateUserPermission(newUsername, permissions);
    erpStore.setCurrentUser(newUsername);
    localStorage.setItem("remember_me", "true");
    localStorage.setItem("restocash_auth_user", `${newUsername}@restocash.com`);
    localStorage.setItem("restocash_user_role", "admin");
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
        profile.role !== "admin" ||
        profile.permissions?.super_admin_full_access !== true
      ) {
        await supabase.auth.signOut().catch(() => undefined);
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
      setRecoveryError("أدخل البريد الإلكتروني المرتبط بحساب المستخدم.");
      return;
    }

    setRecoveryLoading(true);
    try {
      const { error: recoveryRequestError } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (recoveryRequestError) throw recoveryRequestError;
      setRecoveryNotice(
        "لو كان البريد مرتبطًا بحساب، ستصلك رسالة استعادة. افتح أحدث رسالة على نفس الجهاز أو المتصفح.",
      );
    } catch (cause: any) {
      setRecoveryError(cause?.message || "تعذر إرسال رابط الاستعادة. حاول مرة أخرى.");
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

    const persistRememberedCredentials = () => {
      if (rememberMe) {
        localStorage.setItem("restocash_saved_username", username.trim());
        localStorage.removeItem("restocash_saved_password");
      } else {
        localStorage.removeItem("restocash_saved_username");
        localStorage.removeItem("restocash_saved_password");
      }
    };

    try {
      // 1. Always complete the hosted username/email lookup and Supabase Auth attempt first.
      // Do not abandon a valid sign-in merely because network latency exceeds an arbitrary timeout.
      try {
        const authenticated = await signInHostedUser(normalizedUsername, normalizedPassword);
        if (authenticated && "session" in authenticated && authenticated.session?.user?.id) {
          const { session, profile, email } = authenticated;
          const activeUsername = String(
            profile.username || normalizedUsername.split("@")[0] || "admin",
          )
            .trim()
            .toLowerCase();
          const activeEmail = session.user.email || email;
          localStorage.removeItem("restocash_auth_user");
          sessionStorage.removeItem("restocash_auth_user");
          localStorage.removeItem("restocash_user_role");
          sessionStorage.removeItem("restocash_user_role");
          const activeRole = String(profile.role || "cashier").trim().toLowerCase();
          if (rememberMe) {
            localStorage.setItem("restocash_auth_user", activeEmail);
            localStorage.setItem("restocash_user_role", activeRole);
          }
          sessionStorage.setItem("restocash_auth_user", activeEmail);
          sessionStorage.setItem("restocash_user_role", activeRole);
          persistRememberedCredentials();
          const customAdminPerms =
            hasAnyEnabledPermission(profile.permissions) ? profile.permissions : null;
          const permissions =
            activeRole === "admin" || activeRole === "super_admin" || activeUsername === "admin"
              ? (customAdminPerms
                  ? { ...getDefaultPermissionsForRole("admin"), ...customAdminPerms, super_admin_full_access: true }
                  : getDefaultPermissionsForRole("admin"))
              : hasAnyEnabledPermission(profile.permissions)
                ? profile.permissions
                : getDefaultPermissionsForRole(activeRole);
          const existingLocal = localLoginUsers().find(
            (u) => String(u.username || "").trim().toLowerCase() === activeUsername,
          );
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
            full_name: profile.full_name || activeUsername,
            username: activeUsername,
            email: profile.email || session.user.email || "",
            phone: profile.phone || "",
            role: activeRole,
            must_change_password: mustResetFirstLogin,
            permissions,
            created_at: profile.created_at || new Date().toISOString(),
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
                fullName: profile.full_name || activeUsername,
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
              full_name: profile.full_name || activeUsername,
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
        console.warn("Supabase authentication check did not match:", hostedErr);
      }

      // 2. Authenticate strictly against the Users Page directory (erpStore.getUsers())
      const directoryUsers = localLoginUsers();
      const inputBaseUsername = normalizedUsername.includes("@")
        ? normalizedUsername.split("@")[0]
        : normalizedUsername;
      const foundUser = directoryUsers.find((user) => {
        const storedUsername = String(user.username || "")
          .trim()
          .toLowerCase();
        const storedEmail = String(user.email || "")
          .trim()
          .toLowerCase();
        return (
          storedUsername === normalizedUsername ||
          storedUsername === inputBaseUsername ||
          (Boolean(storedEmail) && storedEmail === normalizedUsername) ||
          `${storedUsername}@restocash.com` === normalizedUsername ||
          `${storedUsername}@restocash.local` === normalizedUsername ||
          `${storedUsername}@juba.com` === normalizedUsername
        );
      });

      const storedPassword = String(foundUser?.password || "");
      const passwordMatches =
        Boolean(foundUser) &&
        Boolean(storedPassword) &&
        (storedPassword === password ||
          normalizeDigits(storedPassword) === normalizedPassword);

      if (foundUser && passwordMatches) {
        const activeUsername = String(foundUser.username).trim().toLowerCase();
        const activeRole = String(foundUser.role || "cashier").trim().toLowerCase();
        const activeEmail =
          foundUser.email ||
          (activeUsername.includes("@")
            ? activeUsername
            : `${activeUsername}@restocash.com`);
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
        persistRememberedCredentials();
        const statePermissions = erpStore.getState().userPermissions;
        const customAdminPerms =
          (hasAnyEnabledPermission(foundUser.permissions) ? foundUser.permissions : null) ||
          (hasAnyEnabledPermission(statePermissions?.[activeUsername])
            ? statePermissions[activeUsername]
            : null);
        const permissions =
          activeRole === "admin" || activeRole === "super_admin" || activeUsername === "admin"
            ? (customAdminPerms
                ? { ...getDefaultPermissionsForRole("admin"), ...customAdminPerms, super_admin_full_access: true }
                : getDefaultPermissionsForRole("admin"))
            : (hasAnyEnabledPermission(foundUser.permissions) ? foundUser.permissions : null) ||
              (hasAnyEnabledPermission(statePermissions?.[activeUsername])
                ? statePermissions[activeUsername]
                : null) ||
              (hasAnyEnabledPermission(statePermissions?.[activeRole])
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
        navigate({ to: finalDestination as any });
        return;
      }

      setError(
        "اسم المستخدم أو كلمة المرور غير صحيحة. تأكد من إدخال البيانات المسجلة في صفحة المستخدمين.",
      );
    } catch (cause) {
      console.error("Login failed", cause);
      setError("تعذر تسجيل الدخول. تحقق من الاتصال والإعدادات ثم حاول مرة أخرى.");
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
              placeholder="admin / admin@restocash.com"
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
                aria-label={showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
                aria-pressed={showPassword}
                title={showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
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
