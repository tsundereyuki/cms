'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { adminAction, type ActionResult } from '@/admin/result'
import { idSchema, TAXONOMY_COLLECTIONS } from '@/admin/schemas'
import { deleteTaxonomy, saveTaxonomy, type Option } from '@/admin/services/taxonomies'

const collectionSchema = z.enum(TAXONOMY_COLLECTIONS)

export async function saveTaxonomyAction(
  collection: unknown,
  id: unknown,
  values: unknown,
): Promise<ActionResult<Option>> {
  return adminAction(async (ctx) => {
    const result = await saveTaxonomy(ctx, collectionSchema.parse(collection), {
      id: id === null || id === undefined ? undefined : idSchema.parse(id),
      values,
    })
    revalidatePath('/admin', 'layout')
    return result
  })
}

export async function deleteTaxonomyAction(
  collection: unknown,
  ids: unknown,
): Promise<ActionResult<{ deleted: number }>> {
  return adminAction(async (ctx) => {
    const result = await deleteTaxonomy(ctx, collectionSchema.parse(collection), z.array(idSchema).min(1).max(200).parse(ids))
    revalidatePath('/admin', 'layout')
    return result
  })
}
