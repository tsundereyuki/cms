/**
 * Fixed-window, in-memory rate limiter.
 *
 * The CMS runs as a single container, so process memory is an adequate store.
 * If it is ever scaled horizontally, swap this for a shared store (e.g. Redis)
 * behind the same interface.
 */
export type RateLimitResult = {
  allowed: boolean
  limit: number
  remaining: number
  /** Seconds until the current window resets. */
  resetSeconds: number
}

export class FixedWindowRateLimiter {
  private readonly windows = new Map<string, { count: number; resetAt: number }>()
  private lastSweep = 0

  constructor(
    private readonly limit: number,
    private readonly windowMs = 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  private sweep(now: number) {
    if (now - this.lastSweep < this.windowMs) return
    this.lastSweep = now
    for (const [key, window] of this.windows) {
      if (window.resetAt <= now) this.windows.delete(key)
    }
  }

  private current(key: string, now: number) {
    let window = this.windows.get(key)
    if (!window || window.resetAt <= now) {
      window = { count: 0, resetAt: now + this.windowMs }
      this.windows.set(key, window)
    }
    return window
  }

  /** Count one hit against `key`. */
  hit(key: string): RateLimitResult {
    const now = this.now()
    this.sweep(now)
    const window = this.current(key, now)
    window.count += 1
    return this.result(window, now)
  }

  /** Check `key` without counting a hit. */
  peek(key: string): RateLimitResult {
    const now = this.now()
    const window = this.windows.get(key)
    if (!window || window.resetAt <= now) {
      return { allowed: true, limit: this.limit, remaining: this.limit, resetSeconds: Math.ceil(this.windowMs / 1000) }
    }
    return { ...this.result(window, now), allowed: window.count < this.limit }
  }

  private result(window: { count: number; resetAt: number }, now: number): RateLimitResult {
    return {
      allowed: window.count <= this.limit,
      limit: this.limit,
      remaining: Math.max(0, this.limit - window.count),
      resetSeconds: Math.max(1, Math.ceil((window.resetAt - now) / 1000)),
    }
  }
}

/**
 * Best-effort client identifier. The app is only reachable through
 * cloudflared → Caddy on localhost, so these headers are set by trusted hops.
 */
export function getClientKey(headers: Headers): string {
  const cf = headers.get('cf-connecting-ip')
  if (cf) return cf.trim()
  const forwarded = headers.get('x-forwarded-for')
  if (forwarded) return forwarded.split(',')[0].trim()
  return headers.get('x-real-ip')?.trim() || 'unknown'
}
