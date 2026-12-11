import { clerkMiddleware } from '@clerk/nextjs/server'
import { NextResponse } from 'next/server'

import { isAllowedClerkUser } from '@/auth/allowlist'
import { SIGN_IN_PATH, UNAUTHORIZED_PATH } from '@/lib/clerk'
import { getEnv } from '@/lib/env'

/**
 * Next.js proxy (formerly "middleware") for the admin UI.
 *
 * This is a convenience and defence-in-depth layer, NOT the security boundary:
 * the authoritative check is Payload's Clerk auth strategy plus collection
 * access control, which run for every admin page, server function and REST
 * call regardless of this file. Here we:
 *   - let Clerk refresh/handshake the session cookie on page navigations, and
 *   - send signed-out visitors to /sign-in and non-allowlisted users to /unauthorized
 *     before any admin HTML is rendered.
 *
 * The Content API (/api/v1) and health check are intentionally not matched:
 * they use their own API-key authentication and never read Clerk cookies.
 */
export default clerkMiddleware(
  async (auth, req) => {
    const { pathname, search } = req.nextUrl
    if (pathname !== '/admin' && !pathname.startsWith('/admin/')) return

    const env = getEnv()
    const { isAuthenticated, userId, redirectToSignIn } = await auth()

    if (!isAuthenticated) {
      return redirectToSignIn({ returnBackUrl: new URL(pathname + search, env.PUBLIC_SERVER_URL).toString() })
    }
    if (!isAllowedClerkUser(userId, env.CLERK_ALLOWED_USER_IDS)) {
      return NextResponse.redirect(new URL(UNAUTHORIZED_PATH, env.PUBLIC_SERVER_URL))
    }
  },
  () => {
    const env = getEnv()
    return {
      publishableKey: env.CLERK_PUBLISHABLE_KEY,
      signInUrl: SIGN_IN_PATH,
      authorizedParties: [new URL(env.PUBLIC_SERVER_URL).origin],
      jwtKey: env.CLERK_JWT_KEY,
    }
  },
)

export const config = {
  matcher: ['/admin', '/admin/:path*', '/sign-in', '/sign-in/:path*', '/unauthorized'],
}
