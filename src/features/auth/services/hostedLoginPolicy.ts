/**
 * Hosted web sessions must be backed by Supabase Auth before the app accepts
 * a cached local password. The local desktop app keeps its offline-first flow.
 */
export function requiresHostedAuthenticationBeforeLogin(
  isHostedDeployment: boolean,
  isOnline: boolean,
): boolean {
  return isHostedDeployment && isOnline;
}
