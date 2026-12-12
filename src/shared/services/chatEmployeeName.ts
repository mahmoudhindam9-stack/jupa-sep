import type { Employee, SystemUser } from "./erpTypes";

export type ChatLanguage = "ar" | "en";

export interface LocalizedChatNameSet {
  nameAr: string;
  nameEn: string;
  displayName: string;
  matchedEmployee?: Employee;
}

export interface EnglishNameValidationResult {
  valid: boolean;
  normalized: string;
  errorAr?: string;
}

/**
 * Validates that the English name entered for a new employee is non-empty
 * and contains English (Latin) letters.
 */
export function validateRequiredEmployeeEnglishName(
  rawNameEn: string | undefined | null,
): EnglishNameValidationResult {
  const normalized = String(rawNameEn || "")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalized) {
    return {
      valid: false,
      normalized: "",
      errorAr: "يرجى إدخال اسم الموظف بالإنجليزي (حقل إجباري).",
    };
  }

  if (!/[A-Za-z]/.test(normalized)) {
    return {
      valid: false,
      normalized,
      errorAr: "يجب كتابة اسم الموظف بالإنجليزي باستخدام حروف إنجليزية (مثل: Ahmed Mohamed).",
    };
  }

  return { valid: true, normalized };
}

/**
 * Finds the matching HR Employee record for a SystemUser without mutating any data.
 * Priority: linked_user_id -> linked_username -> employee_code -> email -> phone -> full_name.
 */
export function findMatchingHrEmployeeForUser(
  user: Partial<SystemUser> | null | undefined,
  hrEmployees: Employee[] | undefined | null,
): Employee | undefined {
  if (!user || !Array.isArray(hrEmployees) || hrEmployees.length === 0) {
    return undefined;
  }

  const uId = String(user.id || "").trim();
  const uUsername = String(user.username || "")
    .trim()
    .toLowerCase();
  const uCode = String(user.employee_code || "").trim();
  const uEmail = String(user.email || "")
    .trim()
    .toLowerCase();
  const uPhone = String(user.phone || "")
    .replace(/\s+/g, "")
    .trim();
  const uFullName = String(user.full_name || "")
    .trim()
    .toLowerCase();
  const uFullNameEn = String(user.full_name_en || "")
    .trim()
    .toLowerCase();

  if (uId) {
    const byLinkedId = hrEmployees.find(
      (emp) => String(emp.linked_user_id || "").trim() === uId,
    );
    if (byLinkedId) return byLinkedId;
  }

  if (uUsername) {
    const byLinkedUsername = hrEmployees.find(
      (emp) =>
        String(emp.linked_username || "")
          .trim()
          .toLowerCase() === uUsername,
    );
    if (byLinkedUsername) return byLinkedUsername;
  }

  if (uCode) {
    const byCode = hrEmployees.find(
      (emp) => String(emp.employee_code || "").trim() === uCode,
    );
    if (byCode) return byCode;
  }

  if (uEmail) {
    const byEmail = hrEmployees.find(
      (emp) =>
        String(emp.email || "")
          .trim()
          .toLowerCase() === uEmail,
    );
    if (byEmail) return byEmail;
  }

  if (uPhone && uPhone !== "-") {
    const byPhone = hrEmployees.find(
      (emp) =>
        String(emp.phone || "")
          .replace(/\s+/g, "")
          .trim() === uPhone,
    );
    if (byPhone) return byPhone;
  }

  if (uFullName || uFullNameEn) {
    const byName = hrEmployees.find((emp) => {
      const empAr = String(emp.name || "")
        .trim()
        .toLowerCase();
      const empEn = String(emp.name_en || "")
        .trim()
        .toLowerCase();
      return (
        (Boolean(uFullName) && (empAr === uFullName || empEn === uFullName)) ||
        (Boolean(uFullNameEn) && (empEn === uFullNameEn || empAr === uFullNameEn))
      );
    });
    if (byName) return byName;
  }

  return undefined;
}

/**
 * Resolves the exact employee display name according to the active chat language:
 * - "en" => English employee name (fallback to Arabic name if not yet filled)
 * - "ar" => Arabic employee name (fallback to English name if Arabic is empty)
 */
export function resolveLocalizedEmployeeName(
  names: {
    nameAr?: string | null;
    nameEn?: string | null;
    fallbackName?: string | null;
  },
  chatLang: ChatLanguage,
): string {
  const ar = String(names.nameAr || "").trim();
  const en = String(names.nameEn || "").trim();
  const fallback = String(names.fallbackName || "").trim();

  if (chatLang === "en") {
    return en || ar || fallback;
  }
  return ar || en || fallback;
}

/**
 * Builds the exact Arabic, English, and active-language display name for a chat contact
 * by preferring the exact name entered on the linked HR Employee record (never mangled).
 */
export function buildChatEmployeeNames(
  user: Partial<SystemUser>,
  hrEmployees: Employee[] | undefined | null,
  fallbackFormattedName: string,
  chatLang: ChatLanguage,
): LocalizedChatNameSet {
  const matchedEmployee = findMatchingHrEmployeeForUser(user, hrEmployees);

  const exactEmpNameAr = String(matchedEmployee?.name || "").trim();
  const exactEmpNameEn = String(matchedEmployee?.name_en || "").trim();
  const userFullName = String(user.full_name || "").trim();
  const userFullNameEn = String(user.full_name_en || "").trim();

  const nameAr = exactEmpNameAr || userFullName || String(fallbackFormattedName || "").trim();
  const nameEn = exactEmpNameEn || userFullNameEn || "";

  const displayName = resolveLocalizedEmployeeName(
    { nameAr, nameEn, fallbackName: fallbackFormattedName },
    chatLang,
  );

  return {
    nameAr,
    nameEn,
    displayName,
    matchedEmployee,
  };
}

/**
 * Dynamically resolves a message's sender (or reply sender) name in the current chat language
 * using the live chat contacts map so historical messages also reflect the active chat language.
 */
export function resolveMessageParticipantDisplayName(
  participantId: string | undefined | null,
  storedFallbackName: string | undefined | null,
  contactsById: ReadonlyMap<
    string,
    { name?: string; name_ar?: string; name_en?: string }
  >,
  chatLang: ChatLanguage,
): string {
  const fallback = String(storedFallbackName || "").trim();
  const id = String(participantId || "").trim();
  if (!id) return fallback;

  const contact = contactsById.get(id);
  if (!contact) return fallback;

  return resolveLocalizedEmployeeName(
    {
      nameAr: contact.name_ar || contact.name,
      nameEn: contact.name_en,
      fallbackName: fallback,
    },
    chatLang,
  );
}
