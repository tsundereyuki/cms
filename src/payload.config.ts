import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { postgresAdapter } from '@payloadcms/db-postgres'
import { buildConfig } from 'payload'
import sharp from 'sharp'

import { Media, getMaxUploadBytes } from './collections/Media'
import { Pages } from './collections/Pages'
import { Posts } from './collections/Posts'
import { Authors, Categories, Tags } from './collections/Taxonomies'
import { Users } from './collections/Users'
import { contentEditor } from './fields/richText'
import { migrations } from './migrations'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

/*
 * Config is evaluated at build time (`next build`, `payload generate:*`) as well as
 * at runtime, so values are read from process.env with inert fallbacks here.
 * Runtime correctness is enforced by `src/lib/env.ts`, which the server validates
 * at startup (src/instrumentation.ts) and fails fast on.
 */
const serverURL = (process.env.PUBLIC_SERVER_URL || 'http://localhost:3000').replace(/\/+$/, '')
const isBuildPhase = process.env.NEXT_PHASE === 'phase-production-build'

export default buildConfig({
  serverURL,
  secret: process.env.PAYLOAD_SECRET || '',
  telemetry: false,

  admin: {
    user: Users.slug,
    importMap: { baseDir: path.resolve(dirname) },
    meta: {
      titleSuffix: ' · Personal CMS',
      description: 'Personal content management',
      robots: 'noindex, nofollow',
      icons: [{ rel: 'icon', type: 'image/svg+xml', url: '/favicon.svg' }],
    },
    components: {
      graphics: {
        Logo: '/components/admin/Brand#Logo',
        Icon: '/components/admin/Brand#Icon',
      },
      beforeLogin: ['/components/admin/BeforeLogin#BeforeLogin'],
      beforeDashboard: ['/components/admin/Dashboard#Dashboard'],
      logout: { Button: '/components/admin/LogoutButton#LogoutButton' },
    },
    dateFormat: 'd MMM yyyy, HH:mm',
  },

  collections: [Posts, Pages, Categories, Tags, Authors, Media, Users],
  editor: contentEditor,

  db: postgresAdapter({
    pool: {
      connectionString: process.env.DATABASE_URL || '',
      max: Number(process.env.DATABASE_POOL_MAX || 10),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    },
    // Schema changes always go through committed migrations, in every environment.
    // Production applies pending migrations automatically on startup.
    push: process.env.DATABASE_PUSH === 'true',
    migrationDir: path.resolve(dirname, 'migrations'),
    prodMigrations: migrations,
  }),

  // No password login, resets or invitations exist, so Payload never needs to send
  // mail. A no-op adapter makes that explicit (and silences the startup warning).
  email: () => ({
    name: 'disabled',
    defaultFromAddress: 'noreply@localhost',
    defaultFromName: 'Personal CMS',
    sendEmail: async () => undefined,
  }),

  sharp,
  upload: {
    limits: { fileSize: getMaxUploadBytes() },
  },

  // The external read API lives at /api/v1 (see src/content-api). Payload's own
  // REST API is used only by the admin panel; GraphQL is not needed.
  graphQL: { disable: true },
  cors: [],
  csrf: [serverURL],

  // Executes scheduled publish/unpublish jobs every minute inside the app container.
  jobs: {
    autoRun: [{ cron: '* * * * *', queue: 'default', limit: 20 }],
    shouldAutoRun: () => !isBuildPhase && process.env.PAYLOAD_JOBS_AUTORUN !== 'false',
    access: { run: ({ req }) => Boolean(req.user) },
  },

  logger: {
    options: {
      level: process.env.LOG_LEVEL || 'info',
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'headers.authorization',
          'headers.cookie',
          '*.password',
          '*.token',
        ],
        censor: '[redacted]',
      },
    },
  },

  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
})
