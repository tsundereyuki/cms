import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

import type { Payload } from 'payload'

import { richTextToHtml } from '@/content-api/serialize'

export interface ExportOptions {
  includePosts: boolean
  includePages: boolean
  includeTaxonomies: boolean
  includeMedia: boolean
  includeSettings: boolean
}

/** Top-level paths the backup owns in the repository; anything else is left alone. */
export const MANAGED_PATHS = [
  'posts',
  'pages',
  'taxonomies',
  'media',
  'settings',
  'README.md',
] as const

/** Safe single path segment for a file name. */
export function fileSegment(value: unknown, fallback: string): string {
  const cleaned = String(value ?? '')
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[-.]+|-+$/g, '')
    .slice(0, 120)
  return cleaned || fallback
}

function yamlValue(value: unknown): string {
  if (value === null || value === undefined) return 'null'
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return JSON.stringify(String(value))
}

/** Markdown with YAML front matter; the body is the rendered HTML, which Markdown allows. */
export function toMarkdown(doc: Record<string, unknown>): string {
  const front = {
    id: doc.id,
    title: doc.title,
    slug: doc.slug,
    status: doc._status,
    publishedAt: doc.publishedAt,
    updatedAt: doc.updatedAt,
  }
  const lines = Object.entries(front).map(([key, value]) => `${key}: ${yamlValue(value)}`)
  const body = richTextToHtml(doc.content) ?? ''
  return `---\n${lines.join('\n')}\n---\n\n${body}\n`
}

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

/**
 * Writes the CMS content into `dir` as plain files:
 *   posts/<slug>.md + posts/<slug>.json (full Payload document, incl. Lexical JSON)
 *   pages/…, taxonomies/<collection>.json, settings/branding.json,
 *   media/index.json and media/files/<filename> (originals only).
 */
export async function exportContent(payload: Payload, dir: string, options: ExportOptions) {
  // Backups are a system operation: callers authorize first (admin action) or run from content hooks.
  const read = { overrideAccess: true, depth: 0, pagination: false } as const
  const counts: Record<string, number> = {}

  for (const collection of ['posts', 'pages'] as const) {
    if (!(collection === 'posts' ? options.includePosts : options.includePages)) continue
    const { docs } = await payload.find({ collection, ...read, draft: true })
    const folder = path.join(dir, collection)
    await mkdir(folder, { recursive: true })
    for (const doc of docs) {
      const base = `${fileSegment(doc.slug, 'untitled')}-${doc.id}`
      await writeFile(path.join(folder, `${base}.json`), json(doc))
      await writeFile(
        path.join(folder, `${base}.md`),
        toMarkdown(doc as unknown as Record<string, unknown>),
      )
    }
    counts[collection] = docs.length
  }

  if (options.includeTaxonomies) {
    await mkdir(path.join(dir, 'taxonomies'), { recursive: true })
    for (const collection of ['categories', 'tags', 'authors'] as const) {
      const { docs } = await payload.find({ collection, ...read })
      await writeFile(path.join(dir, 'taxonomies', `${collection}.json`), json(docs))
      counts[collection] = docs.length
    }
  }

  if (options.includeSettings) {
    await mkdir(path.join(dir, 'settings'), { recursive: true })
    const branding = await payload.findGlobal({
      slug: 'branding',
      depth: 0,
      overrideAccess: true,
    })
    await writeFile(path.join(dir, 'settings', 'branding.json'), json(branding))
  }

  if (options.includeMedia) {
    const { docs } = await payload.find({ collection: 'media', ...read })
    const files = path.join(dir, 'media', 'files')
    await mkdir(files, { recursive: true })
    await writeFile(path.join(dir, 'media', 'index.json'), json(docs))
    const staticDir = path.resolve(process.env.MEDIA_DIR || 'media')
    for (const doc of docs) {
      if (!doc.filename) continue
      const name = path.basename(doc.filename)
      try {
        await copyFile(path.join(staticDir, name), path.join(files, name))
      } catch {
        payload.logger.warn({ msg: 'Git backup: media file missing on disk', filename: name })
      }
    }
    counts.media = docs.length
  }

  await writeFile(
    path.join(dir, 'README.md'),
    `# CMS backup\n\nWritten automatically by the CMS. Files under ${MANAGED_PATHS.filter(
      (p) => p !== 'README.md',
    )
      .map((p) => `\`${p}/\``)
      .join(', ')} are replaced on every backup.\n`,
  )
  return counts
}
