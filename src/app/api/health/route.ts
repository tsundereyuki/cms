import config from '@payload-config'
import { sql } from '@payloadcms/db-postgres'
import { getPayload } from 'payload'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const DB_TIMEOUT_MS = 3_000

/**
 * Liveness + readiness probe used by Docker and external monitors.
 * Reports only coarse status: no versions, hostnames, or error details.
 */
export async function GET() {
  const started = performance.now()
  let database: 'ok' | 'error' = 'error'

  try {
    const payload = await getPayload({ config })
    await Promise.race([
      payload.db.drizzle.execute(sql`select 1`),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), DB_TIMEOUT_MS)),
    ])
    database = 'ok'
  } catch {
    database = 'error'
  }

  const healthy = database === 'ok'
  return Response.json(
    {
      status: healthy ? 'ok' : 'degraded',
      checks: { database },
      uptimeSeconds: Math.round(process.uptime()),
      responseTimeMs: Math.round(performance.now() - started),
    },
    {
      status: healthy ? 200 : 503,
      headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
    },
  )
}
