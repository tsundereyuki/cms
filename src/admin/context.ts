import config from '@payload-config'
import { auth } from '@clerk/nextjs/server'
import { redirect } from 'next/navigation'
import { getPayload, type Payload } from 'payload'
import { cache } from 'react'

import { isAllowedClerkUser } from '@/auth/allowlist'
import { findOrProvisionUser } from '@/auth/clerk-strategy'
import { SIGN_IN_PATH, UNAUTHORIZED_PATH } from '@/lib/clerk'
import type { User } from '@/payload-types'

/**
 * Authorization for the custom admin UI
 * -------------------------------------
 * Every admin page and every server action resolves the signed-in Clerk user
 * here, on the server, before touching any data:
 *
 *   1. `auth()` returns the Clerk session verified by `clerkMiddleware` (src/proxy.ts),
 *      including the `authorizedParties` check, so sessions minted for other apps on
 *      a shared Clerk instance are not accepted.
 *   2. The Clerk user ID must be on CLERK_ALLOWED_USER_IDS.
 *   3. The matching Payload `users` record is loaded (or provisioned on first sign-in),
 *      and all Local API calls run *as that user* with `overrideAccess: false`, so the
 *      collections' own access control is enforced as a second layer.
 *
 * Server actions are public HTTP endpoints, so they must call `requireAdminAction()`
 * themselves; the page-level check is not enough. Next.js additionally rejects
 * cross-origin server action requests (Origin vs Host).
 */

export type AdminUser = User & { collection: 'users' }

export interface AdminContext {
  payload: Payload
  user: AdminUser
}

export class AdminAuthError extends Error {
  constructor(readonly reason: 'signed-out' | 'forbidden') {
    super(reason === 'signed-out' ? 'You are signed out.' : 'You do not have access to this CMS.')
    this.name = 'AdminAuthError'
  }
}

export async function getPayloadClient(): Promise<Payload> {
  return getPayload({ config })
}

async function resolveAdmin(): Promise<AdminContext | AdminAuthError> {
  const { userId } = await auth()
  if (!userId) return new AdminAuthError('signed-out')
  if (!isAllowedClerkUser(userId)) return new AdminAuthError('forbidden')
  const payload = await getPayloadClient()
  const user = await findOrProvisionUser(payload, userId)
  return { payload, user: { ...user, collection: 'users' } }
}

/** Per-request memoized: layout, page and components share one lookup. */
const getAdmin = cache(resolveAdmin)

/** For server components: redirects instead of rendering for anyone but the admin. */
export async function requireAdminPage(): Promise<AdminContext> {
  const result = await getAdmin()
  if (result instanceof AdminAuthError) {
    redirect(result.reason === 'signed-out' ? SIGN_IN_PATH : UNAUTHORIZED_PATH)
  }
  return result
}

/** For server actions: throws `AdminAuthError`, which `adminAction` turns into an error result. */
export async function requireAdminAction(): Promise<AdminContext> {
  const result = await getAdmin()
  if (result instanceof AdminAuthError) throw result
  return result
}
