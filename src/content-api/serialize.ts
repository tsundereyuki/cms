import { convertLexicalToHTML } from '@payloadcms/richtext-lexical/html'

import type { Author, Category, Media, Page, Post, Tag } from '@/payload-types'
import { derivePublicStatus, type PublicStatus } from '@/fields/publishing'
import { isLexicalRoot, type LexicalNode } from '@/lib/richtext'

import type { PostField } from './query'

/*
 * Serializers are explicit whitelists: only the fields listed here are ever sent
 * to API consumers. Internal fields (searchText, generateSlug, _status, archived,
 * version metadata, admin users) can never leak through a new collection field.
 */

export type SerializeContext = {
  /** Absolute base URL of the CMS, used to absolutize media URLs. */
  baseUrl: string
  format: 'json' | 'html' | 'both'
}

// ------------------------------------------------------------------ helpers

function isObject<T>(value: unknown): value is T {
  return typeof value === 'object' && value !== null
}

function absoluteUrl(url: string | null | undefined, baseUrl: string): string | null {
  if (!url) return null
  try {
    return new URL(url, baseUrl).toString()
  } catch {
    return null
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// -------------------------------------------------------------------- media

export type ApiMediaSize = {
  url: string | null
  width: number | null
  height: number | null
  mimeType: string | null
  filesize: number | null
  filename: string | null
}

export type ApiMedia = {
  id: number
  url: string | null
  alt: string
  caption: string | null
  credit: string | null
  filename: string | null
  mimeType: string | null
  filesize: number | null
  width: number | null
  height: number | null
  focalX: number | null
  focalY: number | null
  sizes: Record<string, ApiMediaSize>
  updatedAt: string
}

export function serializeMedia(value: unknown, ctx: Pick<SerializeContext, 'baseUrl'>): ApiMedia | null {
  if (!isObject<Media>(value) || typeof value.id !== 'number') return null
  const sizes: Record<string, ApiMediaSize> = {}
  for (const [name, size] of Object.entries(value.sizes ?? {})) {
    if (!size?.filename) continue
    sizes[name] = {
      url: absoluteUrl(size.url, ctx.baseUrl),
      width: size.width ?? null,
      height: size.height ?? null,
      mimeType: size.mimeType ?? null,
      filesize: size.filesize ?? null,
      filename: size.filename ?? null,
    }
  }
  return {
    id: value.id,
    url: absoluteUrl(value.url, ctx.baseUrl),
    alt: value.alt,
    caption: value.caption ?? null,
    credit: value.credit ?? null,
    filename: value.filename ?? null,
    mimeType: value.mimeType ?? null,
    filesize: value.filesize ?? null,
    width: value.width ?? null,
    height: value.height ?? null,
    focalX: value.focalX ?? null,
    focalY: value.focalY ?? null,
    sizes,
    updatedAt: value.updatedAt,
  }
}

// --------------------------------------------------------------- taxonomies

export type ApiCategory = { id: number; name: string; slug: string; description: string | null }
export type ApiTag = { id: number; name: string; slug: string }
export type ApiAuthor = {
  id: number
  name: string
  slug: string
  bio: string | null
  website: string | null
  avatar: ApiMedia | null
}

export function serializeCategory(value: unknown): ApiCategory | null {
  if (!isObject<Category>(value) || typeof value.id !== 'number') return null
  return { id: value.id, name: value.name, slug: value.slug, description: value.description ?? null }
}

export function serializeTag(value: unknown): ApiTag | null {
  if (!isObject<Tag>(value) || typeof value.id !== 'number') return null
  return { id: value.id, name: value.name, slug: value.slug }
}

export function serializeAuthor(value: unknown, ctx: Pick<SerializeContext, 'baseUrl'>): ApiAuthor | null {
  if (!isObject<Author>(value) || typeof value.id !== 'number') return null
  return {
    id: value.id,
    name: value.name,
    slug: value.slug,
    bio: value.bio ?? null,
    website: value.website ?? null,
    avatar: serializeMedia(value.avatar, ctx),
  }
}

function compact<T>(values: (T | null)[]): T[] {
  return values.filter((v): v is T => v !== null)
}

// --------------------------------------------------------------- rich text

const INTERNAL_LINK_PATHS: Record<string, (slug: string) => string> = {
  posts: (slug) => `/posts/${encodeURIComponent(slug)}`,
  pages: (slug) => `/${encodeURIComponent(slug)}`,
}

/**
 * Rewrite populated relationships inside Lexical JSON so that only public data
 * is exposed: uploads become ApiMedia, internal links keep only the target's
 * slug — and only if the target itself is published.
 */
export function sanitizeRichText(value: unknown, ctx: Pick<SerializeContext, 'baseUrl'>): unknown {
  if (!isLexicalRoot(value)) return null
  const nowIso = new Date().toISOString()

  const visit = (node: LexicalNode): LexicalNode => {
    const next: LexicalNode = { ...node }

    if (node.type === 'upload') {
      next.value = serializeMedia(node.value, ctx) ?? null
    }

    if ((node.type === 'link' || node.type === 'autolink') && isObject<Record<string, unknown>>(node.fields)) {
      const fields = { ...node.fields }
      if (fields.linkType === 'internal' && isObject<{ relationTo: string; value: unknown }>(fields.doc)) {
        const target = fields.doc.value
        const isPublic =
          isObject<{ slug?: string; _status?: string; archived?: boolean; publishedAt?: string | null }>(target) &&
          derivePublicStatus(target) === 'published' &&
          (!target.publishedAt || target.publishedAt <= nowIso) &&
          typeof target.slug === 'string'
        fields.doc = {
          relationTo: fields.doc.relationTo,
          value: isPublic ? { slug: (target as { slug: string }).slug } : null,
        }
      }
      next.fields = fields
    }

    if (Array.isArray(node.children)) next.children = node.children.map(visit)
    return next
  }

  return { ...value, root: visit(value.root) }
}

/** Render sanitized Lexical JSON to HTML (text and URLs are escaped by the converters). */
function codeBlockToHtml({ node }: { node: unknown }): string {
  const f = (node as { fields?: { code?: string; language?: string } }).fields ?? {}
  const language = (f.language ?? '').replace(/[^a-z0-9+#-]/gi, '')
  const cls = language ? ` class="language-${language}"` : ''
  return `<pre><code${cls}>${escapeHtml(f.code ?? '')}</code></pre>`
}

export function richTextToHtml(sanitized: unknown): string | null {
  if (!isLexicalRoot(sanitized)) return null
  return convertLexicalToHTML({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    data: sanitized as any,
    disableContainer: true,
    converters: ({ defaultConverters }) => ({
      ...defaultConverters,
      link: ({ node, nodesToHTML }) => {
        const fields = (node as unknown as LexicalNode).fields as
          | { linkType?: string; url?: string; newTab?: boolean; doc?: { relationTo: string; value: { slug: string } | null } }
          | undefined
        const children = nodesToHTML({ nodes: (node as unknown as { children: never[] }).children }).join('')
        let href: string | null = null
        if (fields?.linkType === 'internal') {
          const slug = fields.doc?.value?.slug
          const toPath = fields.doc ? INTERNAL_LINK_PATHS[fields.doc.relationTo] : undefined
          href = slug && toPath ? toPath(slug) : null
        } else if (typeof fields?.url === 'string') {
          href = fields.url
        }
        if (!href) return children
        const target = fields?.newTab ? ' target="_blank" rel="noopener noreferrer"' : ''
        return `<a href="${escapeHtml(href)}"${target}>${children}</a>`
      },
      blocks: {
        ...defaultConverters.blocks,
        // Payload's premade CodeBlock uses the block slug "Code"; converters are keyed by blockType.
        Code: codeBlockToHtml,
        code: codeBlockToHtml,
      },
    }),
  })
}

function serializeContent(value: unknown, ctx: SerializeContext) {
  const sanitized = sanitizeRichText(value, ctx)
  return {
    content: ctx.format === 'html' ? undefined : sanitized,
    contentHtml: ctx.format === 'json' ? undefined : richTextToHtml(sanitized),
  }
}

// -------------------------------------------------------------------- posts

export type ApiSeo = {
  title: string | null
  description: string | null
  image: ApiMedia | null
  canonicalUrl: string | null
}

function serializeSeo(seo: Post['seo'], ctx: Pick<SerializeContext, 'baseUrl'>): ApiSeo {
  return {
    title: seo?.title ?? null,
    description: seo?.description ?? null,
    image: serializeMedia(seo?.image, ctx),
    canonicalUrl: seo?.canonicalUrl ?? null,
  }
}

export type ApiPost = {
  id: number
  slug: string
  title?: string
  excerpt?: string | null
  content?: unknown
  contentHtml?: string | null
  status?: PublicStatus
  publishedAt?: string | null
  createdAt?: string
  updatedAt?: string
  readingTime?: number
  featured?: boolean
  featuredImage?: ApiMedia | null
  author?: ApiAuthor | null
  categories?: ApiCategory[]
  tags?: ApiTag[]
  seo?: ApiSeo
}

/** Default fields for list responses (body content is opt-in via ?fields=). */
export const POST_SUMMARY_FIELDS: PostField[] = [
  'title',
  'excerpt',
  'status',
  'publishedAt',
  'updatedAt',
  'readingTime',
  'featured',
  'featuredImage',
  'author',
  'categories',
  'tags',
  'seo',
]

export const POST_DETAIL_FIELDS: PostField[] = [...POST_SUMMARY_FIELDS, 'createdAt', 'content', 'contentHtml']

export function serializePost(doc: Post, ctx: SerializeContext, fields: readonly PostField[]): ApiPost {
  const want = new Set(fields)
  const out: ApiPost = { id: doc.id, slug: doc.slug }

  if (want.has('title')) out.title = doc.title
  if (want.has('excerpt')) out.excerpt = doc.excerpt ?? null
  if (want.has('status')) out.status = derivePublicStatus(doc)
  if (want.has('publishedAt')) out.publishedAt = doc.publishedAt ?? null
  if (want.has('createdAt')) out.createdAt = doc.createdAt
  if (want.has('updatedAt')) out.updatedAt = doc.updatedAt
  if (want.has('readingTime')) out.readingTime = doc.readingTime ?? 0
  if (want.has('featured')) out.featured = Boolean(doc.featured)
  if (want.has('featuredImage')) out.featuredImage = serializeMedia(doc.featuredImage, ctx)
  if (want.has('author')) out.author = serializeAuthor(doc.author, ctx)
  if (want.has('categories')) out.categories = compact((doc.categories ?? []).map(serializeCategory))
  if (want.has('tags')) out.tags = compact((doc.tags ?? []).map(serializeTag))
  if (want.has('seo')) out.seo = serializeSeo(doc.seo, ctx)

  if (want.has('content') || want.has('contentHtml')) {
    // `fields` and `format` combine: ?fields=content&format=html returns only HTML.
    const format: SerializeContext['format'] =
      want.has('content') && want.has('contentHtml') ? 'both' : want.has('contentHtml') ? 'html' : ctx.format
    const { content, contentHtml } = serializeContent(doc.content, { ...ctx, format })
    if (content !== undefined) out.content = content
    if (contentHtml !== undefined) out.contentHtml = contentHtml
  }
  return out
}

// -------------------------------------------------------------------- pages

export type ApiPageSummary = {
  id: number
  slug: string
  title: string
  summary: string | null
  publishedAt: string | null
  updatedAt: string
}

export type ApiPage = ApiPageSummary & {
  status: PublicStatus
  createdAt: string
  heroImage: ApiMedia | null
  content?: unknown
  contentHtml?: string | null
  seo: ApiSeo
}

export function serializePageSummary(doc: Page): ApiPageSummary {
  return {
    id: doc.id,
    slug: doc.slug,
    title: doc.title,
    summary: doc.summary ?? null,
    publishedAt: doc.publishedAt ?? null,
    updatedAt: doc.updatedAt,
  }
}

export function serializePage(doc: Page, ctx: SerializeContext): ApiPage {
  const { content, contentHtml } = serializeContent(doc.content, ctx)
  return {
    ...serializePageSummary(doc),
    status: derivePublicStatus(doc),
    createdAt: doc.createdAt,
    heroImage: serializeMedia(doc.heroImage, ctx),
    ...(content !== undefined ? { content } : {}),
    ...(contentHtml !== undefined ? { contentHtml } : {}),
    seo: serializeSeo(doc.seo, ctx),
  }
}
