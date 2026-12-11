import { describe, expect, it } from 'vitest'

import { authenticateApiKey, extractBearerToken, matchesAnySecret } from '@/content-api/auth'

const READ = ['read-secret-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'read-secret-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb']
const PREVIEW = ['preview-secret-cccccccccccccccccccccccccccccc']

describe('extractBearerToken', () => {
  it('accepts a well-formed Bearer header', () => {
    expect(extractBearerToken('Bearer abc.DEF-123_~+/=')).toBe('abc.DEF-123_~+/=')
  })

  it.each([
    [null],
    [''],
    ['Bearer'],
    ['Bearer '],
    ['Basic abc'],
    ['bearer abc'],
    ['Token abc'],
    ['Bearer two words'],
    [`Bearer ${'x'.repeat(513)}`],
  ])('rejects %j', (header) => {
    expect(extractBearerToken(header)).toBeNull()
  })
})

describe('matchesAnySecret', () => {
  it('matches any configured secret (rotation)', () => {
    expect(matchesAnySecret(READ[0], READ)).toBe(true)
    expect(matchesAnySecret(READ[1], READ)).toBe(true)
  })

  it('rejects wrong, prefix, suffix and empty values', () => {
    expect(matchesAnySecret('nope', READ)).toBe(false)
    expect(matchesAnySecret(READ[0].slice(0, -1), READ)).toBe(false)
    expect(matchesAnySecret(`${READ[0]}x`, READ)).toBe(false)
    expect(matchesAnySecret('', READ)).toBe(false)
  })

  it('never matches when no secrets are configured', () => {
    expect(matchesAnySecret('anything', [])).toBe(false)
  })
})

describe('authenticateApiKey', () => {
  const secrets = { read: READ, preview: PREVIEW }

  it('grants read scope for read secrets', () => {
    expect(authenticateApiKey(`Bearer ${READ[0]}`, secrets)).toBe('read')
    expect(authenticateApiKey(`Bearer ${READ[1]}`, secrets)).toBe('read')
  })

  it('grants preview scope for preview secrets', () => {
    expect(authenticateApiKey(`Bearer ${PREVIEW[0]}`, secrets)).toBe('preview')
  })

  it('rejects missing or invalid credentials', () => {
    expect(authenticateApiKey(null, secrets)).toBeNull()
    expect(authenticateApiKey('Bearer wrong-secret', secrets)).toBeNull()
    expect(authenticateApiKey(READ[0], secrets)).toBeNull() // missing scheme
  })
})
