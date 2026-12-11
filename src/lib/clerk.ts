import { getEnv } from './env'

export const SIGN_IN_PATH = '/sign-in'
export const UNAUTHORIZED_PATH = '/unauthorized'

/**
 * Clerk keys are injected at runtime (not baked into the image at build time),
 * so the same GHCR image works with any Clerk instance.
 */
export function getClerkProviderProps() {
  const env = getEnv()
  return {
    publishableKey: env.CLERK_PUBLISHABLE_KEY,
    signInUrl: SIGN_IN_PATH,
    signInFallbackRedirectUrl: '/admin',
    afterSignOutUrl: SIGN_IN_PATH,
  }
}
