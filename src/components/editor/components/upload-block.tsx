'use client'

import { useLexicalEditable } from '@lexical/react/useLexicalEditable'
import type { LexicalNode, NodeKey } from 'lexical'
import { ImageIcon, RefreshCwIcon, Trash2Icon } from 'lucide-react'
import { useState } from 'react'

import { MediaPickerDialog } from '@/components/admin/media-picker-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

// Type-only: the node module imports this component, so a value import would be circular.
import type { UploadData, UploadNode } from '../nodes/upload-node'
import { BlockFrame, useNodeUpdater } from './block-frame'
import { useEditorMedia } from './editor-media-context'

const isUploadNode = (node: LexicalNode | null): node is UploadNode => node?.getType() === 'upload'

export function UploadBlock({ nodeKey, data }: { nodeKey: NodeKey; data: UploadData }) {
  const editable = useLexicalEditable()
  const update = useNodeUpdater(nodeKey, isUploadNode)
  const [pickerOpen, setPickerOpen] = useState(false)
  const media = useEditorMedia(data.value)

  return (
    <BlockFrame nodeKey={nodeKey} className="group/upload overflow-hidden bg-muted/30">
      <div className="relative">
        {media?.url ? (
          // eslint-disable-next-line @next/next/no-img-element -- same-origin Payload file route
          <img
            src={media.url}
            alt={media.alt}
            className="mx-auto max-h-[480px] w-auto object-contain"
            width={media.width ?? undefined}
            height={media.height ?? undefined}
          />
        ) : (
          <div className="flex aspect-video items-center justify-center text-muted-foreground">
            <div className="flex flex-col items-center gap-1 text-sm">
              <ImageIcon />
              {media === undefined ? 'Loading image…' : 'Image not found'}
            </div>
          </div>
        )}
        {editable && (
          <div className="absolute top-2 right-2 flex gap-1 opacity-0 transition-opacity group-hover/upload:opacity-100 focus-within:opacity-100">
            <Tooltip>
              <TooltipTrigger
                render={<Button size="icon-sm" variant="secondary" onClick={() => setPickerOpen(true)} />}
              >
                <RefreshCwIcon />
                <span className="sr-only">Replace image</span>
              </TooltipTrigger>
              <TooltipContent>Replace image</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button size="icon-sm" variant="secondary" onClick={() => update((node) => node.remove())} />
                }
              >
                <Trash2Icon />
                <span className="sr-only">Remove image</span>
              </TooltipTrigger>
              <TooltipContent>Remove image</TooltipContent>
            </Tooltip>
          </div>
        )}
      </div>
      <div className="border-t bg-background p-2">
        {editable ? (
          <Input
            className="border-none bg-transparent text-center text-sm text-muted-foreground shadow-none focus-visible:ring-0 dark:bg-transparent"
            placeholder={media?.caption ? `Caption (default: ${media.caption})` : 'Add a caption (optional)'}
            defaultValue={data.fields.caption ?? ''}
            aria-label="Image caption"
            onChange={(event) => {
              const caption = event.target.value
              update((node) => node.setData({ ...node.getData(), fields: { ...node.getData().fields, caption } }))
            }}
          />
        ) : (
          data.fields.caption && <p className="text-center text-sm text-muted-foreground">{data.fields.caption}</p>
        )}
      </div>
      <MediaPickerDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        title="Replace image"
        onSelect={(next) => update((node) => node.setData({ ...node.getData(), value: next }))}
      />
    </BlockFrame>
  )
}
