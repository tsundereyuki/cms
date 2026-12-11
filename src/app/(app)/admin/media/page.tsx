import type { Metadata } from 'next'
import { z } from 'zod'

import { requireAdminPage } from '@/admin/context'
import { listMedia, MEDIA_TYPE_FILTERS } from '@/admin/services/media'
import { MediaLibrary } from '@/components/admin/media-library'
import { PageContainer, PageHeader } from '@/components/admin/page-header'
import { getMaxUploadBytes } from '@/collections/Media'

export const metadata: Metadata = { title: 'Media' }

const PAGE_SIZE = 48

const paramsSchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  q: z.string().trim().max(100).catch(''),
  type: z.enum(MEDIA_TYPE_FILTERS).catch('all'),
  sort: z.enum(['-createdAt', 'createdAt', 'filename', '-filesize']).catch('-createdAt'),
  upload: z.string().optional().catch(undefined),
})

export default async function MediaPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const ctx = await requireAdminPage()
  const raw = Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]))
  const params = paramsSchema.parse(raw)
  const list = await listMedia(ctx, { ...params, limit: PAGE_SIZE })
  return (
    <PageContainer>
      <PageHeader title="Media" description="Images for posts, pages and authors. Drop files anywhere on this page to upload." />
      <MediaLibrary
        rows={list.rows}
        total={list.total}
        page={list.page}
        totalPages={list.totalPages}
        q={params.q}
        type={params.type === 'all' ? '' : params.type}
        sort={params.sort}
        openUpload={params.upload === '1'}
        maxUploadMb={Math.round(getMaxUploadBytes() / 1024 / 1024)}
      />
    </PageContainer>
  )
}
