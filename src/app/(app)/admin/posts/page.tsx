import { PenSquareIcon } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'

import { requireAdminPage } from '@/admin/context'
import { parseListParams } from '@/admin/schemas'
import { listDocuments } from '@/admin/services/documents'
import { listOptions } from '@/admin/services/taxonomies'
import { DocumentsTable } from '@/components/admin/documents-table'
import { PageContainer, PageHeader } from '@/components/admin/page-header'
import { Button } from '@/components/ui/button'

export const metadata: Metadata = { title: 'Posts' }

export default async function PostsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireAdminPage()
  const params = parseListParams(await searchParams)
  const [list, categories, tags] = await Promise.all([
    listDocuments(ctx, 'posts', params),
    listOptions(ctx, 'categories'),
    listOptions(ctx, 'tags'),
  ])
  return (
    <PageContainer>
      <PageHeader
        title="Posts"
        description="Articles for your site. Drafts stay private until you publish."
        actions={
          <Button render={<Link href="/admin/posts/new" />}>
            <PenSquareIcon /> New post
          </Button>
        }
      />
      <DocumentsTable
        collection="posts"
        rows={list.rows}
        total={list.total}
        params={{ ...params, page: list.page }}
        categories={categories}
        tags={tags}
      />
    </PageContainer>
  )
}
