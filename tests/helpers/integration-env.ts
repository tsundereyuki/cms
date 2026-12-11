import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { exportSPKI, generateKeyPair } from 'jose'

import { setTestKeys } from './clerk-token'

/**
 * Integration tests run against a real PostgreSQL database (TEST_DATABASE_URL),
 * real migrations, the real Payload config and real Clerk JWT verification.
 * The only stand-in is the Clerk signing key: a locally generated RSA key whose
 * public half is supplied as CLERK_JWT_KEY (Clerk's documented networkless
 * verification mode), so tokens can be minted without contacting Clerk.
 */
const databaseUrl = process.env.TEST_DATABASE_URL
if (!databaseUrl) {
  throw new Error('TEST_DATABASE_URL must point at a disposable PostgreSQL database')
}

const { publicKey, privateKey } = await generateKeyPair('RS256')
setTestKeys(privateKey)

Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: databaseUrl,
  DATABASE_PUSH: 'false',
  PAYLOAD_SECRET: 'integration-test-secret-integration-test-secret',
  PUBLIC_SERVER_URL: 'https://cms.test',
  // Production-style key (frontend API: clerk.cms.test)
  CLERK_PUBLISHABLE_KEY: `pk_live_${Buffer.from('clerk.cms.test$').toString('base64').replace(/=+$/, '')}`,
  CLERK_SECRET_KEY: 'sk_live_integration_test_not_a_real_key',
  CLERK_JWT_KEY: await exportSPKI(publicKey),
  CLERK_ALLOWED_USER_IDS: 'user_allowed01',
  CMS_API_SECRETS: 'read-secret-current-0123456789abcdefghijklmn,read-secret-previous-0123456789abcdefghijkl',
  CMS_API_PREVIEW_SECRETS: 'preview-secret-0123456789abcdefghijklmnopqrst',
  CMS_API_RATE_LIMIT_PER_MINUTE: '1000',
  CMS_API_AUTH_FAILURES_PER_MINUTE: '1000',
  MEDIA_DIR: mkdtempSync(path.join(tmpdir(), 'cms-media-')),
  MEDIA_MAX_FILE_SIZE_MB: '1',
  PAYLOAD_JOBS_AUTORUN: 'false',
  LOG_LEVEL: process.env.TEST_LOG_LEVEL ?? 'warn',
})
