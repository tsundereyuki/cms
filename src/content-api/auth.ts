import { createHash, timingSafeEqual } from 'node:crypto'

/**
 * API-key authentication for the Content API.
 *
 * - Secrets come only from the environment (CMS_API_SECRETS, CMS_API_PREVIEW_SECRETS).
 *   Several comma-separated values may be active at once to allow zero-downtime rotation.
 * - Comparison hashes both sides to a fixed length and uses `timingSafeEqual`, and every
 *   configured secret is always compared (no early exit), so timing reveals neither the
 *   secret nor which slot matched.
 * - The provided token is never logged or echoed.
 */

export type ApiKeyScope = 'read' | 'preview'

const BEARER = /^Bearer[ ]+([\x21-\x7e]{1,512})$/

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest()
}

export function extractBearerToken(authorization: string | null): string | null {
  if (!authorization) return null
  const match = BEARER.exec(authorization.trim())
  return match ? match[1] : null
}

export function matchesAnySecret(provided: string, secrets: readonly string[]): boolean {
  const providedDigest = digest(provided)
  let matched = 0
  for (const secret of secrets) {
    matched |= timingSafeEqual(providedDigest, digest(secret)) ? 1 : 0
  }
  return matched === 1
}

/**
 * Resolve the scope granted by an Authorization header, or null if invalid.
 * Preview secrets also grant read access.
 */
export function authenticateApiKey(
  authorization: string | null,
  secrets: { read: readonly string[]; preview: readonly string[] },
): ApiKeyScope | null {
  const token = extractBearerToken(authorization)
  if (!token) return null
  const isPreview = matchesAnySecret(token, secrets.preview)
  const isRead = matchesAnySecret(token, secrets.read)
  if (isPreview) return 'preview'
  if (isRead) return 'read'
  return null
}
