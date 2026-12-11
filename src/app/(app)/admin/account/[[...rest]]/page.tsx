import { UserProfile } from '@clerk/nextjs'
import type { Metadata } from 'next'

import { PageContainer, PageHeader } from '@/components/admin/page-header'

export const metadata: Metadata = { title: 'Account' }

/**
 * Clerk's account page: profile, email addresses, passkeys, two-factor and
 * "Connected accounts", where any OAuth provider enabled on the Clerk instance
 * (Google, GitHub, …) can be linked or unlinked. The admin layout has already
 * checked the allowlist.
 */
export default function AccountPage() {
  return (
    <PageContainer>
      <PageHeader title="Account" description="Your profile, sign-in methods and connected accounts. Managed by Clerk." />
      <UserProfile
        routing="path"
        path="/admin/account"
        appearance={{
          elements: {
            rootBox: 'w-full',
            cardBox: 'w-full max-w-none shadow-none ring-1 ring-foreground/10 rounded-xl',
          },
        }}
      />
    </PageContainer>
  )
}
