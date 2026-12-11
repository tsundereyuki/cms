import { SignIn } from '@clerk/nextjs'
import type { Metadata } from 'next'

export const metadata: Metadata = { title: 'Sign in' }

/**
 * Clerk's prebuilt sign-in. It lists every sign-in method enabled on the Clerk
 * instance (email, passkeys and any OAuth providers such as Google or GitHub),
 * so enabling a provider in the Clerk dashboard makes it appear here without
 * code changes. Sign-up is disabled: access is limited to CLERK_ALLOWED_USER_IDS.
 */
export default function SignInPage() {
  return (
    <SignIn
      routing="path"
      path="/sign-in"
      fallbackRedirectUrl="/admin"
      withSignUp={false}
      appearance={{ elements: { rootBox: 'w-full max-w-sm', cardBox: 'w-full shadow-none sm:shadow-sm' } }}
    />
  )
}
