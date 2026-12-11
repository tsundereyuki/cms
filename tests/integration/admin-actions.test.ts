import type { Payload } from 'payload'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { bootPayload, lexical } from '../helpers/payload'

/*
 * Server actions are public HTTP endpoints. These tests call them the way
 * Next.js does, with the Clerk session mocked, and check that each one
 * enforces sign-in and the allowlist on its own.
 */

const ALLOWED = 'user_allowed01'
const clerk = vi.hoisted(() => ({ userId: null as string | null }))

vi.mock('@clerk/nextjs/server', () => ({ auth: async () => ({ userId: clerk.userId }) }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

let payload: Payload
let draftId: number

const actions = async () => ({
  documents: await import('@/admin/actions/documents'),
  media: await import('@/admin/actions/media'),
  taxonomies: await import('@/admin/actions/taxonomies'),
})

beforeAll(async () => {
  payload = await bootPayload()
  const draft = await payload.create({
    collection: 'posts',
    data: { title: 'Private draft', content: lexical('secret'), _status: 'draft' },
    draft: true,
  })
  draftId = draft.id
})

beforeEach(() => {
  clerk.userId = null
})

/** One call per action module and kind of operation (read, write, delete). */
async function callEach() {
  const { documents, media, taxonomies } = await actions()
  return {
    list: await media.listMediaAction({}),
    links: await documents.searchLinkTargetsAction('Private'),
    versions: await documents.listVersionsAction('posts', draftId),
    save: await documents.saveDocumentAction('posts', null, { title: 'Injected' }, 'publish'),
    archive: await documents.setArchivedAction('posts', draftId, true),
    remove: await documents.deleteDocumentsAction('posts', [draftId]),
    tag: await taxonomies.saveTaxonomyAction('tags', null, { name: 'Injected', slug: '' }),
  }
}

describe('admin server actions', () => {
  it('reject signed-out callers without touching data', async () => {
    const results = await callEach()
    for (const [name, result] of Object.entries(results)) {
      expect(result, name).toEqual({ ok: false, error: 'You are signed out.' })
    }
    expect(await payload.count({ collection: 'posts', where: { title: { equals: 'Injected' } } })).toMatchObject({ totalDocs: 0 })
    expect(await payload.count({ collection: 'tags' })).toMatchObject({ totalDocs: 0 })
    const draft = await payload.findByID({ collection: 'posts', id: draftId, draft: true })
    expect(draft.archived).toBeFalsy()
  })

  it('reject Clerk users who are not on the allowlist', async () => {
    clerk.userId = 'user_someone_else'
    const results = await callEach()
    for (const [name, result] of Object.entries(results)) {
      expect(result, name).toEqual({ ok: false, error: 'You do not have access to this CMS.' })
    }
    expect(await payload.count({ collection: 'posts' })).toMatchObject({ totalDocs: 1 })
    expect(await payload.count({ collection: 'users', where: { clerkUserId: { equals: 'user_someone_else' } } })).toMatchObject({
      totalDocs: 0,
    })
  })

  it('let the allowlisted admin read and write', async () => {
    clerk.userId = ALLOWED
    const { documents, taxonomies } = await actions()

    const links = await documents.searchLinkTargetsAction('Private')
    expect(links).toMatchObject({ ok: true, data: [{ id: draftId, title: 'Private draft' }] })

    const tag = await taxonomies.saveTaxonomyAction('tags', null, { name: 'Allowed', slug: '' })
    expect(tag).toMatchObject({ ok: true, data: { name: 'Allowed' } })

    const invalid = await documents.saveDocumentAction('posts', null, { title: '' }, 'draft')
    expect(invalid.ok).toBe(false)

    const removed = await documents.deleteDocumentsAction('posts', [draftId])
    expect(removed).toEqual({ ok: true, data: { deleted: 1 } })
  })

  it('validate untrusted arguments', async () => {
    clerk.userId = ALLOWED
    const { documents } = await actions()
    expect(await documents.deleteDocumentsAction('users', [1])).toMatchObject({ ok: false })
    expect(await documents.deleteDocumentsAction('posts', ['1 or 1=1'])).toMatchObject({ ok: false })
    expect(await documents.saveDocumentAction('posts', null, { title: 'x' }, 'delete' as never)).toMatchObject({ ok: false })
  })
})
