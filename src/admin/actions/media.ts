'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { adminAction, UserFacingError, type ActionResult } from '@/admin/result'
import { idSchema } from '@/admin/schemas'
import {
  deleteMedia,
  listMedia,
  updateMedia,
  uploadMedia,
  type MediaSummary,
} from '@/admin/services/media'

const listInput = z.object({
  page: z.number().int().min(1).max(10_000).default(1),
  limit: z.number().int().min(1).max(100).default(24),
  q: z.string().trim().max(100).default(''),
  type: z.string().max(40).optional(),
  sort: z.string().max(20).optional(),
})

export async function listMediaAction(input: unknown) {
  return adminAction((ctx) => listMedia(ctx, listInput.parse(input)))
}

/** One file per call, so the UI can show per-file progress and errors. */
export async function uploadMediaAction(formData: FormData): Promise<ActionResult<MediaSummary>> {
  return adminAction(async (ctx) => {
    const file = formData.get('file')
    if (!(file instanceof File) || file.size === 0) throw new UserFacingError('Choose a file to upload.')
    const doc = await uploadMedia(ctx, file, {
      alt: formData.get('alt') ?? '',
      caption: formData.get('caption') ?? '',
      credit: formData.get('credit') ?? '',
    })
    revalidatePath('/admin/media')
    return doc
  })
}

export async function updateMediaAction(id: unknown, values: unknown): Promise<ActionResult<MediaSummary>> {
  return adminAction(async (ctx) => {
    const doc = await updateMedia(ctx, idSchema.parse(id), values)
    revalidatePath('/admin', 'layout')
    return doc
  })
}

export async function deleteMediaAction(ids: unknown): Promise<ActionResult<{ deleted: number }>> {
  return adminAction(async (ctx) => {
    const result = await deleteMedia(ctx, z.array(idSchema).min(1).max(200).parse(ids))
    revalidatePath('/admin', 'layout')
    return result
  })
}
