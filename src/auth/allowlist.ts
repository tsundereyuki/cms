import { getEnv } from '@/lib/env'

/**
 * The single source of truth for "who may administer this CMS".
 *
 * Membership is decided by the immutable Clerk user ID (not by email, which can
 * be changed or re-assigned), and the list lives in the environment so that it
 * cannot be modified from inside the application.
 */
export function isAllowedClerkUser(
  userId: string | null | undefined,
  allowed: readonly string[] = getEnv().CLERK_ALLOWED_USER_IDS,
): boolean {
  if (!userId) return false
  return allowed.includes(userId)
}
