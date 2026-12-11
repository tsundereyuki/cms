'use client'

import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { useLexicalEditable } from '@lexical/react/useLexicalEditable'
import { useLexicalNodeSelection } from '@lexical/react/useLexicalNodeSelection'
import { mergeRegister } from '@lexical/utils'
import {
  $getNodeByKey,
  $getSelection,
  $isNodeSelection,
  CLICK_COMMAND,
  COMMAND_PRIORITY_LOW,
  KEY_BACKSPACE_COMMAND,
  KEY_DELETE_COMMAND,
  type LexicalNode,
  type NodeKey,
} from 'lexical'
import { useCallback, useEffect, useRef, type ReactNode } from 'react'

import { cn } from '@/lib/utils'

/**
 * Selectable wrapper for block decorators: click selects the block,
 * Backspace/Delete removes it while selected.
 */
export function BlockFrame({
  nodeKey,
  className,
  children,
}: {
  nodeKey: NodeKey
  className?: string
  children: ReactNode
}) {
  const [editor] = useLexicalComposerContext()
  const editable = useLexicalEditable()
  const [isSelected, setSelected, clearSelection] = useLexicalNodeSelection(nodeKey)
  const ref = useRef<HTMLDivElement>(null)

  const onDelete = useCallback(
    (event: KeyboardEvent) => {
      const selection = $getSelection()
      if (!isSelected || !$isNodeSelection(selection)) return false
      // Let inputs inside the block (caption, code) handle their own keys.
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select')) return false
      event.preventDefault()
      selection.getNodes().forEach((node: LexicalNode) => node.remove())
      return true
    },
    [isSelected],
  )

  useEffect(
    () =>
      mergeRegister(
        editor.registerCommand(
          CLICK_COMMAND,
          (event: MouseEvent) => {
            if (!ref.current?.contains(event.target as Node)) return false
            if (event.target instanceof HTMLElement && event.target.closest('input, textarea, button, [role=combobox]')) {
              return false
            }
            if (!event.shiftKey) clearSelection()
            setSelected(true)
            return true
          },
          COMMAND_PRIORITY_LOW,
        ),
        editor.registerCommand(KEY_DELETE_COMMAND, onDelete, COMMAND_PRIORITY_LOW),
        editor.registerCommand(KEY_BACKSPACE_COMMAND, onDelete, COMMAND_PRIORITY_LOW),
      ),
    [editor, clearSelection, setSelected, onDelete],
  )

  return (
    <div
      ref={ref}
      className={cn(
        'my-4 rounded-xl ring-1 ring-foreground/10 transition-shadow',
        editable && isSelected && 'ring-2 ring-primary',
        className,
      )}
      contentEditable={false}
    >
      {children}
    </div>
  )
}

/** Run an update against the decorator's node if it still exists. */
export function useNodeUpdater<T extends LexicalNode>(nodeKey: NodeKey, guard: (node: LexicalNode | null) => node is T) {
  const [editor] = useLexicalComposerContext()
  return useCallback(
    (fn: (node: T) => void) =>
      editor.update(() => {
        const node = $getNodeByKey(nodeKey)
        if (guard(node)) fn(node)
      }),
    [editor, nodeKey, guard],
  )
}
