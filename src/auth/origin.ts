const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * CSRF defence for cookie-authenticated, state-changing requests.
 *
 * Clerk's session cookie is SameSite=Lax, which already blocks most cross-site
 * writes. This adds an explicit origin check: an unsafe request must either carry
 * an `Origin` header equal to the CMS origin, or (for clients that omit `Origin`)
 * a `Sec-Fetch-Site: same-origin` header. Anything else is treated as cross-site.
 */
export function isTrustedRequestOrigin({
  allowedOrigin,
  headers,
  method,
}: {
  allowedOrigin: string
  headers: Headers
  method: string | undefined
}): boolean {
  if (!method || SAFE_METHODS.has(method.toUpperCase())) return true

  const origin = headers.get('origin')
  if (origin) return origin === allowedOrigin

  const fetchSite = headers.get('sec-fetch-site')
  return fetchSite === 'same-origin'
}
