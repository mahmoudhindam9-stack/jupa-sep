import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  MessageCircle,
  Phone,
  RotateCcw,
  Send,
  SkipForward,
  Store,
  User,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import type { MallShop } from "@/shared/services/erpStore";
import {
  BULK_WHATSAPP_TEMPLATES,
  type BulkWhatsAppTemplateId,
  openWhatsAppConversation,
  personalizeBulkWhatsAppMessage,
  selectBulkWhatsAppRecipients,
} from "@/shared/utils/mallWhatsApp";

interface BulkWhatsAppModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shops: MallShop[];
}

type RecipientProgressStatus = "pending" | "opened" | "skipped";

export function BulkWhatsAppModal({ open, onOpenChange, shops }: BulkWhatsAppModalProps) {
  const { eligible, excluded, totalRentedShops } = useMemo(
    () => selectBulkWhatsAppRecipients(shops),
    [shops],
  );

  const [selectedTemplateId, setSelectedTemplateId] = useState<BulkWhatsAppTemplateId>(
    "upcoming_rent_reminder",
  );
  const [messageText, setMessageText] = useState<string>(BULK_WHATSAPP_TEMPLATES[0].body);
  const [includedMap, setIncludedMap] = useState<Record<string, boolean>>({});
  const [statusMap, setStatusMap] = useState<Record<string, RecipientProgressStatus>>({});
  const [previewShopId, setPreviewShopId] = useState<string>("");
  const [showExcludedDetails, setShowExcludedDetails] = useState(false);

  // Sync eligible recipients whenever the dialog opens or shop list updates
  useEffect(() => {
    if (!open) return;
    setIncludedMap((prev) => {
      const next: Record<string, boolean> = {};
      for (const r of eligible) {
        next[r.shop.id] = prev[r.shop.id] !== undefined ? prev[r.shop.id] : true;
      }
      return next;
    });
    setStatusMap((prev) => {
      const next: Record<string, RecipientProgressStatus> = {};
      for (const r of eligible) {
        next[r.shop.id] = prev[r.shop.id] || "pending";
      }
      return next;
    });
    if (eligible.length > 0) {
      setPreviewShopId((current) =>
        eligible.some((r) => r.shop.id === current) ? current : eligible[0].shop.id,
      );
    } else {
      setPreviewShopId("");
    }
  }, [open, eligible]);

  const handleTemplateSelect = (templateId: BulkWhatsAppTemplateId) => {
    setSelectedTemplateId(templateId);
    const found = BULK_WHATSAPP_TEMPLATES.find((t) => t.id === templateId);
    if (found) {
      setMessageText(found.body);
    }
  };

  const insertPlaceholder = (token: "{tenant_name}" | "{shop_number}") => {
    setMessageText((prev) => (prev.endsWith(" ") || prev.length === 0 ? `${prev}${token}` : `${prev} ${token}`));
  };

  const selectedRecipients = useMemo(
    () => eligible.filter((r) => includedMap[r.shop.id] !== false),
    [eligible, includedMap],
  );

  const openedCount = useMemo(
    () =>
      selectedRecipients.filter((r) => statusMap[r.shop.id] === "opened").length,
    [selectedRecipients, statusMap],
  );

  const skippedCount = useMemo(
    () =>
      eligible.filter((r) => includedMap[r.shop.id] === false || statusMap[r.shop.id] === "skipped")
        .length,
    [eligible, includedMap, statusMap],
  );

  const nextPendingRecipient = useMemo(
    () =>
      selectedRecipients.find(
        (r) => (statusMap[r.shop.id] || "pending") === "pending",
      ) || null,
    [selectedRecipients, statusMap],
  );

  const activePreviewRecipient = useMemo(() => {
    if (previewShopId) {
      const found = eligible.find((r) => r.shop.id === previewShopId);
      if (found) return found;
    }
    return nextPendingRecipient || selectedRecipients[0] || eligible[0] || null;
  }, [previewShopId, eligible, nextPendingRecipient, selectedRecipients]);

  const previewMessage = useMemo(() => {
    if (!activePreviewRecipient) return messageText;
    return personalizeBulkWhatsAppMessage(messageText, {
      tenantName: activePreviewRecipient.tenantName,
      shopNumber: activePreviewRecipient.shopNumber,
    });
  }, [messageText, activePreviewRecipient]);

  const processedSelectedCount = useMemo(
    () =>
      selectedRecipients.filter((r) => {
        const st = statusMap[r.shop.id];
        return st === "opened" || st === "skipped";
      }).length,
    [selectedRecipients, statusMap],
  );

  const progressPercent =
    selectedRecipients.length > 0
      ? Math.round((processedSelectedCount / selectedRecipients.length) * 100)
      : 0;

  const handleOpenRecipientWhatsApp = (shopId: string) => {
    const recipient = eligible.find((r) => r.shop.id === shopId);
    if (!recipient) return;
    if (!messageText.trim()) {
      toast.error("يرجى كتابة نص الرسالة قبل فتح واتساب.");
      return;
    }

    const personalized = personalizeBulkWhatsAppMessage(messageText, {
      tenantName: recipient.tenantName,
      shopNumber: recipient.shopNumber,
    });

    openWhatsAppConversation(recipient.cleanPhone, personalized);
    setStatusMap((prev) => ({ ...prev, [shopId]: "opened" }));

    // Move preview pointer to the next pending recipient for seamless sequential sending
    const remaining = selectedRecipients.find(
      (r) => r.shop.id !== shopId && (statusMap[r.shop.id] || "pending") === "pending",
    );
    if (remaining) {
      setPreviewShopId(remaining.shop.id);
    }

    toast.info(`تم فتح محادثة واتساب للمستأجر ${recipient.tenantName} (محل #${recipient.shopNumber})`, {
      description: "يرجى الضغط على زر الإرسال داخل تطبيق واتساب لإتمام الإرسال.",
    });
  };

  const handleSkipRecipient = (shopId: string) => {
    setStatusMap((prev) => ({ ...prev, [shopId]: "skipped" }));
    const remaining = selectedRecipients.find(
      (r) => r.shop.id !== shopId && (statusMap[r.shop.id] || "pending") === "pending",
    );
    if (remaining) {
      setPreviewShopId(remaining.shop.id);
    }
  };

  const handleToggleInclude = (shopId: string, checked: boolean) => {
    setIncludedMap((prev) => ({ ...prev, [shopId]: checked }));
    if (checked) {
      setStatusMap((prev) => ({
        ...prev,
        [shopId]: prev[shopId] === "skipped" ? "pending" : prev[shopId] || "pending",
      }));
    }
  };

  const handleSelectAll = (checked: boolean) => {
    const next: Record<string, boolean> = {};
    for (const r of eligible) {
      next[r.shop.id] = checked;
    }
    setIncludedMap(next);
  };

  const handleResetProgress = () => {
    const next: Record<string, RecipientProgressStatus> = {};
    for (const r of eligible) {
      next[r.shop.id] = "pending";
    }
    setStatusMap(next);
    if (eligible.length > 0) {
      setPreviewShopId(eligible[0].shop.id);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="w-[96vw] max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl p-0"
        dir="rtl"
      >
        <DialogHeader className="p-5 pb-4 border-b border-border/70 bg-emerald-500/5 text-right">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
                <MessageCircle size={20} />
              </div>
              <div>
                <DialogTitle className="text-base sm:text-lg font-black text-foreground">
                  رسائل واتساب جماعية للمستأجرين (Bulk WhatsApp Messages)
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground font-semibold mt-0.5">
                  تحديد تلقائي للمحلات ذات العقود السارية مع أرقام هواتف صالحة، وتخصيص الرسائل بالتسلسل عبر WhatsApp.
                </DialogDescription>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <Badge className="bg-emerald-600 text-white font-bold text-xs px-2.5 py-1">
                <Users size={13} className="ml-1" />
                المؤهلون للإرسال: {eligible.length} من {totalRentedShops} عقد سارٍ
              </Badge>
              {excluded.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowExcludedDetails((v) => !v)}
                  className="text-[11px] font-bold text-amber-700 dark:text-amber-400 bg-amber-500/10 border border-amber-500/25 rounded-full px-2.5 py-1 cursor-pointer hover:bg-amber-500/20 transition"
                >
                  مستبعدون ({excluded.length}) {showExcludedDetails ? "▲" : "▼"}
                </button>
              )}
            </div>
          </div>
        </DialogHeader>

        <div className="p-5 space-y-5">
          {/* Excluded shops summary if expanded */}
          {showExcludedDetails && excluded.length > 0 && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs space-y-1.5">
              <div className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                <AlertCircle size={14} />
                <span>عقود تم استبعادها تلقائياً من الإرسال:</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-32 overflow-y-auto pt-1">
                {excluded.map((item) => (
                  <div
                    key={item.shop.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-background/80 border border-border/60 px-2.5 py-1.5"
                  >
                    <span className="font-bold text-foreground truncate">
                      #{item.shop.shop_number} — {item.shop.tenant_name || "بدون اسم"}
                    </span>
                    <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 shrink-0">
                      {item.reason === "expired_contract" ? "عقد منتهي" : "رقم هاتف غير صالح"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Honest WhatsApp workflow notice */}
          <div className="rounded-xl border border-sky-500/25 bg-sky-500/5 px-3.5 py-2.5 text-xs text-foreground flex items-start gap-2.5">
            <AlertCircle size={16} className="text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              <strong className="font-black">آلية الإرسال الموثوقة عبر واتساب:</strong> يقوم النظام بفتح محادثة واتساب لكل مستأجر بالتسلسل مع تجهيز الرسالة المخصصة باسمه ورقم محله؛{" "}
              <span className="underline font-bold">
                ويظل مطلوباً منك الضغط على زر «إرسال / Send» داخل واتساب
              </span>{" "}
              لإتمام التسليم الفعلي.
            </p>
          </div>

          {eligible.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border p-8 text-center space-y-2">
              <Phone size={32} className="mx-auto text-muted-foreground" />
              <p className="font-black text-sm text-foreground">
                لا يوجد مستأجرون مؤهلون للإرسال حالياً
              </p>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                تأكد من وجود عقود إيجار سارية (حالة المحل «مؤجر» ولم ينتهِ تاريخ العقد) مع تسجيل أرقام هواتف صالحة في بيانات المحلات.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Right Column (RTL): Templates, Editor & Live Preview */}
              <div className="lg:col-span-7 space-y-4">
                <div className="space-y-2">
                  <label className="text-xs font-black text-foreground block">
                    1. اختر قالب الرسالة (أو رسالة مخصصة)
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {BULK_WHATSAPP_TEMPLATES.map((tpl) => {
                      const isActive = selectedTemplateId === tpl.id;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => handleTemplateSelect(tpl.id)}
                          data-testid={`wa-template-${tpl.id}`}
                          className={`text-right rounded-xl border p-2.5 transition cursor-pointer ${
                            isActive
                              ? "border-emerald-600 bg-emerald-500/10 ring-1 ring-emerald-600/40"
                              : "border-border bg-card hover:border-emerald-500/40"
                          }`}
                        >
                          <div className="font-black text-xs text-foreground">{tpl.titleEn}</div>
                          <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                            {tpl.titleAr}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Editable Message Composer */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="text-xs font-black text-foreground">
                      2. نص الرسالة (قابل للتعديل قبل الإرسال)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-muted-foreground font-semibold">
                        إدراج متغير:
                      </span>
                      <button
                        type="button"
                        onClick={() => insertPlaceholder("{tenant_name}")}
                        className="rounded-lg border border-border bg-muted/60 hover:bg-primary/10 hover:text-primary px-2 py-0.5 text-[11px] font-mono font-bold cursor-pointer transition"
                      >
                        {"{tenant_name}"}
                      </button>
                      <button
                        type="button"
                        onClick={() => insertPlaceholder("{shop_number}")}
                        className="rounded-lg border border-border bg-muted/60 hover:bg-primary/10 hover:text-primary px-2 py-0.5 text-[11px] font-mono font-bold cursor-pointer transition"
                      >
                        {"{shop_number}"}
                      </button>
                    </div>
                  </div>
                  <Textarea
                    dir="ltr"
                    rows={4}
                    value={messageText}
                    onChange={(e) => setMessageText(e.target.value)}
                    placeholder="Write your WhatsApp message using {tenant_name} and {shop_number}..."
                    className="rounded-xl text-xs sm:text-sm font-medium leading-relaxed"
                    data-testid="bulk-whatsapp-message-input"
                  />
                </div>

                {/* Personalized Live Preview */}
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-black text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                      <MessageCircle size={14} />
                      معاينة الرسالة المخصصة للمستأجر:
                    </span>
                    {activePreviewRecipient && (
                      <Badge variant="outline" className="text-[11px] font-bold bg-background">
                        محل #{activePreviewRecipient.shopNumber} — {activePreviewRecipient.tenantName}
                      </Badge>
                    )}
                  </div>
                  <div
                    dir="ltr"
                    data-testid="bulk-whatsapp-preview"
                    className="rounded-xl bg-background border border-border/80 p-3 text-xs sm:text-sm text-foreground whitespace-pre-wrap leading-relaxed shadow-2xs"
                  >
                    {previewMessage || "—"}
                  </div>
                </div>

                {/* Sending Progress Bar */}
                <div className="rounded-xl border border-border bg-muted/30 p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="text-foreground">
                      تقدم الفتح التسلسلي في واتساب ({processedSelectedCount} / {selectedRecipients.length})
                    </span>
                    <span className="font-mono text-emerald-700 dark:text-emerald-400">
                      {progressPercent}%
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-muted overflow-hidden border border-border/60">
                    <div
                      className="h-full bg-emerald-600 transition-all duration-300"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground flex-wrap gap-2">
                    <span>تم فتح واتساب: {openedCount}</span>
                    <span>متبقي: {Math.max(selectedRecipients.length - processedSelectedCount, 0)}</span>
                    <span>تم تخطيه / غير محدد: {skippedCount}</span>
                  </div>
                </div>
              </div>

              {/* Left Column (RTL): Eligible Recipients Queue */}
              <div className="lg:col-span-5 flex flex-col rounded-2xl border border-border bg-card overflow-hidden">
                <div className="p-3 border-b border-border/70 bg-muted/30 flex items-center justify-between gap-2">
                  <div className="text-xs font-black text-foreground">
                    المستلمون المؤهلون ({selectedRecipients.length} / {eligible.length})
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleSelectAll(true)}
                      className="h-7 px-2 text-[11px] font-bold cursor-pointer"
                    >
                      تحديد الكل
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleSelectAll(false)}
                      className="h-7 px-2 text-[11px] font-bold cursor-pointer"
                    >
                      إلغاء الكل
                    </Button>
                  </div>
                </div>

                <div className="divide-y divide-border/60 max-h-[380px] overflow-y-auto">
                  {eligible.map((recipient) => {
                    const isIncluded = includedMap[recipient.shop.id] !== false;
                    const status = statusMap[recipient.shop.id] || "pending";
                    const isPreviewed = activePreviewRecipient?.shop.id === recipient.shop.id;

                    return (
                      <div
                        key={recipient.shop.id}
                        onClick={() => setPreviewShopId(recipient.shop.id)}
                        className={`p-3 transition cursor-pointer flex flex-col gap-2 ${
                          isPreviewed ? "bg-emerald-500/8" : "hover:bg-muted/30"
                        } ${!isIncluded ? "opacity-60" : ""}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0">
                            <Checkbox
                              checked={isIncluded}
                              onCheckedChange={(val) =>
                                handleToggleInclude(recipient.shop.id, val === true)
                              }
                              onClick={(e) => e.stopPropagation()}
                              className="mt-0.5"
                              aria-label={`تضمين المستأجر ${recipient.tenantName}`}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="inline-flex items-center gap-1 text-xs font-black text-foreground">
                                  <Store size={12} className="text-indigo-600" />#{recipient.shopNumber}
                                </span>
                                <span className="text-xs font-bold text-foreground truncate">
                                  {recipient.tenantName}
                                </span>
                              </div>
                              <div className="text-[11px] font-mono text-muted-foreground flex items-center gap-1 mt-0.5">
                                <Phone size={11} />
                                <span dir="ltr">+{recipient.cleanPhone}</span>
                              </div>
                            </div>
                          </div>

                          <div className="shrink-0">
                            {status === "opened" && (
                              <Badge className="bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-[10px] font-bold">
                                <CheckCircle2 size={11} className="ml-1" />
                                فُتح في واتساب
                              </Badge>
                            )}
                            {status === "skipped" && (
                              <Badge variant="secondary" className="text-[10px] font-bold">
                                تم التخطي
                              </Badge>
                            )}
                            {status === "pending" && isIncluded && (
                              <Badge variant="outline" className="text-[10px] font-bold">
                                في الانتظار
                              </Badge>
                            )}
                          </div>
                        </div>

                        {isIncluded && (
                          <div
                            className="flex items-center justify-end gap-1.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => handleSkipRecipient(recipient.shop.id)}
                              className="h-7 px-2 text-[11px] font-bold rounded-lg cursor-pointer"
                            >
                              <SkipForward size={12} className="ml-1" />
                              تخطي
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => handleOpenRecipientWhatsApp(recipient.shop.id)}
                              className="h-7 px-2.5 text-[11px] font-bold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                            >
                              <ExternalLink size={12} className="ml-1" />
                              {status === "opened" ? "فتح مجدداً" : "فتح واتساب"}
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="p-4 border-t border-border/70 bg-muted/20 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleResetProgress}
              disabled={eligible.length === 0}
              className="rounded-xl text-xs font-bold cursor-pointer"
            >
              <RotateCcw size={13} className="ml-1" />
              إعادة تعيين التقدم
            </Button>
            {nextPendingRecipient && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handleSkipRecipient(nextPendingRecipient.shop.id)}
                className="rounded-xl text-xs font-bold cursor-pointer"
              >
                <SkipForward size={13} className="ml-1" />
                تخطي الحالي (#{nextPendingRecipient.shopNumber})
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2 justify-end flex-wrap">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              className="rounded-xl text-xs font-bold cursor-pointer"
            >
              إغلاق
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!nextPendingRecipient || !messageText.trim()}
              onClick={() => {
                if (nextPendingRecipient) {
                  handleOpenRecipientWhatsApp(nextPendingRecipient.shop.id);
                }
              }}
              data-testid="bulk-whatsapp-open-next"
              className="rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer gap-1.5"
            >
              <Send size={13} />
              {nextPendingRecipient
                ? `فتح واتساب للمستأجر التالي (#${nextPendingRecipient.shopNumber} - ${nextPendingRecipient.tenantName})`
                : "اكتمل فتح جميع المحادثات المحددة"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
