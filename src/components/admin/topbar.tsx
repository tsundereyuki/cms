'use client'

import {
  ImageUpIcon,
  PenSquareIcon,
  PlusIcon,
  SearchIcon,
  SquareUserRoundIcon,
} from 'lucide-react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { Fragment, useEffect, useState } from 'react'

import { NAV_GROUPS, breadcrumbsFor } from '@/components/admin/nav'
import { ThemeToggle } from '@/components/theme-toggle'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command'
import { Kbd, KbdGroup } from '@/components/ui/kbd'
import { Separator } from '@/components/ui/separator'
import { SidebarTrigger } from '@/components/ui/sidebar'

const ACTIONS = [
  { title: 'New post', href: '/admin/posts/new', icon: PenSquareIcon },
  { title: 'New page', href: '/admin/pages/new', icon: PlusIcon },
  { title: 'Upload media', href: '/admin/media?upload=1', icon: ImageUpIcon },
  { title: 'Account & connections', href: '/admin/account', icon: SquareUserRoundIcon },
]

function CommandMenu({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter()
  const go = (href: string) => {
    onOpenChange(false)
    router.push(href)
  }
  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title="Jump to" description="Go to a section or start something new">
      <Command>
        <CommandInput placeholder="Type a command or search…" />
        <CommandList>
          <CommandEmpty>No results.</CommandEmpty>
          <CommandGroup heading="Create">
            {ACTIONS.map((action) => (
              <CommandItem key={action.href} value={action.title} onSelect={() => go(action.href)}>
                <action.icon />
                {action.title}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandSeparator />
          {NAV_GROUPS.map((group) => (
            <CommandGroup key={group.label} heading={group.label}>
              {group.items.map((item) => (
                <CommandItem key={item.href} value={`Go to ${item.title}`} onSelect={() => go(item.href)}>
                  <item.icon />
                  {item.title}
                </CommandItem>
              ))}
            </CommandGroup>
          ))}
        </CommandList>
      </Command>
    </CommandDialog>
  )
}

export function Topbar() {
  const pathname = usePathname()
  const crumbs = breadcrumbsFor(pathname)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        setOpen((value) => !value)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 rounded-t-xl border-b bg-background/85 px-3 backdrop-blur supports-[backdrop-filter]:bg-background/70 md:px-4">
      <SidebarTrigger className="-ml-1" />
      <Separator orientation="vertical" className="mr-1 data-[orientation=vertical]:h-4" />
      <Breadcrumb className="min-w-0">
        <BreadcrumbList>
          {crumbs.map((crumb, index) => (
            <Fragment key={crumb.href}>
              {index > 0 && <BreadcrumbSeparator className="hidden md:block" />}
              <BreadcrumbItem className={index < crumbs.length - 1 ? 'hidden md:block' : undefined}>
                {index === crumbs.length - 1 ? (
                  <BreadcrumbPage>{crumb.label}</BreadcrumbPage>
                ) : (
                  <BreadcrumbLink render={<Link href={crumb.href} />}>{crumb.label}</BreadcrumbLink>
                )}
              </BreadcrumbItem>
            </Fragment>
          ))}
        </BreadcrumbList>
      </Breadcrumb>
      <div className="ml-auto flex items-center gap-1.5">
        <Button
          variant="outline"
          size="sm"
          className="hidden w-56 justify-start gap-2 text-muted-foreground sm:flex"
          onClick={() => setOpen(true)}
        >
          <SearchIcon />
          <span className="flex-1 text-left">Jump to…</span>
          <KbdGroup>
            <Kbd>⌘</Kbd>
            <Kbd>K</Kbd>
          </KbdGroup>
        </Button>
        <Button variant="ghost" size="icon-sm" className="sm:hidden" aria-label="Jump to" onClick={() => setOpen(true)}>
          <SearchIcon />
        </Button>
        <ThemeToggle />
      </div>
      <CommandMenu open={open} onOpenChange={setOpen} />
    </header>
  )
}
