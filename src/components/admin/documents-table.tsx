'use client'

import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CopyIcon,
  EllipsisIcon,
  EyeOffIcon,
  PencilIcon,
  StarIcon,
  Trash2Icon,
} from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import { deleteDocumentsAction, setArchivedAction, unpublishDocumentAction } from '@/admin/actions/documents'
import type { ActionResult } from '@/admin/result'
import type { DocumentCollection, ListParams, StatusFilter } from '@/admin/schemas'
import type { DocumentRow } from '@/admin/services/documents'
import type { Option } from '@/admin/services/taxonomies'
import { ConfirmDialog } from '@/components/admin/confirm-dialog'
import { ListGrid, type GridColumn } from '@/components/admin/list-grid'
import { SearchInput } from '@/components/admin/search-input'
import { StatusBadge } from '@/components/admin/status-badge'
import { Badge } from '@/components/reui/badge'
import { DataGridColumnHeader } from '@/components/reui/data-grid/data-grid-column-header'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useListParams } from '@/hooks/use-list-params'
import { LocalTime } from '@/components/local-time'

const STATUS_TABS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'draft', label: 'Drafts' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'published', label: 'Published' },
  { value: 'archived', label: 'Archived' },
]

async function run(promise: Promise<ActionResult<unknown>>, success: string) {
  const result = await promise
  if (result.ok) toast.success(success)
  else toast.error(result.error)
  return result.ok
}

function OptionFilter({
  param,
  label,
  options,
  value,
}: {
  param: string
  label: string
  options: Option[]
  value: number | undefined
}) {
  const { setParams } = useListParams()
  const selected = options.find((o) => o.id === value)
  return (
    <Select
      value={value ? String(value) : 'all'}
      onValueChange={(next) => setParams({ [param]: next && next !== 'all' ? String(next) : null })}
    >
      <SelectTrigger size="sm" className="w-40" aria-label={`Filter by ${label.toLowerCase()}`}>
        <SelectValue>{selected ? selected.name : `All ${label.toLowerCase()}`}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All {label.toLowerCase()}</SelectItem>
        {options.map((option) => (
          <SelectItem key={option.id} value={String(option.id)}>
            {option.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function DocumentsTable({
  collection,
  rows,
  total,
  params,
  categories = [],
  tags = [],
}: {
  collection: DocumentCollection
  rows: DocumentRow[]
  total: number
  params: ListParams
  categories?: Option[]
  tags?: Option[]
}) {
  const router = useRouter()
  const { setParams } = useListParams()
  const [pendingDelete, setPendingDelete] = useState<{ ids: number[]; clear?: () => void } | null>(null)
  const isPosts = collection === 'posts'
  const noun = isPosts ? 'post' : 'page'
  const editHref = (id: number) => `/admin/${collection}/${id}`

  const columns = useMemo<GridColumn<DocumentRow>[]>(() => {
    const cols: GridColumn<DocumentRow>[] = [
      {
        id: 'title',
        accessorKey: 'title',
        header: ({ column }) => <DataGridColumnHeader title="Title" column={column} />,
        cell: ({ row }) => {
          const doc = row.original
          return (
            <div className="flex min-w-0 items-center gap-3">
              <div className="size-9 shrink-0 overflow-hidden rounded-md border bg-muted">
                {doc.image?.thumbnailUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={doc.image.thumbnailUrl} alt="" className="size-full object-cover" loading="lazy" />
                )}
              </div>
              <div className="grid min-w-0">
                <Link
                  href={editHref(doc.id)}
                  className="flex items-center gap-1.5 truncate font-medium hover:underline"
                  onClick={(event) => event.stopPropagation()}
                >
                  <span className="truncate">{doc.title}</span>
                  {doc.featured && <StarIcon className="size-3.5 shrink-0 fill-current text-warning" aria-label="Featured" />}
                </Link>
                <span className="truncate text-xs text-muted-foreground">/{doc.slug}</span>
              </div>
            </div>
          )
        },
        enableSorting: true,
        minSize: 260,
        meta: {
          autoSize: true,
          skeleton: (
            <div className="flex items-center gap-3">
              <Skeleton className="size-9 rounded-md" />
              <div className="grid gap-1.5">
                <Skeleton className="h-3.5 w-40" />
                <Skeleton className="h-3 w-24" />
              </div>
            </div>
          ),
        },
      },
      {
        id: 'status',
        header: 'Status',
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
        enableSorting: false,
        size: 170,
        meta: { skeleton: <Skeleton className="h-5 w-20" /> },
      },
    ]
    if (isPosts) {
      cols.push({
        id: 'categories',
        header: 'Categories',
        cell: ({ row }) => {
          const list = row.original.categories ?? []
          if (list.length === 0) return <span className="text-muted-foreground">—</span>
          return (
            <span className="flex flex-wrap gap-1">
              {list.slice(0, 2).map((c) => (
                <Badge key={c.id} variant="outline" size="sm">
                  {c.name}
                </Badge>
              ))}
              {list.length > 2 && <Badge variant="secondary" size="sm">+{list.length - 2}</Badge>}
            </span>
          )
        },
        enableSorting: false,
        size: 180,
        meta: { skeleton: <Skeleton className="h-5 w-24" /> },
      })
    }
    cols.push(
      {
        id: 'publishedAt',
        accessorKey: 'publishedAt',
        header: ({ column }) => <DataGridColumnHeader title="Published" column={column} />,
        cell: ({ row }) => <LocalTime value={row.original.publishedAt} className="text-muted-foreground tabular-nums" />,
        enableSorting: true,
        size: 150,
        meta: { skeleton: <Skeleton className="h-4 w-24" /> },
      },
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
        cell: ({ row }) => {
          const doc = row.original
          const isPublished = doc.status.state === 'published' || doc.status.state === 'scheduled'
          return (
            <div onClick={(event) => event.stopPropagation()} className="flex justify-end">
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for ${doc.title}`} />}>
                  <EllipsisIcon />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-44">
                  <DropdownMenuItem render={<Link href={editHref(doc.id)} />}>
                    <PencilIcon /> Edit
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={async () => {
                      await navigator.clipboard.writeText(doc.slug)
                      toast.success('Slug copied')
                    }}
                  >
                    <CopyIcon /> Copy slug
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  {isPublished && doc.status.state !== 'archived' && (
                    <DropdownMenuItem onClick={() => run(unpublishDocumentAction(collection, doc.id), 'Unpublished')}>
                      <EyeOffIcon /> Unpublish
                    </DropdownMenuItem>
                  )}
                  {doc.status.state === 'archived' ? (
                    <DropdownMenuItem onClick={() => run(setArchivedAction(collection, doc.id, false), 'Moved back to drafts')}>
                      <ArchiveRestoreIcon /> Unarchive
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem onClick={() => run(setArchivedAction(collection, doc.id, true), 'Archived')}>
                      <ArchiveIcon /> Archive
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onClick={() => setPendingDelete({ ids: [doc.id] })}>
                    <Trash2Icon /> Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )
        },
        enableSorting: false,
        size: 56,
      },
    )
    return cols
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collection, isPosts])

  const hasFilters = params.q || params.status !== 'all' || params.category || params.tag

  return (
    <>
      <ListGrid
        columns={columns}
        rows={rows}
        total={total}
        page={params.page}
        limit={params.limit}
        sort={params.sort}
        onRowClick={(row) => router.push(editHref(row.id))}
        emptyMessage={
          <div className="grid justify-items-center gap-1 py-10 text-center">
            <span className="font-medium">{hasFilters ? 'No matches' : `No ${noun}s yet`}</span>
            <span className="text-sm text-muted-foreground">
              {hasFilters ? 'Try a different search or filter.' : `Create your first ${noun} to get started.`}
            </span>
          </div>
        }
        toolbar={
          <>
            <Tabs value={params.status} onValueChange={(value) => setParams({ status: String(value) })}>
              <TabsList>
                {STATUS_TABS.map((tab) => (
                  <TabsTrigger key={tab.value} value={tab.value}>
                    {tab.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {isPosts && categories.length > 0 && (
                <OptionFilter param="category" label="Categories" options={categories} value={params.category} />
              )}
              {isPosts && tags.length > 0 && <OptionFilter param="tag" label="Tags" options={tags} value={params.tag} />}
              <SearchInput placeholder={`Search ${noun}s`} />
            </div>
          </>
        }
        bulkActions={(ids, clear) => (
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                const results = await Promise.all(ids.map((id) => setArchivedAction(collection, id, true)))
                const failed = results.filter((r) => !r.ok).length
                if (failed) toast.error(`${failed} could not be archived`)
                else toast.success(`Archived ${ids.length} ${noun}${ids.length === 1 ? '' : 's'}`)
                clear()
              }}
            >
              <ArchiveIcon /> Archive
            </Button>
            <Button variant="destructive" size="sm" onClick={() => setPendingDelete({ ids, clear })}>
              <Trash2Icon /> Delete
            </Button>
          </>
        )}
      />
      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        title={`Delete ${pendingDelete?.ids.length === 1 ? `this ${noun}` : `${pendingDelete?.ids.length} ${noun}s`}?`}
        description="This permanently removes them and their version history. Published content disappears from your site."
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          if (!pendingDelete) return
          const ok = await run(deleteDocumentsAction(collection, pendingDelete.ids), 'Deleted')
          if (ok) pendingDelete.clear?.()
          return ok
        }}
      />
    </>
  )
}
