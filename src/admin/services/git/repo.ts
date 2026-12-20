import fs from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import git from 'isomorphic-git'
import http from 'isomorphic-git/http/node'
import type { Payload } from 'payload'

import { decryptSecret } from '@/lib/secret-box'

import { getRemoteWithSecret } from './remotes'

export type Remote = Awaited<ReturnType<typeof getRemoteWithSecret>>
export type OnAuth = ReturnType<typeof authFor>

export { fs, git, http }

/** How much history restore can reach back into. */
export const HISTORY_DEPTH = 30

export function authFor(remote: Remote) {
  const token = remote.tokenEncrypted ? decryptSecret(remote.tokenEncrypted) : ''
  if (!token && !remote.username) return undefined
  // GitHub/GitLab/Gitea accept any username with a token as the password.
  return () => ({ username: remote.username || 'git', password: token })
}

function httpStatus(error: unknown): number | null {
  const data = (error as { data?: { statusCode?: number } })?.data
  return typeof data?.statusCode === 'number' ? data.statusCode : null
}

/** Turn isomorphic-git errors into something the admin can act on, without leaking credentials. */
export function describeGitError(error: unknown): string {
  const status = httpStatus(error)
  if (status === 401 || status === 403)
    return 'Authentication failed: check the username and token.'
  if (status === 404) return 'Repository not found (or the token cannot see it).'
  const code = (error as { code?: string })?.code
  if (code === 'PushRejectedError')
    return 'Push rejected by the remote (branch protection or non-fast-forward).'
  if (code === 'ENOTFOUND' || code === 'ECONNREFUSED') return 'Could not reach the remote host.'
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/https?:\/\/[^@\s]+@/g, 'https://***@').slice(0, 300)
}

/** True if `branch` exists on the remote. Auth and network errors propagate. */
export async function remoteHasBranch(remote: Remote, onAuth: OnAuth) {
  const ref = `refs/heads/${remote.branch}`
  const refs = await git.listServerRefs({ http, url: remote.url, onAuth, prefix: ref })
  return refs.some((item) => item.ref === ref)
}

/**
 * A working copy on `branch`: the remote's latest commits if the branch exists
 * (returns true), otherwise an empty repository whose first commit creates it.
 * Fetching the one branch (rather than cloning) does not depend on the remote's HEAD.
 */
export async function prepareRepo(dir: string, remote: Remote, onAuth: OnAuth, depth = 1) {
  const exists = await remoteHasBranch(remote, onAuth)
  await git.init({ fs, dir, defaultBranch: remote.branch })
  await git.addRemote({ fs, dir, remote: 'origin', url: remote.url })
  if (!exists) return false
  const { fetchHead } = await git.fetch({
    fs,
    http,
    dir,
    remote: 'origin',
    ref: remote.branch,
    singleBranch: true,
    depth,
    tags: false,
    onAuth,
  })
  if (!fetchHead) throw new Error(`Could not fetch branch ${remote.branch}`)
  await git.writeRef({ fs, dir, ref: `refs/heads/${remote.branch}`, value: fetchHead, force: true })
  await git.checkout({ fs, dir, ref: remote.branch, force: true })
  return true
}

/** Runs `fn` in a fresh temporary working copy that is always removed afterwards. */
export async function withWorkdir<T>(name: string, fn: (dir: string) => Promise<T>): Promise<T> {
  const root = process.env.GIT_BACKUP_DIR || path.join(os.tmpdir(), 'cms-git-backup')
  const dir = path.join(root, `${name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
  await mkdir(dir, { recursive: true })
  try {
    return await fn(dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** One git operation per remote at a time (backup, restore and history share it). */
const locks = new Map<number, Promise<unknown>>()
export function withRemoteLock<T>(id: number, fn: () => Promise<T>): Promise<T> {
  const previous = locks.get(id) ?? Promise.resolve()
  const next = previous.catch(() => undefined).then(fn)
  locks.set(id, next)
  void next.finally(() => {
    if (locks.get(id) === next) locks.delete(id)
  })
  return next
}

export async function loadRemote(payload: Payload, id: number) {
  return getRemoteWithSecret(payload, id)
}
