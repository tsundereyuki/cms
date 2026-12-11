'use client'

import { useClerk } from '@clerk/nextjs'
import { LogOutIcon } from '@payloadcms/ui'
import React, { useState } from 'react'

/**
 * Replaces Payload's logout button. Payload has no session of its own (auth is
 * delegated to Clerk), so signing out means ending the Clerk session.
 */
export function LogoutButton({ tabIndex = 0 }: { tabIndex?: number }) {
  const { signOut } = useClerk()
  const [pending, setPending] = useState(false)

  return (
    <button
      aria-label="Sign out"
      className="nav__log-out cms-logout"
      disabled={pending}
      onClick={async () => {
        setPending(true)
        try {
          await signOut({ redirectUrl: '/sign-in' })
        } finally {
          // signOut navigates away; this only matters if it fails.
          setPending(false)
        }
      }}
      tabIndex={tabIndex}
      title="Sign out"
      type="button"
    >
      <LogOutIcon />
    </button>
  )
}
