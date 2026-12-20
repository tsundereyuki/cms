import path from 'node:path'
import { rm } from 'node:fs/promises'

import type { Payload } from 'payload'

import { UserFacingError } from '@/admin/result'

import { exportContent, MANAGED_PATHS } from './export'
import {
  authFor,
  describeGitError,
  fs,
  git,
  http,
  loadRemote,
  prepareRepo,
  withRemoteLock,
  withWorkdir,
  type Remote,
} from './repo'

export { describeGitError }

export interface BackupResult {
  status: 'success' | 'unchanged'
  commit: string | null
  message: string
}

export interface CommitAuthor {
  name?: string | null
  email?: string | null
}

export async function testGitRemote(payload: Payload, id: number): Promise<string> {
  const remote = await loadRemote(payload, id)
  try {
    const ref = `refs/heads/${remote.branch}`
    const refs = await git.listServerRefs({
      http,
      url: remote.url,
      onAuth: authFor(remote),
      forPush: true,
      prefix: ref,
    })
    return refs.some((item) => item.ref === ref)
      ? `Connected. Branch "${remote.branch}" exists.`
      : `Connected. Branch "${remote.branch}" will be created on first backup.`
  } catch (error) {
    throw new UserFacingError(describeGitError(error))
  }
}

async function runBackup(
  payload: Payload,
  remote: Remote,
  actor: CommitAuthor,
  reason: string,
): Promise<BackupResult> {
  const onAuth = authFor(remote)
  return withWorkdir(`backup-${remote.id}`, async (dir) => {
    await prepareRepo(dir, remote, onAuth)

    for (const managed of MANAGED_PATHS)
      await rm(path.join(dir, managed), { recursive: true, force: true })
    const counts = await exportContent(payload, dir, {
      includePosts: remote.includePosts ?? true,
      includePages: remote.includePages ?? true,
      includeTaxonomies: remote.includeTaxonomies ?? true,
      includeMedia: remote.includeMedia ?? false,
      includeSettings: remote.includeSettings ?? true,
    })

    const matrix = await git.statusMatrix({ fs, dir })
    let changed = 0
    for (const [filepath, head, workdir, stage] of matrix) {
      if (workdir === 0) {
        await git.remove({ fs, dir, filepath })
        changed++
      } else if (head !== workdir || workdir !== stage) {
        await git.add({ fs, dir, filepath })
        if (head !== workdir) changed++
      }
    }
    if (changed === 0) return { status: 'unchanged', commit: null, message: 'Already up to date.' }

    const summary = Object.entries(counts)
      .map(([key, count]) => `${count} ${key}`)
      .join(', ')
    const commit = await git.commit({
      fs,
      dir,
      message: `${reason} ${new Date().toISOString()}\n\n${summary}`,
      author: {
        name: remote.authorName || actor.name || 'Personal CMS',
        email: remote.authorEmail || actor.email || 'cms@localhost',
      },
    })
    await git.push({ fs, http, dir, remote: 'origin', ref: remote.branch, onAuth })
    return {
      status: 'success' as const,
      commit,
      message: `Pushed ${changed} changed file(s): ${summary}.`,
    }
  })
}

/** Exports content and pushes it to one remote, recording the outcome on the remote. */
export async function backupToRemote(
  payload: Payload,
  id: number,
  { actor = {}, reason = 'Backup' }: { actor?: CommitAuthor; reason?: string } = {},
): Promise<BackupResult> {
  return withRemoteLock(id, async () => {
    const remote = await loadRemote(payload, id)
    let result: BackupResult
    try {
      result = await runBackup(payload, remote, actor, reason)
    } catch (error) {
      const message = describeGitError(error)
      payload.logger.error({ msg: 'Git backup failed', remote: remote.id, err: message })
      await recordOutcome(payload, id, { lastStatus: 'error', lastMessage: message })
      throw new UserFacingError(message)
    }
    await recordOutcome(payload, id, {
      lastStatus: result.status,
      lastMessage: result.message,
      ...(result.commit ? { lastCommit: result.commit } : {}),
    })
    return result
  })
}

async function recordOutcome(payload: Payload, id: number, data: Record<string, unknown>) {
  await payload.update({
    collection: 'git-remotes',
    id,
    data: { ...data, lastBackupAt: new Date().toISOString() },
    overrideAccess: true,
  })
}
