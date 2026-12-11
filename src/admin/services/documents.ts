import type { Where } from 'payload'

import type { AdminContext } from '@/admin/context'
import { UserFacingError } from '@/admin/result'
import {
  pageFormSchema,
  postFormSchema,
  type DocumentCollection,
  type ListParams,
  type PageFormValues,
  type PostFormValues,
} from '@/admin/schemas'
import { normalizeRichTextForSave, richTextForEditor } from '@/admin/services/rich-text'
import { toMediaSummary, type MediaSummary } from '@/admin/services/media'
import { slugify } from '@/lib/slug'
import type { Author, Category, Media, Page, Post, Tag } from '@/payload-types'

/*
 * Posts and pages share one publishing workflow (Payload drafts + `archived`
 * flag + scheduled publish jobs), so list/load/save/transition logic lives here.
 *
 * Storage model, relevant for every query below:
 *   - the main table holds the *published* state (or the initial draft for a
 *     never-published document) and is what the Content API reads;
 *   - the versions table holds every save; `draft: true` reads the latest one,
 *     which is what the editor shows.
 */

export type DocumentState = 'draft' | 'scheduled' | 'published' | 'archived'

export interface DocumentStatus {
  state: DocumentState
  /** Published (or archived) with newer unpublished edits. */
  hasUnpublishedChanges: boolean
  /** Pending scheduled publish job time. */
  scheduledPublishAt: string | null
  /** Published but embargoed until `publishedAt`. */
  goesLiveAt: string | null
}

export interface DocumentRow {
  id: number
  title: string
  slug: string
  status: DocumentStatus
  publishedAt: string | null
  updatedAt: string
  featured?: boolean
  author?: { id: number; name: string } | null
  categories?: { id: number; name: string }[]
  image: MediaSummary | null
}

export interface ScheduledJob {
  id: number | string
  type: 'publish' | 'unpublish'
  waitUntil: string
}

type MainState = Pick<Post, 'id' | '_status' | 'archived' | 'publishedAt'>

const SORTABLE_FIELDS = new Set(['title', 'slug', 'updatedAt', 'createdAt', 'publishedAt'])

export function deriveStatus(
  main: Pick<MainState, '_status' | 'archived' | 'publishedAt'>,
  latestStatus: string | null | undefined,
  pendingPublishAt: string | null,
  now = new Date(),
): DocumentStatus {
  const isPublished = main._status === 'published'
  const hasUnpublishedChanges = isPublished && latestStatus === 'draft'
  const embargoed = isPublished && !!main.publishedAt && new Date(main.publishedAt) > now
  let state: DocumentState
  if (main.archived) state = 'archived'
  else if (embargoed || (!isPublished && pendingPublishAt)) state = 'scheduled'
  else state = isPublished ? 'published' : 'draft'
  return {
    state,
    hasUnpublishedChanges,
    scheduledPublishAt: pendingPublishAt,
    goesLiveAt: embargoed ? (main.publishedAt ?? null) : null,
  }
}

/** Pending `schedulePublish` jobs for a collection, optionally for specific documents. */
export async function findScheduledJobs(
  { payload }: AdminContext,
  collection: DocumentCollection,
  ids?: (number | string)[],
): Promise<Map<string, ScheduledJob[]>> {
  const and: Where[] = [
    { taskSlug: { equals: 'schedulePublish' } },
    { completedAt: { exists: false } },
    { hasError: { not_equals: true } },
    { 'input.doc.relationTo': { equals: collection } },
  ]
  if (ids) {
    if (ids.length === 0) return new Map()
    and.push({ 'input.doc.value': { in: ids.map(String) } })
  }
  const { docs } = await payload.find({
    collection: 'payload-jobs',
    where: { and },
    sort: 'waitUntil',
    pagination: false,
    depth: 0,
    // Job records are internal; the caller has already been authorized as the admin.
    overrideAccess: true,
  })
  const byDoc = new Map<string, ScheduledJob[]>()
  for (const job of docs) {
    const input = job.input as { type?: string; doc?: { value?: string | number } } | undefined
    const key = input?.doc?.value === undefined ? undefined : String(input.doc.value)
    if (!key || !job.waitUntil) continue
    const list = byDoc.get(key) ?? []
    list.push({ id: job.id, type: input?.type === 'unpublish' ? 'unpublish' : 'publish', waitUntil: job.waitUntil })
    byDoc.set(key, list)
  }
  return byDoc
}

function firstPublish(jobs: ScheduledJob[] | undefined): string | null {
  return jobs?.find((job) => job.type === 'publish')?.waitUntil ?? null
}

async function idsMatchingStatus(
  ctx: AdminContext,
  collection: DocumentCollection,
  status: ListParams['status'],
): Promise<number[] | null> {
  if (status === 'all') return null
  const now = new Date().toISOString()
  const notArchived: Where = { archived: { not_equals: true } }
  let where: Where
  switch (status) {
    case 'archived':
      where = { archived: { equals: true } }
      break
    case 'draft':
      where = { and: [notArchived, { _status: { not_equals: 'published' } }] }
      break
    case 'published':
      where = {
        and: [
          notArchived,
          { _status: { equals: 'published' } },
          { or: [{ publishedAt: { exists: false } }, { publishedAt: { less_than_equal: now } }] },
        ],
      }
      break
    case 'scheduled': {
      const jobs = await findScheduledJobs(ctx, collection)
      const jobIds = [...jobs.entries()].filter(([, list]) => firstPublish(list)).map(([id]) => Number(id))
      where = {
        and: [
          notArchived,
          {
            or: [
              { and: [{ _status: { equals: 'published' } }, { publishedAt: { greater_than: now } }] },
              ...(jobIds.length ? [{ and: [{ _status: { not_equals: 'published' } }, { id: { in: jobIds } }] }] : []),
            ],
          },
        ],
      }
      break
    }
  }
  const { docs } = await ctx.payload.find({
    collection,
    where,
    pagination: false,
    depth: 0,
    select: { id: true } as never,
    user: ctx.user,
    overrideAccess: false,
  })
  return (docs as unknown as { id: number }[]).map((doc) => doc.id)
}

function relationName(value: unknown): { id: number; name: string } | null {
  if (value && typeof value === 'object' && 'id' in value && 'name' in value) {
    const v = value as Author | Category | Tag
    return { id: v.id, name: v.name }
  }
  return null
}

export async function listDocuments(
  ctx: AdminContext,
  collection: DocumentCollection,
  params: ListParams,
): Promise<{ rows: DocumentRow[]; total: number; page: number; totalPages: number }> {
  const { payload, user } = ctx
  const and: Where[] = []

  const statusIds = await idsMatchingStatus(ctx, collection, params.status)
  if (statusIds) {
    if (statusIds.length === 0) return { rows: [], total: 0, page: 1, totalPages: 1 }
    and.push({ id: { in: statusIds } })
  }
  if (params.q) {
    const textField = collection === 'posts' ? 'excerpt' : 'summary'
    and.push({
      or: [{ title: { like: params.q } }, { slug: { like: params.q } }, { [textField]: { like: params.q } }],
    })
  }
  if (collection === 'posts') {
    if (params.category) and.push({ categories: { in: [params.category] } })
    if (params.tag) and.push({ tags: { in: [params.tag] } })
  }

  const sortField = params.sort.replace(/^-/, '')
  const sort = SORTABLE_FIELDS.has(sortField) ? params.sort : '-updatedAt'

  const result = await payload.find({
    collection,
    draft: true,
    where: and.length ? { and } : undefined,
    sort,
    page: params.page,
    limit: params.limit,
    depth: 1,
    user,
    overrideAccess: false,
  })

  const ids = result.docs.map((doc) => doc.id)
  const [mainDocs, jobs] = await Promise.all([
    ids.length
      ? payload.find({
          collection,
          where: { id: { in: ids } },
          pagination: false,
          depth: 0,
          select: { _status: true, archived: true, publishedAt: true } as never,
          user,
          overrideAccess: false,
        })
      : Promise.resolve({ docs: [] as MainState[] }),
    findScheduledJobs(ctx, collection, ids),
  ])
  const mainById = new Map((mainDocs.docs as MainState[]).map((doc) => [doc.id, doc]))

  const rows = result.docs.map((doc): DocumentRow => {
    const main = mainById.get(doc.id) ?? doc
    const base = {
      id: doc.id,
      title: doc.title || 'Untitled',
      slug: doc.slug,
      status: deriveStatus(main, doc._status, firstPublish(jobs.get(String(doc.id)))),
      publishedAt: main.publishedAt ?? null,
      updatedAt: doc.updatedAt,
    }
    if (collection === 'posts') {
      const post = doc as Post
      return {
        ...base,
        featured: Boolean(post.featured),
        author: relationName(post.author),
        categories: (post.categories ?? []).map(relationName).filter((c): c is { id: number; name: string } => !!c),
        image: toMediaSummary(post.featuredImage),
      }
    }
    return { ...base, image: toMediaSummary((doc as Page).heroImage) }
  })

  return { rows, total: result.totalDocs, page: result.page ?? 1, totalPages: result.totalPages }
}

export interface DocumentForEdit<V> {
  id: number
  values: V
  status: DocumentStatus
  /** Slug currently live (main table), to warn when a published slug changes. */
  publishedSlug: string | null
  schedules: ScheduledJob[]
  updatedAt: string
  readingTime: number | null
  media: MediaSummary[]
}

function idOf(value: unknown): number | null {
  if (typeof value === 'number') return value
  if (value && typeof value === 'object' && 'id' in value && typeof (value as { id: unknown }).id === 'number') {
    return (value as { id: number }).id
  }
  return null
}

/** Media objects referenced by the form, so pickers can show previews without extra requests. */
function collectMedia(values: unknown[]): MediaSummary[] {
  const map = new Map<number, MediaSummary>()
  for (const value of values) {
    const summary = toMediaSummary(value)
    if (summary) map.set(summary.id, summary)
  }
  return [...map.values()]
}

export function postToFormValues(doc: Post): PostFormValues {
  return {
    title: doc.title ?? '',
    slug: doc.slug ?? '',
    excerpt: doc.excerpt ?? '',
    content: richTextForEditor(doc.content as PostFormValues['content']) ?? null,
    featuredImage: idOf(doc.featuredImage),
    author: idOf(doc.author),
    categories: (doc.categories ?? []).map(idOf).filter((id): id is number => id !== null),
    tags: (doc.tags ?? []).map(idOf).filter((id): id is number => id !== null),
    featured: Boolean(doc.featured),
    publishedAt: doc.publishedAt ?? null,
    seo: {
      title: doc.seo?.title ?? '',
      description: doc.seo?.description ?? '',
      image: idOf(doc.seo?.image),
      canonicalUrl: doc.seo?.canonicalUrl ?? '',
    },
  }
}

export function pageToFormValues(doc: Page): PageFormValues {
  return {
    title: doc.title ?? '',
    slug: doc.slug ?? '',
    summary: doc.summary ?? '',
    heroImage: idOf(doc.heroImage),
    content: richTextForEditor(doc.content as PageFormValues['content']) ?? null,
    publishedAt: doc.publishedAt ?? null,
    seo: {
      title: doc.seo?.title ?? '',
      description: doc.seo?.description ?? '',
      image: idOf(doc.seo?.image),
      canonicalUrl: doc.seo?.canonicalUrl ?? '',
    },
  }
}

export async function getDocumentForEdit(
  ctx: AdminContext,
  collection: 'posts',
  id: number,
): Promise<DocumentForEdit<PostFormValues> | null>
export async function getDocumentForEdit(
  ctx: AdminContext,
  collection: 'pages',
  id: number,
): Promise<DocumentForEdit<PageFormValues> | null>
export async function getDocumentForEdit(
  ctx: AdminContext,
  collection: DocumentCollection,
  id: number,
): Promise<DocumentForEdit<PostFormValues | PageFormValues> | null> {
  const { payload, user } = ctx
  const [latest, main, jobs] = await Promise.all([
    payload
      .findByID({ collection, id, draft: true, depth: 2, user, overrideAccess: false, disableErrors: true })
      .catch(() => null),
    payload
      .findByID({
        collection,
        id,
        depth: 0,
        select: { _status: true, archived: true, publishedAt: true, slug: true } as never,
        user,
        overrideAccess: false,
        disableErrors: true,
      })
      .catch(() => null),
    findScheduledJobs(ctx, collection, [id]),
  ])
  if (!latest || !main) return null
  const schedules = jobs.get(String(id)) ?? []
  const mainState = main as MainState & { slug?: string }
  const isPost = collection === 'posts'
  const values = isPost ? postToFormValues(latest as Post) : pageToFormValues(latest as Page)
  const doc = latest as Post & Page
  return {
    id,
    values,
    status: deriveStatus(mainState, latest._status, firstPublish(schedules)),
    publishedSlug: mainState._status === 'published' ? (mainState.slug ?? null) : null,
    schedules,
    updatedAt: latest.updatedAt,
    readingTime: isPost ? ((latest as Post).readingTime ?? null) : null,
    media: collectMedia([doc.featuredImage, doc.heroImage, doc.seo?.image, ...collectRichTextUploads(doc.content)]),
  }
}

/** Populated upload nodes inside rich text (depth ≥ 1), for editor previews. */
function collectRichTextUploads(content: unknown): unknown[] {
  const found: unknown[] = []
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return
    const n = node as { type?: string; value?: unknown; children?: unknown[]; root?: unknown }
    if (n.type === 'upload') found.push(n.value)
    if (Array.isArray(n.children)) n.children.forEach(walk)
    if (n.root) walk(n.root)
  }
  walk(content)
  return found
}

async function assertSlugAvailable(
  ctx: AdminContext,
  collection: DocumentCollection,
  slug: string,
  id: number | undefined,
) {
  const and: Where[] = [{ slug: { equals: slug } }]
  if (id) and.push({ id: { not_equals: id } })
  // Both published slugs (main table) and slugs of other documents' latest drafts.
  const [main, drafts] = await Promise.all([
    ctx.payload.count({ collection, where: { and }, user: ctx.user, overrideAccess: false }),
    ctx.payload.find({
      collection,
      draft: true,
      where: { and },
      limit: 1,
      depth: 0,
      select: { slug: true } as never,
      user: ctx.user,
      overrideAccess: false,
    }),
  ])
  if (main.totalDocs > 0 || drafts.totalDocs > 0) {
    throw new UserFacingError('That slug is already used by another document.', {
      slug: 'Already in use. Choose a different slug.',
    })
  }
}

function resolveSlug(slug: string, title: string): string {
  const resolved = slugify(slug || title)
  if (!resolved) {
    throw new UserFacingError('Could not generate a slug from the title.', {
      slug: 'Enter a slug using letters or numbers.',
    })
  }
  return resolved
}

const blankToNull = (value: string) => (value === '' ? null : value)

function toPayloadData(collection: DocumentCollection, values: PostFormValues | PageFormValues, slug: string) {
  const seo = {
    title: blankToNull(values.seo.title),
    description: blankToNull(values.seo.description),
    image: values.seo.image,
    canonicalUrl: blankToNull(values.seo.canonicalUrl),
  }
  const content = normalizeRichTextForSave(values.content)
  if (collection === 'posts') {
    const v = values as PostFormValues
    return {
      title: v.title,
      generateSlug: false,
      slug,
      excerpt: blankToNull(v.excerpt),
      content,
      featuredImage: v.featuredImage,
      author: v.author,
      categories: v.categories,
      tags: v.tags,
      featured: v.featured,
      publishedAt: v.publishedAt,
      seo,
    }
  }
  const v = values as PageFormValues
  return {
    title: v.title,
    generateSlug: false,
    slug,
    summary: blankToNull(v.summary),
    heroImage: v.heroImage,
    content,
    publishedAt: v.publishedAt,
    seo,
  }
}

export type SaveIntent = 'draft' | 'publish'

/** Create or update a post/page as a draft, or publish it. Returns the document ID. */
export async function saveDocument(
  ctx: AdminContext,
  collection: DocumentCollection,
  input: { id?: number; values: unknown; intent: SaveIntent },
): Promise<{ id: number }> {
  const schema = collection === 'posts' ? postFormSchema : pageFormSchema
  const values = schema.parse(input.values)
  const slug = resolveSlug(values.slug, values.title)
  await assertSlugAvailable(ctx, collection, slug, input.id)

  const isPublish = input.intent === 'publish'
  const data = {
    ...toPayloadData(collection, values, slug),
    _status: isPublish ? ('published' as const) : ('draft' as const),
    // Publishing makes a document public again; archived content is unarchived explicitly.
    ...(isPublish ? { archived: false } : {}),
  }
  const common = { depth: 0, user: ctx.user, overrideAccess: false, draft: !isPublish } as const

  if (input.id) {
    const doc = await ctx.payload.update({ collection, id: input.id, data: data as never, ...common })
    return { id: doc.id }
  }
  const doc = await ctx.payload.create({ collection, data: data as never, ...common })
  return { id: doc.id }
}

async function updateMainState(
  ctx: AdminContext,
  collection: DocumentCollection,
  id: number,
  data: { _status?: 'draft' | 'published'; archived?: boolean },
) {
  await ctx.payload.update({ collection, id, data: data as never, depth: 0, user: ctx.user, overrideAccess: false })
}

/** Take a published document offline; it keeps its content as a draft. */
export async function unpublishDocument(ctx: AdminContext, collection: DocumentCollection, id: number) {
  await updateMainState(ctx, collection, id, { _status: 'draft' })
}

/** Hide from the Content API without deleting. Unarchiving returns it to drafts. */
export async function setArchived(ctx: AdminContext, collection: DocumentCollection, id: number, archived: boolean) {
  await updateMainState(ctx, collection, id, archived ? { archived: true } : { archived: false, _status: 'draft' })
}

export async function deleteDocuments(ctx: AdminContext, collection: DocumentCollection, ids: number[]) {
  if (ids.length === 0) return { deleted: 0 }
  const result = await ctx.payload.delete({
    collection,
    where: { id: { in: ids } },
    user: ctx.user,
    overrideAccess: false,
  })
  if (result.errors.length) {
    throw new UserFacingError(`Could not delete ${result.errors.length} of ${ids.length} documents.`)
  }
  return { deleted: result.docs.length }
}

/** Queue a publish/unpublish at a future time (runs via Payload's job runner). */
export async function scheduleDocument(
  ctx: AdminContext,
  collection: DocumentCollection,
  id: number,
  type: 'publish' | 'unpublish',
  at: Date,
) {
  if (Number.isNaN(at.getTime()) || at.getTime() <= Date.now() + 30_000) {
    throw new UserFacingError('Choose a time at least a minute in the future.', { at: 'Must be in the future' })
  }
  // Ensures the document exists and the user may update it.
  await ctx.payload.findByID({ collection, id, depth: 0, user: ctx.user, overrideAccess: false })
  const existing = (await findScheduledJobs(ctx, collection, [id])).get(String(id)) ?? []
  if (existing.some((job) => job.type === type && new Date(job.waitUntil).getTime() === at.getTime())) {
    throw new UserFacingError('That change is already scheduled for this time.')
  }
  // Same input shape Payload's own admin queues: the document ID is stored as a string.
  await ctx.payload.jobs.queue({
    task: 'schedulePublish',
    input: {
      type,
      doc: { relationTo: collection, value: String(id) },
      user: { relationTo: 'users', value: ctx.user.id },
    } as never,
    waitUntil: at,
  })
}

export async function cancelScheduledJob(ctx: AdminContext, collection: DocumentCollection, jobId: number | string) {
  const { docs } = await ctx.payload.find({
    collection: 'payload-jobs',
    where: {
      and: [
        { id: { equals: jobId } },
        { taskSlug: { equals: 'schedulePublish' } },
        { 'input.doc.relationTo': { equals: collection } },
        { completedAt: { exists: false } },
      ],
    },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  if (!docs[0]) throw new UserFacingError('That scheduled change no longer exists.')
  await ctx.payload.delete({ collection: 'payload-jobs', id: docs[0].id, overrideAccess: true })
}

export interface VersionSummary {
  id: string
  title: string
  status: 'draft' | 'published'
  updatedAt: string
  latest: boolean
  autosave: boolean
}

export async function listVersions(ctx: AdminContext, collection: DocumentCollection, id: number) {
  const result = await ctx.payload.findVersions({
    collection,
    where: { parent: { equals: id } },
    sort: '-updatedAt',
    limit: 50,
    depth: 0,
    user: ctx.user,
    overrideAccess: false,
  })
  return result.docs.map(
    (doc): VersionSummary => ({
      id: String(doc.id),
      title: (doc.version as { title?: string }).title || 'Untitled',
      status: (doc.version as { _status?: string })._status === 'published' ? 'published' : 'draft',
      updatedAt: doc.updatedAt,
      latest: Boolean((doc as { latest?: boolean }).latest),
      autosave: Boolean((doc as { autosave?: boolean }).autosave),
    }),
  )
}

/** Restore an earlier version as the current draft (publishing stays an explicit step). */
export async function restoreVersion(
  ctx: AdminContext,
  collection: DocumentCollection,
  docId: number,
  versionId: string,
) {
  const version = await ctx.payload.findVersionByID({
    collection,
    id: versionId,
    depth: 0,
    user: ctx.user,
    overrideAccess: false,
  })
  if (String((version as { parent?: unknown }).parent) !== String(docId)) {
    throw new UserFacingError('That version belongs to a different document.')
  }
  await ctx.payload.restoreVersion({
    collection,
    id: versionId,
    draft: true,
    depth: 0,
    user: ctx.user,
    overrideAccess: false,
  } as never)
}

export type { Media }
