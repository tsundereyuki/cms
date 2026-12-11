import { sql } from '@payloadcms/db-postgres'
import { getPayload, type CollectionSlug, type DataFromCollectionSlug, type Payload } from 'payload'
import sharp from 'sharp'

/**
 * Boot Payload against the test database after rebuilding the schema from the
 * committed migrations (the same path production takes).
 */
export async function bootPayload(): Promise<Payload> {
  const [{ default: config }, { migrations }] = await Promise.all([
    import('@/payload.config'),
    import('@/migrations'),
  ])
  const payload = await getPayload({ config })
  await payload.db.drizzle.execute(sql.raw('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;'))
  // db.migrate() types its migrations' args as `unknown`; the generated ones are compatible.
  await payload.db.migrate({ migrations: migrations as never })
  return payload
}

export async function pngFile(name = 'photo.png', width = 64, height = 48) {
  const data = await sharp({
    create: { width, height, channels: 3, background: { r: 90, g: 110, b: 200 } },
  })
    .png()
    .toBuffer()
  return { data, mimetype: 'image/png', name, size: data.length }
}

/** Minimal Lexical document with the given paragraphs. */
export function lexical(...paragraphs: string[]) {
  return {
    root: {
      type: 'root',
      direction: 'ltr' as const,
      format: '' as const,
      indent: 0,
      version: 1,
      children: paragraphs.map((text) => ({
        type: 'paragraph',
        direction: 'ltr',
        format: '',
        indent: 0,
        version: 1,
        textFormat: 0,
        children: [{ type: 'text', text, detail: 0, format: 0, mode: 'normal', style: '', version: 1 }],
      })),
    },
  }
}

/**
 * `payload.create` for tests. Generated types require `slug`, which the slug
 * field's hook fills in at runtime; this helper lets tests exercise that path.
 */
export function create<S extends CollectionSlug>(
  payload: Payload,
  args: {
    collection: S
    data: Record<string, unknown>
    draft?: boolean
    file?: { data: Buffer; mimetype: string; name: string; size: number }
    overrideAccess?: boolean
  },
): Promise<DataFromCollectionSlug<S>> {
  return payload.create(args as unknown as Parameters<Payload['create']>[0]) as Promise<DataFromCollectionSlug<S>>
}
