'use client'

import {
  useTable,
  type ColumnDef,
  type PaginationState,
  type RowData,
  type RowSelectionState,
  type SortingState,
  type Updater,
} from '@tanstack/react-table'
import { XIcon } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'

import { DataGrid, dataGridFeatures, type DataGridFeatures } from '@/components/reui/data-grid/data-grid'
import { DataGridPagination } from '@/components/reui/data-grid/data-grid-pagination'
import { DataGridScrollArea } from '@/components/reui/data-grid/data-grid-scroll-area'
import { DataGridTable, DataGridTableRowSelect, DataGridTableRowSelectAll } from '@/components/reui/data-grid/data-grid-table'
import { Button } from '@/components/ui/button'
import { useListParams } from '@/hooks/use-list-params'

export type GridColumn<T extends RowData> = ColumnDef<DataGridFeatures, T>

function parseSort(sort: string): SortingState {
  if (!sort) return []
  return [{ id: sort.replace(/^-/, ''), desc: sort.startsWith('-') }]
}

function resolve<T>(updater: Updater<T>, current: T): T {
  return typeof updater === 'function' ? (updater as (old: T) => T)(current) : updater
}

/**
 * Server-driven ReUI data grid: rows are one page rendered by a server component;
 * paging, sorting and page size write to the URL, which re-renders the page.
 */
export function ListGrid<T extends RowData & { id: number }>({
  columns,
  rows,
  total,
  page,
  limit,
  sort,
  toolbar,
  bulkActions,
  emptyMessage,
  onRowClick,
  selectable = true,
}: {
  columns: GridColumn<T>[]
  rows: T[]
  total: number
  page: number
  limit: number
  sort: string
  toolbar?: ReactNode
  bulkActions?: (ids: number[], clear: () => void) => ReactNode
  emptyMessage?: ReactNode
  onRowClick?: (row: T) => void
  selectable?: boolean
}) {
  const { setParams, isPending } = useListParams()
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({})

  // A new page of rows (navigation, filters, revalidation) starts with a clean selection.
  const [selectionRows, setSelectionRows] = useState(rows)
  if (selectionRows !== rows) {
    setSelectionRows(rows)
    setRowSelection({})
  }

  const pagination: PaginationState = { pageIndex: page - 1, pageSize: limit }
  const sorting = parseSort(sort)

  const allColumns = useMemo<GridColumn<T>[]>(
    () =>
      selectable
        ? [
            {
              id: 'select',
              header: () => <DataGridTableRowSelectAll />,
              cell: ({ row }) => <DataGridTableRowSelect row={row} />,
              enableSorting: false,
              enableHiding: false,
              size: 44,
            },
            ...columns,
          ]
        : columns,
    [columns, selectable],
  )

  const table = useTable({
    features: dataGridFeatures,
    columns: allColumns,
    data: rows,
    manualPagination: true,
    manualSorting: true,
    rowCount: total,
    getRowId: (row: T) => String(row.id),
    enableRowSelection: selectable,
    state: { pagination, sorting, rowSelection },
    onPaginationChange: (updater) => {
      const next = resolve(updater, pagination)
      setParams({ page: next.pageIndex + 1, limit: next.pageSize === 25 ? null : next.pageSize, sort: sort || null })
    },
    onSortingChange: (updater) => {
      const next = resolve(updater, sorting)[0]
      setParams({ sort: next ? `${next.desc ? '-' : ''}${next.id}` : null })
    },
    onRowSelectionChange: setRowSelection,
  })

  const selectedIds = Object.keys(rowSelection)
    .filter((key) => rowSelection[key])
    .map(Number)
  const clear = () => setRowSelection({})

  return (
    <DataGrid
      table={table}
      recordCount={total}
      isLoading={isPending}
      emptyMessage={emptyMessage}
      onRowClick={onRowClick}
      tableLayout={{ headerSticky: true, rowBorder: true, headerBackground: true, width: 'auto' }}
    >
      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="flex min-h-14 flex-wrap items-center gap-2 border-b px-3 py-2.5">
          {selectedIds.length > 0 && bulkActions ? (
            <div className="flex w-full flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{selectedIds.length} selected</span>
              <Button variant="ghost" size="sm" onClick={clear}>
                <XIcon /> Clear
              </Button>
              <div className="ml-auto flex items-center gap-2">{bulkActions(selectedIds, clear)}</div>
            </div>
          ) : (
            toolbar
          )}
        </div>
        <DataGridScrollArea>
          <DataGridTable />
        </DataGridScrollArea>
        <div className="border-t px-3 py-2">
          <DataGridPagination sizes={[10, 25, 50, 100]} />
        </div>
      </div>
    </DataGrid>
  )
}
