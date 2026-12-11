import type { Payload, Where } from 'payload'

import type { Page, Post } from '@/payload-types'

import { authenticateApiKey, type ApiKeyScope } from './auth'
import { ApiError, errorResponse, jsonResponse, type Pagination } from './http'
import {
  emptyQuery,
  featuredPostsQuery,
  idSchema,
  pageDetailQuery,
  pageListQuery,
  parsePathParam,
  parseQuery,
  postDetailQuery,
  postListQuery,
  slugSchema,
  taxonomyListQuery,
  type PostListQuery,
} from './query'
import { FixedWindowRateLimiter, getClientKey } from './rate-limit'
import {
  POST_DETAIL_FIELDS,
  POST_SUMMARY_FIELDS,
  serializeCategory,
  serializeMedia,
  serializePage,
  serializePageSummary,
  serializePost,
  serializeTag,
  type SerializeContext,
} from './serialize'

export type ContentApiConfig = {
  baseUrl: string
  readSecrets: readonly string[]
  previewSecrets: readonly string[]
  rateLimitPerMinute: number
  authFailuresPerMinute: number
  cacheMaxAge: number
}

type Ctx = {
  payload: Payload
  request: Request
  url: URL
  scope: ApiKeyScope
  config: ContentApiConfig
}

type Handler = (ctx: Ctx, params: string[]) => Promise<Response>

/** Relationship/upload population depth: post → author → avatar. */
const DEPTH = 2

// ------------------------------------------------------------ query builders

/**
 * The publication rule, applied server-side to every public query. It is never
 * derived from client input: there is no parameter that can widen it.
 */
export function publishedWhere(now = new Date()): Where {
  return {
    and: [
      { _status: { equals: 'published' } },
      { archived: { not_equals: true } },
      { publishedAt: { less_than_equal: now.toISOString() } },
    ],
  }
}

function postListWhere(query: Omit<PostListQuery, 'featured'> & { featured?: boolean }): Where {
  const and: Where[] = [publishedWhere()]
  if (query.category) and.push({ 'categories.slug': { equals: query.category } })
  if (query.tag) and.push({ 'tags.slug': { equals: query.tag } })
  if (query.featured !== undefined) and.push({ featured: { equals: query.featured } })
  if (query.q) {
    and.push({
      or: [{ title: { like: query.q } }, { excerpt: { like: query.q } }, { searchText: { like: query.q } }],
    })
  }
  return { and }
}

function toPagination(result: {
  page?: number
  limit: number
  totalDocs: number
  totalPages: number
  hasNextPage: boolean
  hasPrevPage: boolean
}): Pagination {
  return {
    page: result.page ?? 1,
    limit: result.limit,
    totalDocs: result.totalDocs,
    totalPages: result.totalPages,
    hasNextPage: result.hasNextPage,
    hasPrevPage: result.hasPrevPage,
  }
}

function serializeCtx(ctx: Ctx, format: SerializeContext['format']): SerializeContext {
  return { baseUrl: ctx.config.baseUrl, format }
}

function requirePreviewScope(ctx: Ctx, preview: boolean | undefined): boolean {
  if (!preview) return false
  if (ctx.scope !== 'preview') {
    throw new ApiError(403, 'FORBIDDEN', 'Draft preview requires a preview API key')
  }
  return true
}

function respond(ctx: Ctx, body: { data: unknown; pagination?: Pagination }, cacheable = true) {
  return jsonResponse(ctx.request, body, { maxAge: ctx.config.cacheMaxAge, cacheable })
}

// ----------------------------------------------------------------- handlers

const listPosts =
  (featuredOnly: boolean): Handler =>
  async (ctx) => {
    const query = featuredOnly
      ? { ...parseQuery(featuredPostsQuery, ctx.url.searchParams), featured: true }
      : parseQuery(postListQuery, ctx.url.searchParams)

    const result = await ctx.payload.find({
      collection: 'posts',
      where: postListWhere(query),
      page: query.page,
      limit: query.limit,
      sort: query.sort,
      depth: DEPTH,
      draft: false,
      overrideAccess: true,
    })
    const fields = query.fields ?? POST_SUMMARY_FIELDS
    return respond(ctx, {
      data: result.docs.map((doc) => serializePost(doc as Post, serializeCtx(ctx, query.format), fields)),
      pagination: toPagination(result),
    })
  }

const getPost: Handler = async (ctx, [rawSlug]) => {
  const slug = parsePathParam(slugSchema, rawSlug, 'slug')
  const query = parseQuery(postDetailQuery, ctx.url.searchParams)
  const preview = requirePreviewScope(ctx, query.preview)

  const result = await ctx.payload.find({
    collection: 'posts',
    where: preview ? { slug: { equals: slug } } : { and: [{ slug: { equals: slug } }, publishedWhere()] },
    limit: 1,
    pagination: false,
    depth: DEPTH,
    draft: preview,
    overrideAccess: true,
  })
  const doc = result.docs[0] as Post | undefined
  if (!doc) throw new ApiError(404, 'NOT_FOUND', 'Post not found')

  return respond(
    ctx,
    { data: serializePost(doc, serializeCtx(ctx, query.format), query.fields ?? POST_DETAIL_FIELDS) },
    !preview,
  )
}

const listPages: Handler = async (ctx) => {
  const query = parseQuery(pageListQuery, ctx.url.searchParams)
  const result = await ctx.payload.find({
    collection: 'pages',
    where: publishedWhere(),
    page: query.page,
    limit: query.limit,
    sort: query.sort,
    depth: 0,
    draft: false,
    overrideAccess: true,
    select: { title: true, slug: true, summary: true, publishedAt: true, updatedAt: true },
  })
  return respond(ctx, {
    data: result.docs.map((doc) => serializePageSummary(doc as Page)),
    pagination: toPagination(result),
  })
}

const getPage: Handler = async (ctx, [rawSlug]) => {
  const slug = parsePathParam(slugSchema, rawSlug, 'slug')
  const query = parseQuery(pageDetailQuery, ctx.url.searchParams)
  const preview = requirePreviewScope(ctx, query.preview)

  const result = await ctx.payload.find({
    collection: 'pages',
    where: preview ? { slug: { equals: slug } } : { and: [{ slug: { equals: slug } }, publishedWhere()] },
    limit: 1,
    pagination: false,
    depth: DEPTH,
    draft: preview,
    overrideAccess: true,
  })
  const doc = result.docs[0] as Page | undefined
  if (!doc) throw new ApiError(404, 'NOT_FOUND', 'Page not found')
  return respond(ctx, { data: serializePage(doc, serializeCtx(ctx, query.format)) }, !preview)
}

const listTaxonomy =
  (collection: 'categories' | 'tags'): Handler =>
  async (ctx) => {
    const query = parseQuery(taxonomyListQuery, ctx.url.searchParams)
    const result = await ctx.payload.find({
      collection,
      page: query.page,
      limit: query.limit,
      sort: query.sort,
      depth: 0,
      overrideAccess: true,
      select: collection === 'categories' ? { name: true, slug: true, description: true } : { name: true, slug: true },
    })
    const serialize = collection === 'categories' ? serializeCategory : serializeTag
    return respond(ctx, { data: result.docs.map(serialize), pagination: toPagination(result) })
  }

const getTaxonomy =
  (collection: 'categories' | 'tags', label: string): Handler =>
  async (ctx, [rawSlug]) => {
    const slug = parsePathParam(slugSchema, rawSlug, 'slug')
    parseQuery(emptyQuery, ctx.url.searchParams)
    const result = await ctx.payload.find({
      collection,
      where: { slug: { equals: slug } },
      limit: 1,
      pagination: false,
      depth: 0,
      overrideAccess: true,
      select: collection === 'categories' ? { name: true, slug: true, description: true } : { name: true, slug: true },
    })
    const doc = result.docs[0]
    if (!doc) throw new ApiError(404, 'NOT_FOUND', `${label} not found`)
    const data = collection === 'categories' ? serializeCategory(doc) : serializeTag(doc)
    return respond(ctx, { data })
  }

const getMedia: Handler = async (ctx, [rawId]) => {
  const id = parsePathParam(idSchema, rawId, 'media id')
  parseQuery(emptyQuery, ctx.url.searchParams)
  const result = await ctx.payload.find({
    collection: 'media',
    where: { id: { equals: id } },
    limit: 1,
    pagination: false,
    depth: 0,
    overrideAccess: true,
  })
  const data = serializeMedia(result.docs[0], { baseUrl: ctx.config.baseUrl })
  if (!data) throw new ApiError(404, 'NOT_FOUND', 'Media not found')
  return respond(ctx, { data })
}

// ------------------------------------------------------------------- routes

type Route = { pattern: string[]; handler: Handler }

/** `:param` segments capture one path segment. Order matters (literal before param). */
const ROUTES: Route[] = [
  { pattern: ['posts'], handler: listPosts(false) },
  { pattern: ['posts', 'featured'], handler: listPosts(true) },
  { pattern: ['posts', ':slug'], handler: getPost },
  { pattern: ['pages'], handler: listPages },
  { pattern: ['pages', ':slug'], handler: getPage },
  { pattern: ['categories'], handler: listTaxonomy('categories') },
  { pattern: ['categories', ':slug'], handler: getTaxonomy('categories', 'Category') },
  { pattern: ['tags'], handler: listTaxonomy('tags') },
  { pattern: ['tags', ':slug'], handler: getTaxonomy('tags', 'Tag') },
  { pattern: ['media', ':id'], handler: getMedia },
]

function matchRoute(segments: string[]): { handler: Handler; params: string[] } | null {
  for (const route of ROUTES) {
    if (route.pattern.length !== segments.length) continue
    const params: string[] = []
    const ok = route.pattern.every((part, i) => {
      if (part.startsWith(':')) {
        params.push(segments[i])
        return true
      }
      return part === segments[i]
    })
    if (ok) return { handler: route.handler, params }
  }
  return null
}

// ------------------------------------------------------------------- entry

export type ContentApiLogger = {
  info: (obj: Record<string, unknown>) => void
  error: (obj: Record<string, unknown>) => void
}

/**
 * Creates the Content API request handler. Stateless apart from the rate
 * limiters, so tests can create isolated instances.
 */
export function createContentApi(deps: {
  getPayload: () => Promise<Payload>
  getConfig: () => ContentApiConfig
  logger?: ContentApiLogger
}) {
  let requestLimiter: FixedWindowRateLimiter | undefined
  let failureLimiter: FixedWindowRateLimiter | undefined

  return async function handle(request: Request, segments: string[]): Promise<Response> {
    const started = performance.now()
    const url = new URL(request.url)
    const client = getClientKey(request.headers)
    let response: Response
    let scope: ApiKeyScope | null = null

    try {
      const config = deps.getConfig()
      requestLimiter ??= new FixedWindowRateLimiter(config.rateLimitPerMinute)
      failureLimiter ??= new FixedWindowRateLimiter(config.authFailuresPerMinute)

      // 1. Clients with too many recent auth failures are locked out briefly,
      //    before the key is even evaluated (slows down brute forcing).
      const failures = failureLimiter.peek(client)
      if (!failures.allowed) {
        throw new ApiError(429, 'RATE_LIMITED', 'Too many failed authentication attempts', undefined, {
          'Retry-After': String(failures.resetSeconds),
        })
      }

      // 2. Authenticate. Every route, including unknown ones, requires a valid key.
      scope = authenticateApiKey(request.headers.get('authorization'), {
        read: config.readSecrets,
        preview: config.previewSecrets,
      })
      if (!scope) {
        failureLimiter.hit(client)
        throw new ApiError(401, 'UNAUTHORIZED', 'Missing or invalid API key', undefined, {
          'WWW-Authenticate': 'Bearer realm="content-api"',
        })
      }

      // 3. General rate limit for authenticated clients.
      const limit = requestLimiter.hit(client)
      if (!limit.allowed) {
        throw new ApiError(429, 'RATE_LIMITED', 'Rate limit exceeded', undefined, {
          'Retry-After': String(limit.resetSeconds),
        })
      }

      // 4. The Content API is read-only.
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        throw new ApiError(405, 'METHOD_NOT_ALLOWED', 'The Content API is read-only', undefined, {
          Allow: 'GET, HEAD',
        })
      }

      const match = matchRoute(segments)
      if (!match) throw new ApiError(404, 'NOT_FOUND', 'Unknown endpoint')

      const payload = await deps.getPayload()
      response = await match.handler({ payload, request, url, scope, config }, match.params)
      response.headers.set('X-RateLimit-Limit', String(limit.limit))
      response.headers.set('X-RateLimit-Remaining', String(limit.remaining))
    } catch (error) {
      if (error instanceof ApiError) {
        response = errorResponse(error)
      } else {
        // Log server-side with the error; return a generic message to the client.
        deps.logger?.error({
          msg: 'Content API request failed',
          err: error instanceof Error ? { name: error.name, message: error.message, stack: error.stack } : String(error),
          path: url.pathname,
        })
        response = errorResponse(new ApiError(500, 'INTERNAL_ERROR', 'An unexpected error occurred'))
      }
    }

    // Request log: never includes headers, tokens or query values that could hold secrets.
    deps.logger?.info({
      msg: 'content-api',
      method: request.method,
      path: url.pathname,
      status: response.status,
      durationMs: Math.round(performance.now() - started),
      scope: scope ?? 'none',
      client,
    })
    return response
  }
}
