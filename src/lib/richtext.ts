/**
 * Utilities for Lexical rich-text JSON that do not depend on editor config.
 *
 * Text is extracted by walking the serialized tree directly so it works in
 * hooks, tests and the Content API without needing a headless editor.
 */

export type LexicalNode = {
  type?: string
  text?: string
  children?: LexicalNode[]
  fields?: Record<string, unknown>
  [key: string]: unknown
}

export type LexicalRoot = { root: LexicalNode }

const BLOCK_TYPES = new Set(['paragraph', 'heading', 'quote', 'listitem', 'list', 'block', 'upload'])

export function isLexicalRoot(value: unknown): value is LexicalRoot {
  return Boolean(
    value && typeof value === 'object' && 'root' in value && typeof (value as LexicalRoot).root === 'object',
  )
}

/** Plain text of a Lexical document, including code-block contents. */
export function lexicalToPlainText(value: unknown): string {
  if (!isLexicalRoot(value)) return ''
  const parts: string[] = []

  const walk = (node: LexicalNode) => {
    if (typeof node.text === 'string') parts.push(node.text)
    if (node.type === 'linebreak') parts.push('\n')
    if (node.type === 'block' && node.fields && typeof node.fields.code === 'string') {
      parts.push(`\n${node.fields.code}\n`)
    }
    if (Array.isArray(node.children)) node.children.forEach(walk)
    if (node.type && BLOCK_TYPES.has(node.type)) parts.push('\n')
  }

  walk(value.root)
  return parts
    .join('')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function countWords(text: string): number {
  const matches = text.match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu)
  return matches ? matches.length : 0
}

export const WORDS_PER_MINUTE = 220

/** Estimated reading time in whole minutes (minimum 1 for non-empty content). */
export function estimateReadingTime(text: string, wordsPerMinute = WORDS_PER_MINUTE): number {
  const words = countWords(text)
  if (words === 0) return 0
  return Math.max(1, Math.ceil(words / wordsPerMinute))
}
