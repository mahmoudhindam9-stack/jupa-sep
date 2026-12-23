import React, { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, useLocation, useNavigate } from "@tanstack/react-router";
import {
  Archive,
  BookOpen,
  ClipboardCheck,
  Download,
  Eye,
  FileArchive,
  FileSpreadsheet,
  FileText,
  Film,
  GraduationCap,
  Image as ImageIcon,
  Languages,
  Layers,
  Maximize2,
  Minimize2,
  Play,
  Presentation,
  Search,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { extractTabParam, useSyncedSubTab } from "@/components/navigation/navigationRegistry";
import {
  ALL_TRAINING_SLIDES,
  FULL_TRAINING_ZIP_URL,
  TRAINING_COURSES,
  TRAINING_README_URL,
  type TrainingLanguage,
  type TrainingRoleId,
  getSlideImageUrl,
} from "@/shared/data/trainingCatalog";
import { TrainingSlideshowPlayer } from "@/components/training/TrainingSlideshowPlayer";
import { TrainingExamsHub } from "@/components/training/TrainingExamsHub";
import { useSettings } from "@/hooks/use-settings";

export const Route = createFileRoute("/admin/training")({
  head: () => ({ meta: [{ title: "التدريب والاختبارات العملية" }] }),
  component: TrainingCenterPage,
});

type TrainingSectionTab = "slides" | "documents" | "videos" | "screenshots" | "exams";

function resolveTrainingTab(raw?: string | null): TrainingSectionTab {
  if (raw === "exams" || raw === "tests" || raw === "simulation") return "exams";
  if (raw === "documents" || raw === "pdfs" || raw === "pptx") return "documents";
  if (raw === "videos") return "videos";
  if (raw === "screenshots" || raw === "gallery") return "screenshots";
  return "slides";
}

function triggerDirectDownload(url: string, filename: string, isAr?: boolean) {
  if (typeof document === "undefined") return;
  const resolveAr =
    typeof isAr === "boolean"
      ? isAr
      : typeof localStorage !== "undefined"
        ? localStorage.getItem("app_lang") !== "en"
        : true;
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener noreferrer";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  toast.success(resolveAr ? `بدأ تحميل الملف: ${filename}` : `Downloading: ${filename}`);
}

function TrainingCenterPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { lang: appLang } = useSettings();
  const tabParam = extractTabParam(location.search, (location as any).searchStr);

  const [activeTab, setActiveTab] = useState<TrainingSectionTab>(() =>
    resolveTrainingTab(tabParam),
  );
  const [materialLang, setMaterialLang] = useState<TrainingLanguage>(
    appLang === "en" ? "en" : "ar",
  );
  const [selectedRole, setSelectedRole] = useState<TrainingRoleId | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [galleryAnnotated, setGalleryAnnotated] = useState(true);

  useEffect(() => {
    setMaterialLang(appLang === "en" ? "en" : "ar");
  }, [appLang]);

  // Fullscreen slideshow lightbox launched from screenshot gallery
  const [lightboxSlideIndex, setLightboxSlideIndex] = useState<number | null>(null);

  // Live PDF preview state
  const [previewPdfCourseId, setPreviewPdfCourseId] = useState<TrainingRoleId>("01_Manager");
  const [isPdfFullscreen, setIsPdfFullscreen] = useState(false);
  const pdfFrameContainerRef = useRef<HTMLDivElement | null>(null);

  // Live Video player state
  const [activeVideoCourseId, setActiveVideoCourseId] = useState<TrainingRoleId>("01_Manager");

  useEffect(() => {
    setActiveTab(resolveTrainingTab(tabParam));
  }, [tabParam]);

  useSyncedSubTab("/admin/training", activeTab, setActiveTab as any, "slides");

  // Sync selected video/PDF when a single role is chosen
  useEffect(() => {
    if (selectedRole !== "all") {
      setPreviewPdfCourseId(selectedRole);
      setActiveVideoCourseId(selectedRole);
    }
  }, [selectedRole]);

  const isAr = materialLang === "ar";
  const handleDownloadFile = (url: string, filename: string) =>
    triggerDirectDownload(url, filename, isAr);

  const filteredCourses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return TRAINING_COURSES.filter((course) => {
      if (selectedRole !== "all" && course.id !== selectedRole) return false;
      if (!q) return true;
      return (
        course.titleAr.toLowerCase().includes(q) ||
        course.titleEn.toLowerCase().includes(q) ||
        course.subtitleAr.toLowerCase().includes(q) ||
        course.subtitleEn.toLowerCase().includes(q) ||
        course.slides.some(
          (s) =>
            s.titleAr.toLowerCase().includes(q) ||
            s.titleEn.toLowerCase().includes(q) ||
            s.routeBadge.toLowerCase().includes(q),
        )
      );
    });
  }, [selectedRole, searchQuery]);

  const filteredSlides = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return ALL_TRAINING_SLIDES.filter((slide) => {
      if (selectedRole !== "all" && slide.roleId !== selectedRole) return false;
      if (!q) return true;
      return (
        slide.titleAr.toLowerCase().includes(q) ||
        slide.titleEn.toLowerCase().includes(q) ||
        slide.summaryAr.toLowerCase().includes(q) ||
        slide.summaryEn.toLowerCase().includes(q) ||
        slide.routeBadge.toLowerCase().includes(q) ||
        slide.fileName.toLowerCase().includes(q)
      );
    });
  }, [selectedRole, searchQuery]);

  const activePdfCourse =
    TRAINING_COURSES.find((c) => c.id === previewPdfCourseId) || TRAINING_COURSES[0];
  const activePdfUrl = isAr ? activePdfCourse.pdfArUrl : activePdfCourse.pdfEnUrl;

  const activeVideoCourse =
    TRAINING_COURSES.find((c) => c.id === activeVideoCourseId) || TRAINING_COURSES[0];

  const togglePdfFullscreen = async () => {
    if (isPdfFullscreen) {
      if (document.fullscreenElement) {
        await document.exitFullscreen().catch(() => undefined);
      }
      setIsPdfFullscreen(false);
      return;
    }
    setIsPdfFullscreen(true);
    try {
      if (pdfFrameContainerRef.current?.requestFullscreen) {
        await pdfFrameContainerRef.current.requestFullscreen();
      }
    } catch {
      // Fallback to fixed overlay
    }
  };

  useEffect(() => {
    const onFs = () => {
      if (!document.fullscreenElement) setIsPdfFullscreen(false);
    };
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const switchTab = (next: TrainingSectionTab) => {
    setActiveTab(next);
    navigate({ to: "/admin/training" as any, search: { tab: next } as any });
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-12 pt-3" dir={isAr ? "rtl" : "ltr"}>
      {/* Header Command Banner */}
      <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-violet-500/12 text-violet-600 dark:text-violet-400 border border-violet-500/25">
              <GraduationCap size={22} />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-black text-foreground">
                {isAr ? "مركز التدريب وتأهيل الموظفين" : "Staff Visual Training Center"}
              </h1>
              <p className="text-xs text-muted-foreground font-semibold mt-0.5">
                {isAr
                  ? "6 دورات كاملة للأدوار الوظيفية • 12 عرض PowerPoint • 12 كتيب PDF • 6 فيديوهات عملية • 46 لقطة شاشة مرقّمة وخام"
                  : "6 Complete Role Courses • 12 PowerPoint Decks • 12 PDF Manuals • 6 Workflow Videos • 46 Annotated & Raw Screenshots"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Training Material Language Toggle */}
            <div className="inline-flex items-center rounded-xl border border-border bg-muted/40 p-0.5">
              <button
                type="button"
                onClick={() => setMaterialLang("ar")}
                className={cn(
                  "inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold cursor-pointer transition",
                  materialLang === "ar"
                    ? "bg-card text-primary shadow-2xs border border-border/60"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Languages size={13} />
                <span>{isAr ? "العربية" : "Arabic"}</span>
              </button>
              <button
                type="button"
                onClick={() => setMaterialLang("en")}
                className={cn(
                  "inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold cursor-pointer transition",
                  materialLang === "en"
                    ? "bg-card text-primary shadow-2xs border border-border/60"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span>English</span>
              </button>
            </div>

            {/* Download README Guide */}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => triggerDirectDownload(TRAINING_README_URL, "README_START_HERE.md")}
              className="h-9 px-3 rounded-xl text-xs font-bold cursor-pointer gap-1.5"
            >
              <BookOpen size={14} />
              <span>{isAr ? "فهرس الحزمة" : "Guide"}</span>
            </Button>

            {/* Download Full Training Archive (ZIP) */}
            <Button
              type="button"
              size="sm"
              onClick={() => triggerDirectDownload(FULL_TRAINING_ZIP_URL, "traning.zip")}
              data-testid="download-full-training-zip"
              className="h-9 px-4 rounded-xl text-xs font-black bg-violet-600 hover:bg-violet-700 text-white cursor-pointer gap-1.5 shadow-xs"
            >
              <FileArchive size={15} />
              <span>{isAr ? "تحميل حزمة التدريب كاملة (ZIP)" : "Download Full Package (ZIP)"}</span>
            </Button>
          </div>
        </div>

        {/* Category Filters: Role Selector + Search */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-t border-border/70 pt-3">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setSelectedRole("all")}
              className={cn(
                "rounded-xl border px-3 py-1.5 text-xs font-black transition cursor-pointer",
                selectedRole === "all"
                  ? "bg-primary text-primary-foreground border-primary shadow-2xs"
                  : "bg-muted/40 text-foreground border-border hover:border-primary/40",
              )}
            >
              {isAr ? `الكل (${ALL_TRAINING_SLIDES.length} شريحة)` : `All Roles (${ALL_TRAINING_SLIDES.length})`}
            </button>
            {TRAINING_COURSES.map((course) => {
              const active = selectedRole === course.id;
              return (
                <button
                  key={course.id}
                  type="button"
                  onClick={() => setSelectedRole(course.id)}
                  className={cn(
                    "rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer inline-flex items-center gap-1.5",
                    active
                      ? "bg-violet-600 text-white border-violet-600 shadow-2xs"
                      : "bg-card text-foreground border-border hover:border-violet-500/40",
                  )}
                >
                  <span>
                    {course.order}. {isAr ? course.titleAr.replace("دورة ", "") : course.titleEn.split(" ")[0]}
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0 text-[10px] font-mono",
                      active ? "bg-white/20 text-white" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {course.slides.length}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full md:w-64 shrink-0">
            <Search
              size={14}
              className={cn(
                "absolute top-2.5 text-muted-foreground",
                isAr ? "right-3" : "left-3",
              )}
            />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isAr ? "بحث في الشرائح أو الملفات..." : "Search slides or files..."}
              className={cn("h-9 text-xs rounded-xl", isAr ? "pr-8" : "pl-8")}
            />
          </div>
        </div>

        {/* Selected Single Role Quick Download Bar */}
        {selectedRole !== "all" && (() => {
          const c = TRAINING_COURSES.find((item) => item.id === selectedRole);
          if (!c) return null;
          return (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-500/25 bg-violet-500/5 px-3.5 py-2.5 text-xs">
              <div className="font-black text-foreground">
                {isAr ? c.titleAr : c.titleEn} —{" "}
                <span className="font-semibold text-muted-foreground">
                  {isAr ? c.subtitleAr : c.subtitleEn}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => triggerDirectDownload(c.sectionZipUrl, `${c.id}_training.zip`)}
                  className="h-7 px-2.5 text-[11px] font-bold rounded-lg cursor-pointer gap-1"
                >
                  <Archive size={12} className="text-violet-600" />
                  <span>{isAr ? "تحميل هذا القسم (ZIP)" : "Download Section ZIP"}</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    triggerDirectDownload(
                      isAr ? c.pdfArUrl : c.pdfEnUrl,
                      `${c.id}_${materialLang}.pdf`,
                    )
                  }
                  className="h-7 px-2.5 text-[11px] font-bold rounded-lg cursor-pointer gap-1"
                >
                  <FileText size={12} className="text-rose-600" />
                  <span>PDF</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    triggerDirectDownload(
                      isAr ? c.pptxArUrl : c.pptxEnUrl,
                      `${c.id}_${materialLang}.pptx`,
                    )
                  }
                  className="h-7 px-2.5 text-[11px] font-bold rounded-lg cursor-pointer gap-1"
                >
                  <Presentation size={12} className="text-amber-600" />
                  <span>PowerPoint</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => triggerDirectDownload(c.videoUrl, c.videoFileName)}
                  className="h-7 px-2.5 text-[11px] font-bold rounded-lg cursor-pointer gap-1"
                >
                  <Film size={12} className="text-emerald-600" />
                  <span>MP4</span>
                </Button>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Material Type Sub-Navigation Tabs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        {[
          {
            id: "slides" as const,
            labelAr: "عرض الشرائح التفاعلي",
            labelEn: "Interactive Slideshow",
            count: `${filteredSlides.length}`,
            icon: Presentation,
          },
          {
            id: "documents" as const,
            labelAr: "الكتيبات (PDF) و PowerPoint",
            labelEn: "PDF & PowerPoint Files",
            count: `${filteredCourses.length * 4}`,
            icon: FileText,
          },
          {
            id: "videos" as const,
            labelAr: "فيديوهات الشرح العملية",
            labelEn: "Workflow Videos (MP4)",
            count: `${filteredCourses.length}`,
            icon: Film,
          },
          {
            id: "screenshots" as const,
            labelAr: "معرض لقطات الشاشة",
            labelEn: "Screenshots Gallery",
            count: `${filteredSlides.length * 2}`,
            icon: ImageIcon,
          },
          {
            id: "exams" as const,
            labelAr: "الاختبارات العملية (محاكاة)",
            labelEn: "Practical Simulation Exams",
            count: `${TRAINING_COURSES.length}`,
            icon: ClipboardCheck,
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => switchTab(tab.id)}
              data-testid={`training-tab-${tab.id}`}
              className={cn(
                "flex items-center justify-between gap-2 rounded-2xl border p-3.5 transition cursor-pointer text-right",
                active
                  ? "border-violet-600 bg-violet-500/10 text-foreground shadow-xs ring-1 ring-violet-500/30"
                  : "border-border bg-card text-muted-foreground hover:border-violet-500/40 hover:text-foreground",
              )}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border",
                    active
                      ? "bg-violet-600 text-white border-violet-600"
                      : "bg-muted/60 text-foreground border-border",
                  )}
                >
                  <Icon size={17} />
                </div>
                <span className="font-black text-xs sm:text-sm truncate">
                  {isAr ? tab.labelAr : tab.labelEn}
                </span>
              </div>
              <Badge variant="outline" className="font-mono text-[11px] font-bold shrink-0">
                {tab.count}
              </Badge>
            </button>
          );
        })}
      </div>

      {/* TAB 1: INTERACTIVE SLIDESHOW (Auto + Manual + Fullscreen) */}
      {activeTab === "slides" && (
        <div className="space-y-4 animate-in fade-in duration-200">
          <TrainingSlideshowPlayer
            slides={filteredSlides}
            courses={TRAINING_COURSES}
            lang={materialLang}
            onDownloadFile={handleDownloadFile}
          />
        </div>
      )}

      {/* TAB 2: PDF MANUALS & POWERPOINT PRESENTATIONS (In-App PDF Viewer + Downloads) */}
      {activeTab === "documents" && (
        <div className="space-y-5 animate-in fade-in duration-200">
          {/* Course Cards with Section ZIP + EN/AR PDF + EN/AR PPTX Downloads */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredCourses.map((course) => {
              const isSelectedForPreview = activePdfCourse.id === course.id;
              return (
                <Card
                  key={course.id}
                  className={cn(
                    "rounded-2xl border bg-card shadow-xs flex flex-col justify-between overflow-hidden transition",
                    isSelectedForPreview
                      ? "border-violet-500 ring-1 ring-violet-500/30"
                      : "border-border/80 hover:border-violet-500/40",
                  )}
                >
                  <CardHeader className="p-4 pb-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Badge className={cn("border text-[11px] font-black", course.badgeClass)}>
                        {isAr ? `القسم ${course.order}` : `Course ${course.order}`}
                      </Badge>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          triggerDirectDownload(course.sectionZipUrl, `${course.id}_training.zip`)
                        }
                        className="h-7 px-2 text-[11px] font-bold text-violet-700 dark:text-violet-300 cursor-pointer gap-1"
                      >
                        <Archive size={13} />
                        <span>{isAr ? "تحميل القسم ZIP" : "Section ZIP"}</span>
                      </Button>
                    </div>
                    <CardTitle className="text-sm sm:text-base font-black text-foreground">
                      {isAr ? course.titleAr : course.titleEn}
                    </CardTitle>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      {isAr ? course.subtitleAr : course.subtitleEn}
                    </p>
                  </CardHeader>

                  <CardContent className="p-4 pt-2 space-y-2.5">
                    <Button
                      type="button"
                      size="sm"
                      variant={isSelectedForPreview ? "default" : "outline"}
                      onClick={() => setPreviewPdfCourseId(course.id)}
                      className="w-full h-8 rounded-xl text-xs font-black cursor-pointer gap-1.5"
                    >
                      <Eye size={14} />
                      <span>
                        {isSelectedForPreview
                          ? isAr
                            ? "معروض الآن في معاين PDF بالأسفل"
                            : "Previewing Below"
                          : isAr
                            ? "عرض الكتيب PDF مباشرة داخل التطبيق"
                            : "Preview PDF In-App"}
                      </span>
                    </Button>

                    <div className="grid grid-cols-2 gap-1.5 pt-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleDownloadFile(course.pdfArUrl, `${course.id}_ar.pdf`)}
                        className="h-8 text-[11px] font-bold rounded-xl cursor-pointer gap-1"
                      >
                        <FileText size={13} className="text-rose-600" />
                        <span>{isAr ? "PDF عربي" : "Arabic PDF"}</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleDownloadFile(course.pdfEnUrl, `${course.id}_en.pdf`)}
                        className="h-8 text-[11px] font-bold rounded-xl cursor-pointer gap-1"
                      >
                        <FileText size={13} className="text-rose-600" />
                        <span>{isAr ? "PDF English" : "English PDF"}</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleDownloadFile(course.pptxArUrl, `${course.id}_ar.pptx`)}
                        className="h-8 text-[11px] font-bold rounded-xl cursor-pointer gap-1"
                      >
                        <Presentation size={13} className="text-amber-600" />
                        <span>{isAr ? "PPTX عربي" : "Arabic PPTX"}</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => triggerDirectDownload(course.pptxEnUrl, `${course.id}_en.pptx`)}
                        className="h-8 text-[11px] font-bold rounded-xl cursor-pointer gap-1"
                      >
                        <Presentation size={13} className="text-amber-600" />
                        <span>PPTX English</span>
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {/* Live In-App PDF Document Viewer with Fullscreen Support */}
          <div
            ref={pdfFrameContainerRef}
            className={cn(
              "rounded-2xl border border-border bg-card shadow-sm overflow-hidden flex flex-col",
              isPdfFullscreen && "fixed inset-0 z-50 rounded-none border-0 bg-background h-screen w-screen",
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-4 py-2.5">
              <div className="flex items-center gap-2">
                <FileText size={16} className="text-rose-600" />
                <span className="text-xs sm:text-sm font-black text-foreground">
                  {isAr ? "عارض كتيب التدريب المباشر:" : "Live PDF Manual Viewer:"}{" "}
                  {isAr ? activePdfCourse.titleAr : activePdfCourse.titleEn} (
                  {materialLang.toUpperCase()})
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    triggerDirectDownload(activePdfUrl, `${activePdfCourse.id}_${materialLang}.pdf`)
                  }
                  className="h-8 px-2.5 text-xs font-bold rounded-xl cursor-pointer gap-1"
                >
                  <Download size={13} />
                  <span>{isAr ? "تحميل هذا الكتيب" : "Download PDF"}</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={isPdfFullscreen ? "destructive" : "default"}
                  onClick={() => void togglePdfFullscreen()}
                  className="h-8 px-2.5 text-xs font-bold rounded-xl cursor-pointer gap-1"
                >
                  {isPdfFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                  <span>
                    {isPdfFullscreen
                      ? isAr
                        ? "إنهاء ملء الشاشة"
                        : "Exit Fullscreen"
                      : isAr
                        ? "ملء الشاشة"
                        : "Fullscreen"}
                  </span>
                </Button>
              </div>
            </div>
            <iframe
              key={activePdfUrl}
              src={activePdfUrl}
              title={isAr ? activePdfCourse.titleAr : activePdfCourse.titleEn}
              className={cn("w-full border-0 bg-slate-100", isPdfFullscreen ? "flex-1" : "h-[640px]")}
            />
          </div>
        </div>
      )}

      {/* TAB 3: LIVE WORKFLOW VIDEOS (In-App HTML5 Player + Native Fullscreen + Download) */}
      {activeTab === "videos" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 animate-in fade-in duration-200">
          <div className="lg:col-span-8">
            <Card className="rounded-2xl border border-border bg-card overflow-hidden shadow-sm">
              <CardHeader className="p-4 border-b border-border/60 flex flex-row items-center justify-between gap-3 flex-wrap">
                <div>
                  <CardTitle className="text-base font-black text-foreground flex items-center gap-2">
                    <Film size={17} className="text-emerald-600" />
                    <span>{isAr ? activeVideoCourse.titleAr : activeVideoCourse.titleEn}</span>
                  </CardTitle>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {isAr ? activeVideoCourse.subtitleAr : activeVideoCourse.subtitleEn}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      triggerDirectDownload(
                        activeVideoCourse.videoUrl,
                        activeVideoCourse.videoFileName,
                      )
                    }
                    className="h-8 px-3 text-xs font-bold rounded-xl cursor-pointer gap-1.5"
                  >
                    <Download size={13} />
                    <span>{isAr ? "تحميل الفيديو MP4" : "Download MP4"}</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      triggerDirectDownload(
                        activeVideoCourse.sectionZipUrl,
                        `${activeVideoCourse.id}_training.zip`,
                      )
                    }
                    className="h-8 px-3 text-xs font-bold rounded-xl cursor-pointer gap-1.5"
                  >
                    <Archive size={13} />
                    <span>{isAr ? "القسم كامل ZIP" : "Section ZIP"}</span>
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="p-4 bg-slate-950">
                <video
                  key={activeVideoCourse.videoUrl}
                  src={activeVideoCourse.videoUrl}
                  controls
                  playsInline
                  className="w-full max-h-[500px] rounded-xl bg-black"
                />
              </CardContent>
            </Card>
          </div>

          <div className="lg:col-span-4 space-y-2.5">
            <div className="text-xs font-black text-foreground px-1">
              {isAr ? "قائمة فيديوهات التدريب العملية (6 أدوار)" : "Workflow Videos Playlist (6 Roles)"}
            </div>
            {filteredCourses.map((course) => {
              const active = course.id === activeVideoCourse.id;
              return (
                <div
                  key={course.id}
                  onClick={() => setActiveVideoCourseId(course.id)}
                  className={cn(
                    "rounded-2xl border p-3.5 transition cursor-pointer flex items-center justify-between gap-3",
                    active
                      ? "border-emerald-600 bg-emerald-500/10 ring-1 ring-emerald-500/30"
                      : "border-border bg-card hover:border-emerald-500/40",
                  )}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={cn(
                        "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
                        active
                          ? "bg-emerald-600 text-white"
                          : "bg-muted text-foreground",
                      )}
                    >
                      <Play size={15} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-black text-foreground truncate">
                        {course.order}. {isAr ? course.titleAr : course.titleEn}
                      </div>
                      <div className="text-[11px] font-mono text-muted-foreground truncate">
                        {course.videoFileName}
                      </div>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={(e) => {
                      e.stopPropagation();
                      triggerDirectDownload(course.videoUrl, course.videoFileName);
                    }}
                    className="h-8 w-8 p-0 rounded-lg shrink-0 cursor-pointer"
                    title={isAr ? "تحميل الفيديو" : "Download Video"}
                  >
                    <Download size={14} />
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 4: SCREENSHOTS GALLERY (Annotated / Raw + Fullscreen Lightbox + Single PNG Download) */}
      {activeTab === "screenshots" && (
        <div className="space-y-4 animate-in fade-in duration-200">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3">
            <div className="text-xs font-bold text-foreground">
              {isAr
                ? `عرض ${filteredSlides.length} لقطة شاشة حقيقية من النظام (اضغط على أي لقطة لفتح العرض بملء الشاشة والشرائح التلقائية)`
                : `Showing ${filteredSlides.length} real application screenshots (click any image to launch Fullscreen Slideshow)`}
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={galleryAnnotated ? "default" : "outline"}
                onClick={() => setGalleryAnnotated(true)}
                className="h-8 px-3 text-xs font-bold rounded-xl cursor-pointer gap-1"
              >
                <Layers size={13} />
                <span>{isAr ? "مرقّمة بالأسهم" : "Annotated"}</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant={!galleryAnnotated ? "default" : "outline"}
                onClick={() => setGalleryAnnotated(false)}
                className="h-8 px-3 text-xs font-bold rounded-xl cursor-pointer gap-1"
              >
                <ImageIcon size={13} />
                <span>{isAr ? "صور خام" : "Raw"}</span>
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredSlides.map((slide, idx) => {
              const imgUrl = getSlideImageUrl(slide, materialLang, galleryAnnotated);
              const course = TRAINING_COURSES.find((c) => c.id === slide.roleId);
              return (
                <Card
                  key={slide.id}
                  className="group rounded-2xl border border-border/80 bg-card overflow-hidden hover:border-violet-500/45 hover:shadow-md transition flex flex-col"
                >
                  <div
                    onClick={() => setLightboxSlideIndex(idx)}
                    className="relative aspect-video bg-slate-950 overflow-hidden cursor-pointer"
                  >
                    <img
                      src={imgUrl}
                      alt={isAr ? slide.titleAr : slide.titleEn}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                    />
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition flex items-center justify-center">
                      <span className="opacity-0 group-hover:opacity-100 transition inline-flex items-center gap-1.5 rounded-full bg-background/95 text-foreground px-3 py-1.5 text-xs font-black shadow-md">
                        <Maximize2 size={13} />
                        <span>{isAr ? "عرض بملء الشاشة" : "Fullscreen"}</span>
                      </span>
                    </div>
                  </div>
                  <div className="p-3.5 flex-1 flex flex-col justify-between gap-2.5">
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        {course && (
                          <Badge className={cn("text-[10px] font-bold border", course.badgeClass)}>
                            {isAr ? course.titleAr.replace("دورة ", "") : course.titleEn.split(" ")[0]}
                          </Badge>
                        )}
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {slide.routeBadge}
                        </span>
                      </div>
                      <h3 className="text-xs font-black text-foreground leading-snug">
                        {isAr ? slide.titleAr : slide.titleEn}
                      </h3>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/60">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setLightboxSlideIndex(idx)}
                        className="h-7 px-2.5 text-[11px] font-bold rounded-lg cursor-pointer gap-1"
                      >
                        <Maximize2 size={12} />
                        <span>{isAr ? "عرض" : "View"}</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          triggerDirectDownload(
                            imgUrl,
                            `${galleryAnnotated ? "annotated" : "raw"}_${materialLang}_${slide.fileName}`,
                          )
                        }
                        className="h-7 px-2.5 text-[11px] font-bold rounded-lg cursor-pointer gap-1"
                      >
                        <Download size={12} />
                        <span>{isAr ? "تحميل اللقطة PNG" : "Download PNG"}</span>
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 5: PRACTICAL SIMULATION EXAMS & MANAGER RESULTS */}
      {activeTab === "exams" && (
        <div className="animate-in fade-in duration-200">
          <TrainingExamsHub lang={materialLang} selectedRoleFilter={selectedRole} />
        </div>
      )}

      {/* Fullscreen Slideshow Lightbox Overlay when launched from Gallery */}
      {lightboxSlideIndex !== null && (
        <TrainingSlideshowPlayer
          slides={filteredSlides}
          courses={TRAINING_COURSES}
          lang={materialLang}
          initialIndex={lightboxSlideIndex}
          startFullscreen={true}
          onCloseFullscreenOverlay={() => setLightboxSlideIndex(null)}
          onDownloadFile={handleDownloadFile}
        />
      )}
    </div>
  );
}
