'use client'

import { HistoryIcon, RotateCcwIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { listVersionsAction, restoreVersionAction } from '@/admin/actions/documents'
import type { DocumentCollection } from '@/admin/schemas'
import type { VersionSummary } from '@/admin/services/documents'
import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { LocalTime } from '@/components/local-time'

import { ConfirmDialog } from '../confirm-dialog'

export function VersionsSheet({
  open,
  onOpenChange,
  collection,
  id,
  dirty,
  onRestored,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  collection: DocumentCollection
  id: number
  dirty: boolean
  onRestored: () => void
}) {
  const [versions, setVersions] = useState<VersionSummary[] | null>(null)
  const [confirm, setConfirm] = useState<VersionSummary | null>(null)

  useEffect(() => {
    if (!open) return
    let active = true
    void listVersionsAction(collection, id).then((result) => {
      if (!active) return
      if (result.ok) setVersions(result.data)
      else {
        toast.error(result.error)
        setVersions([])
      }
    })
    return () => {
      active = false
    }
  }, [open, collection, id])

  // Show the loading state again on the next opening.
  const handleOpenChange = (next: boolean) => {
    if (!next) setVersions(null)
    onOpenChange(next)
  }

  const restore = async (version: VersionSummary) => {
    const result = await restoreVersionAction(collection, id, version.id)
    if (!result.ok) {
      toast.error(result.error)
      return false
    }
    toast.success('Version restored as a draft')
    setConfirm(null)
    handleOpenChange(false)
    onRestored()
  }

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent className="w-full sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Version history</SheetTitle>
          <SheetDescription>Restoring a version loads it as a new draft. The live version changes only when you publish.</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-1 overflow-y-auto px-4 pb-4">
          {versions === null ? (
            Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-14 rounded-lg" />)
          ) : versions.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <HistoryIcon />
                </EmptyMedia>
                <EmptyTitle>No versions yet</EmptyTitle>
                <EmptyDescription>Each save creates a version you can come back to.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            versions.map((version) => (
              <div key={version.id} className="flex items-center gap-3 rounded-lg border px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{version.title || 'Untitled'}</p>
                  <LocalTime value={version.updatedAt} relative className="block text-xs text-muted-foreground" />
                </div>
                {version.latest && (
                  <Badge variant="info-light" size="sm">
                    Current
                  </Badge>
                )}
                <Badge variant={version.status === 'published' ? 'success-light' : 'secondary'} size="sm">
                  {version.status === 'published' ? 'Published' : 'Draft'}
                </Badge>
                {!version.latest && (
                  <Button size="icon-sm" variant="ghost" onClick={() => setConfirm(version)} aria-label="Restore this version">
                    <RotateCcwIcon />
                  </Button>
                )}
              </div>
            ))
          )}
        </div>
      </SheetContent>
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(next) => !next && setConfirm(null)}
        title="Restore this version?"
        description={
          dirty
            ? 'Your unsaved edits will be discarded. The restored version becomes the current draft.'
            : 'The restored version becomes the current draft. Publish it to make it live.'
        }
        confirmLabel="Restore"
        onConfirm={() => (confirm ? restore(confirm) : undefined)}
      />
    </Sheet>
  )
}
