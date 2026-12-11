import type { Payload } from 'payload'
import { beforeAll, describe, expect, it } from 'vitest'

import { createContentApi, type ContentApiConfig } from '@/content-api/router'

import { bootPayload, create, lexical, pngFile } from '../helpers/payload'

const READ_KEY = 'read-secret-current-0123456789abcdefghijklmn'
const OLD_READ_KEY = 'read-secret-previous-0123456789abcdefghijkl'
const PREVIEW_KEY = 'preview-secret-0123456789abcdefghijklmnopqrst'

const baseConfig: ContentApiConfig = {
  baseUrl: 'https://cms.test',
  readSecrets: [READ_KEY, OLD_READ_KEY],
  previewSecrets: [PREVIEW_KEY],
  rateLimitPerMinute: 1000,
  authFailuresPerMinute: 1000,
  cacheMaxAge: 60,
}

let payload: Payload
let api: ReturnType<typeof createContentApi>

function call(
  path: string,
  { key = READ_KEY, method = 'GET', headers = {} }: { key?: string | null; method?: string; headers?: Record<string, string> } = {},
) {
  const h = new Headers(headers)
  if (key) h.set('authorization', `Bearer ${key}`)
  const url = new URL(`https://cms.test/api/v1/${path}`)
  const segments = url.pathname.replace(/^\/api\/v1\/?/, '').split('/').filter(Boolean)
  return api(new Request(url, { method, headers: h }), segments)
}

async function json(path: string, opts?: Parameters<typeof call>[1]) {
  const res = await call(path, opts)
  return { res, body: await res.json() }
}

let mediaId: number

beforeAll(async () => {
  payload = await bootPayload()
  api = createContentApi({ getPayload: async () => payload, getConfig: () => baseConfig })

  const media = await create(payload, {
    collection: 'media',
    data: { alt: 'A blue rectangle' },
    file: await pngFile('cover.png', 800, 600),
    overrideAccess: true,
  })
  mediaId = media.id

  const author = await create(payload, { collection: 'authors', data: { name: 'Yuki' } })
  const tech = await create(payload, { collection: 'categories', data: { name: 'Technology', description: 'Tech posts' } })
  const life = await create(payload, { collection: 'categories', data: { name: 'Life' } })
  const tsTag = await create(payload, { collection: 'tags', data: { name: 'TypeScript' } })

  const past = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
  const future = new Date(Date.now() + 7 * 86_400_000).toISOString()

  // 12 published tech posts for pagination.
  for (let i = 1; i <= 12; i++) {
    await create(payload, {
      collection: 'posts',
      data: {
        title: `Published post ${String(i).padStart(2, '0')}`,
        excerpt: `Excerpt ${i}`,
        content: lexical(`Body of post ${i}.`),
        _status: 'published',
        publishedAt: past(i),
        categories: [tech.id],
        tags: i % 2 === 0 ? [tsTag.id] : [],
        author: author.id,
        featured: i <= 2,
        featuredImage: mediaId,
      },
    })
  }

  await create(payload, {
    collection: 'posts',
    data: {
      title: 'Life update',
      content: lexical('Talking about the quokka migration season.'),
      _status: 'published',
      publishedAt: past(20),
      categories: [life.id],
    },
  })

  // Non-public states.
  await create(payload, {
    collection: 'posts',
    draft: true,
    data: { title: 'Unpublished draft', content: lexical('secret quokka draft'), _status: 'draft', categories: [tech.id] },
  })
  await create(payload, {
    collection: 'posts',
    data: { title: 'Archived post', content: lexical('old quokka'), _status: 'published', archived: true, publishedAt: past(30) },
  })
  await create(payload, {
    collection: 'posts',
    data: { title: 'Embargoed post', content: lexical('future quokka'), _status: 'published', publishedAt: future },
  })

  await create(payload, {
    collection: 'pages',
    data: { title: 'About', content: lexical('About me.'), _status: 'published' },
  })
  await create(payload, {
    collection: 'pages',
    draft: true,
    data: { title: 'Secret page', content: lexical('Hidden'), _status: 'draft' },
  })
})

describe('authentication', () => {
  it.each([
    ['posts'],
    ['posts/published-post-01'],
    ['posts/featured'],
    ['categories'],
    ['tags'],
    ['pages/about'],
    [`media/1`],
    ['does-not-exist'],
    [''],
  ])('GET /%s without a key → 401', async (path) => {
    const { res, body } = await json(path, { key: null })
    expect(res.status).toBe(401)
    expect(res.headers.get('www-authenticate')).toContain('Bearer')
    expect(body).toEqual({ success: false, error: { code: 'UNAUTHORIZED', message: 'Missing or invalid API key' } })
  })

  it('rejects a wrong key and a malformed header', async () => {
    expect((await call('posts', { key: 'wrong-key-0123456789abcdefghijklmnop' })).status).toBe(401)
    expect((await call('posts', { key: null, headers: { authorization: READ_KEY } })).status).toBe(401)
    expect((await call('posts', { key: null, headers: { authorization: `Basic ${READ_KEY}` } })).status).toBe(401)
  })

  it('accepts every active key (rotation)', async () => {
    expect((await call('posts', { key: READ_KEY })).status).toBe(200)
    expect((await call('posts', { key: OLD_READ_KEY })).status).toBe(200)
    expect((await call('posts', { key: PREVIEW_KEY })).status).toBe(200)
  })

  it('does not accept the key via query string', async () => {
    expect((await call(`posts?token=${READ_KEY}`, { key: null })).status).toBe(401)
  })

  it('locks out a client after repeated authentication failures', async () => {
    const strict = createContentApi({
      getPayload: async () => payload,
      getConfig: () => ({ ...baseConfig, authFailuresPerMinute: 3 }),
    })
    const attempt = (key: string) =>
      strict(
        new Request('https://cms.test/api/v1/posts', {
          headers: { authorization: `Bearer ${key}`, 'cf-connecting-ip': '203.0.113.9' },
        }),
        ['posts'],
      )
    for (let i = 0; i < 3; i++) expect((await attempt('bad-key-0123456789abcdefghijklmnopq')).status).toBe(401)
    const locked = await attempt(READ_KEY) // even a valid key is refused during lockout
    expect(locked.status).toBe(429)
    expect(Number(locked.headers.get('retry-after'))).toBeGreaterThan(0)
  })

  it('rate limits authenticated clients', async () => {
    const strict = createContentApi({
      getPayload: async () => payload,
      getConfig: () => ({ ...baseConfig, rateLimitPerMinute: 2 }),
    })
    const req = () =>
      strict(new Request('https://cms.test/api/v1/tags', { headers: { authorization: `Bearer ${READ_KEY}` } }), ['tags'])
    expect((await req()).status).toBe(200)
    expect((await req()).status).toBe(200)
    const limited = await req()
    expect(limited.status).toBe(429)
    expect((await limited.json()).error.code).toBe('RATE_LIMITED')
  })
})

describe('read-only enforcement', () => {
  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('%s with a valid key → 405', async (method) => {
    const res = await call('posts', { method })
    expect(res.status).toBe(405)
    expect(res.headers.get('allow')).toBe('GET, HEAD')
  })

  it('write methods without a key → 401 (auth is checked first)', async () => {
    expect((await call('posts', { method: 'POST', key: null })).status).toBe(401)
  })

  it('a preview key cannot write either', async () => {
    expect((await call('posts/published-post-01', { method: 'DELETE', key: PREVIEW_KEY })).status).toBe(405)
    const still = await payload.find({ collection: 'posts', where: { slug: { equals: 'published-post-01' } }, overrideAccess: true })
    expect(still.totalDocs).toBe(1)
  })
})

describe('publication rules', () => {
  it('lists only published, non-archived, non-embargoed posts', async () => {
    const { body } = await json('posts?limit=100')
    const titles: string[] = body.data.map((p: { title: string }) => p.title)
    expect(body.pagination.totalDocs).toBe(13)
    expect(titles).not.toContain('Unpublished draft')
    expect(titles).not.toContain('Archived post')
    expect(titles).not.toContain('Embargoed post')
    expect(body.data.every((p: { status: string }) => p.status === 'published')).toBe(true)
  })

  it.each(['unpublished-draft', 'archived-post', 'embargoed-post'])('GET posts/%s → 404', async (slug) => {
    const { res, body } = await json(`posts/${slug}`)
    expect(res.status).toBe(404)
    expect(body.error.code).toBe('NOT_FOUND')
  })

  it('rejects attempts to request drafts through query parameters', async () => {
    for (const qs of ['status=draft', 'draft=true', '_status=draft', 'where[_status][equals]=draft', 'preview=true']) {
      const res = await call(`posts?${qs}`)
      expect(res.status).toBe(400)
    }
  })

  it('search never matches non-public posts', async () => {
    const { body } = await json('posts?q=quokka')
    expect(body.data.map((p: { title: string }) => p.title)).toEqual(['Life update'])
  })

  it('keeps serving the published version while a newer draft exists', async () => {
    const [post] = (
      await payload.find({ collection: 'posts', where: { slug: { equals: 'published-post-03' } }, overrideAccess: true })
    ).docs
    await payload.update({
      collection: 'posts',
      id: post.id,
      draft: true,
      data: { title: 'DRAFT TITLE CHANGE', content: lexical('unpublished edits') },
    })
    const { body } = await json('posts/published-post-03')
    expect(body.data.title).toBe('Published post 03')
    expect(JSON.stringify(body.data.content)).not.toContain('unpublished edits')
  })

  it('hides draft and archived pages', async () => {
    expect((await call('pages/secret-page')).status).toBe(404)
    const { body } = await json('pages')
    expect(body.data.map((p: { slug: string }) => p.slug)).toEqual(['about'])
  })
})

describe('preview access', () => {
  it('a read key cannot preview', async () => {
    const { res, body } = await json('posts/unpublished-draft?preview=true')
    expect(res.status).toBe(403)
    expect(body.error.code).toBe('FORBIDDEN')
  })

  it('a preview key can fetch drafts explicitly, uncached', async () => {
    const res = await call('posts/unpublished-draft?preview=true', { key: PREVIEW_KEY })
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect((await res.json()).data).toMatchObject({ title: 'Unpublished draft', status: 'draft' })
  })

  it('a preview key without ?preview still sees only published content', async () => {
    expect((await call('posts/unpublished-draft', { key: PREVIEW_KEY })).status).toBe(404)
  })
})

describe('pagination, sorting, filtering', () => {
  it('paginates with a consistent envelope', async () => {
    const { res, body } = await json('posts?page=2&limit=5')
    expect(res.status).toBe(200)
    expect(body.success).toBe(true)
    expect(body.data).toHaveLength(5)
    expect(body.pagination).toEqual({
      page: 2,
      limit: 5,
      totalDocs: 13,
      totalPages: 3,
      hasNextPage: true,
      hasPrevPage: true,
    })
  })

  it('returns an empty page beyond the end', async () => {
    const { body } = await json('posts?page=99&limit=5')
    expect(body.data).toEqual([])
    expect(body.pagination.hasNextPage).toBe(false)
  })

  it('sorts newest first by default and supports other sorts', async () => {
    const { body } = await json('posts?limit=3')
    expect(body.data.map((p: { title: string }) => p.title)).toEqual([
      'Published post 01',
      'Published post 02',
      'Published post 03',
    ])
    const asc = await json('posts?limit=1&sort=title')
    expect(asc.body.data[0].title).toBe('Life update')
  })

  it('filters by category, tag and featured', async () => {
    expect((await json('posts?category=life')).body.pagination.totalDocs).toBe(1)
    expect((await json('posts?category=technology&limit=100')).body.pagination.totalDocs).toBe(12)
    expect((await json('posts?tag=typescript&limit=100')).body.pagination.totalDocs).toBe(6)
    expect((await json('posts?category=does-not-exist')).body.pagination.totalDocs).toBe(0)
    const featured = await json('posts/featured')
    expect(featured.body.data.map((p: { title: string }) => p.title)).toEqual(['Published post 01', 'Published post 02'])
  })

  it('searches title, excerpt and body text', async () => {
    expect((await json('posts?q=Excerpt 7')).body.data.map((p: { title: string }) => p.title)).toEqual(['Published post 07'])
    expect((await json('posts?q=Body of post 11')).body.data.map((p: { title: string }) => p.title)).toEqual(['Published post 11'])
  })

  it('validates query parameters with useful messages', async () => {
    const { res, body } = await json('posts?limit=1000&sort=hash')
    expect(res.status).toBe(400)
    expect(body.error.code).toBe('BAD_REQUEST')
    expect(body.error.details.map((d: { parameter: string }) => d.parameter).sort()).toEqual(['limit', 'sort'])
  })

  it('rejects malformed slugs and ids', async () => {
    expect((await call('posts/..%2F..%2Fetc')).status).toBe(400)
    expect((await call('media/abc')).status).toBe(400)
    expect((await call('media/-1')).status).toBe(400)
  })
})

describe('response shape', () => {
  it('lists post summaries without body content or internal fields', async () => {
    const { body } = await json('posts?limit=1')
    const post = body.data[0]
    expect(Object.keys(post).sort()).toEqual(
      [
        'author',
        'categories',
        'excerpt',
        'featured',
        'featuredImage',
        'id',
        'publishedAt',
        'readingTime',
        'seo',
        'slug',
        'status',
        'tags',
        'title',
        'updatedAt',
      ].sort(),
    )
    const serialized = JSON.stringify(body)
    for (const internal of ['searchText', '_status', 'archived', 'generateSlug', 'clerkUserId', 'password']) {
      expect(serialized).not.toContain(internal)
    }
  })

  it('returns full post detail with populated relations and absolute media URLs', async () => {
    const { body } = await json('posts/published-post-02')
    expect(body.data).toMatchObject({
      title: 'Published post 02',
      slug: 'published-post-02',
      status: 'published',
      readingTime: 1,
      featured: true,
      author: { name: 'Yuki', slug: 'yuki' },
      categories: [{ name: 'Technology', slug: 'technology', description: 'Tech posts' }],
      tags: [{ name: 'TypeScript', slug: 'typescript' }],
      seo: { title: null, description: null, image: null, canonicalUrl: null },
    })
    expect(body.data.content.root.children[0].children[0].text).toBe('Body of post 2.')
    expect(body.data.featuredImage.url).toMatch(/^https:\/\/cms\.test\/api\/media\/file\/.+\.png$/)
    expect(body.data.featuredImage.alt).toBe('A blue rectangle')
    expect(body.data.featuredImage.sizes.thumbnail.url).toMatch(/^https:\/\/cms\.test\//)
  })

  it('supports field selection and HTML rendering', async () => {
    const { body } = await json('posts/published-post-02?fields=title,contentHtml')
    expect(body.data).toEqual({ id: expect.any(Number), slug: 'published-post-02', title: 'Published post 02', contentHtml: '<p>Body of post 2.</p>' })
    const both = await json('posts/published-post-02?format=both')
    expect(both.body.data.content).toBeTypeOf('object')
    expect(both.body.data.contentHtml).toContain('Body of post 2.')
  })

  it('serves categories, tags, pages and media', async () => {
    const categories = await json('categories')
    expect(categories.body.data.map((c: { slug: string }) => c.slug)).toEqual(['life', 'technology'])
    expect((await json('categories/technology')).body.data).toEqual({
      id: expect.any(Number),
      name: 'Technology',
      slug: 'technology',
      description: 'Tech posts',
    })
    expect((await call('categories/nope')).status).toBe(404)
    expect((await json('tags/typescript')).body.data.name).toBe('TypeScript')
    expect((await json('pages/about')).body.data).toMatchObject({ title: 'About', status: 'published' })
    const media = await json(`media/${mediaId}`)
    expect(media.body.data).toMatchObject({ id: mediaId, alt: 'A blue rectangle', mimeType: 'image/png' })
    expect((await call('media/999999')).status).toBe(404)
  })

  it('returns JSON 404s for unknown endpoints', async () => {
    const { res, body } = await json('posts/a/b/c')
    expect(res.status).toBe(404)
    expect(body.success).toBe(false)
  })
})

describe('caching', () => {
  it('sets private cache headers and supports conditional requests', async () => {
    const first = await call('posts?limit=2')
    expect(first.headers.get('cache-control')).toBe('private, max-age=60, stale-while-revalidate=300')
    expect(first.headers.get('vary')).toBe('Authorization')
    const etag = first.headers.get('etag')!
    expect(etag).toBeTruthy()

    const second = await call('posts?limit=2', { headers: { 'if-none-match': etag } })
    expect(second.status).toBe(304)
    expect(await second.text()).toBe('')
  })

  it('changes the ETag when content changes', async () => {
    const before = (await call('tags')).headers.get('etag')
    await create(payload, { collection: 'tags', data: { name: 'New tag' } })
    const after = (await call('tags')).headers.get('etag')
    expect(after).not.toBe(before)
  })
})
