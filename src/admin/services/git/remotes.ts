import type { Payload } from 'payload'

import type { AdminContext } from '@/admin/context'
import { UserFacingError } from '@/admin/result'
import { gitRemoteFormSchema } from '@/admin/schemas'
import { MAX_GIT_REMOTES } from '@/collections/GitRemotes'
import { encryptSecret } from '@/lib/secret-box'
import type { GitRemote } from '@/payload-types'

/** A remote as the admin UI sees it: never includes the token itself. */
export interface GitRemoteSummary {
  id: number
  name: string
  url: string
  branch: string
  username: string
  hasToken: boolean
  authorName: string
  authorEmail: string
  includePosts: boolean
  includePages: boolean
  includeTaxonomies: boolean
  includeMedia: boolean
  includeSettings: boolean
  autoBackup: boolean
  lastBackupAt: string | null
  lastStatus: 'success' | 'unchanged' | 'error' | null
  lastMessage: string | null
  lastCommit: string | null
}

export { MAX_GIT_REMOTES }

/** Reads the stored row including the encrypted token: server-side only. */
export async function getRemoteWithSecret(payload: Payload, id: number) {
  const doc = await payload.findByID({
    collection: 'git-remotes',
    id,
    depth: 0,
    overrideAccess: true,
  })
  return doc as GitRemote & { tokenEncrypted?: string | null }
}

function toSummary(doc: GitRemote, hasToken: boolean): GitRemoteSummary {
  return {
    id: doc.id,
    name: doc.name,
    url: doc.url,
    branch: doc.branch,
    username: doc.username ?? '',
    hasToken,
    authorName: doc.authorName ?? '',
    authorEmail: doc.authorEmail ?? '',
    includePosts: doc.includePosts ?? true,
    includePages: doc.includePages ?? true,
    includeTaxonomies: doc.includeTaxonomies ?? true,
    includeMedia: doc.includeMedia ?? false,
    includeSettings: doc.includeSettings ?? true,
    autoBackup: doc.autoBackup ?? true,
    lastBackupAt: doc.lastBackupAt ?? null,
    lastStatus: doc.lastStatus ?? null,
    lastMessage: doc.lastMessage ?? null,
    lastCommit: doc.lastCommit ?? null,
  }
}

export async function listGitRemotes(ctx: AdminContext): Promise<GitRemoteSummary[]> {
  // Read with overrideAccess only to learn whether a token is set; it is dropped here.
  const { docs } = await ctx.payload.find({
    collection: 'git-remotes',
    depth: 0,
    pagination: false,
    sort: 'createdAt',
    overrideAccess: true,
  })
  return docs.map((doc) =>
    toSummary(doc, Boolean((doc as { tokenEncrypted?: string }).tokenEncrypted)),
  )
}

export async function saveGitRemote(
  ctx: AdminContext,
  id: number | null,
  values: unknown,
): Promise<GitRemoteSummary> {
  const { token, clearToken, ...data } = gitRemoteFormSchema.parse(values)

  let doc: GitRemote
  if (id === null) {
    const { totalDocs } = await ctx.payload.count({
      collection: 'git-remotes',
      overrideAccess: true,
    })
    if (totalDocs >= MAX_GIT_REMOTES) {
      throw new UserFacingError(`You can configure at most ${MAX_GIT_REMOTES} git remotes.`)
    }
    doc = await ctx.payload.create({
      collection: 'git-remotes',
      data,
      user: ctx.user,
      overrideAccess: false,
    })
  } else {
    doc = await ctx.payload.update({
      collection: 'git-remotes',
      id,
      data,
      user: ctx.user,
      overrideAccess: false,
    })
  }

  // The token field is closed to the API; it is written here, already authorized.
  if (token || clearToken) {
    await ctx.payload.update({
      collection: 'git-remotes',
      id: doc.id,
      data: { tokenEncrypted: token ? encryptSecret(token) : null } as never,
      overrideAccess: true,
    })
  }
  const stored = await getRemoteWithSecret(ctx.payload, doc.id)
  return toSummary(stored, Boolean(stored.tokenEncrypted))
}

export async function deleteGitRemote(ctx: AdminContext, id: number): Promise<void> {
  await ctx.payload.delete({ collection: 'git-remotes', id, user: ctx.user, overrideAccess: false })
}
