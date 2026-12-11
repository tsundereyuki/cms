'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import { EllipsisIcon, PencilIcon, PlusIcon, Trash2Icon, UserIcon } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMemo, useState } from 'react'
import { Controller, useForm, useWatch, type Path, type Resolver } from 'react-hook-form'
import { toast } from 'sonner'

import { deleteTaxonomyAction, saveTaxonomyAction } from '@/admin/actions/taxonomies'
import {
  authorFormSchema,
  categoryFormSchema,
  tagFormSchema,
  type ListParams,
  type TaxonomyCollection,
} from '@/admin/schemas'
import type { MediaSummary } from '@/admin/services/media'
import type { TaxonomyRow } from '@/admin/services/taxonomies'
import { DataGridColumnHeader } from '@/components/reui/data-grid/data-grid-column-header'
import { Badge } from '@/components/reui/badge'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { slugify } from '@/lib/slug'
import { LocalTime } from '@/components/local-time'

import { ConfirmDialog } from './confirm-dialog'
import { ImageField } from './image-field'
import { ListGrid, type GridColumn } from './list-grid'
import { SearchInput } from './search-input'

const NOUNS: Record<TaxonomyCollection, { one: string; many: string }> = {
  categories: { one: 'category', many: 'categories' },
  tags: { one: 'tag', many: 'tags' },
  authors: { one: 'author', many: 'authors' },
}

/** Union of the three form shapes; each schema strips what its collection does not have. */
type TaxonomyForm = {
  name: string
  slug: string
  description: string
  bio: string
  avatar: number | null
  website: string
}

const SCHEMAS = { categories: categoryFormSchema, tags: tagFormSchema, authors: authorFormSchema }

function toForm(values?: TaxonomyRow['values']): TaxonomyForm {
  return {
    name: '',
    slug: '',
    description: '',
    bio: '',
    avatar: null,
    website: '',
    ...(values as Partial<TaxonomyForm>),
  }
}

export function TaxonomyTable({
  collection,
  rows,
  total,
  params,
  openNew = false,
}: {
  collection: TaxonomyCollection
  rows: TaxonomyRow[]
  total: number
  params: ListParams
  openNew?: boolean
}) {
  const router = useRouter()
  const noun = NOUNS[collection]
  const [editing, setEditing] = useState<TaxonomyRow | 'new' | null>(openNew ? 'new' : null)
  const [pendingDelete, setPendingDelete] = useState<{ ids: number[]; clear?: () => void } | null>(
    null,
  )

  const columns = useMemo<GridColumn<TaxonomyRow>[]>(() => {
    const cols: GridColumn<TaxonomyRow>[] = [
      {
        id: 'name',
        accessorKey: 'name',
        header: ({ column }) => <DataGridColumnHeader title="Name" column={column} />,
        cell: ({ row }) => {
          const item = row.original
          return (
            <div className="flex min-w-0 items-center gap-3">
              {collection === 'authors' && (
                <Avatar className="size-8">
                  {item.avatar?.thumbnailUrl && (
                    <AvatarImage src={item.avatar.thumbnailUrl} alt="" />
                  )}
                  <AvatarFallback>
                    <UserIcon className="size-4 text-muted-foreground" />
                  </AvatarFallback>
                </Avatar>
              )}
              <div className="grid min-w-0">
                <span className="truncate font-medium">{item.name}</span>
                <span className="truncate text-xs text-muted-foreground">/{item.slug}</span>
              </div>
            </div>
          )
        },
        enableSorting: true,
        minSize: 220,
        meta: { autoSize: true, skeleton: <Skeleton className="h-4 w-40" /> },
      },
    ]
    if (collection !== 'tags') {
      cols.push({
        id: 'description',
        header: collection === 'authors' ? 'Bio' : 'Description',
        cell: ({ row }) => (
          <span className="line-clamp-1 text-muted-foreground">
            {row.original.description || '—'}
          </span>
        ),
        enableSorting: false,
        size: 320,
        meta: { skeleton: <Skeleton className="h-4 w-48" /> },
      })
    }
    if (collection !== 'authors') {
      cols.push({
        id: 'posts',
        header: 'Posts',
        cell: ({ row }) => {
          const count = row.original.postCount ?? 0
          return count > 0 ? (
            <Link
              href={`/admin/posts?${collection === 'categories' ? 'category' : 'tag'}=${row.original.id}`}
              onClick={(event) => event.stopPropagation()}
            >
              <Badge variant="secondary" size="sm" className="tabular-nums hover:bg-muted">
                {count}
              </Badge>
            </Link>
          ) : (
            <span className="text-muted-foreground">0</span>
          )
        },
        enableSorting: false,
        size: 90,
        meta: { skeleton: <Skeleton className="h-4 w-8" /> },
      })
    }
    cols.push(
      {
        id: 'updatedAt',
        accessorKey: 'updatedAt',
        header: ({ column }) => <DataGridColumnHeader title="Updated" column={column} />,
        cell: ({ row }) => (
          <LocalTime value={row.original.updatedAt} relative className="text-muted-foreground" />
        ),
        enableSorting: true,
        size: 140,
        meta: { skeleton: <Skeleton className="h-4 w-20" /> },
      },
      {
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => (
          <div onClick={(event) => event.stopPropagation()} className="flex justify-end">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Actions for ${row.original.name}`}
                  />
                }
              >
                <EllipsisIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-40">
                <DropdownMenuItem onClick={() => setEditing(row.original)}>
                  <PencilIcon /> Edit
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() => setPendingDelete({ ids: [row.original.id] })}
                >
                  <Trash2Icon /> Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ),
        enableSorting: false,
        size: 56,
      },
    )
    return cols
  }, [collection])

  return (
    <>
      <ListGrid
        columns={columns}
        rows={rows}
        total={total}
        page={params.page}
        limit={params.limit}
        sort={params.sort}
        onRowClick={(row) => setEditing(row)}
        emptyMessage={
          <div className="grid justify-items-center gap-1 py-10 text-center">
            <span className="font-medium">{params.q ? 'No matches' : `No ${noun.many} yet`}</span>
            <span className="text-sm text-muted-foreground">
              {params.q
                ? 'Try a different search.'
                : `Create your first ${noun.one} to get started.`}
            </span>
          </div>
        }
        toolbar={
          <div className="ml-auto flex items-center gap-2">
            <SearchInput placeholder={`Search ${noun.many}`} />
            <Button onClick={() => setEditing('new')}>
              <PlusIcon /> New {noun.one}
            </Button>
          </div>
        }
        bulkActions={(ids, clear) => (
          <Button variant="destructive" size="sm" onClick={() => setPendingDelete({ ids, clear })}>
            <Trash2Icon /> Delete
          </Button>
        )}
      />
      <TaxonomySheet
        collection={collection}
        target={editing}
        onOpenChange={(open) => !open && setEditing(null)}
        onSaved={() => {
          setEditing(null)
          router.refresh()
        }}
      />
      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        title={
          pendingDelete && pendingDelete.ids.length > 1
            ? `Delete ${pendingDelete.ids.length} ${noun.many}?`
            : `Delete this ${noun.one}?`
        }
        description={
          collection === 'authors'
            ? 'Posts by this author keep their content but lose the author credit.'
            : `Posts keep their content but are no longer filed under ${pendingDelete && pendingDelete.ids.length > 1 ? 'these' : 'this'} ${noun.one}.`
        }
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          if (!pendingDelete) return
          const result = await deleteTaxonomyAction(collection, pendingDelete.ids)
          if (!result.ok) {
            toast.error(result.error)
            return false
          }
          toast.success(
            `Deleted ${result.data.deleted} ${result.data.deleted === 1 ? noun.one : noun.many}`,
          )
          pendingDelete.clear?.()
          router.refresh()
        }}
      />
    </>
  )
}

function TaxonomySheet({
  collection,
  target,
  onOpenChange,
  onSaved,
}: {
  collection: TaxonomyCollection
  target: TaxonomyRow | 'new' | null
  onOpenChange: (open: boolean) => void
  onSaved: () => void
}) {
  return (
    <Sheet open={target !== null} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-md">
        {target !== null && (
          <TaxonomyEditForm
            key={target === 'new' ? 'new' : target.id}
            collection={collection}
            row={target === 'new' ? null : target}
            onCancel={() => onOpenChange(false)}
            onSaved={onSaved}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}

function TaxonomyEditForm({
  collection,
  row,
  onCancel,
  onSaved,
}: {
  collection: TaxonomyCollection
  row: TaxonomyRow | null
  onCancel: () => void
  onSaved: () => void
}) {
  const noun = NOUNS[collection]
  const form = useForm<TaxonomyForm>({
    resolver: zodResolver(SCHEMAS[collection]) as unknown as Resolver<TaxonomyForm>,
    defaultValues: toForm(row?.values),
  })
  const { register, control, handleSubmit, setError, formState } = form
  const { errors, isSubmitting } = formState
  const [media, setMedia] = useState<Map<number, MediaSummary>>(() =>
    row?.avatar ? new Map([[row.avatar.id, row.avatar]]) : new Map(),
  )
  const name = useWatch({ control, name: 'name' })

  const submit = handleSubmit(async (values) => {
    const result = await saveTaxonomyAction(collection, row?.id ?? null, values)
    if (!result.ok) {
      const entries = Object.entries(result.fieldErrors ?? {})
      for (const [path, message] of entries)
        setError(path as Path<TaxonomyForm>, { type: 'server', message })
      if (!entries.length) toast.error(result.error)
      return
    }
    toast.success(row ? `Saved “${result.data.name}”` : `Created “${result.data.name}”`)
    onSaved()
  })

  return (
    <form onSubmit={submit} className="flex h-full flex-col">
      <SheetHeader>
        <SheetTitle>{row ? `Edit ${noun.one}` : `New ${noun.one}`}</SheetTitle>
        <SheetDescription>
          {collection === 'authors'
            ? 'Authors are credited on posts.'
            : `Use ${noun.many} to group related posts.`}
        </SheetDescription>
      </SheetHeader>
      <FieldGroup className="flex-1 overflow-y-auto px-4">
        <Field data-invalid={Boolean(errors.name) || undefined}>
          <FieldLabel htmlFor="tax-name">Name</FieldLabel>
          <Input
            id="tax-name"
            autoFocus
            aria-invalid={Boolean(errors.name) || undefined}
            {...register('name')}
          />
          <FieldError errors={[errors.name]} />
        </Field>
        <Field data-invalid={Boolean(errors.slug) || undefined}>
          <FieldLabel htmlFor="tax-slug">Slug</FieldLabel>
          <Input
            id="tax-slug"
            placeholder={slugify(name) || 'generated-from-name'}
            aria-invalid={Boolean(errors.slug) || undefined}
            {...register('slug')}
          />
          {errors.slug ? (
            <FieldError errors={[errors.slug]} />
          ) : (
            <FieldDescription>Leave empty to generate it from the name.</FieldDescription>
          )}
        </Field>
        {collection === 'categories' && (
          <Field data-invalid={Boolean(errors.description) || undefined}>
            <FieldLabel htmlFor="tax-description">Description</FieldLabel>
            <Textarea id="tax-description" rows={4} {...register('description')} />
            <FieldError errors={[errors.description]} />
          </Field>
        )}
        {collection === 'authors' && (
          <>
            <Field>
              <FieldLabel>Avatar</FieldLabel>
              <Controller
                control={control}
                name="avatar"
                render={({ field }) => (
                  <ImageField
                    className="max-w-48"
                    label="avatar"
                    value={field.value}
                    media={media}
                    onChange={(value, summary) => {
                      if (summary) setMedia((current) => new Map(current).set(summary.id, summary))
                      field.onChange(value)
                    }}
                  />
                )}
              />
            </Field>
            <Field data-invalid={Boolean(errors.bio) || undefined}>
              <FieldLabel htmlFor="tax-bio">Bio</FieldLabel>
              <Textarea id="tax-bio" rows={4} {...register('bio')} />
              <FieldError errors={[errors.bio]} />
            </Field>
            <Field data-invalid={Boolean(errors.website) || undefined}>
              <FieldLabel htmlFor="tax-website">Website</FieldLabel>
              <Input
                id="tax-website"
                inputMode="url"
                placeholder="https://"
                aria-invalid={Boolean(errors.website) || undefined}
                {...register('website')}
              />
              <FieldError errors={[errors.website]} />
            </Field>
          </>
        )}
      </FieldGroup>
      <SheetFooter className="flex-row justify-end">
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting && <Spinner />}
          {row ? 'Save' : 'Create'}
        </Button>
      </SheetFooter>
    </form>
  )
}
