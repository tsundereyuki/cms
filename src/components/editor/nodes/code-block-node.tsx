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

import { CodeBlock } from '../components/code-block'
import { CODE_LANGUAGES } from '../code-languages'
import { newNodeId } from './ids'

export { CODE_LANGUAGES }

/**
 * Payload BlocksFeature node holding the premade `Code` block
 * (type "block", version 2, fields.blockType "Code").
 */
export interface CodeBlockFields {
  id: string
  blockName: string
  blockType: 'Code'
  language: string
  code: string
}

export type SerializedCodeBlockNode = Spread<
  { fields: CodeBlockFields; type: 'block'; version: 2 },
  SerializedDecoratorBlockNode
>

export class CodeBlockNode extends DecoratorBlockNode {
  __fields: CodeBlockFields

  static getType(): string {
    return 'block'
  }

  static clone(node: CodeBlockNode): CodeBlockNode {
    return new CodeBlockNode(node.__fields, node.__format, node.__key)
  }

  constructor(fields: CodeBlockFields, format?: ElementFormatType, key?: NodeKey) {
    super(format, key)
    this.__fields = fields
  }

  static importJSON(serialized: SerializedCodeBlockNode): CodeBlockNode {
    const fields = serialized.fields ?? ({} as Partial<CodeBlockFields>)
    return $createCodeBlockNode({
      id: fields.id || newNodeId(),
      blockName: fields.blockName ?? '',
      blockType: 'Code',
      language: fields.language || 'plaintext',
      code: fields.code ?? '',
    }).updateFromJSON(serialized)
  }

  updateFromJSON(serialized: LexicalUpdateJSON<SerializedCodeBlockNode>): this {
    return super.updateFromJSON(serialized)
  }

  exportJSON(): SerializedCodeBlockNode {
    return { ...super.exportJSON(), type: 'block', fields: this.getFields(), version: 2 }
  }

  getFields(): CodeBlockFields {
    return this.getLatest().__fields
  }

  setFields(fields: CodeBlockFields): this {
    const writable = this.getWritable()
    writable.__fields = fields
    return writable
  }

  getTextContent(): string {
    return `\n${this.__fields.code}\n`
  }

  decorate(): JSX.Element {
    return <CodeBlock nodeKey={this.getKey()} fields={this.__fields} />
  }
}

export function $createCodeBlockNode(fields: Partial<CodeBlockFields> = {}): CodeBlockNode {
  return $applyNodeReplacement(
    new CodeBlockNode({
      id: fields.id ?? newNodeId(),
      blockName: fields.blockName ?? '',
      blockType: 'Code',
      language: fields.language ?? 'typescript',
      code: fields.code ?? '',
    }),
  )
}

export function $isCodeBlockNode(node: LexicalNode | null | undefined): node is CodeBlockNode {
  return node instanceof CodeBlockNode
}
