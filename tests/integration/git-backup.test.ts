import type { Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { runAutoBackups } from '@/admin/services/git/auto'
import { backupToRemote, testGitRemote } from '@/admin/services/git/backup'
import { listBackupCommits, restoreFromRemote } from '@/admin/services/git/restore'
import { MAX_GIT_REMOTES } from '@/collections/GitRemotes'
import { encryptSecret } from '@/lib/secret-box'

import { startGitServer } from '../helpers/git-server'
import { bootPayload, create, lexical, pngFile } from '../helpers/payload'

let payload: Payload
let server: Awaited<ReturnType<typeof startGitServer>>

async function addRemote(overrides: Record<string, unknown> = {}) {
  return create(payload, {
    collection: 'git-remotes',
    overrideAccess: true,
    data: {
      name: `remote-${Math.random().toString(36).slice(2, 8)}`,
      url: server.url,
      branch: 'main',
      tokenEncrypted: encryptSecret(server.token),
      includeMedia: true,
      autoBackup: false,
      ...overrides,
    },
  })
}

/** A post body with an inline image and an internal link to a page. */
function richBody(mediaId: number, pageId: number) {
  const body = lexical('Intro')
  return {
    root: {
      ...body.root,
      children: [
        ...body.root.children,
        {
          type: 'upload',
          version: 3,
          format: '',
          id: '65f0c0ffee0000000000abcd',
          relationTo: 'media',
          value: mediaId,
          fields: {},
        },
        {
          type: 'paragraph',
          version: 1,
          direction: 'ltr',
          format: '',
          indent: 0,
          textFormat: 0,
          children: [
            {
              type: 'link',
              version: 3,
              direction: 'ltr',
              format: '',
              indent: 0,
              fields: {
                linkType: 'internal',
                newTab: false,
                doc: { relationTo: 'pages', value: pageId },
              },
              children: [
                {
                  type: 'text',
                  text: 'about',
                  version: 1,
                  detail: 0,
                  format: 0,
                  mode: 'normal',
                  style: '',
                },
              ],
            },
          ],
        },
      ],
    },
  }
}

beforeAll(async () => {
  payload = await bootPayload()
  server = await startGitServer()
})

afterAll(async () => {
  await server?.close()
})

describe('git backup and restore', () => {
  it('rejects a wrong token and accepts the right one', async () => {
    const bad = await addRemote({ tokenEncrypted: encryptSecret('nope') })
    await expect(testGitRemote(payload, bad.id)).rejects.toThrow(/Authentication failed/)
    const good = await addRemote()
    await expect(testGitRemote(payload, good.id)).resolves.toMatch(/will be created/)
    await payload.delete({ collection: 'git-remotes', where: {}, overrideAccess: true })
  })

  it(`allows at most ${MAX_GIT_REMOTES} remotes`, async () => {
    for (let i = 0; i < MAX_GIT_REMOTES; i++) await addRemote()
    await expect(addRemote()).rejects.toThrow(/at most 10/)
    await payload.delete({ collection: 'git-remotes', where: {}, overrideAccess: true })
  })

  it('backs content up, then restores it into an empty database with remapped IDs', async () => {
    // Bump IDs so the restored rows cannot coincidentally get the same ones.
    for (let i = 0; i < 3; i++)
      await create(payload, {
        collection: 'tags',
        data: { name: `Filler ${i}` },
        overrideAccess: true,
      })

    const image = await create(payload, {
      collection: 'media',
      data: { alt: 'A photo' },
      file: await pngFile('photo.png'),
      overrideAccess: true,
    })
    const author = await create(payload, {
      collection: 'authors',
      data: { name: 'Ann Writer', avatar: image.id },
      overrideAccess: true,
    })
    const category = await create(payload, {
      collection: 'categories',
      data: { name: 'Essays' },
      overrideAccess: true,
    })
    const page = await create(payload, {
      collection: 'pages',
      data: { title: 'About', content: lexical('Hi'), _status: 'published' },
      overrideAccess: true,
    })
    await create(payload, {
      collection: 'posts',
      overrideAccess: true,
      data: {
        title: 'First post',
        _status: 'published',
        featuredImage: image.id,
        author: author.id,
        categories: [category.id],
        content: richBody(image.id, page.id),
      },
    })
    await payload.updateGlobal({
      slug: 'branding',
      data: { name: 'My Studio', tagline: 'Words', icon: image.id },
      overrideAccess: true,
    })

    const remote = await addRemote()
    const first = await backupToRemote(payload, remote.id, {
      actor: { name: 'Tester', email: 't@example.com' },
    })
    expect(first.status).toBe('success')
    const files = server.git('ls-tree', '-r', '--name-only', 'main')
    expect(files).toMatch(/posts\/first-post-\d+\.md/)
    expect(files).toMatch(/media\/files\/.+\.png/)
    expect(files).toContain('settings/branding.json')
    expect(await backupToRemote(payload, remote.id)).toMatchObject({ status: 'unchanged' })

    // Auto backup picks up a later edit (when enabled on the remote).
    await payload.update({
      collection: 'git-remotes',
      id: remote.id,
      data: { autoBackup: true },
      overrideAccess: true,
    })
    await payload.update({
      collection: 'pages',
      id: page.id,
      data: { summary: 'Edited' },
      overrideAccess: true,
    })
    await runAutoBackups(payload)
    const commits = await listBackupCommits(payload, remote.id)
    expect(commits).toHaveLength(2)
    expect(commits[0]?.message).toMatch(/^Auto backup/)

    // Start over with an empty database, then restore the latest backup.
    payload = await bootPayload()
    for (let i = 0; i < 5; i++)
      await create(payload, {
        collection: 'tags',
        data: { name: `Other ${i}` },
        overrideAccess: true,
      })
    const target = await addRemote()
    const [latest] = await listBackupCommits(payload, target.id)
    const summary = await restoreFromRemote(payload, target.id, latest!.oid)
    expect(summary.warnings).toEqual([])
    expect(summary.created).toMatchObject({
      media: 1,
      authors: 1,
      categories: 1,
      posts: 1,
      pages: 1,
    })

    const {
      docs: [post],
    } = await payload.find({
      collection: 'posts',
      where: { slug: { equals: 'first-post' } },
      depth: 0,
      overrideAccess: true,
    })
    const {
      docs: [restoredPage],
    } = await payload.find({
      collection: 'pages',
      where: { slug: { equals: 'about' } },
      depth: 0,
      overrideAccess: true,
    })
    const {
      docs: [restoredImage],
    } = await payload.find({ collection: 'media', depth: 0, overrideAccess: true })
    const {
      docs: [restoredAuthor],
    } = await payload.find({ collection: 'authors', depth: 0, overrideAccess: true })
    const {
      docs: [restoredCategory],
    } = await payload.find({ collection: 'categories', depth: 0, overrideAccess: true })
    expect(post && restoredPage && restoredImage && restoredAuthor && restoredCategory).toBeTruthy()
    expect(restoredPage!.summary).toBe('Edited')
    expect(post!._status).toBe('published')
    expect(post!.featuredImage).toBe(restoredImage!.id)
    expect(post!.author).toBe(restoredAuthor!.id)
    expect(post!.categories).toEqual([restoredCategory!.id])
    expect(restoredAuthor!.avatar).toBe(restoredImage!.id)

    const children = (post!.content as { root: { children: Record<string, unknown>[] } }).root
      .children
    expect(children[1]).toMatchObject({ type: 'upload', value: restoredImage!.id })
    const link = (children[2]!.children as Record<string, unknown>[])[0]!
    expect(link.fields).toMatchObject({
      linkType: 'internal',
      doc: { relationTo: 'pages', value: restoredPage!.id },
    })

    const branding = await payload.findGlobal({ slug: 'branding', depth: 0, overrideAccess: true })
    expect(branding).toMatchObject({ name: 'My Studio', tagline: 'Words', icon: restoredImage!.id })

    // Restoring again matches by slug/filename and updates instead of duplicating.
    const again = await restoreFromRemote(payload, target.id, latest!.oid)
    expect(again.created).toEqual({})
    expect((await payload.count({ collection: 'posts', overrideAccess: true })).totalDocs).toBe(1)
    expect((await payload.count({ collection: 'media', overrideAccess: true })).totalDocs).toBe(1)
  })
})
