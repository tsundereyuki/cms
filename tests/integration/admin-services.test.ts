import type { Payload } from 'payload'
import { beforeAll, describe, expect, it } from 'vitest'

import type { AdminContext } from '@/admin/context'
import { UserFacingError } from '@/admin/result'
import type { ListParams, PageFormValues, PostFormValues } from '@/admin/schemas'
import { getDashboardData } from '@/admin/services/dashboard'
import {
  cancelScheduledJob,
  deleteDocuments,
  getDocumentForEdit,
  listDocuments,
  listVersions,
  restoreVersion,
  saveDocument,
  scheduleDocument,
  setArchived,
  unpublishDocument,
} from '@/admin/services/documents'
import { searchLinkTargets } from '@/admin/services/links'
import { richTextToHtml, sanitizeRichText } from '@/content-api/serialize'
import { deleteMedia, listMedia, updateMedia, uploadMedia } from '@/admin/services/media'
import { deleteTaxonomy, listOptions, listTaxonomy, saveTaxonomy } from '@/admin/services/taxonomies'

import { bootPayload, lexical, pngFile } from '../helpers/payload'

let payload: Payload
let ctx: AdminContext

const LIST: ListParams = { page: 1, limit: 25, q: '', sort: '-updatedAt', status: 'all' }

function postValues(overrides: Partial<PostFormValues> = {}): PostFormValues {
  return {
    title: 'Untitled',
    slug: '',
    excerpt: '',
    content: lexical('Body text') as PostFormValues['content'],
    featuredImage: null,
    author: null,
    categories: [],
    tags: [],
    featured: false,
    publishedAt: null,
    seo: { title: '', description: '', image: null, canonicalUrl: '' },
    ...overrides,
  }
}

async function mainDoc(id: number) {
  return payload.findByID({ collection: 'posts', id, depth: 0, overrideAccess: true })
}

async function asImage(name: string) {
  const png = await pngFile(name, 800, 600)
  return new File([new Uint8Array(png.data)], name, { type: 'image/png' })
}

beforeAll(async () => {
  payload = await bootPayload()
  const user = await payload.create({
    collection: 'users',
    data: { clerkUserId: 'user_allowed01', email: 'admin@cms.test' },
    overrideAccess: true,
  })
  ctx = { payload, user: { ...user, collection: 'users' } }
})

describe('documents: drafts and publishing', () => {
  it('saves a new draft that is not published', async () => {
    const { id } = await saveDocument(ctx, 'posts', { values: postValues({ title: 'First draft' }), intent: 'draft' })
    const main = await mainDoc(id)
    expect(main._status).toBe('draft')
    expect(main.slug).toBe('first-draft')

    const { rows } = await listDocuments(ctx, 'posts', LIST)
    expect(rows.find((r) => r.id === id)?.status.state).toBe('draft')
  })

  it('publishes, then keeps later draft edits out of the live version', async () => {
    const { id } = await saveDocument(ctx, 'posts', { values: postValues({ title: 'Live post' }), intent: 'publish' })
    expect((await mainDoc(id))._status).toBe('published')
    expect((await mainDoc(id)).publishedAt).toBeTruthy()

    await saveDocument(ctx, 'posts', {
      id,
      values: postValues({ title: 'Live post (edited)', slug: 'live-post' }),
      intent: 'draft',
    })
    // The live (main) document still has the published title...
    expect((await mainDoc(id)).title).toBe('Live post')
    // ...while the editor and list show the latest draft, flagged as pending.
    const edit = await getDocumentForEdit(ctx, 'posts', id)
    expect(edit?.values.title).toBe('Live post (edited)')
    expect(edit?.status).toMatchObject({ state: 'published', hasUnpublishedChanges: true })
    const row = (await listDocuments(ctx, 'posts', LIST)).rows.find((r) => r.id === id)
    expect(row?.title).toBe('Live post (edited)')
    expect(row?.status.hasUnpublishedChanges).toBe(true)

    await saveDocument(ctx, 'posts', {
      id,
      values: postValues({ title: 'Live post (edited)', slug: 'live-post' }),
      intent: 'publish',
    })
    expect((await mainDoc(id)).title).toBe('Live post (edited)')
    expect((await getDocumentForEdit(ctx, 'posts', id))?.status.hasUnpublishedChanges).toBe(false)
  })

  it('unpublishes, archives and unarchives', async () => {
    const { id } = await saveDocument(ctx, 'posts', { values: postValues({ title: 'Lifecycle' }), intent: 'publish' })
    await unpublishDocument(ctx, 'posts', id)
    expect((await mainDoc(id))._status).toBe('draft')

    await saveDocument(ctx, 'posts', { id, values: postValues({ title: 'Lifecycle', slug: 'lifecycle' }), intent: 'publish' })
    await setArchived(ctx, 'posts', id, true)
    expect((await mainDoc(id)).archived).toBe(true)
    expect((await getDocumentForEdit(ctx, 'posts', id))?.status.state).toBe('archived')

    await setArchived(ctx, 'posts', id, false)
    const main = await mainDoc(id)
    expect(main.archived).toBe(false)
    expect(main._status).toBe('draft')
  })

  it('treats a future publishedAt as scheduled (embargoed)', async () => {
    const future = new Date(Date.now() + 86_400_000).toISOString()
    const { id } = await saveDocument(ctx, 'posts', {
      values: postValues({ title: 'Embargoed', publishedAt: future }),
      intent: 'publish',
    })
    const edit = await getDocumentForEdit(ctx, 'posts', id)
    expect(edit?.status.state).toBe('scheduled')
    expect(edit?.status.goesLiveAt).toBe(future)
  })

  it('filters lists by status, search and taxonomy', async () => {
    const category = await saveTaxonomy(ctx, 'categories', { values: { name: 'Filters', slug: '', description: '' } })
    const { id } = await saveDocument(ctx, 'posts', {
      values: postValues({ title: 'Needle in haystack', excerpt: 'zebra', categories: [category.id] }),
      intent: 'publish',
    })
    const ids = async (params: Partial<ListParams> & { category?: number }) =>
      (await listDocuments(ctx, 'posts', { ...LIST, ...params })).rows.map((r) => r.id)

    expect(await ids({ status: 'published' })).toContain(id)
    expect(await ids({ status: 'draft' })).not.toContain(id)
    expect(await ids({ status: 'archived' })).not.toContain(id)
    expect(await ids({ status: 'scheduled' })).not.toContain(id)
    expect(await ids({ q: 'needle' })).toEqual([id])
    expect(await ids({ q: 'zebra' })).toEqual([id])
    expect(await ids({ category: category.id })).toEqual([id])

    const page = await listDocuments(ctx, 'posts', { ...LIST, limit: 2 })
    expect(page.rows).toHaveLength(2)
    expect(page.totalPages).toBeGreaterThan(1)
  })
})

describe('documents: slugs', () => {
  it('generates Unicode slugs and normalizes manual ones', async () => {
    const thai = await saveDocument(ctx, 'posts', { values: postValues({ title: 'สวัสดีชาวโลก' }), intent: 'draft' })
    expect((await mainDoc(thai.id)).slug).toBe('สวัสดีชาวโลก')

    const manual = await saveDocument(ctx, 'posts', {
      values: postValues({ title: 'Anything', slug: 'my-custom-slug' }),
      intent: 'draft',
    })
    expect((await mainDoc(manual.id)).slug).toBe('my-custom-slug')
  })

  it('rejects a slug used by another document, including unpublished drafts', async () => {
    await saveDocument(ctx, 'posts', { values: postValues({ title: 'Taken slug' }), intent: 'draft' })
    const attempt = saveDocument(ctx, 'posts', {
      values: postValues({ title: 'Other', slug: 'taken-slug' }),
      intent: 'publish',
    })
    await expect(attempt).rejects.toBeInstanceOf(UserFacingError)
    await expect(attempt).rejects.toMatchObject({ fieldErrors: { slug: expect.any(String) } })
  })

  it('rejects invalid form values before touching Payload', async () => {
    await expect(saveDocument(ctx, 'posts', { values: postValues({ title: '' }), intent: 'draft' })).rejects.toThrow()
    await expect(
      saveDocument(ctx, 'posts', { values: postValues({ slug: 'Bad Slug!' }), intent: 'draft' }),
    ).rejects.toThrow()
    await expect(
      saveDocument(ctx, 'posts', {
        values: postValues({ seo: { title: '', description: '', image: null, canonicalUrl: 'javascript:alert(1)' } }),
        intent: 'draft',
      }),
    ).rejects.toThrow()
  })
})

describe('documents: rich text relations', () => {
  it('stores IDs for populated upload and internal link nodes, and returns media previews', async () => {
    const image = await uploadMedia(ctx, await asImage('inline.png'), { alt: 'Inline', caption: '', credit: '' })
    const target = await saveDocument(ctx, 'pages', {
      values: {
        title: 'Link target',
        slug: '',
        summary: '',
        heroImage: null,
        content: null,
        publishedAt: null,
        seo: { title: '', description: '', image: null, canonicalUrl: '' },
      } satisfies PageFormValues,
      intent: 'publish',
    })
    const content = {
      root: {
        type: 'root',
        format: '',
        indent: 0,
        version: 1,
        direction: 'ltr',
        children: [
          {
            type: 'upload',
            version: 3,
            format: '',
            id: '65f0c0ffee0000000000abcd',
            relationTo: 'media',
            value: { ...image, extra: 'ignored' },
            fields: { caption: 'An inline image' },
          },
          {
            type: 'paragraph',
            version: 1,
            format: '',
            indent: 0,
            direction: 'ltr',
            textFormat: 0,
            children: [
              {
                type: 'link',
                version: 3,
                format: '',
                indent: 0,
                direction: 'ltr',
                fields: { linkType: 'internal', newTab: false, url: 'https://stale', doc: { relationTo: 'pages', value: { id: target.id, title: 'x' } } },
                children: [{ type: 'text', text: 'see page', version: 1, detail: 0, format: 0, mode: 'normal', style: '' }],
              },
            ],
          },
        ],
      },
    }
    const { id } = await saveDocument(ctx, 'posts', {
      values: postValues({ title: 'Rich relations', content: content as PostFormValues['content'] }),
      intent: 'publish',
    })
    const stored = (await payload.findByID({ collection: 'posts', id, depth: 0, overrideAccess: true })).content as {
      root: { children: Record<string, unknown>[] }
    }
    expect(stored.root.children[0]).toMatchObject({ type: 'upload', value: image.id, relationTo: 'media' })
    const link = (stored.root.children[1].children as Record<string, unknown>[])[0]
    expect(link.fields).toEqual({ linkType: 'internal', newTab: false, doc: { relationTo: 'pages', value: target.id } })

    const edit = await getDocumentForEdit(ctx, 'posts', id)
    expect(edit?.media.map((m) => m.id)).toContain(image.id)
  })

  it('accepts every block the admin editor produces and renders it in the Content API', async () => {
    const t = (text: string) => ({ type: 'text', text, version: 1, detail: 0, format: 0, mode: 'normal', style: '' })
    const el = { format: '', indent: 0, direction: 'ltr' as const }
    const content = {
      root: {
        type: 'root',
        version: 1,
        ...el,
        children: [
          { type: 'heading', tag: 'h3', version: 1, ...el, children: [t('Section')] },
          {
            type: 'list',
            listType: 'check',
            start: 1,
            tag: 'ul',
            version: 1,
            ...el,
            children: [{ type: 'listitem', value: 1, checked: true, version: 1, ...el, children: [t('done')] }],
          },
          { type: 'quote', version: 1, ...el, children: [t('Quoted')] },
          { type: 'horizontalrule', version: 1 },
          {
            type: 'block',
            version: 2,
            format: '',
            fields: { id: '65f0c0ffee0000000000abd0', blockName: '', blockType: 'Code', language: 'typescript', code: 'if (a < b) {}' },
          },
        ],
      },
    }
    const { id } = await saveDocument(ctx, 'posts', {
      values: postValues({ title: 'Every block', content: content as PostFormValues['content'] }),
      intent: 'publish',
    })
    const stored = await payload.findByID({ collection: 'posts', id, depth: 0, overrideAccess: true })
    expect((stored.content as typeof content).root.children.map((n) => n.type)).toEqual([
      'heading',
      'list',
      'quote',
      'horizontalrule',
      'block',
    ])
    const html = richTextToHtml(sanitizeRichText(stored.content, { baseUrl: 'https://cms.example' })) ?? ''
    expect(html).toContain('<h3>Section</h3>')
    expect(html).toContain('<hr')
    expect(html).toContain('<pre><code class="language-typescript">if (a &lt; b) {}</code></pre>')
  })

  it('finds posts and pages as internal link targets', async () => {
    const results = await searchLinkTargets(ctx, 'link target')
    expect(results).toEqual(expect.arrayContaining([expect.objectContaining({ relationTo: 'pages', title: 'Link target' })]))
  })
})

describe('documents: scheduling, versions and deletion', () => {
  it('schedules a publish, runs it via the job queue, and can cancel schedules', async () => {
    const { id } = await saveDocument(ctx, 'posts', { values: postValues({ title: 'Scheduled post' }), intent: 'draft' })
    const at = new Date(Date.now() + 3_600_000)
    await scheduleDocument(ctx, 'posts', id, 'publish', at)

    let edit = await getDocumentForEdit(ctx, 'posts', id)
    expect(edit?.status.state).toBe('scheduled')
    expect(edit?.schedules).toHaveLength(1)
    expect((await listDocuments(ctx, 'posts', { ...LIST, status: 'scheduled' })).rows.map((r) => r.id)).toContain(id)
    await expect(scheduleDocument(ctx, 'posts', id, 'publish', at)).rejects.toBeInstanceOf(UserFacingError)
    await expect(scheduleDocument(ctx, 'posts', id, 'publish', new Date(Date.now() - 1000))).rejects.toBeInstanceOf(
      UserFacingError,
    )

    // Make the job due, then run the queue as the app's cron would.
    await payload.update({
      collection: 'payload-jobs',
      id: edit!.schedules[0].id,
      data: { waitUntil: new Date(Date.now() - 1000).toISOString() },
      overrideAccess: true,
    })
    await payload.jobs.run({ overrideAccess: true })
    expect((await mainDoc(id))._status).toBe('published')

    // A second schedule can be cancelled.
    await scheduleDocument(ctx, 'posts', id, 'unpublish', new Date(Date.now() + 7_200_000))
    edit = await getDocumentForEdit(ctx, 'posts', id)
    const job = edit!.schedules.find((s) => s.type === 'unpublish')!
    await cancelScheduledJob(ctx, 'posts', job.id)
    expect((await getDocumentForEdit(ctx, 'posts', id))?.schedules).toHaveLength(0)
  })

  it('lists versions and restores an earlier one as a draft', async () => {
    const { id } = await saveDocument(ctx, 'posts', { values: postValues({ title: 'Version one' }), intent: 'publish' })
    await saveDocument(ctx, 'posts', { id, values: postValues({ title: 'Version two', slug: 'version-one' }), intent: 'draft' })
    const versions = await listVersions(ctx, 'posts', id)
    expect(versions.map((v) => v.title)).toEqual(['Version two', 'Version one'])
    expect(versions[0].latest).toBe(true)

    await restoreVersion(ctx, 'posts', id, versions[1].id)
    const edit = await getDocumentForEdit(ctx, 'posts', id)
    expect(edit?.values.title).toBe('Version one')
    expect((await mainDoc(id)).title).toBe('Version one')

    const other = await saveDocument(ctx, 'posts', { values: postValues({ title: 'Other doc' }), intent: 'draft' })
    await expect(restoreVersion(ctx, 'posts', other.id, versions[1].id)).rejects.toBeInstanceOf(UserFacingError)
  })

  it('deletes documents', async () => {
    const a = await saveDocument(ctx, 'posts', { values: postValues({ title: 'Delete me A' }), intent: 'draft' })
    const b = await saveDocument(ctx, 'posts', { values: postValues({ title: 'Delete me B' }), intent: 'draft' })
    expect(await deleteDocuments(ctx, 'posts', [a.id, b.id])).toEqual({ deleted: 2 })
    expect(await getDocumentForEdit(ctx, 'posts', a.id)).toBeNull()
  })
})

describe('taxonomies', () => {
  it('creates, counts posts, rejects duplicate slugs and deletes', async () => {
    const tag = await saveTaxonomy(ctx, 'tags', { values: { name: 'TypeScript', slug: '' } })
    await saveDocument(ctx, 'posts', { values: postValues({ title: 'Tagged', tags: [tag.id] }), intent: 'publish' })
    const list = await listTaxonomy(ctx, 'tags', { page: 1, limit: 25, q: 'type', sort: 'name' })
    expect(list.rows).toEqual([expect.objectContaining({ name: 'TypeScript', slug: 'typescript', postCount: 1 })])

    await expect(saveTaxonomy(ctx, 'tags', { values: { name: 'Typescript', slug: '' } })).rejects.toMatchObject({
      fieldErrors: { slug: expect.any(String) },
    })
    const renamed = await saveTaxonomy(ctx, 'tags', { id: tag.id, values: { name: 'TS', slug: 'typescript' } })
    expect(renamed.name).toBe('TS')

    const author = await saveTaxonomy(ctx, 'authors', {
      values: { name: 'Yuki', slug: '', bio: 'Writes things', avatar: null, website: 'https://yuki.in.th' },
    })
    expect((await listOptions(ctx, 'authors')).map((o) => o.id)).toContain(author.id)
    await expect(
      saveTaxonomy(ctx, 'authors', { values: { name: 'Bad', slug: '', bio: '', avatar: null, website: 'ftp://x' } }),
    ).rejects.toThrow()

    expect(await deleteTaxonomy(ctx, 'tags', [tag.id])).toEqual({ deleted: 1 })
  })
})

describe('media', () => {
  it('uploads, lists, edits and deletes images', async () => {
    const media = await uploadMedia(ctx, await asImage('Holiday Photo.png'), { alt: 'Beach', caption: '', credit: 'Me' })
    expect(media.filename).toMatch(/^holiday-photo-[0-9a-f]{12}\.png$/)
    expect(media.url).toMatch(/^\/api\/media\/file\//)
    expect(media.thumbnailUrl).toMatch(/400x300\.webp$/)

    const list = await listMedia(ctx, { page: 1, limit: 24, q: 'beach' })
    expect(list.rows.map((m) => m.id)).toContain(media.id)

    const updated = await updateMedia(ctx, media.id, { alt: 'Sunny beach', caption: 'Summer', credit: '' })
    expect(updated).toMatchObject({ alt: 'Sunny beach', caption: 'Summer', credit: '' })

    expect(await deleteMedia(ctx, [media.id])).toEqual({ deleted: 1 })
  })

  it('rejects non-images, disguised files and missing alt text', async () => {
    const svg = new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'x.svg', { type: 'image/svg+xml' })
    await expect(uploadMedia(ctx, svg, { alt: 'x', caption: '', credit: '' })).rejects.toBeInstanceOf(UserFacingError)
    const disguised = new File(['<html><script>alert(1)</script></html>'], 'x.png', { type: 'image/png' })
    await expect(uploadMedia(ctx, disguised, { alt: 'x', caption: '', credit: '' })).rejects.toThrow()
    await expect(uploadMedia(ctx, await asImage('a.png'), { alt: '', caption: '', credit: '' })).rejects.toThrow()
  })
})

describe('dashboard', () => {
  it('summarizes content', async () => {
    const data = await getDashboardData(ctx)
    expect(data.counts.published).toBeGreaterThan(0)
    expect(data.counts.drafts).toBeGreaterThan(0)
    expect(data.counts.scheduled).toBeGreaterThan(0)
    expect(data.recentPosts.length).toBeGreaterThan(0)
  })
})
