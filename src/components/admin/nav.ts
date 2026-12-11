import {
  FileTextIcon,
  FolderTreeIcon,
  ImagesIcon,
  LayoutDashboardIcon,
  NotebookTextIcon,
  TagIcon,
  UserRoundPenIcon,
  type LucideIcon,
} from 'lucide-react'

export interface NavItem {
  title: string
  href: string
  icon: LucideIcon
  /** Exact match only (for the dashboard). */
  exact?: boolean
}

export const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: 'Overview',
    items: [{ title: 'Dashboard', href: '/admin', icon: LayoutDashboardIcon, exact: true }],
  },
  {
    label: 'Content',
    items: [
      { title: 'Posts', href: '/admin/posts', icon: NotebookTextIcon },
      { title: 'Pages', href: '/admin/pages', icon: FileTextIcon },
      { title: 'Media', href: '/admin/media', icon: ImagesIcon },
    ],
  },
  {
    label: 'Organize',
    items: [
      { title: 'Categories', href: '/admin/categories', icon: FolderTreeIcon },
      { title: 'Tags', href: '/admin/tags', icon: TagIcon },
      { title: 'Authors', href: '/admin/authors', icon: UserRoundPenIcon },
    ],
  },
]

export function isActive(pathname: string, item: NavItem) {
  return item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`)
}

const SEGMENT_LABELS: Record<string, string> = {
  admin: 'Dashboard',
  posts: 'Posts',
  pages: 'Pages',
  media: 'Media',
  categories: 'Categories',
  tags: 'Tags',
  authors: 'Authors',
  account: 'Account',
  new: 'New',
}

/** Breadcrumbs from the URL: /admin/posts/12 → Dashboard › Posts › Edit. */
export function breadcrumbsFor(pathname: string): { label: string; href: string }[] {
  const segments = pathname.split('/').filter(Boolean)
  const crumbs: { label: string; href: string }[] = []
  segments.forEach((segment, index) => {
    const href = `/${segments.slice(0, index + 1).join('/')}`
    const label = SEGMENT_LABELS[segment] ?? (/^\d+$/.test(segment) ? 'Edit' : null)
    if (label) crumbs.push({ label, href })
  })
  // Account sub-routes (Clerk's /admin/account/security etc.) collapse into "Account".
  const accountIndex = crumbs.findIndex((c) => c.label === 'Account')
  return accountIndex >= 0 ? crumbs.slice(0, accountIndex + 1) : crumbs
}
