import { ZodError } from 'zod'

import { AdminAuthError, requireAdminAction, type AdminContext } from './context'

/** Uniform result for server actions: forms map `fieldErrors` onto inputs, everything else becomes a toast. */
export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string; fieldErrors?: Record<string, string> }

/** A domain error with a message that is safe to show to the admin. */
export class UserFacingError extends Error {
  constructor(
    message: string,
    readonly fieldErrors?: Record<string, string>,
  ) {
    super(message)
    this.name = 'UserFacingError'
  }
}

interface PayloadValidationErrorShape {
  name: string
  message: string
  data?: { errors?: { path?: string; message?: string }[] }
}

function isPayloadValidationError(error: unknown): error is PayloadValidationErrorShape {
  return typeof error === 'object' && error !== null && (error as { name?: string }).name === 'ValidationError'
}

function isPayloadApiError(error: unknown): error is { status: number; message: string; isPublic?: boolean } {
  return (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as { status?: unknown }).status === 'number' &&
    typeof (error as { message?: unknown }).message === 'string'
  )
}

/** Translate known error types into an `ActionResult`; anything unexpected becomes a generic message. */
export function toErrorResult(error: unknown, logger?: { error: (obj: object) => void }): ActionResult<never> {
  if (error instanceof AdminAuthError) return { ok: false, error: error.message }
  if (error instanceof UserFacingError) return { ok: false, error: error.message, fieldErrors: error.fieldErrors }
  if (error instanceof ZodError) {
    const fieldErrors: Record<string, string> = {}
    for (const issue of error.issues) {
      const key = issue.path.join('.')
      if (key && !fieldErrors[key]) fieldErrors[key] = issue.message
    }
    return { ok: false, error: 'Please fix the highlighted fields.', fieldErrors }
  }
  if (isPayloadValidationError(error)) {
    const fieldErrors: Record<string, string> = {}
    for (const item of error.data?.errors ?? []) {
      if (item.path) fieldErrors[item.path] = item.message ?? 'Invalid value'
    }
    return { ok: false, error: 'Please fix the highlighted fields.', fieldErrors }
  }
  if (isPayloadApiError(error) && error.status >= 400 && error.status < 500) {
    return { ok: false, error: error.message }
  }
  logger?.error({ msg: 'Admin action failed', err: error })
  return { ok: false, error: 'Something went wrong. Please try again.' }
}

/**
 * Wrap a server action body: authorizes the admin first, then runs `fn` and
 * converts thrown errors into an `ActionResult`.
 */
export async function adminAction<T>(fn: (ctx: AdminContext) => Promise<T>): Promise<ActionResult<T>> {
  let ctx: AdminContext
  try {
    ctx = await requireAdminAction()
  } catch (error) {
    return toErrorResult(error)
  }
  try {
    return { ok: true, data: await fn(ctx) }
  } catch (error) {
    return toErrorResult(error, ctx.payload.logger)
  }
}
