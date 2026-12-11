import type { Field } from 'payload'

/** SEO metadata group shared by all publishable content types. */
export const seoField: Field = {
  name: 'seo',
  label: 'SEO',
  type: 'group',
  admin: {
    description: 'Overrides used for search engines and social cards. Leave empty to fall back to the title, excerpt and featured image.',
  },
  fields: [
    {
      name: 'title',
      label: 'SEO title',
      type: 'text',
      maxLength: 120,
      admin: { description: 'Recommended: 50–60 characters.' },
    },
    {
      name: 'description',
      label: 'SEO description',
      type: 'textarea',
      maxLength: 320,
      admin: { description: 'Recommended: 120–160 characters.' },
    },
    {
      name: 'image',
      label: 'SEO / social image',
      type: 'upload',
      relationTo: 'media',
    },
    {
      name: 'canonicalUrl',
      label: 'Canonical URL',
      type: 'text',
      validate: (value: unknown) => {
        if (value === null || value === undefined || value === '') return true
        if (typeof value !== 'string') return 'Must be a URL'
        try {
          const url = new URL(value)
          return url.protocol === 'https:' || url.protocol === 'http:' ? true : 'Must be an http(s) URL'
        } catch {
          return 'Must be an absolute URL, e.g. https://example.com/post'
        }
      },
    },
  ],
}
