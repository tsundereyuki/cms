import { handleContentApiRequest } from '@/content-api'

/**
 * Single entry point for the versioned, read-only Content API.
 *
 * Every method is routed to the same handler so that authentication, rate
 * limiting and the read-only rule are applied uniformly (write methods are
 * rejected with 405 after authentication), and so that unknown /api/v1 paths
 * return a JSON 404 instead of falling through to Payload's REST API.
 */
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type Context = { params: Promise<{ path?: string[] }> }

async function handler(request: Request, { params }: Context) {
  const { path = [] } = await params
  return handleContentApiRequest(request, path)
}

export const GET = handler
export const HEAD = handler
export const POST = handler
export const PUT = handler
export const PATCH = handler
export const DELETE = handler
export const OPTIONS = handler
