'use client'

import { CheckIcon, FileTextIcon, NewspaperIcon, SearchIcon } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import { searchLinkTargetsAction } from '@/admin/actions/documents'
import type { LinkTarget } from '@/admin/services/links'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'

import { isSafeLinkUrl, type LinkFields } from '../nodes/link-node'

type Selected = { relationTo: 'posts' | 'pages'; id: number; title: string }

function initialSelected(fields: LinkFields | null): Selected | null {
  const doc = fields?.linkType === 'internal' ? fields.doc : null
  if (!doc) return null
  const value = doc.value
  return typeof value === 'object'
    ? { relationTo: doc.relationTo, id: value.id, title: value.title || `#${value.id}` }
    : {
        relationTo: doc.relationTo,
        id: value,
        title: `${doc.relationTo === 'posts' ? 'Post' : 'Page'} #${value}`,
      }
}

interface LinkDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Fields of the link under the cursor, or null when creating one. */
  initial: LinkFields | null
  onSubmit: (fields: LinkFields) => void
  onRemove: () => void
}

export function LinkDialog({ open, onOpenChange, ...props }: LinkDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {/* The popup unmounts when closed, so each opening starts from `initial`. */}
        <LinkForm onClose={() => onOpenChange(false)} {...props} />
      </DialogContent>
    </Dialog>
  )
}

function LinkForm({
  initial,
  onSubmit,
  onRemove,
  onClose,
}: Omit<LinkDialogProps, 'open' | 'onOpenChange'> & { onClose: () => void }) {
  const id = useId()
  const [tab, setTab] = useState<'custom' | 'internal'>(
    initial?.linkType === 'internal' ? 'internal' : 'custom',
  )
  const [url, setUrl] = useState(initial?.linkType === 'custom' ? (initial.url ?? '') : '')
  const [newTab, setNewTab] = useState(initial?.newTab ?? false)
  const [selected, setSelected] = useState<Selected | null>(() => initialSelected(initial))
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<LinkTarget[]>([])
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const requestRef = useRef(0)

  useEffect(() => {
    if (tab !== 'internal') return
    const request = ++requestRef.current
    const handle = setTimeout(async () => {
      setSearching(true)
      const result = await searchLinkTargetsAction(query)
      if (request !== requestRef.current) return
      setSearching(false)
      setResults(result.ok ? result.data : [])
    }, 200)
    return () => clearTimeout(handle)
  }, [tab, query])

  const submit = () => {
    if (tab === 'custom') {
      const value = url.trim()
      if (!value) return setError('Enter a URL.')
      // Bare domains are a common paste; assume https.
      const normalized = /^[a-z][a-z0-9+.-]*:|^[/#]/i.test(value) ? value : `https://${value}`
      if (!isSafeLinkUrl(normalized))
        return setError('Use an http(s), mailto or tel URL, a /path or an #anchor.')
      onSubmit({ linkType: 'custom', url: normalized, newTab })
    } else {
      if (!selected) return setError('Choose a post or page.')
      onSubmit({
        linkType: 'internal',
        newTab,
        doc: { relationTo: selected.relationTo, value: { id: selected.id, title: selected.title } },
      })
    }
    onClose()
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{initial ? 'Edit link' : 'Insert link'}</DialogTitle>
        <DialogDescription>Link to a web address or to another post or page.</DialogDescription>
      </DialogHeader>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <Tabs
          value={tab}
          onValueChange={(value) => {
            setTab(value as typeof tab)
            setError(null)
          }}
        >
          <TabsList className="w-full">
            <TabsTrigger value="custom">Web address</TabsTrigger>
            <TabsTrigger value="internal">Post or page</TabsTrigger>
          </TabsList>
          <TabsContent value="custom" className="pt-2">
            <Field data-invalid={Boolean(error) || undefined}>
              <FieldLabel htmlFor={`${id}-url`}>URL</FieldLabel>
              <Input
                id={`${id}-url`}
                autoFocus
                value={url}
                inputMode="url"
                placeholder="https://example.com"
                aria-invalid={Boolean(error) || undefined}
                onChange={(event) => {
                  setUrl(event.target.value)
                  setError(null)
                }}
              />
              {error && <FieldDescription className="text-destructive">{error}</FieldDescription>}
            </Field>
          </TabsContent>
          <TabsContent value="internal" className="flex flex-col gap-2 pt-2">
            <InputGroup>
              <InputGroupAddon>
                <SearchIcon />
              </InputGroupAddon>
              <InputGroupInput
                placeholder="Search posts and pages"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              {searching && (
                <InputGroupAddon align="inline-end">
                  <Spinner />
                </InputGroupAddon>
              )}
            </InputGroup>
            <div
              className="flex max-h-56 flex-col gap-0.5 overflow-y-auto"
              role="listbox"
              aria-label="Link targets"
            >
              {results.length === 0 && !searching && (
                <p className="py-6 text-center text-sm text-muted-foreground">Nothing found.</p>
              )}
              {results.map((target) => {
                const isSelected =
                  selected?.relationTo === target.relationTo && selected.id === target.id
                const Icon = target.relationTo === 'posts' ? NewspaperIcon : FileTextIcon
                return (
                  <button
                    key={`${target.relationTo}-${target.id}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      setSelected({
                        relationTo: target.relationTo,
                        id: target.id,
                        title: target.title,
                      })
                      setError(null)
                    }}
                    className={cn(
                      'flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted',
                      isSelected && 'bg-muted',
                    )}
                  >
                    <Icon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {target.title || 'Untitled'}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        /{target.slug}
                      </span>
                    </span>
                    {isSelected && <CheckIcon className="size-4 text-primary" />}
                  </button>
                )
              })}
            </div>
            {selected &&
              !results.some(
                (r) => r.relationTo === selected.relationTo && r.id === selected.id,
              ) && <p className="text-xs text-muted-foreground">Linked to: {selected.title}</p>}
            {error && <p className="text-sm text-destructive">{error}</p>}
          </TabsContent>
        </Tabs>
        <Field orientation="horizontal">
          <Switch id={`${id}-tab`} checked={newTab} onCheckedChange={setNewTab} />
          <FieldLabel htmlFor={`${id}-tab`}>Open in a new tab</FieldLabel>
        </Field>
        <DialogFooter>
          {initial && (
            <Button
              type="button"
              variant="destructive"
              className="sm:mr-auto"
              onClick={() => {
                onRemove()
                onClose()
              }}
            >
              Remove link
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">{initial ? 'Update' : 'Insert'}</Button>
        </DialogFooter>
      </form>
    </>
  )
}
