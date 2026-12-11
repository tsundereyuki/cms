import { PlusIcon } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'

import { requireAdminPage } from '@/admin/context'
import { parseListParams } from '@/admin/schemas'
import { listDocuments } from '@/admin/services/documents'
import { DocumentsTable } from '@/components/admin/documents-table'
import { PageContainer, PageHeader } from '@/components/admin/page-header'
import { Button } from '@/components/ui/button'

export const metadata: Metadata = { title: 'Pages' }

export default async function PagesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireAdminPage()
  const params = parseListParams(await searchParams)
  const list = await listDocuments(ctx, 'pages', params)
  return (
    <PageContainer>
      <PageHeader
        title="Pages"
        description="Standalone pages such as About or Uses."
        actions={
          <Button render={<Link href="/admin/pages/new" />}>
            <PlusIcon /> New page
          </Button>
        }
      />
      <DocumentsTable collection="pages" rows={list.rows} total={list.total} params={{ ...params, page: list.page }} />
    </PageContainer>
  )
}
