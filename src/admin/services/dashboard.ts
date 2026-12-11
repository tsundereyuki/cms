import type { AdminContext } from '@/admin/context'
import { findScheduledJobs, listDocuments, type DocumentRow } from '@/admin/services/documents'
import type { DocumentCollection } from '@/admin/schemas'

export interface DashboardData {
  counts: {
    published: number
    drafts: number
    scheduled: number
    archived: number
    pages: number
    media: number
    categories: number
    tags: number
  }
  recentPosts: DocumentRow[]
  upcoming: { id: number | string; collection: DocumentCollection; docId: string; title: string; type: string; waitUntil: string }[]
}

export async function getDashboardData(ctx: AdminContext): Promise<DashboardData> {
  const { payload, user } = ctx
  const now = new Date().toISOString()
  const scope = { user, overrideAccess: false } as const
  const notArchived = { archived: { not_equals: true } }

  const [published, drafts, embargoed, archived, pages, media, categories, tags, recent, jobs, postJobs] = await Promise.all([
    payload.count({
      collection: 'posts',
      where: {
        and: [
          notArchived,
          { _status: { equals: 'published' } },
          { or: [{ publishedAt: { exists: false } }, { publishedAt: { less_than_equal: now } }] },
        ],
      },
      ...scope,
    }),
    payload.count({ collection: 'posts', where: { and: [notArchived, { _status: { not_equals: 'published' } }] }, ...scope }),
    payload.count({
      collection: 'posts',
      where: { and: [notArchived, { _status: { equals: 'published' } }, { publishedAt: { greater_than: now } }] },
      ...scope,
    }),
    payload.count({ collection: 'posts', where: { archived: { equals: true } }, ...scope }),
    payload.count({ collection: 'pages', ...scope }),
    payload.count({ collection: 'media', ...scope }),
    payload.count({ collection: 'categories', ...scope }),
    payload.count({ collection: 'tags', ...scope }),
    listDocuments(ctx, 'posts', { page: 1, limit: 6, q: '', sort: '-updatedAt', status: 'all' }),
    payload.find({
      collection: 'payload-jobs',
      where: {
        and: [
          { taskSlug: { equals: 'schedulePublish' } },
          { completedAt: { exists: false } },
          { hasError: { not_equals: true } },
        ],
      },
      sort: 'waitUntil',
      limit: 8,
      depth: 0,
      overrideAccess: true,
    }),
    findScheduledJobs(ctx, 'posts'),
  ])

  // Resolve titles of scheduled documents (latest drafts).
  const upcoming: DashboardData['upcoming'] = []
  for (const job of jobs.docs) {
    const input = job.input as { type?: string; doc?: { relationTo?: string; value?: string } } | undefined
    const collection = input?.doc?.relationTo
    if ((collection !== 'posts' && collection !== 'pages') || !input?.doc?.value || !job.waitUntil) continue
    const doc = await payload
      .findByID({
        collection,
        id: Number(input.doc.value),
        draft: true,
        depth: 0,
        select: { title: true } as never,
        ...scope,
        disableErrors: true,
      })
      .catch(() => null)
    if (!doc) continue
    upcoming.push({
      id: job.id,
      collection,
      docId: input.doc.value,
      title: (doc as { title?: string }).title || 'Untitled',
      type: input.type === 'unpublish' ? 'unpublish' : 'publish',
      waitUntil: job.waitUntil,
    })
  }

  // Draft posts with a pending scheduled publish count as "scheduled", not "drafts".
  const draftIdsWithJobs = [...postJobs.entries()]
    .filter(([, list]) => list.some((job) => job.type === 'publish'))
    .map(([id]) => Number(id))
  const scheduledJobs = draftIdsWithJobs.length
    ? (
        await payload.count({
          collection: 'posts',
          where: { and: [notArchived, { _status: { not_equals: 'published' } }, { id: { in: draftIdsWithJobs } }] },
          ...scope,
        })
      ).totalDocs
    : 0

  return {
    counts: {
      published: published.totalDocs,
      drafts: Math.max(0, drafts.totalDocs - scheduledJobs),
      scheduled: embargoed.totalDocs + scheduledJobs,
      archived: archived.totalDocs,
      pages: pages.totalDocs,
      media: media.totalDocs,
      categories: categories.totalDocs,
      tags: tags.totalDocs,
    },
    recentPosts: recent.rows,
    upcoming,
  }
}
