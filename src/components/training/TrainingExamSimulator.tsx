import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Award,
  CheckCircle2,
  Clock,
  HelpCircle,
  RotateCcw,
  X,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { TrainingCourseSection, TrainingLanguage } from "@/shared/data/trainingCatalog";
import {
  EXAM_DIFFICULTIES,
  type ExamDifficulty,
  type TaskEvaluationResult,
  evaluateSimulationTask,
  getTasksForExam,
} from "@/shared/data/trainingExamsData";
import {
  type TrainingExamAttempt,
  formatExamDuration,
  recordTrainingExamAttempt,
} from "@/shared/services/trainingExamStore";
import { ExamSimulationWidget } from "./ExamSimulationWidgets";

interface TrainingExamSimulatorProps {
  course: TrainingCourseSection;
  difficulty: ExamDifficulty;
  lang: TrainingLanguage;
  userIdentity: {
    userId: string;
    username: string;
    fullName: string;
    role: string;
  };
  onExit: () => void;
  onRetrySame: () => void;
  onViewResultsTab?: () => void;
}

export const TrainingExamSimulator: React.FC<TrainingExamSimulatorProps> = ({
  course,
  difficulty,
  lang,
  userIdentity,
  onExit,
  onRetrySame,
  onViewResultsTab,
}) => {
  const isAr = lang === "ar";
  const diffConfig = EXAM_DIFFICULTIES[difficulty];
  const tasks = useMemo(() => getTasksForExam(course.id, difficulty), [course.id, difficulty]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [results, setResults] = useState<TaskEvaluationResult[]>([]);
  const [remainingSeconds, setRemainingSeconds] = useState(diffConfig.timeLimitSeconds);
  const [showHint, setShowHint] = useState(false);
  const [completedAttempt, setCompletedAttempt] = useState<TrainingExamAttempt | null>(null);
  const [lastStepFeedback, setLastStepFeedback] = useState<TaskEvaluationResult | null>(null);

  const startedAtRef = useRef<string>(new Date().toISOString());
  const finishedRef = useRef(false);

  const finalizeExam = (finalResults: TaskEvaluationResult[], timedOut: boolean) => {
    if (finishedRef.current) return;
    finishedRef.current = true;

    // Fill any uncompleted tasks as missed on timeout
    const fullResults: TaskEvaluationResult[] = tasks.map((t) => {
      const existing = finalResults.find((r) => r.taskId === t.id);
      if (existing) return existing;
      return {
        taskId: t.id,
        titleAr: t.titleAr,
        titleEn: t.titleEn,
        earnedPoints: 0,
        maxPoints: t.maxPoints,
        passed: false,
        feedbackAr: "انتهى وقت الاختبار قبل إتمام هذه المهمة.",
        feedbackEn: "Exam time expired before completing this task.",
        checklist: [],
      };
    });

    const earnedPoints = fullResults.reduce((s, r) => s + r.earnedPoints, 0);
    const totalPoints = fullResults.reduce((s, r) => s + r.maxPoints, 0);
    const scorePercent = totalPoints > 0 ? Math.round((earnedPoints / totalPoints) * 100) : 0;
    const durationSeconds = Math.min(
      diffConfig.timeLimitSeconds,
      Math.max(1, diffConfig.timeLimitSeconds - remainingSeconds),
    );
    const passed = scorePercent >= diffConfig.passThreshold;

    const saved = recordTrainingExamAttempt({
      userId: userIdentity.userId || userIdentity.username || "staff",
      username: userIdentity.username || "staff",
      fullName: userIdentity.fullName || userIdentity.username || "موظف",
      userRole: userIdentity.role || "cashier",
      courseId: course.id,
      difficulty,
      startedAt: startedAtRef.current,
      completedAt: new Date().toISOString(),
      durationSeconds,
      timeLimitSeconds: diffConfig.timeLimitSeconds,
      timedOut,
      earnedPoints,
      totalPoints,
      scorePercent,
      passThreshold: diffConfig.passThreshold,
      passed,
      taskResults: fullResults,
    });

    setResults(fullResults);
    setCompletedAttempt(saved);
  };

  // Live countdown timer
  useEffect(() => {
    if (completedAttempt) return;
    const id = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [completedAttempt]);

  // Trigger auto-finish cleanly when timer hits 0
  useEffect(() => {
    if (remainingSeconds === 0 && !completedAttempt && !finishedRef.current) {
      finalizeExam(results, true);
    }
  }, [remainingSeconds, completedAttempt, results]);

  const currentTask = tasks[currentIndex];
  const isUrgentTime = remainingSeconds <= 45;

  const handleTaskSubmit = (submission: Record<string, any>) => {
    if (!currentTask || completedAttempt) return;
    const evaluation = evaluateSimulationTask(currentTask, submission);
    const nextResults = [...results, evaluation];
    setResults(nextResults);
    setLastStepFeedback(evaluation);
    setShowHint(false);

    if (currentIndex + 1 >= tasks.length) {
      finalizeExam(nextResults, false);
    } else {
      setCurrentIndex((prev) => prev + 1);
    }
  };

  /* ---------------- FINAL RESULTS SCORECARD ---------------- */
  if (completedAttempt) {
    const passed = completedAttempt.passed;
    return (
      <div className="space-y-6" dir={isAr ? "rtl" : "ltr"}>
        {/* Outcome Banner */}
        <div className="rounded-2xl border border-border bg-card p-6 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-4">
              <div
                className={cn(
                  "flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border",
                  passed
                    ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                    : "bg-rose-500/12 text-rose-600 dark:text-rose-400 border-rose-500/30",
                )}
              >
                {passed ? <Award size={28} /> : <AlertCircle size={28} />}
              </div>
              <div>
                <div className="text-xs font-semibold text-muted-foreground flex flex-wrap items-center gap-2">
                  <span>{isAr ? course.titleAr : course.titleEn}</span>
                  <span aria-hidden="true">·</span>
                  <span>{isAr ? `المستوى: ${diffConfig.labelAr}` : `Level: ${diffConfig.labelEn}`}</span>
                  {completedAttempt.timedOut && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-rose-600 dark:text-rose-400 font-bold">
                        {isAr ? "انتهى الوقت" : "Time Expired"}
                      </span>
                    </>
                  )}
                </div>
                <h2 className="text-xl sm:text-2xl font-bold text-foreground mt-1">
                  {passed
                    ? isAr
                      ? "ناجح — تم اجتياز الاختبار العملي بنجاح"
                      : "Passed — Practical Simulation Completed"
                    : isAr
                      ? "لم يجتز — يحتاج مزيداً من التدريب العملي"
                      : "Not Passed — Additional Practice Recommended"}
                </h2>
              </div>
            </div>

            <div className="text-start md:text-end">
              <div
                className={cn(
                  "text-3xl font-black font-mono tabular-nums",
                  passed ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400",
                )}
              >
                {completedAttempt.scorePercent}%
              </div>
              <div className="text-xs text-muted-foreground font-mono tabular-nums mt-0.5">
                {completedAttempt.earnedPoints} / {completedAttempt.totalPoints}{" "}
                {isAr ? `نقطة (النجاح ${completedAttempt.passThreshold}%)` : `pts (Pass ${completedAttempt.passThreshold}%)`}
              </div>
            </div>
          </div>

          {/* 4-metric strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-border">
            <div className="rounded-xl border border-border bg-muted/30 p-3">
              <div className="text-xs text-muted-foreground">{isAr ? "المتدرّب" : "Examinee"}</div>
              <div className="text-sm font-bold text-foreground mt-1 truncate">{completedAttempt.fullName}</div>
            </div>
            <div className="rounded-xl border border-border bg-muted/30 p-3">
              <div className="text-xs text-muted-foreground">{isAr ? "المهام المجتازة" : "Tasks Passed"}</div>
              <div className="text-sm font-bold font-mono tabular-nums text-foreground mt-1">
                {completedAttempt.taskResults.filter((r) => r.passed).length} / {completedAttempt.taskResults.length}
              </div>
            </div>
            <div className="rounded-xl border border-border bg-muted/30 p-3">
              <div className="text-xs text-muted-foreground">{isAr ? "الزمن المستغرق" : "Time Used"}</div>
              <div className="text-sm font-bold font-mono tabular-nums text-foreground mt-1">
                {formatExamDuration(completedAttempt.durationSeconds)} / {formatExamDuration(completedAttempt.timeLimitSeconds)}
              </div>
            </div>
            <div className="rounded-xl border border-border bg-muted/30 p-3">
              <div className="text-xs text-muted-foreground">{isAr ? "الحالة النهائية" : "Verdict"}</div>
              <div
                className={cn(
                  "text-sm font-bold mt-1 flex items-center gap-1.5",
                  passed ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400",
                )}
              >
                {passed ? <CheckCircle2 size={15} /> : <XCircle size={15} />}
                <span>{passed ? (isAr ? "مؤهّل عملياً" : "Certified") : isAr ? "إعادة مطلوبة" : "Retry Needed"}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
            <Button type="button" variant="outline" onClick={onExit} className="h-10 px-4 rounded-lg font-bold cursor-pointer">
              {isAr ? "العودة لقسم الاختبارات" : "Back to Exams"}
            </Button>
            {onViewResultsTab && (
              <Button
                type="button"
                variant="outline"
                onClick={onViewResultsTab}
                className="h-10 px-4 rounded-lg font-bold cursor-pointer"
              >
                {isAr ? "عرض سجل النتائج" : "View Results Log"}
              </Button>
            )}
            <Button type="button" onClick={onRetrySame} className="h-10 px-5 rounded-lg font-bold cursor-pointer gap-1.5">
              <RotateCcw size={15} />
              <span>{isAr ? "إعادة نفس الاختبار" : "Retry Exam"}</span>
            </Button>
          </div>
        </div>

        {/* Detailed Task Breakdown */}
        <div className="rounded-2xl border border-border bg-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-border bg-muted/30 text-sm font-bold text-foreground">
            {isAr ? "تفاصيل تقييم المهام العملية" : "Detailed Practical Task Breakdown"}
          </div>
          <div className="divide-y divide-border">
            {completedAttempt.taskResults.map((tr, idx) => (
              <div key={tr.taskId} className="p-4 sm:p-5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    {tr.passed ? (
                      <CheckCircle2 size={18} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                    ) : (
                      <XCircle size={18} className="text-rose-600 dark:text-rose-400 shrink-0" />
                    )}
                    <span className="text-sm font-bold text-foreground">
                      {idx + 1}. {isAr ? tr.titleAr : tr.titleEn}
                    </span>
                  </div>
                  <span className="text-xs font-mono font-bold tabular-nums text-muted-foreground">
                    {tr.earnedPoints} / {tr.maxPoints} {isAr ? "نقطة" : "pts"}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">{isAr ? tr.feedbackAr : tr.feedbackEn}</p>
                {tr.checklist.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                    {tr.checklist.map((item, cIdx) => (
                      <div key={cIdx} className="flex items-center gap-1.5 text-xs">
                        {item.ok ? (
                          <CheckCircle2 size={13} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <XCircle size={13} className="text-rose-600 dark:text-rose-400 shrink-0" />
                        )}
                        <span className={item.ok ? "text-foreground" : "text-muted-foreground"}>
                          {isAr ? item.labelAr : item.labelEn}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  /* ---------------- LIVE TWO-ZONE SIMULATION SANDBOX ---------------- */
  return (
    <div className="space-y-4" dir={isAr ? "rtl" : "ltr"}>
      {/* Top Exam Control Bar */}
      <div className="rounded-2xl border border-border bg-card px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="text-sm font-bold text-foreground">
            {isAr ? course.titleAr : course.titleEn}
          </span>
          <span aria-hidden="true">·</span>
          <span>{isAr ? `المستوى: ${diffConfig.labelAr}` : `Level: ${diffConfig.labelEn}`}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums font-semibold text-foreground">
            {isAr ? `مهمة ${currentIndex + 1} من ${tasks.length}` : `Task ${currentIndex + 1} of ${tasks.length}`}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <div
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-bold font-mono tabular-nums",
              isUrgentTime
                ? "border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400"
                : "border-border bg-muted/40 text-foreground",
            )}
          >
            <Clock size={15} />
            <span>{formatExamDuration(remainingSeconds)}</span>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onExit}
            className="h-9 px-3 rounded-lg text-xs font-bold cursor-pointer gap-1.5"
          >
            <X size={14} />
            <span>{isAr ? "إنهاء وخروج" : "Exit"}</span>
          </Button>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
        <div
          className="h-full bg-primary transition-all duration-300"
          style={{ width: `${((currentIndex + 1) / tasks.length) * 100}%` }}
        />
      </div>

      {/* Previous step quick feedback banner */}
      {lastStepFeedback && (
        <div
          className={cn(
            "rounded-xl border px-4 py-2.5 text-xs flex items-center justify-between gap-3",
            lastStepFeedback.passed
              ? "border-emerald-500/35 bg-emerald-500/8 text-emerald-800 dark:text-emerald-200"
              : "border-amber-500/35 bg-amber-500/8 text-amber-800 dark:text-amber-200",
          )}
        >
          <div className="flex items-center gap-2 font-semibold">
            {lastStepFeedback.passed ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
            <span>
              {isAr ? `نتيجة المهمة السابقة: ${lastStepFeedback.feedbackAr}` : `Previous task: ${lastStepFeedback.feedbackEn}`}
            </span>
          </div>
          <span className="font-mono font-bold tabular-nums shrink-0">
            {lastStepFeedback.earnedPoints}/{lastStepFeedback.maxPoints}
          </span>
        </div>
      )}

      {/* Two-Zone Sandbox Layout (Mission Deck + Live ERP Simulation Stage) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Zone 1: Mission Brief & Task Checklist (4 cols) */}
        <div className="lg:col-span-4 rounded-2xl border border-border bg-card p-5 space-y-4">
          <div className="text-xs font-mono text-muted-foreground flex items-center justify-between">
            <span>{currentTask.screenBadge}</span>
            <span className="tabular-nums">
              {currentTask.maxPoints} {isAr ? "نقطة" : "pts"}
            </span>
          </div>

          <h3 className="text-base font-bold text-foreground leading-snug">
            {currentIndex + 1}. {isAr ? currentTask.titleAr : currentTask.titleEn}
          </h3>

          <p className="text-sm text-foreground/90 leading-relaxed">
            {isAr ? currentTask.scenarioAr : currentTask.scenarioEn}
          </p>

          {/* Optional Hint on Beginner & Intermediate */}
          {diffConfig.hintsEnabled ? (
            <div className="pt-2 border-t border-border space-y-2">
              <button
                type="button"
                onClick={() => setShowHint((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline cursor-pointer"
              >
                <HelpCircle size={14} />
                <span>{showHint ? (isAr ? "إخفاء الإرشاد" : "Hide Hint") : isAr ? "إظهار إرشاد مساعد" : "Show Hint"}</span>
              </button>
              {showHint && (
                <p className="text-xs text-muted-foreground leading-relaxed bg-muted/40 rounded-lg p-3">
                  {isAr ? currentTask.hintAr : currentTask.hintEn}
                </p>
              )}
            </div>
          ) : (
            <div className="pt-2 border-t border-border text-xs text-muted-foreground">
              {isAr ? "المستوى المتقدم: بدون إرشادات — اعتمد على خبرتك العملية." : "Advanced Level: No hints enabled."}
            </div>
          )}

          {/* Step dots / timeline */}
          <div className="pt-3 border-t border-border space-y-1.5">
            {tasks.map((t, idx) => {
              const res = results.find((r) => r.taskId === t.id);
              const isCurrent = idx === currentIndex;
              return (
                <div
                  key={t.id}
                  className={cn(
                    "flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-lg",
                    isCurrent ? "bg-primary/10 text-primary font-bold" : "text-muted-foreground",
                  )}
                >
                  <span className="truncate">
                    {idx + 1}. {isAr ? t.titleAr : t.titleEn}
                  </span>
                  {res ? (
                    res.passed ? (
                      <CheckCircle2 size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                    ) : (
                      <XCircle size={14} className="text-rose-600 dark:text-rose-400 shrink-0" />
                    )
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>

        {/* Zone 2: Interactive Application Simulation Stage (8 cols) */}
        <div className="lg:col-span-8 rounded-2xl border border-border bg-card p-5 sm:p-6">
          <ExamSimulationWidget task={currentTask} isAr={isAr} onSubmitTask={handleTaskSubmit} />
        </div>
      </div>
    </div>
  );
};
