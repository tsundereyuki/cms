import type { Metadata } from 'next'

import { requireAdminPage } from '@/admin/context'
import { DocumentForm } from '@/components/admin/document-editor/document-form'

export const metadata: Metadata = { title: 'New page' }

export default async function NewPagePage() {
  await requireAdminPage()
  return <DocumentForm collection="pages" doc={null} />
}
