/**
 * Automatic build polling is intentionally disabled.
 * A forced reload can interrupt Gemini/AI Studio edits before they are pushed.
 * Users apply a deployment by pushing their changes and choosing when to reload.
 */
export function initAutoUpdateChecker(_intervalMs = 45000): () => void {
  return () => {};
}
