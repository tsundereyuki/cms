import type { Access, FieldAccess } from 'payload'

/**
 * Every Payload collection operation (REST, admin, server functions) requires an
 * authenticated admin. `req.user` is only ever set by the Clerk strategy, which
 * itself enforces the allowlist, so "has a user" means "is an allowlisted admin".
 *
 * Public consumers never use Payload's own REST API: they use the read-only,
 * API-key protected Content API under /api/v1, which reads via the Local API with
 * explicit published-only filters.
 */
export const isAdmin: Access = ({ req }) => Boolean(req.user && req.user.collection === 'users')

export const isAdminField: FieldAccess = ({ req }) =>
  Boolean(req.user && req.user.collection === 'users')

export const nobody: Access = () => false

/** Admins may update only their own user record. */
export const isSelf: Access = ({ req }) => {
  if (!req.user || req.user.collection !== 'users') return false
  return { id: { equals: req.user.id } }
}
