import { z } from 'zod'

import { SLUG_MAX_LENGTH, SLUG_PATTERN } from '@/lib/slug'

import { ApiError } from './http'

/**
 * Query-parameter schemas. All schemas are strict: unknown parameters are
 * rejected with 400 rather than silently ignored, so a client can never believe
 * that e.g. `?status=draft` had an effect.
 */

const page = z.coerce.number().int().min(1).max(10_000).default(1)
const limit = (fallback: number, max = 100) => z.coerce.number().int().min(1).max(max).default(fallback)
const booleanParam = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1')

export const slugSchema = z
  .string()
  .max(SLUG_MAX_LENGTH)
  .regex(SLUG_PATTERN, 'Invalid slug')

export const idSchema = z.coerce.number().int().positive().max(2_147_483_647)

/** Fields a client may request via `?fields=` on post endpoints. */
export const POST_FIELDS = [
  'title',
  'excerpt',
  'content',
  'contentHtml',
  'status',
  'publishedAt',
  'createdAt',
  'updatedAt',
  'readingTime',
  'featured',
  'featuredImage',
  'author',
  'categories',
  'tags',
  'seo',
] as const
export type PostField = (typeof POST_FIELDS)[number]

const fieldsParam = z
  .string()
  .max(500)
  .transform((value, ctx) => {
    const requested = [...new Set(value.split(',').map((f) => f.trim()).filter(Boolean))]
    const unknown = requested.filter((f) => !(POST_FIELDS as readonly string[]).includes(f))
    if (unknown.length > 0) {
      ctx.addIssue({ code: 'custom', message: `Unknown field(s): ${unknown.join(', ')}. Allowed: ${POST_FIELDS.join(', ')}` })
      return z.NEVER
    }
    return requested as PostField[]
  })

const format = z.enum(['json', 'html', 'both']).default('json')

const POST_SORTS = ['publishedAt', '-publishedAt', 'title', '-title', 'updatedAt', '-updatedAt', 'createdAt', '-createdAt'] as const

export const postListQuery = z.strictObject({
  page,
  limit: limit(10),
  sort: z.enum(POST_SORTS).default('-publishedAt'),
  q: z.string().trim().min(1).max(100).optional(),
  category: slugSchema.optional(),
  tag: slugSchema.optional(),
  featured: booleanParam.optional(),
  fields: fieldsParam.optional(),
  format,
})
export type PostListQuery = z.infer<typeof postListQuery>

export const featuredPostsQuery = postListQuery.omit({ featured: true }).extend({ limit: limit(5) })

export const postDetailQuery = z.strictObject({
  fields: fieldsParam.optional(),
  format,
  preview: booleanParam.optional(),
})

export const pageDetailQuery = z.strictObject({
  format,
  preview: booleanParam.optional(),
})

export const pageListQuery = z.strictObject({
  page,
  limit: limit(50),
  sort: z.enum(['title', '-title', 'updatedAt', '-updatedAt', 'publishedAt', '-publishedAt']).default('title'),
})

export const taxonomyListQuery = z.strictObject({
  page,
  limit: limit(100),
  sort: z.enum(['name', '-name', 'createdAt', '-createdAt']).default('name'),
})

export const emptyQuery = z.strictObject({})

/** Parse URLSearchParams with a schema, rejecting repeated keys. */
export function parseQuery<S extends z.ZodType>(schema: S, params: URLSearchParams): z.output<S> {
  const raw: Record<string, string> = {}
  for (const key of new Set(params.keys())) {
    const values = params.getAll(key)
    if (values.length > 1) {
      throw new ApiError(400, 'BAD_REQUEST', `Query parameter "${key}" must not be repeated`)
    }
    raw[key] = values[0]
  }
  const result = schema.safeParse(raw)
  if (!result.success) {
    throw new ApiError(
      400,
      'BAD_REQUEST',
      'Invalid query parameters',
      result.error.issues.map((issue) => ({
        parameter: issue.path.join('.') || (issue.code === 'unrecognized_keys' ? issue.keys.join(', ') : '(query)'),
        message: issue.message,
      })),
    )
  }
  return result.data
}

export function parsePathParam<S extends z.ZodType>(schema: S, value: string, name: string): z.output<S> {
  const result = schema.safeParse(value)
  if (!result.success) throw new ApiError(400, 'BAD_REQUEST', `Invalid ${name}`)
  return result.data
}
