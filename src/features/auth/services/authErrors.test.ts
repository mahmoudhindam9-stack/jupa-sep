import { describe, expect, it } from "vitest";
import { isSupabaseAuthUnavailable } from "./authErrors";

describe("Supabase Auth availability errors", () => {
  it("classifies gateway and server errors as service outages, not bad passwords", () => {
    expect(
      isSupabaseAuthUnavailable({
        status: 504,
        code: "request_timeout",
        message: "context deadline exceeded",
      }),
    ).toBe(true);
    expect(isSupabaseAuthUnavailable({ status: 500, message: "unexpected_failure" })).toBe(true);
  });

  it("classifies browser network failures and aborted requests as unavailable", () => {
    expect(isSupabaseAuthUnavailable(new TypeError("Failed to fetch"))).toBe(true);
    expect(isSupabaseAuthUnavailable({ name: "AbortError", message: "The request was aborted" })).toBe(true);
    expect(isSupabaseAuthUnavailable(new Error("Supabase request timed out after 30000ms"))).toBe(true);
  });

  it("does not classify rejected credentials as an Auth service outage", () => {
    expect(
      isSupabaseAuthUnavailable({
        status: 400,
        code: "invalid_credentials",
        message: "Invalid login credentials",
      }),
    ).toBe(false);
  });
});
