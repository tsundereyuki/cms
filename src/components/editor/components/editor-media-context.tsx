'use client'

import { createContext, useContext, type ReactNode } from 'react'

import type { MediaSummary } from '@/admin/services/media'

/** Media summaries the server resolved for this document, keyed by ID, so image nodes stored as IDs can preview. */
const EditorMediaContext = createContext<ReadonlyMap<number, MediaSummary>>(new Map())

export function EditorMediaProvider({ media, children }: { media: ReadonlyMap<number, MediaSummary>; children: ReactNode }) {
  return <EditorMediaContext.Provider value={media}>{children}</EditorMediaContext.Provider>
}

/** Resolve an upload node's value; `null` when the referenced media is gone or not readable. */
export function useEditorMedia(value: number | MediaSummary): MediaSummary | null {
  const media = useContext(EditorMediaContext)
  if (typeof value === 'object' && value !== null) return value
  return media.get(value) ?? null
}
