'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useTransition } from 'react'

type Patch = Record<string, string | number | null | undefined>

/**
 * List state (page, sort, search, filters) lives in the URL, so views are
 * shareable, survive reloads, and are rendered by server components. Any
 * change other than `page` itself resets to the first page.
 */
export function useListParams() {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [isPending, startTransition] = useTransition()

  const setParams = useCallback(
    (patch: Patch) => {
      const next = new URLSearchParams(searchParams.toString())
      for (const [key, value] of Object.entries(patch)) {
        if (value === null || value === undefined || value === '' || value === 'all') next.delete(key)
        else next.set(key, String(value))
      }
      if (!('page' in patch)) next.delete('page')
      if (next.get('page') === '1') next.delete('page')
      const query = next.toString()
      startTransition(() => {
        router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false })
      })
    },
    [pathname, router, searchParams],
  )

  return { searchParams, setParams, isPending }
}
