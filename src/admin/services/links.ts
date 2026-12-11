import type { Where } from 'payload'

import type { AdminContext } from '@/admin/context'
import type { DocumentCollection } from '@/admin/schemas'

export interface LinkTarget {
  relationTo: DocumentCollection
  id: number
  title: string
  slug: string
}

/** Posts and pages matching a title search, for internal links in the editor. */
export async function searchLinkTargets(ctx: AdminContext, q: string): Promise<LinkTarget[]> {
  const query = q.trim().slice(0, 100)
  const where: Where | undefined = query ? { or: [{ title: { like: query } }, { slug: { like: query } }] } : undefined
  const scope = { user: ctx.user, overrideAccess: false, draft: true, depth: 0, limit: 8, sort: '-updatedAt' } as const
  const [posts, pages] = await Promise.all([
    ctx.payload.find({ collection: 'posts', where, select: { title: true, slug: true } as never, ...scope }),
    ctx.payload.find({ collection: 'pages', where, select: { title: true, slug: true } as never, ...scope }),
  ])
  const map = (relationTo: DocumentCollection) => (doc: { id: number; title?: string; slug?: string }) => ({
    relationTo,
    id: doc.id,
    title: doc.title || 'Untitled',
    slug: doc.slug ?? '',
  })
  return [...posts.docs.map(map('posts')), ...pages.docs.map(map('pages'))]
}
