import {
  BlocksFeature,
  CodeBlock,
  FixedToolbarFeature,
  HeadingFeature,
  HorizontalRuleFeature,
  lexicalEditor,
  LinkFeature,
  UploadFeature,
} from '@payloadcms/richtext-lexical'

const SAFE_LINK_PROTOCOLS = ['http:', 'https:', 'mailto:', 'tel:']

/**
 * Rich-text editor for posts and pages: paragraphs, headings (h2–h4), bold/italic/
 * underline/strike/inline code, links, ordered/unordered/check lists, block
 * quotes, horizontal rules, images (from the media library) and code blocks.
 */
export const contentEditor = lexicalEditor({
  features: ({ defaultFeatures }) => [
    ...defaultFeatures.filter(
      (feature) => !['heading', 'link', 'upload', 'relationship'].includes(feature.key),
    ),
    HeadingFeature({ enabledHeadingSizes: ['h2', 'h3', 'h4'] }),
    LinkFeature({
      enabledCollections: ['posts', 'pages'],
      // Reject javascript:, data: and other dangerous URL schemes at save time.
      fields: ({ defaultFields }) => {
        const urlField = defaultFields.find((field) => 'name' in field && field.name === 'url')
        if (urlField && urlField.type === 'text') {
          urlField.validate = (value: unknown, args: { siblingData?: unknown }) => {
            if ((args?.siblingData as { linkType?: string } | undefined)?.linkType === 'internal') return true
            if (typeof value !== 'string' || value.length === 0) return 'URL is required'
            if (value.startsWith('/') || value.startsWith('#')) return true
            try {
              return SAFE_LINK_PROTOCOLS.includes(new URL(value).protocol)
                ? true
                : 'Only http(s), mailto and tel links are allowed'
            } catch {
              return 'Enter an absolute URL, a /path or an #anchor'
            }
          }
        }
        return defaultFields
      },
    }),
    UploadFeature({
      collections: {
        media: {
          fields: [{ name: 'caption', type: 'text' }],
        },
      },
    }),
    BlocksFeature({ blocks: [CodeBlock()] }),
    HorizontalRuleFeature(),
    FixedToolbarFeature(),
  ],
})
