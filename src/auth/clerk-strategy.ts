import { createClerkClient, type ClerkClient } from '@clerk/backend'
import type { AuthStrategy, AuthStrategyFunctionArgs, Payload } from 'payload'

import { getEnv } from '@/lib/env'

import { isAllowedClerkUser } from './allowlist'
import { isTrustedRequestOrigin } from './origin'

/**
 * Payload custom auth strategy backed by Clerk.
 *
 * Clerk proves *who* the visitor is; Payload remains the only authorization
 * layer. On every Payload request (REST, admin pages, server functions):
 *
 *  1. The Clerk session cookie is verified server-side with `authenticateRequest`
 *     (signature, expiry, `azp` against the CMS origin).
 *  2. The Clerk user ID must be in `CLERK_ALLOWED_USER_IDS`.
 *  3. Unsafe methods must come from the CMS origin (CSRF defence).
 *  4. The matching Payload `users` document is loaded (created on first login
 *     for allowlisted users only) and returned as the authenticated user.
 *
 * Any failure returns `{ user: null }`, which Payload treats as anonymous; all
 * collections deny anonymous access. Payload also catches thrown errors here and
 * treats them as anonymous, so the strategy fails closed.
 */

export const CLERK_STRATEGY_NAME = 'clerk'

let clerkClient: ClerkClient | undefined

function getClerkClient(): ClerkClient {
  if (!clerkClient) {
    const env = getEnv()
    clerkClient = createClerkClient({
      secretKey: env.CLERK_SECRET_KEY,
      publishableKey: env.CLERK_PUBLISHABLE_KEY,
      jwtKey: env.CLERK_JWT_KEY,
    })
  }
  return clerkClient
}

/** Test hook. */
export function resetClerkClient(): void {
  clerkClient = undefined
}

/** Only the headers Clerk needs for cookie-based verification are forwarded. */
const FORWARDED_HEADERS = [
  'cookie',
  'host',
  'origin',
  'referer',
  'user-agent',
  'sec-fetch-dest',
  'x-forwarded-host',
  'x-forwarded-proto',
] as const

function buildVerificationRequest(headers: Headers, publicUrl: string, path?: string): Request {
  const forwarded = new Headers()
  for (const name of FORWARDED_HEADERS) {
    const value = headers.get(name)
    if (value) forwarded.set(name, value)
  }
  // `Authorization` is deliberately NOT forwarded: admin sessions are accepted only
  // from Clerk's HttpOnly-style session cookie, never from bearer headers. This
  // keeps the Content API secret and Clerk sessions strictly separate.
  return new Request(new URL(path ?? '/', publicUrl), { headers: forwarded, method: 'GET' })
}

function hasClerkSessionCookie(headers: Headers): boolean {
  const cookie = headers.get('cookie')
  return Boolean(cookie && /(?:^|;\s*)__session(?:_[A-Za-z0-9-]+)?=/.test(cookie))
}

/** Find the admin record for an allowlisted Clerk user, creating it on first sign-in. */
export async function findOrProvisionUser(payload: Payload, clerkUserId: string) {
  const existing = await payload.find({
    collection: 'users',
    where: { clerkUserId: { equals: clerkUserId } },
    limit: 1,
    depth: 0,
    overrideAccess: true,
    pagination: false,
  })
  if (existing.docs[0]) return existing.docs[0]

  // First login of an allowlisted user: create the Payload profile record.
  let email: string | undefined
  let name: string | undefined
  try {
    const clerkUser = await getClerkClient().users.getUser(clerkUserId)
    email = clerkUser.primaryEmailAddress?.emailAddress ?? undefined
    name = [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(' ') || undefined
  } catch {
    payload.logger.warn({ msg: 'Could not fetch Clerk profile during provisioning' })
  }

  try {
    return await payload.create({
      collection: 'users',
      data: { clerkUserId, email, name },
      overrideAccess: true,
    })
  } catch (error) {
    // Concurrent first requests can race on the unique clerkUserId index.
    const retry = await payload.find({
      collection: 'users',
      where: { clerkUserId: { equals: clerkUserId } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
      pagination: false,
    })
    if (retry.docs[0]) return retry.docs[0]
    throw error
  }
}

export async function authenticateWithClerk({
  headers,
  payload,
  req,
}: Pick<AuthStrategyFunctionArgs, 'headers' | 'payload' | 'req'>) {
  if (!hasClerkSessionCookie(headers)) return { user: null }

  const env = getEnv()
  const origin = new URL(env.PUBLIC_SERVER_URL).origin

  if (!isTrustedRequestOrigin({ allowedOrigin: origin, headers, method: req?.method })) {
    payload.logger.warn({ msg: 'Rejected cross-origin admin request', method: req?.method })
    return { user: null }
  }

  const state = await getClerkClient().authenticateRequest(
    buildVerificationRequest(headers, env.PUBLIC_SERVER_URL, req?.pathname),
    { authorizedParties: [origin] },
  )

  if (!state.isAuthenticated) {
    // `reason` is a short machine code (e.g. "session-token-expired"): safe to log.
    payload.logger.debug({ msg: 'Clerk session not authenticated', status: state.status, reason: state.reason })
    return { user: null }
  }

  const { userId } = state.toAuth()
  if (!isAllowedClerkUser(userId, env.CLERK_ALLOWED_USER_IDS)) {
    payload.logger.warn({ msg: 'Rejected Clerk user not on the allowlist' })
    return { user: null }
  }

  const user = await findOrProvisionUser(payload, userId)
  return { user: { ...user, collection: 'users' as const } }
}

export const clerkAuthStrategy: AuthStrategy = {
  name: CLERK_STRATEGY_NAME,
  authenticate: authenticateWithClerk,
}
