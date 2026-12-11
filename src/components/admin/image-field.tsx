'use client'

import { ImageIcon, ImagePlusIcon, RefreshCwIcon, XIcon } from 'lucide-react'
import { useState } from 'react'

import type { MediaSummary } from '@/admin/services/media'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { MediaPickerDialog } from './media-picker-dialog'

/** Single image relation: preview, choose/replace from the library (or upload), remove. */
export function ImageField({
  value,
  media,
  onChange,
  label = 'image',
  invalid,
  className,
}: {
  value: number | null
  /** Known media summaries (from the server and from picks in this session). */
  media: ReadonlyMap<number, MediaSummary>
  onChange: (value: number | null, media?: MediaSummary) => void
  label?: string
  invalid?: boolean
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const current = value === null ? null : (media.get(value) ?? null)

  return (
    <div className={className}>
      {value === null ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={cn(
            'flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed text-sm text-muted-foreground transition-colors outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50',
            invalid && 'border-destructive',
          )}
        >
          <ImagePlusIcon className="size-5" />
          Choose {label}
        </button>
      ) : (
        <div className="group relative overflow-hidden rounded-lg bg-muted ring-1 ring-foreground/10">
          {current?.thumbnailUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- same-origin Payload file route
            <img src={current.thumbnailUrl} alt={current.alt} className="aspect-video w-full object-cover" />
          ) : (
            <div className="flex aspect-video items-center justify-center text-sm text-muted-foreground">
              <ImageIcon className="mr-2 size-4" />
              Image #{value}
            </div>
          )}
          <div className="absolute top-2 right-2 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            <Button size="icon-sm" variant="secondary" onClick={() => setOpen(true)}>
              <RefreshCwIcon />
              <span className="sr-only">Replace {label}</span>
            </Button>
            <Button size="icon-sm" variant="secondary" onClick={() => onChange(null)}>
              <XIcon />
              <span className="sr-only">Remove {label}</span>
            </Button>
          </div>
          {current?.alt && (
            <p className="truncate border-t bg-background px-2 py-1 text-xs text-muted-foreground">{current.alt}</p>
          )}
        </div>
      )}
      <MediaPickerDialog
        open={open}
        onOpenChange={setOpen}
        title={`Choose ${label}`}
        onSelect={(picked) => onChange(picked.id, picked)}
      />
    </div>
  )
}
