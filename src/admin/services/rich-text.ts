/**
 * Normalize Lexical JSON from the admin editor before it is stored by Payload.
 *
 * The editor keeps populated objects on relation nodes (upload `value`, internal
 * link `doc.value`) so it can render previews. Payload stores IDs, so those are
 * collapsed back to numeric IDs here. Unknown node types are left to Payload's
 * own richText validation.
 */

type JsonNode = Record<string, unknown> & { children?: unknown[] }

function toId(value: unknown): number | string | null {
  if (typeof value === 'number' || typeof value === 'string') return value
  if (value && typeof value === 'object' && 'id' in value) {
    const id = (value as { id: unknown }).id
    if (typeof id === 'number' || typeof id === 'string') return id
  }
  return null
}

function normalizeNode(node: unknown): unknown {
  if (!node || typeof node !== 'object') return node
  const input = node as JsonNode
  const output: JsonNode = { ...input }

  if (input.type === 'upload') {
    output.value = toId(input.value)
    output.relationTo = 'media'
    output.fields = input.fields && typeof input.fields === 'object' ? input.fields : {}
  }

  if (input.type === 'link' && input.fields && typeof input.fields === 'object') {
    const fields = { ...(input.fields as Record<string, unknown>) }
    const doc = fields.doc as { relationTo?: unknown; value?: unknown } | null | undefined
    if (fields.linkType === 'internal' && doc && typeof doc === 'object') {
      fields.doc = { relationTo: doc.relationTo, value: toId(doc.value) }
      delete fields.url
    } else {
      fields.linkType = 'custom'
      delete fields.doc
    }
    output.fields = fields
  }

  if (Array.isArray(input.children)) output.children = input.children.map(normalizeNode)
  return output
}

export function normalizeRichTextForSave<T>(content: T): T {
  if (!content || typeof content !== 'object' || !('root' in content)) return content
  const root = (content as { root: unknown }).root
  return { ...content, root: normalizeNode(root) } as T
}

function slimNode(node: unknown): unknown {
  if (!node || typeof node !== 'object') return node
  const input = node as JsonNode
  const output: JsonNode = { ...input }

  // Media previews come from the document's `media` list, so the node only needs the ID.
  if (input.type === 'upload') output.value = toId(input.value)

  if (input.type === 'link' && input.fields && typeof input.fields === 'object') {
    const fields = { ...(input.fields as Record<string, unknown>) }
    const doc = fields.doc as { relationTo?: unknown; value?: unknown } | null | undefined
    if (doc && typeof doc === 'object' && doc.value && typeof doc.value === 'object') {
      const value = doc.value as { id?: unknown; title?: unknown; slug?: unknown }
      fields.doc = {
        relationTo: doc.relationTo,
        value: { id: value.id, title: typeof value.title === 'string' ? value.title : '', slug: value.slug },
      }
    }
    output.fields = fields
  }

  if (Array.isArray(input.children)) output.children = input.children.map(slimNode)
  return output
}

/**
 * Prepare populated rich text for the browser editor: uploads become IDs and
 * linked documents keep only `{id, title, slug}` (never their full content).
 */
export function richTextForEditor<T>(content: T): T {
  if (!content || typeof content !== 'object' || !('root' in content)) return content
  const root = (content as { root: unknown }).root
  return { ...content, root: slimNode(root) } as T
}
