import { describe, expect, it } from 'vitest'

import { derivePublicStatus } from '@/fields/publishing'
import { countWords, estimateReadingTime, lexicalToPlainText } from '@/lib/richtext'
import { slugify, validateSlug } from '@/lib/slug'

describe('slugify', () => {
  it.each([
    ['Hello, World!', 'hello-world'],
    ['  Multiple   spaces  ', 'multiple-spaces'],
    ['Crème brûlée à la carte', 'creme-brulee-a-la-carte'],
    ['Next.js 16 & Payload 3', 'next-js-16-payload-3'],
    ['สวัสดี ชาวโลก', 'สวัสดี-ชาวโลก'],
    ['日本語のタイトル', '日本語のタイトル'],
    ['---', ''],
    ['', ''],
  ])('%j → %j', (input, expected) => {
    expect(slugify(input)).toBe(expected)
  })

  it('handles non-strings', () => {
    expect(slugify(undefined)).toBe('')
    expect(slugify(42)).toBe('')
  })

  it('limits length without a trailing hyphen', () => {
    const slug = slugify(`${'a'.repeat(119)} bbbb`)
    expect(slug.length).toBeLessThanOrEqual(120)
    expect(slug.endsWith('-')).toBe(false)
  })
})

describe('validateSlug', () => {
  it('accepts normalized slugs', () => {
    expect(validateSlug('hello-world')).toBe(true)
    expect(validateSlug('สวัสดี-ชาวโลก')).toBe(true)
  })

  it.each([['Hello'], ['a--b'], ['-a'], ['a-'], ['a b'], ['a/b'], [''], [null]])('rejects %j', (value) => {
    expect(validateSlug(value)).not.toBe(true)
  })
})

describe('rich text helpers', () => {
  const doc = {
    root: {
      type: 'root',
      children: [
        { type: 'heading', tag: 'h2', children: [{ type: 'text', text: 'Title here' }] },
        { type: 'paragraph', children: [{ type: 'text', text: 'First ' }, { type: 'text', text: 'paragraph.' }] },
        { type: 'block', fields: { blockType: 'code', code: 'const x = 1' } },
      ],
    },
  }

  it('extracts plain text including code blocks', () => {
    const text = lexicalToPlainText(doc)
    expect(text).toContain('Title here')
    expect(text).toContain('First paragraph.')
    expect(text).toContain('const x = 1')
  })

  it('returns empty text for invalid input', () => {
    expect(lexicalToPlainText(null)).toBe('')
    expect(lexicalToPlainText({ foo: 1 })).toBe('')
  })

  it('counts words across scripts', () => {
    expect(countWords("It's a well-known fact")).toBe(4)
    expect(countWords('')).toBe(0)
  })

  it('estimates reading time with a 1-minute minimum', () => {
    expect(estimateReadingTime('')).toBe(0)
    expect(estimateReadingTime('one two three')).toBe(1)
    expect(estimateReadingTime(Array(441).fill('word').join(' '))).toBe(3)
  })
})

describe('derivePublicStatus', () => {
  it('maps Payload status and the archive flag', () => {
    expect(derivePublicStatus({ _status: 'published', archived: false })).toBe('published')
    expect(derivePublicStatus({ _status: 'draft', archived: false })).toBe('draft')
    expect(derivePublicStatus({ _status: 'published', archived: true })).toBe('archived')
    expect(derivePublicStatus({})).toBe('draft')
  })
})
