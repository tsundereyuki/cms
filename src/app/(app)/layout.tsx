import { ClerkProvider } from '@clerk/nextjs'
import { shadcn } from '@clerk/ui/themes'
import { GeistMono } from 'geist/font/mono'
import { GeistSans } from 'geist/font/sans'
import type { Metadata, Viewport } from 'next'
import type React from 'react'

import { ThemeProvider } from '@/components/theme-provider'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getClerkProviderProps } from '@/lib/clerk'
import { cn } from '@/lib/utils'

import '../globals.css'

// Clerk keys are read from the runtime environment, so never prerender.
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: { default: 'Personal CMS', template: '%s · Personal CMS' },
  robots: { index: false, follow: false },
  icons: { icon: '/favicon.svg' },
}

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#0a0a0a' },
  ],
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <ClerkProvider {...getClerkProviderProps()} appearance={{ theme: shadcn }}>
      <html lang="en" suppressHydrationWarning className={cn(GeistSans.variable, GeistMono.variable)}>
        <body className="min-h-dvh bg-background font-sans text-foreground antialiased">
          <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
            <TooltipProvider>{children}</TooltipProvider>
            <Toaster position="bottom-right" />
          </ThemeProvider>
        </body>
      </html>
    </ClerkProvider>
  )
}
