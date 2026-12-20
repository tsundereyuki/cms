import type { CollectionBeforeOperationHook, CollectionConfig } from 'payload'
import { APIError } from 'payload'

import { isAdmin } from '@/access'

const closed = () => false

export const MAX_GIT_REMOTES = 10

const enforceRemoteLimit: CollectionBeforeOperationHook = async ({ operation, req }) => {
  if (operation !== 'create') return
  const { totalDocs } = await req.payload.count({
    collection: 'git-remotes',
    req,
    overrideAccess: true,
  })
  if (totalDocs >= MAX_GIT_REMOTES) {
    throw new APIError(
      `You can configure at most ${MAX_GIT_REMOTES} git remotes.`,
      400,
      undefined,
      true,
    )
  }
}

/**
 * Git remotes that content is backed up to. Each remote has its own branch,
 * commit identity, credentials and selection of what to include. The token is
 * stored encrypted (src/lib/secret-box.ts) and is never readable through the API.
 */
export const GitRemotes: CollectionConfig = {
  slug: 'git-remotes',
  labels: { singular: 'Git remote', plural: 'Git remotes' },
  access: { read: isAdmin, create: isAdmin, update: isAdmin, delete: isAdmin },
  admin: { useAsTitle: 'name' },
  hooks: { beforeOperation: [enforceRemoteLimit] },
  fields: [
    { name: 'name', type: 'text', required: true, unique: true, maxLength: 40 },
    { name: 'url', type: 'text', required: true, maxLength: 500 },
    { name: 'branch', type: 'text', required: true, defaultValue: 'main', maxLength: 100 },
    { name: 'username', type: 'text', maxLength: 200 },
    {
      name: 'tokenEncrypted',
      type: 'text',
      access: { read: closed, create: closed, update: closed },
    },
    { name: 'authorName', type: 'text', maxLength: 100 },
    { name: 'authorEmail', type: 'text', maxLength: 200 },
    { name: 'includePosts', type: 'checkbox', defaultValue: true },
    { name: 'includePages', type: 'checkbox', defaultValue: true },
    { name: 'includeTaxonomies', type: 'checkbox', defaultValue: true },
    { name: 'includeMedia', type: 'checkbox', defaultValue: false },
    { name: 'includeSettings', type: 'checkbox', defaultValue: true },
    {
      name: 'autoBackup',
      type: 'checkbox',
      defaultValue: true,
      admin: {
        description:
          'Back up automatically after content is created, changed, published or deleted.',
      },
    },
    { name: 'lastBackupAt', type: 'date' },
    {
      name: 'lastStatus',
      type: 'select',
      options: ['success', 'unchanged', 'error'],
    },
    { name: 'lastMessage', type: 'text' },
    { name: 'lastCommit', type: 'text' },
  ],
}
