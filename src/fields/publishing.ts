import type { CollectionBeforeChangeHook, Field } from 'payload'

/**
 * Publishing model
 * ----------------
 * Payload's built-in drafts (`versions.drafts`) provide the draft → published
 * workflow, autosave, version history and scheduled publishing via `_status`.
 * Payload only knows `draft | published`, so "archived" is an explicit flag on
 * top of it. The public status exposed by the Content API is derived:
 *
 *   archived = true             → "archived"   (never served publicly)
 *   _status  = "published"      → "published"
 *   otherwise                   → "draft"      (never served publicly)
 */

export type PublicStatus = 'draft' | 'published' | 'archived'

export function derivePublicStatus(doc: { _status?: string | null; archived?: boolean | null }): PublicStatus {
  if (doc.archived) return 'archived'
  return doc._status === 'published' ? 'published' : 'draft'
}

export const publishingFields: Field[] = [
  {
    name: 'publishedAt',
    type: 'date',
    index: true,
    admin: {
      position: 'sidebar',
      date: { pickerAppearance: 'dayAndTime' },
      description:
        'Set automatically on first publish. A future date keeps the content hidden from the API until that time.',
    },
  },
  {
    name: 'archived',
    type: 'checkbox',
    defaultValue: false,
    index: true,
    admin: {
      position: 'sidebar',
      description: 'Archived content stays in the CMS but is never returned by the Content API.',
    },
  },
]

/** Stamp `publishedAt` the first time a document is published. */
export const setPublishedAt: CollectionBeforeChangeHook = ({ data }) => {
  if (data._status === 'published' && !data.publishedAt) {
    data.publishedAt = new Date().toISOString()
  }
  if (data.archived === null || data.archived === undefined) data.archived = false
  return data
}
