import type { Where } from 'payload'

import type { AdminContext } from '@/admin/context'
import { UserFacingError } from '@/admin/result'
import { mediaFormSchema } from '@/admin/schemas'
import { ALLOWED_IMAGE_MIME_TYPES, getMaxUploadBytes } from '@/collections/Media'
import type { Media } from '@/payload-types'

export interface MediaSummary {
  id: number
  alt: string
  caption: string
  credit: string
  filename: string
  mimeType: string
  filesize: number
  width: number | null
  height: number | null
  /** Same-origin path to the original file. */
  url: string | null
  /** Same-origin path to the 400×300 thumbnail (falls back to the original). */
  thumbnailUrl: string | null
  createdAt: string
}

/** Payload builds absolute URLs from serverURL; the admin uses same-origin paths. */
function toPath(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    const parsed = new URL(url, 'http://local.invalid')
    return parsed.pathname + parsed.search
  } catch {
    return null
  }
}

export function toMediaSummary(value: unknown): MediaSummary | null {
  if (!value || typeof value !== 'object' || !('id' in value) || !('filename' in value)) return null
  const doc = value as Media
  const url = toPath(doc.url)
  return {
    id: doc.id,
    alt: doc.alt ?? '',
    caption: doc.caption ?? '',
    credit: doc.credit ?? '',
    filename: doc.filename ?? '',
    mimeType: doc.mimeType ?? '',
    filesize: doc.filesize ?? 0,
    width: doc.width ?? null,
    height: doc.height ?? null,
    url,
    thumbnailUrl: toPath(doc.sizes?.thumbnail?.url) ?? url,
    createdAt: doc.createdAt,
  }
}

export const MEDIA_TYPE_FILTERS = ['all', 'image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif'] as const

export async function listMedia(
  ctx: AdminContext,
  params: { page: number; limit: number; q: string; type?: string; sort?: string },
) {
  const and: Where[] = []
  if (params.q) {
    and.push({
      or: [{ alt: { like: params.q } }, { filename: { like: params.q } }, { caption: { like: params.q } }],
    })
  }
  if (params.type && params.type !== 'all') and.push({ mimeType: { equals: params.type } })
  const sort = ['createdAt', '-createdAt', 'filename', '-filename', 'filesize', '-filesize'].includes(params.sort ?? '')
    ? params.sort
    : '-createdAt'
  const result = await ctx.payload.find({
    collection: 'media',
    where: and.length ? { and } : undefined,
    sort,
    page: params.page,
    limit: params.limit,
    depth: 0,
    user: ctx.user,
    overrideAccess: false,
  })
  return {
    rows: result.docs.map((doc) => toMediaSummary(doc)!).filter(Boolean),
    total: result.totalDocs,
    page: result.page ?? 1,
    totalPages: result.totalPages,
  }
}

export async function getMediaByIds(ctx: AdminContext, ids: number[]): Promise<MediaSummary[]> {
  if (ids.length === 0) return []
  const result = await ctx.payload.find({
    collection: 'media',
    where: { id: { in: ids } },
    pagination: false,
    depth: 0,
    user: ctx.user,
    overrideAccess: false,
  })
  return result.docs.map((doc) => toMediaSummary(doc)!).filter(Boolean)
}

/** Upload one image. Type and size are re-checked by the collection hook and file sniffing in Payload. */
export async function uploadMedia(ctx: AdminContext, file: File, meta: unknown): Promise<MediaSummary> {
  const values = mediaFormSchema.parse(meta)
  if (!(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(file.type)) {
    throw new UserFacingError(`${file.name}: unsupported file type. Use JPEG, PNG, WebP, AVIF or GIF.`)
  }
  const maxBytes = getMaxUploadBytes()
  if (file.size > maxBytes) {
    throw new UserFacingError(`${file.name}: file is larger than ${Math.round(maxBytes / 1024 / 1024)} MB.`)
  }
  const doc = await ctx.payload.create({
    collection: 'media',
    data: { alt: values.alt, caption: values.caption || null, credit: values.credit || null },
    file: {
      data: Buffer.from(await file.arrayBuffer()),
      mimetype: file.type,
      name: file.name,
      size: file.size,
    },
    user: ctx.user,
    overrideAccess: false,
  })
  return toMediaSummary(doc)!
}

export async function updateMedia(ctx: AdminContext, id: number, meta: unknown): Promise<MediaSummary> {
  const values = mediaFormSchema.parse(meta)
  const doc = await ctx.payload.update({
    collection: 'media',
    id,
    data: { alt: values.alt, caption: values.caption || null, credit: values.credit || null },
    depth: 0,
    user: ctx.user,
    overrideAccess: false,
  })
  return toMediaSummary(doc)!
}

export async function deleteMedia(ctx: AdminContext, ids: number[]) {
  if (ids.length === 0) return { deleted: 0 }
  const result = await ctx.payload.delete({
    collection: 'media',
    where: { id: { in: ids } },
    user: ctx.user,
    overrideAccess: false,
  })
  if (result.errors.length) {
    throw new UserFacingError(`Could not delete ${result.errors.length} of ${ids.length} files.`)
  }
  return { deleted: result.docs.length }
}
