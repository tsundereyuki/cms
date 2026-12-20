'use client'

import {
  CloudUploadIcon,
  GitBranchIcon,
  GitForkIcon,
  HistoryIcon,
  PencilIcon,
  PlugZapIcon,
  PlusIcon,
  Trash2Icon,
} from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'

import {
  backupGitRemoteAction,
  deleteGitRemoteAction,
  testGitRemoteAction,
} from '@/admin/actions/git'
import type { GitRemoteSummary } from '@/admin/services/git/remotes'
import { LocalTime } from '@/components/local-time'
import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import { Spinner } from '@/components/ui/spinner'

import { ConfirmDialog } from './confirm-dialog'
import { GitRemoteDialog } from './git-remote-dialog'
import { GitRestoreDialog } from './git-restore-dialog'

const STATUS_BADGE = {
  success: { label: 'Pushed', variant: 'success-light' },
  unchanged: { label: 'Up to date', variant: 'info-light' },
  error: { label: 'Failed', variant: 'destructive-light' },
} as const

function RemoteCard({
  remote,
  onEdit,
  onDelete,
  onRestore,
  onChanged,
}: {
  remote: GitRemoteSummary
  onEdit: () => void
  onDelete: () => void
  onRestore: () => void
  onChanged: () => void
}) {
  const [busy, setBusy] = useState<'backup' | 'test' | null>(null)
  const status = remote.lastStatus ? STATUS_BADGE[remote.lastStatus] : null

  const backup = async () => {
    setBusy('backup')
    const result = await backupGitRemoteAction(remote.id)
    setBusy(null)
    if (result.ok) toast.success(result.data.message)
    else toast.error(result.error)
    onChanged()
  }
  const test = async () => {
    setBusy('test')
    const result = await testGitRemoteAction(remote.id)
    setBusy(null)
    if (result.ok) toast.success(result.data)
    else toast.error(result.error)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {remote.name}
          {status && (
            <Badge variant={status.variant} size="sm">
              {status.label}
            </Badge>
          )}
        </CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="truncate font-mono text-xs">{remote.url}</span>
          <span className="inline-flex items-center gap-1 text-xs">
            <GitBranchIcon className="size-3" /> {remote.branch}
          </span>
          {!remote.hasToken && <span className="text-xs">No token</span>}
          {remote.autoBackup && <span className="text-xs">Auto backup on</span>}
        </CardDescription>
        <CardAction className="flex gap-1">
          <Button variant="ghost" size="icon-sm" aria-label="Edit remote" onClick={onEdit}>
            <PencilIcon />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Delete remote" onClick={onDelete}>
            <Trash2Icon />
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 text-xs text-muted-foreground">
          {remote.lastBackupAt ? (
            <>
              Last backup <LocalTime value={remote.lastBackupAt} relative />
              {remote.lastCommit && (
                <span className="ml-2 font-mono">{remote.lastCommit.slice(0, 7)}</span>
              )}
              {remote.lastMessage && (
                <p className={remote.lastStatus === 'error' ? 'mt-1 text-destructive' : 'mt-1'}>
                  {remote.lastMessage}
                </p>
              )}
            </>
          ) : (
            'Never backed up'
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={busy !== null} onClick={onRestore}>
            <HistoryIcon /> Restore
          </Button>
          <Button variant="outline" size="sm" disabled={busy !== null} onClick={test}>
            {busy === 'test' ? <Spinner /> : <PlugZapIcon />} Test
          </Button>
          <Button size="sm" disabled={busy !== null} onClick={backup}>
            {busy === 'backup' ? <Spinner /> : <CloudUploadIcon />} Back up now
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

export function GitRemotes({ remotes, max }: { remotes: GitRemoteSummary[]; max: number }) {
  const router = useRouter()
  const [editing, setEditing] = useState<GitRemoteSummary | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [deleting, setDeleting] = useState<GitRemoteSummary | null>(null)
  const [restoring, setRestoring] = useState<GitRemoteSummary | null>(null)
  const atLimit = remotes.length >= max

  const openDialog = (remote: GitRemoteSummary | null) => {
    setEditing(remote)
    setDialogOpen(true)
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {remotes.length} of {max} remotes
        </p>
        <Button size="sm" disabled={atLimit} onClick={() => openDialog(null)}>
          <PlusIcon /> Add remote
        </Button>
      </div>

      {remotes.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <GitForkIcon />
            </EmptyMedia>
            <EmptyTitle>No remotes yet</EmptyTitle>
            <EmptyDescription>
              Add a git repository (GitHub, GitLab, Gitea…) to back up your writing to.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" onClick={() => openDialog(null)}>
              <PlusIcon /> Add remote
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="flex flex-col gap-3">
          <AnimatePresence initial={false}>
            {remotes.map((remote) => (
              <motion.div
                key={remote.id}
                layout
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.97 }}
              >
                <RemoteCard
                  remote={remote}
                  onEdit={() => openDialog(remote)}
                  onDelete={() => setDeleting(remote)}
                  onRestore={() => setRestoring(remote)}
                  onChanged={() => router.refresh()}
                />
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}

      <GitRemoteDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        remote={editing}
        onSaved={() => router.refresh()}
      />
      <GitRestoreDialog
        key={restoring?.id ?? 'closed'}
        remote={restoring}
        onOpenChange={(open) => !open && setRestoring(null)}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete ${deleting?.name ?? 'remote'}?`}
        description="The remote and its saved token are removed from the CMS. The repository itself is not touched."
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          if (!deleting) return
          const result = await deleteGitRemoteAction(deleting.id)
          if (!result.ok) {
            toast.error(result.error)
            return false
          }
          toast.success('Remote deleted')
          router.refresh()
        }}
      />
    </div>
  )
}
