'use client'

import { CheckIcon, ImageIcon, ImageUpIcon, SearchIcon } from 'lucide-react'
import { useCallback, useEffect, useId, useMemo, useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'

import { listMediaAction, uploadMediaAction } from '@/admin/actions/media'
import type { MediaSummary } from '@/admin/services/media'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { formatBytes } from '@/lib/format'
import { cn } from '@/lib/utils'

const PAGE_SIZE = 24
const ACCEPT = 'image/jpeg,image/png,image/webp,image/avif,image/gif'

function altFromFilename(name: string): string {
  return name
    .replace(/\.[^.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .trim()
}

export function MediaPickerDialog({
  open,
  onOpenChange,
  onSelect,
  title = 'Choose an image',
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSelect: (media: MediaSummary) => void
  title?: string
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-3xl">
        {/* The popup unmounts when closed, so each opening starts with a fresh search. */}
        <PickerBody
          title={title}
          onCancel={() => onOpenChange(false)}
          onChoose={(media) => {
            onSelect(media)
            onOpenChange(false)
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

function PickerBody({
  title,
  onCancel,
  onChoose,
}: {
  title: string
  onCancel: () => void
  onChoose: (media: MediaSummary) => void
}) {
  const [tab, setTab] = useState<'library' | 'upload'>('library')
  const [query, setQuery] = useState('')
  const [rows, setRows] = useState<MediaSummary[]>([])
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<MediaSummary | null>(null)
  const requestRef = useRef(0)

  const load = useCallback(async (q: string, nextPage: number) => {
    const request = ++requestRef.current
    setLoading(true)
    const result = await listMediaAction({ q, page: nextPage, limit: PAGE_SIZE })
    if (request !== requestRef.current) return
    setLoading(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    setRows((current) => (nextPage === 1 ? result.data.rows : [...current, ...result.data.rows]))
    setPage(result.data.page)
    setTotalPages(result.data.totalPages)
  }, [])

  useEffect(() => {
    const handle = setTimeout(() => void load(query, 1), query ? 250 : 0)
    return () => clearTimeout(handle)
  }, [query, load])

  const choose = onChoose

  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          Pick an image from the media library or upload a new one.
        </DialogDescription>
      </DialogHeader>
      <Tabs
        value={tab}
        onValueChange={(value) => setTab(value as typeof tab)}
        className="min-h-0 flex-1"
      >
        <TabsList>
          <TabsTrigger value="library">
            <ImageIcon />
            Library
          </TabsTrigger>
          <TabsTrigger value="upload">
            <ImageUpIcon />
            Upload
          </TabsTrigger>
        </TabsList>
        <TabsContent value="library" className="flex min-h-0 flex-col gap-3">
          <InputGroup>
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput
              placeholder="Search by alt text, caption or filename"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {loading && (
              <InputGroupAddon align="inline-end">
                <Spinner />
              </InputGroupAddon>
            )}
          </InputGroup>
          <div className="-mx-1 min-h-64 overflow-y-auto px-1">
            {rows.length === 0 && loading ? (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {Array.from({ length: 8 }, (_, i) => (
                  <Skeleton key={i} className="aspect-4/3 rounded-lg" />
                ))}
              </div>
            ) : rows.length === 0 ? (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <ImageIcon />
                  </EmptyMedia>
                  <EmptyTitle>{query ? 'No matching images' : 'No images yet'}</EmptyTitle>
                  <EmptyDescription>
                    {query ? 'Try a different search.' : 'Upload your first image to get started.'}
                  </EmptyDescription>
                </EmptyHeader>
                <Button variant="outline" size="sm" onClick={() => setTab('upload')}>
                  <ImageUpIcon />
                  Upload an image
                </Button>
              </Empty>
            ) : (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {rows.map((media) => {
                  const isSelected = selected?.id === media.id
                  return (
                    <button
                      key={media.id}
                      type="button"
                      onClick={() => setSelected(media)}
                      onDoubleClick={() => choose(media)}
                      className={cn(
                        'group relative overflow-hidden rounded-lg bg-muted text-left ring-1 ring-foreground/10 outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                        isSelected && 'ring-2 ring-primary',
                      )}
                      aria-pressed={isSelected}
                      title={media.alt || media.filename}
                    >
                      {media.thumbnailUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element -- same-origin Payload file route
                        <img
                          src={media.thumbnailUrl}
                          alt={media.alt}
                          loading="lazy"
                          className="aspect-4/3 w-full object-cover transition-transform group-hover:scale-[1.02]"
                        />
                      ) : (
                        <div className="flex aspect-4/3 items-center justify-center">
                          <ImageIcon className="text-muted-foreground" />
                        </div>
                      )}
                      <span className="absolute inset-x-0 bottom-0 truncate bg-linear-to-t from-black/70 to-transparent px-2 pt-4 pb-1 text-xs text-white">
                        {media.alt || media.filename}
                      </span>
                      {isSelected && (
                        <span className="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                          <CheckIcon className="size-3.5" />
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            )}
            {page < totalPages && (
              <div className="mt-3 flex justify-center">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={loading}
                  onClick={() => void load(query, page + 1)}
                >
                  {loading && <Spinner />}
                  Load more
                </Button>
              </div>
            )}
          </div>
        </TabsContent>
        <TabsContent value="upload">
          <UploadForm onUploaded={choose} />
        </TabsContent>
      </Tabs>
      {tab === 'library' && (
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button disabled={!selected} onClick={() => selected && choose(selected)}>
            Insert
          </Button>
        </DialogFooter>
      )}
    </>
  )
}

function UploadForm({ onUploaded }: { onUploaded: (media: MediaSummary) => void }) {
  const inputId = useId()
  const [file, setFile] = useState<File | null>(null)
  const [alt, setAlt] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [pending, startTransition] = useTransition()

  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file])
  useEffect(() => () => (preview ? URL.revokeObjectURL(preview) : undefined), [preview])

  const pick = (next: File | undefined) => {
    if (!next) return
    setFile(next)
    setAlt(altFromFilename(next.name))
    setError(null)
  }

  const submit = () => {
    if (!file) return
    const data = new FormData()
    data.set('file', file)
    data.set('alt', alt)
    startTransition(async () => {
      const result = await uploadMediaAction(data)
      if (!result.ok) {
        setError(result.fieldErrors?.alt ?? result.error)
        return
      }
      toast.success('Image uploaded')
      onUploaded(result.data)
    })
  }

  return (
    <div className="flex flex-col gap-4">
      <label
        htmlFor={inputId}
        onDragOver={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault()
          setDragging(false)
          pick(event.dataTransfer.files[0])
        }}
        className={cn(
          'flex min-h-48 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-4 text-center transition-colors hover:bg-muted/50',
          dragging && 'border-primary bg-primary/5',
        )}
      >
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element -- local object URL preview
          <img src={preview} alt="" className="max-h-56 rounded-lg object-contain" />
        ) : (
          <>
            <div className="flex size-10 items-center justify-center rounded-full bg-muted">
              <ImageUpIcon className="size-5 text-muted-foreground" />
            </div>
            <p className="font-medium">Drop an image here or click to browse</p>
            <p className="text-xs text-muted-foreground">JPEG, PNG, WebP, AVIF or GIF</p>
          </>
        )}
        {file && (
          <p className="text-xs text-muted-foreground">
            {file.name} · {formatBytes(file.size)}
          </p>
        )}
        <input
          id={inputId}
          type="file"
          accept={ACCEPT}
          className="sr-only"
          onChange={(event) => pick(event.target.files?.[0])}
        />
      </label>
      <Field data-invalid={Boolean(error) || undefined}>
        <FieldLabel htmlFor={`${inputId}-alt`}>Alt text</FieldLabel>
        <Input
          id={`${inputId}-alt`}
          value={alt}
          onChange={(event) => setAlt(event.target.value)}
          aria-invalid={Boolean(error) || undefined}
          placeholder="Describe the image for screen readers"
        />
        <FieldDescription className={cn(error && 'text-destructive')}>
          {error ?? 'Required. Describe what the image shows.'}
        </FieldDescription>
      </Field>
      <div className="flex justify-end">
        <Button disabled={!file || !alt.trim() || pending} onClick={submit}>
          {pending && <Spinner />}
          Upload and insert
        </Button>
      </div>
    </div>
  )
}
