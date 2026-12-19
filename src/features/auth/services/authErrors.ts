/**
 * Distinguishes rejected credentials from an unavailable Auth service.
 * A 5xx, network failure, or timeout must never be shown as "wrong password".
 */
export function isSupabaseAuthUnavailable(error: unknown): boolean {
  if (!error) return false;

  const value = error as {
    status?: number | string;
    code?: string;
    error_code?: string;
    name?: string;
    message?: string;
    cause?: unknown;
  };

  const status = Number(value.status);
  if ((Number.isFinite(status) && status >= 500) || status === 0) {
    return true;
  }

  const code = String(value.code || value.error_code || "").toLowerCase();
  if (
    code.includes("request_timeout") ||
    code.includes("unexpected_failure") ||
    code.includes("network") ||
    code.includes("timeout")
  ) {
    return true;
  }

  const name = String(value.name || "").toLowerCase();
  if (name === "aborterror" || name === "timeouterror" || name === "typeerror") {
    const message = String(value.message || "").toLowerCase();
    if (
      name !== "typeerror" ||
      /fetch|network|connection|timeout|aborted|offline/.test(message)
    ) {
      return true;
    }
  }

  const message = String(value.message || error || "").toLowerCase();
  return /failed to fetch|networkerror|network request failed|request_timeout|context deadline exceeded|timed out|timeout|connection reset|connection refused|supabase offline|load failed|aborted/.test(
    message,
  );
}
