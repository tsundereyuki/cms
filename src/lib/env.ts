import { z } from 'zod'

/**
 * Runtime environment validation.
 *
 * Parsed lazily (on first use) rather than at import time, because `next build`
 * imports server modules without production secrets being present. The server
 * validates eagerly at startup via `src/instrumentation.ts`, so a misconfigured
 * container fails fast instead of serving requests.
 */

const csv = z
  .string()
  .optional()
  .transform((value) =>
    (value ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  )

const intFromEnv = (fallback: number, min: number, max: number) =>
  z.coerce.number().int().min(min).max(max).default(fallback)

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),

    // Core
    PUBLIC_SERVER_URL: z.url({ protocol: /^https?$/ }).transform((url) => url.replace(/\/+$/, '')),
    PAYLOAD_SECRET: z.string().min(32, 'PAYLOAD_SECRET must be at least 32 characters'),
    DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, 'DATABASE_URL must be a postgres:// URL'),
    DATABASE_POOL_MAX: intFromEnv(10, 1, 100),

    // Clerk (admin authentication)
    CLERK_PUBLISHABLE_KEY: z.string().regex(/^pk_(test|live)_/, 'Invalid Clerk publishable key'),
    CLERK_SECRET_KEY: z.string().regex(/^sk_(test|live)_/, 'Invalid Clerk secret key'),
    CLERK_JWT_KEY: z
      .string()
      .optional()
      // .env files often carry the PEM with literal "\n" sequences.
      .transform((pem) => (pem ? pem.replace(/\\n/g, '\n').trim() : undefined)),
    CLERK_ALLOWED_USER_IDS: csv.pipe(
      z.array(z.string().regex(/^user_[A-Za-z0-9]+$/, 'Clerk user IDs look like user_XXXXXXXX')),
    ),

    // Content API
    CMS_API_SECRETS: csv.pipe(
      z
        .array(z.string().min(32, 'Each CMS API secret must be at least 32 characters'))
        .min(1, 'At least one CMS_API_SECRETS value is required'),
    ),
    CMS_API_PREVIEW_SECRETS: csv.pipe(
      z.array(z.string().min(32, 'Each preview secret must be at least 32 characters')),
    ),
    CMS_API_RATE_LIMIT_PER_MINUTE: intFromEnv(600, 1, 100_000),
    CMS_API_AUTH_FAILURES_PER_MINUTE: intFromEnv(20, 1, 10_000),
    CMS_API_CACHE_MAX_AGE: intFromEnv(60, 0, 86_400),

    // Media
    MEDIA_DIR: z.string().default('media'),
    MEDIA_MAX_FILE_SIZE_MB: intFromEnv(10, 1, 200),

    // Observability
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && env.CLERK_ALLOWED_USER_IDS.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['CLERK_ALLOWED_USER_IDS'],
        message: 'At least one allowed Clerk user ID is required in production',
      })
    }
    const overlap = env.CMS_API_PREVIEW_SECRETS.filter((s) => env.CMS_API_SECRETS.includes(s))
    if (overlap.length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['CMS_API_PREVIEW_SECRETS'],
        message: 'Preview secrets must differ from read secrets',
      })
    }
  })

export type ServerEnv = z.infer<typeof envSchema>

let cached: ServerEnv | undefined

export class EnvValidationError extends Error {
  constructor(public readonly issues: string[]) {
    // Only variable names and rule descriptions are included: never values.
    super(`Invalid environment configuration:\n  - ${issues.join('\n  - ')}`)
    this.name = 'EnvValidationError'
  }
}

export function parseEnv(source: Record<string, string | undefined>): ServerEnv {
  const result = envSchema.safeParse(source)
  if (!result.success) {
    throw new EnvValidationError(
      result.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`),
    )
  }
  return result.data
}

export function getEnv(): ServerEnv {
  cached ??= parseEnv(process.env)
  return cached
}

/** Test hook: forget the cached environment so a test can change process.env. */
export function resetEnvCache(): void {
  cached = undefined
}
