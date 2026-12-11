import { DecoratorBlockNode, type SerializedDecoratorBlockNode } from '@lexical/react/LexicalDecoratorBlockNode'
import {
  $applyNodeReplacement,
  type ElementFormatType,
  type LexicalNode,
  type LexicalUpdateJSON,
  type NodeKey,
  type Spread,
} from 'lexical'
import type { JSX } from 'react'

import type { MediaSummary } from '@/admin/services/media'

import { UploadBlock } from '../components/upload-block'
import { newNodeId } from './ids'

/** Payload-compatible image node (type "upload", version 3, relationTo "media"). */
export type UploadData = {
  id: string
  relationTo: 'media'
  /** Media ID when stored; the media summary while editing. */
  value: number | MediaSummary
  fields: { caption?: string | null }
}

export type SerializedUploadNode = Spread<UploadData & { type: 'upload'; version: 3 }, SerializedDecoratorBlockNode>

export class UploadNode extends DecoratorBlockNode {
  __data: UploadData

  static getType(): string {
    return 'upload'
  }

  static clone(node: UploadNode): UploadNode {
    return new UploadNode(node.__data, node.__format, node.__key)
  }

  constructor(data: UploadData, format?: ElementFormatType, key?: NodeKey) {
    super(format, key)
    this.__data = data
  }

  static importJSON(serialized: SerializedUploadNode): UploadNode {
    return $createUploadNode({
      id: serialized.id || newNodeId(),
      relationTo: 'media',
      value: serialized.value,
      fields: serialized.fields ?? {},
    }).updateFromJSON(serialized)
  }

  updateFromJSON(serialized: LexicalUpdateJSON<SerializedUploadNode>): this {
    return super.updateFromJSON(serialized)
  }

  exportJSON(): SerializedUploadNode {
    return { ...super.exportJSON(), ...this.getData(), type: 'upload', version: 3 }
  }

  getData(): UploadData {
    return this.getLatest().__data
  }

  setData(data: UploadData): this {
    const writable = this.getWritable()
    writable.__data = data
    return writable
  }

  getTextContent(): string {
    return '\n'
  }

  decorate(): JSX.Element {
    return <UploadBlock nodeKey={this.getKey()} data={this.__data} />
  }
}

export function $createUploadNode(data: Omit<UploadData, 'id'> & { id?: string }): UploadNode {
  return $applyNodeReplacement(new UploadNode({ ...data, id: data.id ?? newNodeId() }))
}

export function $isUploadNode(node: LexicalNode | null | undefined): node is UploadNode {
  return node instanceof UploadNode
}
