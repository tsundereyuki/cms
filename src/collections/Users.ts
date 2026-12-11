import type { CollectionConfig } from 'payload'

import { isAdmin, isSelf, nobody } from '@/access'
import { isAllowedClerkUser } from '@/auth/allowlist'
import { clerkAuthStrategy } from '@/auth/clerk-strategy'

/**
 * Admin accounts. Authentication is delegated entirely to Clerk:
 *
 * - `disableLocalStrategy` removes email/password login, registration,
 *   password reset and "create first user". There is no other way in.
 * - Records are created automatically, server-side, the first time an
 *   allowlisted Clerk user signs in (see `clerk-strategy.ts`); they cannot be
 *   created through the API.
 * - These records are never exposed by the Content API. Public author
 *   information lives in the separate `authors` collection.
 */
export const Users: CollectionConfig = {
  slug: 'users',
  labels: { singular: 'Admin', plural: 'Admins' },
  auth: {
    disableLocalStrategy: true,
    strategies: [clerkAuthStrategy],
  },
  access: {
    // Defence in depth: re-check the allowlist even though the strategy already did.
    admin: ({ req }) =>
      Boolean(
        req.user &&
          req.user.collection === 'users' &&
          isAllowedClerkUser((req.user as { clerkUserId?: string }).clerkUserId),
      ),
    read: isAdmin,
    create: nobody,
    update: isSelf,
    delete: isAdmin,
    unlock: nobody,
  },
  admin: {
    useAsTitle: 'email',
    group: 'Settings',
    defaultColumns: ['email', 'name', 'clerkUserId', 'updatedAt'],
    description: 'Admins are provisioned automatically from the Clerk allowlist.',
  },
  fields: [
    {
      name: 'clerkUserId',
      type: 'text',
      required: true,
      unique: true,
      index: true,
      access: { update: () => false },
      admin: { readOnly: true, description: 'Immutable Clerk user ID.' },
    },
    {
      name: 'email',
      type: 'email',
      admin: { readOnly: true, description: 'Copied from Clerk on first sign-in.' },
    },
    { name: 'name', type: 'text', maxLength: 120 },
  ],
}
