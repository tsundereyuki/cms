import { handleEndpoints, type Payload } from 'payload'
import { beforeAll, describe, expect, it } from 'vitest'

import { authenticateWithClerk } from '@/auth/clerk-strategy'

import { sessionCookie } from '../helpers/clerk-token'
import { bootPayload, lexical } from '../helpers/payload'

const ORIGIN = 'https://cms.test'
const ALLOWED = 'user_allowed01'
const STRANGER = 'user_stranger99'

let payload: Payload

/** Issue a request through Payload's real REST handler (the one /api/[...slug] uses). */
async function rest(
  method: string,
  path: string,
  { cookie, origin, body }: { cookie?: string; origin?: string | null; body?: unknown } = {},
) {
  const headers = new Headers({ 'content-type': 'application/json' })
  if (cookie) headers.set('cookie', cookie)
  if (origin !== null) headers.set('origin', origin ?? ORIGIN)
  const { default: config } = await import('@/payload.config')
  return handleEndpoints({
    config,
    request: new Request(`${ORIGIN}/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  })
}

beforeAll(async () => {
  payload = await bootPayload()
  await payload.create({
    collection: 'posts',
    data: { title: 'Secret draft', content: lexical('draft body'), _status: 'draft' },
    draft: true,
  })
})

describe('Clerk auth strategy', () => {
  it('returns no user without a session cookie', async () => {
    const result = await authenticateWithClerk({ headers: new Headers(), payload })
    expect(result.user).toBeNull()
  })

  it('authenticates an allowlisted Clerk user and provisions the admin record', async () => {
    const headers = new Headers({ cookie: await sessionCookie(ALLOWED), host: 'cms.test' })
    const result = await authenticateWithClerk({ headers, payload })
    expect(result.user).toMatchObject({ clerkUserId: ALLOWED, collection: 'users' })

    // Second sign-in reuses the same record.
    const again = await authenticateWithClerk({ headers, payload })
    expect(again.user?.id).toBe(result.user?.id)
    const { totalDocs } = await payload.count({ collection: 'users', overrideAccess: true })
    expect(totalDocs).toBe(1)
  })

  it('rejects a valid Clerk session for a user who is not allowlisted, and does not provision them', async () => {
    const headers = new Headers({ cookie: await sessionCookie(STRANGER) })
    const result = await authenticateWithClerk({ headers, payload })
    expect(result.user).toBeNull()
    const { totalDocs } = await payload.count({
      collection: 'users',
      where: { clerkUserId: { equals: STRANGER } },
      overrideAccess: true,
    })
    expect(totalDocs).toBe(0)
  })

  it('rejects expired, forged and wrong-party tokens', async () => {
    const expired = await sessionCookie(ALLOWED, { issuedAt: Math.floor(Date.now() / 1000) - 3600, expiresInSeconds: 60 })
    expect((await authenticateWithClerk({ headers: new Headers({ cookie: expired }), payload })).user).toBeNull()

    const otherParty = await sessionCookie(ALLOWED, { azp: 'https://evil.test' })
    expect((await authenticateWithClerk({ headers: new Headers({ cookie: otherParty }), payload })).user).toBeNull()

    const valid = await sessionCookie(ALLOWED)
    const tampered = valid.replace(/(__session=[^.]+\.)([^.]+)/, (_, head: string, body: string) => {
      const claims = JSON.parse(Buffer.from(body, 'base64url').toString())
      claims.sub = STRANGER
      return head + Buffer.from(JSON.stringify(claims)).toString('base64url')
    })
    expect((await authenticateWithClerk({ headers: new Headers({ cookie: tampered }), payload })).user).toBeNull()

    const garbage = '__session=not-a-jwt; __client_uat=1'
    expect((await authenticateWithClerk({ headers: new Headers({ cookie: garbage }), payload })).user).toBeNull()
  })

  it('works on a Clerk instance shared with other apps (suffixed cookies; sibling-app tokens rejected)', async () => {
    // Clerk suffixes cookie names with a hash of the publishable key when several apps share an
    // instance (e.g. a primary domain with many subdomain apps): `__session_<suffix>`.
    const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(process.env.CLERK_PUBLISHABLE_KEY))
    const suffix = Buffer.from(digest).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').slice(0, 8)
    const suffixed = (cookie: string) => cookie.replace('__session=', `__session_${suffix}=`).replace('__client_uat=', `__client_uat_${suffix}=`)

    const ours = suffixed(await sessionCookie(ALLOWED))
    expect((await authenticateWithClerk({ headers: new Headers({ cookie: ours }), payload })).user).toMatchObject({
      clerkUserId: ALLOWED,
    })

    // A genuine session token for the same user, issued to another app on the same instance,
    // must not unlock the CMS.
    const sibling = suffixed(await sessionCookie(ALLOWED, { azp: 'https://photos.test' }))
    expect((await authenticateWithClerk({ headers: new Headers({ cookie: sibling }), payload })).user).toBeNull()
  })

  it('ignores Authorization bearer tokens (only the session cookie is accepted)', async () => {
    const cookie = await sessionCookie(ALLOWED)
    const token = cookie.split(';')[0].replace('__session=', '')
    const headers = new Headers({ authorization: `Bearer ${token}` })
    expect((await authenticateWithClerk({ headers, payload })).user).toBeNull()
  })
})

describe("Payload REST API (admin backend) for unauthorized visitors", () => {
  it.each([
    ['/posts'],
    ['/posts?draft=true'],
    ['/pages'],
    ['/users'],
    ['/users/me'],
    ['/media'],
    ['/categories'],
    ['/payload-jobs'],
    ['/payload-preferences'],
  ])('anonymous GET %s exposes no documents', async (path) => {
    const res = await rest('GET', path, { origin: null })
    if (res.status === 200) {
      const body = await res.json()
      // /users/me answers 200 with { user: null } for anonymous callers.
      expect(body.user ?? null).toBeNull()
      expect(body.docs ?? []).toHaveLength(0)
    } else {
      expect([401, 403]).toContain(res.status)
    }
  })

  it('anonymous visitors cannot create, update, publish or delete content', async () => {
    const created = await rest('POST', '/posts', { origin: null, body: { title: 'Hacked', _status: 'published' } })
    expect(created.status).toBe(403)

    const existing = await payload.find({ collection: 'posts', draft: true, overrideAccess: true, limit: 1 })
    const id = existing.docs[0].id
    expect((await rest('PATCH', `/posts/${id}`, { origin: null, body: { _status: 'published' } })).status).toBe(403)
    expect((await rest('DELETE', `/posts/${id}`, { origin: null })).status).toBe(403)
    expect((await rest('POST', '/users', { origin: null, body: { clerkUserId: 'user_evil' } })).status).toBe(403)

    const after = await payload.findByID({ collection: 'posts', id, draft: true, overrideAccess: true })
    expect(after._status).toBe('draft')
  })

  it('password login, registration and first-user endpoints do not exist', async () => {
    for (const path of ['/users/login', '/users/first-register', '/users/forgot-password']) {
      const res = await rest('POST', path, { origin: null, body: { email: 'a@b.c', password: 'password123' } })
      expect(res.status).not.toBe(200)
    }
  })

  it('a signed-in but non-allowlisted Clerk user is treated as anonymous', async () => {
    const cookie = await sessionCookie(STRANGER)
    expect((await rest('GET', '/posts', { cookie })).status).toBe(403)
    expect((await rest('POST', '/posts', { cookie, body: { title: 'x' } })).status).toBe(403)
  })
})

describe('Payload REST API for the allowlisted admin', () => {
  it('can read drafts and create, publish and delete posts', async () => {
    const cookie = await sessionCookie(ALLOWED)
    const list = await rest('GET', '/posts?draft=true', { cookie })
    expect(list.status).toBe(200)
    expect((await list.json()).totalDocs).toBeGreaterThan(0)

    const created = await rest('POST', '/posts', { cookie, body: { title: 'Admin post', _status: 'published' } })
    expect(created.status).toBe(201)
    const { doc } = await created.json()
    expect(doc._status).toBe('published')
    expect(doc.slug).toBe('admin-post')

    expect((await rest('DELETE', `/posts/${doc.id}`, { cookie })).status).toBe(200)
  })

  it('rejects state-changing requests from another origin even with a valid session (CSRF)', async () => {
    const cookie = await sessionCookie(ALLOWED)
    const res = await rest('POST', '/posts', { cookie, origin: 'https://evil.test', body: { title: 'csrf' } })
    expect(res.status).toBe(403)
    const missingOrigin = await rest('POST', '/posts', { cookie, origin: null, body: { title: 'csrf' } })
    expect(missingOrigin.status).toBe(403)
  })

  it('cannot create additional admin users through the API', async () => {
    const cookie = await sessionCookie(ALLOWED)
    const res = await rest('POST', '/users', { cookie, body: { clerkUserId: 'user_other' } })
    expect(res.status).toBe(403)
  })
})
