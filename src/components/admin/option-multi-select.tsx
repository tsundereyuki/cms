'use client'

import { PlusIcon } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import { toast } from 'sonner'

import { saveTaxonomyAction } from '@/admin/actions/taxonomies'
import type { Option } from '@/admin/services/taxonomies'
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxValue,
  useComboboxAnchor,
} from '@/components/ui/combobox'

/** Synthetic item that creates a new option from the typed text. */
type Item = Option & { create?: string }

/**
 * Multi-select chips for categories or tags, with "Create …" for names that
 * do not exist yet. Created options are added to `options` via `onCreated`.
 */
export function OptionMultiSelect({
  collection,
  options,
  value,
  onChange,
  onCreated,
  placeholder,
  id,
  invalid,
}: {
  collection: 'categories' | 'tags'
  options: Option[]
  value: number[]
  onChange: (value: number[]) => void
  onCreated: (option: Option) => void
  placeholder: string
  id?: string
  invalid?: boolean
}) {
  const anchor = useComboboxAnchor()
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)

  const byId = useMemo(() => new Map(options.map((o) => [o.id, o])), [options])
  const selected = value.map((v) => byId.get(v) ?? { id: v, name: `#${v}` })

  const trimmed = query.trim()
  const exists = options.some((o) => o.name.toLowerCase() === trimmed.toLowerCase())
  const items: Item[] = useMemo(
    () => (trimmed && !exists ? [...options, { id: -1, name: trimmed, create: trimmed }] : options),
    [options, trimmed, exists],
  )

  const create = async (name: string) => {
    setCreating(true)
    const result = await saveTaxonomyAction(collection, null, { name, slug: '', description: '' })
    setCreating(false)
    if (!result.ok) {
      toast.error(result.fieldErrors?.slug ? `${name}: ${result.fieldErrors.slug}` : result.error)
      return
    }
    onCreated(result.data)
    onChange([...value, result.data.id])
    setQuery('')
    toast.success(`Created ${collection === 'tags' ? 'tag' : 'category'} “${result.data.name}”`)
  }

  return (
    <Combobox<Item, true>
      multiple
      autoHighlight
      items={items}
      value={selected}
      inputValue={query}
      onInputValueChange={setQuery}
      itemToStringLabel={(item) => item.name}
      itemToStringValue={(item) => String(item.id)}
      isItemEqualToValue={(a, b) => a.id === b.id}
      onValueChange={(next) => {
        const pending = next.find((item) => item.create)
        if (pending?.create) {
          void create(pending.create)
          return
        }
        onChange(next.map((item) => item.id))
      }}
    >
      <ComboboxChips ref={anchor} className="w-full">
        <ComboboxValue>
          {(items: Item[]) => (
            <Fragment>
              {items.map((item) => (
                <ComboboxChip key={item.id}>{item.name}</ComboboxChip>
              ))}
              <ComboboxChipsInput
                id={id}
                aria-invalid={invalid || undefined}
                disabled={creating}
                placeholder={items.length ? '' : placeholder}
              />
            </Fragment>
          )}
        </ComboboxValue>
      </ComboboxChips>
      <ComboboxContent anchor={anchor}>
        <ComboboxEmpty>Type to create one.</ComboboxEmpty>
        <ComboboxList>
          {(item: Item) =>
            item.create ? (
              <ComboboxItem key="__create" value={item}>
                <PlusIcon className="text-muted-foreground" />
                Create “{item.create}”
              </ComboboxItem>
            ) : (
              <ComboboxItem key={item.id} value={item}>
                {item.name}
              </ComboboxItem>
            )
          }
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
