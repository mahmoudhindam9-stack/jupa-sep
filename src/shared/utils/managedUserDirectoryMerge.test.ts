import { describe, expect, it } from "vitest";
import { mergeDirectoryUsersByStableId } from "./managedUserDirectoryMerge";

describe("managed Users directory stable-ID merge", () => {
  const authId = "d9c60a76-93c5-451f-919b-e230e96d21f6";

  it("keeps one row after a username rename and preserves local login credentials", () => {
    const latestProfile = {
      id: authId,
      username: "bonny",
      email: "lil.bone79@gmail.com",
      full_name: "Boni Francis",
      role: "manager",
      updated_at: "2026-12-21T17:57:14.571Z",
      permissions: { accounting: true, reports: false },
    };
    const oldLocalAlias = {
      id: authId,
      username: "bfransias",
      email: "lil.bone79@gmail.com",
      full_name: "Boni Francis",
      role: "cashier",
      updated_at: "2026-12-20T22:55:25.808Z",
      password: "cached-local-password",
      password_changed_at: "2026-12-16T13:42:21.000Z",
      permissions: { accounting: false, treasury: true, reports: true },
    };

    const merged = mergeDirectoryUsersByStableId([latestProfile, oldLocalAlias]);

    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({
      id: authId,
      username: "bonny",
      role: "manager",
      password: "cached-local-password",
      permissions: { accounting: true, treasury: true, reports: false },
    });
  });

  it("keeps the newer locally cached password when the profile record has no password", () => {
    const latestProfile = {
      id: authId,
      username: "bonny",
      updated_at: "2026-12-21T17:57:14.571Z",
    };
    const local = {
      id: authId,
      username: "bfransias",
      updated_at: "2026-12-20T22:55:25.808Z",
      password: "newer-local-password",
      password_changed_at: "2026-12-21T18:00:00.000Z",
    };
    expect(mergeDirectoryUsersByStableId([latestProfile, local])).toMatchObject([
      { username: "bonny", password: "newer-local-password" },
    ]);
  });

  it("does not merge distinct Auth UUIDs just because usernames match", () => {
    const secondId = "125f1a7d-53a0-4da1-80a4-2916fe72cb97";
    const merged = mergeDirectoryUsersByStableId([
      { id: authId, username: "staff", updated_at: "2026-12-21T00:00:00.000Z" },
      { id: secondId, username: "staff", updated_at: "2026-12-21T00:00:00.000Z" },
    ]);
    expect(merged).toHaveLength(2);
  });
});
