import { readdirSync } from 'node:fs'

import type { Payload } from 'payload'
import { beforeAll, describe, expect, it } from 'vitest'

import { bootPayload, create, lexical, pngFile } from '../helpers/payload'

let payload: Payload

beforeAll(async () => {
  payload = await bootPayload()
})

describe('slugs', () => {
  it('generates slugs from titles, including non-Latin scripts', async () => {
    const post = await create(payload, { collection: 'posts', data: { title: 'Hello, World!' } })
    expect(post.slug).toBe('hello-world')
    const thai = await create(payload, { collection: 'posts', data: { title: 'สวัสดี ชาวโลก' } })
    expect(thai.slug).toBe('สวัสดี-ชาวโลก')
    const category = await create(payload, { collection: 'categories', data: { name: 'Web Development' } })
    expect(category.slug).toBe('web-development')
  })

  it('allows manual slugs and normalizes them', async () => {
    const post = await create(payload, {
      collection: 'posts',
      data: { title: 'Something', slug: 'My Custom Slug', generateSlug: false },
    })
    expect(post.slug).toBe('my-custom-slug')
  })

  it('enforces slug uniqueness', async () => {
    await create(payload, { collection: 'posts', data: { title: 'Unique', slug: 'unique-slug', generateSlug: false } })
    await expect(
      create(payload, { collection: 'posts', data: { title: 'Other', slug: 'unique-slug', generateSlug: false } }),
    ).rejects.toThrow()
    await create(payload, { collection: 'tags', data: { name: 'Dup' } })
    await expect(create(payload, { collection: 'tags', data: { name: 'Dup' } })).rejects.toThrow()
  })

  it('falls back to the title when a manual slug normalizes to nothing', async () => {
    const post = await create(payload, {
      collection: 'posts',
      data: { title: 'Fallback Title', slug: '---', generateSlug: false },
    })
    expect(post.slug).toBe('fallback-title')
  })
})

describe('derived post fields', () => {
  it('computes reading time and search text from content', async () => {
    const words = Array(500).fill('word').join(' ')
    const post = await create(payload, {
      collection: 'posts',
      data: { title: 'Long read', content: lexical(words, 'Closing paragraph.') },
    })
    expect(post.readingTime).toBe(3)
    expect(post.searchText).toContain('Closing paragraph.')
  })

  it('stamps publishedAt on first publish only', async () => {
    const draft = await create(payload, { collection: 'posts', draft: true, data: { title: 'Draft first', _status: 'draft' } })
    expect(draft.publishedAt ?? null).toBeNull()
    const published = await payload.update({ collection: 'posts', id: draft.id, data: { _status: 'published' } })
    expect(published.publishedAt).toBeTruthy()
    const republished = await payload.update({ collection: 'posts', id: draft.id, data: { title: 'Edited' } })
    expect(republished.publishedAt).toBe(published.publishedAt)
  })

  it('rejects unsafe canonical URLs', async () => {
    await expect(
      create(payload, { collection: 'posts', data: { title: 'Bad canonical', seo: { canonicalUrl: 'javascript:alert(1)' } } }),
    ).rejects.toThrow()
  })
})

describe('uploads', () => {
  it('accepts a valid image and generates resized variants with unguessable names', async () => {
    const doc = await create(payload, {
      collection: 'media',
      data: { alt: 'Test image' },
      file: await pngFile('My Holiday Photo.png', 800, 600),
    })
    expect(doc.filename).toMatch(/^my-holiday-photo-[0-9a-f]{12}\.png$/)
    expect(doc.sizes?.thumbnail?.filename).toBeTruthy()
    expect(doc.sizes?.thumbnail?.mimeType).toBe('image/webp')
    expect(doc.width).toBe(800)
    const files = readdirSync(process.env.MEDIA_DIR!)
    expect(files).toContain(doc.filename)
  })

  it('requires alt text', async () => {
    await expect(create(payload, { collection: 'media', data: {} as { alt: string }, file: await pngFile() })).rejects.toThrow()
  })

  it('rejects files over the size limit', async () => {
    const big = Buffer.alloc(1024 * 1024 + 1, 1)
    await expect(
      create(payload, {
        collection: 'media',
        data: { alt: 'too big' },
        file: { data: big, mimetype: 'image/png', name: 'big.png', size: big.length },
      }),
    ).rejects.toThrow(/too large/i)
  })

  it('rejects disallowed MIME types', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
    await expect(
      create(payload, {
        collection: 'media',
        data: { alt: 'svg' },
        file: { data: svg, mimetype: 'image/svg+xml', name: 'x.svg', size: svg.length },
      }),
    ).rejects.toThrow()
    const exe = Buffer.from('MZ\x90\x00fake executable')
    await expect(
      create(payload, {
        collection: 'media',
        data: { alt: 'exe' },
        file: { data: exe, mimetype: 'application/octet-stream', name: 'x.exe', size: exe.length },
      }),
    ).rejects.toThrow()
  })

  it('rejects content that does not match the declared image type', async () => {
    const fake = Buffer.from('this is plain text pretending to be a png')
    await expect(
      create(payload, {
        collection: 'media',
        data: { alt: 'fake' },
        file: { data: fake, mimetype: 'image/png', name: 'fake.png', size: fake.length },
      }),
    ).rejects.toThrow()
  })

  it('anonymous users cannot upload through access control', async () => {
    await expect(
      create(payload, {
        collection: 'media',
        data: { alt: 'anon' },
        file: await pngFile(),
        overrideAccess: false,
      }),
    ).rejects.toThrow()
  })
})
