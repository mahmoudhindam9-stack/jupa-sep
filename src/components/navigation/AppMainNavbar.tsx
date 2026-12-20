import React, { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import {
  Bell,
  ChevronDown,
  Grid3X3,
  LogOut,
  RefreshCw,
  WifiOff,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { RestocashLogo } from "@/components/RestocashLogo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { CurrencySwitcher } from "@/components/CurrencySwitcher";
import { githubUpdateService } from "@/shared/services/githubUpdateService";
import { useSettings, type Currency } from "@/hooks/use-settings";
import { useToast } from "@/hooks/use-toast";
import {
  getAppSyncStatus,
  syncNowWithCloud,
  type AppSyncStatus,
} from "@/shared/services/appSync";
import {
  getActiveUserPermissionsSync,
  getCurrentUserIdentitySync,
  isDepartmentPermitted,
  PERMISSIONS_UPDATED_EVENT,
  signOutCurrentUser,
} from "@/shared/services/userAuthorization";
import {
  getResolvedNavigationDepartments,
  getActiveDepartment,
  type NavDepartment,
} from "./navigationRegistry";

interface AppMainNavbarProps {
  user?: {
    email?: string;
    username?: string;
    role?: string;
    full_name?: string;
  } | null;
  userName?: string | null;
  userRoleLabel?: string | null;
  onSignOut?: () => void;
  hasDepartmentPermission?: (dept: NavDepartment) => boolean;
  showSystemVersionLink?: boolean;
  pendingQrCount?: number;
  onQrBadgeClick?: () => void;
  extraActions?: React.ReactNode;
  allowedCurrencies?: Currency[];
}

export function AppMainNavbar({
  user,
  userName,
  userRoleLabel,
  onSignOut,
  hasDepartmentPermission,
  showSystemVersionLink = true,
  pendingQrCount = 0,
  onQrBadgeClick,
  extraActions,
  allowedCurrencies,
}: AppMainNavbarProps) {
  const { lang } = useSettings();
  const { toast } = useToast();
  const isAr = (lang || "ar") === "ar";
  const dir = isAr ? "rtl" : "ltr";

  const [syncStatus, setSyncStatus] = useState<AppSyncStatus>(() => getAppSyncStatus());
  const [isManualSyncing, setIsManualSyncing] = useState(false);

  useEffect(() => {
    const onStatus = (e: Event) => {
      const detail = (e as CustomEvent<AppSyncStatus>)?.detail;
      if (detail) setSyncStatus(detail);
      else setSyncStatus(getAppSyncStatus());
    };
    window.addEventListener("restocash-sync-status", onStatus);
    return () => window.removeEventListener("restocash-sync-status", onStatus);
  }, []);

  const handleInstantVersionSync = async () => {
    if (isManualSyncing) return;
    setIsManualSyncing(true);

    try {
      // Synchronize this device with the central Vercel gateway first.
      // Vercel is the only ERP-data route to the central Supabase database.
      // Never attempt a code update when the data sync itself was not confirmed.
      const result = await syncNowWithCloud({ manual: true });
      setSyncStatus(getAppSyncStatus());

      if (!result.ok) {
        toast({
          title: isAr ? "لم تكتمل المزامنة السحابية" : "Cloud sync was not completed",
          description: result.requiresAuthentication
            ? isAr
              ? "تعذر تأكيد جلسة الحساب السحابي لهذا المستخدم. اتصل بالإنترنت وتأكد من بياناته في جدول المستخدمين، ثم أعد المحاولة."
              : "Could not confirm this user's cloud identity. Connect to the internet, verify the Users-directory credentials, and retry."
            : result.message ||
              (isAr
                ? "تم الاحتفاظ بالتغييرات محليًا وستتم إعادة المحاولة."
                : "Your changes were kept locally and will be retried."),
          variant: "destructive",
        });
        return;
      }

      const dataSyncMessage = isAr
        ? `تم إرسال التغييرات إلى بوابة Vercel وتأكيد حفظها في قاعدة البيانات المركزية، ومزامنتها مع الأجهزة المتصلة (${result.usersCount} مستخدم، ${result.employeesCount} موظف).`
        : `Changes were sent through the Vercel gateway, confirmed in the central database, and synced with connected devices (${result.usersCount} users, ${result.employeesCount} employees).`;

      // The same button also checks the GitHub release. Desktop builds use their
      // verified local updater; Vercel browsers reload only after the correct
      // jupa-sep deployment metadata confirms the release is live.
      let updateMessage = "";
      try {
        const updateInfo = await githubUpdateService.checkForUpdates(true);
        if (updateInfo.hasUpdate || updateInfo.deploymentPending || updateInfo.deploymentStatusUnknown) {
          const updateResult = await githubUpdateService.performUpdate();
          if (updateResult.success) {
            toast({
              title: isAr ? "تمت مزامنة البيانات وتحديث التطبيق" : "Data synced and app updated",
              description: updateResult.message,
            });
            return;
          }
          updateMessage = updateResult.message;
        } else if (updateInfo.error) {
          updateMessage = updateInfo.error;
        }
      } catch (updateError: any) {
        updateMessage =
          updateError?.message ||
          (isAr ? "تعذر التحقق من تحديثات GitHub." : "Could not check GitHub updates.");
      }

      toast({
        title: isAr ? "تمت مزامنة البيانات" : "Data sync completed",
        description: updateMessage
          ? `${dataSyncMessage} ${updateMessage}`
          : dataSyncMessage,
        variant: updateMessage ? "default" : "default",
      });
    } catch (err: any) {
      toast({
        title: isAr ? "تنبيه المزامنة الفورية" : "Instant sync notice",
        description:
          err?.message ||
          (isAr
            ? "تعذر إكمال المزامنة السحابية حالياً، وتم الاحتفاظ بالتغييرات المحلية."
            : "Cloud sync could not be completed. Local changes were retained."),
        variant: "destructive",
      });
    } finally {
      setIsManualSyncing(false);
    }
  };

  const location = useLocation();
  const navigate = useNavigate();

  const pathname = location.pathname;
  const searchStr = typeof window !== "undefined" ? window.location.search : "";

  const [permTick, setPermTick] = useState(0);

  useEffect(() => {
    const onPermUpdate = () => setPermTick((t) => t + 1);
    window.addEventListener(PERMISSIONS_UPDATED_EVENT, onPermUpdate);
    return () => window.removeEventListener(PERMISSIONS_UPDATED_EVENT, onPermUpdate);
  }, []);

  const activePerms = useMemo(() => getActiveUserPermissionsSync(), [pathname, user, permTick]);
  const identity = useMemo(() => getCurrentUserIdentitySync(), [pathname, user, permTick]);

  const resolvedUserName =
    userName ||
    user?.full_name ||
    user?.username ||
    user?.email ||
    identity.fullName ||
    identity.username;

  const resolvedRoleLabel = userRoleLabel || user?.role || identity.role || "";

  const visibleDepartments = useMemo(() => {
    return getResolvedNavigationDepartments().filter((dept) =>
      hasDepartmentPermission
        ? hasDepartmentPermission(dept)
        : isDepartmentPermitted(activePerms, dept),
    );
  }, [hasDepartmentPermission, activePerms, pathname]);

  const activeDepartment = useMemo(
    () => getActiveDepartment(pathname, searchStr),
    [pathname, searchStr],
  );

  const handleNavigate = (to: string, search?: Record<string, string>) => {
    navigate({
      to: to as any,
      search: search ? (search as any) : undefined,
    });
  };

  const handleLogout = async () => {
    if (onSignOut) {
      onSignOut();
      return;
    }
    await signOutCurrentUser();
    navigate({ to: "/login" as any });
  };

  return (
    <header
      dir={dir}
      className="min-h-14 lg:h-14 py-1.5 lg:py-0 border-b border-border bg-card/95 backdrop-blur-md flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-2 gap-y-1.5 px-3 sm:px-5 shrink-0 sticky top-0 z-40 shadow-xs print:hidden w-full max-w-full"
    >
      {/* Start: Brand + Quick Departments Switcher */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 flex-wrap lg:flex-nowrap min-w-0">
        <Link
          to="/admin"
          className="flex items-center gap-2 group focus:outline-none shrink-0"
          title={isAr ? "العودة إلى لوحة الأقسام الرئيسية" : "Return to Main Hub"}
        >
          <RestocashLogo size={24} />
        </Link>

        <div className="h-5 w-px bg-border hidden sm:block shrink-0" />

        {/* Quick Department Switcher Dropdown */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 px-2.5 sm:px-3 text-xs font-bold border-border/80 bg-background/70 hover:bg-muted/80 rounded-lg shrink-0"
            >
              <Grid3X3 className="w-3.5 h-3.5 text-primary shrink-0" />
              <span className="truncate max-w-[110px] sm:max-w-[170px]">
                {activeDepartment
                  ? isAr
                    ? activeDepartment.labelAr
                    : activeDepartment.labelEn
                  : isAr
                    ? "الأقسام الرئيسية"
                    : "System Modules"}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align={isAr ? "start" : "end"}
            className="w-64 max-h-[75vh] overflow-y-auto p-1.5"
          >
            <DropdownMenuLabel className="text-[11px] font-bold text-muted-foreground px-2 py-1">
              {isAr ? "التنقل السريع بين الأقسام" : "Quick Module Switcher"}
            </DropdownMenuLabel>
            <DropdownMenuItem
              onClick={() => handleNavigate("/admin")}
              className="gap-2.5 py-2 cursor-pointer font-bold text-xs rounded-lg"
            >
              <Grid3X3 className="w-4 h-4 text-primary shrink-0" />
              <span>
                {isAr ? "لوحة الأقسام الرئيسية" : "Main Modules Hub"}
              </span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {visibleDepartments.map((dept) => {
              const Icon = dept.icon;
              const isCurrent = activeDepartment?.id === dept.id;
              return (
                <DropdownMenuItem
                  key={dept.id}
                  onClick={() => handleNavigate(dept.to, dept.search)}
                  className={`gap-2.5 py-2 cursor-pointer text-xs rounded-lg ${
                    isCurrent
                      ? "bg-primary/10 text-primary font-bold"
                      : "font-medium"
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isCurrent ? "text-primary" : "text-muted-foreground"
                    }`}
                  />
                  <span className="truncate">
                    {isAr ? dept.labelAr : dept.labelEn}
                  </span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* End: Utilities, Notifications, Version, Profile, Logout */}
      <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap lg:flex-nowrap justify-end min-w-0">
        {extraActions}

        {pendingQrCount > 0 && (
          <button
            type="button"
            onClick={onQrBadgeClick}
            className="flex items-center gap-1.5 bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 px-2.5 py-1 rounded-lg text-xs font-bold animate-pulse hover:bg-rose-500/20 transition-colors shrink-0"
            title={
              isAr ? "طلبات الطاولات الذاتية" : "Self-Service QR Orders"
            }
          >
            <Bell className="w-3.5 h-3.5" />
            <span className="hidden md:inline">
              {isAr
                ? `${pendingQrCount} طلب طاولة`
                : `${pendingQrCount} QR Order`}
            </span>
            <span className="md:hidden">{pendingQrCount}</span>
          </button>
        )}

        <LanguageSwitcher compact />
        <CurrencySwitcher compact allowedCurrencies={allowedCurrencies} />
        <ThemeToggle />

        {showSystemVersionLink && (
          <button
            type="button"
            onClick={handleInstantVersionSync}
            disabled={isManualSyncing}
            className={`flex items-center gap-1.5 text-[11px] font-bold border px-2.5 py-1 rounded-lg transition-colors shrink-0 cursor-pointer disabled:opacity-70 ${
              !syncStatus.isOnline
                ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35 hover:bg-amber-500/25"
                : !syncStatus.hasCloudSession
                  ? "bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/35 hover:bg-orange-500/25"
                  : syncStatus.pendingOfflineSync
                    ? "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/35 hover:bg-sky-500/25"
                    : "bg-primary/10 text-primary hover:bg-primary/20 border-primary/20"
            }`}
            title={isAr ? "مزامنة" : "Sync"}
          >
            {!syncStatus.isOnline ? (
              <WifiOff className="w-3 h-3 shrink-0" />
            ) : (
              <RefreshCw
                className={`w-3 h-3 shrink-0 ${
                  isManualSyncing || syncStatus.isSyncing ? "animate-spin" : ""
                }`}
              />
            )}
            <span>{isAr ? "مزامنة" : "Sync"}</span>
          </button>
        )}

        {(resolvedUserName || onSignOut) && (
          <div className="flex items-center gap-1.5 ps-1.5 sm:ps-2 border-s border-border shrink-0">
            {resolvedUserName && (
              <div className="text-end hidden xl:block leading-tight">
                <p className="text-xs font-bold text-foreground truncate max-w-[110px]">
                  {resolvedUserName}
                </p>
                {resolvedRoleLabel && (
                  <p className="text-[10px] text-muted-foreground truncate max-w-[110px]">
                    {resolvedRoleLabel}
                  </p>
                )}
              </div>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg shrink-0"
              onClick={handleLogout}
              title={isAr ? "تسجيل الخروج" : "Sign Out"}
            >
              <LogOut className="w-4 h-4" />
            </Button>
          </div>
        )}
      </div>
    </header>
  );
}
