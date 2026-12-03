import React, { useEffect, useMemo, useState } from "react";
import {
  Award,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Lock,
  Play,
  Search,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  TRAINING_COURSES,
  type TrainingCourseSection,
  type TrainingLanguage,
  type TrainingRoleId,
} from "@/shared/data/trainingCatalog";
import {
  EXAM_DIFFICULTIES,
  type ExamDifficulty,
} from "@/shared/data/trainingExamsData";
import {
  type TrainingExamAttempt,
  buildExamAttemptsCsv,
  computeExamSummaryStats,
  deleteTrainingExamAttempt,
  formatExamDuration,
  loadTrainingExamAttempts,
  subscribeTrainingExamAttempts,
} from "@/shared/services/trainingExamStore";
import { erpStore } from "@/shared/services/erpStore";
import {
  PERMISSIONS_UPDATED_EVENT,
  getActiveUserPermissionsSync,
  getCurrentUserIdentitySync,
  resolveTrainingExamAccess,
} from "@/shared/services/userAuthorization";
import { TrainingExamSimulator } from "./TrainingExamSimulator";

interface TrainingExamsHubProps {
  lang: TrainingLanguage;
  selectedRoleFilter?: TrainingRoleId | "all";
}

const DIFFICULTY_LIST: ExamDifficulty[] = ["easy", "medium", "hard"];

export const TrainingExamsHub: React.FC<TrainingExamsHubProps> = ({
  lang,
  selectedRoleFilter = "all",
}) => {
  const isAr = lang === "ar";

  // Reactive active user identity & permissions
  const [authTick, setAuthTick] = useState(0);
  useEffect(() => {
    const refresh = () => setAuthTick((t) => t + 1);
    const unsubStore = erpStore.subscribe(refresh);
    window.addEventListener(PERMISSIONS_UPDATED_EVENT, refresh);
    return () => {
      unsubStore();
      window.removeEventListener(PERMISSIONS_UPDATED_EVENT, refresh);
    };
  }, []);

  const userIdentity = useMemo(() => getCurrentUserIdentitySync(), [authTick]);
  const userPermissions = useMemo(() => getActiveUserPermissionsSync(), [authTick]);
  const access = useMemo(
    () => resolveTrainingExamAccess(userIdentity, userPermissions),
    [userIdentity, userPermissions],
  );

  // Reactive stored attempts
  const [allAttempts, setAllAttempts] = useState<TrainingExamAttempt[]>(() =>
    loadTrainingExamAttempts(),
  );
  useEffect(() => {
    setAllAttempts(loadTrainingExamAttempts());
    return subscribeTrainingExamAttempts(() => {
      setAllAttempts(loadTrainingExamAttempts());
    });
  }, []);

  // Sub-view & selection state
  const [subView, setSubView] = useState<"start" | "results">("start");
  const [selectedDifficulty, setSelectedDifficulty] = useState<ExamDifficulty>("easy");
  const [activeExam, setActiveExam] = useState<{
    course: TrainingCourseSection;
    difficulty: ExamDifficulty;
    runKey: number;
  } | null>(null);

  // Results filters
  const [resultsSearch, setResultsSearch] = useState("");
  const [resultsCourseFilter, setResultsCourseFilter] = useState<TrainingRoleId | "all">("all");
  const [resultsDiffFilter, setResultsDiffFilter] = useState<ExamDifficulty | "all">("all");
  const [resultsVerdictFilter, setResultsVerdictFilter] = useState<"all" | "passed" | "failed">("all");
  const [expandedAttemptId, setExpandedAttemptId] = useState<string | null>(null);

  const visibleAttempts = useMemo(() => {
    const myUsername = (userIdentity.username || "").trim().toLowerCase();
    const myUserId = (userIdentity.userId || "").trim().toLowerCase();
    if (access.canViewAllResults) return allAttempts;
    return allAttempts.filter((a) => {
      const aUser = (a.username || "").trim().toLowerCase();
      const aId = (a.userId || "").trim().toLowerCase();
      return (myUsername && aUser === myUsername) || (myUserId && aId === myUserId);
    });
  }, [allAttempts, access.canViewAllResults, userIdentity.username, userIdentity.userId]);

  const filteredAttempts = useMemo(() => {
    const q = resultsSearch.trim().toLowerCase();
    return visibleAttempts.filter((a) => {
      if (resultsCourseFilter !== "all" && a.courseId !== resultsCourseFilter) return false;
      if (resultsDiffFilter !== "all" && a.difficulty !== resultsDiffFilter) return false;
      if (resultsVerdictFilter === "passed" && !a.passed) return false;
      if (resultsVerdictFilter === "failed" && a.passed) return false;
      if (q) {
        const hay = `${a.fullName} ${a.username} ${a.userRole} ${a.courseId}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [visibleAttempts, resultsSearch, resultsCourseFilter, resultsDiffFilter, resultsVerdictFilter]);

  const summaryStats = useMemo(
    () => computeExamSummaryStats(filteredAttempts),
    [filteredAttempts],
  );

  const primaryCourse = useMemo(
    () =>
      TRAINING_COURSES.find((c) => c.id === access.primaryCourseId) || TRAINING_COURSES[0],
    [access.primaryCourseId],
  );

  const coursesToRender = useMemo(() => {
    if (selectedRoleFilter === "all") return TRAINING_COURSES;
    return TRAINING_COURSES.filter((c) => c.id === selectedRoleFilter);
  }, [selectedRoleFilter]);

  const startExam = (course: TrainingCourseSection, difficulty: ExamDifficulty = selectedDifficulty) => {
    if (!access.allowedCourseIds.includes(course.id)) {
      toast.error(
        isAr
          ? "هذا الاختبار مخصص لتخصص آخر — يمكنك بدء اختبار تخصصك فقط."
          : "This exam belongs to another specialty — you can only start your assigned specialty.",
      );
      return;
    }
    setActiveExam({ course, difficulty, runKey: Date.now() });
  };

  const handleExportCsv = () => {
    if (filteredAttempts.length === 0) {
      toast.info(isAr ? "لا توجد نتائج لتصديرها حالياً." : "No results to export.");
      return;
    }
    const csv = buildExamAttemptsCsv(filteredAttempts);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `training_exam_results_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success(isAr ? "تم تصدير سجل نتائج الاختبارات (CSV)." : "Exam results exported (CSV).");
  };

  const getBestScoreForCourse = (courseId: TrainingRoleId): number | null => {
    const myUsername = (userIdentity.username || "").trim().toLowerCase();
    const mine = allAttempts.filter(
      (a) =>
        a.courseId === courseId &&
        (!myUsername || (a.username || "").trim().toLowerCase() === myUsername),
    );
    if (mine.length === 0) return null;
    return Math.max(...mine.map((m) => m.scorePercent));
  };

  /* ---------------- BLOCKED ONLY IF EXPLICITLY DISABLED ---------------- */
  if (!access.canAccessExamsPage) {
    return (
      <div className="rounded-2xl border border-border bg-card p-10 text-center space-y-3">
        <Lock size={28} className="mx-auto text-muted-foreground" />
        <h3 className="text-base font-bold text-foreground">
          {isAr ? "تم تقييد الوصول لصفحة الاختبارات لهذا الحساب" : "Exam Access Restricted"}
        </h3>
        <p className="text-xs text-muted-foreground max-w-md mx-auto">
          {isAr
            ? "تم تعطيل صلاحية صفحة الاختبارات العملية لهذا المستخدم من استوديو الصلاحيات. تواصل مع المدير لإعادة التفعيل."
            : "Practical exams access was explicitly disabled for this user in Permissions Studio."}
        </p>
      </div>
    );
  }

  /* ---------------- ACTIVE SIMULATION RUNNER ---------------- */
  if (activeExam) {
    return (
      <TrainingExamSimulator
        key={activeExam.runKey}
        course={activeExam.course}
        difficulty={activeExam.difficulty}
        lang={lang}
        userIdentity={{
          userId: userIdentity.userId,
          username: userIdentity.username,
          fullName: userIdentity.fullName,
          role: userIdentity.role,
        }}
        onExit={() => setActiveExam(null)}
        onRetrySame={() =>
          setActiveExam((prev) => (prev ? { ...prev, runKey: Date.now() } : null))
        }
        onViewResultsTab={() => {
          setActiveExam(null);
          setSubView("results");
        }}
      />
    );
  }

  const diffConfig = EXAM_DIFFICULTIES[selectedDifficulty];

  return (
    <div className="space-y-5" dir={isAr ? "rtl" : "ltr"}>
      {/* Sub-navigation bar: Start New Exam vs Exam Results */}
      <div className="rounded-2xl border border-border bg-card p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>{userIdentity.fullName}</span>
            <span aria-hidden="true">·</span>
            <span>
              {access.isManagerLevel
                ? isAr
                  ? "صلاحية مدير: جميع الاختبارات ونتائج الموظفين"
                  : "Manager Access: All Specialties & Staff Results"
                : isAr
                  ? `صلاحية موظف: تخصص ${primaryCourse.titleAr.replace("دورة ", "")}`
                  : `Staff Access: ${primaryCourse.titleEn}`}
            </span>
          </div>
          <h2 className="text-lg font-bold text-foreground">
            {isAr ? "مركز الاختبارات العملية (محاكاة التطبيق الحقيقية)" : "Practical Application Simulation Exams"}
          </h2>
        </div>

        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-muted/60 border border-border shrink-0">
          <button
            type="button"
            onClick={() => setSubView("start")}
            data-testid="exams-subtab-start"
            className={cn(
              "inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer transition whitespace-nowrap",
              subView === "start"
                ? "bg-card text-primary shadow-2xs border border-border/60"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Play size={14} />
            <span>{isAr ? "بدء اختبار جديد" : "Start New Exam"}</span>
          </button>

          <button
            type="button"
            onClick={() => setSubView("results")}
            data-testid="exams-subtab-results"
            className={cn(
              "inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer transition whitespace-nowrap",
              subView === "results"
                ? "bg-card text-primary shadow-2xs border border-border/60"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <BarChart3 size={14} />
            <span>
              {access.canViewAllResults
                ? isAr
                  ? `نتائج اختبارات الموظفين (${visibleAttempts.length})`
                  : `All Staff Results (${visibleAttempts.length})`
                : isAr
                  ? `نتائجي السابقة (${visibleAttempts.length})`
                  : `My Past Results (${visibleAttempts.length})`}
            </span>
          </button>
        </div>
      </div>

      {/* ---------------- VIEW 1: START NEW EXAM ---------------- */}
      {subView === "start" && (
        <div className="space-y-5">
          {/* Difficulty Selector + Primary Quick-Start Hero */}
          <div className="rounded-2xl border border-border bg-card p-5 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-foreground">
                  {isAr ? "1. اختر مستوى الصعوبة والوقت المحدد" : "1. Select Difficulty Level & Time Limit"}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {isAr
                    ? "يتم تقييمك على خطوات تنفيذ حقيقية داخل شاشات محاكاة للنظام وتظهر النتيجة فور الانتهاء."
                    : "You are evaluated on real operational actions inside interactive ERP simulations with instant scoring."}
                </p>
              </div>

              {/* Primary Start CTA for the employee's own specialty */}
              {access.allowedCourseIds.includes(primaryCourse.id) && (
                <Button
                  type="button"
                  onClick={() => startExam(primaryCourse, selectedDifficulty)}
                  data-testid="quick-start-primary-exam"
                  className="h-11 px-5 rounded-xl text-sm font-bold cursor-pointer gap-2 shrink-0"
                >
                  <Play size={16} />
                  <span>
                    {isAr
                      ? `بدء اختبار تخصصي (${primaryCourse.titleAr.replace("دورة ", "")})`
                      : `Start My Exam (${primaryCourse.titleEn.split(" ")[0]})`}
                  </span>
                </Button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {DIFFICULTY_LIST.map((level) => {
                const cfg = EXAM_DIFFICULTIES[level];
                const active = selectedDifficulty === level;
                return (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setSelectedDifficulty(level)}
                    data-testid={`difficulty-option-${level}`}
                    className={cn(
                      "rounded-xl border p-4 text-start transition cursor-pointer space-y-2",
                      active
                        ? "border-primary bg-primary/6"
                        : "border-border bg-background hover:border-primary/40",
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-foreground">
                        {isAr ? `المستوى ${cfg.labelAr}` : cfg.labelEn}
                      </span>
                      <span className="text-xs font-mono tabular-nums font-bold text-primary">
                        {formatExamDuration(cfg.timeLimitSeconds)}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      {isAr ? cfg.descriptionAr : cfg.descriptionEn}
                    </p>
                    <div className="text-[11px] font-mono tabular-nums text-muted-foreground pt-1 flex items-center gap-2">
                      <span>{isAr ? `${cfg.taskCount} مهام عملية` : `${cfg.taskCount} tasks`}</span>
                      <span aria-hidden="true">·</span>
                      <span>{isAr ? `النجاح ${cfg.passThreshold}%` : `Pass ${cfg.passThreshold}%`}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 6 Specialty Practical Simulation Tracks */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-foreground">
                {isAr
                  ? "2. اختر نوع الاختبار العملي حسب التخصص التدريبي"
                  : "2. Choose Practical Simulation Exam by Specialty"}
              </h3>
              <span className="text-xs text-muted-foreground">
                {access.canTakeAllExams
                  ? isAr
                    ? "متاح لك جميع التخصصات بصلاحية المدير"
                    : "All 6 tracks unlocked (Manager)"
                  : isAr
                    ? "متاح لك بدء اختبار تخصصك فقط"
                    : "Assigned specialty track unlocked"}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {coursesToRender.map((course) => {
                const isAllowed = access.allowedCourseIds.includes(course.id);
                const isPrimary = course.id === access.primaryCourseId;
                const bestScore = getBestScoreForCourse(course.id);

                return (
                  <div
                    key={course.id}
                    data-testid={`exam-course-card-${course.id}`}
                    className={cn(
                      "rounded-2xl border bg-card p-5 flex flex-col justify-between gap-4 transition",
                      isAllowed ? "border-border hover:border-primary/45" : "border-border/70 opacity-75",
                    )}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span className="font-mono tabular-nums">
                          {String(course.order).padStart(2, "0")}.{" "}
                          {isPrimary ? (isAr ? "تخصصك الأساسي" : "Your Specialty") : isAr ? "تخصص تدريبي" : "Track"}
                        </span>
                        {bestScore !== null && (
                          <span className="font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                            {isAr ? `أعلى نتيجة: ${bestScore}%` : `Best: ${bestScore}%`}
                          </span>
                        )}
                      </div>

                      <h4 className="text-base font-bold text-foreground leading-snug">
                        {isAr ? course.titleAr : course.titleEn}
                      </h4>

                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {isAr ? course.subtitleAr : course.subtitleEn}
                      </p>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground pt-1 font-mono tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Clock size={12} />
                          {formatExamDuration(diffConfig.timeLimitSeconds)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{isAr ? `${diffConfig.taskCount} مهام محاكاة` : `${diffConfig.taskCount} tasks`}</span>
                        <span aria-hidden="true">·</span>
                        <span>{isAr ? diffConfig.labelAr : diffConfig.labelEn}</span>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-border">
                      {isAllowed ? (
                        <Button
                          type="button"
                          onClick={() => startExam(course, selectedDifficulty)}
                          data-testid={`start-exam-btn-${course.id}`}
                          className="w-full h-10 rounded-xl text-xs font-bold cursor-pointer gap-2"
                        >
                          <Play size={14} />
                          <span>{isAr ? "بدء الاختبار العملي" : "Start Practical Exam"}</span>
                        </Button>
                      ) : (
                        <div className="flex items-center justify-center gap-2 h-10 rounded-xl border border-border bg-muted/40 text-xs font-semibold text-muted-foreground px-3">
                          <Lock size={13} />
                          <span>
                            {isAr ? "مخصص لصاحب التخصص أو المديرين" : "Specialty / Manager Only"}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ---------------- VIEW 2: RESULTS DASHBOARD ---------------- */}
      {subView === "results" && (
        <div className="space-y-5">
          {/* 4-Metric Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="rounded-2xl border border-border bg-card p-4">
              <div className="text-xs text-muted-foreground">
                {isAr ? "إجمالي المحاولات" : "Total Attempts"}
              </div>
              <div className="text-2xl font-black font-mono tabular-nums text-foreground mt-1">
                {summaryStats.totalAttempts}
              </div>
            </div>
            <div className="rounded-2xl border border-border bg-card p-4">
              <div className="text-xs text-muted-foreground">
                {isAr ? "نسبة النجاح" : "Pass Rate"}
              </div>
              <div className="text-2xl font-black font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
                {summaryStats.passRatePercent}%
              </div>
            </div>
            <div className="rounded-2xl border border-border bg-card p-4">
              <div className="text-xs text-muted-foreground">
                {isAr ? "متوسط الدرجات" : "Average Score"}
              </div>
              <div className="text-2xl font-black font-mono tabular-nums text-primary mt-1">
                {summaryStats.avgScorePercent}%
              </div>
            </div>
            <div className="rounded-2xl border border-border bg-card p-4">
              <div className="text-xs text-muted-foreground">
                {access.canViewAllResults
                  ? isAr
                    ? "الموظفون المختبَرون"
                    : "Tested Staff"
                  : isAr
                    ? "متوسط زمن الحل"
                    : "Avg Completion Time"}
              </div>
              <div className="text-2xl font-black font-mono tabular-nums text-foreground mt-1">
                {access.canViewAllResults
                  ? summaryStats.uniqueEmployeesCount
                  : formatExamDuration(summaryStats.avgDurationSeconds)}
              </div>
            </div>
          </div>

          {/* Filter & Export Bar */}
          <div className="rounded-2xl border border-border bg-card p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              {access.canViewAllResults && (
                <div className="relative min-w-[200px] flex-1 max-w-xs">
                  <Search
                    size={14}
                    className={cn(
                      "absolute top-3 text-muted-foreground",
                      isAr ? "right-3" : "left-3",
                    )}
                  />
                  <Input
                    value={resultsSearch}
                    onChange={(e) => setResultsSearch(e.target.value)}
                    placeholder={isAr ? "بحث باسم الموظف أو المستخدم..." : "Search employee..."}
                    className={cn("h-9 text-xs rounded-lg", isAr ? "pr-8" : "pl-8")}
                  />
                </div>
              )}

              <select
                value={resultsCourseFilter}
                onChange={(e) => setResultsCourseFilter(e.target.value as any)}
                className="h-9 rounded-lg border border-border bg-background px-3 text-xs font-semibold"
              >
                <option value="all">{isAr ? "كل التخصصات" : "All Specialties"}</option>
                {TRAINING_COURSES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {isAr ? c.titleAr.replace("دورة ", "") : c.titleEn}
                  </option>
                ))}
              </select>

              <select
                value={resultsDiffFilter}
                onChange={(e) => setResultsDiffFilter(e.target.value as any)}
                className="h-9 rounded-lg border border-border bg-background px-3 text-xs font-semibold"
              >
                <option value="all">{isAr ? "كل المستويات" : "All Levels"}</option>
                <option value="easy">{isAr ? "مبتدئ" : "Beginner"}</option>
                <option value="medium">{isAr ? "متوسط" : "Intermediate"}</option>
                <option value="hard">{isAr ? "متقدم" : "Advanced"}</option>
              </select>

              <select
                value={resultsVerdictFilter}
                onChange={(e) => setResultsVerdictFilter(e.target.value as any)}
                className="h-9 rounded-lg border border-border bg-background px-3 text-xs font-semibold"
              >
                <option value="all">{isAr ? "الكل (ناجح / راسب)" : "All Verdicts"}</option>
                <option value="passed">{isAr ? "ناجح فقط" : "Passed Only"}</option>
                <option value="failed">{isAr ? "لم يجتز فقط" : "Not Passed Only"}</option>
              </select>
            </div>

            {access.canViewAllResults && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExportCsv}
                className="h-9 px-3.5 rounded-lg text-xs font-bold cursor-pointer gap-1.5"
              >
                <Download size={14} />
                <span>{isAr ? "تصدير CSV" : "Export CSV"}</span>
              </Button>
            )}
          </div>

          {/* Results Table */}
          {filteredAttempts.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card p-10 text-center space-y-3">
              <Award size={30} className="mx-auto text-muted-foreground" />
              <h4 className="text-sm font-bold text-foreground">
                {isAr ? "لا توجد نتائج اختبارات مسجلة بعد" : "No Exam Results Recorded Yet"}
              </h4>
              <p className="text-xs text-muted-foreground">
                {isAr
                  ? "ابدأ أول اختبار محاكاة عملي وستظهر هنا النتائج التفصيلية والتقييم الفوري."
                  : "Complete a practical simulation exam and detailed results will appear here immediately."}
              </p>
              <Button
                type="button"
                onClick={() => setSubView("start")}
                className="h-9 px-4 rounded-lg text-xs font-bold cursor-pointer gap-1.5"
              >
                <Play size={14} />
                <span>{isAr ? "بدء اختبار جديد" : "Start New Exam"}</span>
              </Button>
            </div>
          ) : (
            <div className="rounded-2xl border border-border bg-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-muted/40 border-b border-border text-muted-foreground">
                    <tr>
                      <th className="py-3 px-4 text-start">{isAr ? "الموظف" : "Employee"}</th>
                      <th className="py-3 px-4 text-start">{isAr ? "التخصص التدريبي" : "Specialty"}</th>
                      <th className="py-3 px-4 text-start">{isAr ? "المستوى" : "Level"}</th>
                      <th className="py-3 px-4 text-end">{isAr ? "النتيجة" : "Score"}</th>
                      <th className="py-3 px-4 text-start">{isAr ? "التقييم" : "Verdict"}</th>
                      <th className="py-3 px-4 text-end">{isAr ? "المدة" : "Duration"}</th>
                      <th className="py-3 px-4 text-start">{isAr ? "التاريخ" : "Date"}</th>
                      <th className="py-3 px-4 text-end">{isAr ? "التفاصيل" : "Details"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredAttempts.map((attempt) => {
                      const course = TRAINING_COURSES.find((c) => c.id === attempt.courseId);
                      const dCfg = EXAM_DIFFICULTIES[attempt.difficulty];
                      const isExpanded = expandedAttemptId === attempt.id;

                      return (
                        <React.Fragment key={attempt.id}>
                          <tr className="hover:bg-muted/25 transition-colors">
                            <td className="py-3 px-4">
                              <div className="font-bold text-foreground">{attempt.fullName}</div>
                              <div className="text-[11px] text-muted-foreground font-mono">
                                {attempt.username} · {attempt.userRole}
                              </div>
                            </td>
                            <td className="py-3 px-4 font-semibold text-foreground">
                              {course
                                ? isAr
                                  ? course.titleAr.replace("دورة ", "")
                                  : course.titleEn
                                : attempt.courseId}
                            </td>
                            <td className="py-3 px-4 font-semibold text-muted-foreground">
                              {isAr ? dCfg.labelAr : dCfg.labelEn}
                            </td>
                            <td className="py-3 px-4 text-end font-mono font-bold tabular-nums text-foreground">
                              {attempt.scorePercent}%
                              <div className="text-[10px] font-normal text-muted-foreground">
                                {attempt.earnedPoints}/{attempt.totalPoints}
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1 font-bold",
                                  attempt.passed
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : "text-rose-600 dark:text-rose-400",
                                )}
                              >
                                {attempt.passed ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                                <span>
                                  {attempt.passed
                                    ? isAr
                                      ? "ناجح"
                                      : "Passed"
                                    : isAr
                                      ? "لم يجتز"
                                      : "Failed"}
                                </span>
                              </span>
                            </td>
                            <td className="py-3 px-4 text-end font-mono tabular-nums text-muted-foreground">
                              {formatExamDuration(attempt.durationSeconds)}
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums text-muted-foreground">
                              {new Date(attempt.completedAt).toLocaleString(isAr ? "ar-EG" : "en-US", {
                                dateStyle: "short",
                                timeStyle: "short",
                              })}
                            </td>
                            <td className="py-3 px-4 text-end">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedAttemptId(isExpanded ? null : attempt.id)
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border hover:bg-muted text-xs font-bold cursor-pointer"
                                >
                                  <span>{isAr ? "عرض" : "View"}</span>
                                  {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                                </button>
                                {access.canViewAllResults && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      deleteTrainingExamAttempt(attempt.id);
                                      toast.success(isAr ? "تم حذف السجل." : "Attempt deleted.");
                                    }}
                                    aria-label="delete attempt"
                                    className="p-1.5 rounded-lg border border-border hover:border-rose-500/40 hover:text-rose-600 text-muted-foreground cursor-pointer"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                          {isExpanded && (
                            <tr className="bg-muted/20">
                              <td colSpan={8} className="p-4">
                                <div className="space-y-2.5">
                                  <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                                    <ShieldCheck size={14} className="text-primary" />
                                    <span>
                                      {isAr
                                        ? "تفصيل أداء المهام العملية في هذه المحاولة:"
                                        : "Task-by-task practical performance:"}
                                    </span>
                                  </div>
                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                                    {attempt.taskResults.map((tr, i) => (
                                      <div
                                        key={tr.taskId}
                                        className="rounded-xl border border-border bg-card p-3 space-y-1"
                                      >
                                        <div className="flex items-center justify-between gap-2">
                                          <span className="font-bold text-foreground flex items-center gap-1.5">
                                            {tr.passed ? (
                                              <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                                            ) : (
                                              <XCircle size={14} className="text-rose-600 shrink-0" />
                                            )}
                                            <span>
                                              {i + 1}. {isAr ? tr.titleAr : tr.titleEn}
                                            </span>
                                          </span>
                                          <span className="font-mono tabular-nums text-muted-foreground">
                                            {tr.earnedPoints}/{tr.maxPoints}
                                          </span>
                                        </div>
                                        <p className="text-[11px] text-muted-foreground">
                                          {isAr ? tr.feedbackAr : tr.feedbackEn}
                                        </p>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
