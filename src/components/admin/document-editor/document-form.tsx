'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CalendarClockIcon,
  ChevronDownIcon,
  CircleOffIcon,
  HistoryIcon,
  MoreHorizontalIcon,
  SendIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, useTransition } from 'react'
import { Controller, useForm, useWatch, type Path, type Resolver } from 'react-hook-form'
import { toast } from 'sonner'

import {
  cancelScheduleAction,
  deleteDocumentsAction,
  saveDocumentAction,
  setArchivedAction,
  unpublishDocumentAction,
} from '@/admin/actions/documents'
import type { ActionResult } from '@/admin/result'
import {
  pageFormSchema,
  postFormSchema,
  type DocumentCollection,
  type PageFormValues,
  type PostFormValues,
} from '@/admin/schemas'
import type { DocumentForEdit } from '@/admin/services/documents'
import type { MediaSummary } from '@/admin/services/media'
import type { Option } from '@/admin/services/taxonomies'
import { RichTextEditor } from '@/components/editor/rich-text-editor'
import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
import { ButtonGroup } from '@/components/ui/button-group'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Kbd } from '@/components/ui/kbd'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { slugify } from '@/lib/slug'
import { cn } from '@/lib/utils'
import { LocalTime } from '@/components/local-time'

import { ConfirmDialog } from '../confirm-dialog'
import { DateTimePicker } from '../date-time-picker'
import { ImageField } from '../image-field'
import { OptionMultiSelect } from '../option-multi-select'
import { StatusBadge } from '../status-badge'
import { ScheduleDialog, type ScheduleType } from './schedule-dialog'
import { VersionsSheet } from './versions-sheet'

/** One form shape for both collections; the schema strips the fields a collection does not have. */
type FormShape = PostFormValues & Pick<PageFormValues, 'summary' | 'heroImage'>

const EMPTY_SEO = { title: '', description: '', image: null, canonicalUrl: '' }

function toFormShape(collection: DocumentCollection, values?: PostFormValues | PageFormValues): FormShape {
  const base: FormShape = {
    title: '',
    slug: '',
    excerpt: '',
    summary: '',
    content: null,
    featuredImage: null,
    heroImage: null,
    author: null,
    categories: [],
    tags: [],
    featured: false,
    publishedAt: null,
    seo: EMPTY_SEO,
  }
  return { ...base, ...(values as Partial<FormShape>), seo: { ...EMPTY_SEO, ...values?.seo } }
}

export interface DocumentFormProps {
  collection: DocumentCollection
  doc: DocumentForEdit<PostFormValues | PageFormValues> | null
  authors?: Option[]
  categories?: Option[]
  tags?: Option[]
  /** Author preselected on new posts (the signed-in user's author profile, if any). */
  defaultAuthor?: number | null
}

export function DocumentForm({ collection, doc, authors = [], categories = [], tags = [], defaultAuthor = null }: DocumentFormProps) {
  const router = useRouter()
  const isPost = collection === 'posts'
  const noun = isPost ? 'post' : 'page'
  const id = doc?.id ?? null

  const defaultValues = useMemo(() => {
    const values = toFormShape(collection, doc?.values)
    if (!doc && isPost) values.author = defaultAuthor
    return values
  }, [collection, doc, isPost, defaultAuthor])

  const form = useForm<FormShape>({
    resolver: zodResolver(isPost ? postFormSchema : pageFormSchema) as unknown as Resolver<FormShape>,
    defaultValues,
    mode: 'onTouched',
  })
  const { control, register, formState, handleSubmit, reset, setError, setValue, getValues } = form
  const { isDirty, errors } = formState

  const [media, setMedia] = useState<Map<number, MediaSummary>>(() => new Map((doc?.media ?? []).map((m) => [m.id, m])))
  const [categoryOptions, setCategoryOptions] = useState(categories)
  const [tagOptions, setTagOptions] = useState(tags)
  const [editorKey, setEditorKey] = useState(0)
  const [saving, setSaving] = useState<null | 'draft' | 'publish'>(null)
  const [busy, startBusy] = useTransition()
  const [scheduleOpen, setScheduleOpen] = useState<ScheduleType | null>(null)
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [confirm, setConfirm] = useState<null | 'delete' | 'unpublish' | 'archive'>(null)
  const reloadRef = useRef(false)

  const rememberMedia = useCallback((summary?: MediaSummary) => {
    if (summary) setMedia((current) => new Map(current).set(summary.id, summary))
  }, [])

  // After a restore the server sends new values: load them into the form and the editor.
  useEffect(() => {
    if (!reloadRef.current || !doc) return
    reloadRef.current = false
    reset(toFormShape(collection, doc.values))
    setMedia((current) => {
      const next = new Map(current)
      for (const m of doc.media) next.set(m.id, m)
      return next
    })
    setEditorKey((k) => k + 1)
  }, [doc, collection, reset])

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    if (!isDirty) return
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [isDirty])

  const applyFieldErrors = (result: Extract<ActionResult<unknown>, { ok: false }>) => {
    const entries = Object.entries(result.fieldErrors ?? {})
    for (const [path, message] of entries) setError(path as Path<FormShape>, { type: 'server', message })
    toast.error(entries.length ? 'Some fields need attention.' : result.error, {
      description: entries.length ? result.error : undefined,
    })
  }

  const save = (intent: 'draft' | 'publish') =>
    new Promise<boolean>((resolve) => {
      void handleSubmit(
        async (values) => {
          setSaving(intent)
          const result = await saveDocumentAction(collection, id, values, intent)
          setSaving(null)
          if (!result.ok) {
            applyFieldErrors(result)
            return resolve(false)
          }
          // Keep what is on screen and mark it clean; the editor keeps its own state.
          reset(getValues(), { keepValues: true })
          toast.success(intent === 'publish' ? `${isPost ? 'Post' : 'Page'} published` : 'Draft saved')
          if (id === null) router.replace(`/admin/${collection}/${result.data.id}`)
          else router.refresh()
          resolve(true)
        },
        () => {
          toast.error('Some fields need attention.')
          resolve(false)
        },
      )()
    })

  const onSaveShortcut = useEffectEvent(() => void save('draft'))
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 's' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        onSaveShortcut()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const run = (fn: () => Promise<ActionResult<unknown>>, success: string, after?: () => void) =>
    new Promise<boolean>((resolve) =>
      startBusy(async () => {
        const result = await fn()
        if (!result.ok) {
          toast.error(result.error)
          return resolve(false)
        }
        toast.success(success)
        if (after) after()
        else router.refresh()
        resolve(true)
      }),
    )

  const title = useWatch({ control, name: 'title' })
  const slug = useWatch({ control, name: 'slug' })
  const excerpt = useWatch({ control, name: isPost ? 'excerpt' : 'summary' })
  const seoTitle = useWatch({ control, name: 'seo.title' })
  const seoDescription = useWatch({ control, name: 'seo.description' })
  const effectiveSlug = slug || slugify(title)

  const status = doc?.status
  const isLive = status?.state === 'published' || (status?.state === 'scheduled' && status.goesLiveAt !== null)
  const isArchived = status?.state === 'archived'
  const publishLabel = isArchived ? 'Restore & publish' : isLive || status?.hasUnpublishedChanges ? 'Publish changes' : 'Publish'
  const slugChanged = Boolean(doc?.publishedSlug && effectiveSlug && effectiveSlug !== doc.publishedSlug)

  return (
    <form
      className="flex flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault()
        void save('draft')
      }}
    >
      {/* Action bar */}
      <div className="sticky top-14 z-10 border-b bg-background/95 backdrop-blur supports-backdrop-filter:bg-background/80">
        <div className="mx-auto flex min-h-14 w-full max-w-7xl flex-wrap items-center gap-2 px-4 py-2 md:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <h1 className="truncate text-base font-semibold">{title || (id ? 'Untitled' : `New ${noun}`)}</h1>
            {status ? <StatusBadge status={status} /> : <Badge variant="secondary">New</Badge>}
            {isDirty && (
              <span className="hidden text-xs text-muted-foreground sm:inline" aria-live="polite">
                Unsaved changes
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button type="submit" variant="outline" disabled={saving !== null || busy}>
              {saving === 'draft' && <Spinner />}
              Save draft
              <Kbd className="hidden md:inline-flex">⌘S</Kbd>
            </Button>
            <ButtonGroup>
              <Button type="button" disabled={saving !== null || busy} onClick={() => void save('publish')}>
                {saving === 'publish' ? <Spinner /> : <SendIcon />}
                {publishLabel}
              </Button>
              {id !== null && (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={<Button type="button" size="icon" disabled={saving !== null || busy} aria-label="More publishing options" />}
                  >
                    <ChevronDownIcon />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    <DropdownMenuItem onClick={() => setScheduleOpen('publish')}>
                      <CalendarClockIcon />
                      Schedule publish…
                    </DropdownMenuItem>
                    {isLive && (
                      <DropdownMenuItem onClick={() => setScheduleOpen('unpublish')}>
                        <CalendarClockIcon />
                        Schedule unpublish…
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </ButtonGroup>
            {id !== null && (
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="icon" aria-label="More actions" />}>
                  <MoreHorizontalIcon />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem onClick={() => setVersionsOpen(true)}>
                    <HistoryIcon />
                    Version history
                  </DropdownMenuItem>
                  {isLive && (
                    <DropdownMenuItem onClick={() => setConfirm('unpublish')}>
                      <CircleOffIcon />
                      Unpublish
                    </DropdownMenuItem>
                  )}
                  {isArchived ? (
                    <DropdownMenuItem
                      onClick={() => void run(() => setArchivedAction(collection, id, false), `${isPost ? 'Post' : 'Page'} restored as a draft`)}
                    >
                      <ArchiveRestoreIcon />
                      Unarchive
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem onClick={() => setConfirm('archive')}>
                      <ArchiveIcon />
                      Archive
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onClick={() => setConfirm('delete')}>
                    <Trash2Icon />
                    Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
      </div>

      <div className="mx-auto grid w-full max-w-7xl flex-1 gap-6 p-4 md:p-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* Main column */}
        <div className="flex min-w-0 flex-col gap-5">
          <FieldGroup className="gap-4">
            <Field data-invalid={Boolean(errors.title) || undefined}>
              <FieldLabel htmlFor="title" className="sr-only">
                Title
              </FieldLabel>
              <Input
                id="title"
                autoFocus={id === null}
                placeholder={`${isPost ? 'Post' : 'Page'} title`}
                aria-invalid={Boolean(errors.title) || undefined}
                className="h-auto border-none bg-transparent px-0 py-1 text-3xl font-semibold tracking-tight shadow-none focus-visible:ring-0 md:text-4xl dark:bg-transparent"
                {...register('title')}
              />
              <FieldError errors={[errors.title]} />
            </Field>
            <Field data-invalid={Boolean(errors.slug) || undefined}>
              <FieldLabel htmlFor="slug">Slug</FieldLabel>
              <InputGroup>
                <InputGroupAddon className="text-muted-foreground">/{isPost ? 'posts' : ''}/</InputGroupAddon>
                <InputGroupInput
                  id="slug"
                  placeholder={slugify(title) || 'generated-from-title'}
                  aria-invalid={Boolean(errors.slug) || undefined}
                  {...register('slug')}
                />
                {slug && (
                  <InputGroupAddon align="inline-end">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label="Generate from title"
                      onClick={() => setValue('slug', '', { shouldDirty: true })}
                    >
                      <XIcon />
                    </Button>
                  </InputGroupAddon>
                )}
              </InputGroup>
              {errors.slug ? (
                <FieldError errors={[errors.slug]} />
              ) : slugChanged ? (
                <FieldDescription className="text-warning">
                  The live URL is /{doc?.publishedSlug}. Changing the slug breaks existing links after you publish.
                </FieldDescription>
              ) : (
                <FieldDescription>Leave empty to generate it from the title.</FieldDescription>
              )}
            </Field>
            <Field data-invalid={Boolean(errors.excerpt ?? errors.summary) || undefined}>
              <FieldLabel htmlFor="excerpt">{isPost ? 'Excerpt' : 'Summary'}</FieldLabel>
              <Textarea
                id="excerpt"
                rows={2}
                placeholder={isPost ? 'A short teaser shown in post lists and previews' : 'A short description of this page'}
                aria-invalid={Boolean(errors.excerpt ?? errors.summary) || undefined}
                {...register(isPost ? 'excerpt' : 'summary')}
              />
              <FieldDescription className="flex justify-between">
                <span>{errors.excerpt?.message ?? errors.summary?.message ?? 'Optional. Also the default SEO description.'}</span>
                <span className="tabular-nums">{(excerpt ?? '').length}/500</span>
              </FieldDescription>
            </Field>
          </FieldGroup>

          <Tabs defaultValue="content">
            <TabsList>
              <TabsTrigger value="content">Content</TabsTrigger>
              <TabsTrigger value="seo">
                SEO
                {errors.seo && <span className="size-1.5 rounded-full bg-destructive" aria-label="has errors" />}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="content" className="pt-2" keepMounted>
              <Controller
                control={control}
                name="content"
                render={({ field, fieldState }) => (
                  <>
                    <RichTextEditor
                      key={editorKey}
                      initialValue={field.value as never}
                      onChange={(value) => field.onChange(value)}
                      media={[...media.values()]}
                      invalid={fieldState.invalid}
                    />
                    {fieldState.error && <p className="mt-2 text-sm text-destructive">{fieldState.error.message}</p>}
                  </>
                )}
              />
            </TabsContent>
            <TabsContent value="seo" className="pt-2">
              <Card>
                <CardContent className="flex flex-col gap-5">
                  <SearchPreview
                    title={seoTitle || title || 'Untitled'}
                    description={seoDescription || excerpt || ''}
                    path={`/${isPost ? 'posts/' : ''}${effectiveSlug}`}
                  />
                  <FieldGroup>
                    <Field data-invalid={Boolean(errors.seo?.title) || undefined}>
                      <FieldLabel htmlFor="seo-title">Meta title</FieldLabel>
                      <Input id="seo-title" placeholder={title || 'Defaults to the title'} {...register('seo.title')} />
                      <FieldDescription className="flex justify-between">
                        <span>{errors.seo?.title?.message ?? 'Defaults to the title. Aim for under 60 characters.'}</span>
                        <span className={cn('tabular-nums', (seoTitle?.length ?? 0) > 60 && 'text-warning')}>{seoTitle?.length ?? 0}</span>
                      </FieldDescription>
                    </Field>
                    <Field data-invalid={Boolean(errors.seo?.description) || undefined}>
                      <FieldLabel htmlFor="seo-description">Meta description</FieldLabel>
                      <Textarea
                        id="seo-description"
                        rows={3}
                        placeholder={excerpt || 'Defaults to the excerpt'}
                        {...register('seo.description')}
                      />
                      <FieldDescription className="flex justify-between">
                        <span>{errors.seo?.description?.message ?? 'Aim for 120–160 characters.'}</span>
                        <span className={cn('tabular-nums', (seoDescription?.length ?? 0) > 160 && 'text-warning')}>
                          {seoDescription?.length ?? 0}
                        </span>
                      </FieldDescription>
                    </Field>
                    <Field>
                      <FieldLabel>Social image</FieldLabel>
                      <Controller
                        control={control}
                        name="seo.image"
                        render={({ field }) => (
                          <ImageField
                            className="max-w-sm"
                            label="social image"
                            value={field.value}
                            media={media}
                            onChange={(value, summary) => {
                              rememberMedia(summary)
                              field.onChange(value)
                            }}
                          />
                        )}
                      />
                      <FieldDescription>Defaults to the {isPost ? 'featured' : 'hero'} image. 1200×630 works best.</FieldDescription>
                    </Field>
                    <Field data-invalid={Boolean(errors.seo?.canonicalUrl) || undefined}>
                      <FieldLabel htmlFor="seo-canonical">Canonical URL</FieldLabel>
                      <Input
                        id="seo-canonical"
                        inputMode="url"
                        placeholder="https://"
                        aria-invalid={Boolean(errors.seo?.canonicalUrl) || undefined}
                        {...register('seo.canonicalUrl')}
                      />
                      {errors.seo?.canonicalUrl ? (
                        <FieldError errors={[errors.seo.canonicalUrl]} />
                      ) : (
                        <FieldDescription>Only if this content was first published elsewhere.</FieldDescription>
                      )}
                    </Field>
                  </FieldGroup>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </div>

        {/* Sidebar */}
        <aside className="flex flex-col gap-4 lg:sticky lg:top-32 lg:self-start">
          <Card size="sm">
            <CardHeader>
              <CardTitle>Publishing</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <Field data-invalid={Boolean(errors.publishedAt) || undefined}>
                <FieldLabel>Publish date</FieldLabel>
                <Controller
                  control={control}
                  name="publishedAt"
                  render={({ field }) => (
                    <DateTimePicker value={field.value} onChange={field.onChange} placeholder="When first published" />
                  )}
                />
                <FieldDescription>
                  {errors.publishedAt?.message ?? 'Set automatically on first publish. A future date keeps a published item hidden until then.'}
                </FieldDescription>
              </Field>
              {doc && doc.schedules.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <p className="text-sm font-medium">Scheduled</p>
                  {doc.schedules.map((job) => (
                    <div key={job.id} className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm">
                      <CalendarClockIcon className="size-4 text-muted-foreground" />
                      <span className="flex-1">
                        <span className="font-medium">{job.type === 'publish' ? 'Publish' : 'Unpublish'}</span>{' '}
                        <LocalTime value={job.waitUntil} className="text-muted-foreground" />
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label="Cancel schedule"
                        disabled={busy}
                        onClick={() => void run(() => cancelScheduleAction(collection, job.id), 'Schedule cancelled')}
                      >
                        <XIcon />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
              {doc && (
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                  <dt className="text-muted-foreground">Last saved</dt>
                  <dd className="text-right">
                    <LocalTime value={doc.updatedAt} relative />
                  </dd>
                  {doc.readingTime ? (
                    <>
                      <dt className="text-muted-foreground">Reading time</dt>
                      <dd className="text-right">{doc.readingTime} min</dd>
                    </>
                  ) : null}
                </dl>
              )}
            </CardContent>
          </Card>

          <Card size="sm">
            <CardHeader>
              <CardTitle>{isPost ? 'Featured image' : 'Hero image'}</CardTitle>
            </CardHeader>
            <CardContent>
              <Controller
                control={control}
                name={isPost ? 'featuredImage' : 'heroImage'}
                render={({ field }) => (
                  <ImageField
                    label={isPost ? 'featured image' : 'hero image'}
                    value={field.value as number | null}
                    media={media}
                    onChange={(value, summary) => {
                      rememberMedia(summary)
                      field.onChange(value)
                    }}
                  />
                )}
              />
            </CardContent>
          </Card>

          {isPost && (
            <Card size="sm">
              <CardHeader>
                <CardTitle>Organize</CardTitle>
              </CardHeader>
              <CardContent>
                <FieldGroup className="gap-4">
                  <Field>
                    <FieldLabel htmlFor="author">Author</FieldLabel>
                    <Controller
                      control={control}
                      name="author"
                      render={({ field }) => {
                        const items = [{ value: '', label: 'No author' }, ...authors.map((a) => ({ value: String(a.id), label: a.name }))]
                        return (
                          <Select
                            items={items}
                            value={field.value === null ? '' : String(field.value)}
                            onValueChange={(value) => field.onChange(value ? Number(value) : null)}
                          >
                            <SelectTrigger id="author" className="w-full">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {items.map((item) => (
                                <SelectItem key={item.value} value={item.value}>
                                  {item.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )
                      }}
                    />
                    {authors.length === 0 && (
                      <FieldDescription>
                        <Link href="/admin/authors" className="underline underline-offset-4">
                          Create an author
                        </Link>{' '}
                        to credit posts.
                      </FieldDescription>
                    )}
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="categories">Categories</FieldLabel>
                    <Controller
                      control={control}
                      name="categories"
                      render={({ field }) => (
                        <OptionMultiSelect
                          id="categories"
                          collection="categories"
                          options={categoryOptions}
                          value={field.value}
                          onChange={field.onChange}
                          onCreated={(option) => setCategoryOptions((current) => [...current, option])}
                          placeholder="Add categories"
                        />
                      )}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="tags">Tags</FieldLabel>
                    <Controller
                      control={control}
                      name="tags"
                      render={({ field }) => (
                        <OptionMultiSelect
                          id="tags"
                          collection="tags"
                          options={tagOptions}
                          value={field.value}
                          onChange={field.onChange}
                          onCreated={(option) => setTagOptions((current) => [...current, option])}
                          placeholder="Add tags"
                        />
                      )}
                    />
                  </Field>
                  <Field orientation="horizontal">
                    <Controller
                      control={control}
                      name="featured"
                      render={({ field }) => <Switch id="featured" checked={field.value} onCheckedChange={field.onChange} />}
                    />
                    <FieldLabel htmlFor="featured" className="font-normal">
                      Feature this post
                    </FieldLabel>
                  </Field>
                </FieldGroup>
              </CardContent>
            </Card>
          )}
        </aside>
      </div>

      {id !== null && (
        <>
          <ScheduleDialog
            open={scheduleOpen !== null}
            onOpenChange={(open) => !open && setScheduleOpen(null)}
            collection={collection}
            id={id}
            defaultType={scheduleOpen ?? 'publish'}
            beforeSchedule={async () => (isDirty ? save('draft') : true)}
            onScheduled={() => router.refresh()}
          />
          <VersionsSheet
            open={versionsOpen}
            onOpenChange={setVersionsOpen}
            collection={collection}
            id={id}
            dirty={isDirty}
            onRestored={() => {
              reloadRef.current = true
              router.refresh()
            }}
          />
          <ConfirmDialog
            open={confirm === 'unpublish'}
            onOpenChange={(open) => !open && setConfirm(null)}
            title={`Unpublish this ${noun}?`}
            description="It disappears from the Content API and becomes a draft. You can publish it again at any time."
            confirmLabel="Unpublish"
            onConfirm={() => run(() => unpublishDocumentAction(collection, id), `${isPost ? 'Post' : 'Page'} unpublished`)}
          />
          <ConfirmDialog
            open={confirm === 'archive'}
            onOpenChange={(open) => !open && setConfirm(null)}
            title={`Archive this ${noun}?`}
            description="Archived content is hidden from the Content API and from the default list. You can unarchive it later."
            confirmLabel="Archive"
            onConfirm={() => run(() => setArchivedAction(collection, id, true), `${isPost ? 'Post' : 'Page'} archived`)}
          />
          <ConfirmDialog
            open={confirm === 'delete'}
            onOpenChange={(open) => !open && setConfirm(null)}
            title={`Delete this ${noun}?`}
            description="This permanently deletes it with its whole version history. This cannot be undone."
            confirmLabel="Delete"
            destructive
            onConfirm={() =>
              run(
                () => deleteDocumentsAction(collection, [id]),
                `${isPost ? 'Post' : 'Page'} deleted`,
                () => {
                  reset(getValues())
                  router.push(`/admin/${collection}`)
                },
              )
            }
          />
        </>
      )}
    </form>
  )
}

function SearchPreview({ title, description, path }: { title: string; description: string; path: string }) {
  return (
    <div className="rounded-lg border bg-muted/30 p-4">
      <p className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Search preview</p>
      <p className="truncate text-xs text-muted-foreground">your-site.com{path}</p>
      <p className="line-clamp-1 text-lg text-[#1a0dab] dark:text-[#8ab4f8]">{title}</p>
      <p className="line-clamp-2 text-sm text-muted-foreground">{description || 'Add an excerpt or meta description.'}</p>
    </div>
  )
}
