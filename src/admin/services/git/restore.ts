import type { Payload } from 'payload'

import { UserFacingError } from '@/admin/result'

import { importContent, type RestoreSummary } from './import'
import {
  authFor,
  describeGitError,
  fs,
  git,
  HISTORY_DEPTH,
  loadRemote,
  prepareRepo,
  withRemoteLock,
  withWorkdir,
} from './repo'

export interface BackupCommit {
  oid: string
  message: string
  author: string
  date: string
}

async function withHistory<T>(
  payload: Payload,
  id: number,
  fn: (dir: string, commits: BackupCommit[]) => Promise<T>,
): Promise<T> {
  return withRemoteLock(id, async () => {
    const remote = await loadRemote(payload, id)
    return withWorkdir(`restore-${id}`, async (dir) => {
      let commits: BackupCommit[] = []
      try {
        if (await prepareRepo(dir, remote, authFor(remote), HISTORY_DEPTH)) {
          const log = await git.log({ fs, dir, ref: remote.branch, depth: HISTORY_DEPTH })
          commits = log.map(({ oid, commit }) => ({
            oid,
            message: commit.message.split('\n')[0] ?? '',
            author: commit.author.name,
            date: new Date(commit.author.timestamp * 1000).toISOString(),
          }))
        }
      } catch (error) {
        throw new UserFacingError(describeGitError(error))
      }
      return fn(dir, commits)
    })
  })
}

/** The most recent backups on the remote's branch, newest first. */
export function listBackupCommits(payload: Payload, id: number): Promise<BackupCommit[]> {
  return withHistory(payload, id, async (_dir, commits) => commits)
}

/** Restores the content of one backup commit into the CMS. */
export function restoreFromRemote(
  payload: Payload,
  id: number,
  oid: string,
): Promise<RestoreSummary> {
  return withHistory(payload, id, async (dir, commits) => {
    if (!commits.some((commit) => commit.oid === oid)) {
      throw new UserFacingError('That backup is not in the recent history of this remote.')
    }
    await git.checkout({ fs, dir, ref: oid, force: true })
    const summary = await importContent(payload, dir)
    payload.logger.info({ msg: 'Restored git backup', remote: id, commit: oid, summary })
    return summary
  })
}
