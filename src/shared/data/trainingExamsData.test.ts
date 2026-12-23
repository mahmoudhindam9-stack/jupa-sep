import { describe, expect, it } from "vitest";
import { TRAINING_COURSES } from "./trainingCatalog";
import {
  EXAM_DIFFICULTIES,
  evaluateSimulationTask,
  getTasksForExam,
} from "./trainingExamsData";
import {
  buildExamAttemptsCsv,
  computeExamSummaryStats,
  formatExamDuration,
} from "@/shared/services/trainingExamStore";
import {
  getDefaultPermissionsForRole,
  resolveTrainingExamAccess,
} from "@/shared/services/userAuthorization";

describe("Practical Training Simulation Exams", () => {
  it("provides 3 difficulty levels with progressive task counts and time limits across all 6 specialties", () => {
    expect(EXAM_DIFFICULTIES.easy.taskCount).toBe(3);
    expect(EXAM_DIFFICULTIES.medium.taskCount).toBe(4);
    expect(EXAM_DIFFICULTIES.hard.taskCount).toBe(5);
    expect(EXAM_DIFFICULTIES.easy.timeLimitSeconds).toBeGreaterThan(
      EXAM_DIFFICULTIES.medium.timeLimitSeconds,
    );
    expect(EXAM_DIFFICULTIES.medium.timeLimitSeconds).toBeGreaterThan(
      EXAM_DIFFICULTIES.hard.timeLimitSeconds,
    );

    for (const course of TRAINING_COURSES) {
      expect(getTasksForExam(course.id, "easy")).toHaveLength(3);
      expect(getTasksForExam(course.id, "medium")).toHaveLength(4);
      expect(getTasksForExam(course.id, "hard")).toHaveLength(5);
    }
  });

  it("accurately evaluates hands-on operational submissions across ERP simulation types", () => {
    // 1. Cashier POS checkout with discount & note
    const posTask = getTasksForExam("02_Cashier", "medium")[3];
    const posPass = evaluateSimulationTask(posTask, {
      cart: { pizza: 1, fries: 2 },
      orderType: "dine_in",
      paymentMethod: "wallet",
      discountPercent: 10,
      note: "بدون بصل",
    });
    expect(posPass.passed).toBe(true);
    expect(posPass.earnedPoints).toBe(posTask.maxPoints);

    const posFail = evaluateSimulationTask(posTask, {
      cart: { pizza: 1 },
      orderType: "takeaway",
      paymentMethod: "cash",
      discountPercent: 0,
      note: "",
    });
    expect(posFail.passed).toBe(false);
    expect(posFail.earnedPoints).toBe(0);

    // 2. Accountant double-entry balanced journal
    const journalTask = getTasksForExam("04_Accountant", "easy")[1];
    const journalPass = evaluateSimulationTask(journalTask, {
      lines: [
        { account: "raw_inventory", debit: 850, credit: 0 },
        { account: "main_treasury", debit: 0, credit: 850 },
      ],
    });
    expect(journalPass.passed).toBe(true);

    const journalUnbalanced = evaluateSimulationTask(journalTask, {
      lines: [
        { account: "raw_inventory", debit: 850, credit: 0 },
        { account: "main_treasury", debit: 0, credit: 500 },
      ],
    });
    expect(journalUnbalanced.passed).toBe(false);

    // 3. Kitchen allergen safety stop
    const allergenTask = getTasksForExam("05_Kitchen", "easy")[2];
    const allergenPass = evaluateSimulationTask(allergenTask, {
      openedRecipe: true,
      weightGrams: 150,
      safetyAction: "hold_and_alert_captain",
    });
    expect(allergenPass.passed).toBe(true);
  });

  it("enforces role-based specialty exam access: staff take own specialty only, managers take all & view all results", () => {
    // Admin / Manager -> all 6 tracks + full results dashboard
    const adminAccess = resolveTrainingExamAccess(
      { role: "super_admin", username: "admin" },
      getDefaultPermissionsForRole("admin"),
    );
    expect(adminAccess.canAccessExamsPage).toBe(true);
    expect(adminAccess.canTakeAllExams).toBe(true);
    expect(adminAccess.canViewAllResults).toBe(true);
    expect(adminAccess.allowedCourseIds).toHaveLength(6);

    const managerAccess = resolveTrainingExamAccess(
      { role: "manager", username: "branch_mgr" },
      getDefaultPermissionsForRole("manager"),
    );
    expect(managerAccess.canTakeAllExams).toBe(true);
    expect(managerAccess.canViewAllResults).toBe(true);
    expect(managerAccess.allowedCourseIds).toHaveLength(6);

    // Cashier -> only 02_Cashier, no global results
    const cashierAccess = resolveTrainingExamAccess(
      { role: "cashier", username: "cashier1" },
      getDefaultPermissionsForRole("cashier"),
    );
    expect(cashierAccess.canAccessExamsPage).toBe(true);
    expect(cashierAccess.canTakeAllExams).toBe(false);
    expect(cashierAccess.canViewAllResults).toBe(false);
    expect(cashierAccess.allowedCourseIds).toEqual(["02_Cashier"]);

    // Captain -> only 03_Captain
    const captainAccess = resolveTrainingExamAccess(
      { role: "captain", username: "cap1" },
      getDefaultPermissionsForRole("captain"),
    );
    expect(captainAccess.allowedCourseIds).toEqual(["03_Captain"]);
    expect(captainAccess.canViewAllResults).toBe(false);

    // Kitchen -> only 05_Kitchen
    const kitchenAccess = resolveTrainingExamAccess(
      { role: "kitchen", username: "chef1" },
      getDefaultPermissionsForRole("kitchen"),
    );
    expect(kitchenAccess.allowedCourseIds).toEqual(["05_Kitchen"]);

    // Explicit permission override from Permissions Studio
    const customCashier = resolveTrainingExamAccess(
      { role: "cashier", username: "cross_trained" },
      {
        ...getDefaultPermissionsForRole("cashier"),
        training_exam_captain: true,
      },
    );
    expect(customCashier.allowedCourseIds).toEqual(["02_Cashier", "03_Captain"]);

    // Explicit revoke of exams page
    const blockedStaff = resolveTrainingExamAccess(
      { role: "cashier", username: "restricted" },
      { ...getDefaultPermissionsForRole("cashier"), page_training_exams: false },
    );
    expect(blockedStaff.canAccessExamsPage).toBe(false);
    expect(blockedStaff.allowedCourseIds).toEqual([]);
  });

  it("computes exam summary statistics, duration formatting, and CSV export cleanly", () => {
    expect(formatExamDuration(125)).toBe("02:05");
    const sampleAttempts = [
      {
        id: "a1",
        userId: "u1",
        username: "sara",
        fullName: "Sara Ali",
        userRole: "cashier",
        courseId: "02_Cashier" as const,
        difficulty: "easy" as const,
        startedAt: "2026-06-01T10:00:00Z",
        completedAt: "2026-06-01T10:03:00Z",
        durationSeconds: 180,
        timeLimitSeconds: 300,
        timedOut: false,
        earnedPoints: 75,
        totalPoints: 75,
        scorePercent: 100,
        passThreshold: 70,
        passed: true,
        taskResults: [],
      },
      {
        id: "a2",
        userId: "u2",
        username: "omar",
        fullName: "Omar Hassan",
        userRole: "kitchen",
        courseId: "05_Kitchen" as const,
        difficulty: "hard" as const,
        startedAt: "2026-06-01T11:00:00Z",
        completedAt: "2026-06-01T11:04:00Z",
        durationSeconds: 240,
        timeLimitSeconds: 240,
        timedOut: true,
        earnedPoints: 60,
        totalPoints: 150,
        scorePercent: 40,
        passThreshold: 80,
        passed: false,
        taskResults: [],
      },
    ];

    const stats = computeExamSummaryStats(sampleAttempts);
    expect(stats.totalAttempts).toBe(2);
    expect(stats.passedCount).toBe(1);
    expect(stats.passRatePercent).toBe(50);
    expect(stats.avgScorePercent).toBe(70);
    expect(stats.uniqueEmployeesCount).toBe(2);

    const csv = buildExamAttemptsCsv(sampleAttempts);
    expect(csv).toContain("Sara Ali");
    expect(csv).toContain("Omar Hassan");
    expect(csv).toContain("PASS");
    expect(csv).toContain("FAIL");
  });
});
