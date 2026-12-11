import { FileTextIcon, ImageIcon, ShieldCheckIcon } from 'lucide-react'
import type React from 'react'

import { BrandLockup } from '@/components/brand'
import { ThemeToggle } from '@/components/theme-toggle'

const HIGHLIGHTS = [
  { icon: FileTextIcon, title: 'Write and schedule', text: 'Drafts, versions and timed publishing for posts and pages.' },
  { icon: ImageIcon, title: 'One media library', text: 'Images are validated, resized and served to your site.' },
  { icon: ShieldCheckIcon, title: 'Private by default', text: 'Only allowlisted accounts can open the studio.' },
]

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <aside className="relative hidden flex-col justify-between overflow-hidden border-r bg-muted/40 p-10 lg:flex">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 [background-image:radial-gradient(var(--border)_1px,transparent_1px)] [background-size:22px_22px] [mask-image:radial-gradient(ellipse_at_top_left,black_30%,transparent_75%)]"
        />
        <BrandLockup className="relative" />
        <div className="relative max-w-md space-y-8">
          <h1 className="text-3xl font-semibold tracking-tight text-balance">
            The content backend for your personal site.
          </h1>
          <ul className="space-y-5">
            {HIGHLIGHTS.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-3">
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border bg-background">
                  <Icon className="size-4 text-muted-foreground" />
                </span>
                <span className="grid gap-0.5">
                  <span className="text-sm font-medium">{title}</span>
                  <span className="text-sm text-muted-foreground">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-muted-foreground">Headless · Payload · Clerk</p>
      </aside>
      <main className="flex min-h-dvh flex-col">
        <header className="flex items-center justify-between p-4 lg:justify-end">
          <BrandLockup className="lg:hidden" />
          <ThemeToggle />
        </header>
        <div className="flex flex-1 items-center justify-center px-4 pb-16">{children}</div>
      </main>
    </div>
  )
}
