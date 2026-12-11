import { slugField, type RowField, type TextField } from 'payload'

import { slugify, validateSlug } from '@/lib/slug'

/**
 * Payload's slug field (auto-generated from `useAsSlug`, manually editable via the
 * lock toggle, unique-indexed) configured with a Unicode-aware slugify, plus
 * server-side normalization and validation of manually entered values.
 */
export function uniqueSlugField(useAsSlug = 'title'): RowField {
  return slugField({
    useAsSlug,
    slugify: ({ valueToSlugify }) => slugify(valueToSlugify),
    overrides: (row) => {
      const slug = row.fields.find((f) => 'name' in f && f.name === 'slug') as TextField | undefined
      if (slug) {
        slug.validate = (value: unknown) => validateSlug(value)
        slug.hooks = {
          ...slug.hooks,
          beforeValidate: [
            ...(slug.hooks?.beforeValidate ?? []),
            ({ value }) => (typeof value === 'string' && value.length > 0 ? slugify(value) : value),
          ],
        }
        slug.admin = {
          ...slug.admin,
          description: `Generated from the ${useAsSlug}. Unlock to edit manually; changing a published slug breaks existing links.`,
        }
      }
      return row
    },
  })
}
