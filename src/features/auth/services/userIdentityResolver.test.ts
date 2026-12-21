import { describe, expect, it } from "vitest";
import {
  selectDirectoryUserByIdentity,
  selectDirectoryUserForCloudSync,
} from "./userIdentityResolver";

describe("stable Users-directory identity resolution", () => {
  it("prefers the UUID-backed Auth record over a local placeholder with the same username and email", () => {
    const localRecord = {
      id: "u-1797839911755",
      username: "gohn",
      email: "gohn@restocash.com",
      full_name: "John Stephen",
      role: "cashier",
      updated_at: "2026-12-21T08:05:00.000Z",
      password: "cached-local-password",
      password_changed_at: "2026-12-21T08:00:00.000Z",
    };
    const authRecord = {
      id: "441fda29-4914-4f26-952e-7ba3aaa8eb77",
      username: "gohn",
      email: "gohn@restocash.com",
      full_name: "John Stephen",
      role: "cashier",
      updated_at: "2026-12-20T08:05:00.000Z",
    };

    const resolvedByEmail = selectDirectoryUserByIdentity(
      [localRecord, authRecord],
      "gohn@restocash.com",
    );
    const resolvedByUsername = selectDirectoryUserByIdentity([authRecord, localRecord], "gohn");

    expect(resolvedByEmail).toMatchObject({
      ...authRecord,
      password: "cached-local-password",
      password_changed_at: "2026-12-21T08:00:00.000Z",
    });
    expect(resolvedByEmail?.id).toBe(authRecord.id);
    expect(resolvedByUsername?.id).toBe(authRecord.id);
    expect((resolvedByUsername as any)?.password).toBe("cached-local-password");
  });

  it("uses an exact stable ID before a newer duplicate alias", () => {
    const exact = {
      id: "12345678-1234-1234-1234-123456789012",
      username: "staff",
      email: "staff@example.com",
      updated_at: "2026-01-01T00:00:00.000Z",
    };
    const newerAlias = {
      id: "87654321-4321-4321-4321-210987654321",
      username: "staff",
      email: "staff@example.com",
      updated_at: "2026-12-21T00:00:00.000Z",
    };

    expect(selectDirectoryUserByIdentity([newerAlias, exact], exact.id)).toEqual(exact);
  });

  it("uses the newest timestamp as a deterministic tie-breaker for legacy records", () => {
    const older = {
      id: "legacy-1",
      username: "cashier2",
      email: "cashier2@example.com",
      updated_at: "2026-12-01T00:00:00.000Z",
    };
    const newer = {
      id: "legacy-2",
      username: "cashier2",
      email: "cashier2@example.com",
      updated_at: "2026-12-20T00:00:00.000Z",
    };

    expect(selectDirectoryUserByIdentity([older, newer], "cashier2@example.com")).toEqual(newer);
  });
});


describe("cloud sync identity after a remote username rename", () => {
  const authId = "4f18e4e6-5a50-4f16-9d89-02d99b0e8bd1";
  const renamedUser = {
    id: authId,
    username: "boni.francis.new",
    email: "boni.francis@restocash.com",
    full_name: "Boni Francis",
  };

  it("recovers the same user by stable Auth UUID when the saved username is stale", () => {
    expect(selectDirectoryUserByIdentity([renamedUser], "boni.francis.old")).toBeNull();
    expect(
      selectDirectoryUserForCloudSync([renamedUser], "boni.francis.old", authId),
    ).toEqual(renamedUser);
  });

  it("does not let a session UUID override a different resolvable local identity", () => {
    const otherUser = {
      id: "u-local-other",
      username: "boni.francis.old",
      email: "other@restocash.com",
      full_name: "Different local user",
    };
    expect(
      selectDirectoryUserForCloudSync([renamedUser, otherUser], "boni.francis.old", authId),
    ).toEqual(otherUser);
  });

  it("does not use unstable IDs as an Auth UUID recovery key", () => {
    expect(
      selectDirectoryUserForCloudSync([renamedUser], "missing-user", "legacy-local-id"),
    ).toBeNull();
  });
});
