import { describe, expect, it, vi } from 'vitest'

import { gitRemoteFormSchema } from '@/admin/schemas'
import { decryptSecret, encryptSecret } from '@/lib/secret-box'

vi.mock('@/content-api/serialize', () => ({ richTextToHtml: () => '<p>Body</p>' }))

const { describeGitError, fileSegment, toMarkdown } = await (async () => {
  const exp = await import('@/admin/services/git/export')
  const { describeGitError } = await import('@/admin/services/git/backup')
  return { ...exp, describeGitError }
})()

const SECRET = 'x'.repeat(40)

describe('secret box', () => {
  it('round-trips and uses a fresh IV', () => {
    const a = encryptSecret('ghp_token', SECRET)
    const b = encryptSecret('ghp_token', SECRET)
    expect(a).not.toBe(b)
    expect(a).not.toContain('ghp_token')
    expect(decryptSecret(a, SECRET)).toBe('ghp_token')
  })

  it('rejects a different key or tampered data', () => {
    const sealed = encryptSecret('ghp_token', SECRET)
    expect(() => decryptSecret(sealed, 'y'.repeat(40))).toThrow()
    expect(() => decryptSecret(`${sealed.slice(0, -2)}AA`, SECRET)).toThrow()
  })
})

describe('git remote form', () => {
  const base = {
    name: 'GitHub',
    url: 'https://github.com/me/backup.git',
    branch: 'main',
    username: '',
    authorName: '',
  }

  it('accepts an https remote', () => {
    expect(gitRemoteFormSchema.safeParse(base).success).toBe(true)
  })

  it.each([
    'git@github.com:me/backup.git',
    'ssh://github.com/me/x',
    'https://user:pw@github.com/me/x',
    'nope',
  ])('rejects %s', (url) =>
    expect(gitRemoteFormSchema.safeParse({ ...base, url }).success).toBe(false),
  )

  it.each(['../main', 'a..b', 'feat/', 'a b'])('rejects branch %s', (branch) => {
    expect(gitRemoteFormSchema.safeParse({ ...base, branch }).success).toBe(false)
  })
})

describe('export helpers', () => {
  it('makes safe file names', () => {
    expect(fileSegment('../../etc/passwd', 'x')).toBe('etc-passwd')
    expect(fileSegment('', 'untitled')).toBe('untitled')
  })

  it('writes front matter', () => {
    const md = toMarkdown({
      id: 3,
      title: 'Hello "there"',
      slug: 'hello',
      _status: 'published',
      content: {},
    })
    expect(md).toContain('title: "Hello \\"there\\""')
    expect(md).toContain('<p>Body</p>')
  })

  it('hides credentials in error messages', () => {
    expect(describeGitError(new Error('failed https://me:secret@host/x'))).not.toContain('secret')
    expect(describeGitError({ data: { statusCode: 401 } })).toMatch(/Authentication/)
  })
})

describe('restore remapping', async () => {
  const { mapRefs, remapRichText } = await import('@/admin/services/git/import')
  const maps = {
    media: new Map([[1, 11]]),
    posts: new Map<number, number>(),
    pages: new Map([[5, 50]]),
  }

  it('drops references it cannot map', () => {
    expect(mapRefs([1, 2, { id: 1 }], maps.media)).toEqual([11, 11])
  })

  it('remaps images and internal links, and neutralizes unknown ones', () => {
    const link = (value: number) => ({
      type: 'link',
      fields: { linkType: 'internal', doc: { relationTo: 'pages', value } },
      children: [],
    })
    const out = remapRichText(
      {
        root: {
          type: 'root',
          children: [
            { type: 'upload', value: 1 },
            { type: 'upload', value: 99 },
            { type: 'paragraph', children: [link(5), link(6)] },
          ],
        },
      },
      maps,
    ) as { root: { children: { children?: { fields: unknown }[] }[] } }
    const [image, paragraph] = out.root.children
    expect(out.root.children).toHaveLength(2)
    expect(image).toMatchObject({ value: 11 })
    expect(paragraph?.children?.[0]?.fields).toEqual({
      linkType: 'internal',
      doc: { relationTo: 'pages', value: 50 },
    })
    expect(paragraph?.children?.[1]?.fields).toEqual({ linkType: 'custom', url: '#' })
  })
})

describe('auto backup debounce', async () => {
  const backup = vi.fn(async () => ({ status: 'success' as const, commit: null, message: '' }))
  vi.doMock('@/admin/services/git/backup', () => ({ backupToRemote: backup }))
  const { queueAutoBackup, QUIET_MS, MAX_WAIT_MS } = await import('@/admin/services/git/auto')
  const payload = {
    find: vi.fn(async () => ({ docs: [{ id: 1 }, { id: 2 }] })),
    logger: { error: vi.fn() },
  } as never

  it('waits for a quiet period, but not forever', async () => {
    vi.useFakeTimers()
    try {
      const start = Date.now()
      queueAutoBackup(payload, start)
      await vi.advanceTimersByTimeAsync(QUIET_MS - 1)
      queueAutoBackup(payload, start + QUIET_MS - 1)
      await vi.advanceTimersByTimeAsync(QUIET_MS - 1)
      expect(backup).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(backup).toHaveBeenCalledTimes(2)

      backup.mockClear()
      // Constant edits: still runs once MAX_WAIT_MS has passed since the first.
      const begin = Date.now()
      for (let t = 0; t < MAX_WAIT_MS; t += QUIET_MS / 2) {
        queueAutoBackup(payload, begin + t)
        await vi.advanceTimersByTimeAsync(QUIET_MS / 2)
      }
      expect(backup).toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })
})
