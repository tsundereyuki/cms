/**
 * Runs once when the Next.js server starts (not during `next build`).
 *
 * - Validates the environment and exits immediately if it is invalid, so a
 *   misconfigured container never starts serving requests.
 * - Initializes Payload eagerly, which applies pending database migrations
 *   (production) and starts the scheduled-publishing job runner.
 * - Installs graceful-shutdown handlers that close the database pool.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return

  const { getEnv, EnvValidationError } = await import('./lib/env')
  try {
    getEnv()
  } catch (error) {
    if (error instanceof EnvValidationError) {
      console.error(JSON.stringify({ level: 'fatal', msg: error.message }))
      process.exit(1)
    }
    throw error
  }

  if (process.env.NODE_ENV !== 'production') return

  const [{ getPayload }, { default: config }] = await Promise.all([import('payload'), import('./payload.config')])
  const payload = await getPayload({ config })
  payload.logger.info({ msg: 'Payload initialized; migrations applied' })

  let shuttingDown = false
  const shutdown = (signal: string) => {
    if (shuttingDown) return
    shuttingDown = true
    payload.logger.info({ msg: 'Shutting down', signal })
    const force = setTimeout(() => process.exit(0), 10_000)
    force.unref()
    Promise.resolve(payload.db.destroy?.())
      .catch(() => undefined)
      .finally(() => process.exit(0))
  }
  process.once('SIGTERM', () => shutdown('SIGTERM'))
  process.once('SIGINT', () => shutdown('SIGINT'))
}
