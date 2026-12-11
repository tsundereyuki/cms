import { ClerkProvider } from '@clerk/nextjs'
import type { Metadata } from 'next'
import React from 'react'

import { getClerkProviderProps } from '@/lib/clerk'

import './styles.css'

// Clerk keys are read from the runtime environment, so never prerender.
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Personal CMS',
  robots: { index: false, follow: false },
  icons: { icon: '/favicon.svg' },
}

export default function FrontendLayout({ children }: { children: React.ReactNode }) {
  return (
    <ClerkProvider {...getClerkProviderProps()}>
      <html lang="en">
        <body className="min-h-dvh bg-zinc-50 text-zinc-900 antialiased dark:bg-zinc-950 dark:text-zinc-100">
          <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-8 px-6 py-12">
            <div className="flex items-center gap-3">
              <span className="inline-flex size-10 items-center justify-center rounded-lg bg-accent text-lg font-bold text-white">
                P
              </span>
              <div className="leading-tight">
                <p className="text-lg font-semibold tracking-tight">Personal CMS</p>
                <p className="text-sm text-zinc-500">Editorial workspace</p>
              </div>
            </div>
            {children}
          </main>
        </body>
      </html>
    </ClerkProvider>
  )
}
