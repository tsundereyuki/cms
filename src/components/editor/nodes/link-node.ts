import {
  $applyNodeReplacement,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  ElementNode,
  type BaseSelection,
  type DOMConversionMap,
  type DOMConversionOutput,
  type EditorConfig,
  type LexicalNode,
  type LexicalUpdateJSON,
  type NodeKey,
  type RangeSelection,
  type SerializedElementNode,
  type Spread,
} from 'lexical'

import { newNodeId } from './ids'

/**
 * Payload-compatible link node. Serializes exactly like
 * `@payloadcms/richtext-lexical`'s LinkNode (type "link", version 3, `fields`),
 * so content round-trips with the Content API serializer.
 */

export interface InternalDoc {
  relationTo: 'posts' | 'pages'
  /** ID when stored; the populated document while editing. */
  value: number | { id: number; title?: string; slug?: string }
}

export interface LinkFields {
  linkType: 'custom' | 'internal'
  url?: string
  newTab: boolean
  doc?: InternalDoc | null
}

export type SerializedLinkNode = Spread<{ fields: LinkFields; id?: string }, SerializedElementNode>

const SAFE_PROTOCOLS = ['http:', 'https:', 'mailto:', 'tel:']

/** Only safe link targets: http(s), mailto, tel, /paths and #anchors. */
export function isSafeLinkUrl(url: string): boolean {
  if (url.startsWith('/') || url.startsWith('#')) return !url.startsWith('//')
  try {
    return SAFE_PROTOCOLS.includes(new URL(url).protocol)
  } catch {
    return false
  }
}

export function linkHref(fields: LinkFields): string {
  if (fields.linkType === 'internal' && fields.doc) {
    const v = fields.doc.value
    const slug = typeof v === 'object' ? v.slug : undefined
    if (!slug) return '#'
    return fields.doc.relationTo === 'posts' ? `/posts/${slug}` : `/${slug}`
  }
  return fields.url && isSafeLinkUrl(fields.url) ? fields.url : '#'
}

function $convertAnchor(domNode: Node): DOMConversionOutput {
  const href = (domNode as HTMLAnchorElement).getAttribute('href') ?? ''
  if (!href || !isSafeLinkUrl(href)) return { node: null }
  return {
    node: $createLinkNode({
      linkType: 'custom',
      url: href,
      newTab: (domNode as HTMLAnchorElement).target === '_blank',
    }),
  }
}

export class LinkNode extends ElementNode {
  __fields: LinkFields
  __id: string

  static getType(): string {
    return 'link'
  }

  static clone(node: LinkNode): LinkNode {
    return new LinkNode(node.__fields, node.__id, node.__key)
  }

  constructor(fields: LinkFields = { linkType: 'custom', url: '', newTab: false }, id?: string, key?: NodeKey) {
    super(key)
    this.__fields = fields
    this.__id = id ?? newNodeId()
  }

  static importDOM(): DOMConversionMap | null {
    return { a: () => ({ conversion: $convertAnchor, priority: 1 }) }
  }

  static importJSON(serialized: SerializedLinkNode): LinkNode {
    return $createLinkNode(serialized.fields, serialized.id).updateFromJSON(serialized)
  }

  updateFromJSON(serialized: LexicalUpdateJSON<SerializedLinkNode>): this {
    return super.updateFromJSON(serialized)
  }

  exportJSON(): SerializedLinkNode {
    const fields: LinkFields = { ...this.getFields() }
    if (fields.linkType === 'internal') delete fields.url
    else delete fields.doc
    return { ...super.exportJSON(), type: this.getType(), fields, id: this.getID(), version: 3 }
  }

  createDOM(config: EditorConfig): HTMLAnchorElement {
    const a = document.createElement('a')
    this.applyAttributes(a)
    const cls = config.theme.link
    if (typeof cls === 'string') a.className = cls
    return a
  }

  updateDOM(prev: LinkNode, dom: HTMLAnchorElement): boolean {
    if (prev.__fields !== this.__fields) this.applyAttributes(dom)
    return false
  }

  private applyAttributes(a: HTMLAnchorElement) {
    const fields = this.__fields
    a.href = linkHref(fields)
    a.title = fields.linkType === 'internal' ? 'Internal link' : (fields.url ?? '')
    if (fields.newTab) {
      a.target = '_blank'
      a.rel = 'noopener noreferrer'
    } else {
      a.removeAttribute('target')
      a.removeAttribute('rel')
    }
  }

  getFields(): LinkFields {
    return this.getLatest().__fields
  }

  setFields(fields: LinkFields): this {
    const writable = this.getWritable()
    writable.__fields = fields
    return writable
  }

  getID(): string {
    return this.getLatest().__id
  }

  isInline(): true {
    return true
  }

  canInsertTextBefore(): false {
    return false
  }

  canInsertTextAfter(): false {
    return false
  }

  canBeEmpty(): false {
    return false
  }

  extractWithChild(_child: LexicalNode, selection: BaseSelection): boolean {
    if (!$isRangeSelection(selection)) return false
    const anchor = selection.anchor.getNode()
    const focus = selection.focus.getNode()
    return this.isParentOf(anchor) && this.isParentOf(focus) && selection.getTextContent().length > 0
  }
}

/** Payload's autolink (created by its old admin when typing URLs); read and kept as-is. */
export class AutoLinkNode extends LinkNode {
  static getType(): string {
    return 'autolink'
  }

  static clone(node: AutoLinkNode): AutoLinkNode {
    return new AutoLinkNode(node.__fields, node.__id, node.__key)
  }

  static importJSON(serialized: SerializedLinkNode): AutoLinkNode {
    return new AutoLinkNode(serialized.fields, serialized.id).updateFromJSON(serialized)
  }

  static importDOM(): null {
    return null
  }

  exportJSON(): SerializedLinkNode {
    return { ...super.exportJSON(), type: 'autolink', version: 2 }
  }
}

export function $createLinkNode(fields: LinkFields, id?: string): LinkNode {
  return $applyNodeReplacement(new LinkNode(fields, id))
}

export function $isLinkNode(node: LexicalNode | null | undefined): node is LinkNode {
  return node instanceof LinkNode
}

function $findLinkAncestor(node: LexicalNode): LinkNode | null {
  let current: LexicalNode | null = node
  while (current) {
    if ($isLinkNode(current)) return current
    current = current.getParent()
  }
  return null
}

/** The link the selection is inside, if any. */
export function $getSelectedLink(selection: RangeSelection): LinkNode | null {
  const anchor = $findLinkAncestor(selection.anchor.getNode())
  const focus = $findLinkAncestor(selection.focus.getNode())
  return anchor && focus && anchor.is(focus) ? anchor : null
}

/**
 * Wrap the selection in a link, update the link it is in, or (with `null`)
 * remove links from it. Ported from @lexical/link's $toggleLink.
 */
export function $toggleLink(fields: LinkFields | null): void {
  const selection = $getSelection()
  if (!$isRangeSelection(selection)) return
  const nodes = selection.extract()

  if (fields === null) {
    for (const node of nodes) {
      const parent = node.getParent()
      if ($isLinkNode(parent)) {
        for (const child of parent.getChildren()) parent.insertBefore(child)
        parent.remove()
      }
    }
    return
  }

  if (nodes.length === 1) {
    const link = $findLinkAncestor(nodes[0])
    if (link) {
      link.setFields(fields)
      return
    }
  }

  let prevParent: ElementNode | null = null
  let linkNode: LinkNode | null = null
  for (const node of nodes) {
    const parent = node.getParent()
    if (parent === linkNode || parent === null || ($isElementNode(node) && !node.isInline())) continue
    if ($isLinkNode(parent)) {
      linkNode = parent
      parent.setFields(fields)
      continue
    }
    if (!parent.is(prevParent)) {
      prevParent = parent
      linkNode = $createLinkNode(fields)
      node.insertBefore(linkNode)
    }
    if ($isLinkNode(node)) {
      if (node.is(linkNode)) continue
      if (linkNode) for (const child of node.getChildren()) linkNode.append(child)
      node.remove()
      continue
    }
    linkNode?.append(node)
  }
}
