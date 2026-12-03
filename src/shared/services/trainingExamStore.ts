import type { TrainingRoleId } from "@/shared/data/trainingCatalog";
import type { ExamDifficulty, TaskEvaluationResult } from "@/shared/data/trainingExamsData";

export interface TrainingExamAttempt {
  id: string;
  userId: string;
  username: string;
  fullName: string;
  userRole: string;
  courseId: TrainingRoleId;
  difficulty: ExamDifficulty;
  startedAt: string;
  completedAt: string;
  durationSeconds: number;
  timeLimitSeconds: number;
  timedOut: boolean;
  earnedPoints: number;
  totalPoints: number;
  scorePercent: number;
  passThreshold: number;
  passed: boolean;
  taskResults: TaskEvaluationResult[];
}

export const TRAINING_EXAM_STORAGE_KEY = "restocash_training_exam_attempts_v1";
export const TRAINING_EXAMS_UPDATED_EVENT = "restocash:training-exams-updated";

function safeParseAttempts(raw: string | null): TrainingExamAttempt[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is TrainingExamAttempt =>
        Boolean(item && typeof item === "object" && typeof item.id === "string" && typeof item.courseId === "string"),
    );
  } catch {
    return [];
  }
}

export function loadTrainingExamAttempts(): TrainingExamAttempt[] {
  if (typeof window === "undefined") return [];
  try {
    const list = safeParseAttempts(window.localStorage.getItem(TRAINING_EXAM_STORAGE_KEY));
    return list.sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt));
  } catch {
    return [];
  }
}

function saveTrainingExamAttempts(attempts: TrainingExamAttempt[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(TRAINING_EXAM_STORAGE_KEY, JSON.stringify(attempts));
    window.dispatchEvent(new CustomEvent(TRAINING_EXAMS_UPDATED_EVENT));
  } catch {
    // ignore storage quota errors
  }
}

export function recordTrainingExamAttempt(
  attempt: Omit<TrainingExamAttempt, "id"> & { id?: string },
): TrainingExamAttempt {
  const fullAttempt: TrainingExamAttempt = {
    ...attempt,
    id:
      attempt.id ||
      `exam_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
  };
  const existing = loadTrainingExamAttempts();
  const next = [fullAttempt, ...existing].slice(0, 500);
  saveTrainingExamAttempts(next);
  return fullAttempt;
}

export function deleteTrainingExamAttempt(attemptId: string): void {
  const existing = loadTrainingExamAttempts();
  const next = existing.filter((item) => item.id !== attemptId);
  saveTrainingExamAttempts(next);
}

export function subscribeTrainingExamAttempts(listener: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handler = () => listener();
  window.addEventListener(TRAINING_EXAMS_UPDATED_EVENT, handler);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener(TRAINING_EXAMS_UPDATED_EVENT, handler);
    window.removeEventListener("storage", handler);
  };
}

export interface ExamSummaryStats {
  totalAttempts: number;
  passedCount: number;
  passRatePercent: number;
  avgScorePercent: number;
  avgDurationSeconds: number;
  uniqueEmployeesCount: number;
}

export function computeExamSummaryStats(attempts: TrainingExamAttempt[]): ExamSummaryStats {
  const totalAttempts = attempts.length;
  if (totalAttempts === 0) {
    return {
      totalAttempts: 0,
      passedCount: 0,
      passRatePercent: 0,
      avgScorePercent: 0,
      avgDurationSeconds: 0,
      uniqueEmployeesCount: 0,
    };
  }
  const passedCount = attempts.filter((a) => a.passed).length;
  const sumScore = attempts.reduce((acc, a) => acc + a.scorePercent, 0);
  const sumDuration = attempts.reduce((acc, a) => acc + a.durationSeconds, 0);
  const uniqueEmployees = new Set(
    attempts.map((a) => (a.username || a.userId || a.fullName).trim().toLowerCase()),
  );

  return {
    totalAttempts,
    passedCount,
    passRatePercent: Math.round((passedCount / totalAttempts) * 100),
    avgScorePercent: Math.round(sumScore / totalAttempts),
    avgDurationSeconds: Math.round(sumDuration / totalAttempts),
    uniqueEmployeesCount: uniqueEmployees.size,
  };
}

export function formatExamDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function buildExamAttemptsCsv(attempts: TrainingExamAttempt[]): string {
  const header = [
    "Attempt ID",
    "Employee Name",
    "Username",
    "Role",
    "Specialty",
    "Difficulty",
    "Score %",
    "Points",
    "Passed",
    "Duration (sec)",
    "Timed Out",
    "Completed At",
  ];
  const escapeCsv = (val: unknown) => {
    const s = String(val ?? "");
    if (s.includes(",") || s.includes('"') || s.includes("\n")) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const rows = attempts.map((a) =>
    [
      a.id,
      a.fullName,
      a.username,
      a.userRole,
      a.courseId,
      a.difficulty,
      `${a.scorePercent}%`,
      `${a.earnedPoints}/${a.totalPoints}`,
      a.passed ? "PASS" : "FAIL",
      a.durationSeconds,
      a.timedOut ? "YES" : "NO",
      a.completedAt,
    ]
      .map(escapeCsv)
      .join(","),
  );
  return "\uFEFF" + [header.join(","), ...rows].join("\n");
}
