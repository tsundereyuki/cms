'use client'

import { AlertTriangleIcon, CheckIcon, HistoryIcon } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { listBackupCommitsAction, restoreBackupAction } from '@/admin/actions/git'
import type { RestoreSummary } from '@/admin/services/git/import'
import type { GitRemoteSummary } from '@/admin/services/git/remotes'
import type { BackupCommit } from '@/admin/services/git/restore'
import { LocalTime } from '@/components/local-time'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'

function describeSummary(summary: RestoreSummary) {
  const part = (counts: RestoreSummary['created']) =>
    Object.entries(counts)
      .map(([key, count]) => `${count} ${key}`)
      .join(', ')
  return [
    part(summary.created) && `Created ${part(summary.created)}`,
    part(summary.updated) && `Updated ${part(summary.updated)}`,
  ]
    .filter(Boolean)
    .join('. ')
}

export function GitRestoreDialog({
  remote,
  onOpenChange,
}: {
  /** The remote to restore from; null closes the dialog. */
  remote: GitRemoteSummary | null
  onOpenChange: (open: boolean) => void
}) {
  const router = useRouter()
  const [commits, setCommits] = useState<BackupCommit[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [restoring, setRestoring] = useState(false)
  const [warnings, setWarnings] = useState<string[]>([])

  useEffect(() => {
    if (!remote) return
    let cancelled = false
    void listBackupCommitsAction(remote.id).then((result) => {
      if (cancelled) return
      if (!result.ok) return setError(result.error)
      setCommits(result.data)
      setSelected(result.data[0]?.oid ?? null)
    })
    return () => {
      cancelled = true
    }
  }, [remote])

  const restore = async () => {
    if (!remote || !selected) return
    setRestoring(true)
    const result = await restoreBackupAction(remote.id, selected)
    setRestoring(false)
    if (!result.ok) return void toast.error(result.error)
    toast.success(describeSummary(result.data) || 'Restore finished')
    router.refresh()
    if (result.data.warnings.length) setWarnings(result.data.warnings)
    else onOpenChange(false)
  }

  return (
    <Dialog open={remote !== null} onOpenChange={(open) => !restoring && onOpenChange(open)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Restore from {remote?.name}</DialogTitle>
          <DialogDescription>
            Pick a backup. Items with the same slug (media: same file name) are overwritten, missing
            ones are created. Nothing is deleted.
          </DialogDescription>
        </DialogHeader>

        {warnings.length > 0 ? (
          <div className="flex max-h-72 flex-col gap-2 overflow-y-auto rounded-lg bg-muted p-3 text-sm">
            <p className="flex items-center gap-2 font-medium">
              <AlertTriangleIcon className="size-4 text-warning" /> Restored, with {warnings.length}{' '}
              warning(s)
            </p>
            <ul className="list-disc pl-5 text-muted-foreground">
              {warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </div>
        ) : error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : commits === null ? (
          <div className="flex flex-col gap-2">
            {[0, 1, 2].map((key) => (
              <Skeleton key={key} className="h-12" />
            ))}
          </div>
        ) : commits.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            There are no backups on branch “{remote?.branch}” yet.
          </p>
        ) : (
          <div role="radiogroup" className="flex max-h-80 flex-col gap-1 overflow-y-auto">
            {commits.map((commit, index) => (
              <button
                key={commit.oid}
                type="button"
                role="radio"
                aria-checked={selected === commit.oid}
                onClick={() => setSelected(commit.oid)}
                className={cn(
                  'flex items-center gap-3 rounded-lg px-3 py-2 text-left text-sm ring-1 ring-transparent transition-colors hover:bg-muted',
                  selected === commit.oid && 'bg-muted ring-foreground/15',
                )}
              >
                <HistoryIcon className="size-4 shrink-0 text-muted-foreground" />
                <span className="grid min-w-0 flex-1">
                  <span className="truncate font-medium">
                    {commit.message}
                    {index === 0 && (
                      <span className="ml-2 text-xs text-muted-foreground">latest</span>
                    )}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    <LocalTime value={commit.date} relative /> · {commit.author} ·{' '}
                    <span className="font-mono">{commit.oid.slice(0, 7)}</span>
                  </span>
                </span>
                {selected === commit.oid && <CheckIcon className="size-4 shrink-0" />}
              </button>
            ))}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" disabled={restoring} onClick={() => onOpenChange(false)}>
            {warnings.length ? 'Close' : 'Cancel'}
          </Button>
          {!warnings.length && (
            <Button disabled={!selected || restoring} onClick={restore}>
              {restoring && <Spinner />} Restore this backup
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
