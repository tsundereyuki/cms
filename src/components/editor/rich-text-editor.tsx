'use client'

import { ListItemNode, ListNode } from '@lexical/list'
import { CheckListPlugin } from '@lexical/react/LexicalCheckListPlugin'
import { LexicalComposer, type InitialConfigType } from '@lexical/react/LexicalComposer'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { ContentEditable } from '@lexical/react/LexicalContentEditable'
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary'
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin'
import { HorizontalRuleNode } from '@lexical/react/LexicalHorizontalRuleNode'
import { HorizontalRulePlugin } from '@lexical/react/LexicalHorizontalRulePlugin'
import { ListPlugin } from '@lexical/react/LexicalListPlugin'
import { MarkdownShortcutPlugin } from '@lexical/react/LexicalMarkdownShortcutPlugin'
import { OnChangePlugin } from '@lexical/react/LexicalOnChangePlugin'
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin'
import { $createHeadingNode, HeadingNode, QuoteNode } from '@lexical/rich-text'
import { mergeRegister } from '@lexical/utils'
import { $getRoot, type EditorState, type SerializedEditorState } from 'lexical'
import { useEffect, useMemo, useState } from 'react'

import type { MediaSummary } from '@/admin/services/media'
import { cn } from '@/lib/utils'

import { EditorMediaProvider } from './components/editor-media-context'
import { MARKDOWN_TRANSFORMERS } from './markdown'
import { CodeBlockNode } from './nodes/code-block-node'
import { AutoLinkNode, LinkNode } from './nodes/link-node'
import { UploadNode } from './nodes/upload-node'
import { ToolbarPlugin } from './plugins/toolbar-plugin'
import { editorTheme } from './theme'

const NODES = [HeadingNode, QuoteNode, ListNode, ListItemNode, LinkNode, AutoLinkNode, HorizontalRuleNode, UploadNode, CodeBlockNode]

/** Pasted h1 becomes h2 and h5/h6 become h4: the content model only allows h2–h4. */
function HeadingLevelPlugin() {
  const [editor] = useLexicalComposerContext()
  useEffect(
    () =>
      editor.registerNodeTransform(HeadingNode, (node) => {
        const tag = node.getTag()
        if (tag === 'h2' || tag === 'h3' || tag === 'h4') return
        node.replace($createHeadingNode(tag === 'h1' ? 'h2' : 'h4'), true)
      }),
    [editor],
  )
  return null
}

function countWords(text: string): number {
  const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null
  if (segmenter) {
    let count = 0
    for (const segment of segmenter.segment(text)) if (segment.isWordLike) count++
    return count
  }
  return text.split(/\s+/).filter(Boolean).length
}

function WordCountPlugin({ onCount }: { onCount: (words: number) => void }) {
  const [editor] = useLexicalComposerContext()
  useEffect(() => {
    const read = () => editor.getEditorState().read(() => onCount(countWords($getRoot().getTextContent())))
    read()
    return mergeRegister(editor.registerTextContentListener(read))
  }, [editor, onCount])
  return null
}

function hasContent(value: SerializedEditorState | null | undefined): value is SerializedEditorState {
  return Boolean(value?.root && Array.isArray(value.root.children) && value.root.children.length > 0)
}

export interface RichTextEditorProps {
  /** Initial content. The editor is uncontrolled: remount it (change `key`) to load other content. */
  initialValue: SerializedEditorState | null | undefined
  onChange: (value: SerializedEditorState) => void
  media?: MediaSummary[]
  placeholder?: string
  invalid?: boolean
  className?: string
  id?: string
  'aria-describedby'?: string
}

export function RichTextEditor({
  initialValue,
  onChange,
  media = [],
  placeholder = 'Start writing… Type ## for a heading, - for a list, ``` for code.',
  invalid,
  className,
  id,
  'aria-describedby': describedBy,
}: RichTextEditorProps) {
  const [words, setWords] = useState(0)
  const mediaMap = useMemo(() => new Map(media.map((m) => [m.id, m])), [media])

  const initialConfig = useMemo<InitialConfigType>(
    () => ({
      namespace: 'cms-content',
      theme: editorTheme,
      nodes: NODES,
      editorState: hasContent(initialValue) ? JSON.stringify(initialValue) : undefined,
      onError: (error: Error) => {
        // Surface during development; Lexical recovers by keeping the last good state.
        console.error(error)
      },
    }),
    // Only the first value seeds the editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  return (
    <EditorMediaProvider media={mediaMap}>
      <LexicalComposer initialConfig={initialConfig}>
        <div
          className={cn(
            'relative rounded-xl border bg-background shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50',
            invalid && 'border-destructive ring-3 ring-destructive/20',
            className,
          )}
        >
          <ToolbarPlugin />
          <div className="relative">
            <RichTextPlugin
              contentEditable={
                <ContentEditable
                  id={id}
                  aria-describedby={describedBy}
                  aria-invalid={invalid || undefined}
                  aria-label="Content"
                  className="min-h-[420px] px-6 py-4 text-[15px] outline-none [&_.lexical-indent]:pl-6"
                  aria-placeholder={placeholder}
                  placeholder={
                    <div className="pointer-events-none absolute top-4 left-6 right-6 text-[15px] leading-7 text-muted-foreground select-none">
                      {placeholder}
                    </div>
                  }
                />
              }
              ErrorBoundary={LexicalErrorBoundary}
            />
          </div>
          <div className="flex items-center justify-end border-t px-3 py-1.5 text-xs text-muted-foreground tabular-nums">
            {words.toLocaleString()} {words === 1 ? 'word' : 'words'} · ~{Math.max(1, Math.round(words / 220))} min read
          </div>
        </div>
        <HistoryPlugin />
        <ListPlugin />
        <CheckListPlugin />
        <HorizontalRulePlugin />
        <MarkdownShortcutPlugin transformers={MARKDOWN_TRANSFORMERS} />
        <HeadingLevelPlugin />
        <WordCountPlugin onCount={setWords} />
        <OnChangePlugin
          ignoreSelectionChange
          ignoreHistoryMergeTagChange
          onChange={(editorState: EditorState) => onChange(editorState.toJSON())}
        />
      </LexicalComposer>
    </EditorMediaProvider>
  )
}
