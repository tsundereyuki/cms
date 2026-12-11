import type { Where } from 'payload'

import type { AdminContext } from '@/admin/context'
import { UserFacingError } from '@/admin/result'
import {
  authorFormSchema,
  categoryFormSchema,
  tagFormSchema,
  type AuthorFormValues,
  type CategoryFormValues,
  type TagFormValues,
  type TaxonomyCollection,
} from '@/admin/schemas'
import { toMediaSummary, type MediaSummary } from '@/admin/services/media'
import { slugify } from '@/lib/slug'
import type { Author, Category, Tag } from '@/payload-types'

export interface TaxonomyRow {
  id: number
  name: string
  slug: string
  description: string
  postCount: number | null
  avatar: MediaSummary | null
  website: string
  updatedAt: string
  /** Raw form values for the edit sheet. */
  values: CategoryFormValues | TagFormValues | AuthorFormValues
}

export interface Option {
  id: number
  name: string
}

const SORTABLE = new Set(['name', '-name', 'slug', '-slug', 'updatedAt', '-updatedAt'])

export async function listTaxonomy(
  ctx: AdminContext,
  collection: TaxonomyCollection,
  params: { page: number; limit: number; q: string; sort: string },
) {
  const where: Where | undefined = params.q
    ? { or: [{ name: { like: params.q } }, { slug: { like: params.q } }] }
    : undefined
  const hasPosts = collection !== 'authors'
  const result = await ctx.payload.find({
    collection,
    where,
    sort: SORTABLE.has(params.sort) ? params.sort : 'name',
    page: params.page,
    limit: params.limit,
    depth: 1,
    // Post counts via the `posts` join field (categories and tags only).
    joins: hasPosts ? ({ posts: { limit: 1, count: true } } as never) : undefined,
    user: ctx.user,
    overrideAccess: false,
  })
  const rows = result.docs.map((doc): TaxonomyRow => {
    const d = doc as Category & Tag & Author
    const joined = (d as { posts?: { totalDocs?: number } }).posts
    return {
      id: d.id,
      name: d.name,
      slug: d.slug,
      description: d.description ?? d.bio ?? '',
      postCount: hasPosts ? (joined?.totalDocs ?? 0) : null,
      avatar: toMediaSummary(d.avatar),
      website: d.website ?? '',
      updatedAt: d.updatedAt,
      values:
        collection === 'categories'
          ? { name: d.name, slug: d.slug, description: d.description ?? '' }
          : collection === 'tags'
            ? { name: d.name, slug: d.slug }
            : {
                name: d.name,
                slug: d.slug,
                bio: d.bio ?? '',
                avatar: typeof d.avatar === 'object' && d.avatar ? d.avatar.id : (d.avatar ?? null),
                website: d.website ?? '',
              },
    }
  })
  return { rows, total: result.totalDocs, page: result.page ?? 1, totalPages: result.totalPages }
}

/** Every category/tag/author as {id, name}, for pickers. Personal-scale: no pagination. */
export async function listOptions(ctx: AdminContext, collection: TaxonomyCollection): Promise<Option[]> {
  const result = await ctx.payload.find({
    collection,
    sort: 'name',
    pagination: false,
    depth: 0,
    select: { name: true } as never,
    user: ctx.user,
    overrideAccess: false,
  })
  return (result.docs as unknown as Option[]).map((doc) => ({ id: doc.id, name: doc.name }))
}

const SCHEMAS = { categories: categoryFormSchema, tags: tagFormSchema, authors: authorFormSchema } as const

export async function saveTaxonomy(
  ctx: AdminContext,
  collection: TaxonomyCollection,
  input: { id?: number; values: unknown },
): Promise<Option> {
  const values = SCHEMAS[collection].parse(input.values)
  const slug = slugify(values.slug || values.name)
  if (!slug) throw new UserFacingError('Could not generate a slug.', { slug: 'Enter a slug using letters or numbers.' })

  const and: Where[] = [{ slug: { equals: slug } }]
  if (input.id) and.push({ id: { not_equals: input.id } })
  const clash = await ctx.payload.count({ collection, where: { and }, user: ctx.user, overrideAccess: false })
  if (clash.totalDocs > 0) {
    throw new UserFacingError('That slug is already in use.', { slug: 'Already in use. Choose a different slug.' })
  }

  const data: Record<string, unknown> = { name: values.name, slug, generateSlug: false }
  if (collection === 'categories') data.description = (values as CategoryFormValues).description || null
  if (collection === 'authors') {
    const author = values as AuthorFormValues
    data.bio = author.bio || null
    data.avatar = author.avatar
    data.website = author.website || null
  }

  const options = { depth: 0, user: ctx.user, overrideAccess: false } as const
  const doc = input.id
    ? await ctx.payload.update({ collection, id: input.id, data: data as never, ...options })
    : await ctx.payload.create({ collection, data: data as never, ...options })
  return { id: doc.id, name: (doc as { name: string }).name }
}

export async function deleteTaxonomy(ctx: AdminContext, collection: TaxonomyCollection, ids: number[]) {
  if (ids.length === 0) return { deleted: 0 }
  const result = await ctx.payload.delete({
    collection,
    where: { id: { in: ids } },
    user: ctx.user,
    overrideAccess: false,
  })
  if (result.errors.length) {
    throw new UserFacingError(`Could not delete ${result.errors.length} of ${ids.length} items.`)
  }
  return { deleted: result.docs.length }
}
