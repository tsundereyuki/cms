'use client'

import { SearchIcon, XIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { useListParams } from '@/hooks/use-list-params'
import { cn } from '@/lib/utils'

/** Debounced search box bound to the `q` URL parameter. */
export function SearchInput({ placeholder = 'Search…', className }: { placeholder?: string; className?: string }) {
  const { searchParams, setParams } = useListParams()
  const current = searchParams.get('q') ?? ''
  const [value, setValue] = useState(current)
  const latest = useRef(current)

  // Keep in sync when the URL changes elsewhere (back button, "clear filters").
  useEffect(() => {
    if (current !== latest.current) {
      latest.current = current
      setValue(current)
    }
  }, [current])

  useEffect(() => {
    if (value.trim() === latest.current) return
    const timer = window.setTimeout(() => {
      latest.current = value.trim()
      setParams({ q: value.trim() || null })
    }, 300)
    return () => window.clearTimeout(timer)
  }, [value, setParams])

  return (
    <InputGroup className={cn('w-full sm:w-64', className)}>
      <InputGroupAddon>
        <SearchIcon />
      </InputGroupAddon>
      <InputGroupInput
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        maxLength={100}
        onChange={(event) => setValue(event.target.value)}
      />
      {value && (
        <InputGroupAddon align="inline-end">
          <InputGroupButton size="icon-xs" aria-label="Clear search" onClick={() => setValue('')}>
            <XIcon />
          </InputGroupButton>
        </InputGroupAddon>
      )}
    </InputGroup>
  )
}
