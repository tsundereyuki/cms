import { describe, expect, it } from 'vitest'

import { isAllowedClerkUser } from '@/auth/allowlist'
import { isTrustedRequestOrigin } from '@/auth/origin'
import { ApiError, computeETag, errorResponse, jsonResponse } from '@/content-api/http'
import { parseQuery, postListQuery } from '@/content-api/query'
import { FixedWindowRateLimiter, getClientKey } from '@/content-api/rate-limit'
import { EnvValidationError, parseEnv } from '@/lib/env'

describe('rate limiter', () => {
  it('allows up to the limit, then blocks until the window resets', () => {
    let now = 0
    const limiter = new FixedWindowRateLimiter(3, 60_000, () => now)
    expect(limiter.hit('a').allowed).toBe(true)
    expect(limiter.hit('a').allowed).toBe(true)
    expect(limiter.hit('a').allowed).toBe(true)
    const blocked = limiter.hit('a')
    expect(blocked.allowed).toBe(false)
    expect(blocked.remaining).toBe(0)
    expect(limiter.hit('b').allowed).toBe(true) // independent keys
    now = 60_001
    expect(limiter.hit('a').allowed).toBe(true)
  })

  it('peek does not consume', () => {
    const limiter = new FixedWindowRateLimiter(1)
    expect(limiter.peek('x').allowed).toBe(true)
    expect(limiter.peek('x').allowed).toBe(true)
    limiter.hit('x')
    expect(limiter.peek('x').allowed).toBe(false)
  })

  it('identifies clients from proxy headers', () => {
    expect(getClientKey(new Headers({ 'cf-connecting-ip': '1.2.3.4', 'x-forwarded-for': '5.6.7.8' }))).toBe('1.2.3.4')
    expect(getClientKey(new Headers({ 'x-forwarded-for': '5.6.7.8, 10.0.0.1' }))).toBe('5.6.7.8')
    expect(getClientKey(new Headers())).toBe('unknown')
  })
})

describe('query validation', () => {
  const parse = (qs: string) => parseQuery(postListQuery, new URLSearchParams(qs))

  it('applies defaults', () => {
    expect(parse('')).toMatchObject({ page: 1, limit: 10, sort: '-publishedAt', format: 'json' })
  })

  it('coerces and validates values', () => {
    expect(parse('page=2&limit=25&sort=title&featured=true&fields=title,content')).toMatchObject({
      page: 2,
      limit: 25,
      sort: 'title',
      featured: true,
      fields: ['title', 'content'],
    })
  })

  it.each([
    ['page=0'],
    ['page=abc'],
    ['limit=101'],
    ['limit=-1'],
    ['sort=password'],
    ['status=draft'],
    ['draft=true'],
    ['category=Not A Slug'],
    ['fields=title,hash'],
    ['page=1&page=2'],
    [`q=${'x'.repeat(101)}`],
  ])('rejects %s with a 400 ApiError', (qs) => {
    try {
      parse(qs)
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError)
      expect((error as ApiError).status).toBe(400)
    }
  })
})

describe('HTTP helpers', () => {
  it('returns the standard envelope with ETag and private caching', async () => {
    const res = jsonResponse(new Request('https://cms.test/api/v1/posts'), { data: [1] }, { maxAge: 60 })
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('private, max-age=60, stale-while-revalidate=300')
    expect(res.headers.get('etag')).toMatch(/^W\/"/)
    expect(await res.json()).toEqual({ success: true, data: [1] })
  })

  it('returns 304 when If-None-Match matches', () => {
    const body = JSON.stringify({ success: true, data: [1] })
    const etag = computeETag(body)
    const res = jsonResponse(
      new Request('https://cms.test/api/v1/posts', { headers: { 'if-none-match': etag } }),
      { data: [1] },
      { maxAge: 60 },
    )
    expect(res.status).toBe(304)
  })

  it('formats errors consistently and never caches them', async () => {
    const res = errorResponse(new ApiError(404, 'NOT_FOUND', 'Post not found'))
    expect(res.status).toBe(404)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({ success: false, error: { code: 'NOT_FOUND', message: 'Post not found' } })
  })
})

describe('admin request guards', () => {
  it('allowlist matches exact Clerk user IDs only', () => {
    expect(isAllowedClerkUser('user_a', ['user_a'])).toBe(true)
    expect(isAllowedClerkUser('user_b', ['user_a'])).toBe(false)
    expect(isAllowedClerkUser('user_a ', ['user_a'])).toBe(false)
    expect(isAllowedClerkUser(null, ['user_a'])).toBe(false)
    expect(isAllowedClerkUser('user_a', [])).toBe(false)
  })

  const origin = 'https://cms.test'
  it('allows safe methods regardless of origin', () => {
    expect(isTrustedRequestOrigin({ allowedOrigin: origin, headers: new Headers({ origin: 'https://evil.test' }), method: 'GET' })).toBe(true)
  })

  it('requires same origin for unsafe methods', () => {
    expect(isTrustedRequestOrigin({ allowedOrigin: origin, headers: new Headers({ origin }), method: 'POST' })).toBe(true)
    expect(isTrustedRequestOrigin({ allowedOrigin: origin, headers: new Headers({ 'sec-fetch-site': 'same-origin' }), method: 'PATCH' })).toBe(true)
    expect(isTrustedRequestOrigin({ allowedOrigin: origin, headers: new Headers({ origin: 'https://evil.test' }), method: 'POST' })).toBe(false)
    expect(isTrustedRequestOrigin({ allowedOrigin: origin, headers: new Headers({ 'sec-fetch-site': 'cross-site' }), method: 'DELETE' })).toBe(false)
    expect(isTrustedRequestOrigin({ allowedOrigin: origin, headers: new Headers(), method: 'POST' })).toBe(false)
  })
})

describe('environment validation', () => {
  const valid = {
    NODE_ENV: 'production',
    PUBLIC_SERVER_URL: 'https://cms.example.com/',
    PAYLOAD_SECRET: 'x'.repeat(32),
    DATABASE_URL: 'postgres://u:p@db:5432/cms',
    CLERK_PUBLISHABLE_KEY: 'pk_live_abc',
    CLERK_SECRET_KEY: 'sk_live_abc',
    CLERK_ALLOWED_USER_IDS: 'user_abc, user_def',
    CMS_API_SECRETS: 'k'.repeat(32),
  }

  it('parses a valid production environment', () => {
    const env = parseEnv(valid)
    expect(env.PUBLIC_SERVER_URL).toBe('https://cms.example.com')
    expect(env.CLERK_ALLOWED_USER_IDS).toEqual(['user_abc', 'user_def'])
    expect(env.CMS_API_SECRETS).toHaveLength(1)
    expect(env.CMS_API_PREVIEW_SECRETS).toEqual([])
  })

  it.each([
    ['short API secret', { CMS_API_SECRETS: 'short' }],
    ['missing API secret', { CMS_API_SECRETS: '' }],
    ['empty allowlist in production', { CLERK_ALLOWED_USER_IDS: '' }],
    ['malformed Clerk user ID', { CLERK_ALLOWED_USER_IDS: 'alice@example.com' }],
    ['short Payload secret', { PAYLOAD_SECRET: 'short' }],
    ['non-postgres database', { DATABASE_URL: 'sqlite://file.db' }],
    ['preview secret reused as read secret', { CMS_API_PREVIEW_SECRETS: 'k'.repeat(32) }],
  ])('rejects %s', (_, override) => {
    expect(() => parseEnv({ ...valid, ...override })).toThrow(EnvValidationError)
  })

  it('never includes secret values in error messages', () => {
    const secret = 'super-secret-value-that-is-too-short'
    try {
      parseEnv({ ...valid, PAYLOAD_SECRET: 'abc', CMS_API_SECRETS: secret.slice(0, 10) })
    } catch (error) {
      expect(String(error)).not.toContain(secret.slice(0, 10))
    }
  })
})
