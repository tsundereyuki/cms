import { z } from 'zod'

import { SLUG_MAX_LENGTH, validateSlug } from '@/lib/slug'

/*
 * Form schemas shared by the admin UI (client-side validation) and the server
 * actions (authoritative validation). Payload re-validates on write as well.
 */

export const idSchema = z.number().int().positive()
const optionalId = idSchema.nullable()

const trimmed = (max: number) => z.string().trim().max(max, `Keep it under ${max} characters`)

/** Empty string means "generate from the title/name". */
export const slugInput = z
  .string()
  .trim()
  .max(SLUG_MAX_LENGTH, `Keep it under ${SLUG_MAX_LENGTH} characters`)
  .refine((value) => value === '' || validateSlug(value) === true, {
    message: 'Use lowercase letters, numbers and single hyphens',
  })

const MAX_CONTENT_BYTES = 2_000_000

/** Lexical editor state as stored by Payload. Node-level checks happen in Payload's richText validation. */
export const richTextSchema = z
  .object({
    root: z
      .object({
        type: z.literal('root'),
        children: z.array(z.record(z.string(), z.unknown())),
      })
      .passthrough(),
  })
  .passthrough()
  .nullable()
  .refine((value) => value === null || JSON.stringify(value).length <= MAX_CONTENT_BYTES, {
    message: 'Content is too large',
  })

const safeUrl = z
  .string()
  .trim()
  .max(2000)
  .refine((value) => value === '' || /^https?:\/\//i.test(value), {
    message: 'Use an http(s):// URL',
  })
  .refine(
    (value) => {
      if (value === '') return true
      try {
        new URL(value)
        return true
      } catch {
        return false
      }
    },
    { message: 'Enter a valid URL' },
  )

export const seoSchema = z.object({
  title: trimmed(120),
  description: trimmed(320),
  image: optionalId,
  canonicalUrl: safeUrl,
})

const isoDateTime = z.iso.datetime({ offset: true }).nullable()

export const postFormSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200, 'Keep it under 200 characters'),
  slug: slugInput,
  excerpt: trimmed(500),
  content: richTextSchema,
  featuredImage: optionalId,
  author: optionalId,
  categories: z.array(idSchema).max(50),
  tags: z.array(idSchema).max(100),
  featured: z.boolean(),
  publishedAt: isoDateTime,
  seo: seoSchema,
})
export type PostFormValues = z.infer<typeof postFormSchema>

export const pageFormSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200, 'Keep it under 200 characters'),
  slug: slugInput,
  summary: trimmed(500),
  heroImage: optionalId,
  content: richTextSchema,
  publishedAt: isoDateTime,
  seo: seoSchema,
})
export type PageFormValues = z.infer<typeof pageFormSchema>

export const categoryFormSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100),
  slug: slugInput,
  description: trimmed(1000),
})
export type CategoryFormValues = z.infer<typeof categoryFormSchema>

export const tagFormSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(60),
  slug: slugInput,
})
export type TagFormValues = z.infer<typeof tagFormSchema>

export const authorFormSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100),
  slug: slugInput,
  bio: trimmed(2000),
  avatar: optionalId,
  website: safeUrl,
})
export type AuthorFormValues = z.infer<typeof authorFormSchema>

export const mediaFormSchema = z.object({
  alt: z.string().trim().min(1, 'Alt text is required').max(300),
  caption: trimmed(500),
  credit: trimmed(200),
})
export type MediaFormValues = z.infer<typeof mediaFormSchema>

export const brandingFormSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(40, 'Keep it under 40 characters'),
  tagline: trimmed(60),
  icon: optionalId,
  favicon: optionalId,
})
export type BrandingFormValues = z.infer<typeof brandingFormSchema>

export const DOCUMENT_COLLECTIONS = ['posts', 'pages'] as const
export type DocumentCollection = (typeof DOCUMENT_COLLECTIONS)[number]
export const documentCollectionSchema = z.enum(DOCUMENT_COLLECTIONS)

export const TAXONOMY_COLLECTIONS = ['categories', 'tags', 'authors'] as const
export type TaxonomyCollection = (typeof TAXONOMY_COLLECTIONS)[number]

/** Query-string state for list views; anything malformed falls back to defaults. */
export const STATUS_FILTERS = ['all', 'draft', 'published', 'scheduled', 'archived'] as const
export type StatusFilter = (typeof STATUS_FILTERS)[number]

export const listParamsSchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  limit: z.coerce
    .number()
    .int()
    .refine((n) => [10, 25, 50, 100].includes(n))
    .catch(25),
  q: z.string().trim().max(100).catch(''),
  sort: z
    .string()
    .regex(/^-?[a-zA-Z]+$/)
    .max(40)
    .catch('-updatedAt'),
  status: z.enum(STATUS_FILTERS).catch('all'),
  category: z.coerce.number().int().positive().optional().catch(undefined),
  tag: z.coerce.number().int().positive().optional().catch(undefined),
})
export type ListParams = z.infer<typeof listParamsSchema>

export function parseListParams(
  searchParams: Record<string, string | string[] | undefined>,
): ListParams {
  const flat = Object.fromEntries(
    Object.entries(searchParams).map(([key, value]) => [
      key,
      Array.isArray(value) ? value[0] : value,
    ]),
  )
  return listParamsSchema.parse(flat)
}

/** A git remote. HTTPS only: backups run in-process with isomorphic-git, which has no SSH transport. */
export const gitRemoteFormSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(40, 'Keep it under 40 characters'),
  url: z
    .string()
    .trim()
    .max(500)
    .refine((value) => {
      try {
        const url = new URL(value)
        return (
          (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password
        )
      } catch {
        return false
      }
    }, 'Use an https:// URL without credentials in it'),
  branch: z
    .string()
    .trim()
    .min(1, 'Branch is required')
    .max(100)
    .regex(/^(?!\/|.*\/$|.*\.\.|.*\/\/|.*@\{)[A-Za-z0-9._\/-]+$/, 'Not a valid branch name'),
  username: trimmed(200),
  /** Leave empty to keep the stored token. */
  token: z.string().trim().max(1000).default(''),
  clearToken: z.boolean().default(false),
  authorName: trimmed(100),
  authorEmail: z.union([z.literal(''), z.email('Not a valid email').max(200)]).default(''),
  includePosts: z.boolean().default(true),
  includePages: z.boolean().default(true),
  includeTaxonomies: z.boolean().default(true),
  includeMedia: z.boolean().default(false),
  includeSettings: z.boolean().default(true),
  autoBackup: z.boolean().default(true),
})
export type GitRemoteFormValues = z.input<typeof gitRemoteFormSchema>
