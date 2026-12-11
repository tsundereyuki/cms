'use client'

import {
  $isListNode,
  INSERT_CHECK_LIST_COMMAND,
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
  ListNode,
} from '@lexical/list'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { INSERT_HORIZONTAL_RULE_COMMAND } from '@lexical/react/LexicalHorizontalRuleNode'
import { $createHeadingNode, $createQuoteNode, $isHeadingNode, $isQuoteNode, type HeadingTagType } from '@lexical/rich-text'
import { $setBlocksType } from '@lexical/selection'
import { $findMatchingParent, $getNearestNodeOfType, $insertNodeToNearestRoot, mergeRegister } from '@lexical/utils'
import {
  $createParagraphNode,
  $createTextNode,
  $getSelection,
  $isRangeSelection,
  $isRootOrShadowRoot,
  CAN_REDO_COMMAND,
  CAN_UNDO_COMMAND,
  COMMAND_PRIORITY_LOW,
  FORMAT_TEXT_COMMAND,
  REDO_COMMAND,
  SELECTION_CHANGE_COMMAND,
  UNDO_COMMAND,
  type LexicalNode,
  type TextFormatType,
} from 'lexical'
import {
  BoldIcon,
  CodeIcon,
  CodeSquareIcon,
  Heading2Icon,
  Heading3Icon,
  Heading4Icon,
  ImageIcon,
  ItalicIcon,
  LinkIcon,
  ListChecksIcon,
  ListIcon,
  ListOrderedIcon,
  MinusIcon,
  PilcrowIcon,
  QuoteIcon,
  Redo2Icon,
  StrikethroughIcon,
  UnderlineIcon,
  Undo2Icon,
  type LucideIcon,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { MediaPickerDialog } from '@/components/admin/media-picker-dialog'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Toggle } from '@/components/ui/toggle'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

import { LinkDialog } from '../components/link-dialog'
import { $createCodeBlockNode } from '../nodes/code-block-node'
import { $createLinkNode, $getSelectedLink, $toggleLink, linkHref, type LinkFields } from '../nodes/link-node'
import { $createUploadNode } from '../nodes/upload-node'

type BlockType = 'paragraph' | 'h2' | 'h3' | 'h4' | 'quote' | 'bullet' | 'number' | 'check'

const BLOCK_TYPES: { value: BlockType; label: string; icon: LucideIcon }[] = [
  { value: 'paragraph', label: 'Paragraph', icon: PilcrowIcon },
  { value: 'h2', label: 'Heading 2', icon: Heading2Icon },
  { value: 'h3', label: 'Heading 3', icon: Heading3Icon },
  { value: 'h4', label: 'Heading 4', icon: Heading4Icon },
  { value: 'quote', label: 'Quote', icon: QuoteIcon },
  { value: 'bullet', label: 'Bulleted list', icon: ListIcon },
  { value: 'number', label: 'Numbered list', icon: ListOrderedIcon },
  { value: 'check', label: 'Checklist', icon: ListChecksIcon },
]

const FORMATS: { format: TextFormatType; label: string; shortcut: string; icon: LucideIcon }[] = [
  { format: 'bold', label: 'Bold', shortcut: '⌘B', icon: BoldIcon },
  { format: 'italic', label: 'Italic', shortcut: '⌘I', icon: ItalicIcon },
  { format: 'underline', label: 'Underline', shortcut: '⌘U', icon: UnderlineIcon },
  { format: 'strikethrough', label: 'Strikethrough', shortcut: '', icon: StrikethroughIcon },
  { format: 'code', label: 'Inline code', shortcut: '', icon: CodeIcon },
]

interface ToolbarState {
  blockType: BlockType
  formats: Set<TextFormatType>
  link: LinkFields | null
}

function $readToolbarState(): ToolbarState | null {
  const selection = $getSelection()
  if (!$isRangeSelection(selection)) return null
  const anchor = selection.anchor.getNode()
  const element =
    anchor.getKey() === 'root'
      ? anchor
      : ($findMatchingParent(anchor, (node: LexicalNode) => {
          const parent = node.getParent()
          return parent !== null && $isRootOrShadowRoot(parent)
        }) ?? anchor.getTopLevelElementOrThrow())

  let blockType: BlockType = 'paragraph'
  if ($isListNode(element)) {
    const list = $getNearestNodeOfType(anchor, ListNode) ?? element
    blockType = list.getListType() === 'check' ? 'check' : list.getListType() === 'number' ? 'number' : 'bullet'
  } else if ($isHeadingNode(element)) {
    const tag = element.getTag()
    blockType = tag === 'h3' || tag === 'h4' ? tag : 'h2'
  } else if ($isQuoteNode(element)) {
    blockType = 'quote'
  }

  const formats = new Set<TextFormatType>(FORMATS.map((f) => f.format).filter((f) => selection.hasFormat(f)))
  const link = $getSelectedLink(selection)
  return { blockType, formats, link: link ? link.getFields() : null }
}

function ToolbarButton({
  label,
  shortcut,
  onClick,
  disabled,
  children,
}: {
  label: string
  shortcut?: string
  onClick: () => void
  disabled?: boolean
  children: React.ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={disabled}
            onClick={onClick}
            onMouseDown={(e) => e.preventDefault()}
          />
        }
      >
        {children}
        <span className="sr-only">{label}</span>
      </TooltipTrigger>
      <TooltipContent>
        {label}
        {shortcut && <span className="ml-2 text-muted-foreground">{shortcut}</span>}
      </TooltipContent>
    </Tooltip>
  )
}

export function ToolbarPlugin() {
  const [editor] = useLexicalComposerContext()
  const [state, setState] = useState<ToolbarState>({ blockType: 'paragraph', formats: new Set(), link: null })
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)
  const [linkOpen, setLinkOpen] = useState(false)
  const [linkInitial, setLinkInitial] = useState<LinkFields | null>(null)
  const [mediaOpen, setMediaOpen] = useState(false)

  const refresh = useCallback(() => {
    const next = $readToolbarState()
    if (next) setState(next)
  }, [])

  useEffect(
    () =>
      mergeRegister(
        editor.registerUpdateListener(({ editorState }) => editorState.read(refresh)),
        editor.registerCommand(
          SELECTION_CHANGE_COMMAND,
          () => {
            refresh()
            return false
          },
          COMMAND_PRIORITY_LOW,
        ),
        editor.registerCommand(
          CAN_UNDO_COMMAND,
          (payload) => {
            setCanUndo(payload)
            return false
          },
          COMMAND_PRIORITY_LOW,
        ),
        editor.registerCommand(
          CAN_REDO_COMMAND,
          (payload) => {
            setCanRedo(payload)
            return false
          },
          COMMAND_PRIORITY_LOW,
        ),
      ),
    [editor, refresh],
  )

  const setBlockType = (type: BlockType) => {
    if (type === 'bullet') return editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined)
    if (type === 'number') return editor.dispatchCommand(INSERT_ORDERED_LIST_COMMAND, undefined)
    if (type === 'check') return editor.dispatchCommand(INSERT_CHECK_LIST_COMMAND, undefined)
    editor.update(() => {
      const selection = $getSelection()
      if (!$isRangeSelection(selection)) return
      if (type === 'paragraph') $setBlocksType(selection, () => $createParagraphNode())
      else if (type === 'quote') $setBlocksType(selection, () => $createQuoteNode())
      else $setBlocksType(selection, () => $createHeadingNode(type as HeadingTagType))
    })
  }

  const openLinkDialog = () => {
    editor.getEditorState().read(() => {
      const selection = $getSelection()
      const link = $isRangeSelection(selection) ? $getSelectedLink(selection) : null
      setLinkInitial(link ? link.getFields() : null)
    })
    setLinkOpen(true)
  }

  const applyLink = (fields: LinkFields) => {
    editor.update(() => {
      const selection = $getSelection()
      if (!$isRangeSelection(selection)) return
      if (selection.isCollapsed() && !$getSelectedLink(selection)) {
        // Nothing selected: insert the link with its target as the text.
        const doc = fields.doc?.value
        const text = fields.linkType === 'internal' && typeof doc === 'object' ? (doc.title ?? 'link') : linkHref(fields)
        const link = $createLinkNode(fields)
        link.append($createTextNode(text))
        selection.insertNodes([link])
        return
      }
      $toggleLink(fields)
    })
    editor.focus()
  }

  const current = BLOCK_TYPES.find((b) => b.value === state.blockType) ?? BLOCK_TYPES[0]!

  return (
    <>
      <div
        className="sticky top-[calc(7rem+1px)] z-[5] flex flex-wrap items-center gap-0.5 rounded-t-xl border-b bg-background/95 px-1.5 py-1 backdrop-blur supports-backdrop-filter:bg-background/80"
        role="toolbar"
        aria-label="Formatting"
      >
        <ToolbarButton label="Undo" shortcut="⌘Z" disabled={!canUndo} onClick={() => editor.dispatchCommand(UNDO_COMMAND, undefined)}>
          <Undo2Icon />
        </ToolbarButton>
        <ToolbarButton label="Redo" shortcut="⇧⌘Z" disabled={!canRedo} onClick={() => editor.dispatchCommand(REDO_COMMAND, undefined)}>
          <Redo2Icon />
        </ToolbarButton>
        <Separator orientation="vertical" className="mx-1 h-5" />
        <Select
          items={BLOCK_TYPES.map(({ value, label }) => ({ value, label }))}
          value={state.blockType}
          onValueChange={(value) => value && setBlockType(value as BlockType)}
        >
          <SelectTrigger size="sm" className="w-40 border-none shadow-none dark:bg-transparent" aria-label="Block type">
            <SelectValue>
              <current.icon className="text-muted-foreground" />
              {current.label}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {BLOCK_TYPES.map(({ value, label, icon: Icon }) => (
              <SelectItem key={value} value={value}>
                <Icon className="text-muted-foreground" />
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Separator orientation="vertical" className="mx-1 h-5" />
        {FORMATS.map(({ format, label, shortcut, icon: Icon }) => (
          <Tooltip key={format}>
            <TooltipTrigger
              render={
                <Toggle
                  size="sm"
                  pressed={state.formats.has(format)}
                  onPressedChange={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, format)}
                  onMouseDown={(e) => e.preventDefault()}
                  aria-label={label}
                />
              }
            >
              <Icon />
            </TooltipTrigger>
            <TooltipContent>
              {label}
              {shortcut && <span className="ml-2 text-muted-foreground">{shortcut}</span>}
            </TooltipContent>
          </Tooltip>
        ))}
        <Tooltip>
          <TooltipTrigger
            render={
              <Toggle
                size="sm"
                pressed={state.link !== null}
                onPressedChange={openLinkDialog}
                onMouseDown={(e) => e.preventDefault()}
                aria-label="Link"
              />
            }
          >
            <LinkIcon />
          </TooltipTrigger>
          <TooltipContent>{state.link ? 'Edit link' : 'Insert link'}</TooltipContent>
        </Tooltip>
        <Separator orientation="vertical" className="mx-1 h-5" />
        <ToolbarButton label="Image" onClick={() => setMediaOpen(true)}>
          <ImageIcon />
        </ToolbarButton>
        <ToolbarButton
          label="Code block"
          shortcut="```"
          onClick={() => editor.update(() => $insertNodeToNearestRoot($createCodeBlockNode()))}
        >
          <CodeSquareIcon />
        </ToolbarButton>
        <ToolbarButton
          label="Divider"
          shortcut="---"
          onClick={() => editor.dispatchCommand(INSERT_HORIZONTAL_RULE_COMMAND, undefined)}
        >
          <MinusIcon />
        </ToolbarButton>
      </div>
      <LinkDialog
        open={linkOpen}
        onOpenChange={setLinkOpen}
        initial={linkInitial}
        onSubmit={applyLink}
        onRemove={() => {
          editor.update(() => $toggleLink(null))
          editor.focus()
        }}
      />
      <MediaPickerDialog
        open={mediaOpen}
        onOpenChange={setMediaOpen}
        onSelect={(media) => {
          editor.update(() => {
            $insertNodeToNearestRoot($createUploadNode({ relationTo: 'media', value: media, fields: {} }))
          })
        }}
      />
    </>
  )
}
