export const SLUG_MAX_LENGTH = 120

/** Letters (any script), combining marks (e.g. Thai vowels) and digits, hyphen-separated. */
export const SLUG_PATTERN = /^[\p{L}\p{M}\p{N}]+(?:-[\p{L}\p{M}\p{N}]+)*$/u

/**
 * URL-friendly slug that preserves non-Latin scripts.
 *
 *   "Hello, World!"     → "hello-world"
 *   "Crème brûlée"      → "creme-brulee"
 *   "สวัสดี ชาวโลก"       → "สวัสดี-ชาวโลก"
 */
export function slugify(input: unknown): string {
  if (typeof input !== 'string') return ''
  return input
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '') // strip Latin combining diacritics only
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX_LENGTH)
    .replace(/-+$/g, '')
}

export function validateSlug(value: unknown): true | string {
  if (typeof value !== 'string' || value.length === 0) return 'A slug is required'
  if (value.length > SLUG_MAX_LENGTH) return `Slug must be at most ${SLUG_MAX_LENGTH} characters`
  if (!SLUG_PATTERN.test(value) || value !== value.toLowerCase()) {
    return 'Use lowercase letters, numbers and single hyphens only'
  }
  return true
}
