import type { Metadata } from 'next'

import { requireAdminPage } from '@/admin/context'
import { listOptions } from '@/admin/services/taxonomies'
import { DocumentForm } from '@/components/admin/document-editor/document-form'

export const metadata: Metadata = { title: 'New post' }

export default async function NewPostPage() {
  const ctx = await requireAdminPage()
  const [authors, categories, tags] = await Promise.all([
    listOptions(ctx, 'authors'),
    listOptions(ctx, 'categories'),
    listOptions(ctx, 'tags'),
  ])
  return (
    <DocumentForm
      collection="posts"
      doc={null}
      authors={authors}
      categories={categories}
      tags={tags}
      // A single-author site gets its author preselected.
      defaultAuthor={authors.length === 1 ? authors[0]!.id : null}
    />
  )
}
