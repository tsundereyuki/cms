import { createHash } from 'node:crypto'

export type ErrorCode =
  | 'BAD_REQUEST'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'METHOD_NOT_ALLOWED'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR'

export type Pagination = {
  page: number
  limit: number
  totalDocs: number
  totalPages: number
  hasNextPage: boolean
  hasPrevPage: boolean
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: unknown,
    public readonly headers?: Record<string, string>,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

/** Headers applied to every Content API response. */
const BASE_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  Vary: 'Authorization',
}

export function errorResponse(error: ApiError): Response {
  const body: Record<string, unknown> = {
    success: false,
    error: { code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) },
  }
  return new Response(JSON.stringify(body), {
    status: error.status,
    headers: { ...BASE_HEADERS, 'Cache-Control': 'no-store', ...error.headers },
  })
}

export function computeETag(body: string): string {
  return `W/"${createHash('sha256').update(body).digest('base64url').slice(0, 32)}"`
}

function etagMatches(ifNoneMatch: string | null, etag: string): boolean {
  if (!ifNoneMatch) return false
  if (ifNoneMatch.trim() === '*') return true
  const normalize = (tag: string) => tag.trim().replace(/^W\//, '')
  return ifNoneMatch.split(',').some((candidate) => normalize(candidate) === normalize(etag))
}

/**
 * Successful JSON response with ETag / conditional GET support.
 * Responses are `private` (they require a secret) so shared caches never store them.
 */
export function jsonResponse(
  request: Request,
  payload: { data: unknown; pagination?: Pagination },
  { maxAge, cacheable = true }: { maxAge: number; cacheable?: boolean },
): Response {
  const body = JSON.stringify({ success: true, ...payload })
  const etag = computeETag(body)
  const cacheControl = cacheable
    ? `private, max-age=${maxAge}, stale-while-revalidate=${maxAge * 5}`
    : 'private, no-store'
  const headers = { ...BASE_HEADERS, 'Cache-Control': cacheControl, ETag: etag }

  if (cacheable && etagMatches(request.headers.get('if-none-match'), etag)) {
    return new Response(null, { status: 304, headers })
  }
  return new Response(request.method === 'HEAD' ? null : body, { status: 200, headers })
}
