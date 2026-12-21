export interface DirectoryIdentityRecord {
  id?: unknown;
  username?: unknown;
  email?: unknown;
  employee_code?: unknown;
  updated_at?: unknown;
  created_at?: unknown;
  password_changed_at?: unknown;
}

function normalize(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function recordTimestamp(record: DirectoryIdentityRecord): number {
  const raw = record.updated_at || record.password_changed_at || record.created_at || 0;
  const parsed = typeof raw === "number" ? raw : Date.parse(String(raw || ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

function credentialTimestamp(record: DirectoryIdentityRecord): number {
  const raw = record.password_changed_at || record.updated_at || record.created_at || 0;
  const parsed = typeof raw === "number" ? raw : Date.parse(String(raw || ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Resolve a Users-directory record deterministically.
 *
 * Exact ID/email/username matches always outrank aliases. When legacy and Auth
 * rows share the same email or username, prefer the stable Supabase UUID row,
 * then the newest record timestamp, then a stable ID tie-breaker. Never depend
 * on whichever duplicate happens to appear first in a JSON array.
 */
export function selectDirectoryUserByIdentity<T extends DirectoryIdentityRecord>(
  users: readonly T[] | null | undefined,
  rawIdentity: unknown,
): T | null {
  const identity = normalize(rawIdentity);
  if (!identity || !Array.isArray(users) || users.length === 0) return null;

  const base = identity.includes("@") ? identity.split("@")[0] : identity;
  const ranked = users
    .map((user) => {
      const id = normalize(user?.id);
      const username = normalize(user?.username);
      const email = normalize(user?.email);
      const employeeCode = normalize(user?.employee_code);
      let score = 0;

      if (id && id === identity) score = 1000;
      else if (username && username === identity) score = 900;
      else if (email && email === identity) score = 900;
      else if (employeeCode && employeeCode === identity) score = 800;
      else if (base && username === base) score = 700;
      else if (base && email && email.split("@")[0] === base) score = 650;
      else if (base && username && username.split("@")[0] === base) score = 600;

      return {
        user,
        score,
        stableId: id,
        isUuid: isUuid(id),
        timestamp: recordTimestamp(user),
      };
    })
    .filter((entry) => entry.score > 0)
    .sort((left, right) => {
      if (left.score !== right.score) return right.score - left.score;
      if (left.isUuid !== right.isUuid) return left.isUuid ? -1 : 1;
      if (left.timestamp !== right.timestamp) return right.timestamp - left.timestamp;
      return left.stableId.localeCompare(right.stableId);
    });

  const selected = ranked[0];
  if (!selected) return null;

  // Keep the Auth UUID as the stable identity, but do not discard local-only
  // credentials required for offline login when a duplicate Auth row has no
  // cached password. Display names use the newest non-empty Users record.
  const resolved: Record<string, any> = { ...(selected.user as any) };
  const newestDisplayRecord = ranked
    .filter((entry) => normalize((entry.user as any)?.full_name))
    .sort((left, right) => {
      if (left.timestamp !== right.timestamp) return right.timestamp - left.timestamp;
      return left.stableId.localeCompare(right.stableId);
    })[0];
  if (newestDisplayRecord) {
    resolved.full_name = (newestDisplayRecord.user as any).full_name;
  }

  if (!normalize(resolved.password)) {
    const passwordRecord = [...ranked]
      .filter((entry) => normalize((entry.user as any)?.password))
      .sort((left, right) => {
        const leftChanged = credentialTimestamp(left.user);
        const rightChanged = credentialTimestamp(right.user);
        if (leftChanged !== rightChanged) return rightChanged - leftChanged;
        return left.stableId.localeCompare(right.stableId);
      })[0];
    if (passwordRecord) {
      resolved.password = (passwordRecord.user as any).password;
      resolved.password_changed_at =
        (passwordRecord.user as any).password_changed_at ||
        resolved.password_changed_at;
      resolved.must_change_password =
        resolved.must_change_password ??
        (passwordRecord.user as any).must_change_password;
    }
  }

  return resolved as T;
}


/**
 * Resolve the active local user for cloud sync.
 *
 * The explicitly selected local identity remains authoritative. When that
 * identity no longer resolves because its username was renamed remotely, the
 * same Supabase Auth UUID may recover the canonical Users row. This fallback
 * must never override an active identity that resolves to a different user.
 */
export function selectDirectoryUserForCloudSync<T extends DirectoryIdentityRecord>(
  users: readonly T[] | null | undefined,
  rawIdentity: unknown,
  authUserId: unknown,
): T | null {
  const identityMatch = selectDirectoryUserByIdentity(users, rawIdentity);
  if (identityMatch) return identityMatch;

  const stableAuthId = normalize(authUserId);
  if (!isUuid(stableAuthId) || !Array.isArray(users)) return null;
  return users.find((user) => normalize(user?.id) === stableAuthId) || null;
}
