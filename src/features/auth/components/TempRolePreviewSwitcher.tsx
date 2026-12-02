import React, { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Briefcase,
  Building2,
  Check,
  ChefHat,
  ChevronDown,
  ClipboardList,
  Eye,
  Landmark,
  Package,
  RotateCcw,
  ShieldCheck,
  ShoppingCart,
  Trees,
  UserCheck,
  Users,
  type LucideIcon,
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
import { useSettings } from "@/hooks/use-settings";
import { useToast } from "@/hooks/use-toast";
import {
  notifyPermissionsUpdated,
  PERMISSIONS_UPDATED_EVENT,
} from "@/shared/services/userAuthorization";
import {
  clearTempRolePreview,
  ENABLE_TEMP_ROLE_PREVIEW_SWITCHER,
  getTempRolePreviewPreset,
  setTempRolePreview,
  TEMP_PREVIEW_ROLE_PRESETS,
  type TempPreviewRoleId,
  type TempPreviewRolePreset,
} from "@/features/auth/services/tempRolePreview";

const ROLE_ICONS: Record<TempPreviewRoleId, LucideIcon> = {
  super_admin: ShieldCheck,
  manager: Briefcase,
  accountant: Landmark,
  cashier: ShoppingCart,
  captain: ClipboardList,
  kitchen: ChefHat,
  park_cashier: Trees,
  mall_manager: Building2,
  inventory_keeper: Package,
  hr_manager: Users,
};

/**
 * TEMPORARY DEMO / TRAINING DROPDOWN
 * Renders in the top navbar so presenters can switch between job permission layers
 * and immediately view the application from that employee's perspective.
 */
export function TempRolePreviewSwitcher() {
  const { lang } = useSettings();
  const { toast } = useToast();
  const navigate = useNavigate();
  const isAr = (lang || "ar") === "ar";

  const [activePreset, setActivePreset] = useState<TempPreviewRolePreset | null>(() =>
    getTempRolePreviewPreset(),
  );

  useEffect(() => {
    const sync = () => setActivePreset(getTempRolePreviewPreset());
    window.addEventListener(PERMISSIONS_UPDATED_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(PERMISSIONS_UPDATED_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  if (!ENABLE_TEMP_ROLE_PREVIEW_SWITCHER) {
    return null;
  }

  const handleSelectRole = (preset: TempPreviewRolePreset) => {
    setTempRolePreview(preset.id, notifyPermissionsUpdated);
    setActivePreset(preset);
    navigate({
      to: preset.landingTo as any,
      search: preset.landingSearch ? (preset.landingSearch as any) : undefined,
    });
    toast({
      title: isAr
        ? `تم التبديل إلى منظور: ${preset.labelAr}`
        : `Switched perspective: ${preset.labelEn}`,
      description: isAr ? preset.scopeAr : preset.scopeEn,
    });
  };

  const handleResetToOriginal = () => {
    clearTempRolePreview(notifyPermissionsUpdated);
    setActivePreset(null);
    navigate({ to: "/admin" as any });
    toast({
      title: isAr ? "تمت العودة لحسابك الأصلي" : "Returned to original account",
      description: isAr
        ? "تم إنهاء وضع معاينة الصلاحيات المؤقت واستعادة صلاحياتك الفعلية."
        : "Temporary role preview ended and your real permissions were restored.",
    });
  };

  const ActiveIcon = activePreset ? ROLE_ICONS[activePreset.id] || UserCheck : Eye;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="temp-role-preview-switcher"
          className={`h-8 gap-1.5 px-2.5 text-xs font-bold rounded-lg shrink-0 whitespace-nowrap transition-colors cursor-pointer ${
            activePreset
              ? "border-amber-500/60 bg-amber-500/12 text-amber-800 dark:text-amber-300 hover:bg-amber-500/20"
              : "border-border/80 bg-background/70 text-foreground hover:bg-muted/80"
          }`}
          title={
            isAr
              ? "معاينة البرنامج من منظور وظيفة محددة (أداة مؤقتة للشرح)"
              : "Preview app from a specific job role perspective (temporary demo tool)"
          }
        >
          <ActiveIcon className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate max-w-[115px] sm:max-w-[165px]">
            {activePreset
              ? isAr
                ? `منظور: ${activePreset.labelAr}`
                : `View: ${activePreset.labelEn}`
              : isAr
                ? "معاينة الصلاحيات"
                : "Role Preview"}
          </span>
          <ChevronDown className="w-3.5 h-3.5 opacity-70 shrink-0" />
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align={isAr ? "end" : "start"}
        className="w-72 max-h-[75vh] overflow-y-auto p-1.5"
      >
        <DropdownMenuLabel className="flex items-center justify-between gap-2 px-2 py-1.5">
          <span className="text-[11px] font-bold text-muted-foreground">
            {isAr ? "تبديل منظور الصلاحيات (مؤقت)" : "Switch Role Perspective (Temp)"}
          </span>
          {activePreset && (
            <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
              {isAr ? "نشط" : "Active"}
            </span>
          )}
        </DropdownMenuLabel>

        {activePreset && (
          <>
            <DropdownMenuItem
              onClick={handleResetToOriginal}
              className="gap-2 py-2 cursor-pointer text-xs font-bold rounded-lg text-primary focus:text-primary bg-primary/8"
            >
              <RotateCcw className="w-4 h-4 shrink-0" />
              <span>{isAr ? "العودة لحسابي الأصلي" : "Return to My Real Account"}</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}

        {TEMP_PREVIEW_ROLE_PRESETS.map((preset) => {
          const Icon = ROLE_ICONS[preset.id] || UserCheck;
          const isSelected = activePreset?.id === preset.id;
          return (
            <DropdownMenuItem
              key={preset.id}
              onClick={() => handleSelectRole(preset)}
              className={`gap-2.5 py-2 px-2 cursor-pointer rounded-lg items-start ${
                isSelected ? "bg-primary/10 text-primary font-bold" : ""
              }`}
            >
              <Icon
                className={`w-4 h-4 mt-0.5 shrink-0 ${
                  isSelected ? "text-primary" : "text-muted-foreground"
                }`}
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs font-bold truncate">
                    {isAr ? preset.labelAr : preset.labelEn}
                  </span>
                  {isSelected && <Check className="w-3.5 h-3.5 text-primary shrink-0" />}
                </div>
                <p className="text-[10px] text-muted-foreground truncate mt-0.5">
                  {isAr ? preset.scopeAr : preset.scopeEn}
                </p>
              </div>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
