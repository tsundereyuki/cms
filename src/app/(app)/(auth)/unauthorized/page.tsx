import { SignOutButton } from '@clerk/nextjs'
import { ShieldAlertIcon } from 'lucide-react'
import type { Metadata } from 'next'

import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'

export const metadata: Metadata = { title: 'Access denied' }

export default function UnauthorizedPage() {
  return (
    <Empty className="max-w-md border">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <ShieldAlertIcon />
        </EmptyMedia>
        <EmptyTitle>Access denied</EmptyTitle>
        <EmptyDescription>
          You are signed in, but this account is not allowed to use this CMS. If this is your CMS, add the
          account&apos;s Clerk user ID to <code className="font-mono text-foreground">CLERK_ALLOWED_USER_IDS</code>.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <SignOutButton redirectUrl="/sign-in">
          <Button className="w-full">Sign out and use another account</Button>
        </SignOutButton>
      </EmptyContent>
    </Empty>
  )
}
