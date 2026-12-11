'use client'

import { useSyncExternalStore } from 'react'

import { formatDate, formatRelative } from '@/lib/format'

const subscribe = () => () => {}

/**
 * False during server rendering and hydration, true afterwards. Dates must be
 * formatted in the browser's time zone, which the server (UTC in the container)
 * does not know, so formatting before hydration would cause a mismatch.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  )
}

/** A date in the viewer's time zone: absolute ("3 Mar, 14:05") or relative ("2 hours ago"). */
export function LocalTime({
  value,
  relative = false,
  className,
}: {
  value: string | null | undefined
  relative?: boolean
  className?: string
}) {
  const hydrated = useHydrated()
  if (!value) return <span className={className}>—</span>
  return (
    <time dateTime={value} className={className} title={hydrated && relative ? formatDate(value) : undefined}>
      {hydrated ? (relative ? formatRelative(value) : formatDate(value)) : ' '}
    </time>
  )
}
