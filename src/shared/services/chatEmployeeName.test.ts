import { describe, expect, it } from "vitest";
import {
  buildChatEmployeeNames,
  findMatchingHrEmployeeForUser,
  resolveLocalizedEmployeeName,
  resolveMessageParticipantDisplayName,
  validateRequiredEmployeeEnglishName,
} from "./chatEmployeeName";
import { erpStore } from "./erpStore";
import type { Employee, SystemUser } from "./erpTypes";

describe("Employee mandatory English name & localized chat display names", () => {
  it("validates mandatory English name for new employees", () => {
    expect(validateRequiredEmployeeEnglishName("").valid).toBe(false);
    expect(validateRequiredEmployeeEnglishName("   ").valid).toBe(false);
    expect(validateRequiredEmployeeEnglishName("أحمد محمد").valid).toBe(false);

    const ok = validateRequiredEmployeeEnglishName("  Ahmed   Mohamed  ");
    expect(ok.valid).toBe(true);
    expect(ok.normalized).toBe("Ahmed Mohamed");
  });

  it("displays exact entered HR employee Arabic name when chat is Arabic and English name when chat is English", () => {
    const hrEmployees: Employee[] = [
      {
        id: "emp-9001",
        employee_code: "9001",
        name: "محمود هندام",
        name_en: "Mahmoud Hindam",
        job_title: "مدير التشغيل",
        department: "الإدارة",
        phone: "+201001234567",
        email: "mahmoud.ops@restocash.com",
        hire_date: "2026-01-01",
        salary: 12000,
        currency: "EGP",
        status: "active",
      },
    ];

    const user: SystemUser = {
      id: "u-9001",
      employee_code: "9001",
      full_name: "mahmoud.ops",
      username: "admin",
      email: "mahmoud.ops@restocash.com",
      phone: "+201001234567",
      role: "super_admin",
      created_at: "2026-01-01T00:00:00.000Z",
    };

    const matched = findMatchingHrEmployeeForUser(user, hrEmployees);
    expect(matched?.id).toBe("emp-9001");

    // Arabic chat language must show exact entered Arabic employee name (never overwritten by "المدير العام")
    const arResult = buildChatEmployeeNames(user, hrEmployees, "المدير العام", "ar");
    expect(arResult.displayName).toBe("محمود هندام");
    expect(arResult.nameAr).toBe("محمود هندام");
    expect(arResult.nameEn).toBe("Mahmoud Hindam");

    // English chat language must show exact entered English employee name
    const enResult = buildChatEmployeeNames(user, hrEmployees, "المدير العام", "en");
    expect(enResult.displayName).toBe("Mahmoud Hindam");
  });

  it("falls back cleanly when legacy employee has only one language filled", () => {
    expect(
      resolveLocalizedEmployeeName({ nameAr: "كريم علي", nameEn: "", fallbackName: "karim" }, "en"),
    ).toBe("كريم علي");
    expect(
      resolveLocalizedEmployeeName({ nameAr: "", nameEn: "Karim Ali", fallbackName: "karim" }, "ar"),
    ).toBe("Karim Ali");
  });

  it("dynamically resolves historical message participant names when switching chat language", () => {
    const contacts = new Map<string, { name: string; name_ar?: string; name_en?: string }>([
      [
        "user-emp-u-9001",
        {
          name: "Mahmoud Hindam",
          name_ar: "محمود هندام",
          name_en: "Mahmoud Hindam",
        },
      ],
    ]);

    expect(
      resolveMessageParticipantDisplayName("user-emp-u-9001", "محمود هندام", contacts, "en"),
    ).toBe("Mahmoud Hindam");

    expect(
      resolveMessageParticipantDisplayName("user-emp-u-9001", "Mahmoud Hindam", contacts, "ar"),
    ).toBe("محمود هندام");
  });

  it("persists name_en in erpStore.addEmployee and syncs name & name_en to linked SystemUser on updateEmployee", () => {
    const code = `99${Date.now().toString().slice(-4)}`;
    const createdUser: SystemUser = {
      id: `u-test-${code}`,
      employee_code: code,
      full_name: "طارق حسن",
      full_name_en: "Tarek Hassan",
      username: `tarek.${code}`,
      email: `tarek.${code}@restocash.com`,
      phone: "+201112223344",
      role: "cashier",
      created_at: new Date().toISOString(),
    };
    erpStore.upsertUser(createdUser);

    const createdEmp = erpStore.addEmployee({
      employee_code: code,
      name: "طارق حسن",
      name_en: "Tarek Hassan",
      job_title: "كاشير",
      department: "الصالة والتوصيل",
      phone: "+201112223344",
      email: `tarek.${code}@restocash.com`,
      hire_date: "2026-04-01",
      salary: 6000,
      currency: "EGP",
      status: "active",
    });

    expect(createdEmp.name).toBe("طارق حسن");
    expect(createdEmp.name_en).toBe("Tarek Hassan");

    erpStore.updateEmployee(createdEmp.id, {
      name: "طارق حسن محمود",
      name_en: "Tarek Hassan Mahmoud",
    });

    const refreshedEmp = erpStore.getEmployees().find((e) => e.id === createdEmp.id);
    const refreshedUser = erpStore.getUsers().find((u) => u.id === createdUser.id);
    expect(refreshedEmp?.name).toBe("طارق حسن محمود");
    expect(refreshedEmp?.name_en).toBe("Tarek Hassan Mahmoud");
    expect(refreshedUser?.full_name).toBe("طارق حسن محمود");
    expect(refreshedUser?.full_name_en).toBe("Tarek Hassan Mahmoud");
  });
});
