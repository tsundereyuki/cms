'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { adminAction, type ActionResult } from '@/admin/result'
import { documentCollectionSchema, idSchema } from '@/admin/schemas'
import {
  cancelScheduledJob,
  deleteDocuments,
  listVersions,
  restoreVersion,
  saveDocument,
  scheduleDocument,
  setArchived,
  unpublishDocument,
  type SaveIntent,
  type VersionSummary,
} from '@/admin/services/documents'
import { searchLinkTargets, type LinkTarget } from '@/admin/services/links'

const intentSchema = z.enum(['draft', 'publish'])

function refresh() {
  revalidatePath('/admin', 'layout')
}

export async function saveDocumentAction(
  collection: unknown,
  id: unknown,
  values: unknown,
  intent: SaveIntent,
): Promise<ActionResult<{ id: number }>> {
  return adminAction(async (ctx) => {
    const result = await saveDocument(ctx, documentCollectionSchema.parse(collection), {
      id: id === null || id === undefined ? undefined : idSchema.parse(id),
      values,
      intent: intentSchema.parse(intent),
    })
    refresh()
    return result
  })
}

export async function unpublishDocumentAction(collection: unknown, id: unknown): Promise<ActionResult> {
  return adminAction(async (ctx) => {
    await unpublishDocument(ctx, documentCollectionSchema.parse(collection), idSchema.parse(id))
    refresh()
    return undefined
  })
}

export async function setArchivedAction(collection: unknown, id: unknown, archived: unknown): Promise<ActionResult> {
  return adminAction(async (ctx) => {
    await setArchived(ctx, documentCollectionSchema.parse(collection), idSchema.parse(id), z.boolean().parse(archived))
    refresh()
    return undefined
  })
}

export async function deleteDocumentsAction(
  collection: unknown,
  ids: unknown,
): Promise<ActionResult<{ deleted: number }>> {
  return adminAction(async (ctx) => {
    const result = await deleteDocuments(
      ctx,
      documentCollectionSchema.parse(collection),
      z.array(idSchema).min(1).max(200).parse(ids),
    )
    refresh()
    return result
  })
}

export async function scheduleDocumentAction(
  collection: unknown,
  id: unknown,
  type: unknown,
  at: unknown,
): Promise<ActionResult> {
  return adminAction(async (ctx) => {
    await scheduleDocument(
      ctx,
      documentCollectionSchema.parse(collection),
      idSchema.parse(id),
      z.enum(['publish', 'unpublish']).parse(type),
      new Date(z.iso.datetime({ offset: true }).parse(at)),
    )
    refresh()
    return undefined
  })
}

export async function cancelScheduleAction(collection: unknown, jobId: unknown): Promise<ActionResult> {
  return adminAction(async (ctx) => {
    await cancelScheduledJob(ctx, documentCollectionSchema.parse(collection), z.union([idSchema, z.string().max(64)]).parse(jobId))
    refresh()
    return undefined
  })
}

export async function listVersionsAction(collection: unknown, id: unknown): Promise<ActionResult<VersionSummary[]>> {
  return adminAction((ctx) => listVersions(ctx, documentCollectionSchema.parse(collection), idSchema.parse(id)))
}

export async function restoreVersionAction(collection: unknown, id: unknown, versionId: unknown): Promise<ActionResult> {
  return adminAction(async (ctx) => {
    await restoreVersion(
      ctx,
      documentCollectionSchema.parse(collection),
      idSchema.parse(id),
      z.string().min(1).max(64).parse(versionId),
    )
    refresh()
    return undefined
  })
}

export async function searchLinkTargetsAction(q: unknown): Promise<ActionResult<LinkTarget[]>> {
  return adminAction((ctx) => searchLinkTargets(ctx, z.string().max(100).parse(q)))
}
