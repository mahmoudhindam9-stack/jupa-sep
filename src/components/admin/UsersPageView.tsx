// @ts-nocheck
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PhoneWithCountryCodeInput } from "@/components/ui/phone-country-input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { ViewModeToggle, useViewMode } from "@/components/ui/view-mode-toggle";
import { useToast } from "@/hooks/use-toast";
import {
  Pencil,
  Trash2,
  ShieldCheck,
  Lock,
  Unlock,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Calendar,
  RefreshCw,
  Users as UsersIcon,
  Save,
  Undo2,
  RotateCcw,
  KeyRound,
  Copy,
  Mail,
  Plus,
  Layers,
} from "lucide-react";
import { erpStore, UserPermission, SystemUser, type PermissionTier } from "@/shared/services/erpStore";
import { validateRequiredEmployeeEnglishName } from "@/shared/services/chatEmployeeName";
import { authService } from "@/features/auth/services/authService";
import {
  BASE_SYSTEM_ROLE_OPTIONS,
  countEnabledCatalogPermissions,
  normalizeTierPermissions,
  resolveTierForUser,
  sanitizeTierBaseRole,
} from "@/shared/services/permissionTiers";
import {
  DEFAULT_NEW_USER_PASSWORD,
  inspectManagedUserConditions,
  isDefaultTemporaryPassword,
  normalizeManagedUsername,
  userValidationErrorMessage,
  validateManagedUserForm,
} from "@/features/auth/services/managedUserValidation";
import {
  GLOBAL_USERS_SYNC_SHIFT_ID,
  addDeletedUsername,
  getPendingUserError,
  getPendingUserSyncCount,
  hasPendingUserChange,
  pushUsersDirectorySnapshotToSupabase,
  queueUserChange,
  startUserSync,
  syncPendingUserChanges,
  syncUsersDirectoryWithDatabase,
} from "@/features/auth/services/userDirectorySync";
import { syncNowWithCloud } from "@/shared/services/appSync";
import { supabase } from "@/integrations/supabase/client";
import { isHostedDeployment } from "@/shared/services/previewAccess";
import {
  notifyPermissionsUpdated,
  hydratePagePermissions,
  getDefaultPermissionsForRole,
} from "@/shared/services/userAuthorization";
import {
  PERMISSION_CATEGORIES,
  PERMISSION_SECTION_META,
  type PermissionCatalogCategory,
  type PermissionSection,
} from "@/shared/services/permissionsCatalog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const roleLabels: Record<string, string> = {
  super_admin: "المدير العام (Super Admin) - كامل الصلاحيات",
  admin: "مدير النظام / مدير فرع",
  manager: "مشرف / محاسب مالي",
  cashier: "كاشير صالة وتوصيل",
  captain: "كابتن صالة وطاولات",
  kitchen: "شيف / مطبخ وبار",
};

type PermissionCategory = PermissionCatalogCategory;

function profileToSystemUser(profile: any): SystemUser {
  const email = String(profile.email || "")
    .trim()
    .toLowerCase();
  return {
    id: String(profile.id || ""),
    employee_code: profile.employee_code ? String(profile.employee_code).trim() : undefined,
    full_name: profile.full_name || profile.username || "",
    username: String(profile.username || email.split("@")[0] || "")
      .trim()
      .toLowerCase(),
    email,
    phone: profile.phone || "",
    role: profile.role || "cashier",
    permissions: (profile.permissions || {}) as UserPermission,
    created_at: profile.created_at || new Date().toISOString(),
  };
}

function localLoginUsers(): SystemUser[] {
  return erpStore
    .getUsers()
    .filter((user) => typeof user.username === "string" && user.username.trim().length > 0);
}

function isActiveUserRecord(user: SystemUser | null | undefined, activeAuthUser?: string): boolean {
  if (!user) return false;
  const activeValue =
    activeAuthUser !== undefined
      ? activeAuthUser
      : (typeof window !== "undefined" &&
          (localStorage.getItem("restocash_auth_user") ||
            sessionStorage.getItem("restocash_auth_user"))) ||
        "";
  const active = activeValue.trim().toLowerCase();
  const storedUsername = String(user.username || "")
    .trim()
    .toLowerCase();
  const storedEmail = String(user.email || "")
    .trim()
    .toLowerCase();
  if (!active || (!storedUsername && !storedEmail)) return false;
  return (
    (!!storedEmail && active === storedEmail) ||
    (!!storedUsername && active === storedUsername) ||
    (!!storedUsername && active.split("@")[0] === storedUsername.split("@")[0])
  );
}

function isUserOnlineSession(
  user: SystemUser | null | undefined,
  activeAuthUser?: string,
  stateCurrentUser?: string,
): boolean {
  if (!user) return false;
  if (isActiveUserRecord(user, activeAuthUser)) return true;
  if (stateCurrentUser && isActiveUserRecord(user, stateCurrentUser)) return true;
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem("restocash_online_sessions_v1");
      if (raw) {
        const map = JSON.parse(raw) || {};
        const uname = String(user.username || "")
          .trim()
          .toLowerCase();
        const uemail = String(user.email || "")
          .trim()
          .toLowerCase();
        const code = String(user.employee_code || "").trim();
        if ((uname && map[uname]) || (uemail && map[uemail]) || (code && map[`code:${code}`])) {
          return true;
        }
      }
    } catch {
      // ignore
    }
  }
  return false;
}

function hasDetailedAcl(value: Record<string, any> | null | undefined): boolean {
  if (!value) return false;
  return Object.keys(value).some(
    (key) =>
      key.includes("_view") ||
      key.endsWith("_access") ||
      key.startsWith("system_") ||
      key.startsWith("maintenance_") ||
      key.startsWith("mall_") ||
      key === "super_admin_full_access",
  );
}

function samePermissionMap(
  left: Record<string, any> | null | undefined,
  right: Record<string, any> | null | undefined,
): boolean {
  const a = left || {};
  const b = right || {};
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => a[key] === b[key]);
}

function currentActorPermissions(
  state: any,
  authoritativeProfile?: { role?: string; permissions?: Record<string, any> } | null,
): Record<string, boolean> {
  const activeStored = (
    typeof window !== "undefined"
      ? localStorage.getItem("restocash_auth_user") ||
        sessionStorage.getItem("restocash_auth_user") ||
        ""
      : ""
  )
    .trim()
    .toLowerCase();
  const storedRole = (
    typeof window !== "undefined"
      ? localStorage.getItem("restocash_user_role") ||
        sessionStorage.getItem("restocash_user_role") ||
        ""
      : ""
  )
    .trim()
    .toLowerCase();
  const username = String(state?.currentUser || activeStored.split("@")[0] || "")
    .trim()
    .toLowerCase();

  const record = (state?.users || []).find((user: any) => {
    const candidateUsername = String(user.username || "")
      .trim()
      .toLowerCase();
    const candidateEmail = String(user.email || "")
      .trim()
      .toLowerCase();
    return candidateUsername === username || (!!activeStored && candidateEmail === activeStored);
  });

  const actorRole = String(authoritativeProfile?.role || record?.role || storedRole || "cashier")
    .trim()
    .toLowerCase();

  const isAdminActor =
    actorRole === "admin" ||
    actorRole === "super_admin" ||
    username === "admin" ||
    activeStored === "admin" ||
    activeStored.startsWith("admin@") ||
    storedRole === "admin" ||
    storedRole === "super_admin";

  const effectivePerms =
    (authoritativeProfile?.permissions && Object.keys(authoritativeProfile.permissions).length > 0
      ? authoritativeProfile.permissions
      : record?.permissions && Object.keys(record.permissions).length > 0
        ? record.permissions
        : state?.userPermissions?.[username]) || {};

  if (isAdminActor) {
    return {
      ...defaultPermissionsForRole("admin"),
      ...effectivePerms,
      super_admin_full_access: true,
      users_roles: true,
      system_manage_users: true,
    } as Record<string, boolean>;
  }

  if (effectivePerms && Object.keys(effectivePerms).length > 0) {
    return effectivePerms as Record<string, boolean>;
  }

  return defaultPermissionsForRole(actorRole) as unknown as Record<string, boolean>;
}

function canGrantElevatedPermissions(
  state: any,
  authoritativeProfile?: { role?: string; permissions?: Record<string, any> } | null,
): boolean {
  return currentActorPermissions(state, authoritativeProfile).super_admin_full_access === true;
}

function limitPermissionsToActor(
  proposed: Record<string, any>,
  actorPermissions: Record<string, any>,
): Record<string, boolean> {
  if (actorPermissions.super_admin_full_access === true) return proposed as Record<string, boolean>;
  return Object.fromEntries(
    Object.entries(proposed).map(([key, value]) => [
      key,
      value === true && actorPermissions[key] === true,
    ]),
  );
}

function assertNoPrivilegeEscalation(
  proposed: Record<string, any>,
  role: string,
  actorPermissions: Record<string, any>,
): void {
  if (actorPermissions.super_admin_full_access === true) return;

  if (role === "admin" || role === "super_admin") {
    throw new Error("لا يمكن إلا للمدير العام منح دور المدير أو المدير العام.");
  }

  for (const [key, value] of Object.entries(proposed)) {
    if (value === true && actorPermissions[key] !== true) {
      throw new Error(`لا يمكنك منح صلاحية لا يمتلكها حسابك: ${key}`);
    }
  }
}

function defaultPermissionsForRole(role: string): UserPermission {
  const permissions: Record<string, boolean> = {};
  PERMISSION_CATEGORIES.forEach((category) => {
    category.permissions.forEach((permission) => {
      permissions[permission.key] = false;
    });
  });
  const roleDefaults = getDefaultPermissionsForRole(role);
  for (const [k, v] of Object.entries(roleDefaults)) {
    permissions[k] = !!v;
  }
  if (role === "admin" || role === "super_admin") {
    permissions.super_admin_full_access = true;
  }
  return permissions as UserPermission;
}

export function UsersPage({ mode = "users" }: { mode?: "users" | "permissions" } = {}) {
  const isStandalonePermissionsMode = mode === "permissions";
  const { toast } = useToast();
  const [erpState, setErpState] = useState(erpStore.getState());
  const [localUsers, setLocalUsers] = useState<SystemUser[]>(() => localLoginUsers());
  const [permissionTiers, setPermissionTiers] = useState<PermissionTier[]>(() =>
    erpStore.getPermissionTiers(),
  );
  const [activeAuthUser, setActiveAuthUser] = useState("");
  const [actorProfile, setActorProfile] = useState<any>(null);
  const [isCloudSyncActive, setIsCloudSyncActive] = useState<boolean>(false);
  const [userDirectoryStatus, setUserDirectoryStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [userDirectoryError, setUserDirectoryError] = useState("");

  useEffect(() => {
    if (typeof window !== "undefined") {
      const active =
        localStorage.getItem("restocash_auth_user") ||
        sessionStorage.getItem("restocash_auth_user") ||
        "";
      setActiveAuthUser(active);
      setLocalUsers(localLoginUsers());
      setPermissionTiers(erpStore.getPermissionTiers());
    }
  }, []);

  // Delete User State
  const [isConfirmDeleteOpen, setIsConfirmDeleteOpen] = useState(false);
  const [userToDelete, setUserToDelete] = useState<string | null>(null);

  // Form State (New users automatically receive default password admin@123456)
  const defaultNewUserTier = useMemo(() => {
    return (
      permissionTiers.find((t) => t.id === "cashier") ||
      permissionTiers.find((t) => t.baseRole === "cashier") ||
      permissionTiers[0]
    );
  }, [permissionTiers]);

  const [form, setForm] = useState(() => ({
    employee_code: erpStore.getNextEmployeeCode(),
    full_name: "",
    full_name_en: "",
    username: "",
    email: "",
    phone: "",
    password: DEFAULT_NEW_USER_PASSWORD,
    confirmPassword: DEFAULT_NEW_USER_PASSWORD,
    role: "cashier",
    permission_tier_id: "cashier",
  }));
  const [editing, setEditing] = useState<SystemUser | null>(null);
  const [isConfirmUpsertOpen, setIsConfirmUpsertOpen] = useState(false);
  const [sendingResetForUserId, setSendingResetForUserId] = useState<string | null>(null);
  const [copiedSupabaseResetUrl, setCopiedSupabaseResetUrl] = useState(false);

  // Permissions Studio State (Tier Mode in Permissions Page + Per-User override from Users Directory)
  const [selectedTier, setSelectedTier] = useState<PermissionTier | null>(null);
  const [tierPickerSearch, setTierPickerSearch] = useState<string>("");
  const [pendingSwitchTier, setPendingSwitchTier] = useState<PermissionTier | null>(null);
  const [isTierModalOpen, setIsTierModalOpen] = useState(false);
  const [editingTierMeta, setEditingTierMeta] = useState<PermissionTier | null>(null);
  const [tierForm, setTierForm] = useState({
    nameAr: "",
    nameEn: "",
    descriptionAr: "",
    baseRole: "cashier" as string,
    copyFromTierId: "cashier" as string,
  });
  const [isConfirmDeleteTierOpen, setIsConfirmDeleteTierOpen] = useState(false);
  const [tierToDelete, setTierToDelete] = useState<PermissionTier | null>(null);

  const [permissionsUser, setPermissionsUser] = useState<SystemUser | null>(null);
  const [editedPermissions, setEditedPermissions] = useState<UserPermission | null>(null);
  const [savedPermissionsSnapshot, setSavedPermissionsSnapshot] = useState<Record<string, boolean> | null>(null);
  const [isConfirmSavePermsOpen, setIsConfirmSavePermsOpen] = useState(false);
  const [isConfirmDiscardPermsOpen, setIsConfirmDiscardPermsOpen] = useState(false);
  const [pendingSwitchUser, setPendingSwitchUser] = useState<SystemUser | null>(null);
  const [pendingExitToList, setPendingExitToList] = useState(false);

  const changedPermissionsCount = useMemo(() => {
    if (!editedPermissions || !savedPermissionsSnapshot) return 0;
    const allKeys = new Set<string>([
      ...Object.keys(savedPermissionsSnapshot),
      ...Object.keys(editedPermissions),
    ]);
    let diff = 0;
    allKeys.forEach((key) => {
      if (Boolean((editedPermissions as any)[key]) !== Boolean(savedPermissionsSnapshot[key])) {
        diff += 1;
      }
    });
    return diff;
  }, [editedPermissions, savedPermissionsSnapshot]);

  const hasUnsavedPermChanges = changedPermissionsCount > 0;

  // Fiscal Period & Fiscal Year Lock Confirmations State
  const [isConfirmPeriodLockOpen, setIsConfirmPeriodLockOpen] = useState(false);
  const [isConfirmFiscalYearOpen, setIsConfirmFiscalYearOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleConfirmPeriodLock = () => {
    const nextLock = !erpState.isAccountingPeriodLocked;
    setIsRefreshing(true);
    erpStore.setPeriodLock(nextLock);
    setErpState(erpStore.getState());
    setIsConfirmPeriodLockOpen(false);

    toast({
      title: nextLock ? "تم قفل قيود السنوات السابقة 🔒" : "تم فتح قيود السنوات السابقة للتعديل 🔓",
      description: nextLock
        ? "تم قفل الفترة بنجاح: لا يمكن الآن تعديل أو حذف أي قيود سابقة. جاري تحديث الصفحة..."
        : "تم فتح الفترة بنجاح: يمكنك الآن تعديل وحذف قيود السنوات السابقة بحرية. جاري تحديث الصفحة...",
    });

    setTimeout(() => {
      window.location.reload();
    }, 500);
  };

  const handleConfirmFiscalYear = () => {
    const nextStatus = erpState.fiscalYearStatus === "open" ? "closed" : "open";
    setIsRefreshing(true);
    erpStore.setFiscalYearStatus(nextStatus);
    setErpState(erpStore.getState());
    setIsConfirmFiscalYearOpen(false);

    toast({
      title:
        nextStatus === "closed" ? "تم إغلاق السنة المالية 2026 🔴" : "تم فتح السنة المالية 2026 🟢",
      description:
        nextStatus === "closed"
          ? "السنة المالية 2026 أصبحت مغلقة ومرحلة الأرصدة. جاري تحديث الصفحة..."
          : "السنة المالية 2026 أصبحت مفتوحة وقابلة لتسجيل وتعديل القيود. جاري تحديث الصفحة...",
    });

    setTimeout(() => {
      window.location.reload();
    }, 500);
  };

  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);
  const [isSyncingDirectory, setIsSyncingDirectory] = useState<boolean>(false);

  const hasPasswordInputInForm = Boolean(form.password.trim() || form.confirmPassword.trim());
  const effectiveFormEmail =
    form.email.trim() ||
    (editing?.email
      ? editing.email
      : form.username.trim()
        ? `${normalizeManagedUsername(form.username)}@restocash.com`
        : "");

  const formInspection = inspectManagedUserConditions({
    fullName: form.full_name,
    username: form.username,
    email: effectiveFormEmail,
    phone: form.phone,
    password: form.password,
    passwordConfirmation: form.confirmPassword,
    role: form.role,
    hosted: true,
    requireEmail: true,
    requirePassword: !editing || hasPasswordInputInForm,
    requirePasswordConfirmation: !editing || hasPasswordInputInForm,
    existingUsers: localUsers,
    editingUserId: editing?.id || null,
  });

  const pruneDuplicateAdminAccounts = async (
    usersList: SystemUser[],
    currentAuthUserId?: string,
  ): Promise<SystemUser[]> => {
    // Only deduplicate if there are multiple records with the exact username "admin"
    const defaultAdmins = usersList.filter(
      (u) => String(u.username || "").trim().toLowerCase() === "admin",
    );
    if (defaultAdmins.length <= 1) return usersList;

    const keptAdmin =
      defaultAdmins.find((u) => currentAuthUserId && u.id === currentAuthUserId) ||
      defaultAdmins.find((u) => !String(u.id || "").startsWith("u-")) ||
      defaultAdmins[0];

    const duplicateAdmins = defaultAdmins.filter((u) => u.id !== keptAdmin.id);
    for (const dup of duplicateAdmins) {
      erpStore.deleteUser(dup.id);
    }

    return usersList.filter(
      (u) =>
        String(u.username || "").trim().toLowerCase() !== "admin" ||
        u.id === keptAdmin.id,
    );
  };

  const handleManualCloudSync = async () => {
    setIsSyncingDirectory(true);
    try {
      const summary = await syncPendingUserChanges();
      const result = await syncUsersDirectoryWithDatabase();
      await syncNowWithCloud({ manual: true });
      if (result.authUser?.id) {
        const actor = await authService.getProfile(result.authUser.id).catch(() => null);
        if (actor?.id) setActorProfile(actor);
      }
      setIsCloudSyncActive(true);
      setLocalUsers(localLoginUsers());
      setPermissionTiers(erpStore.getPermissionTiers());
      setErpState({ ...erpStore.getState() });
      setPendingSyncCount(getPendingUserSyncCount());
      notifyPermissionsUpdated();
      toast({
        title: "تمت مزامنة المستخدمين وطبقات الصلاحيات ✓",
        description:
          summary.syncedCount > 0
            ? `تمت مزامنة ${summary.syncedCount} حساب/تعديل مع قاعدة البيانات بنجاح.`
            : `جميع المستخدمين (${localLoginUsers().length}) وطبقات الصلاحيات (${erpStore.getPermissionTiers().length}) متطابقون مع قاعدة البيانات.`,
      });
    } catch (err: any) {
      toast({
        title: "تنبيه المزامنة",
        description: userValidationErrorMessage(err),
        variant: "destructive",
      });
    } finally {
      setIsSyncingDirectory(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    let hasLoadedDirectory = false;

    const stopSyncWorker = startUserSync();

    const syncLocalState = () => {
      if (!mounted) return;
      setErpState({ ...erpStore.getState() });
      setLocalUsers(localLoginUsers());
      setPermissionTiers(erpStore.getPermissionTiers());
      setPendingSyncCount(getPendingUserSyncCount());
    };

    const unsubscribe = erpStore.subscribe(syncLocalState);
    if (typeof window !== "undefined") {
      window.addEventListener("restocash-user-sync-updated", syncLocalState);
      window.addEventListener("erp-state-updated", syncLocalState);
    }

    const loadUsersDirectory = async () => {
      if (!hasLoadedDirectory) setUserDirectoryStatus("loading");
      setUserDirectoryError("");
      try {
        const result = await syncUsersDirectoryWithDatabase();
        if (!mounted) return;

        if (result.authUser?.id) {
          const actor = await authService.getProfile(result.authUser.id).catch(() => null);
          if (mounted && actor?.id) {
            setActorProfile(actor);
          }
        }

        const cleanedUsers = await pruneDuplicateAdminAccounts(
          localLoginUsers(),
          result.authUser?.id,
        );
        if (!mounted) return;

        if (cleanedUsers.length !== localLoginUsers().length) {
          erpStore.replaceManagedUsers(cleanedUsers);
        }

        setIsCloudSyncActive(result.connected);
        setLocalUsers(localLoginUsers());
        setPermissionTiers(erpStore.getPermissionTiers());
        setErpState(erpStore.getState());
        setPendingSyncCount(getPendingUserSyncCount());
        setUserDirectoryStatus("ready");
        setUserDirectoryError("");
        hasLoadedDirectory = true;
        notifyPermissionsUpdated();
      } catch (err: any) {
        if (!mounted) return;
        const fallbackUsers = localLoginUsers();
        if (fallbackUsers.length > 0) {
          setIsCloudSyncActive(false);
          setLocalUsers(fallbackUsers);
          setPendingSyncCount(getPendingUserSyncCount());
          setUserDirectoryStatus("ready");
          setUserDirectoryError("");
          hasLoadedDirectory = true;
          return;
        }
        const rawMessage = String(err?.message || "");
        const message = rawMessage.toLowerCase().includes("auth session missing")
          ? "انتهت جلسة الدخول السحابية؛ يرجى تسجيل الدخول مرة أخرى."
          : rawMessage || "تعذر تحميل دليل المستخدمين من Supabase.";
        setUserDirectoryError(message);
        setUserDirectoryStatus("error");
        console.error("Users directory load failed:", err);
      }
    };

    void loadUsersDirectory();

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadUsersDirectory();
      }
    }, 15000);

    const channel = supabase
      .channel("managed-users-directory")
      .on("postgres_changes", { event: "*", schema: "public", table: "profiles" }, () => {
        void loadUsersDirectory();
      })
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "shift_audit_logs",
          filter: `shift_id=eq.${GLOBAL_USERS_SYNC_SHIFT_ID}`,
        },
        () => {
          void loadUsersDirectory();
        },
      )
      .subscribe();

    return () => {
      mounted = false;
      window.clearInterval(intervalId);
      unsubscribe();
      stopSyncWorker();
      if (typeof window !== "undefined") {
        window.removeEventListener("restocash-user-sync-updated", syncLocalState);
        window.removeEventListener("erp-state-updated", syncLocalState);
      }
      if (channel) void supabase.removeChannel(channel);
    };
  }, []);

  const upsert = async () => {
    const actorPermissions = currentActorPermissions(erpState, actorProfile);

    if (userDirectoryStatus !== "ready") {
      toast({
        title: "دليل المستخدمين غير جاهز",
        description: userDirectoryError || "انتظر تحميل بيانات المستخدمين ثم أعد المحاولة.",
        variant: "destructive",
      });
      return;
    }

    const selectedFormTier =
      permissionTiers.find((t) => t.id === form.permission_tier_id) || undefined;
    const effectiveRole = sanitizeTierBaseRole(selectedFormTier?.baseRole || form.role);

    if (
      !canGrantElevatedPermissions(erpState, actorProfile) &&
      (effectiveRole === "admin" ||
        effectiveRole === "super_admin" ||
        selectedFormTier?.id === "super_admin")
    ) {
      toast({
        title: "لا يمكن منح طبقة مدير عام",
        description: "لا يمكن إلا للمدير الأعلى إنشاء حساب مدير أو منحه طبقة الصلاحيات الكاملة.",
        variant: "destructive",
      });
      return;
    }

    try {
      const trimmedFullNameEn = String(form.full_name_en || "").trim();
      if (!editing) {
        const enCheck = validateRequiredEmployeeEnglishName(trimmedFullNameEn);
        if (!enCheck.valid) {
          toast({
            title: "الاسم بالإنجليزي إجباري",
            description: enCheck.errorAr || "يرجى إدخال الاسم بالإنجليزي.",
            variant: "destructive",
          });
          return;
        }
      } else if (trimmedFullNameEn) {
        const enCheck = validateRequiredEmployeeEnglishName(trimmedFullNameEn);
        if (!enCheck.valid) {
          toast({
            title: "تنسيق الاسم بالإنجليزي غير صحيح",
            description: enCheck.errorAr,
            variant: "destructive",
          });
          return;
        }
      }

      const hasPasswordInput = Boolean(form.password.trim() || form.confirmPassword.trim());
      const validatedForm = validateManagedUserForm({
        fullName: form.full_name,
        username: form.username,
        email: effectiveFormEmail,
        phone: form.phone,
        password: form.password,
        passwordConfirmation: form.confirmPassword,
        role: effectiveRole,
        hosted: true,
        requireEmail: true,
        requirePassword: !editing || hasPasswordInput,
        requirePasswordConfirmation: !editing || hasPasswordInput,
        existingUsers: localUsers,
        editingUserId: editing?.id || null,
      });

      const requestedCode =
        String(form.employee_code || "").trim() || erpStore.getNextEmployeeCode();
      const duplicateCodeUser = localUsers.find(
        (u) =>
          u.id !== (editing?.id || "") &&
          String(u.employee_code || "").trim() === requestedCode &&
          u.full_name.trim() !== validatedForm.fullName.trim(),
      );
      if (duplicateCodeUser) {
        toast({
          title: "الرقم الوظيفي مستخدم بالفعل",
          description: `الرقم الوظيفي (#${requestedCode}) مسجل للمستخدم (${duplicateCodeUser.full_name}). يرجى اختيار رقم وظيفي فريد.`,
          variant: "destructive",
        });
        return;
      }

      if (editing) {
        const tierChanged =
          Boolean(selectedFormTier) &&
          selectedFormTier?.id !== editing.permission_tier_id;
        const roleChanged = validatedForm.role !== editing.role;

        let resolvedEditPermissions: UserPermission;
        if (selectedFormTier && (tierChanged || roleChanged)) {
          resolvedEditPermissions = limitPermissionsToActor(
            normalizeTierPermissions(
              selectedFormTier.permissions,
              validatedForm.role,
              selectedFormTier.id,
            ),
            actorPermissions,
          ) as UserPermission;
        } else {
          resolvedEditPermissions =
            editing.permissions ||
            erpState.userPermissions[editing.username] ||
            (selectedFormTier
              ? normalizeTierPermissions(
                  selectedFormTier.permissions,
                  validatedForm.role,
                  selectedFormTier.id,
                )
              : defaultPermissionsForRole(validatedForm.role));
        }

        // Always protect root/admin account from losing login/HR access during user update
        const editUname = String(validatedForm.username || "").trim().toLowerCase();
        if (editUname === "admin") {
          resolvedEditPermissions = {
            ...resolvedEditPermissions,
            super_admin_full_access: true,
            users_roles: true,
            system_manage_users: true,
            page_hr: true,
            page_hr_permissions: true,
          };
        }

        assertNoPrivilegeEscalation(
          resolvedEditPermissions as any,
          validatedForm.role,
          actorPermissions,
        );

        // 1. Save locally first (Local-First) while preserving password unless explicitly updated
        const updatedMustChangePassword = hasPasswordInput
          ? isDefaultTemporaryPassword(validatedForm.password)
          : editing.must_change_password;

        const updatedLocalUser: SystemUser = {
          ...editing,
          employee_code: requestedCode,
          full_name: validatedForm.fullName,
          ...(trimmedFullNameEn ? { full_name_en: trimmedFullNameEn } : {}),
          username: validatedForm.username,
          email: validatedForm.email || editing.email || `${validatedForm.username}@restocash.com`,
          phone: validatedForm.phone,
          role: editUname === "admin" ? "super_admin" : (validatedForm.role as any),
          permission_tier_id: selectedFormTier?.id || editing.permission_tier_id,
          permissions: resolvedEditPermissions,
          must_change_password: updatedMustChangePassword,
          updated_at: new Date().toISOString(),
          ...(hasPasswordInput ? { password: validatedForm.password } : {}),
        };

        if (hasPasswordInput && typeof window !== "undefined") {
          if (updatedMustChangePassword) {
            localStorage.removeItem(`restocash_pwd_changed_${updatedLocalUser.username}`);
          } else {
            localStorage.setItem(`restocash_pwd_changed_${updatedLocalUser.username}`, "1");
          }
        }

        erpStore.upsertUser(updatedLocalUser);
        erpStore.updateUserPermission(updatedLocalUser.username, resolvedEditPermissions);

        // Sync updated Arabic/English name with linked HR employee record
        const existingEmps = erpStore.getState().employees || [];
        const matchedEditEmp = existingEmps.find(
          (emp) =>
            String(emp.linked_user_id || "").trim() === String(editing.id || "").trim() ||
            String(emp.employee_code || "").trim() === requestedCode ||
            (editing.employee_code &&
              String(emp.employee_code || "").trim() === String(editing.employee_code).trim()) ||
            emp.name.trim().toLowerCase() === String(editing.full_name || "").trim().toLowerCase(),
        );
        if (matchedEditEmp) {
          try {
            erpStore.updateEmployee(matchedEditEmp.id, {
              employee_code: requestedCode,
              name: validatedForm.fullName,
              ...(trimmedFullNameEn ? { name_en: trimmedFullNameEn } : {}),
              phone: validatedForm.phone || matchedEditEmp.phone,
              email: updatedLocalUser.email,
            });
          } catch {
            // ignore if employee code collision
          }
        }

        setLocalUsers(localLoginUsers());
        setErpState(erpStore.getState());
        notifyPermissionsUpdated();

        // 2. Synchronize with Supabase Database
        const syncResult = await queueUserChange({
          kind: "upsert",
          userId: updatedLocalUser.id,
          username: updatedLocalUser.username,
          password: hasPasswordInput ? validatedForm.password : undefined,
          profile: {
            id: updatedLocalUser.id,
            employee_code: requestedCode,
            username: updatedLocalUser.username,
            email: updatedLocalUser.email,
            full_name: updatedLocalUser.full_name,
            phone: updatedLocalUser.phone,
            role: updatedLocalUser.role,
            permissions: resolvedEditPermissions,
          },
        });

        setLocalUsers(localLoginUsers());
        setErpState(erpStore.getState());
        setPendingSyncCount(getPendingUserSyncCount());
        notifyPermissionsUpdated();

        setEditing(null);
        setForm({
          employee_code: erpStore.getNextEmployeeCode(),
          full_name: "",
          full_name_en: "",
          username: "",
          email: "",
          phone: "",
          password: DEFAULT_NEW_USER_PASSWORD,
          confirmPassword: DEFAULT_NEW_USER_PASSWORD,
          role: defaultNewUserTier?.baseRole || "cashier",
          permission_tier_id: defaultNewUserTier?.id || "cashier",
        });
        setIsConfirmUpsertOpen(false);
        setUserSubView("list");
        toast({
          title: syncResult.synced
            ? "تم حفظ التعديلات محلياً ومزامنتها مع قاعدة البيانات ✓"
            : "تم حفظ التعديلات محلياً وجارٍ المزامنة مع قاعدة البيانات",
          description: syncResult.synced
            ? `تم تحديث حساب (${updatedLocalUser.username}) وطبقة صلاحياته (${selectedFormTier?.nameAr || updatedLocalUser.role}) بنجاح.`
            : `تم حفظ حساب (${updatedLocalUser.username}) محلياً وسيتم إكمال المزامنة السحابية تلقائياً.`,
        });
        return;
      }

      const rawTierPermissions = selectedFormTier
        ? normalizeTierPermissions(
            selectedFormTier.permissions,
            validatedForm.role,
            selectedFormTier.id,
          )
        : defaultPermissionsForRole(validatedForm.role);

      const permissions = limitPermissionsToActor(rawTierPermissions, actorPermissions);
      assertNoPrivilegeEscalation(permissions as any, validatedForm.role, actorPermissions);

      const emailToUse = validatedForm.email || `${validatedForm.username}@restocash.com`;

      // 1. Save new user locally first; require first-login reset only if using default temporary password
      const initialPassword = validatedForm.password || DEFAULT_NEW_USER_PASSWORD;
      const requiresFirstLoginReset = isDefaultTemporaryPassword(initialPassword);
      const localUser: SystemUser = {
        id: `u-${Date.now()}`,
        employee_code: requestedCode,
        full_name: validatedForm.fullName,
        ...(trimmedFullNameEn ? { full_name_en: trimmedFullNameEn } : {}),
        username: validatedForm.username,
        email: emailToUse,
        phone: validatedForm.phone,
        role: validatedForm.role as any,
        permission_tier_id: selectedFormTier?.id || validatedForm.role,
        password: initialPassword,
        must_change_password: requiresFirstLoginReset,
        permissions,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      if (typeof window !== "undefined") {
        if (requiresFirstLoginReset) {
          localStorage.removeItem(`restocash_pwd_changed_${localUser.username}`);
        } else {
          localStorage.setItem(`restocash_pwd_changed_${localUser.username}`, "1");
        }
      }

      erpStore.upsertUser(localUser);
      erpStore.updateUserPermission(localUser.username, permissions);

      // Ensure a linked HR employee record exists or is updated so HR, Users Table, and Chat stay synced
      const currentEmployees = erpStore.getState().employees || [];
      const matchedEmp = currentEmployees.find(
        (emp) =>
          String(emp.employee_code || "").trim() === requestedCode ||
          emp.name.trim().toLowerCase() === validatedForm.fullName.trim().toLowerCase(),
      );
      if (matchedEmp) {
        try {
          erpStore.updateEmployee(matchedEmp.id, {
            employee_code: requestedCode,
            name: validatedForm.fullName,
            ...(trimmedFullNameEn ? { name_en: trimmedFullNameEn } : {}),
            phone: validatedForm.phone || matchedEmp.phone,
            email: emailToUse,
          });
        } catch {
          // ignore if code collision
        }
      } else {
        const roleJobTitleMap: Record<string, { title: string; dept: string }> = {
          super_admin: { title: "المدير العام", dept: "الإدارة" },
          admin: { title: "مدير النظام / فرع", dept: "الإدارة" },
          manager: { title: "مشرف / محاسب مالي", dept: "الإدارة" },
          cashier: { title: "كاشير", dept: "الصالة والتوصيل" },
          captain: { title: "كابتن صالة", dept: "الصالة والتوصيل" },
          kitchen: { title: "شيف مطبخ", dept: "المطبخ" },
        };
        const mappedJob = selectedFormTier
          ? { title: selectedFormTier.nameAr, dept: roleJobTitleMap[validatedForm.role]?.dept || "الإدارة" }
          : roleJobTitleMap[validatedForm.role] || {
              title: "موظف",
              dept: "الصالة والتوصيل",
            };
        try {
          erpStore.addEmployee({
            employee_code: requestedCode,
            name: validatedForm.fullName,
            ...(trimmedFullNameEn ? { name_en: trimmedFullNameEn } : {}),
            job_title: mappedJob.title,
            department: mappedJob.dept,
            phone: validatedForm.phone || "-",
            email: emailToUse,
            hire_date: new Date().toISOString().split("T")[0],
            salary: 0,
            currency: "EGP",
            status: "active",
          });
        } catch {
          // ignore if employee already exists
        }
      }

      setLocalUsers(localLoginUsers());
      setErpState(erpStore.getState());
      notifyPermissionsUpdated();

      // 2. Synchronize with Supabase Database
      const syncResult = await queueUserChange({
        kind: "create",
        localUserId: localUser.id,
        username: localUser.username,
        email: emailToUse,
        password: initialPassword,
        profile: {
          employee_code: requestedCode,
          username: localUser.username,
          email: emailToUse,
          full_name: localUser.full_name,
          phone: localUser.phone,
          role: localUser.role,
          permissions,
        },
      });

      setLocalUsers(localLoginUsers());
      setErpState(erpStore.getState());
      setPendingSyncCount(getPendingUserSyncCount());
      notifyPermissionsUpdated();

      setForm({
        employee_code: erpStore.getNextEmployeeCode(),
        full_name: "",
        full_name_en: "",
        username: "",
        email: "",
        phone: "",
        password: DEFAULT_NEW_USER_PASSWORD,
        confirmPassword: DEFAULT_NEW_USER_PASSWORD,
        role: defaultNewUserTier?.baseRole || "cashier",
        permission_tier_id: defaultNewUserTier?.id || "cashier",
      });
      setIsConfirmUpsertOpen(false);
      setUserSubView("list");
      toast({
        title: syncResult.synced
          ? "تم حفظ المستخدم الجديد وتفعيل طبقة صلاحياته ✓"
          : "تم حفظ المستخدم الجديد وتفعيل طبقة صلاحياته محلياً ✓",
        description: `تم إنشاء (${validatedForm.username}) وإسناد طبقة "${selectedFormTier?.nameAr || validatedForm.role}" كاملةً تلقائياً دون الحاجة لفتح صفحة الصلاحيات.`,
      });
    } catch (error: any) {
      toast({
        title: editing ? "تعذر تحديث المستخدم" : "تعذر إنشاء المستخدم",
        description: userValidationErrorMessage(error),
        variant: "destructive",
      });
    }
  };

  const deleteUser = async () => {
    if (!userToDelete) return;
    const target = localUsers.find((user) => user.id === userToDelete);

    if (isActiveUserRecord(target, activeAuthUser)) {
      toast({
        title: "لا يمكن حذف الحساب المستخدم حاليًا",
        description: "سجّل الدخول بحساب آخر لديه صلاحية إدارة المستخدمين أولًا.",
        variant: "destructive",
      });
      setUserToDelete(null);
      setIsConfirmDeleteOpen(false);
      return;
    }

    try {
      // 1. Delete locally first
      if (target?.username) {
        addDeletedUsername(target.username);
      }
      erpStore.deleteUser(userToDelete);
      setLocalUsers(localLoginUsers());
      setErpState({ ...erpStore.getState() });
      notifyPermissionsUpdated();

      // 2. Sync deletion with database & Realtime
      if (target) {
        await queueUserChange({
          kind: "delete",
          userId: target.id,
          username: target.username,
        });
      }
      void syncNowWithCloud();
      setLocalUsers(localLoginUsers());
      setPendingSyncCount(getPendingUserSyncCount());

      toast({
        title: "تم حذف المستخدم ومزامنة الحذف",
        description: "تم حذف الحساب والصلاحيات من النظام ومزامنة التغيير مع قاعدة البيانات.",
      });
    } catch (error: any) {
      toast({
        title: "تعذر حذف المستخدم",
        description: userValidationErrorMessage(error),
        variant: "destructive",
      });
    } finally {
      setUserToDelete(null);
      setIsConfirmDeleteOpen(false);
    }
  };

  const [userSubView, setUserSubView] = useState<"list" | "create" | "edit" | "permissions">(
    isStandalonePermissionsMode ? "permissions" : "list",
  );
  const [permStudioMode, setPermStudioMode] = useState<"live" | "cards">(
    isStandalonePermissionsMode ? "cards" : "live",
  );
  const [permStudioUrl, setPermStudioUrl] = useState<string>("/admin?__perm_studio=1");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [permSearch, setPermSearch] = useState<string>("");
  const [userPickerSearch, setUserPickerSearch] = useState<string>("");

  const startCreateNewUser = () => {
    setEditing(null);
    const defaultTier = defaultNewUserTier;
    setForm({
      employee_code: erpStore.getNextEmployeeCode(),
      full_name: "",
      full_name_en: "",
      username: "",
      email: "",
      phone: "",
      password: DEFAULT_NEW_USER_PASSWORD,
      confirmPassword: DEFAULT_NEW_USER_PASSWORD,
      role: defaultTier?.baseRole || "cashier",
      permission_tier_id: defaultTier?.id || "cashier",
    });
    setUserSubView("create");
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSendSupabaseResetEmail = async (user: SystemUser) => {
    const email = String(user.email || "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      toast({
        title: "لا يوجد بريد إلكتروني صالح",
        description: "يرجى التأكد من تسجيل بريد إلكتروني صالح للمستخدم أولاً.",
        variant: "destructive",
      });
      return;
    }
    setSendingResetForUserId(user.id);
    try {
      const redirectUrl = await authService.sendSupabasePasswordResetEmail(email);
      toast({
        title: "تم إرسال رابط استعادة كلمة المرور عبر Supabase ✓",
        description: `تم إرسال رابط الريسيت إلى (${email})، وعند الضغط عليه سيفتح صفحة (${redirectUrl}).`,
      });
    } catch (err: any) {
      toast({
        title: "تعذر إرسال رابط الاستعادة",
        description: userValidationErrorMessage(err),
        variant: "destructive",
      });
    } finally {
      setSendingResetForUserId(null);
    }
  };

  const handleCopySupabaseResetRedirectUrl = async () => {
    if (typeof window === "undefined") return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/reset-password`);
      setCopiedSupabaseResetUrl(true);
      window.setTimeout(() => setCopiedSupabaseResetUrl(false), 2500);
      toast({
        title: "تم نسخ رابط صفحة الريسيت ✓",
        description: `${window.location.origin}/reset-password — يمكنك إضافته في Supabase Redirect URLs.`,
      });
    } catch {
      // ignore
    }
  };

  const startEdit = (p: SystemUser) => {
    setEditing(p);
    const resolvedTier = resolveTierForUser(p, permissionTiers);
    const matchedHrEmp = (erpState.employees || []).find(
      (emp) =>
        (p.employee_code &&
          String(emp.employee_code || "").trim() === String(p.employee_code).trim()) ||
        (p.full_name &&
          emp.name.trim().toLowerCase() === String(p.full_name).trim().toLowerCase()),
    );
    setForm({
      employee_code: p.employee_code || erpStore.getNextEmployeeCode(),
      full_name: p.full_name ?? "",
      full_name_en: p.full_name_en || matchedHrEmp?.name_en || "",
      username: p.username ?? "",
      email: p.email || (p.username ? `${p.username}@restocash.com` : ""),
      phone: p.phone ?? "",
      password: "",
      confirmPassword: "",
      role: resolvedTier?.baseRole || p.role,
      permission_tier_id: resolvedTier?.id || "",
    });
    setUserSubView("edit");
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const buildExplicitPermissionsMap = (rawCurrent: Record<string, any>): Record<string, boolean> => {
    const hydrated = hydratePagePermissions(rawCurrent as any);
    const explicitPermissions: Record<string, boolean> = {};
    PERMISSION_CATEGORIES.forEach((cat) => {
      cat.permissions.forEach((p) => {
        explicitPermissions[p.key] = !!hydrated[p.key];
      });
    });
    if (rawCurrent && typeof rawCurrent === "object") {
      Object.entries(rawCurrent).forEach(([k, v]) => {
        if (k.startsWith("ui_item:") && typeof v === "boolean") {
          explicitPermissions[k] = v;
        }
      });
    }
    return explicitPermissions;
  };

  const openPermissionsForTier = (tier: PermissionTier) => {
    setPermissionsUser(null);
    setSelectedTier(tier);
    const normalized = normalizeTierPermissions(tier.permissions, tier.baseRole, tier.id);
    const explicitPermissions = buildExplicitPermissionsMap(normalized as any);
    setEditedPermissions(explicitPermissions as UserPermission);
    setSavedPermissionsSnapshot({ ...explicitPermissions });
    setPendingSwitchUser(null);
    setPendingSwitchTier(null);
    setPendingExitToList(false);
    setPermStudioUrl("/admin?__perm_studio=1");
    setUserSubView("permissions");
  };

  const openPermissionsForUser = (user: SystemUser) => {
    setSelectedTier(null);
    setPermissionsUser(user);
    const statePermissions = erpState.userPermissions[user.username];
    const profilePermissions =
      user.permissions && Object.keys(user.permissions).length > 0 ? user.permissions : null;
    const rawCurrent =
      profilePermissions || statePermissions || defaultPermissionsForRole(user.role);
    const explicitPermissions = buildExplicitPermissionsMap(rawCurrent as any);
    setEditedPermissions(explicitPermissions as UserPermission);
    setSavedPermissionsSnapshot({ ...explicitPermissions });
    setPendingSwitchUser(null);
    setPendingSwitchTier(null);
    setPendingExitToList(false);
    setPermStudioUrl("/admin?__perm_studio=1");
    setUserSubView("permissions");
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const requestSelectPermissionTier = (tier: PermissionTier) => {
    if (selectedTier?.id === tier.id) return;
    if (hasUnsavedPermChanges) {
      setPendingExitToList(false);
      setPendingSwitchUser(null);
      setPendingSwitchTier(tier);
      setIsConfirmDiscardPermsOpen(true);
      return;
    }
    openPermissionsForTier(tier);
  };

  const handleOpenCreateTierModal = () => {
    const fallbackTemplate = selectedTier || permissionTiers.find((t) => t.id === "cashier") || permissionTiers[0];
    setEditingTierMeta(null);
    setTierForm({
      nameAr: "",
      nameEn: "",
      descriptionAr: "",
      baseRole: fallbackTemplate?.baseRole || "cashier",
      copyFromTierId: fallbackTemplate?.id || "",
    });
    setIsTierModalOpen(true);
  };

  const handleOpenEditTierModal = (tier: PermissionTier) => {
    setEditingTierMeta(tier);
    setTierForm({
      nameAr: tier.nameAr,
      nameEn: tier.nameEn || "",
      descriptionAr: tier.descriptionAr || "",
      baseRole: tier.baseRole,
      copyFromTierId: "",
    });
    setIsTierModalOpen(true);
  };

  const handleSubmitTierModal = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = tierForm.nameAr.trim();
    if (!cleanName) {
      toast({
        title: "أدخل اسم طبقة الصلاحية",
        description: "الاسم العربي للطبقة مطلوب.",
        variant: "destructive",
      });
      return;
    }
    const baseRole = editingTierMeta?.id === "super_admin"
      ? "super_admin"
      : sanitizeTierBaseRole(tierForm.baseRole);

    let initialPermissions: UserPermission;
    if (editingTierMeta) {
      initialPermissions = editingTierMeta.permissions;
    } else {
      const templateTier = permissionTiers.find((t) => t.id === tierForm.copyFromTierId);
      initialPermissions = templateTier
        ? normalizeTierPermissions(templateTier.permissions, baseRole)
        : normalizeTierPermissions(defaultPermissionsForRole(baseRole), baseRole);
    }

    const nextTierId = editingTierMeta?.id || `tier_${Date.now()}`;
    const { savedTier } = erpStore.upsertPermissionTier(
      {
        id: nextTierId,
        nameAr: cleanName,
        nameEn: tierForm.nameEn.trim() || undefined,
        descriptionAr: tierForm.descriptionAr.trim() || undefined,
        baseRole,
        permissions: initialPermissions,
        isSystem: editingTierMeta?.isSystem || false,
      },
      { syncLinkedUsers: Boolean(editingTierMeta) },
    );

    const updatedList = erpStore.getPermissionTiers();
    setPermissionTiers(updatedList);
    setErpState({ ...erpStore.getState() });
    openPermissionsForTier(savedTier);
    setIsTierModalOpen(false);
    setEditingTierMeta(null);

    void pushUsersDirectorySnapshotToSupabase(
      erpStore.getUsers(),
      erpStore.getState().userPermissions,
    ).catch(() => false);

    toast({
      title: editingTierMeta ? "تم تحديث بيانات الطبقة ✓" : "تم إنشاء طبقة صلاحية جديدة ✓",
      description: `طبقة "${savedTier.nameAr}" جاهزة الآن ويمكن تخصيص صلاحياتها أو إسنادها مباشرة للمستخدمين.`,
    });
  };

  const handleConfirmDeleteTier = async () => {
    if (!tierToDelete || tierToDelete.id === "super_admin") {
      setIsConfirmDeleteTierOpen(false);
      setTierToDelete(null);
      return;
    }
    const removedName = tierToDelete.nameAr;
    const removedId = tierToDelete.id;
    erpStore.deletePermissionTier(removedId);
    const updatedList = erpStore.getPermissionTiers();
    setPermissionTiers(updatedList);
    setLocalUsers(localLoginUsers());
    setErpState({ ...erpStore.getState() });
    setIsConfirmDeleteTierOpen(false);
    setTierToDelete(null);

    if (selectedTier?.id === removedId) {
      const next = updatedList[0];
      if (next) {
        openPermissionsForTier(next);
      } else {
        setSelectedTier(null);
        setEditedPermissions(null);
        setSavedPermissionsSnapshot(null);
      }
    }

    void pushUsersDirectorySnapshotToSupabase(
      erpStore.getUsers(),
      erpStore.getState().userPermissions,
    ).catch(() => false);

    toast({
      title: "تم حذف طبقة الصلاحية ✓",
      description: `تم حذف طبقة "${removedName}" بأمان مع الحفاظ على بيانات وحسابات المستخدمين الحالية.`,
    });
  };

  const handleDiscardPermissionChanges = () => {
    const nextUser = pendingSwitchUser;
    const nextTier = pendingSwitchTier;
    const exitToList = pendingExitToList;
    setPendingSwitchUser(null);
    setPendingSwitchTier(null);
    setPendingExitToList(false);
    setIsConfirmDiscardPermsOpen(false);

    if (exitToList) {
      setSelectedTier(null);
      setPermissionsUser(null);
      setEditedPermissions(null);
      setSavedPermissionsSnapshot(null);
      setUserSubView("list");
      toast({
        title: "تم تجاهل التعديلات",
        description: "تم إلغاء جميع التعديلات غير المحفوظة والعودة إلى قائمة المستخدمين.",
      });
      return;
    }

    if (nextTier) {
      openPermissionsForTier(nextTier);
      toast({
        title: "تم تجاهل التعديلات السابقة",
        description: `تم التبديل إلى طبقة "${nextTier.nameAr}".`,
      });
      return;
    }

    if (nextUser) {
      openPermissionsForUser(nextUser);
      toast({
        title: "تم تجاهل التعديلات السابقة",
        description: `تم التبديل إلى صلاحيات المستخدم ${nextUser.full_name || nextUser.username}.`,
      });
      return;
    }

    if (savedPermissionsSnapshot) {
      setEditedPermissions({ ...savedPermissionsSnapshot } as UserPermission);
      toast({
        title: "تم تجاهل التعديلات",
        description: `تمت استعادة آخر صلاحيات محفوظة ${
          selectedTier
            ? `لطبقة "${selectedTier.nameAr}"`
            : `للمستخدم ${permissionsUser?.full_name || permissionsUser?.username || ""}`
        }.`,
      });
    }
  };

  // In standalone HR Permissions mode (بدون مستخدمين), auto-select the first available Permission Tier
  useEffect(() => {
    if (!isStandalonePermissionsMode) return;
    setUserSubView((prev) => (prev === "permissions" ? prev : "permissions"));
    if (permissionTiers.length > 0 && (!selectedTier || !permissionTiers.some((t) => t.id === selectedTier.id))) {
      openPermissionsForTier(permissionTiers[0]);
    }
  }, [isStandalonePermissionsMode, permissionTiers, selectedTier]);

  // Synchronize editedPermissions with the Live App Permissions Studio iframe
  useEffect(() => {
    if (userSubView !== "permissions" || !editedPermissions) return;
    const iframe = document.getElementById("live-perm-studio-iframe") as HTMLIFrameElement | null;
    if (iframe?.contentWindow) {
      iframe.contentWindow.postMessage(
        {
          type: "PERM_STUDIO_SYNC",
          permissions: editedPermissions,
        },
        window.location.origin,
      );
    }
  }, [userSubView, editedPermissions, permStudioUrl]);

  useEffect(() => {
    if (userSubView !== "permissions") return;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || !event.data) return;
      if (event.data.type === "PERM_STUDIO_TOGGLE" && event.data.permKey) {
        const key = String(event.data.permKey);
        setEditedPermissions((prev) => {
          if (!prev) return prev;
          const isCurrentlyChecked =
            key.startsWith("ui_item:") ? (prev as any)[key] !== false : Boolean((prev as any)[key]);
          const nextValue = !isCurrentlyChecked;
          const updated: any = { ...prev, [key]: nextValue };
          const isProtectedAdminTarget =
            selectedTier?.id === "super_admin" ||
            String(permissionsUser?.username || "").trim().toLowerCase() === "admin" ||
            (actorProfile?.id && permissionsUser?.id && String(actorProfile.id) === String(permissionsUser.id));
          if (key !== "super_admin_full_access" && !isProtectedAdminTarget) {
            updated.super_admin_full_access = false;
          }
          const parentCat = PERMISSION_CATEGORIES.find((cat) =>
            cat.permissions.some((p) => p.key === key),
          );
          if (parentCat) {
            if (key === parentCat.mainPageKey) {
              if (!nextValue) {
                parentCat.permissions.forEach((p) => {
                  updated[p.key] = false;
                });
              } else {
                const anySub = parentCat.permissions.some(
                  (p) => p.key !== parentCat.mainPageKey && !!updated[p.key],
                );
                if (!anySub) {
                  parentCat.permissions.forEach((p) => {
                    if (!p.isSuperAdminOnly) updated[p.key] = true;
                  });
                }
              }
            } else if (nextValue) {
              updated[parentCat.mainPageKey] = true;
            }
          }
          return updated;
        });
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [userSubView, permissionsUser, selectedTier, actorProfile]);

  const handleSavePermissions = async () => {
    if ((!selectedTier && !permissionsUser) || !editedPermissions) return;
    try {
      if (userDirectoryStatus !== "ready") {
        throw new Error(userDirectoryError || "دليل الصلاحيات غير جاهز.");
      }

      const actorPerms = currentActorPermissions(erpStore.getState(), actorProfile);
      const targetRoleForCheck = selectedTier ? selectedTier.baseRole : permissionsUser!.role;
      assertNoPrivilegeEscalation(editedPermissions as any, targetRoleForCheck, actorPerms);

      // Ensure all keys across all main section boxes + granular UI items are explicitly boolean
      const normalizedToSave: Record<string, boolean> = {};
      PERMISSION_CATEGORIES.forEach((cat) => {
        cat.permissions.forEach((p) => {
          normalizedToSave[p.key] = !!editedPermissions[p.key];
        });
      });
      Object.entries(editedPermissions).forEach(([k, v]) => {
        if (k.startsWith("ui_item:") && typeof v === "boolean") {
          normalizedToSave[k] = v;
        }
      });

      // CASE A: Saving a Permission Tier from Standalone Permissions Page
      if (selectedTier) {
        if (selectedTier.id === "super_admin") {
          normalizedToSave.super_admin_full_access = true;
          normalizedToSave.users_roles = true;
          normalizedToSave.system_manage_users = true;
          normalizedToSave.page_hr = true;
          normalizedToSave.page_hr_permissions = true;
        }

        const { savedTier, updatedUsers } = erpStore.upsertPermissionTier(
          {
            ...selectedTier,
            permissions: normalizedToSave as UserPermission,
          },
          { syncLinkedUsers: true },
        );

        // Safely push updated permissions for linked users to Supabase without touching passwords/emails
        for (const u of updatedUsers) {
          await queueUserChange({
            kind: "upsert",
            userId: u.id,
            username: u.username,
            profile: {
              id: u.id,
              username: u.username,
              full_name: u.full_name,
              phone: u.phone,
              role: u.role,
              permissions: u.permissions || normalizedToSave,
            },
          });
        }

        const snapshotSynced = await pushUsersDirectorySnapshotToSupabase(
          erpStore.getUsers(),
          erpStore.getState().userPermissions,
        ).catch(() => false);

        setPermissionTiers(erpStore.getPermissionTiers());
        setLocalUsers(localLoginUsers());
        setErpState({ ...erpStore.getState() });
        setPendingSyncCount(getPendingUserSyncCount());
        notifyPermissionsUpdated();
        setIsConfirmSavePermsOpen(false);
        setSelectedTier(savedTier);
        const savedExplicit = buildExplicitPermissionsMap(savedTier.permissions as any);
        setEditedPermissions(savedExplicit as UserPermission);
        setSavedPermissionsSnapshot({ ...savedExplicit });

        toast({
          title: snapshotSynced
            ? `تم حفظ صلاحيات طبقة "${savedTier.nameAr}" ومزامنتها ✓`
            : `تم حفظ صلاحيات طبقة "${savedTier.nameAr}" وتفعيلها بنجاح ✓`,
          description:
            updatedUsers.length > 0
              ? `تم تحديث الطبقة وتطبيق الصلاحيات تلقائياً على (${updatedUsers.length}) حساب مرتبط بها دون المساس بكلمات المرور.`
              : "تم حفظ خصائص الطبقة بنجاح، وستُمنح تلقائياً لأي مستخدم يُنشأ بهذه الطبقة.",
        });
        return;
      }

      // CASE B: Saving per-user permissions opened from Users Directory
      const activeTargetUser = permissionsUser!;
      const targetUsernameNorm = String(activeTargetUser.username || "").trim().toLowerCase();
      const targetRoleNorm = String(activeTargetUser.role || "").trim().toLowerCase();
      const isRootOrSelfAdmin =
        targetUsernameNorm === "admin" ||
        ((targetRoleNorm === "admin" || targetRoleNorm === "super_admin") &&
          Boolean(
            actorProfile?.id &&
              String(actorProfile.id) === String(activeTargetUser.id),
          ));
      if (isRootOrSelfAdmin) {
        normalizedToSave.super_admin_full_access = true;
        normalizedToSave.users_roles = true;
        normalizedToSave.system_manage_users = true;
        normalizedToSave.page_hr = true;
        normalizedToSave.page_hr_permissions = true;
      }

      // 1. Save permissions locally first while strictly preserving the user's real stored password & email
      const latestStoredUser = erpStore
        .getUsers()
        .find(
          (u) =>
            String(u.id) === String(activeTargetUser.id) ||
            String(u.username || "").trim().toLowerCase() === targetUsernameNorm,
        );
      const { password: _ignoredStalePassword, ...baseUserWithoutStalePassword } =
        (latestStoredUser || activeTargetUser) as SystemUser;
      const updatedUser: SystemUser = {
        ...baseUserWithoutStalePassword,
        permissions: normalizedToSave as UserPermission,
      };
      erpStore.upsertUser(updatedUser);
      erpStore.updateUserPermission(updatedUser.username, normalizedToSave);
      setLocalUsers(localLoginUsers());
      setErpState(erpStore.getState());
      notifyPermissionsUpdated();

      // 2. Synchronize permissions with Supabase database (do NOT send/overwrite email during a permissions-only edit)
      const syncResult = await queueUserChange({
        kind: "upsert",
        userId: updatedUser.id,
        username: updatedUser.username,
        profile: {
          id: updatedUser.id,
          username: updatedUser.username,
          full_name: updatedUser.full_name,
          phone: updatedUser.phone,
          role: updatedUser.role,
          permissions: normalizedToSave,
        },
      });

      setLocalUsers(localLoginUsers());
      setErpState(erpStore.getState());
      setPendingSyncCount(getPendingUserSyncCount());
      notifyPermissionsUpdated();
      setIsConfirmSavePermsOpen(false);
      setPermissionsUser(null);
      setEditedPermissions(null);
      setSavedPermissionsSnapshot(null);
      setUserSubView("list");
      toast({
        title: syncResult.synced
          ? "تم حفظ الصلاحيات محلياً ومزامنتها مع قاعدة البيانات ✓"
          : "تم حفظ الصلاحيات محلياً وتفعيلها بنجاح ✓",
        description:
          "تم تطبيق الصلاحيات الجديدة فوراً وإخفاء كافة العناصر والصفحات غير المحددة عن هذا المستخدم.",
      });
    } catch (error: any) {
      toast({
        title: "تعذر حفظ الصلاحيات",
        description: userValidationErrorMessage(error),
        variant: "destructive",
      });
    }
  };

  const togglePermission = (key: keyof UserPermission, category?: PermissionCategory) => {
    if (!editedPermissions) return;
    const nextValue = !editedPermissions[key];
    const updated: any = { ...editedPermissions, [key]: nextValue };
    const isProtectedAdminTarget =
      selectedTier?.id === "super_admin" ||
      String(permissionsUser?.username || "").trim().toLowerCase() === "admin" ||
      Boolean(
        actorProfile?.id &&
          permissionsUser?.id &&
          String(actorProfile.id) === String(permissionsUser.id),
      );
    if (key !== "super_admin_full_access" && !isProtectedAdminTarget) {
      updated.super_admin_full_access = false;
    }

    const parentCat =
      category || PERMISSION_CATEGORIES.find((cat) => cat.permissions.some((p) => p.key === key));

    if (parentCat) {
      if (key === parentCat.mainPageKey) {
        if (!nextValue) {
          parentCat.permissions.forEach((p) => {
            updated[p.key] = false;
          });
        } else {
          const anySubEnabled = parentCat.permissions.some(
            (p) => p.key !== parentCat.mainPageKey && !!updated[p.key],
          );
          if (!anySubEnabled) {
            parentCat.permissions.forEach((p) => {
              if (!p.isSuperAdminOnly) {
                updated[p.key] = true;
              }
            });
          }
        }
      } else {
        if (nextValue) {
          updated[parentCat.mainPageKey] = true;
        } else {
          const pageItems = parentCat.permissions.filter((p) => p.kind === "page");
          if (pageItems.length > 0 && pageItems.every((p) => !updated[p.key])) {
            updated[parentCat.mainPageKey] = false;
          }
        }
      }
    }

    setEditedPermissions(updated);
  };

  const toggleCategoryPerms = (category: PermissionCategory, forceValue?: boolean) => {
    if (!editedPermissions) return;
    const currentAllChecked = category.permissions.every((p) => !!editedPermissions[p.key]);
    const targetValue = forceValue !== undefined ? forceValue : !currentAllChecked;
    const updated = { ...editedPermissions };
    category.permissions.forEach((p) => {
      updated[p.key] = targetValue;
    });
    const isProtectedAdminTarget =
      selectedTier?.id === "super_admin" ||
      String(permissionsUser?.username || "").trim().toLowerCase() === "admin";
    if (!isProtectedAdminTarget) {
      updated.super_admin_full_access = false;
    }
    setEditedPermissions(updated);
  };

  const toggleSectionPerms = (
    category: PermissionCategory,
    section: Exclude<PermissionSection, "main">,
    forceValue?: boolean,
  ) => {
    if (!editedPermissions) return;
    const items = category.permissions.filter((p) => p.section === section);
    if (items.length === 0) return;
    const allChecked = items.every((p) => !!editedPermissions[p.key]);
    const targetValue = forceValue !== undefined ? forceValue : !allChecked;
    const updated: any = { ...editedPermissions };
    items.forEach((p) => {
      updated[p.key] = targetValue;
    });
    if (targetValue) {
      updated[category.mainPageKey] = true;
    }
    const isProtectedAdminTarget =
      selectedTier?.id === "super_admin" ||
      String(permissionsUser?.username || "").trim().toLowerCase() === "admin" ||
      Boolean(
        actorProfile?.id &&
          permissionsUser?.id &&
          String(actorProfile.id) === String(permissionsUser.id),
      );
    if (!isProtectedAdminTarget) {
      updated.super_admin_full_access = false;
    }
    setEditedPermissions(updated);
  };

  const selectAllPerms = (value: boolean) => {
    if (!editedPermissions) return;
    const updated: any = {};
    PERMISSION_CATEGORIES.forEach((cat) => {
      cat.permissions.forEach((p) => {
        updated[p.key] = value;
      });
    });
    const isProtectedAdminTarget =
      selectedTier?.id === "super_admin" ||
      String(permissionsUser?.username || "").trim().toLowerCase() === "admin";
    if (isProtectedAdminTarget && !value) {
      updated.super_admin_full_access = true;
      updated.users_roles = true;
      updated.system_manage_users = true;
      updated.page_hr = true;
      updated.page_hr_permissions = true;
    }
    setEditedPermissions(updated);
  };

  const applyRolePreset = (
    preset: "super_admin" | "manager" | "cashier" | "captain" | "kitchen",
  ) => {
    if (!editedPermissions) return;
    const presetPerms = defaultPermissionsForRole(preset);
    setEditedPermissions({ ...presetPerms });
  };

  const navigatePermStudioIframe = (targetPath: string) => {
    const nextUrl = targetPath.includes("?")
      ? `${targetPath}&__perm_studio=1`
      : `${targetPath}?__perm_studio=1`;
    setPermStudioUrl(nextUrl);
    const iframe = document.getElementById("live-perm-studio-iframe") as HTMLIFrameElement | null;
    if (iframe?.contentWindow) {
      iframe.contentWindow.postMessage(
        {
          type: "PERM_STUDIO_NAVIGATE",
          url: nextUrl,
        },
        window.location.origin,
      );
    }
  };

  const [viewMode, setViewMode] = useViewMode("users-directory", "list");

  return (
    <div className="space-y-6 p-1 sm:p-2">
      {/* ===================================================================== */}
      {/* STANDALONE SUB-VIEW 1 & 2: CREATE NEW USER OR EDIT EXISTING USER      */}
      {/* ===================================================================== */}
      {(userSubView === "create" || userSubView === "edit") && (
        <div className="space-y-5">
          <div className="bg-card border border-border rounded-2xl p-4 sm:p-5 shadow-xs flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3">
              <div className="h-11 w-11 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
                <ShieldCheck size={22} />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-black text-foreground">
                  {userSubView === "edit" && editing
                    ? `تعديل بيانات المستخدم (${editing.full_name || editing.username})`
                    : "إضافة مستخدم جديد"}
                </h1>
              </div>
            </div>
            <Button
              variant="close"
              className="h-9 px-4 rounded-xl font-bold gap-2"
              onClick={() => {
                setEditing(null);
                setUserSubView("list");
              }}
            >
              <Undo2 size={15} />
              رجوع إلى المستخدمين والصلاحيات
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-6 gap-4 bg-card border border-border p-5 rounded-2xl shadow-sm">
            <div className="md:col-span-2 lg:col-span-1">
              <Label className="text-xs font-bold">الرقم الوظيفي *</Label>
              <div className="flex items-center gap-1 mt-1">
                <Input
                  className="h-9 rounded-xl border-primary/40 bg-primary/5 px-3 text-xs font-mono font-black text-primary"
                  placeholder="1006"
                  maxLength={20}
                  value={form.employee_code}
                  onChange={(e) => setForm((s) => ({ ...s, employee_code: e.target.value }))}
                  dir="ltr"
                />
              </div>
            </div>
            <div className="md:col-span-2 lg:col-span-1">
              <Label className="text-xs font-bold">ربط بموظف من الموارد البشرية</Label>
              <select
                className="w-full h-9 rounded-xl border border-input bg-background px-2.5 text-xs font-bold mt-1"
                value={
                  (erpState.employees || []).find(
                    (item) =>
                      (form.employee_code &&
                        String(item.employee_code || "").trim() ===
                          String(form.employee_code || "").trim()) ||
                      (form.full_name &&
                        item.name.trim().toLowerCase() === form.full_name.trim().toLowerCase()),
                  )?.id || ""
                }
                onChange={(e) => {
                  const empId = e.target.value;
                  if (!empId) return;
                  const emp = (erpState.employees || []).find((item) => item.id === empId);
                  if (emp) {
                    setForm((s) => ({
                      ...s,
                      employee_code: emp.employee_code || s.employee_code,
                      full_name: emp.name || s.full_name,
                      full_name_en: emp.name_en || s.full_name_en,
                      phone: emp.phone || s.phone,
                      email: emp.email || s.email,
                    }));
                  }
                }}
              >
                <option value="">-- اختر موظف للربط --</option>
                {(erpState.employees || []).map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    #{emp.employee_code} - {emp.name}
                    {emp.name_en ? ` (${emp.name_en})` : ""} ({emp.job_title})
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2 lg:col-span-1">
              <Label className="text-xs font-bold">الاسم الكامل (بالعربي) *</Label>
              <Input
                className="h-9 rounded-xl border-input bg-background px-3 text-xs mt-1"
                placeholder="مثال: أحمد محمد"
                maxLength={120}
                value={form.full_name}
                onChange={(e) => setForm((s) => ({ ...s, full_name: e.target.value }))}
              />
            </div>
            <div className="md:col-span-2 lg:col-span-1">
              <Label className="text-xs font-bold text-primary">
                الاسم بالإنجليزي (English Name) {!editing ? "*" : ""}
              </Label>
              <Input
                dir="ltr"
                className="h-9 rounded-xl border-input bg-background px-3 text-xs mt-1 text-left"
                placeholder="e.g. Ahmed Mohamed"
                maxLength={120}
                value={form.full_name_en}
                onChange={(e) => setForm((s) => ({ ...s, full_name_en: e.target.value }))}
                required={!editing}
              />
            </div>
            <div className="md:col-span-2 lg:col-span-1">
              <Label className="text-xs font-bold">اسم المستخدم (Username) *</Label>
              <Input
                className="h-9 rounded-xl border-input bg-background px-3 text-xs mt-1 font-mono"
                placeholder="مثال: ahmed.cashier"
                minLength={3}
                maxLength={32}
                autoComplete="username"
                value={form.username}
                onChange={(e) => {
                  const nextUsername = e.target.value;
                  setForm((s) => {
                    const prevAutoEmail = s.username
                      ? `${normalizeManagedUsername(s.username)}@restocash.com`
                      : "";
                    const shouldAutoFillEmail = !editing && (!s.email || s.email === prevAutoEmail);
                    return {
                      ...s,
                      username: nextUsername,
                      email:
                        shouldAutoFillEmail && nextUsername.trim()
                          ? `${normalizeManagedUsername(nextUsername)}@restocash.com`
                          : s.email,
                    };
                  });
                }}
                dir="ltr"
              />
            </div>
            <div className="md:col-span-2 lg:col-span-1">
              <Label className="text-xs font-bold">البريد الإلكتروني *</Label>
              <Input
                type="email"
                className="h-9 rounded-xl border-input bg-background px-3 text-xs mt-1 font-mono"
                placeholder="user@restocash.com"
                autoComplete="email"
                required
                value={form.email}
                onChange={(e) => setForm((s) => ({ ...s, email: e.target.value }))}
                dir="ltr"
              />
            </div>
            <div className="md:col-span-2 lg:col-span-2">
              <Label className="text-xs font-bold">كود الدولة ورقم الهاتف (واتساب)</Label>
              <PhoneWithCountryCodeInput
                className="mt-1"
                value={form.phone}
                onChange={(combined) => setForm((s) => ({ ...s, phone: combined }))}
              />
            </div>
            <div className="md:col-span-2 lg:col-span-2">
              <div className="flex items-center justify-between gap-1">
                <Label className="text-xs font-bold">
                  {editing
                    ? "الرقم السري الجديد (اختياري)"
                    : "الرقم السري الافتراضي *"}
                </Label>
                <button
                  type="button"
                  onClick={() =>
                    setForm((s) => ({
                      ...s,
                      password: DEFAULT_NEW_USER_PASSWORD,
                      confirmPassword: DEFAULT_NEW_USER_PASSWORD,
                    }))
                  }
                  className="text-[10px] font-black text-primary hover:underline cursor-pointer"
                >
                  تعيين الافتراضي تلقائياً
                </button>
              </div>
              <PasswordInput
                dir="ltr"
                className="h-9 rounded-xl border-input bg-background px-3 text-xs mt-1 font-mono"
                placeholder={editing ? "اتركه فارغاً لعدم التغيير" : "••••••••••••"}
                value={form.password}
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                onChange={(e) => setForm((s) => ({ ...s, password: e.target.value }))}
              />
            </div>
            <div className="md:col-span-2 lg:col-span-2">
              <Label className="text-xs font-bold">تأكيد الرقم السري *</Label>
              <PasswordInput
                dir="ltr"
                className="h-9 rounded-xl border-input bg-background px-3 text-xs mt-1 font-mono"
                placeholder={editing ? "اتركه فارغًا دون تغيير" : "••••••••••••"}
                required={!editing || Boolean(form.password)}
                minLength={8}
                maxLength={128}
                value={form.confirmPassword}
                onChange={(e) => setForm((s) => ({ ...s, confirmPassword: e.target.value }))}
                autoComplete="new-password"
              />
            </div>
            <div className="md:col-span-2 lg:col-span-2">
              <Label className="text-xs font-bold">طبقة الصلاحية الجاهزة *</Label>
              <select
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs font-bold mt-1"
                value={form.permission_tier_id || ""}
                onChange={(e) => {
                  const chosenId = e.target.value;
                  const chosen = permissionTiers.find((t) => t.id === chosenId);
                  if (chosen) {
                    setForm((s) => ({
                      ...s,
                      permission_tier_id: chosen.id,
                      role: chosen.baseRole,
                    }));
                  } else {
                    setForm((s) => ({
                      ...s,
                      permission_tier_id: "",
                      role: chosenId || "cashier",
                    }));
                  }
                }}
              >
                {permissionTiers.map((tier) => (
                  <option key={tier.id} value={tier.id}>
                    {tier.nameAr} ({countEnabledCatalogPermissions(tier.permissions)} صلاحية)
                  </option>
                ))}
              </select>
              {(() => {
                const chosen = permissionTiers.find((t) => t.id === form.permission_tier_id);
                if (!chosen) return null;
                return (
                  <p className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 mt-1">
                    ✓ سيُمنح تلقائياً ({countEnabledCatalogPermissions(chosen.permissions)}) صلاحية
                    تابعة لطبقة «{chosen.nameAr}» دون الحاجة لصفحة الصلاحيات
                  </p>
                );
              })()}
            </div>

            {/* Live Database Requirements Indicator */}
            <div className="md:col-span-6 grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-border/60">
              <div className="rounded-xl border border-border bg-muted/20 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-foreground">
                    شروط الاسم واسم المستخدم والبريد:
                  </span>
                  <Badge
                    variant="outline"
                    className={`text-[10px] font-bold ${
                      formInspection.isFullNameValid &&
                      formInspection.isUsernameValid &&
                      formInspection.isEmailValid
                        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                        : "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30"
                    }`}
                  >
                    {formInspection.isFullNameValid &&
                    formInspection.isUsernameValid &&
                    formInspection.isEmailValid
                      ? "مستوفاة ✓"
                      : "غير مستوفى"}
                  </Badge>
                </div>
                <ul className="space-y-1 text-[11px]">
                  {[
                    ...formInspection.fullNameChecks,
                    ...formInspection.usernameChecks,
                    ...formInspection.emailChecks,
                  ].map((rule) => (
                    <li
                      key={rule.id}
                      className={`flex items-center gap-1.5 font-semibold ${
                        rule.met ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"
                      }`}
                    >
                      {rule.met ? (
                        <CheckCircle2 size={13} className="shrink-0" />
                      ) : (
                        <AlertCircle size={13} className="shrink-0" />
                      )}
                      <span>{rule.label}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-xl border border-border bg-muted/20 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-foreground">
                    شروط الرقم السري:
                  </span>
                  <Badge
                    variant="outline"
                    className={`text-[10px] font-bold ${
                      formInspection.passwordChecks.length === 0
                        ? "bg-muted text-muted-foreground"
                        : formInspection.isPasswordValid
                          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                          : "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30"
                    }`}
                  >
                    {formInspection.passwordChecks.length === 0
                      ? "بدون تغيير"
                      : formInspection.isPasswordValid
                        ? "مستوفاة ✓"
                        : "غير مستوفى"}
                  </Badge>
                </div>
                {formInspection.passwordChecks.length > 0 && (
                  <ul className="space-y-1 text-[11px]">
                    {formInspection.passwordChecks.map((rule) => (
                      <li
                        key={rule.id}
                        className={`flex items-center gap-1.5 font-semibold ${
                          rule.met ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"
                        }`}
                      >
                        {rule.met ? (
                          <CheckCircle2 size={13} className="shrink-0" />
                        ) : (
                          <AlertCircle size={13} className="shrink-0" />
                        )}
                        <span>{rule.label}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="md:col-span-6 flex justify-end items-center flex-wrap gap-2 mt-2">
              <Button
                variant="close"
                className="h-9 px-6 rounded-xl font-bold"
                onClick={() => {
                  setEditing(null);
                  setUserSubView("list");
                }}
              >
                إلغاء
              </Button>
              <Button
                variant="save"
                className="h-9 px-6 rounded-xl font-bold gap-2"
                onClick={() => setIsConfirmUpsertOpen(true)}
                disabled={!formInspection.isValid || userDirectoryStatus !== "ready"}
              >
                <Save size={16} />
                {editing ? "حفظ التعديلات" : "حفظ المستخدم الجديد"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* STANDALONE SUB-VIEW 3: DEDICATED PERMISSIONS MANAGEMENT STUDIO        */}
      {/* ===================================================================== */}
      {userSubView === "permissions" && (
        <div className="space-y-4">
          {/* Permission Tiers Manager Strip when opened from HR -> الصلاحيات (WITHOUT any users listed) */}
          {isStandalonePermissionsMode && (
            <div className="bg-card border border-border rounded-2xl p-4 shadow-xs space-y-3">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2.5">
                  <div className="h-9 w-9 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
                    <Layers size={19} />
                  </div>
                  <div>
                    <h1 className="text-lg sm:text-xl font-black text-foreground">
                      طبقات الصلاحيات ({permissionTiers.length} طبقة)
                    </h1>
                    <p className="text-[11px] text-muted-foreground font-semibold">
                      حدّد طبقات الصلاحية وخصائصها وأضف أو عدّل أو احذف الطبقات؛ ثم اسندها مباشرة عند إنشاء المستخدمين.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <Input
                    placeholder="ابحث عن طبقة صلاحية..."
                    value={tierPickerSearch}
                    onChange={(e) => setTierPickerSearch(e.target.value)}
                    className="h-8 w-48 text-xs rounded-xl"
                  />
                  <Button
                    variant="save"
                    size="sm"
                    className="h-8 text-xs font-bold gap-1.5 rounded-xl"
                    onClick={handleOpenCreateTierModal}
                  >
                    <Plus size={14} />
                    إضافة طبقة جديدة
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs font-bold gap-1.5 rounded-xl"
                    onClick={handleManualCloudSync}
                    disabled={isSyncingDirectory}
                  >
                    <RefreshCw size={13} className={isSyncingDirectory ? "animate-spin" : ""} />
                    مزامنة
                  </Button>
                </div>
              </div>

              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {permissionTiers
                  .filter((tier) => {
                    if (!tierPickerSearch.trim()) return true;
                    const q = tierPickerSearch.trim().toLowerCase();
                    return (
                      tier.nameAr.toLowerCase().includes(q) ||
                      String(tier.nameEn || "").toLowerCase().includes(q) ||
                      String(tier.descriptionAr || "").toLowerCase().includes(q) ||
                      tier.baseRole.toLowerCase().includes(q)
                    );
                  })
                  .map((tier) => {
                    const isSelected = selectedTier?.id === tier.id;
                    const enabledPerms = countEnabledCatalogPermissions(tier.permissions);
                    return (
                      <button
                        key={tier.id}
                        type="button"
                        onClick={() => requestSelectPermissionTier(tier)}
                        className={`shrink-0 flex items-center gap-2.5 px-3.5 py-2 rounded-xl border text-right transition cursor-pointer ${
                          isSelected
                            ? "bg-primary text-primary-foreground border-primary shadow-sm"
                            : "bg-muted/30 text-foreground border-border hover:border-primary/40 hover:bg-muted/60"
                        }`}
                      >
                        <div className="text-right">
                          <div className="text-xs font-black leading-tight">
                            {tier.nameAr}
                          </div>
                          <div
                            className={`text-[10px] font-semibold ${
                              isSelected ? "text-primary-foreground/80" : "text-muted-foreground"
                            }`}
                          >
                            {tier.baseRole}
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            isSelected
                              ? "bg-white/20 text-primary-foreground"
                              : "bg-primary/10 text-primary"
                          }`}
                        >
                          {enabledPerms} صلاحية
                        </span>
                      </button>
                    );
                  })}
              </div>
            </div>
          )}

          {(selectedTier || permissionsUser) && editedPermissions && (
            <>
              {/* Top Studio Header Bar */}
              <div className="bg-card border border-border rounded-2xl p-4 shadow-xs space-y-3">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <ShieldCheck className="text-primary h-6 w-6 shrink-0" />
                    <h2 className="text-base sm:text-lg font-black text-foreground">
                      {selectedTier
                        ? `صلاحيات الطبقة: ${selectedTier.nameAr}`
                        : `صلاحيات المستخدم: ${permissionsUser?.full_name} (${permissionsUser?.username})`}
                    </h2>
                    <span className="bg-primary/10 text-primary border border-primary/20 px-3 py-0.5 rounded-full font-bold text-xs">
                      {selectedTier
                        ? BASE_SYSTEM_ROLE_OPTIONS.find((r) => r.value === selectedTier.baseRole)
                            ?.labelAr || selectedTier.baseRole
                        : roleLabels[permissionsUser?.role || "cashier"] || permissionsUser?.role}
                    </span>
                    <Badge variant="outline" className="text-xs font-bold">
                      {
                        PERMISSION_CATEGORIES.flatMap((c) => c.permissions).filter(
                          (p) => !!editedPermissions[p.key],
                        ).length
                      }{" "}
                      / {PERMISSION_CATEGORIES.flatMap((c) => c.permissions).length} صلاحية مفعلة
                    </Badge>
                    {hasUnsavedPermChanges && (
                      <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/35 text-xs font-black">
                        {changedPermissionsCount} تعديل غير محفوظ
                      </Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {selectedTier && (
                      <>
                        <Button
                          variant="edit"
                          size="sm"
                          className="h-9 px-3 rounded-xl font-bold gap-1.5 text-xs"
                          onClick={() => handleOpenEditTierModal(selectedTier)}
                        >
                          <Pencil size={14} />
                          تعديل الطبقة
                        </Button>
                        <Button
                          variant="delete"
                          size="sm"
                          className="h-9 px-3 rounded-xl font-bold gap-1.5 text-xs disabled:opacity-45"
                          disabled={selectedTier.id === "super_admin"}
                          onClick={() => {
                            setTierToDelete(selectedTier);
                            setIsConfirmDeleteTierOpen(true);
                          }}
                          title={
                            selectedTier.id === "super_admin"
                              ? "لا يمكن حذف طبقة المدير العام الأساسية حمايةً لتسجيل الدخول"
                              : "حذف هذه الطبقة"
                          }
                        >
                          <Trash2 size={14} />
                          حذف الطبقة
                        </Button>
                      </>
                    )}
                    <Button
                      variant="save"
                      className="h-9 px-5 rounded-xl font-bold gap-2"
                      onClick={() => setIsConfirmSavePermsOpen(true)}
                    >
                      <Save size={16} />
                      حفظ التعديلات
                      {hasUnsavedPermChanges && (
                        <span className="bg-white/20 px-1.5 py-0.2 rounded-md text-[11px] font-black">
                          {changedPermissionsCount}
                        </span>
                      )}
                    </Button>
                    <Button
                      variant="outline"
                      className="h-9 px-4 rounded-xl font-bold gap-1.5 border-rose-500/40 text-rose-700 dark:text-rose-300 hover:bg-rose-500/10 disabled:opacity-45"
                      disabled={!hasUnsavedPermChanges}
                      onClick={() => {
                        setPendingSwitchUser(null);
                        setPendingSwitchTier(null);
                        setPendingExitToList(false);
                        setIsConfirmDiscardPermsOpen(true);
                      }}
                    >
                      <RotateCcw size={15} />
                      تجاهل التعديلات
                    </Button>
                    {!isStandalonePermissionsMode && (
                      <Button
                        variant="close"
                        className="h-9 px-4 rounded-xl font-bold gap-1.5"
                        onClick={() => {
                          if (hasUnsavedPermChanges) {
                            setPendingSwitchUser(null);
                            setPendingSwitchTier(null);
                            setPendingExitToList(true);
                            setIsConfirmDiscardPermsOpen(true);
                            return;
                          }
                          setSelectedTier(null);
                          setPermissionsUser(null);
                          setEditedPermissions(null);
                          setSavedPermissionsSnapshot(null);
                          setUserSubView("list");
                        }}
                      >
                        <Undo2 size={15} />
                        رجوع
                      </Button>
                    )}
                  </div>
                </div>

                {/* Bulk Check/Uncheck + Studio View Switcher */}
                <div className="flex items-center justify-between gap-2 flex-wrap pt-2 border-t border-border/60">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <Button
                      variant="save"
                      size="sm"
                      className="h-8 text-xs font-bold rounded-lg"
                      onClick={() => selectAllPerms(true)}
                    >
                      تحديد الكل ☑
                    </Button>
                    <Button
                      variant="delete"
                      size="sm"
                      className="h-8 text-xs font-bold rounded-lg"
                      onClick={() => selectAllPerms(false)}
                    >
                      إلغاء تحديد الكل ☐
                    </Button>
                    {!selectedTier && (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 text-xs font-bold rounded-lg"
                          onClick={() => applyRolePreset("super_admin")}
                        >
                          المدير العام
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 text-xs font-bold rounded-lg"
                          onClick={() => applyRolePreset("manager")}
                        >
                          المشرف / المحاسب
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 text-xs font-bold rounded-lg"
                          onClick={() => applyRolePreset("cashier")}
                        >
                          الكاشير
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 text-xs font-bold rounded-lg"
                          onClick={() => applyRolePreset("captain")}
                        >
                          كابتن الصالة
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 text-xs font-bold rounded-lg"
                          onClick={() => applyRolePreset("kitchen")}
                        >
                          المطبخ
                        </Button>
                      </>
                    )}
                  </div>

                  <div className="inline-flex items-center gap-1 rounded-xl bg-muted/60 p-1 border border-border">
                    <button
                      type="button"
                      onClick={() => setPermStudioMode("cards")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-black transition cursor-pointer ${
                        permStudioMode === "cards"
                          ? "bg-primary text-primary-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      جميع مربعات الأقسام والتقارير ☑️
                    </button>
                    <button
                      type="button"
                      onClick={() => setPermStudioMode("live")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-black transition cursor-pointer ${
                        permStudioMode === "live"
                          ? "bg-primary text-primary-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      البرنامج التفاعلي الحي ☑️
                    </button>
                  </div>
                </div>
              </div>

              {permStudioMode === "live" ? (
                <div className="space-y-3">
                  {/* Quick Department Navigator Bar with Direct Checkboxes */}
                  <div className="bg-card border border-border rounded-2xl p-2.5 flex items-center gap-1.5 flex-wrap shadow-2xs">
                    <button
                      type="button"
                      onClick={() => navigatePermStudioIframe("/admin")}
                      className="px-3 py-1.5 rounded-xl bg-primary/10 text-primary border border-primary/25 text-xs font-black hover:bg-primary/20 transition cursor-pointer"
                    >
                      🏠 الشاشة الرئيسية للأقسام
                    </button>
                    {PERMISSION_CATEGORIES.map((catObj) => {
                      const isDeptChecked = !!editedPermissions[catObj.mainPageKey];
                      return (
                        <div
                          key={catObj.mainPageKey}
                          className={`inline-flex items-center rounded-xl border overflow-hidden text-xs font-bold transition ${
                            isDeptChecked
                              ? "bg-emerald-500/10 border-emerald-500/40 text-foreground"
                              : "bg-muted/40 border-border text-muted-foreground opacity-65"
                          }`}
                        >
                          <label className="inline-flex items-center px-2 py-1.5 cursor-pointer hover:bg-muted/50 border-l border-border/50">
                            <input
                              type="checkbox"
                              checked={isDeptChecked}
                              onChange={() => togglePermission(catObj.mainPageKey, catObj)}
                              className="h-4 w-4 rounded border-input text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => navigatePermStudioIframe(catObj.routeTo)}
                            className="px-2.5 py-1.5 hover:bg-muted/60 transition cursor-pointer font-black"
                          >
                            {catObj.shortTitle}
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {/* Live Interactive Application Canvas */}
                  <div className="bg-card border-2 border-primary/30 rounded-2xl overflow-hidden shadow-md">
                    <iframe
                      id="live-perm-studio-iframe"
                      title="استوديو تحديد الصلاحيات المباشر"
                      src={permStudioUrl}
                      onLoad={(e) => {
                        const win = e.currentTarget.contentWindow;
                        if (win && editedPermissions) {
                          win.postMessage(
                            {
                              type: "PERM_STUDIO_SYNC",
                              permissions: editedPermissions,
                            },
                            window.location.origin,
                          );
                        }
                      }}
                      className="w-full h-[76vh] border-0 bg-background"
                    />
                  </div>
                </div>
              ) : (
                /* Complete Structured Checkboxes Grid (All 8 Departments -> Definitions / Operations / Reports / Actions) */
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row items-center gap-3">
                    <div className="relative w-full sm:flex-1">
                      <Input
                        placeholder="ابحث باسم القسم أو المربع أو التقرير أو الصلاحية..."
                        value={permSearch}
                        onChange={(e) => setPermSearch(e.target.value)}
                        className="h-9 text-xs pr-3 rounded-xl border-border"
                      />
                    </div>
                    <div className="w-full sm:w-72">
                      <select
                        value={categoryFilter}
                        onChange={(e) => setCategoryFilter(e.target.value)}
                        className="w-full h-9 rounded-xl border border-input bg-background px-3 text-xs font-bold"
                      >
                        <option value="ALL">جميع الأقسام الرئيسية ({PERMISSION_CATEGORIES.length})</option>
                        {PERMISSION_CATEGORIES.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="space-y-4">
                    {PERMISSION_CATEGORIES.filter(
                      (cat) => categoryFilter === "ALL" || categoryFilter === cat.id,
                    ).map((cat) => {
                      const query = permSearch.trim().toLowerCase();
                      const filteredPerms = cat.permissions.filter((p) => {
                        if (!query) return true;
                        return (
                          p.name.toLowerCase().includes(query) ||
                          String(p.key).toLowerCase().includes(query) ||
                          cat.shortTitle.toLowerCase().includes(query)
                        );
                      });

                      if (filteredPerms.length === 0) return null;

                      const isMainEnabled = !!editedPermissions[cat.mainPageKey];
                      const enabledCount = cat.permissions.filter(
                        (p) => !!editedPermissions[p.key],
                      ).length;
                      const isAllCategoryChecked = enabledCount === cat.permissions.length;

                      const sectionOrder: Array<Exclude<PermissionSection, "main">> = [
                        "definitions",
                        "operations",
                        "reports",
                        "actions",
                      ];

                      return (
                        <div
                          key={cat.id}
                          className={`bg-card border-2 rounded-2xl overflow-hidden shadow-xs transition ${
                            isMainEnabled
                              ? "border-border"
                              : "border-dashed border-muted-foreground/30 opacity-75"
                          }`}
                        >
                          {/* Department Header with Direct Checkbox */}
                          <div
                            className={`bg-gradient-to-l ${cat.headerGradient} p-3.5 border-b border-border/60 flex items-center justify-between flex-wrap gap-3`}
                          >
                            <label
                              className="flex items-center gap-3 cursor-pointer select-none"
                            >
                              <input
                                type="checkbox"
                                checked={isMainEnabled}
                                onChange={() => togglePermission(cat.mainPageKey, cat)}
                                className="h-5 w-5 rounded border-input text-emerald-600 focus:ring-emerald-500 cursor-pointer shrink-0"
                              />
                              <span className="font-black text-base text-foreground">
                                {cat.title}
                              </span>
                              <Badge variant="secondary" className="text-[11px] font-bold">
                                {enabledCount} / {cat.permissions.length}
                              </Badge>
                            </label>

                            <Button
                              variant="outline"
                              size="sm"
                              className="h-8 px-3 text-xs font-bold rounded-xl"
                              onClick={() => toggleCategoryPerms(cat, !isAllCategoryChecked)}
                            >
                              {isAllCategoryChecked ? "إلغاء تحديد القسم ☐" : "تحديد كامل القسم ☑"}
                            </Button>
                          </div>

                          <div className="p-3.5 space-y-4 bg-background/50">
                            {sectionOrder.map((secKey) => {
                              const secItems = filteredPerms.filter((p) => p.section === secKey);
                              if (secItems.length === 0) return null;
                              const meta = PERMISSION_SECTION_META[secKey];
                              const secEnabled = secItems.filter(
                                (p) => !!editedPermissions[p.key],
                              ).length;
                              const allSecChecked = secEnabled === secItems.length;

                              return (
                                <div key={secKey} className="space-y-2">
                                  <div className="flex items-center justify-between gap-2 pb-1 border-b border-border/40">
                                    <div className="flex items-center gap-2">
                                      <span
                                        className={`inline-flex items-center px-2.5 py-0.5 rounded-lg border text-[11px] font-black ${meta.badgeClass}`}
                                      >
                                        {meta.labelAr}
                                      </span>
                                      <span className="text-[11px] font-bold text-muted-foreground">
                                        ({secEnabled}/{secItems.length})
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        toggleSectionPerms(cat, secKey, !allSecChecked)
                                      }
                                      className="text-[11px] font-bold text-primary hover:underline cursor-pointer"
                                    >
                                      {allSecChecked ? "إلغاء المجموعة" : "تحديد المجموعة"}
                                    </button>
                                  </div>

                                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                    {secItems.map((perm) => {
                                      const isChecked = !!editedPermissions[perm.key];
                                      return (
                                        <div
                                          key={perm.key}
                                          onClick={() => togglePermission(perm.key, cat)}
                                          className={`flex items-center gap-2.5 p-2.5 rounded-xl border transition cursor-pointer select-none ${
                                            isChecked
                                              ? secKey === "actions"
                                                ? "bg-emerald-500/5 border-emerald-500/35"
                                                : "bg-primary/5 border-primary/40 shadow-2xs ring-1 ring-primary/15"
                                              : "bg-card border-border/70 hover:bg-muted/20 opacity-70"
                                          }`}
                                        >
                                          <input
                                            type="checkbox"
                                            checked={isChecked}
                                            onChange={() => {}}
                                            className="h-4 w-4 rounded border-input text-primary focus:ring-primary cursor-pointer shrink-0"
                                          />
                                          <span className="font-bold text-xs text-foreground leading-snug flex-1">
                                            {perm.name}
                                          </span>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Sticky Bottom Save / Discard Action Bar */}
              {hasUnsavedPermChanges && (
                <div className="sticky bottom-3 z-30 bg-card/95 backdrop-blur-md border-2 border-primary/35 rounded-2xl p-3 sm:p-3.5 shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 text-right">
                    <AlertCircle className="h-5 w-5 text-amber-500 shrink-0" />
                    <div className="text-xs sm:text-sm font-black text-foreground">
                      يوجد {changedPermissionsCount} تعديل غير محفوظ على صلاحيات{" "}
                      <span className="text-primary">
                        {selectedTier
                          ? `طبقة "${selectedTier.nameAr}"`
                          : permissionsUser?.full_name || permissionsUser?.username || ""}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto justify-end">
                    <Button
                      variant="save"
                      className="h-9 px-4 sm:px-5 rounded-xl font-bold gap-2 flex-1 sm:flex-none"
                      onClick={() => setIsConfirmSavePermsOpen(true)}
                    >
                      <Save size={16} />
                      حفظ التعديلات
                    </Button>
                    <Button
                      variant="outline"
                      className="h-9 px-4 rounded-xl font-bold gap-1.5 border-rose-500/40 text-rose-700 dark:text-rose-300 hover:bg-rose-500/10 flex-1 sm:flex-none"
                      onClick={() => {
                        setPendingSwitchUser(null);
                        setPendingExitToList(false);
                        setIsConfirmDiscardPermsOpen(true);
                      }}
                    >
                      <RotateCcw size={15} />
                      تجاهل التعديلات
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* DEFAULT SUB-VIEW ("list"): ACTION CARD BOX + USERS DIRECTORY          */}
      {/* ===================================================================== */}
      {userSubView === "list" && (
        <>
          {/* Page Header */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-foreground">
              المستخدمين والصلاحيات
            </h1>
            <div className="flex items-center gap-2">
              <ViewModeToggle mode={viewMode} onChange={setViewMode} />
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs font-bold gap-1.5 rounded-xl"
                onClick={handleManualCloudSync}
                disabled={isSyncingDirectory}
              >
                <RefreshCw size={14} className={isSyncingDirectory ? "animate-spin" : ""} />
                {isSyncingDirectory
                  ? "جارٍ المزامنة..."
                  : `مزامنة قاعدة البيانات${pendingSyncCount > 0 ? ` (${pendingSyncCount})` : ""}`}
              </Button>
            </div>
          </div>

          {/* Action Cards: Add New User + Password Reset Link */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <button
              type="button"
              data-perm-key="system_manage_users"
              onClick={startCreateNewUser}
              className="group text-right bg-card hover:bg-primary/5 border-2 border-primary/25 hover:border-primary rounded-2xl p-5 shadow-xs hover:shadow-md transition-all cursor-pointer flex items-center justify-between gap-4"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-primary/10 group-hover:bg-primary group-hover:text-primary-foreground text-primary flex items-center justify-center transition-colors shrink-0">
                  <UsersIcon size={24} />
                </div>
                <div>
                  <h3 className="font-black text-base text-foreground group-hover:text-primary transition-colors">
                    إضافة مستخدم جديد
                  </h3>
                </div>
              </div>
              <span className="text-xs font-black text-primary underline underline-offset-4">
                فتح ←
              </span>
            </button>

            <Link
              to="/reset-password"
              className="group text-right bg-card hover:bg-primary/5 border-2 border-primary/25 hover:border-primary rounded-2xl p-5 shadow-xs hover:shadow-md transition-all cursor-pointer flex items-center justify-between gap-4 no-underline"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-amber-500/10 group-hover:bg-primary group-hover:text-primary-foreground text-amber-600 dark:text-amber-400 flex items-center justify-center transition-colors shrink-0">
                  <KeyRound size={24} />
                </div>
                <div>
                  <h3 className="font-black text-base text-foreground group-hover:text-primary transition-colors">
                    رابط ريسيت الباسورد
                  </h3>
                </div>
              </div>
              <span className="text-xs font-black text-primary underline underline-offset-4">
                فتح ←
              </span>
            </Link>
          </div>

          {/* Registered Users Directory */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-foreground">
                دليل المستخدمين المسجلين ({localUsers.length})
              </h3>
              <ViewModeToggle mode={viewMode} onChange={setViewMode} />
            </div>

            {viewMode === "grid" ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {localUsers.map((u) => {
                  const matchedEmp = (erpState.employees || []).find(
                    (emp) =>
                      (u.employee_code && emp.employee_code === u.employee_code) ||
                      (u.full_name && emp.name.trim() === u.full_name.trim()),
                  );
                  const displayCode = u.employee_code || matchedEmp?.employee_code || "-";
                  return (
                    <div
                      key={u.id}
                      className="bg-card border border-border rounded-2xl p-4 shadow-xs space-y-3 flex flex-col justify-between"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-primary/10 text-primary border border-primary/25 font-mono font-black text-xs">
                          #{displayCode}
                        </span>
                        <span className="bg-primary/10 text-primary border border-primary/20 px-2.5 py-0.5 rounded-full font-black text-[10px]">
                          {resolveTierForUser(u, permissionTiers)?.nameAr ||
                            roleLabels[u.role] ||
                            u.role}
                        </span>
                      </div>
                      <div>
                        <div className="font-bold text-sm text-foreground">{u.full_name || "-"}</div>
                        <div className="font-mono text-xs text-muted-foreground">
                          {u.username || "-"}
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-border/60">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 px-2.5 rounded-lg gap-1.5 text-primary border-primary/30 hover:bg-primary/10 font-bold text-xs"
                          onClick={() => openPermissionsForUser(u)}
                          disabled={userDirectoryStatus !== "ready"}
                        >
                          <ShieldCheck size={13} />
                          الصلاحيات
                        </Button>
                        <Button
                          size="sm"
                          variant="edit"
                          className="h-8 px-2.5 rounded-lg gap-1 font-bold text-xs"
                          onClick={() => startEdit(u)}
                          disabled={userDirectoryStatus !== "ready"}
                        >
                          <Pencil size={13} />
                          تعديل
                        </Button>
                        <Button
                          size="icon"
                          variant="delete"
                          className="h-8 w-8 rounded-lg"
                          onClick={() => {
                            setUserToDelete(u.id);
                            setIsConfirmDeleteOpen(true);
                          }}
                          disabled={
                            isActiveUserRecord(u, activeAuthUser) || userDirectoryStatus !== "ready"
                          }
                        >
                          <Trash2 size={13} />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
                <table className="w-full text-xs">
                  <thead className="bg-muted text-muted-foreground">
                    <tr>
                      <th className="text-right p-3 font-bold">الرقم الوظيفي</th>
                      <th className="text-right p-3 font-bold">الاسم الكامل</th>
                      <th className="text-right p-3 font-bold">اسم المستخدم / البريد الإلكتروني</th>
                      <th className="text-right p-3 font-bold">حالة الاتصال</th>
                      <th className="text-right p-3 font-bold">رقم الهاتف</th>
                      <th className="text-right p-3 font-bold">الدور الوظيفي</th>
                      <th className="text-right p-3 font-bold">حالة المزامنة</th>
                      <th className="text-center p-3 font-bold w-48">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border font-semibold">
                    {localUsers.map((u) => {
                      const isCloudUuid =
                        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
                          String(u.id || ""),
                        );
                      const isPending = hasPendingUserChange(u.id, u.username);
                      const syncError = getPendingUserError(u.id, u.username);
                      const isOnlineNow = isUserOnlineSession(u, activeAuthUser, erpState.currentUser);
                      const matchedEmp = (erpState.employees || []).find(
                        (emp) =>
                          (u.employee_code && emp.employee_code === u.employee_code) ||
                          (u.full_name && emp.name.trim() === u.full_name.trim()),
                      );
                      const displayCode = u.employee_code || matchedEmp?.employee_code || "-";
                      return (
                        <tr key={u.id} className="hover:bg-muted/30 transition-colors">
                          <td className="p-3">
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-primary/10 text-primary border border-primary/25 font-mono font-black text-xs">
                              #{displayCode}
                            </span>
                          </td>
                          <td className="p-3 font-bold text-foreground">{u.full_name || "-"}</td>
                          <td className="p-3">
                            <div className="font-mono font-bold">{u.username || "-"}</div>
                            {u.email && (
                              <div
                                className="font-mono text-[10px] text-muted-foreground mt-1"
                                dir="ltr"
                              >
                                {u.email}
                              </div>
                            )}
                          </td>
                          <td className="p-3">
                            {isOnlineNow ? (
                              <span className="inline-flex items-center gap-1.5 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 px-2.5 py-0.5 rounded-full text-[10px] font-black">
                                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                                أونلاين
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 bg-slate-500/10 text-slate-600 dark:text-slate-400 border border-slate-400/30 px-2.5 py-0.5 rounded-full text-[10px] font-bold">
                                <span className="h-2 w-2 rounded-full bg-slate-400" />
                                أوفلاين
                              </span>
                            )}
                          </td>
                          <td className="p-3 font-mono">{u.phone || "-"}</td>
                          <td className="p-3">
                            <span className="bg-primary/10 text-primary border border-primary/20 px-2.5 py-0.5 rounded-full font-black text-[10px]">
                              {resolveTierForUser(u, permissionTiers)?.nameAr ||
                                roleLabels[u.role] ||
                                u.role}
                            </span>
                          </td>
                          <td className="p-3">
                            {isPending ? (
                              <div className="space-y-0.5">
                                <span className="inline-flex items-center gap-1 bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded-full text-[10px] font-bold">
                                  قيد المزامنة
                                </span>
                                {syncError && (
                                  <div
                                    className="text-[10px] text-destructive max-w-[200px] truncate"
                                    title={syncError}
                                  >
                                    {syncError}
                                  </div>
                                )}
                              </div>
                            ) : isCloudUuid || isCloudSyncActive ? (
                              <span className="inline-flex items-center gap-1 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 px-2 py-0.5 rounded-full text-[10px] font-bold">
                                متزامن ✓
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/30 px-2 py-0.5 rounded-full text-[10px] font-bold">
                                محفوظ محلياً ✓
                              </span>
                            )}
                          </td>
                          <td className="p-3 flex items-center justify-center gap-1.5 flex-wrap">
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8 px-2.5 rounded-lg gap-1.5 text-primary border-primary/30 hover:bg-primary/10 font-bold"
                              onClick={() => openPermissionsForUser(u)}
                              disabled={userDirectoryStatus !== "ready"}
                            >
                              <ShieldCheck size={14} />
                              الصلاحيات
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8 px-2.5 rounded-lg gap-1 text-amber-700 dark:text-amber-300 border-amber-500/30 hover:bg-amber-500/10 font-bold"
                              onClick={() => handleSendSupabaseResetEmail(u)}
                              disabled={
                                sendingResetForUserId === u.id || userDirectoryStatus !== "ready"
                              }
                              title="إرسال رابط استعادة كلمة المرور عبر Supabase لبريد المستخدم"
                            >
                              <Mail size={13} />
                              {sendingResetForUserId === u.id ? "جارٍ الإرسال..." : "ريسيت للإيميل"}
                            </Button>
                            <Button
                              size="sm"
                              variant="edit"
                              className="h-8 px-2.5 rounded-lg gap-1 font-bold"
                              onClick={() => startEdit(u)}
                              disabled={userDirectoryStatus !== "ready"}
                            >
                              <Pencil size={14} />
                              تعديل
                            </Button>
                            <Button
                              size="icon"
                              variant="delete"
                              className="h-8 w-8 rounded-lg"
                              onClick={() => {
                                setUserToDelete(u.id);
                                setIsConfirmDeleteOpen(true);
                              }}
                              disabled={
                                isActiveUserRecord(u, activeAuthUser) ||
                                userDirectoryStatus !== "ready"
                              }
                            >
                              <Trash2 size={14} />
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Lock accounting periods & fiscal year status */}
          <div className="bg-card border border-border p-5 rounded-2xl space-y-4 shadow-sm">
            <h3 className="font-bold text-base text-foreground flex items-center gap-2">
              <Lock size={18} className="text-amber-500" />
              <span>قفل الفترات والسنة المالية</span>
            </h3>
            <div className="space-y-4 pt-1">
              <div className="border border-border p-4 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-muted/20">
                <div className="flex items-center gap-2">
                  <h4 className="font-bold text-xs text-foreground">
                    قفل الفترة المحاسبية التاريخية (قيود السنوات السابقة)
                  </h4>
                  <Badge
                    variant="outline"
                    className={`text-[10px] font-bold ${
                      erpState.isAccountingPeriodLocked
                        ? "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30"
                        : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                    }`}
                  >
                    {erpState.isAccountingPeriodLocked ? "🔒 مقفلة" : "🔓 مفتوحة"}
                  </Badge>
                </div>
                <button
                  type="button"
                  disabled={isRefreshing}
                  onClick={() => setIsConfirmPeriodLockOpen(true)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer shrink-0 shadow-xs flex items-center gap-1.5 ${
                    erpState.isAccountingPeriodLocked
                      ? "bg-amber-500/15 text-amber-800 dark:text-amber-200 border border-amber-500/40 hover:bg-amber-500/25"
                      : "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border border-emerald-500/40 hover:bg-emerald-500/25"
                  }`}
                >
                  {isRefreshing && <RefreshCw size={13} className="animate-spin" />}
                  {erpState.isAccountingPeriodLocked ? "🔒 مقفلة حالياً" : "🔓 مفتوحة وقابلة للترحيل"}
                </button>
              </div>

              <div className="border border-border p-4 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-muted/20">
                <div className="flex items-center gap-2">
                  <h4 className="font-bold text-xs text-foreground">
                    حالة السنة المالية الحالية (2026)
                  </h4>
                  <Badge
                    variant="outline"
                    className={`text-[10px] font-bold ${
                      erpState.fiscalYearStatus === "closed"
                        ? "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30"
                        : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                    }`}
                  >
                    {erpState.fiscalYearStatus === "closed" ? "🔴 مغلقة" : "🟢 مفتوحة"}
                  </Badge>
                </div>
                <button
                  type="button"
                  disabled={isRefreshing}
                  onClick={() => setIsConfirmFiscalYearOpen(true)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer shrink-0 shadow-xs flex items-center gap-1.5 ${
                    erpState.fiscalYearStatus === "closed"
                      ? "bg-rose-500/15 text-rose-800 dark:text-rose-200 border border-rose-500/40 hover:bg-rose-500/25"
                      : "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border border-emerald-500/40 hover:bg-emerald-500/25"
                  }`}
                >
                  {isRefreshing && <RefreshCw size={13} className="animate-spin" />}
                  {erpState.fiscalYearStatus === "closed"
                    ? "🔴 مغلقة ومرحلة"
                    : "🟢 سنة مالية نشطة ومفتوحة"}
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Confirmation Dialogs */}
      <AlertDialog open={isConfirmPeriodLockOpen} onOpenChange={setIsConfirmPeriodLockOpen}>
        <AlertDialogContent className="text-right max-w-lg rounded-2xl">
          <AlertDialogHeader className="text-right space-y-2">
            <AlertDialogTitle className="flex items-center gap-2 text-base font-bold text-foreground">
              {erpState.isAccountingPeriodLocked ? (
                <Unlock className="text-emerald-600 dark:text-emerald-400 shrink-0" size={20} />
              ) : (
                <Lock className="text-amber-600 dark:text-amber-400 shrink-0" size={20} />
              )}
              {erpState.isAccountingPeriodLocked
                ? "تأكيد فتح قفل الفترة المحاسبية التاريخية"
                : "تأكيد قفل الفترة المحاسبية التاريخية"}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-right text-xs leading-relaxed">
              {erpState.isAccountingPeriodLocked
                ? "هل أنت متأكد من فتح قفل قيود السنوات السابقة؟"
                : "هل أنت متأكد من قفل قيود السنوات السابقة؟"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-4 gap-2 flex-row justify-start">
            <AlertDialogAction
              onClick={handleConfirmPeriodLock}
              disabled={isRefreshing}
              className="rounded-xl font-bold px-5 text-white bg-emerald-600 hover:bg-emerald-700"
            >
              تأكيد
            </AlertDialogAction>
            <AlertDialogCancel disabled={isRefreshing} className="rounded-xl">
              إلغاء
            </AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={isConfirmFiscalYearOpen} onOpenChange={setIsConfirmFiscalYearOpen}>
        <AlertDialogContent className="text-right max-w-lg rounded-2xl">
          <AlertDialogHeader className="text-right space-y-2">
            <AlertDialogTitle className="flex items-center gap-2 text-base font-bold text-foreground">
              <Calendar className="text-primary shrink-0" size={20} />
              {erpState.fiscalYearStatus === "open"
                ? "تأكيد إغلاق السنة المالية 2026"
                : "تأكيد فتح السنة المالية 2026"}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-right text-xs leading-relaxed">
              {erpState.fiscalYearStatus === "open"
                ? "هل أنت متأكد من إغلاق السنة المالية الحالية (2026)؟"
                : "هل أنت متأكد من إعادة فتح السنة المالية الحالية (2026)؟"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-4 gap-2 flex-row justify-start">
            <AlertDialogAction
              onClick={handleConfirmFiscalYear}
              disabled={isRefreshing}
              className="rounded-xl font-bold px-5 text-white bg-emerald-600 hover:bg-emerald-700"
            >
              تأكيد
            </AlertDialogAction>
            <AlertDialogCancel disabled={isRefreshing} className="rounded-xl">
              إلغاء
            </AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={isConfirmUpsertOpen} onOpenChange={setIsConfirmUpsertOpen}>
        <AlertDialogContent className="text-right">
          <AlertDialogHeader className="text-right">
            <AlertDialogTitle className="flex items-center gap-2 text-foreground">
              <ShieldCheck className="text-primary" size={20} />
              {editing ? "تأكيد تعديل بيانات المستخدم" : "تأكيد إضافة مستخدم جديد"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {editing
                ? "هل أنت متأكد من حفظ التعديلات على هذا الحساب؟"
                : "هل أنت متأكد من إضافة هذا المستخدم الجديد؟"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-6 gap-2">
            <AlertDialogCancel>تراجع</AlertDialogCancel>
            <AlertDialogAction onClick={upsert} className="bg-emerald-600 hover:bg-emerald-700 text-white">
              تأكيد الحفظ
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={isConfirmDeleteOpen} onOpenChange={setIsConfirmDeleteOpen}>
        <AlertDialogContent className="text-right">
          <AlertDialogHeader className="text-right">
            <AlertDialogTitle className="flex items-center gap-2 text-foreground">
              <AlertTriangle className="text-destructive" size={20} />
              تأكيد حذف المستخدم
            </AlertDialogTitle>
            <AlertDialogDescription>
              هل أنت متأكد من حذف هذا الحساب نهائياً؟
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-6 gap-2">
            <AlertDialogCancel onClick={() => setUserToDelete(null)}>تراجع</AlertDialogCancel>
            <AlertDialogAction
              onClick={deleteUser}
              className="bg-destructive hover:bg-destructive/90"
            >
              تأكيد الحذف
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={isConfirmSavePermsOpen} onOpenChange={setIsConfirmSavePermsOpen}>
        <AlertDialogContent className="text-right">
          <AlertDialogHeader className="text-right">
            <AlertDialogTitle className="flex items-center gap-2 text-foreground">
              <ShieldCheck className="text-emerald-500" size={20} />
              تأكيد حفظ تعديلات الصلاحيات
            </AlertDialogTitle>
            <AlertDialogDescription>
              {selectedTier
                ? hasUnsavedPermChanges
                  ? `هل أنت متأكد من حفظ (${changedPermissionsCount}) تعديل جديد على طبقة الصلاحية "${selectedTier.nameAr}" وتحديثها لجميع الحسابات المرتبطة بها؟`
                  : `هل أنت متأكد من حفظ واعتماد الصلاحيات الحالية لطبقة "${selectedTier.nameAr}"؟`
                : hasUnsavedPermChanges
                  ? `هل أنت متأكد من حفظ (${changedPermissionsCount}) تعديل جديد على صلاحيات المستخدم "${permissionsUser?.full_name || permissionsUser?.username || ""}" وتطبيقها فوراً؟`
                  : `هل أنت متأكد من حفظ واعتماد الصلاحيات الحالية للمستخدم "${permissionsUser?.full_name || permissionsUser?.username || ""}"؟`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-6 gap-2">
            <AlertDialogCancel>تراجع</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleSavePermissions}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              تأكيد الحفظ
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={isConfirmDiscardPermsOpen}
        onOpenChange={(open) => {
          setIsConfirmDiscardPermsOpen(open);
          if (!open) {
            setPendingSwitchUser(null);
            setPendingSwitchTier(null);
            setPendingExitToList(false);
          }
        }}
      >
        <AlertDialogContent className="text-right">
          <AlertDialogHeader className="text-right">
            <AlertDialogTitle className="flex items-center gap-2 text-foreground">
              <AlertTriangle className="text-amber-500" size={20} />
              تأكيد تجاهل التعديلات
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingSwitchTier
                ? `يوجد (${changedPermissionsCount}) تعديل غير محفوظ على طبقة "${selectedTier?.nameAr || ""}". هل أنت متأكد من تجاهل هذه التعديلات والانتقال إلى طبقة "${pendingSwitchTier.nameAr}"؟`
                : pendingSwitchUser
                  ? `يوجد (${changedPermissionsCount}) تعديل غير محفوظ على صلاحيات "${permissionsUser?.full_name || permissionsUser?.username || ""}". هل أنت متأكد من تجاهل هذه التعديلات والانتقال إلى صلاحيات "${pendingSwitchUser.full_name || pendingSwitchUser.username}"؟`
                  : pendingExitToList
                    ? `يوجد (${changedPermissionsCount}) تعديل غير محفوظ على صلاحيات "${permissionsUser?.full_name || permissionsUser?.username || ""}". هل أنت متأكد من تجاهل التعديلات والعودة إلى قائمة المستخدمين؟`
                    : `هل أنت متأكد من تجاهل (${changedPermissionsCount}) تعديل غير محفوظ على صلاحيات ${
                        selectedTier
                          ? `طبقة "${selectedTier.nameAr}"`
                          : `المستخدم "${permissionsUser?.full_name || permissionsUser?.username || ""}"`
                      } والعودة إلى آخر صلاحيات محفوظة؟`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-6 gap-2">
            <AlertDialogCancel
              onClick={() => {
                setPendingSwitchUser(null);
                setPendingSwitchTier(null);
                setPendingExitToList(false);
              }}
            >
              تراجع
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDiscardPermissionChanges}
              className="bg-destructive hover:bg-destructive/90 text-destructive-foreground"
            >
              تأكيد التجاهل
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Add / Edit Permission Tier Modal */}
      <Dialog open={isTierModalOpen} onOpenChange={setIsTierModalOpen}>
        <DialogContent className="text-right max-w-md rounded-2xl">
          <DialogHeader className="text-right">
            <DialogTitle className="flex items-center gap-2 text-base font-black text-foreground">
              <Layers className="text-primary" size={19} />
              {editingTierMeta ? "تعديل بيانات طبقة الصلاحية" : "إضافة طبقة صلاحية جديدة"}
            </DialogTitle>
            <DialogDescription className="text-right text-xs">
              {editingTierMeta
                ? "يمكنك تعديل مسمى الطبقة أو الدور التشغيلي المرتبط بها."
                : "أدخل اسم الطبقة واختر الدور التشغيلي وقالب الصلاحيات المبدئي لتبدأ تخصيصها فوراً."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitTierModal} className="space-y-3 mt-2">
            <div>
              <Label className="text-xs font-bold">اسم الطبقة (بالعربية) *</Label>
              <Input
                className="h-9 rounded-xl text-xs mt-1"
                placeholder="مثال: مشرف صالة مسائي"
                value={tierForm.nameAr}
                onChange={(e) => setTierForm((s) => ({ ...s, nameAr: e.target.value }))}
                required
              />
            </div>
            <div>
              <Label className="text-xs font-bold">الاسم بالإنجليزية (اختياري)</Label>
              <Input
                className="h-9 rounded-xl text-xs mt-1 font-mono"
                dir="ltr"
                placeholder="e.g. Evening Floor Supervisor"
                value={tierForm.nameEn}
                onChange={(e) => setTierForm((s) => ({ ...s, nameEn: e.target.value }))}
              />
            </div>
            <div>
              <Label className="text-xs font-bold">وصف موجز لنطاق الطبقة (اختياري)</Label>
              <Input
                className="h-9 rounded-xl text-xs mt-1"
                placeholder="مثال: متابعة الصالة والطلبات والتقارير اليومية"
                value={tierForm.descriptionAr}
                onChange={(e) => setTierForm((s) => ({ ...s, descriptionAr: e.target.value }))}
              />
            </div>
            <div>
              <Label className="text-xs font-bold">الدور التشغيلي بالنظام *</Label>
              <select
                className="w-full h-9 rounded-xl border border-input bg-background px-3 text-xs font-bold mt-1"
                value={tierForm.baseRole}
                disabled={editingTierMeta?.id === "super_admin"}
                onChange={(e) => setTierForm((s) => ({ ...s, baseRole: e.target.value }))}
              >
                {BASE_SYSTEM_ROLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.labelAr}
                  </option>
                ))}
              </select>
            </div>
            {!editingTierMeta && (
              <div>
                <Label className="text-xs font-bold">نسخ الصلاحيات المبدئية من طبقة حالية</Label>
                <select
                  className="w-full h-9 rounded-xl border border-input bg-background px-3 text-xs font-bold mt-1"
                  value={tierForm.copyFromTierId}
                  onChange={(e) => setTierForm((s) => ({ ...s, copyFromTierId: e.target.value }))}
                >
                  <option value="">-- بدون نسخ (حسب الدور الافتراضي) --</option>
                  {permissionTiers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.nameAr} ({countEnabledCatalogPermissions(t.permissions)} صلاحية)
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-3 border-t border-border">
              <Button
                type="button"
                variant="close"
                className="h-9 px-4 rounded-xl text-xs font-bold"
                onClick={() => setIsTierModalOpen(false)}
              >
                إلغاء
              </Button>
              <Button
                type="submit"
                variant="save"
                className="h-9 px-5 rounded-xl text-xs font-bold gap-1.5"
              >
                <Save size={14} />
                {editingTierMeta ? "حفظ تعديل الطبقة" : "إنشاء الطبقة"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Confirm Delete Permission Tier */}
      <AlertDialog
        open={isConfirmDeleteTierOpen}
        onOpenChange={(open) => {
          setIsConfirmDeleteTierOpen(open);
          if (!open) setTierToDelete(null);
        }}
      >
        <AlertDialogContent className="text-right">
          <AlertDialogHeader className="text-right">
            <AlertDialogTitle className="flex items-center gap-2 text-foreground">
              <AlertTriangle className="text-destructive" size={20} />
              تأكيد حذف طبقة الصلاحية
            </AlertDialogTitle>
            <AlertDialogDescription>
              هل أنت متأكد من حذف طبقة «{tierToDelete?.nameAr || ""}»؟ لن يتأثر تسجيل دخول
              المستخدمين الحاليين، وستُزال فقط من قائمة طبقات الصلاحيات الجاهزة.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-6 gap-2">
            <AlertDialogCancel onClick={() => setTierToDelete(null)}>تراجع</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDeleteTier}
              className="bg-destructive hover:bg-destructive/90 text-destructive-foreground"
            >
              تأكيد الحذف
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
