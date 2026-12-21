const STABLE_AUTH_USER_ID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseTimestamp(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const parsed = Date.parse(String(value ?? ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

function recordTimestamp(user: Record<string, any>): number {
  return parseTimestamp(user.updated_at ?? user._updatedAt ?? user.created_at);
}

function credentialTimestamp(user: Record<string, any>): number {
  return parseTimestamp(
    user.password_changed_at ?? user.updated_at ?? user.created_at,
  );
}

/**
 * Collapse duplicate representations of one Supabase Auth user by its stable
 * UUID. The newest profile owns mutable identity fields (including username);
 * missing local password/permissions are retained without allowing a stale
 * alias to survive as a second local account.
 *
 * Non-UUID legacy/local IDs are deliberately left untouched.
 */
export function mergeDirectoryUsersByStableId<T>(
  users: readonly T[] | null | undefined,
): T[] {
  if (!Array.isArray(users) || users.length === 0) return [];

  const result: T[] = [];
  const indexByAuthId = new Map<string, number>();

  for (const rawUser of users) {
    if (!rawUser || typeof rawUser !== "object") continue;
    const user = rawUser as unknown as Record<string, any>;
    const authId = String(user.id || "").trim().toLowerCase();

    if (!STABLE_AUTH_USER_ID_REGEX.test(authId)) {
      result.push(rawUser);
      continue;
    }

    const existingIndex = indexByAuthId.get(authId);
    if (existingIndex === undefined) {
      indexByAuthId.set(authId, result.length);
      result.push(rawUser);
      continue;
    }

    const previous = result[existingIndex] as unknown as Record<string, any>;
    const incomingWins = recordTimestamp(user) > recordTimestamp(previous);
    const winner = incomingWins ? user : previous;
    const loser = incomingWins ? previous : user;
    const merged: Record<string, any> = { ...loser, ...winner };

    for (const field of [
      "username",
      "email",
      "full_name",
      "employee_code",
      "role",
      "phone",
      "permission_tier_id",
    ]) {
      if (!String(merged[field] ?? "").trim()) {
        merged[field] = winner[field] || loser[field];
      }
    }

    merged.permissions = {
      ...(loser.permissions && typeof loser.permissions === "object" ? loser.permissions : {}),
      ...(winner.permissions && typeof winner.permissions === "object" ? winner.permissions : {}),
    };

    const passwordSources = [winner, loser].filter(
      (candidate) => typeof candidate.password === "string" && candidate.password.trim(),
    );
    const credentialSource = passwordSources.sort(
      (left, right) => credentialTimestamp(right) - credentialTimestamp(left),
    )[0];

    if (credentialSource) {
      merged.password = credentialSource.password;
      if (credentialSource.password_changed_at) {
        merged.password_changed_at = credentialSource.password_changed_at;
      }
      if (credentialSource.must_change_password !== undefined) {
        merged.must_change_password = credentialSource.must_change_password;
      }
    } else {
      delete merged.password;
    }

    result[existingIndex] = merged as unknown as T;
  }

  return result;
}
