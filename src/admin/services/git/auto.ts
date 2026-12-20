import type { Payload } from 'payload'

import { backupToRemote } from './backup'

/**
 * Automatic backups after content changes. Changes arrive in bursts (autosave
 * every few seconds while typing, bulk actions), so they are debounced: a backup
 * runs once things have been quiet for QUIET_MS, and at least every MAX_WAIT_MS
 * while edits keep coming. In-process only: pending runs are lost on restart,
 * and the next change schedules a new one.
 */
export const QUIET_MS = 30_000
export const MAX_WAIT_MS = 5 * 60_000

let timer: ReturnType<typeof setTimeout> | null = null
let firstQueuedAt: number | null = null

export function queueAutoBackup(payload: Payload, now = Date.now()) {
  firstQueuedAt ??= now
  const delay = Math.max(0, Math.min(QUIET_MS, firstQueuedAt + MAX_WAIT_MS - now))
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = null
    firstQueuedAt = null
    void runAutoBackups(payload)
  }, delay)
  timer.unref?.()
}

export async function runAutoBackups(payload: Payload) {
  try {
    const { docs } = await payload.find({
      collection: 'git-remotes',
      where: { autoBackup: { equals: true } },
      depth: 0,
      pagination: false,
      overrideAccess: true,
    })
    for (const remote of docs) {
      // Failures are recorded on the remote (shown on the Git page) by backupToRemote.
      await backupToRemote(payload, remote.id, { reason: 'Auto backup' }).catch(() => undefined)
    }
  } catch (error) {
    payload.logger.error({ msg: 'Auto backup could not start', err: error })
  }
}
