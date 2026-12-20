import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  GlobalAfterChangeHook,
  PayloadRequest,
} from 'payload'

/** Set on `context` by operations that must not trigger a backup (restore, the backup bookkeeping itself). */
export const SKIP_GIT_BACKUP = 'skipGitBackup'

function trigger(req: PayloadRequest) {
  if (req.context?.[SKIP_GIT_BACKUP]) return
  if (process.env.NEXT_PHASE === 'phase-production-build') return
  // Loaded lazily: the backup service imports admin modules that import the Payload config.
  void import('@/admin/services/git/auto')
    .then(({ queueAutoBackup }) => queueAutoBackup(req.payload))
    .catch((error) =>
      req.payload.logger.error({ msg: 'Auto backup could not be queued', err: error }),
    )
}

/** Create, update, publish/unpublish (including scheduled jobs) and autosave all land here. */
export const gitBackupAfterChange: CollectionAfterChangeHook = ({ req, doc }) => {
  trigger(req)
  return doc
}

export const gitBackupAfterDelete: CollectionAfterDeleteHook = ({ req, doc }) => {
  trigger(req)
  return doc
}

export const gitBackupAfterGlobalChange: GlobalAfterChangeHook = ({ req, doc }) => {
  trigger(req)
  return doc
}
