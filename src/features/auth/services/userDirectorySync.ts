import { authService } from "@/features/auth/services/authService";
import { supabase } from "@/integrations/supabase/client";
import { consolidateFirstAdminUsers } from "@/shared/services/erpDefaults";
import { erpStore, type SystemUser } from "@/shared/services/erpStore";
import { resolveCentralSyncGatewayUrl } from "@/shared/services/centralSyncClient";

const QUEUE_KEY = "restocash_pending_user_sync_v1";
const SECRET_PREFIX = "restocash_pending_user_secret_v1:";
const DELETED_USERS_KEY = "restocash_deleted_usernames_v1";
const CHANGE_EVENT = "restocash-user-sync-updated";
export const GLOBAL_USERS_SYNC_SHIFT_ID = "GLOBAL_USERS_DIRECTORY_SYNC_V1";

export function readDeletedUsernames(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(DELETED_USERS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.map((u) => String(u || "").trim().toLowerCase()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

export function addDeletedUsername(username: string): void {
  if (typeof window === "undefined") return;
  const norm = String(username || "").trim().toLowerCase();
  if (!norm) return;
  try {
    const set = new Set(readDeletedUsernames());
    set.add(norm);
    window.localStorage.setItem(DELETED_USERS_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // ignore
  }
}

export function removeDeletedUsername(username: string): void {
  if (typeof window === "undefined") return;
  const norm = String(username || "").trim().toLowerCase();
  if (!norm) return;
  try {
    const next = readDeletedUsernames().filter((u) => u !== norm);
    window.localStorage.setItem(DELETED_USERS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

let lastPushedUsersDirectoryFingerprint = "";
let lastLocalUsersDirectoryFingerprint = "";

export function resetUsersDirectoryPushCache(): void {
  lastPushedUsersDirectoryFingerprint = "";
  lastLocalUsersDirectoryFingerprint = "";
}

type UsersDirectorySnapshot = {
  users: SystemUser[];
  userPermissions: Record<string, any>;
  permissionTiers?: any[];
  deletedPermissionTierIds?: string[];
  deletedUsernames: string[];
  employees?: any[];
  deletedEmployeeIds?: string[];
  productionResetEpoch?: number;
  production_golive_reset_2026_12_06?: boolean;
  updatedAt: number;
};

type UsersDirectoryReadResult = {
  ok: boolean;
  snapshot: UsersDirectorySnapshot | null;
  updatedAt?: string | null;
};

function directoryRecordTimestamp(record: any): number {
  const raw = record?.updated_at || record?.password_changed_at || record?.created_at || 0;
  const value = typeof raw === "number" ? raw : Date.parse(String(raw || ""));
  return Number.isFinite(value) ? value : 0;
}

function mergeDirectoryRecordsById<T extends { id: string }>(
  localRecords: T[] = [],
  remoteRecords: T[] = [],
): T[] {
  const records = new Map<string, T>();
  for (const item of remoteRecords) {
    const id = String(item?.id || "").trim();
    if (id) records.set(id, item);
  }
  for (const item of localRecords) {
    const id = String(item?.id || "").trim();
    if (!id) continue;
    const remote = records.get(id);
    if (!remote || directoryRecordTimestamp(item) > directoryRecordTimestamp(remote)) {
      records.set(id, { ...remote, ...item });
    } else {
      records.set(id, { ...item, ...remote });
    }
  }
  return Array.from(records.values());
}

export async function pushUsersDirectorySnapshotToSupabase(
  customUsers?: SystemUser[],
  customPermissions?: Record<string, any>,
  options?: { force?: boolean },
): Promise<boolean> {
  // When the centralized Vercel sync gateway is active, ERP user/permission/employee
  // directory records are synced incrementally through `/api/sync` deltas instead of
  // direct client writes to `erp_store_state`.
  if (resolveCentralSyncGatewayUrl()) {
    return true;
  }
  try {
    const localStateForCheck = erpStore.getState();
    const localFingerprint = JSON.stringify({
      users: (customUsers || erpStore.getUsers()).map((u: any) => ({
        id: u?.id,
        username: u?.username,
        role: u?.role,
        full_name: u?.full_name,
        email: u?.email,
        phone: u?.phone,
        employee_code: u?.employee_code,
        permission_tier_id: u?.permission_tier_id,
        permissions: u?.permissions,
        must_change_password: u?.must_change_password,
        password_changed_at: u?.password_changed_at,
        updated_at: u?.updated_at,
      })),
      userPermissions: customPermissions || localStateForCheck.userPermissions || {},
      permissionTiers: erpStore.getPermissionTiers(),
      deletedPermissionTierIds: (localStateForCheck as any).deletedPermissionTierIds || [],
      deletedUsernames: readDeletedUsernames(),
      employees: localStateForCheck.employees || [],
      deletedEmployeeIds: (localStateForCheck as any).deletedEmployeeIds || [],
      productionResetEpoch: Number((localStateForCheck as any).productionResetEpoch || 0),
    });
    // Avoid reading the full `users_directory_v1` JSONB row when nothing changed locally.
    if (
      !options?.force &&
      lastLocalUsersDirectoryFingerprint &&
      localFingerprint === lastLocalUsersDirectoryFingerprint
    ) {
      return true;
    }

    // Read first. A failed read is NOT evidence that the directory is empty.
    const currentRowResult = await (supabase as any)
      .from("erp_store_state")
      .select("id, state, updated_at")
      .eq("id", "users_directory_v1")
      .maybeSingle();

    if (currentRowResult?.error) {
      console.warn("[UserSync] Refusing to push users snapshot after cloud read failure:", currentRowResult.error.message);
      return false;
    }

    const remoteSnapshot = currentRowResult?.data?.state;
    const remoteUsers = Array.isArray(remoteSnapshot?.users) ? remoteSnapshot.users : [];
    const state = erpStore.getState();
    const deletedUsernames = Array.from(
      new Set([
        ...readDeletedUsernames(),
        ...(Array.isArray(remoteSnapshot?.deletedUsernames)
          ? remoteSnapshot.deletedUsernames.map((u: any) => String(u || "").trim().toLowerCase())
          : []),
      ]),
    ).filter(Boolean);
    const deletedSet = new Set(deletedUsernames);

    // User-directory audit snapshots must never contain passwords or credential material.
    const localUsers = (customUsers || erpStore.getUsers())
      .filter(
        (u) =>
          Boolean(u?.id && u?.username) &&
          !deletedSet.has(String(u.username || "").trim().toLowerCase()),
      )
      .map((user) => {
        const {
          password: _password,
          password_hash: _passwordHash,
          hashed_password: _hashedPassword,
          access_token: _accessToken,
          refresh_token: _refreshToken,
          ...safeUser
        } = user as any;
        return safeUser as SystemUser;
      });

    // Do not create a new, empty directory row from a blank/unauthenticated device.
    if (!currentRowResult?.data?.id && localUsers.length === 0 && remoteUsers.length === 0) {
      return false;
    }

    // Union by username. Existing cloud users absent from this device are preserved.
    // A local profile only replaces the cloud profile when its own update timestamp is newer.
    const usersByName = new Map<string, SystemUser>();
    for (const remote of remoteUsers) {
      const username = normalizeUsername(remote?.username);
      if (username && !deletedSet.has(username)) usersByName.set(username, { ...remote, username });
    }
    for (const local of localUsers) {
      const username = normalizeUsername(local?.username);
      if (!username || deletedSet.has(username)) continue;
      const remote = usersByName.get(username);
      if (!remote || directoryRecordTimestamp(local) > directoryRecordTimestamp(remote)) {
        usersByName.set(username, { ...remote, ...local, username });
      } else {
        usersByName.set(username, { ...local, ...remote, username });
      }
    }

    const localPermissions = customPermissions || state.userPermissions || {};
    const remotePermissions = remoteSnapshot?.userPermissions || {};
    const userPermissions: Record<string, any> = {
      ...localPermissions,
      ...remotePermissions,
    };
    for (const user of usersByName.values()) {
      const username = normalizeUsername(user.username);
      if (username && user.permissions && Object.keys(user.permissions).length > 0) {
        userPermissions[username] = { ...(userPermissions[username] || {}), ...user.permissions };
      }
    }

    const localDeletedTierIds = (state as any).deletedPermissionTierIds || [];
    const deletedPermissionTierIds = Array.from(
      new Set([
        ...localDeletedTierIds,
        ...(Array.isArray(remoteSnapshot?.deletedPermissionTierIds)
          ? remoteSnapshot.deletedPermissionTierIds
          : []),
      ]),
    );
    const localTiers = erpStore.getPermissionTiers();
    const remoteTiers = Array.isArray(remoteSnapshot?.permissionTiers)
      ? remoteSnapshot.permissionTiers
      : [];
    const permissionTiers = mergeDirectoryRecordsById(localTiers, remoteTiers).filter(
      (tier: any) => !deletedPermissionTierIds.includes(String(tier.id)),
    );

    const consolidatedForPush = consolidateFirstAdminUsers(
      Array.from(usersByName.values()),
    );
    const pushUsers = consolidatedForPush.users;
    if (consolidatedForPush.keptAdmin) {
      const keptUname = normalizeUsername(consolidatedForPush.keptAdmin.username);
      for (const removed of consolidatedForPush.removedAdmins) {
        const dupUname = normalizeUsername(removed.username);
        if (dupUname && dupUname !== keptUname) {
          deletedSet.add(dupUname);
          addDeletedUsername(dupUname);
        }
      }
      deletedSet.delete(keptUname);
    }

    const coreSnapshotPayload = {
      users: pushUsers,
      userPermissions,
      permissionTiers,
      deletedPermissionTierIds,
      deletedUsernames: Array.from(deletedSet),
      employees: mergeDirectoryRecordsById(
        state.employees || [],
        Array.isArray(remoteSnapshot?.employees) ? remoteSnapshot.employees : [],
      ),
      deletedEmployeeIds: Array.from(
        new Set([
          ...((state as any).deletedEmployeeIds || []),
          ...(Array.isArray(remoteSnapshot?.deletedEmployeeIds)
            ? remoteSnapshot.deletedEmployeeIds
            : []),
        ]),
      ),
      productionResetEpoch: Math.max(
        Number((state as any).productionResetEpoch || 0),
        Number(remoteSnapshot?.productionResetEpoch || 0),
      ),
      production_golive_reset_2026_12_06: Boolean(
        (state as any).production_golive_reset_2026_12_06 ||
          remoteSnapshot?.production_golive_reset_2026_12_06,
      ),
    };

    const fingerprint = JSON.stringify(coreSnapshotPayload);
    if (!options?.force && fingerprint === lastPushedUsersDirectoryFingerprint) {
      lastLocalUsersDirectoryFingerprint = localFingerprint;
      return true;
    }

    const priorRevisionMs = currentRowResult?.data?.updated_at
      ? Date.parse(String(currentRowResult.data.updated_at))
      : 0;
    const revisionMs = Math.max(Date.now(), Number.isFinite(priorRevisionMs) ? priorRevisionMs + 1 : 0);
    const nowIso = new Date(revisionMs).toISOString();
    const snapshotMetadata = {
      ...coreSnapshotPayload,
      updatedAt: Date.now(),
    };
    const row = {
      id: "users_directory_v1",
      state: snapshotMetadata,
      updated_at: nowIso,
    };

    let writeResult: any;
    if (currentRowResult?.data?.id) {
      let updateQuery = (supabase as any)
        .from("erp_store_state")
        .update({ state: row.state, updated_at: row.updated_at })
        .eq("id", "users_directory_v1");
      updateQuery = currentRowResult.data.updated_at
        ? updateQuery.eq("updated_at", String(currentRowResult.data.updated_at))
        : updateQuery.is("updated_at", null);
      writeResult = await updateQuery.select("id, updated_at").maybeSingle();
    } else {
      writeResult = await (supabase as any)
        .from("erp_store_state")
        .insert(row)
        .select("id, updated_at")
        .maybeSingle();
    }

    if (writeResult?.error || !writeResult?.data?.id) {
      // A concurrent device changed/created the row. Keep local changes pending; the
      // next sync will pull the new revision and merge before trying again.
      return false;
    }

    lastPushedUsersDirectoryFingerprint = fingerprint;
    lastLocalUsersDirectoryFingerprint = localFingerprint;
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("restocash-users-directory-broadcast", { detail: snapshotMetadata }),
      );
    }
    return true;
  } catch (err) {
    console.warn("[UserSync] Exception pushing users snapshot to Supabase:", err);
    return false;
  }
}

export async function pullUsersDirectorySnapshotFromSupabase(): Promise<UsersDirectoryReadResult> {
  try {
    const stateRes = await (supabase as any)
      .from("erp_store_state")
      .select("id, state, updated_at")
      .eq("id", "users_directory_v1")
      .maybeSingle();

    if (stateRes?.error) {
      return { ok: false, snapshot: null };
    }
    if (!stateRes?.data) {
      return { ok: true, snapshot: null, updatedAt: null };
    }

    const meta = stateRes.data.state;
    if (!meta || typeof meta !== "object" || !Array.isArray(meta.users)) {
      return { ok: false, snapshot: null, updatedAt: String(stateRes.data.updated_at || "") };
    }

    const activeUuidUsernames = new Set<string>();
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    for (const user of Array.isArray(meta.users) ? meta.users : []) {
      const id = String(user?.id || "").trim();
      if (!uuidPattern.test(id) || user?.is_active === false || user?.deleted === true) continue;
      const username = normalizeUsername(user?.username);
      const email = normalizeUsername(user?.email);
      if (username) activeUuidUsernames.add(username);
      if (email.includes("@")) activeUuidUsernames.add(email.split("@")[0]);
    }

    const remoteDeleted = Array.isArray(meta.deletedUsernames)
      ? meta.deletedUsernames
          .map((u: any) => normalizeUsername(u))
          .filter((u: string) => Boolean(u) && !activeUuidUsernames.has(u))
      : [];

    if (typeof window !== "undefined") {
      try {
        const mergedDeleted = Array.from(
          new Set([...readDeletedUsernames(), ...remoteDeleted]),
        ).filter((username) => !activeUuidUsernames.has(username));
        window.localStorage.setItem(DELETED_USERS_KEY, JSON.stringify(mergedDeleted));
      } catch {
        // ignore
      }
    }

    const snapshot: UsersDirectorySnapshot = {
      users: meta.users.map((user: any) => {
        const {
          password: _password,
          password_hash: _passwordHash,
          hashed_password: _hashedPassword,
          access_token: _accessToken,
          refresh_token: _refreshToken,
          ...safeUser
        } = user || {};
        return safeUser as SystemUser;
      }),
      userPermissions: (meta.userPermissions || {}) as Record<string, any>,
      permissionTiers: Array.isArray(meta.permissionTiers) ? meta.permissionTiers : undefined,
      deletedPermissionTierIds: Array.isArray(meta.deletedPermissionTierIds)
        ? meta.deletedPermissionTierIds
        : undefined,
      deletedUsernames: remoteDeleted,
      employees: Array.isArray(meta.employees) ? meta.employees : undefined,
      deletedEmployeeIds: Array.isArray(meta.deletedEmployeeIds) ? meta.deletedEmployeeIds : undefined,
      productionResetEpoch:
        meta.productionResetEpoch !== undefined ? Number(meta.productionResetEpoch) : undefined,
      production_golive_reset_2026_12_06: Boolean(meta.production_golive_reset_2026_12_06),
      updatedAt: Number(meta.updatedAt || (stateRes.data.updated_at ? Date.parse(stateRes.data.updated_at) : Date.now())),
    };
    return {
      ok: true,
      snapshot,
      updatedAt: String(stateRes.data.updated_at || ""),
    };
  } catch (err) {
    console.warn("[UserSync] Exception pulling users snapshot from Supabase:", err);
    return { ok: false, snapshot: null };
  }
}

type ProfilePayload = Record<string, any>;

interface QueuedBase {
  id: string;
  username: string;
  updatedAt: number;
  attempts: number;
  lastError?: string;
}

interface QueuedCreate extends QueuedBase {
  kind: "create";
  localUserId: string;
  email: string;
  profile: ProfilePayload;
  cloudUserId?: string;
}

interface QueuedUpsert extends QueuedBase {
  kind: "upsert";
  userId: string;
  profile: ProfilePayload;
}

interface QueuedDelete extends QueuedBase {
  kind: "delete";
  userId: string;
}

type QueuedChange = QueuedCreate | QueuedUpsert | QueuedDelete;

export type UserChangeInput =
  | {
      kind: "create";
      localUserId: string;
      username: string;
      email: string;
      password: string;
      profile: ProfilePayload;
    }
  | {
      kind: "upsert";
      userId: string;
      username: string;
      password?: string;
      profile: ProfilePayload;
    }
  | {
      kind: "delete";
      userId: string;
      username: string;
    };

export interface UserSyncResult {
  synced: boolean;
  pending: boolean;
  pendingCount: number;
  error?: string;
}

export interface UserSyncSummary {
  pendingCount: number;
  syncedCount: number;
  errorCount: number;
}

let activeSync: Promise<UserSyncSummary> | null = null;

function canUseBrowserStorage(): boolean {
  return typeof window !== "undefined";
}

function isOnline(): boolean {
  return typeof navigator === "undefined" || navigator.onLine !== false;
}

function normalizeUsername(value: unknown): string {
  return String(value || "").trim().toLowerCase();
}

function createId(): string {
  return `user-change-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function announceChange(): void {
  if (canUseBrowserStorage()) {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }
}

function readQueue(): QueuedChange[] {
  if (!canUseBrowserStorage()) return [];
  try {
    const raw = window.localStorage.getItem(QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? (parsed.filter(
          (item) =>
            item &&
            typeof item.id === "string" &&
            ["create", "upsert", "delete"].includes(item.kind),
        ) as QueuedChange[])
      : [];
  } catch (error) {
    console.warn("[UserSync] Unable to read pending changes.", error);
    return [];
  }
}

function writeQueue(queue: QueuedChange[], notify = true): void {
  if (!canUseBrowserStorage()) return;
  try {
    window.localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
    if (notify) announceChange();
  } catch (error) {
    throw new Error(
      "تعذر حفظ قائمة المزامنة محليًا. وفّر مساحة في المتصفح ثم أعد المحاولة.",
      { cause: error },
    );
  }
}

function readCreatePassword(operationId: string): string {
  if (!canUseBrowserStorage()) return "";
  try {
    return (
      window.sessionStorage.getItem(SECRET_PREFIX + operationId) ||
      window.localStorage.getItem(SECRET_PREFIX + operationId) ||
      ""
    );
  } catch {
    return "";
  }
}

function writeCreatePassword(operationId: string, password: string): void {
  if (!canUseBrowserStorage()) {
    throw new Error("لا يمكن حفظ كلمة المرور المؤقتة خارج المتصفح.");
  }
  try {
    window.sessionStorage.setItem(SECRET_PREFIX + operationId, password);
  } catch {
    // fallback to localStorage below
  }
  try {
    window.localStorage.setItem(SECRET_PREFIX + operationId, password);
  } catch (error) {
    throw new Error("تعذر حفظ كلمة المرور المؤقتة للمزامنة. أعد المحاولة.", {
      cause: error,
    });
  }
}

function clearCreatePassword(operationId: string): void {
  if (!canUseBrowserStorage()) return;
  try {
    window.sessionStorage.removeItem(SECRET_PREFIX + operationId);
  } catch {
    // best-effort cleanup
  }
  try {
    window.localStorage.removeItem(SECRET_PREFIX + operationId);
  } catch {
    // best-effort cleanup
  }
}

function safeProfile(profile: ProfilePayload): ProfilePayload {
  const { id: _ignoredId, password: _ignoredPassword, ...safe } = (profile || {}) as ProfilePayload;
  return safe as ProfilePayload;
}

function profileToUser(profile: ProfilePayload): SystemUser {
  return {
    id: String(profile.id),
    employee_code: profile.employee_code ? String(profile.employee_code).trim() : undefined,
    full_name: profile.full_name || profile.username || "",
    username: String(profile.username || "").trim().toLowerCase(),
    email: String(profile.email || "").trim().toLowerCase(),
    phone: profile.phone || "",
    role: profile.role || "cashier",
    permission_tier_id: profile.permission_tier_id || undefined,
    permissions: profile.permissions || {},
    must_change_password:
      typeof profile.must_change_password === "boolean"
        ? profile.must_change_password
        : undefined,
    password_changed_at: profile.password_changed_at || undefined,
    created_at: profile.created_at || new Date().toISOString(),
  } as SystemUser;
}

function cacheConfirmedProfile(profile: ProfilePayload, localUserId?: string): void {
  if (!profile?.id || !profile?.username) {
    throw new Error("أعادت Supabase سجل مستخدم غير مكتمل بعد الحفظ.");
  }

  const remoteId = String(profile.id);
  const username = normalizeUsername(profile.username);
  const existingLocal = erpStore.getUsers().find(
    (user) =>
      (localUserId && String(user.id) === String(localUserId)) ||
      String(user.id) === remoteId ||
      normalizeUsername(user.username) === username,
  );

  if (localUserId && localUserId !== remoteId) {
    erpStore.deleteUser(localUserId);
  }

  const duplicate = erpStore.getUsers().find(
    (user) =>
      String(user.id) !== remoteId &&
      normalizeUsername(user.username) === username,
  );
  if (duplicate) erpStore.deleteUser(duplicate.id);

  const mapped = profileToUser(profile);
  erpStore.upsertUser({
    ...existingLocal,
    ...mapped,
    employee_code: (profile as any).employee_code || existingLocal?.employee_code,
    permission_tier_id:
      (profile as any).permission_tier_id || existingLocal?.permission_tier_id,
    password: existingLocal?.password || mapped.password,
    must_change_password:
      typeof (profile as any).must_change_password === "boolean"
        ? (profile as any).must_change_password
        : existingLocal?.must_change_password,
    password_changed_at:
      (profile as any).password_changed_at || existingLocal?.password_changed_at,
  });
  erpStore.updateUserPermission(username, profile.permissions || {});
  announceChange();
}

/**
 * Once Supabase confirms the profiles table is empty, discard stale browser copies
 * and queued writes from the legacy directory. Otherwise an offline queue could
 * recreate users after the intentional server-side reset.
 */
export function resetLocalManagedUserDirectoryForBootstrap(): void {
  if (!canUseBrowserStorage()) return;

  try {
    window.localStorage.removeItem(QUEUE_KEY);
    window.localStorage.removeItem("restocash_auth_user");
    window.localStorage.removeItem("restocash_user_role");
    window.sessionStorage.removeItem("restocash_auth_user");
    window.sessionStorage.removeItem("restocash_user_role");

    const secretKeys = Array.from({ length: window.sessionStorage.length }, (_, index) =>
      window.sessionStorage.key(index),
    ).filter((key): key is string => !!key && key.startsWith(SECRET_PREFIX));
    for (const key of secretKeys) window.sessionStorage.removeItem(key);
  } catch (error) {
    console.warn("[UserSync] Could not clear all legacy browser user data.", error);
  }

  for (const user of erpStore.getUsers()) {
    try {
      erpStore.updateUserPermission(String(user.username || ""), {});
      erpStore.deleteUser(user.id);
    } catch (error) {
      console.warn("[UserSync] Could not remove a cached legacy user.", error);
    }
  }
  announceChange();
}

function operationKeyMatches(
  operation: QueuedChange,
  userId: string,
  username: string,
): boolean {
  const targetName = normalizeUsername(username);
  if (operation.kind === "create") {
    return (
      operation.localUserId === userId ||
      normalizeUsername(operation.username) === targetName
    );
  }
  return (
    operation.userId === userId ||
    (!!targetName && normalizeUsername(operation.username) === targetName)
  );
}

function persistUpdatedOperation(
  queue: QueuedChange[],
  updated: QueuedChange,
): void {
  writeQueue(queue.map((operation) => (operation.id === updated.id ? updated : operation)));
}

function enqueueChange(input: UserChangeInput): { operationId: string | null; noOp?: boolean } {
  const queue = readQueue();
  const now = Date.now();

  if (input.kind === "create") {
    const username = normalizeUsername(input.username);
    const nowIso = new Date(now).toISOString();
    removeDeletedUsername(username);
    let existing = queue.find(
      (operation): operation is QueuedCreate =>
        operation.kind === "create" &&
        (operation.localUserId === input.localUserId ||
          normalizeUsername(operation.username) === username),
    );

    if (existing) {
      existing = {
        ...existing,
        email: input.email.trim().toLowerCase(),
        username,
        profile: { ...existing.profile, ...safeProfile(input.profile), username, updated_at: nowIso },
        updatedAt: now,
        lastError: undefined,
      };
      if (input.password) writeCreatePassword(existing.id, input.password);
      persistUpdatedOperation(queue, existing);
      return { operationId: existing.id };
    }

    const operation: QueuedCreate = {
      id: createId(),
      kind: "create",
      localUserId: input.localUserId,
      email: input.email.trim().toLowerCase(),
      username,
      profile: { ...safeProfile(input.profile), username, updated_at: nowIso },
      updatedAt: now,
      attempts: 0,
    };
    writeQueue([...queue, operation], false);
    if (input.password) writeCreatePassword(operation.id, input.password);
    announceChange();
    return { operationId: operation.id };
  }

  if (input.kind === "upsert") {
    const username = normalizeUsername(input.username);
    const nowIso = new Date(now).toISOString();
    removeDeletedUsername(username);
    const profile: ProfilePayload = { ...safeProfile(input.profile), username, updated_at: nowIso };

    const pendingCreate = queue.find(
      (operation): operation is QueuedCreate =>
        operation.kind === "create" &&
        (operation.localUserId === input.userId ||
          normalizeUsername(operation.username) === username),
    );
    if (pendingCreate) {
      const updated: QueuedCreate = {
        ...pendingCreate,
        username,
        email: String(profile.email || pendingCreate.email).trim().toLowerCase(),
        profile: { ...pendingCreate.profile, ...profile },
        updatedAt: now,
        lastError: undefined,
      };
      if (input.password) writeCreatePassword(updated.id, input.password);
      persistUpdatedOperation(queue, updated);
      return { operationId: updated.id };
    }

    const existing = queue.find(
      (operation): operation is QueuedUpsert =>
        operation.kind === "upsert" &&
        (operation.userId === input.userId ||
          normalizeUsername(operation.username) === username),
    );
    if (existing) {
      const updated: QueuedUpsert = {
        ...existing,
        username,
        profile: { ...existing.profile, ...profile },
        updatedAt: now,
        lastError: undefined,
      };
      if (input.password) writeCreatePassword(updated.id, input.password);
      persistUpdatedOperation(queue, updated);
      return { operationId: updated.id };
    }

    const operation: QueuedUpsert = {
      id: createId(),
      kind: "upsert",
      userId: input.userId,
      username,
      profile,
      updatedAt: now,
      attempts: 0,
    };
    writeQueue([...queue, operation], false);
    if (input.password) writeCreatePassword(operation.id, input.password);
    announceChange();
    return { operationId: operation.id };
  }

  addDeletedUsername(input.username);
  const pendingCreate = queue.find(
    (operation): operation is QueuedCreate =>
      operation.kind === "create" &&
      operationKeyMatches(operation, input.userId, input.username),
  );

  const targetUserId = pendingCreate?.cloudUserId || input.userId;
  const remaining = queue.filter((operation) => {
    if (pendingCreate && operation.id === pendingCreate.id) return false;
    if (operation.kind === "upsert" && operation.userId === targetUserId) return false;
    if (operation.kind === "delete" && operation.userId === targetUserId) return false;
    return true;
  });

  if (pendingCreate) {
    clearCreatePassword(pendingCreate.id);
  }

  const existingDelete = remaining.find(
    (operation): operation is QueuedDelete =>
      operation.kind === "delete" && operation.userId === targetUserId,
  );
  if (existingDelete) return { operationId: existingDelete.id };

  const operation: QueuedDelete = {
    id: createId(),
    kind: "delete",
    userId: targetUserId,
    username: normalizeUsername(input.username),
    updatedAt: now,
    attempts: 0,
  };
  writeQueue([...remaining, operation]);
  return { operationId: operation.id };
}

async function tryHydrateSupabaseSessionFromLocalUsers(): Promise<boolean> {
  try {
    if (await authService.hasActiveSupabaseSession()) return true;
    if (!canUseBrowserStorage() || !isOnline()) return false;

    const users = erpStore.getUsers();
    const activeAuth = (
      window.localStorage.getItem("restocash_auth_user") ||
      window.sessionStorage.getItem("restocash_auth_user") ||
      ""
    )
      .trim()
      .toLowerCase();

    const activeUser = users.find((u) => {
      const uname = normalizeUsername(u.username);
      const uemail = String(u.email || "").trim().toLowerCase();
      return (
        Boolean(activeAuth) &&
        (uname === activeAuth ||
          uname === activeAuth.split("@")[0] ||
          (Boolean(uemail) && uemail === activeAuth))
      );
    });

    // Only hydrate Supabase Auth for the currently signed-in local user (or admin ONLY when no specific local user is signed in)
    // so background sync NEVER switches a Cashier/Captain session into an Admin Supabase Auth session!
    const fallbackAdmin =
      !activeAuth
        ? users.find((u) => {
            const role = String(u.role || "").trim().toLowerCase();
            return (role === "super_admin" || role === "admin") && Boolean(u.password);
          })
        : undefined;

    const candidates = [activeUser, fallbackAdmin].filter(
      (u): u is SystemUser => Boolean(u && u.password),
    );

    for (const candidate of candidates) {
      const password = String(candidate.password || "").trim();
      const uname = normalizeUsername(candidate.username);
      const emailCandidates = Array.from(
        new Set(
          [
            candidate.email ? String(candidate.email).trim().toLowerCase() : "",
            uname === "admin" || uname === "mahmoud.admin" ? "mahmoudhindam9@gmail.com" : "",
            uname ? `${uname}@restocash.com` : "",
          ].filter(Boolean),
        ),
      );
      for (const email of emailCandidates) {
        try {
          const { data, error } = await supabase.auth.signInWithPassword({ email, password });
          if (!error && data?.session?.user?.id) {
            return true;
          }
        } catch {
          // try next candidate
        }
      }
    }
  } catch {
    // ignore
  }
  return false;
}

async function sendOperation(
  operation: QueuedChange,
  options?: { skipDirectorySnapshotPush?: boolean },
): Promise<{ sentUpdatedAt: number; profile?: ProfilePayload; localUserId?: string }> {
  const shouldPushDirSnapshot =
    !options?.skipDirectorySnapshotPush && !resolveCentralSyncGatewayUrl();
  let hasSession = await authService.hasActiveSupabaseSession().catch(() => false);
  if (!hasSession) {
    hasSession = await tryHydrateSupabaseSessionFromLocalUsers();
  }

  if (operation.kind === "delete") {
    addDeletedUsername(operation.username);
    erpStore.deleteUser(operation.userId);
    if (hasSession && !String(operation.userId).startsWith("u-")) {
      await authService.deleteUser(operation.userId).catch(() => undefined);
    }
    if (shouldPushDirSnapshot) {
      await pushUsersDirectorySnapshotToSupabase().catch(() => false);
    }
    return { sentUpdatedAt: operation.updatedAt };
  }

  if (operation.kind === "upsert") {
    const sentUpdatedAt = operation.updatedAt;
    removeDeletedUsername(operation.username);
    let confirmedProfile: ProfilePayload | undefined;
    const pendingPassword = readCreatePassword(operation.id);
    let passwordSynced = !pendingPassword;

    if (!String(operation.userId).startsWith("u-")) {
      if (pendingPassword) {
        try {
          const currentAuthUser = await authService.getCurrentUser().catch(() => null);
          if (currentAuthUser?.id && String(currentAuthUser.id) === String(operation.userId)) {
            await authService.completeOwnPasswordReset(
              pendingPassword,
              operation.profile?.email ? String(operation.profile.email) : undefined,
            );
            passwordSynced = true;
          } else if (hasSession) {
            await authService.updateManagedUserPassword(operation.userId, pendingPassword);
            passwordSynced = true;
          }
        } catch {
          // Fallback: if the user changed their password from the default temporary password while offline,
          // sign in with the temporary password and complete their own password reset.
        }

        if (!passwordSynced) {
          const uname = normalizeUsername(operation.profile?.username || operation.username);
          const candidateEmails = Array.from(
            new Set(
              [
                uname ? `${uname}@restocash.com` : "",
                operation.profile?.email ? String(operation.profile.email).trim().toLowerCase() : "",
              ].filter(Boolean),
            ),
          );
          for (const email of candidateEmails) {
            try {
              const { data, error } = await supabase.auth.signInWithPassword({
                email,
                password: "Admin@123456",
              });
              if (!error && data?.session?.user?.id) {
                hasSession = true;
                await authService.completeOwnPasswordReset(
                  pendingPassword,
                  operation.profile?.email ? String(operation.profile.email) : undefined,
                );
                passwordSynced = true;
                break;
              }
            } catch {
              // ignore and try next
            }
          }
        }
      }

      if (hasSession) {
        try {
          confirmedProfile = await authService.saveManagedProfile({
            ...operation.profile,
            id: operation.userId,
            username: normalizeUsername(operation.profile.username || operation.username),
          });
          if (confirmedProfile?.id) {
            cacheConfirmedProfile(confirmedProfile, operation.userId);
          }
        } catch (err) {
          console.warn("[UserSync] Direct profile RPC fallback to directory snapshot:", err);
        }
      }
    }

    const snapshotPushed = shouldPushDirSnapshot
      ? await pushUsersDirectorySnapshotToSupabase().catch(() => false)
      : hasSession;
    if (passwordSynced || snapshotPushed) {
      clearCreatePassword(operation.id);
    } else {
      throw new Error("تعذر إرسال تحديث المستخدم إلى قاعدة البيانات، ستتم إعادة المحاولة تلقائيًا عند توفر الاتصال.");
    }
    return { sentUpdatedAt, profile: confirmedProfile };
  }

  removeDeletedUsername(operation.username);
  const sentUpdatedAt = operation.updatedAt;
  let confirmedProfile: ProfilePayload | undefined;
  const localUser = erpStore
    .getUsers()
    .find(
      (u) =>
        u.id === operation.localUserId ||
        normalizeUsername(u.username) === normalizeUsername(operation.username),
    );
  const password = readCreatePassword(operation.id) || String(localUser?.password || "");
  let cloudAccountConfirmed = !password;

  if (password && hasSession) {
    try {
      const targetEmail = String(
        localUser?.email || operation.profile?.email || operation.email,
      )
        .trim()
        .toLowerCase();
      const created = await authService.createManagedUserAccount({
        email: targetEmail,
        password,
        username: operation.username,
        full_name: localUser?.full_name || operation.profile.full_name || operation.username,
        phone: localUser?.phone || operation.profile.phone || "",
        role: localUser?.role || operation.profile.role || "cashier",
        permissions: localUser?.permissions || operation.profile.permissions || {},
      });
      if (created?.profile?.id) {
        confirmedProfile = {
          ...created.profile,
          employee_code:
            operation.profile.employee_code ||
            localUser?.employee_code ||
            (created.profile as any).employee_code,
          must_change_password:
            typeof localUser?.must_change_password === "boolean"
              ? localUser.must_change_password
              : operation.profile.must_change_password,
          password_changed_at:
            localUser?.password_changed_at || operation.profile.password_changed_at,
        };
        cacheConfirmedProfile(confirmedProfile, operation.localUserId);
        cloudAccountConfirmed = true;
      }
    } catch (err: any) {
      const msg = String(err?.message || "").toLowerCase();
      if (
        msg.includes("مسجّل بالفعل") ||
        msg.includes("مستخدم بالفعل") ||
        msg.includes("مرتبط بحساب آخر") ||
        msg.includes("already_exists") ||
        msg.includes("already registered")
      ) {
        cloudAccountConfirmed = true;
      } else {
        console.warn("[UserSync] Managed account RPC fallback to directory snapshot:", err);
      }
    }
  }

  const snapshotPushed = shouldPushDirSnapshot
    ? await pushUsersDirectorySnapshotToSupabase().catch(() => false)
    : hasSession;
  if (cloudAccountConfirmed || snapshotPushed) {
    clearCreatePassword(operation.id);
  } else {
    throw new Error("تعذر إرسال المستخدم الجديد إلى قاعدة البيانات، ستتم إعادة المحاولة تلقائيًا عند توفر الاتصال.");
  }
  return {
    sentUpdatedAt,
    profile: confirmedProfile,
    localUserId: operation.localUserId,
  };
}

async function performSync(options?: {
  skipDirectorySnapshotPush?: boolean;
}): Promise<UserSyncSummary> {
  let syncedCount = 0;
  let errorCount = 0;

  if (!isOnline()) {
    return { pendingCount: readQueue().length, syncedCount, errorCount };
  }

  const snapshot = readQueue();
  for (const entry of snapshot) {
    let current = readQueue().find((item) => item.id === entry.id);
    if (!current) continue;

    try {
      const result = await sendOperation(current, options);
      const afterSend = readQueue().find((item) => item.id === current?.id);
      if (!afterSend || afterSend.updatedAt !== result.sentUpdatedAt) {
        // A newer local edit arrived while this request was running; keep it queued.
        continue;
      }

      if (current.kind === "delete") {
        erpStore.deleteUser(current.userId);
      } else if (result.profile) {
        cacheConfirmedProfile(result.profile, result.localUserId);
      }

      writeQueue(readQueue().filter((item) => item.id !== current?.id));
      if (current.kind === "create" || current.kind === "upsert") {
        clearCreatePassword(current.id);
      }
      syncedCount += 1;
    } catch (error: any) {
      current = readQueue().find((item) => item.id === entry.id);
      if (current) {
        const updated = {
          ...current,
          attempts: (current.attempts || 0) + 1,
          lastError: String(error?.message || error || "تعذرت المزامنة"),
        } as QueuedChange;
        persistUpdatedOperation(readQueue(), updated);
      }
      errorCount += 1;
    }
  }

  const summary = {
    pendingCount: readQueue().length,
    syncedCount,
    errorCount,
  };
  announceChange();
  return summary;
}

export function syncPendingUserChanges(options?: {
  skipDirectorySnapshotPush?: boolean;
}): Promise<UserSyncSummary> {
  if (activeSync) return activeSync;
  activeSync = performSync(options).finally(() => {
    activeSync = null;
  });
  return activeSync;
}

export async function syncUsersDirectoryWithDatabase(): Promise<{
  connected: boolean;
  users: SystemUser[];
  authUser: any;
}> {
  if (!isOnline()) {
    return { connected: false, users: erpStore.getUsers(), authUser: null };
  }

  try {
    // 1. Flush any pending local changes first
    await syncPendingUserChanges();

    // 2. When centralized gateway is active, ERP directory rows sync through `/api/sync`.
    // Still read authenticated Supabase Auth profiles directly as the auth provider.
    const [snapshotRead, authUser] = await Promise.all([
      resolveCentralSyncGatewayUrl()
        ? Promise.resolve({ ok: true, snapshot: null, updatedAt: null } as UsersDirectoryReadResult)
        : pullUsersDirectorySnapshotFromSupabase(),
      authService.getCurrentUser().catch(() => null),
    ]);

    if (!snapshotRead.ok) {
      return { connected: false, users: erpStore.getUsers(), authUser };
    }
    const snapshot = snapshotRead.snapshot;

    let profileUsers: SystemUser[] = [];
    let profilesReadOk = !authUser?.id;
    if (authUser?.id) {
      try {
        const profiles = (await authService.getUsers()) as any[];
        profilesReadOk = true;
        profileUsers = (profiles || [])
          .filter((p) => Boolean(p?.id && p?.username))
          .map(profileToUser);
      } catch (error) {
        profilesReadOk = false;
        console.warn("[UserSync] Profile directory read failed; retaining cached users.", error);
      }
    }

    if (!profilesReadOk && !snapshot) {
      return { connected: false, users: erpStore.getUsers(), authUser };
    }

    const deletedSet = new Set([
      ...readDeletedUsernames(),
      ...(snapshot?.deletedUsernames || []),
    ]);

    const currentLocalUsers = erpStore.getUsers().filter((u) => {
      const uname = normalizeUsername(u?.username);
      return Boolean(uname) && !deletedSet.has(uname);
    });

    const byUsername = new Map<string, SystemUser>();

    // First seed from snapshot
    if (snapshot && Array.isArray(snapshot.users)) {
      for (const u of snapshot.users) {
        if (!u?.username) continue;
        const uname = normalizeUsername(u.username);
        if (deletedSet.has(uname)) continue;
        byUsername.set(uname, {
          ...u,
          username: uname,
          permissions: {
            ...(snapshot.userPermissions?.[uname] || {}),
            ...(u.permissions || {}),
          },
        });
      }
    }

    // Merge authenticated Supabase profiles
    for (const p of profileUsers) {
      const uname = normalizeUsername(p.username);
      if (!uname || deletedSet.has(uname)) continue;
      const existing = byUsername.get(uname);
      byUsername.set(uname, {
        ...existing,
        ...p,
        employee_code: (p as any).employee_code || existing?.employee_code,
        password: existing?.password || p.password,
        permissions: {
          ...(existing?.permissions || {}),
          ...(p.permissions || {}),
        },
      });
    }

    // Reconcile local users with snapshot/profiles cleanly by updated_at timestamp (no conflicts)
    const getUserTimestamp = (userRecord: any): number => {
      if (!userRecord) return 0;
      const raw =
        userRecord.updated_at ||
        userRecord.password_changed_at ||
        userRecord.created_at ||
        0;
      const ts = typeof raw === "number" ? raw : Date.parse(String(raw || ""));
      return Number.isFinite(ts) ? ts : 0;
    };

    let hasNewLocalUserNotInSnapshot = false;
    const snapshotUsernames = new Set(
      (snapshot?.users || []).map((u) => normalizeUsername(u?.username)).filter(Boolean),
    );
    for (const local of currentLocalUsers) {
      const uname = normalizeUsername(local.username);
      if (!uname || deletedSet.has(uname)) continue;
      if (!snapshotUsernames.has(uname)) {
        hasNewLocalUserNotInSnapshot = true;
      }
      const existing = byUsername.get(uname);
      if (!existing) {
        byUsername.set(uname, local);
      } else {
        const isExistingCloudUuid =
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            String(existing.id || ""),
          );
        const localTs = getUserTimestamp(local);
        const remoteTs = getUserTimestamp(existing);
        const pendingLocal = hasPendingUserChange(local.id, uname);
        const localWins = pendingLocal || localTs >= remoteTs;

        if (localWins) {
          byUsername.set(uname, {
            ...existing,
            ...local,
            id: isExistingCloudUuid ? existing.id : local.id || existing.id,
            employee_code: local.employee_code || existing.employee_code,
            full_name: local.full_name || existing.full_name,
            email:
              local.email && !local.email.endsWith("@restocash.com")
                ? local.email
                : existing.email || local.email,
            phone: local.phone || existing.phone,
            password: local.password || existing.password,
            must_change_password:
              typeof local.must_change_password === "boolean"
                ? local.must_change_password
                : existing.must_change_password,
            permissions:
              local.permissions && Object.keys(local.permissions).length > 0
                ? { ...(existing.permissions || {}), ...local.permissions }
                : existing.permissions || {},
          });
        } else {
          // Remote record is strictly newer -> adopt remote role/permissions/profile while preserving local password unless remote changed password more recently
          const localPwdTs = Date.parse(String((local as any).password_changed_at || 0)) || 0;
          const remotePwdTs = Date.parse(String((existing as any).password_changed_at || 0)) || 0;
          byUsername.set(uname, {
            ...local,
            ...existing,
            id: isExistingCloudUuid ? existing.id : local.id || existing.id,
            employee_code: existing.employee_code || local.employee_code,
            full_name: existing.full_name || local.full_name,
            email:
              existing.email && !existing.email.endsWith("@restocash.com")
                ? existing.email
                : local.email || existing.email,
            phone: existing.phone || local.phone,
            password:
              remotePwdTs > localPwdTs && existing.password
                ? existing.password
                : local.password || existing.password,
            must_change_password:
              typeof existing.must_change_password === "boolean"
                ? existing.must_change_password
                : local.must_change_password,
            permissions:
              existing.permissions && Object.keys(existing.permissions).length > 0
                ? existing.permissions
                : local.permissions || {},
          });
        }
      }
    }

    // Merge remote permission tiers with local tiers cleanly (without losing local edits)
    if (snapshot && (Array.isArray(snapshot.permissionTiers) || Array.isArray(snapshot.deletedPermissionTierIds))) {
      const currentDeletedTiers = Array.from(
        new Set([
          ...((erpStore.state as any).deletedPermissionTierIds || []),
          ...(snapshot.deletedPermissionTierIds || []),
        ]),
      ).filter((id) => id !== "super_admin");
      const currentTiers = erpStore.getPermissionTiers();
      const mergedTiers = (await import("@/shared/services/permissionTiers")).mergePermissionTiers(
        currentTiers,
        snapshot.permissionTiers,
        currentDeletedTiers,
      );
      erpStore.state.deletedPermissionTierIds = currentDeletedTiers;
      erpStore.state.permissionTiers = mergedTiers;
    }

    if (byUsername.size > 0) {
      const consolidatedMerged = consolidateFirstAdminUsers(
        Array.from(byUsername.values()),
        { preferredUserId: authUser?.id ? String(authUser.id) : undefined },
      );
      if (consolidatedMerged.keptAdmin) {
        const keptUname = normalizeUsername(consolidatedMerged.keptAdmin.username);
        for (const removed of consolidatedMerged.removedAdmins) {
          const dupUname = normalizeUsername(removed.username);
          if (dupUname && dupUname !== keptUname) {
            deletedSet.add(dupUname);
            addDeletedUsername(dupUname);
          }
        }
        deletedSet.delete(keptUname);
      }
      erpStore.replaceManagedUsers(consolidatedMerged.users, {
        deletedUsernames: Array.from(deletedSet),
      });
      if (hasNewLocalUserNotInSnapshot || consolidatedMerged.removedAdmins.length > 0) {
        await pushUsersDirectorySnapshotToSupabase(erpStore.getUsers()).catch(() => false);
      }
      announceChange();
      return {
        connected: Boolean(snapshot || authUser?.id),
        users: erpStore.getUsers(),
        authUser,
      };
    }

    // No snapshot existed in Supabase yet -> seed Supabase with current directory immediately
    const pushed = await pushUsersDirectorySnapshotToSupabase();
    announceChange();
    return { connected: pushed || Boolean(authUser?.id), users: erpStore.getUsers(), authUser };
  } catch (err) {
    console.warn("[UserSync] Error syncing users directory with database:", err);
    return { connected: false, users: erpStore.getUsers(), authUser: null };
  }
}

export async function queueUserChange(input: UserChangeInput): Promise<UserSyncResult> {
  const enqueued = enqueueChange(input);
  if (enqueued.noOp || !enqueued.operationId) {
    if (isOnline()) {
      await pushUsersDirectorySnapshotToSupabase();
    }
    return {
      synced: true,
      pending: false,
      pendingCount: readQueue().length,
    };
  }

  if (!isOnline()) {
    return {
      synced: false,
      pending: true,
      pendingCount: readQueue().length,
      error: "لا يوجد اتصال بالإنترنت حاليًا.",
    };
  }

  await syncPendingUserChanges();
  const pending = readQueue().find((operation) => operation.id === enqueued.operationId);
  return {
    synced: !pending,
    pending: !!pending,
    pendingCount: readQueue().length,
    error: pending?.lastError,
  };
}

export function getPendingUserSyncCount(): number {
  return readQueue().length;
}

export function hasPendingUserChange(userId: string, username: string): boolean {
  return readQueue().some((operation) => operationKeyMatches(operation, userId, username));
}

export function getPendingUserError(userId: string, username: string): string | undefined {
  return readQueue().find((operation) => operationKeyMatches(operation, userId, username))
    ?.lastError;
}

export function hasPendingUserCreate(userId: string): boolean {
  return readQueue().some(
    (operation) => operation.kind === "create" && operation.localUserId === userId,
  );
}

export function needsPasswordForPendingUserCreate(userId: string): boolean {
  const pendingCreate = readQueue().find(
    (operation): operation is QueuedCreate =>
      operation.kind === "create" && operation.localUserId === userId,
  );
  return !pendingCreate?.cloudUserId;
}

export function startUserSync(): () => void {
  if (!canUseBrowserStorage()) return () => {};
  let lastAutoSyncAt = 0;
  const sync = (force = false) => {
    if (!isOnline()) {
      announceChange();
      return;
    }
    const now = Date.now();
    if (!force && now - lastAutoSyncAt < 300_000 && readQueue().length === 0) {
      return;
    }
    lastAutoSyncAt = now;
    void syncUsersDirectoryWithDatabase();
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === QUEUE_KEY) announceChange();
  };
  const onOnline = () => sync(true);
  const onFocus = () => sync(false);
  const onVisibility = () => {
    if (document.visibilityState === "visible") sync(false);
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener("online", onOnline);
  window.addEventListener("focus", onFocus);
  document.addEventListener("visibilitychange", onVisibility);
  sync(true);

  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("online", onOnline);
    window.removeEventListener("focus", onFocus);
    document.removeEventListener("visibilitychange", onVisibility);
  };
}
