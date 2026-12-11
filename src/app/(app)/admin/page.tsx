import {
  ArchiveIcon,
  ArrowUpRightIcon,
  CalendarClockIcon,
  FilePenLineIcon,
  FileTextIcon,
  FolderTreeIcon,
  ImagesIcon,
  PenSquareIcon,
  RadioTowerIcon,
  TagIcon,
} from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'

import { requireAdminPage } from '@/admin/context'
import { getDashboardData } from '@/admin/services/dashboard'
import { PageContainer, PageHeader } from '@/components/admin/page-header'
import { StatusBadge } from '@/components/admin/status-badge'
import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { LocalTime } from '@/components/local-time'

export const metadata: Metadata = { title: 'Dashboard' }

export default async function DashboardPage() {
  const ctx = await requireAdminPage()
  const data = await getDashboardData(ctx)
  const firstName = (ctx.user.name || '').split(/\s+/)[0]

  const stats = [
    { label: 'Published', value: data.counts.published, icon: RadioTowerIcon, href: '/admin/posts?status=published', hint: 'Live posts' },
    { label: 'Drafts', value: data.counts.drafts, icon: FilePenLineIcon, href: '/admin/posts?status=draft', hint: 'Not published yet' },
    { label: 'Scheduled', value: data.counts.scheduled, icon: CalendarClockIcon, href: '/admin/posts?status=scheduled', hint: 'Going live later' },
    { label: 'Archived', value: data.counts.archived, icon: ArchiveIcon, href: '/admin/posts?status=archived', hint: 'Hidden from the API' },
  ]
  const library = [
    { label: 'Pages', value: data.counts.pages, icon: FileTextIcon, href: '/admin/pages' },
    { label: 'Media', value: data.counts.media, icon: ImagesIcon, href: '/admin/media' },
    { label: 'Categories', value: data.counts.categories, icon: FolderTreeIcon, href: '/admin/categories' },
    { label: 'Tags', value: data.counts.tags, icon: TagIcon, href: '/admin/tags' },
  ]

  return (
    <PageContainer>
      <PageHeader
        title={firstName ? `Welcome back, ${firstName}` : 'Welcome back'}
        description="Here is what is happening with your content."
        actions={
          <>
            <Button variant="outline" render={<Link href="/admin/media?upload=1" />}>
              <ImagesIcon /> Upload media
            </Button>
            <Button render={<Link href="/admin/posts/new" />}>
              <PenSquareIcon /> New post
            </Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => (
          <Link key={stat.label} href={stat.href} className="group rounded-xl focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
            <Card className="h-full transition-colors group-hover:bg-muted/40">
              <CardHeader>
                <CardDescription className="flex items-center gap-2">
                  <stat.icon className="size-4" /> {stat.label}
                </CardDescription>
                <CardTitle className="text-3xl font-semibold tabular-nums">{stat.value}</CardTitle>
                <CardAction>
                  <ArrowUpRightIcon className="size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                </CardAction>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">{stat.hint}</CardContent>
            </Card>
          </Link>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card>
          <CardHeader>
            <CardTitle>Recent posts</CardTitle>
            <CardDescription>Latest edits across all statuses</CardDescription>
            <CardAction>
              <Button variant="ghost" size="sm" render={<Link href="/admin/posts" />}>
                View all
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="px-0">
            {data.recentPosts.length === 0 ? (
              <Empty className="py-10">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <PenSquareIcon />
                  </EmptyMedia>
                  <EmptyTitle>No posts yet</EmptyTitle>
                  <EmptyDescription>Write your first post to see it here.</EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                  <Button render={<Link href="/admin/posts/new" />}>New post</Button>
                </EmptyContent>
              </Empty>
            ) : (
              <ul className="divide-y">
                {data.recentPosts.map((post) => (
                  <li key={post.id}>
                    <Link
                      href={`/admin/posts/${post.id}`}
                      className="flex items-center gap-3 px-6 py-3 transition-colors hover:bg-muted/40"
                    >
                      <div className="size-10 shrink-0 overflow-hidden rounded-md border bg-muted">
                        {post.image?.thumbnailUrl && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={post.image.thumbnailUrl} alt="" className="size-full object-cover" />
                        )}
                      </div>
                      <div className="grid min-w-0 flex-1 gap-0.5">
                        <span className="truncate text-sm font-medium">{post.title}</span>
                        <span className="truncate text-xs text-muted-foreground">
                          /{post.slug} · edited <LocalTime value={post.updatedAt} relative />
                        </span>
                      </div>
                      <StatusBadge status={post.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <div className="grid content-start gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Upcoming</CardTitle>
              <CardDescription>Scheduled publishing</CardDescription>
            </CardHeader>
            <CardContent>
              {data.upcoming.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing scheduled.</p>
              ) : (
                <ul className="grid gap-3">
                  {data.upcoming.map((item) => (
                    <li key={item.id} className="flex items-start gap-3">
                      <CalendarClockIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                      <div className="grid min-w-0 gap-0.5">
                        <Link href={`/admin/${item.collection}/${item.docId}`} className="truncate text-sm font-medium hover:underline">
                          {item.title}
                        </Link>
                        <span className="text-xs text-muted-foreground">
                          <Badge variant={item.type === 'publish' ? 'info-light' : 'secondary'} size="sm" className="mr-1.5">
                            {item.type === 'publish' ? 'Publish' : 'Unpublish'}
                          </Badge>
                          <LocalTime value={item.waitUntil} />
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Library</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-2">
              {library.map((item) => (
                <Link
                  key={item.label}
                  href={item.href}
                  className="flex items-center gap-2.5 rounded-lg border p-3 transition-colors hover:bg-muted/40"
                >
                  <item.icon className="size-4 text-muted-foreground" />
                  <span className="grid leading-tight">
                    <span className="text-lg font-semibold tabular-nums">{item.value}</span>
                    <span className="text-xs text-muted-foreground">{item.label}</span>
                  </span>
                </Link>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </PageContainer>
  )
}
