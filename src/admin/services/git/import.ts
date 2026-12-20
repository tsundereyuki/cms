import { createHash } from 'node:crypto'
import { access, readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

import type { Payload } from 'payload'

import { SKIP_GIT_BACKUP } from '@/lib/git-backup-hooks'

/*
 * Reads a backup working copy (the layout written by export.ts) back into the CMS.
 *
 * Items are matched by a natural key, not by ID, so a backup restores into a
 * fresh database as well as into the one it came from: media by filename,
 * taxonomies, posts and pages by slug. Matching items are overwritten, missing
 * ones created; nothing is deleted. IDs that differ are remapped in every
 * reference (featured/hero/SEO images, author, categories, tags, avatars,
 * branding icons, images and internal links inside rich text).
 */

type Doc = Record<string, unknown> & { id?: number | string }
type IdMap = Map<number, number>
type Collection = 'media' | 'categories' | 'tags' | 'authors' | 'posts' | 'pages'

export interface RestoreSummary {
  created: Partial<Record<Collection | 'settings', number>>
  updated: Partial<Record<Collection | 'settings', number>>
  warnings: string[]
}

const SYSTEM_FIELDS = ['id', 'createdAt', 'updatedAt', 'posts', 'searchText', 'readingTime']
const MEDIA_FILE_FIELDS = [
  'url',
  'thumbnailURL',
  'sizes',
  'filename',
  'mimeType',
  'filesize',
  'width',
  'height',
  'focalX',
  'focalY',
]

const exists = (file: string) =>
  access(file).then(
    () => true,
    () => false,
  )

async function sha256(file: string) {
  return createHash('sha256')
    .update(await readFile(file))
    .digest('hex')
}

async function readJson<T>(file: string): Promise<T | null> {
  if (!(await exists(file))) return null
  return JSON.parse(await readFile(file, 'utf8')) as T
}

function omit(doc: Doc, keys: string[]): Doc {
  const copy: Doc = { ...doc }
  for (const key of keys) delete copy[key]
  return copy
}

const asId = (value: unknown): number | null => {
  if (typeof value === 'number') return value
  if (value && typeof value === 'object' && 'id' in value)
    return asId((value as { id: unknown }).id)
  return null
}

/** Maps a single reference; unknown IDs become null rather than pointing at the wrong item. */
export function mapRef(value: unknown, map: IdMap): number | null {
  const id = asId(value)
  return id === null ? null : (map.get(id) ?? null)
}

export function mapRefs(value: unknown, map: IdMap): number[] {
  if (!Array.isArray(value)) return []
  return value.map((item) => mapRef(item, map)).filter((id): id is number => id !== null)
}

/**
 * Remap media and internal-link IDs inside Lexical JSON. Images whose media is
 * unknown are dropped, and links whose target is unknown become plain "#" links,
 * so the result always validates.
 */
export function remapRichText(
  content: unknown,
  maps: { media: IdMap; posts: IdMap; pages: IdMap },
): unknown {
  const DROP = Symbol('drop')
  const walk = (node: unknown): unknown => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return node
    const input = node as Record<string, unknown>
    const output: Record<string, unknown> = { ...input }
    if (input.type === 'upload') {
      const id = mapRef(input.value, maps.media)
      if (id === null) return DROP
      output.value = id
    }
    if (input.type === 'link' && input.fields && typeof input.fields === 'object') {
      const fields = { ...(input.fields as Record<string, unknown>) }
      const doc = fields.doc as { relationTo?: string; value?: unknown } | undefined
      if (fields.linkType === 'internal') {
        const target =
          doc?.relationTo === 'posts' || doc?.relationTo === 'pages' ? doc.relationTo : null
        const id = target ? mapRef(doc?.value, maps[target]) : null
        if (target && id !== null) {
          fields.doc = { relationTo: target, value: id }
        } else {
          fields.linkType = 'custom'
          fields.url = '#'
          delete fields.doc
        }
      }
      output.fields = fields
    }
    if (Array.isArray(input.children)) {
      output.children = input.children.map(walk).filter((child) => child !== DROP)
    }
    if (input.root) output.root = walk(input.root)
    return output
  }
  return walk(content)
}

export async function importContent(payload: Payload, dir: string): Promise<RestoreSummary> {
  const summary: RestoreSummary = { created: {}, updated: {}, warnings: [] }
  const staticDir = path.resolve(process.env.MEDIA_DIR || 'media')
  const common = { overrideAccess: true, depth: 0, context: { [SKIP_GIT_BACKUP]: true } } as const
  const maps = {
    media: new Map() as IdMap,
    categories: new Map() as IdMap,
    tags: new Map() as IdMap,
    authors: new Map() as IdMap,
    posts: new Map() as IdMap,
    pages: new Map() as IdMap,
  }
  const bump = (kind: 'created' | 'updated', key: Collection | 'settings') => {
    summary[kind][key] = (summary[kind][key] ?? 0) + 1
  }

  async function findBy(collection: Collection, key: string, value: unknown) {
    const { docs } = await payload.find({
      collection,
      where: { [key]: { equals: value } },
      limit: 1,
      pagination: false,
      ...common,
      ...(collection === 'posts' || collection === 'pages' ? { draft: true } : {}),
    })
    return docs[0] as unknown as Doc | undefined
  }

  /**
   * Uploads are renamed with a random suffix when stored, so a restored file never
   * keeps its name. Match by name first (same database), then by identical content.
   */
  async function findMedia(doc: Doc, filePath: string | undefined) {
    const byName = await findBy('media', 'filename', doc.filename)
    if (byName || !filePath || typeof doc.filesize !== 'number') return byName
    const { docs } = await payload.find({
      collection: 'media',
      where: { filesize: { equals: doc.filesize } },
      pagination: false,
      ...common,
    })
    const wanted = await sha256(filePath)
    for (const candidate of docs) {
      if (!candidate.filename) continue
      const onDisk = path.join(staticDir, path.basename(candidate.filename))
      if ((await exists(onDisk)) && (await sha256(onDisk)) === wanted)
        return candidate as unknown as Doc
    }
    return undefined
  }

  /** Find by key, then update or create; records the ID mapping. Errors become warnings. */
  async function upsert(
    collection: Collection,
    key: 'slug' | 'filename',
    doc: Doc,
    data: Doc,
    filePath?: string,
  ) {
    const label = `${collection} "${String(doc[key] ?? doc.id)}"`
    try {
      const existing =
        collection === 'media'
          ? await findMedia(doc, filePath)
          : await findBy(collection, key, doc[key])
      let saved: Doc
      if (existing) {
        saved = (await payload.update({
          collection,
          id: existing.id as number,
          data: data as never,
          ...common,
        })) as unknown as Doc
        bump('updated', collection)
      } else if (collection === 'media' && !filePath) {
        summary.warnings.push(`Skipped ${label}: the file is not in the backup.`)
        return
      } else {
        saved = (await payload.create({
          collection,
          data: data as never,
          ...(filePath ? { filePath } : {}),
          ...common,
        })) as unknown as Doc
        bump('created', collection)
      }
      const oldId = asId(doc.id)
      if (oldId !== null) maps[collection].set(oldId, saved.id as number)
    } catch (error) {
      summary.warnings.push(
        `Could not restore ${label}: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  // 1. Media (other content points at it).
  const media = (await readJson<Doc[]>(path.join(dir, 'media', 'index.json'))) ?? []
  for (const doc of media) {
    if (typeof doc.filename !== 'string') continue
    const file = path.join(dir, 'media', 'files', path.basename(doc.filename))
    await upsert(
      'media',
      'filename',
      doc,
      omit(doc, [...SYSTEM_FIELDS, ...MEDIA_FILE_FIELDS]),
      (await exists(file)) ? file : undefined,
    )
  }
  // Media not in the backup but already here keeps its ID, so references to it survive.
  if (media.length === 0) {
    const { docs } = await payload.find({ collection: 'media', pagination: false, ...common })
    for (const doc of docs) maps.media.set(doc.id, doc.id)
  }

  // 2. Taxonomies.
  for (const collection of ['categories', 'tags', 'authors'] as const) {
    const docs = await readJson<Doc[]>(path.join(dir, 'taxonomies', `${collection}.json`))
    if (!docs) {
      const { docs: current } = await payload.find({ collection, pagination: false, ...common })
      for (const doc of current) maps[collection].set(doc.id, doc.id)
      continue
    }
    for (const doc of docs) {
      const data = omit(doc, SYSTEM_FIELDS)
      if (collection === 'authors') data.avatar = mapRef(doc.avatar, maps.media)
      await upsert(collection, 'slug', doc, data)
    }
  }

  // 3. Posts and pages; internal links between them are fixed up in a second pass.
  const restored: { collection: 'posts' | 'pages'; doc: Doc }[] = []
  for (const collection of ['posts', 'pages'] as const) {
    const folder = path.join(dir, collection)
    if (!(await exists(folder))) continue
    for (const file of (await readdir(folder)).filter((name) => name.endsWith('.json')).sort()) {
      const doc = JSON.parse(await readFile(path.join(folder, file), 'utf8')) as Doc
      const data = omit(doc, SYSTEM_FIELDS)
      const imageField = collection === 'posts' ? 'featuredImage' : 'heroImage'
      data[imageField] = mapRef(doc[imageField], maps.media)
      if (doc.seo && typeof doc.seo === 'object') {
        const seo = doc.seo as Doc
        data.seo = { ...seo, image: mapRef(seo.image, maps.media) }
      }
      if (collection === 'posts') {
        data.author = mapRef(doc.author, maps.authors)
        data.categories = mapRefs(doc.categories, maps.categories)
        data.tags = mapRefs(doc.tags, maps.tags)
      }
      // First pass: links to documents not restored yet become "#" and are fixed below.
      data.content = remapRichText(doc.content, maps)
      await upsert(collection, 'slug', doc, data)
      restored.push({ collection, doc })
    }
  }
  for (const { collection, doc } of restored) {
    const newId = mapRef(doc.id, maps[collection])
    if (newId === null || !JSON.stringify(doc.content ?? null).includes('"internal"')) continue
    try {
      await payload.update({
        collection,
        id: newId,
        data: { content: remapRichText(doc.content, maps) } as never,
        ...common,
      })
    } catch (error) {
      summary.warnings.push(
        `Could not relink ${collection} "${String(doc.slug)}": ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  // 4. Settings.
  const branding = await readJson<Doc>(path.join(dir, 'settings', 'branding.json'))
  if (branding) {
    try {
      await payload.updateGlobal({
        slug: 'branding',
        data: {
          name: branding.name as string,
          tagline: (branding.tagline as string | null) ?? '',
          icon: mapRef(branding.icon, maps.media),
          favicon: mapRef(branding.favicon, maps.media),
        },
        ...common,
      })
      bump('updated', 'settings')
    } catch (error) {
      summary.warnings.push(
        `Could not restore settings: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  return summary
}
