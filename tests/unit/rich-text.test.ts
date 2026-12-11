import { ListItemNode, ListNode } from '@lexical/list'
import { HorizontalRuleNode } from '@lexical/react/LexicalHorizontalRuleNode'
import { HeadingNode, QuoteNode } from '@lexical/rich-text'
import { createEditor } from 'lexical'
import { describe, expect, it, vi } from 'vitest'

import { normalizeRichTextForSave, richTextForEditor } from '@/admin/services/rich-text'
import { richTextToHtml } from '@/content-api/serialize'

// The decorator components pull in server actions; the JSON round-trip never renders them.
vi.mock('@/components/editor/components/upload-block', () => ({ UploadBlock: () => null }))
vi.mock('@/components/editor/components/code-block', () => ({ CodeBlock: () => null }))

const text = (value: string, format = 0) => ({
  type: 'text',
  version: 1,
  text: value,
  format,
  detail: 0,
  mode: 'normal',
  style: '',
})

const paragraph = (...children: unknown[]) => ({
  type: 'paragraph',
  version: 1,
  children,
  direction: 'ltr',
  format: '',
  indent: 0,
  textFormat: 0,
  textStyle: '',
})

/** Lexical JSON as Payload's own editor stores it, covering every node type the content editor allows. */
const payloadDocument = {
  root: {
    type: 'root',
    version: 1,
    direction: 'ltr',
    format: '',
    indent: 0,
    children: [
      {
        type: 'heading',
        tag: 'h2',
        version: 1,
        children: [text('Heading')],
        direction: 'ltr',
        format: '',
        indent: 0,
      },
      paragraph(
        text('Bold', 1),
        {
          type: 'link',
          version: 3,
          id: '65f0c0ffee0000000000abcd',
          fields: { linkType: 'custom', url: 'https://example.com', newTab: true },
          children: [text('external')],
          direction: 'ltr',
          format: '',
          indent: 0,
        },
        {
          type: 'link',
          version: 3,
          id: '65f0c0ffee0000000000abce',
          fields: { linkType: 'internal', newTab: false, doc: { relationTo: 'posts', value: 12 } },
          children: [text('internal')],
          direction: 'ltr',
          format: '',
          indent: 0,
        },
      ),
      {
        type: 'list',
        listType: 'check',
        start: 1,
        tag: 'ul',
        version: 1,
        children: [
          {
            type: 'listitem',
            value: 1,
            checked: true,
            version: 1,
            children: [text('done')],
            direction: 'ltr',
            format: '',
            indent: 0,
          },
        ],
        direction: 'ltr',
        format: '',
        indent: 0,
      },
      { type: 'quote', version: 1, children: [text('Quote')], direction: 'ltr', format: '', indent: 0 },
      { type: 'horizontalrule', version: 1 },
      {
        type: 'upload',
        version: 3,
        format: '',
        id: '65f0c0ffee0000000000abcf',
        relationTo: 'media',
        value: 7,
        fields: { caption: 'A caption' },
      },
      {
        type: 'block',
        version: 2,
        format: '',
        fields: { id: '65f0c0ffee0000000000abd0', blockName: '', blockType: 'Code', language: 'typescript', code: 'const a = 1 < 2' },
      },
    ],
  },
}

async function roundTrip(json: unknown) {
  const { CodeBlockNode } = await import('@/components/editor/nodes/code-block-node')
  const { AutoLinkNode, LinkNode } = await import('@/components/editor/nodes/link-node')
  const { UploadNode } = await import('@/components/editor/nodes/upload-node')
  const editor = createEditor({
    namespace: 'test',
    nodes: [HeadingNode, QuoteNode, ListNode, ListItemNode, LinkNode, AutoLinkNode, HorizontalRuleNode, UploadNode, CodeBlockNode],
    onError: (error) => {
      throw error
    },
  })
  return editor.parseEditorState(JSON.stringify(json)).toJSON()
}

describe('custom editor nodes', () => {
  it('read and write the Lexical JSON Payload stores', async () => {
    const out = (await roundTrip(payloadDocument)) as unknown as typeof payloadDocument
    const [heading, para, list, quote, hr, upload, block] = out.root.children as Record<string, unknown>[]

    expect(heading).toMatchObject({ type: 'heading', tag: 'h2' })
    const [, external, internal] = (para as { children: Record<string, unknown>[] }).children
    expect(external).toMatchObject({
      type: 'link',
      version: 3,
      id: '65f0c0ffee0000000000abcd',
      fields: { linkType: 'custom', url: 'https://example.com', newTab: true },
    })
    expect(internal).toMatchObject({
      type: 'link',
      fields: { linkType: 'internal', newTab: false, doc: { relationTo: 'posts', value: 12 } },
    })
    expect((internal as { fields: object }).fields).not.toHaveProperty('url')
    expect(list).toMatchObject({ type: 'list', listType: 'check' })
    expect(quote).toMatchObject({ type: 'quote' })
    expect(hr).toMatchObject({ type: 'horizontalrule', version: 1 })
    expect(upload).toEqual({
      type: 'upload',
      version: 3,
      format: '',
      id: '65f0c0ffee0000000000abcf',
      relationTo: 'media',
      value: 7,
      fields: { caption: 'A caption' },
    })
    expect(block).toEqual(payloadDocument.root.children[6])
  })

  it('give new links, images and code blocks ids', async () => {
    const out = (await roundTrip({
      root: {
        ...payloadDocument.root,
        children: [{ type: 'block', version: 2, format: '', fields: { blockType: 'Code', code: 'x' } }],
      },
    })) as unknown as { root: { children: { fields: { id: string; language: string; blockName: string } }[] } }
    const fields = out.root.children[0]!.fields
    expect(fields.id).toMatch(/^[0-9a-f]{24}$/)
    expect(fields).toMatchObject({ language: 'plaintext', blockName: '' })
  })
})

describe('rich text relation handling', () => {
  const populated = {
    root: {
      type: 'root',
      children: [
        { type: 'upload', value: { id: 7, url: 'https://cms.example/api/media/file/a.jpg', alt: 'A' }, relationTo: 'media' },
        paragraph({
          type: 'link',
          fields: {
            linkType: 'internal',
            url: 'stale',
            doc: { relationTo: 'posts', value: { id: 12, title: 'Post', slug: 'post', content: { root: {} } } },
          },
          children: [text('x')],
        }),
      ],
    },
  }

  it('slims populated relations for the browser editor', () => {
    const slim = richTextForEditor(populated) as typeof populated
    const [upload, para] = slim.root.children as Record<string, unknown>[]
    expect(upload!.value).toBe(7)
    const link = (para as { children: { fields: { doc: unknown } }[] }).children[0]!
    expect(link.fields.doc).toEqual({ relationTo: 'posts', value: { id: 12, title: 'Post', slug: 'post' } })
  })

  it('stores relations as ids', () => {
    const saved = normalizeRichTextForSave(populated) as typeof populated
    const [upload, para] = saved.root.children as Record<string, unknown>[]
    expect(upload).toMatchObject({ value: 7, relationTo: 'media', fields: {} })
    const link = (para as { children: { fields: Record<string, unknown> }[] }).children[0]!
    expect(link.fields).toEqual({ linkType: 'internal', doc: { relationTo: 'posts', value: 12 } })
  })
})

describe('richTextToHtml', () => {
  it('renders Payload code blocks (block slug "Code") escaped', () => {
    const html = richTextToHtml({ root: { ...payloadDocument.root, children: [payloadDocument.root.children[6]] } })
    expect(html).toBe('<pre><code class="language-typescript">const a = 1 &lt; 2</code></pre>')
  })
})
