'use server'

import { revalidatePath } from 'next/cache'

import { adminAction, type ActionResult } from '@/admin/result'
import { idSchema } from '@/admin/schemas'
import { backupToRemote, testGitRemote, type BackupResult } from '@/admin/services/git/backup'
import type { RestoreSummary } from '@/admin/services/git/import'
import { deleteGitRemote, saveGitRemote, type GitRemoteSummary } from '@/admin/services/git/remotes'
import {
  listBackupCommits,
  restoreFromRemote,
  type BackupCommit,
} from '@/admin/services/git/restore'
import { z } from 'zod'

const oidSchema = z.string().regex(/^[0-9a-f]{40}$/, 'Not a commit id')

export async function saveGitRemoteAction(
  id: number | null,
  values: unknown,
): Promise<ActionResult<GitRemoteSummary>> {
  return adminAction(async (ctx) => {
    const remote = await saveGitRemote(ctx, id === null ? null : idSchema.parse(id), values)
    revalidatePath('/admin/git')
    return remote
  })
}

export async function deleteGitRemoteAction(id: number): Promise<ActionResult> {
  return adminAction(async (ctx) => {
    await deleteGitRemote(ctx, idSchema.parse(id))
    revalidatePath('/admin/git')
    return undefined
  })
}

export async function testGitRemoteAction(id: number): Promise<ActionResult<string>> {
  return adminAction((ctx) => testGitRemote(ctx.payload, idSchema.parse(id)))
}

export async function backupGitRemoteAction(id: number): Promise<ActionResult<BackupResult>> {
  return adminAction(async (ctx) => {
    const result = await backupToRemote(ctx.payload, idSchema.parse(id), {
      actor: { name: ctx.user.name, email: ctx.user.email },
    })
    revalidatePath('/admin/git')
    return result
  })
}

export async function listBackupCommitsAction(id: number): Promise<ActionResult<BackupCommit[]>> {
  return adminAction((ctx) => listBackupCommits(ctx.payload, idSchema.parse(id)))
}

export async function restoreBackupAction(
  id: number,
  oid: string,
): Promise<ActionResult<RestoreSummary>> {
  return adminAction(async (ctx) => {
    const summary = await restoreFromRemote(ctx.payload, idSchema.parse(id), oidSchema.parse(oid))
    revalidatePath('/', 'layout')
    return summary
  })
}
