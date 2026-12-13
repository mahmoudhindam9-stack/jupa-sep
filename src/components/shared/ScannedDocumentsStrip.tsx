import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Eye,
  FileText,
  Maximize2,
  Printer,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { translator } from "@/shared/services/translationService";
import {
  createScannedPageFromDataUrl,
  type ScannedPageItem,
} from "@/shared/services/documentScannerService";
import { printRawHtml } from "@/shared/utils/printAccountingDocument";
import { DocumentScannerModal } from "./DocumentScannerModal";

export interface DocumentReviewItem {
  id: string;
  name: string;
  dataUrl: string;
  mimeType?: string;
}

export interface ScannedDocumentsStripProps {
  items: DocumentReviewItem[];
  onChangeItems: (nextItems: DocumentReviewItem[]) => void;
  documentContextLabel?: string;
  allowMultiPage?: boolean;
  compact?: boolean;
}

/**
 * Displays finished scanned/uploaded document pages right on the screen with
 * full-page Lightbox Viewer (Portal z-[9999]), Save/Download, Print, Edit (re-opens Full-Page Scanner Studio), and Delete controls.
 */
export const ScannedDocumentsStrip: React.FC<ScannedDocumentsStripProps> = ({
  items,
  onChangeItems,
  documentContextLabel,
  allowMultiPage = true,
  compact = false,
}) => {
  const [isEn, setIsEn] = useState(() => translator.getLanguage() === "en");
  const [viewingIndex, setViewingIndex] = useState<number | null>(null);
  const [zoomPercent, setZoomPercent] = useState<number>(100);
  const [isEditStudioOpen, setIsEditStudioOpen] = useState(false);

  useEffect(() => {
    return translator.subscribe((nextLang) => {
      setIsEn(nextLang === "en");
    });
  }, []);

  const scannerInitialPages = useMemo<ScannedPageItem[]>(
    () =>
      items.map((item, idx) =>
        createScannedPageFromDataUrl(item.dataUrl, {
          id: item.id,
          name: item.name,
          mimeType: item.mimeType,
          pageNumber: idx + 1,
        }),
      ),
    [items],
  );

  if (items.length === 0) return null;

  const handleDownload = (item: DocumentReviewItem, idx: number) => {
    const a = document.createElement("a");
    a.href = item.dataUrl;
    a.download = item.name || `document-${idx + 1}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handlePrintPage = (item: DocumentReviewItem) => {
    const safeTitle = String(item.name || "Scanned Document").replace(/[<>"]/g, "");
    printRawHtml(
      `<!DOCTYPE html><html><head><meta charset="utf-8" /><title>${safeTitle}</title><style>@page{margin:8mm;}body{margin:0;display:flex;justify-content:center;align-items:center;background:#fff;}img{max-width:100%;max-height:96vh;object-fit:contain;}</style></head><body><img src="${item.dataUrl}" alt="${safeTitle}" /></body></html>`,
      { title: safeTitle },
    );
  };

  const handleDelete = (idx: number) => {
    const next = items.filter((_, i) => i !== idx);
    onChangeItems(next);
    if (viewingIndex !== null) {
      if (next.length === 0) setViewingIndex(null);
      else if (viewingIndex >= next.length) setViewingIndex(next.length - 1);
    }
  };

  const activeViewItem = viewingIndex !== null ? items[viewingIndex] : null;

  return (
    <>
      <div className={`space-y-2 ${compact ? "pt-1.5" : "pt-2"}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-foreground font-mono tabular-nums">
            {isEn
              ? `Attached Pages (${items.length})`
              : `الأوراق والمستندات المرفقة (${items.length})`}
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsEditStudioOpen(true);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-teal-600/35 bg-teal-500/10 px-2.5 py-1 text-[11px] font-extrabold text-teal-800 dark:text-teal-300 hover:bg-teal-500/20 cursor-pointer"
          >
            <Edit3 className="h-3 w-3" />
            <span>{isEn ? "Edit / Add Pages" : "تعديل أو إضافة أوراق"}</span>
          </button>
        </div>

        <div
          className={`grid gap-2 ${
            compact
              ? "grid-cols-2 sm:grid-cols-3"
              : "grid-cols-2 sm:grid-cols-3 md:grid-cols-4"
          }`}
        >
          {items.map((item, idx) => {
            const isImg =
              (item.mimeType && item.mimeType.startsWith("image/")) ||
              item.dataUrl.startsWith("data:image");
            return (
              <div
                key={item.id || `${idx}-${item.name}`}
                className="flex flex-col overflow-hidden rounded-xl border border-border bg-background"
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setZoomPercent(100);
                    setViewingIndex(idx);
                  }}
                  className="relative aspect-[4/3] w-full bg-muted/30 flex items-center justify-center overflow-hidden cursor-pointer group"
                  title={isEn ? "View full page" : "عرض الورقة بملء الصفحة"}
                >
                  {isImg ? (
                    <img
                      src={item.dataUrl}
                      alt={item.name}
                      className="h-full w-full object-cover transition-transform group-hover:scale-[1.02]"
                    />
                  ) : (
                    <FileText className="h-7 w-7 text-teal-700" />
                  )}
                </button>
                <div className="flex items-center justify-between gap-1 border-t border-border px-2 py-1.5">
                  <span className="text-[10px] font-bold text-foreground truncate font-mono tabular-nums">
                    {isEn ? `P.${idx + 1}` : `ورقة ${idx + 1}`}
                  </span>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setZoomPercent(100);
                        setViewingIndex(idx);
                      }}
                      className="rounded p-1 text-slate-600 dark:text-slate-300 hover:bg-muted cursor-pointer"
                      title={isEn ? "View full page" : "عرض بملء الصفحة"}
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        handleDownload(item, idx);
                      }}
                      className="rounded p-1 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 cursor-pointer"
                      title={isEn ? "Save / Download" : "حفظ / تنزيل"}
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setIsEditStudioOpen(true);
                      }}
                      className="rounded p-1 text-teal-700 dark:text-teal-400 hover:bg-teal-500/10 cursor-pointer"
                      title={isEn ? "Edit" : "تعديل"}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        handleDelete(idx);
                      }}
                      className="rounded p-1 text-rose-600 hover:bg-rose-500/10 cursor-pointer"
                      title={isEn ? "Delete" : "حذف"}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Full-Page Lightbox Viewer via document.body Portal */}
      {activeViewItem && viewingIndex !== null && typeof document !== "undefined"
        ? createPortal(
            <div
              dir={isEn ? "ltr" : "rtl"}
              lang={isEn ? "en" : "ar"}
              className="fixed inset-0 z-[9999] flex h-screen w-screen flex-col overflow-hidden bg-slate-950 text-foreground pointer-events-auto"
              onMouseDown={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-4 py-2.5 shrink-0">
                <span className="text-xs sm:text-sm font-black text-foreground font-mono tabular-nums truncate">
                  {activeViewItem.name} · ({viewingIndex + 1} / {items.length})
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {items.length > 1 && (
                    <>
                      <button
                        type="button"
                        disabled={viewingIndex <= 0}
                        onClick={() => {
                          setZoomPercent(100);
                          setViewingIndex((i) => (i !== null ? Math.max(0, i - 1) : 0));
                        }}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background disabled:opacity-40 cursor-pointer"
                      >
                        {isEn ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                      </button>
                      <button
                        type="button"
                        disabled={viewingIndex >= items.length - 1}
                        onClick={() => {
                          setZoomPercent(100);
                          setViewingIndex((i) =>
                            i !== null ? Math.min(items.length - 1, i + 1) : 0,
                          );
                        }}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background disabled:opacity-40 cursor-pointer"
                      >
                        {isEn ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
                      </button>
                    </>
                  )}
                  {activeViewItem.dataUrl.startsWith("data:image") && (
                    <>
                      <button
                        type="button"
                        onClick={() => setZoomPercent((z) => Math.max(50, z - 25))}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background hover:bg-muted cursor-pointer"
                        title={isEn ? "Zoom out" : "تصغير"}
                      >
                        <ZoomOut className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setZoomPercent(100)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-background px-2 font-mono text-[11px] font-bold hover:bg-muted cursor-pointer tabular-nums"
                      >
                        <Maximize2 className="h-3 w-3" />
                        <span>{zoomPercent === 100 ? (isEn ? "Full Page" : "ملء الصفحة") : `${zoomPercent}%`}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setZoomPercent((z) => Math.min(250, z + 25))}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background hover:bg-muted cursor-pointer"
                        title={isEn ? "Zoom in" : "تكبير"}
                      >
                        <ZoomIn className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDownload(activeViewItem, viewingIndex)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-xs font-bold hover:bg-muted cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{isEn ? "Save" : "حفظ"}</span>
                  </button>
                  {activeViewItem.dataUrl.startsWith("data:image") && (
                    <button
                      type="button"
                      onClick={() => handlePrintPage(activeViewItem)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-xs font-bold hover:bg-muted cursor-pointer"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      <span>{isEn ? "Print" : "طباعة"}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setViewingIndex(null);
                      setIsEditStudioOpen(true);
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-teal-600/40 bg-teal-500/10 px-2.5 text-xs font-bold text-teal-800 dark:text-teal-300 hover:bg-teal-500/20 cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>{isEn ? "Edit" : "تعديل"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(viewingIndex)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 text-xs font-bold text-rose-700 hover:bg-rose-500/20 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>{isEn ? "Delete" : "حذف"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewingIndex(null)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background hover:bg-muted cursor-pointer"
                    aria-label={isEn ? "Close viewer" : "إغلاق العارض"}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="flex flex-1 min-h-0 items-center justify-center overflow-auto bg-slate-950 p-2 sm:p-4">
                {activeViewItem.dataUrl.startsWith("data:image") ? (
                  <img
                    src={activeViewItem.dataUrl}
                    alt={activeViewItem.name}
                    style={
                      zoomPercent === 100
                        ? undefined
                        : {
                            width: `${zoomPercent}%`,
                            maxWidth: "none",
                            maxHeight: "none",
                          }
                    }
                    className={
                      zoomPercent === 100
                        ? "h-full w-full max-h-full max-w-full rounded object-contain bg-white shadow-2xl"
                        : "rounded object-contain bg-white shadow-2xl"
                    }
                  />
                ) : (
                  <div className="text-center space-y-3 p-8 text-white">
                    <FileText className="mx-auto h-12 w-12 text-teal-400" />
                    <p className="text-sm font-bold">{activeViewItem.name}</p>
                  </div>
                )}
              </div>
            </div>,
            document.body,
          )
        : null}

      {/* Re-open Full-Page Scanner Studio for Editing / Adding More Pages */}
      <DocumentScannerModal
        open={isEditStudioOpen}
        onClose={() => setIsEditStudioOpen(false)}
        initialPages={scannerInitialPages}
        autoScanOnOpen={false}
        allowMultiPage={allowMultiPage}
        documentContextLabel={documentContextLabel}
        onFinish={(updatedPages) => {
          onChangeItems(
            updatedPages.map((p) => ({
              id: p.id,
              name: p.name,
              dataUrl: p.dataUrl,
              mimeType: p.mimeType,
            })),
          );
        }}
      />
    </>
  );
};
