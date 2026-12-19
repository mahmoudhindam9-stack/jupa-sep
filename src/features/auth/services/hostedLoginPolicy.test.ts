import { describe, expect, it } from "vitest";
import { requiresHostedAuthenticationBeforeLogin } from "./hostedLoginPolicy";

describe("hosted login policy", () => {
  it("requires Supabase authentication in the hosted web app while online", () => {
    expect(requiresHostedAuthenticationBeforeLogin(true, true)).toBe(true);
  });

  it("keeps local/offline login available on the desktop app", () => {
    expect(requiresHostedAuthenticationBeforeLogin(false, true)).toBe(false);
    expect(requiresHostedAuthenticationBeforeLogin(false, false)).toBe(false);
  });

  it("keeps cached offline login available when the hosted app loses connectivity", () => {
    expect(requiresHostedAuthenticationBeforeLogin(true, false)).toBe(false);
  });
});
