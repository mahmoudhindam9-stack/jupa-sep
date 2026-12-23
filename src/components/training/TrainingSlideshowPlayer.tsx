import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eye,
  FileText,
  Layers,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Repeat,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  type TrainingCourseSection,
  type TrainingLanguage,
  type TrainingSlideItem,
  getSlideImageUrl,
} from "@/shared/data/trainingCatalog";

interface TrainingSlideshowPlayerProps {
  slides: TrainingSlideItem[];
  courses: TrainingCourseSection[];
  lang: TrainingLanguage;
  initialIndex?: number;
  startFullscreen?: boolean;
  onCloseFullscreenOverlay?: () => void;
  onDownloadFile: (url: string, filename: string) => void;
}

const PRESET_SECONDS = [3, 5, 8, 10, 15];

export function TrainingSlideshowPlayer({
  slides,
  courses,
  lang,
  initialIndex = 0,
  startFullscreen = false,
  onCloseFullscreenOverlay,
  onDownloadFile,
}: TrainingSlideshowPlayerProps) {
  const isAr = lang === "ar";
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [currentIndex, setCurrentIndex] = useState(() =>
    Math.min(Math.max(initialIndex, 0), Math.max(slides.length - 1, 0)),
  );
  const [annotated, setAnnotated] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [intervalSeconds, setIntervalSeconds] = useState<number>(6);
  const [customSecondsInput, setCustomSecondsInput] = useState<string>("6");
  const [loopEnabled, setLoopEnabled] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(startFullscreen);
  const [progressPct, setProgressPct] = useState(0);

  // Keep index in bounds when slides array changes (e.g. role filter switch)
  useEffect(() => {
    setCurrentIndex((prev) => {
      if (slides.length === 0) return 0;
      if (prev >= slides.length) return 0;
      return prev;
    });
  }, [slides.length]);

  useEffect(() => {
    if (initialIndex >= 0 && initialIndex < slides.length) {
      setCurrentIndex(initialIndex);
    }
  }, [initialIndex, slides.length]);

  const goNext = useCallback(() => {
    if (slides.length === 0) return;
    setCurrentIndex((prev) => {
      if (prev + 1 < slides.length) return prev + 1;
      if (loopEnabled) return 0;
      setIsPlaying(false);
      return prev;
    });
    setProgressPct(0);
  }, [slides.length, loopEnabled]);

  const goPrev = useCallback(() => {
    if (slides.length === 0) return;
    setCurrentIndex((prev) => {
      if (prev - 1 >= 0) return prev - 1;
      return loopEnabled ? slides.length - 1 : 0;
    });
    setProgressPct(0);
  }, [slides.length, loopEnabled]);

  // Automatic slideshow timer with smooth progress bar
  useEffect(() => {
    if (!isPlaying || slides.length <= 1) {
      setProgressPct(0);
      return;
    }

    const durationMs = Math.max(intervalSeconds, 1) * 1000;
    const startTime = Date.now();

    const tick = window.setInterval(() => {
      const elapsed = Date.now() - startTime;
      const pct = Math.min(100, (elapsed / durationMs) * 100);
      setProgressPct(pct);
      if (elapsed >= durationMs) {
        goNext();
      }
    }, 100);

    return () => window.clearInterval(tick);
  }, [isPlaying, intervalSeconds, currentIndex, slides.length, goNext]);

  // Sync native browser Fullscreen API state
  useEffect(() => {
    const handleFsChange = () => {
      if (!document.fullscreenElement && !startFullscreen) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener("fullscreenchange", handleFsChange);
    return () => document.removeEventListener("fullscreenchange", handleFsChange);
  }, [startFullscreen]);

  const toggleFullscreen = useCallback(async () => {
    if (isFullscreen) {
      if (document.fullscreenElement) {
        await document.exitFullscreen().catch(() => undefined);
      }
      setIsFullscreen(false);
      onCloseFullscreenOverlay?.();
      return;
    }

    setIsFullscreen(true);
    try {
      if (containerRef.current && containerRef.current.requestFullscreen) {
        await containerRef.current.requestFullscreen();
      }
    } catch {
      // Graceful fallback to fixed full-viewport overlay mode inside iframes
    }
  }, [isFullscreen, onCloseFullscreenOverlay]);

  // Keyboard shortcuts (ArrowRight/Left, Space to play/pause, F for fullscreen, Escape to exit)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (isAr) goNext();
        else goPrev();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        if (isAr) goPrev();
        else goNext();
      } else if (e.key === " ") {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        void toggleFullscreen();
      } else if (e.key === "Escape" && isFullscreen) {
        e.preventDefault();
        if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => undefined);
        }
        setIsFullscreen(false);
        onCloseFullscreenOverlay?.();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [goNext, goPrev, isAr, isFullscreen, toggleFullscreen, onCloseFullscreenOverlay]);

  if (slides.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
        {isAr ? "لا توجد شرائح مطابقة للتصفية الحالية." : "No slides match the current filter."}
      </div>
    );
  }

  const activeSlide = slides[currentIndex] || slides[0];
  const activeCourse = courses.find((c) => c.id === activeSlide.roleId);
  const imageUrl = getSlideImageUrl(activeSlide, lang, annotated);
  const title = isAr ? activeSlide.titleAr : activeSlide.titleEn;
  const summary = isAr ? activeSlide.summaryAr : activeSlide.summaryEn;
  const points = isAr ? activeSlide.pointsAr : activeSlide.pointsEn;
  const expectedResult = isAr ? activeSlide.expectedResultAr : activeSlide.expectedResultEn;

  const applyCustomSeconds = (raw: string) => {
    setCustomSecondsInput(raw);
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 120) {
      setIntervalSeconds(Math.round(parsed));
    }
  };

  return (
    <div
      ref={containerRef}
      dir={isAr ? "rtl" : "ltr"}
      data-testid="training-slideshow-player"
      className={cn(
        "rounded-2xl border border-border bg-card shadow-sm overflow-hidden flex flex-col",
        isFullscreen && "fixed inset-0 z-50 rounded-none border-0 bg-background h-screen w-screen",
      )}
    >
      {/* Top Playback, Interval, Fullscreen & Download Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border bg-muted/40 px-4 py-2.5">
        <div className="flex items-center gap-2 flex-wrap">
          <Badge variant="outline" className="font-mono font-black text-xs px-2.5 py-1 bg-background">
            {currentIndex + 1} / {slides.length}
          </Badge>
          {activeCourse && (
            <Badge className={cn("text-xs font-bold border", activeCourse.badgeClass)}>
              {isAr ? activeCourse.titleAr : activeCourse.titleEn}
            </Badge>
          )}
          <span className="font-mono text-[11px] font-bold text-muted-foreground bg-background border border-border rounded-lg px-2 py-0.5">
            {activeSlide.routeBadge}
          </span>
        </div>

        {/* Manual + Auto-Advance Controls */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={goPrev}
            data-testid="slide-prev-btn"
            className="h-8 px-2.5 rounded-xl text-xs font-bold cursor-pointer gap-1"
            title={isAr ? "الشريحة السابقة" : "Previous Slide"}
          >
            {isAr ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
            <span>{isAr ? "السابق" : "Prev"}</span>
          </Button>

          <Button
            type="button"
            size="sm"
            variant={isPlaying ? "destructive" : "default"}
            onClick={() => setIsPlaying((p) => !p)}
            data-testid="slide-autoplay-btn"
            className="h-8 px-3 rounded-xl text-xs font-black cursor-pointer gap-1.5"
          >
            {isPlaying ? <Pause size={14} /> : <Play size={14} />}
            <span>
              {isPlaying
                ? isAr
                  ? "إيقاف العرض التلقائي"
                  : "Pause Auto"
                : isAr
                  ? "عرض تلقائي"
                  : "Auto Play"}
            </span>
          </Button>

          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={goNext}
            data-testid="slide-next-btn"
            className="h-8 px-2.5 rounded-xl text-xs font-bold cursor-pointer gap-1"
            title={isAr ? "الشريحة التالية" : "Next Slide"}
          >
            <span>{isAr ? "التالي" : "Next"}</span>
            {isAr ? <ChevronLeft size={15} /> : <ChevronRight size={15} />}
          </Button>

          {/* Interval Duration Selector */}
          <div className="inline-flex items-center gap-1 rounded-xl border border-border bg-background px-2 py-1 text-xs">
            <Clock size={13} className="text-primary shrink-0" />
            <div className="flex items-center gap-0.5">
              {PRESET_SECONDS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => {
                    setIntervalSeconds(sec);
                    setCustomSecondsInput(String(sec));
                  }}
                  className={cn(
                    "px-1.5 py-0.5 rounded-md font-mono text-[11px] font-bold cursor-pointer transition",
                    intervalSeconds === sec
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  {sec}s
                </button>
              ))}
            </div>
            <Input
              type="number"
              min={1}
              max={120}
              value={customSecondsInput}
              onChange={(e) => applyCustomSeconds(e.target.value)}
              aria-label={isAr ? "مدة الشريحة بالثواني" : "Slide duration in seconds"}
              className="h-6 w-12 px-1.5 text-center font-mono text-[11px] font-bold rounded-md border-border"
            />
          </div>

          <Button
            type="button"
            size="sm"
            variant={loopEnabled ? "secondary" : "ghost"}
            onClick={() => setLoopEnabled((v) => !v)}
            className="h-8 px-2 rounded-xl text-xs font-bold cursor-pointer"
            title={isAr ? "تكرار تلقائي للعرض" : "Loop Slideshow"}
          >
            <Repeat size={14} className={loopEnabled ? "text-primary" : "text-muted-foreground"} />
          </Button>

          {/* Annotated vs Raw toggle */}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setAnnotated((a) => !a)}
            className="h-8 px-2.5 rounded-xl text-xs font-bold cursor-pointer gap-1"
            title={isAr ? "تبديل بين الصورة المرقّمة والخام" : "Toggle Annotated vs Raw Screenshot"}
          >
            <Layers size={13} className="text-primary" />
            <span>
              {annotated
                ? isAr
                  ? "مرقّمة بالأسهم"
                  : "Annotated"
                : isAr
                  ? "صورة خام"
                  : "Raw"}
            </span>
          </Button>

          {/* Download Current Screenshot */}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              onDownloadFile(
                imageUrl,
                `${annotated ? "annotated" : "raw"}_${lang}_${activeSlide.fileName}`,
              )
            }
            className="h-8 px-2.5 rounded-xl text-xs font-bold cursor-pointer gap-1"
            title={isAr ? "تحميل هذه اللقطة" : "Download This Screenshot"}
          >
            <Download size={13} />
            <span className="hidden sm:inline">{isAr ? "تحميل اللقطة" : "Download PNG"}</span>
          </Button>

          {/* Fullscreen Toggle */}
          <Button
            type="button"
            size="sm"
            variant={isFullscreen ? "destructive" : "default"}
            onClick={() => void toggleFullscreen()}
            data-testid="slide-fullscreen-btn"
            className="h-8 px-2.5 rounded-xl text-xs font-bold cursor-pointer gap-1"
            title={isAr ? "ملء الشاشة (F)" : "Fullscreen (F)"}
          >
            {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            <span className="hidden sm:inline">
              {isFullscreen ? (isAr ? "إنهاء ملء الشاشة" : "Exit Fullscreen") : isAr ? "ملء الشاشة" : "Fullscreen"}
            </span>
          </Button>

          {isFullscreen && onCloseFullscreenOverlay && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => void toggleFullscreen()}
              className="h-8 w-8 p-0 rounded-xl cursor-pointer"
              aria-label={isAr ? "إغلاق" : "Close"}
            >
              <X size={16} />
            </Button>
          )}
        </div>
      </div>

      {/* Auto-play Countdown Progress Bar */}
      <div className="h-1 w-full bg-muted overflow-hidden">
        <div
          className="h-full bg-primary transition-all duration-100"
          style={{ width: isPlaying ? `${progressPct}%` : "0%" }}
        />
      </div>

      {/* Main Slide Canvas */}
      <div
        className={cn(
          "grid grid-cols-1 lg:grid-cols-12 gap-4 p-4 flex-1 min-h-0 overflow-y-auto",
          isFullscreen && "p-5",
        )}
      >
        {/* Screenshot Display Area */}
        <div className="lg:col-span-8 flex flex-col gap-2 min-w-0">
          <div className="relative rounded-2xl border border-border bg-slate-950/95 overflow-hidden flex items-center justify-center shadow-inner min-h-[280px] sm:min-h-[380px] lg:min-h-[440px]">
            <img
              src={imageUrl}
              alt={title}
              className={cn(
                "w-full h-auto object-contain select-none",
                isFullscreen ? "max-h-[70vh]" : "max-h-[500px]",
              )}
            />
            {/* Quick side navigation arrows on canvas */}
            <button
              type="button"
              onClick={goPrev}
              aria-label={isAr ? "السابق" : "Previous"}
              className={cn(
                "absolute top-1/2 -translate-y-1/2 h-10 w-10 rounded-full bg-background/85 hover:bg-background text-foreground border border-border shadow-md flex items-center justify-center cursor-pointer transition",
                isAr ? "right-3" : "left-3",
              )}
            >
              {isAr ? <ChevronRight size={20} /> : <ChevronLeft size={20} />}
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label={isAr ? "التالي" : "Next"}
              className={cn(
                "absolute top-1/2 -translate-y-1/2 h-10 w-10 rounded-full bg-background/85 hover:bg-background text-foreground border border-border shadow-md flex items-center justify-center cursor-pointer transition",
                isAr ? "left-3" : "right-3",
              )}
            >
              {isAr ? <ChevronLeft size={20} /> : <ChevronRight size={20} />}
            </button>
          </div>
        </div>

        {/* Slide Guide Panel */}
        <div className="lg:col-span-4 flex flex-col justify-between gap-3 rounded-2xl border border-border bg-muted/25 p-4">
          <div className="space-y-3">
            <div>
              <h2 className="text-base sm:text-lg font-black text-foreground leading-snug">
                {title}
              </h2>
              <p className="mt-1.5 text-xs sm:text-sm text-muted-foreground leading-relaxed">
                {summary}
              </p>
            </div>

            <div className="space-y-2 border-t border-border/70 pt-3">
              <div className="text-xs font-black text-foreground flex items-center gap-1.5">
                <Eye size={14} className="text-primary" />
                <span>{isAr ? "شرح العناصر والخطوات المرقّمة:" : "Numbered Controls & Steps:"}</span>
              </div>
              <ul className="space-y-2">
                {points.map((pt, idx) => (
                  <li
                    key={idx}
                    className="rounded-xl bg-background border border-border/70 px-3 py-2 text-xs text-foreground leading-relaxed font-medium"
                  >
                    {pt}
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/8 p-3 text-xs leading-relaxed">
              <strong className="font-black text-emerald-700 dark:text-emerald-300 block mb-0.5">
                {isAr ? "النتيجة المتوقعة بعد التنفيذ:" : "Expected Result:"}
              </strong>
              <span className="text-foreground">{expectedResult}</span>
            </div>
          </div>

          {/* Direct Section / Document Downloads */}
          {activeCourse && (
            <div className="border-t border-border/70 pt-3 flex flex-wrap gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  onDownloadFile(
                    isAr ? activeCourse.pdfArUrl : activeCourse.pdfEnUrl,
                    `${activeCourse.id}_${lang}.pdf`,
                  )
                }
                className="h-8 px-2.5 text-[11px] font-bold rounded-xl cursor-pointer gap-1 flex-1"
              >
                <FileText size={13} className="text-rose-600" />
                <span>{isAr ? "تحميل الكتيب PDF" : "Download PDF"}</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  onDownloadFile(activeCourse.sectionZipUrl, `${activeCourse.id}_training.zip`)
                }
                className="h-8 px-2.5 text-[11px] font-bold rounded-xl cursor-pointer gap-1 flex-1"
              >
                <Download size={13} className="text-indigo-600" />
                <span>{isAr ? "تحميل القسم ZIP" : "Section ZIP"}</span>
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Thumbnail Strip for Instant Jump */}
      <div className="border-t border-border bg-muted/30 px-4 py-2.5 overflow-x-auto">
        <div className="flex items-center gap-2 min-w-max">
          {slides.map((slide, idx) => {
            const thumbUrl = getSlideImageUrl(slide, lang, annotated);
            const active = idx === currentIndex;
            return (
              <button
                key={slide.id}
                type="button"
                onClick={() => {
                  setCurrentIndex(idx);
                  setProgressPct(0);
                }}
                className={cn(
                  "group relative flex items-center gap-2 rounded-xl border p-1.5 transition cursor-pointer text-right shrink-0 max-w-[200px]",
                  active
                    ? "border-primary bg-primary/10 ring-1 ring-primary/40"
                    : "border-border bg-card hover:border-primary/40",
                )}
              >
                <img
                  src={thumbUrl}
                  alt={isAr ? slide.titleAr : slide.titleEn}
                  className="h-10 w-16 rounded-lg object-cover border border-border/60 shrink-0 bg-slate-900"
                  loading="lazy"
                />
                <div className="min-w-0">
                  <div className="text-[10px] font-mono font-black text-primary">
                    #{idx + 1} • {slide.routeBadge}
                  </div>
                  <div className="text-[11px] font-bold text-foreground truncate">
                    {isAr ? slide.titleAr : slide.titleEn}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
