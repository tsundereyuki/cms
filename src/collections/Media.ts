import { randomBytes } from 'node:crypto'
import path from 'node:path'

import { APIError, type CollectionBeforeOperationHook, type CollectionConfig } from 'payload'

import { isAdmin } from '@/access'
import { slugify } from '@/lib/slug'
import { gitBackupAfterChange, gitBackupAfterDelete } from '@/lib/git-backup-hooks'

/** Raster formats only. SVG is excluded on purpose: it can carry script. */
export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
] as const

export function getMaxUploadBytes(): number {
  const mb = Number(process.env.MEDIA_MAX_FILE_SIZE_MB ?? 10)
  return (Number.isFinite(mb) && mb > 0 ? mb : 10) * 1024 * 1024
}

/**
 * Enforce size and type limits for every upload path (REST *and* Local API; the
 * HTTP body limit alone does not cover the latter), then give the file an
 * unguessable name so unpublished images cannot be discovered by guessing URLs.
 */
const validateAndRenameUpload: CollectionBeforeOperationHook = ({ operation, req }) => {
  if ((operation !== 'create' && operation !== 'update') || !req.file) return

  const maxBytes = getMaxUploadBytes()
  if (req.file.size > maxBytes) {
    throw new APIError(`File is too large. Maximum size is ${Math.round(maxBytes / 1024 / 1024)} MB.`, 413, undefined, true)
  }
  if (!(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(req.file.mimetype)) {
    throw new APIError(
      `Unsupported file type. Allowed: ${ALLOWED_IMAGE_MIME_TYPES.join(', ')}.`,
      415,
      undefined,
      true,
    )
  }

  const ext = path.extname(req.file.name).toLowerCase().replace(/[^.a-z0-9]/g, '')
  const base = slugify(path.basename(req.file.name, path.extname(req.file.name))).slice(0, 60) || 'image'
  req.file.name = `${base}-${randomBytes(6).toString('hex')}${ext}`
}

export const Media: CollectionConfig = {
  slug: 'media',
  labels: { singular: 'Media', plural: 'Media' },
  access: {
    // Image *files* are public so the website can embed them; listing and
    // reading media documents through Payload's REST API requires an admin.
    read: ({ req, isReadingStaticFile }) => Boolean(isReadingStaticFile) || Boolean(req.user),
    create: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  admin: {
    group: 'Media',
    useAsTitle: 'alt',
    defaultColumns: ['filename', 'alt', 'mimeType', 'filesize', 'updatedAt'],
    listSearchableFields: ['alt', 'filename', 'caption'],
  },
  hooks: {
    beforeOperation: [validateAndRenameUpload],
    afterChange: [gitBackupAfterChange],
    afterDelete: [gitBackupAfterDelete],
  },
  upload: {
    // Local disk (a Docker volume in production). To move to S3-compatible
    // storage later, add @payloadcms/storage-s3 in payload.config.ts: no
    // collection changes are needed.
    staticDir: path.resolve(process.env.MEDIA_DIR || 'media'),
    mimeTypes: [...ALLOWED_IMAGE_MIME_TYPES],
    focalPoint: true,
    crop: true,
    adminThumbnail: 'thumbnail',
    imageSizes: [
      { name: 'thumbnail', width: 400, height: 300, position: 'centre', formatOptions: { format: 'webp', options: { quality: 80 } } },
      { name: 'card', width: 768, height: undefined, formatOptions: { format: 'webp', options: { quality: 82 } } },
      { name: 'large', width: 1600, height: undefined, withoutEnlargement: true, formatOptions: { format: 'webp', options: { quality: 82 } } },
      { name: 'og', width: 1200, height: 630, position: 'centre', formatOptions: { format: 'jpeg', options: { quality: 85 } } },
    ],
    // Re-encoding the original through sharp auto-rotates it and strips EXIF/GPS
    // metadata (Payload's `withMetadata` defaults to false). Originals are capped
    // at 2560px on the longest side.
    resizeOptions: { width: 2560, height: 2560, fit: 'inside', withoutEnlargement: true },
  },
  fields: [
    {
      name: 'alt',
      type: 'text',
      required: true,
      maxLength: 300,
      admin: { description: 'Describe the image for screen readers and SEO.' },
    },
    { name: 'caption', type: 'text', maxLength: 500 },
    { name: 'credit', type: 'text', maxLength: 200 },
  ],
}
