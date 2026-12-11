import { SignJWT, type CryptoKey, type KeyObject } from 'jose'

/** Header value Clerk uses to mark session tokens (as opposed to JWT templates). */
export const SESSION_TOKEN_CATEGORY = 'cl_B7d4PD111AAA'

let signingKey: CryptoKey | KeyObject | undefined

export function setTestKeys(privateKey: CryptoKey | KeyObject) {
  signingKey = privateKey
}

/**
 * Mint a Clerk-shaped session token (RS256) signed with the test key.
 * Claims mirror Clerk's session token: sub, sid, azp, iss, iat, nbf, exp.
 */
export async function mintSessionToken({
  userId,
  azp = 'https://cms.test',
  expiresInSeconds = 60,
  issuedAt = Math.floor(Date.now() / 1000) - 5,
}: {
  userId: string
  azp?: string
  expiresInSeconds?: number
  issuedAt?: number
}) {
  if (!signingKey) throw new Error('Test signing key not initialised')
  const token = await new SignJWT({ sid: 'sess_test', azp, v: 2 })
    // `cat` is Clerk's session-token category marker; Clerk rejects JWTs without it.
    .setProtectedHeader({ alg: 'RS256', kid: 'ins_test', typ: 'JWT', cat: SESSION_TOKEN_CATEGORY })
    .setSubject(userId)
    .setIssuer('https://clerk.cms.test')
    .setIssuedAt(issuedAt)
    .setNotBefore(issuedAt)
    .setExpirationTime(issuedAt + expiresInSeconds)
    .sign(signingKey)
  return { token, issuedAt }
}

/** Cookie header as a signed-in browser would send it. */
export async function sessionCookie(userId: string, opts: { azp?: string; expiresInSeconds?: number; issuedAt?: number } = {}) {
  const { token, issuedAt } = await mintSessionToken({ userId, ...opts })
  return `__session=${token}; __client_uat=${issuedAt}`
}
