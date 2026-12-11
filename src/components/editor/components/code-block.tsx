'use client'

import { useLexicalEditable } from '@lexical/react/useLexicalEditable'
import type { LexicalNode, NodeKey } from 'lexical'
import { CheckIcon, CopyIcon, Trash2Icon } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

import { CODE_LANGUAGES } from '../code-languages'
// Type-only: the node module imports this component, so a value import would be circular.
import type { CodeBlockFields, CodeBlockNode } from '../nodes/code-block-node'
import { BlockFrame, useNodeUpdater } from './block-frame'

const isCodeBlockNode = (node: LexicalNode | null): node is CodeBlockNode => node?.getType() === 'block'

const LANGUAGE_ITEMS = Object.entries(CODE_LANGUAGES).map(([value, label]) => ({ value, label }))

export function CodeBlock({ nodeKey, fields }: { nodeKey: NodeKey; fields: CodeBlockFields }) {
  const editable = useLexicalEditable()
  const update = useNodeUpdater(nodeKey, isCodeBlockNode)
  const [copied, setCopied] = useState(false)
  const language = fields.language in CODE_LANGUAGES ? fields.language : 'plaintext'

  const setField = (patch: Partial<CodeBlockFields>) =>
    update((node) => node.setFields({ ...node.getFields(), ...patch }))

  return (
    <BlockFrame nodeKey={nodeKey} className="overflow-hidden bg-muted/40">
      <div className="flex items-center gap-1 border-b bg-muted/60 px-2 py-1.5">
        {editable ? (
          <Select items={LANGUAGE_ITEMS} value={language} onValueChange={(value) => value && setField({ language: value })}>
            <SelectTrigger size="sm" className="border-none bg-transparent shadow-none dark:bg-transparent" aria-label="Language">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LANGUAGE_ITEMS.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <span className="px-2 text-xs text-muted-foreground">{CODE_LANGUAGES[language]}</span>
        )}
        <div className="ml-auto flex gap-1">
          <Button
            size="icon-xs"
            variant="ghost"
            onClick={() => {
              void navigator.clipboard.writeText(fields.code).then(() => {
                setCopied(true)
                setTimeout(() => setCopied(false), 1500)
              })
            }}
          >
            {copied ? <CheckIcon /> : <CopyIcon />}
            <span className="sr-only">Copy code</span>
          </Button>
          {editable && (
            <Button size="icon-xs" variant="ghost" onClick={() => update((node) => node.remove())}>
              <Trash2Icon />
              <span className="sr-only">Remove code block</span>
            </Button>
          )}
        </div>
      </div>
      <textarea
        className="field-sizing-content block min-h-24 w-full resize-none bg-transparent p-3 font-mono text-[13px] leading-relaxed outline-none"
        spellCheck={false}
        readOnly={!editable}
        defaultValue={fields.code}
        placeholder="Paste or type code…"
        aria-label="Code"
        onKeyDown={(event) => {
          // Keep Tab inside the code instead of moving focus.
          if (event.key === 'Tab' && !event.shiftKey) {
            event.preventDefault()
            const el = event.currentTarget
            el.setRangeText('  ', el.selectionStart, el.selectionEnd, 'end')
            setField({ code: el.value })
          }
          event.stopPropagation()
        }}
        onChange={(event) => setField({ code: event.target.value })}
      />
    </BlockFrame>
  )
}
