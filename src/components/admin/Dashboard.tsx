import type { Payload, Where } from 'payload'
import React from 'react'

import { derivePublicStatus } from '@/fields/publishing'

type Props = { payload: Payload }

type StatusKey = 'draft' | 'published' | 'archived' | 'scheduled'

const STATUS_LABEL: Record<StatusKey, string> = {
  draft: 'Draft',
  published: 'Published',
  archived: 'Archived',
  scheduled: 'Scheduled',
}

function formatDate(value?: string | null): string {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

async function safeCount(payload: Payload, collection: 'posts' | 'pages' | 'media' | 'categories' | 'tags', where?: Where) {
  try {
    const { totalDocs } = await payload.count({ collection, where, overrideAccess: true })
    return totalDocs
  } catch {
    return null
  }
}

async function countScheduledJobs(payload: Payload) {
  try {
    const { totalDocs } = await payload.count({
      collection: 'payload-jobs',
      overrideAccess: true,
      where: {
        and: [
          { taskSlug: { equals: 'schedulePublish' } },
          { completedAt: { exists: false } },
          { hasError: { not_equals: true } },
        ],
      },
    })
    return totalDocs
  } catch {
    return null
  }
}

/**
 * Editorial overview rendered above Payload's dashboard (collection cards).
 * Only rendered inside the authenticated admin panel.
 */
export async function Dashboard({ payload }: Props) {
  const now = new Date().toISOString()
  const live: Where = {
    and: [
      { _status: { equals: 'published' } },
      { archived: { equals: false } },
      { publishedAt: { less_than_equal: now } },
    ],
  }

  const [published, drafts, archived, scheduled, pages, media, categories, tags, recent] = await Promise.all([
    safeCount(payload, 'posts', live),
    safeCount(payload, 'posts', { and: [{ _status: { equals: 'draft' } }, { archived: { equals: false } }] }),
    safeCount(payload, 'posts', { archived: { equals: true } }),
    countScheduledJobs(payload),
    safeCount(payload, 'pages'),
    safeCount(payload, 'media'),
    safeCount(payload, 'categories'),
    safeCount(payload, 'tags'),
    payload
      .find({
        collection: 'posts',
        draft: true,
        depth: 0,
        limit: 8,
        sort: '-updatedAt',
        overrideAccess: true,
        select: { title: true, slug: true, _status: true, archived: true, publishedAt: true, updatedAt: true },
      })
      .then((r) => r.docs)
      .catch(() => null),
  ])

  const stats: { label: string; value: number | null; href: string; tone?: StatusKey }[] = [
    { label: 'Published posts', value: published, href: '/admin/collections/posts?where[_status][equals]=published', tone: 'published' },
    { label: 'Drafts', value: drafts, href: '/admin/collections/posts?where[_status][equals]=draft', tone: 'draft' },
    { label: 'Scheduled', value: scheduled, href: '/admin/collections/posts', tone: 'scheduled' },
    { label: 'Archived', value: archived, href: '/admin/collections/posts?where[archived][equals]=true', tone: 'archived' },
    { label: 'Pages', value: pages, href: '/admin/collections/pages' },
    { label: 'Media', value: media, href: '/admin/collections/media' },
    { label: 'Categories', value: categories, href: '/admin/collections/categories' },
    { label: 'Tags', value: tags, href: '/admin/collections/tags' },
  ]

  return (
    <section aria-label="Content overview" className="cms-dash">
      <header className="cms-dash__header">
        <div>
          <h1 className="cms-dash__title">Overview</h1>
          <p className="cms-dash__subtitle">Your writing at a glance.</p>
        </div>
        <nav aria-label="Quick actions" className="cms-dash__actions">
          <a className="btn btn--style-primary btn--size-medium" href="/admin/collections/posts/create">
            New post
          </a>
          <a className="btn btn--style-secondary btn--size-medium" href="/admin/collections/pages/create">
            New page
          </a>
          <a className="btn btn--style-secondary btn--size-medium" href="/admin/collections/media/create">
            Upload media
          </a>
        </nav>
      </header>

      <ul className="cms-dash__stats">
        {stats.map((stat) => (
          <li key={stat.label}>
            <a className="cms-stat" data-tone={stat.tone} href={stat.href}>
              <span className="cms-stat__value">{stat.value ?? '–'}</span>
              <span className="cms-stat__label">{stat.label}</span>
            </a>
          </li>
        ))}
      </ul>

      <div className="cms-dash__panel">
        <div className="cms-dash__panel-header">
          <h2>Recent posts</h2>
          <a href="/admin/collections/posts">View all</a>
        </div>

        {recent === null ? (
          <p className="cms-dash__empty" role="alert">
            Recent posts could not be loaded. Check the server logs and database health.
          </p>
        ) : recent.length === 0 ? (
          <div className="cms-dash__empty">
            <p>No posts yet.</p>
            <a className="btn btn--style-primary btn--size-small" href="/admin/collections/posts/create">
              Write your first post
            </a>
          </div>
        ) : (
          <table className="cms-recent">
            <thead>
              <tr>
                <th scope="col">Title</th>
                <th scope="col">Status</th>
                <th scope="col">Published</th>
                <th scope="col">Updated</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((post) => {
                let status: StatusKey = derivePublicStatus(post)
                if (status === 'published' && post.publishedAt && post.publishedAt > now) status = 'scheduled'
                return (
                  <tr key={post.id}>
                    <td>
                      <a href={`/admin/collections/posts/${post.id}`}>{post.title || 'Untitled'}</a>
                      <span className="cms-recent__slug">/{post.slug}</span>
                    </td>
                    <td>
                      <span className="cms-status" data-status={status}>
                        {STATUS_LABEL[status]}
                      </span>
                    </td>
                    <td>{formatDate(post.publishedAt)}</td>
                    <td>{formatDate(post.updatedAt)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}
