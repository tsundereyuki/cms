'use client'

import { Badge } from '@/components/reui/badge'
import type { DocumentStatus } from '@/admin/services/documents'
import { LocalTime, useHydrated } from '@/components/local-time'
import { formatDate } from '@/lib/format'

const LABELS = {
  draft: 'Draft',
  scheduled: 'Scheduled',
  published: 'Published',
  archived: 'Archived',
} as const

const VARIANTS = {
  draft: 'secondary',
  scheduled: 'info-light',
  published: 'success-light',
  archived: 'outline',
} as const

export function StatusBadge({ status, showDetail = false }: { status: DocumentStatus; showDetail?: boolean }) {
  const when = status.goesLiveAt ?? status.scheduledPublishAt
  const hydrated = useHydrated()
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Badge variant={VARIANTS[status.state]} title={when && hydrated ? `Goes live ${formatDate(when)}` : undefined}>
        <span aria-hidden className="size-1.5 rounded-full bg-current opacity-80" />
        {LABELS[status.state]}
      </Badge>
      {status.hasUnpublishedChanges && (
        <Badge variant="warning-light" title="This document has edits that are not published yet">
          Changes
        </Badge>
      )}
      {showDetail && when && <LocalTime value={when} className="text-xs text-muted-foreground" />}
    </span>
  )
}
