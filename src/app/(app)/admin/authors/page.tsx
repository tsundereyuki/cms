import type { Metadata } from 'next'

import { requireAdminPage } from '@/admin/context'
import { parseListParams } from '@/admin/schemas'
import { listTaxonomy } from '@/admin/services/taxonomies'
import { PageContainer, PageHeader } from '@/components/admin/page-header'
import { TaxonomyTable } from '@/components/admin/taxonomy-table'

export const metadata: Metadata = { title: 'Authors' }

export default async function AuthorsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const ctx = await requireAdminPage()
  const raw = await searchParams
  const params = parseListParams({ sort: 'name', ...raw })
  const list = await listTaxonomy(ctx, 'authors', params)
  return (
    <PageContainer>
      <PageHeader title="Authors" description="People credited on posts." />
      <TaxonomyTable collection="authors" rows={list.rows} total={list.total} params={{ ...params, page: list.page }} openNew={raw.new === '1'} />
    </PageContainer>
  )
}
