import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { requireAdminPage } from '@/admin/context'
import { idSchema } from '@/admin/schemas'
import { getDocumentForEdit } from '@/admin/services/documents'
import { listOptions } from '@/admin/services/taxonomies'
import { DocumentForm } from '@/components/admin/document-editor/document-form'

export const metadata: Metadata = { title: 'Edit post' }

export default async function EditPostPage({ params }: { params: Promise<{ id: string }> }) {
  const parsed = idSchema.safeParse(Number((await params).id))
  if (!parsed.success) notFound()
  const ctx = await requireAdminPage()
  const [doc, authors, categories, tags] = await Promise.all([
    getDocumentForEdit(ctx, 'posts', parsed.data),
    listOptions(ctx, 'authors'),
    listOptions(ctx, 'categories'),
    listOptions(ctx, 'tags'),
  ])
  if (!doc) notFound()
  return <DocumentForm collection="posts" doc={doc} authors={authors} categories={categories} tags={tags} />
}
