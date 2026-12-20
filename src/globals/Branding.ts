import type { GlobalConfig } from 'payload'

import { isAdmin } from '@/access'
import { gitBackupAfterGlobalChange } from '@/lib/git-backup-hooks'

export const BRANDING_DEFAULTS = {
  name: 'Personal CMS',
  tagline: 'Content studio',
} as const

/** Admin UI branding: the sidebar lockup (icon, name, tagline) and the favicon. */
export const Branding: GlobalConfig = {
  slug: 'branding',
  label: 'Branding',
  access: {
    read: isAdmin,
    update: isAdmin,
  },
  hooks: { afterChange: [gitBackupAfterGlobalChange] },
  fields: [
    {
      name: 'name',
      type: 'text',
      required: true,
      defaultValue: BRANDING_DEFAULTS.name,
      maxLength: 40,
    },
    { name: 'tagline', type: 'text', defaultValue: BRANDING_DEFAULTS.tagline, maxLength: 60 },
    {
      name: 'icon',
      type: 'upload',
      relationTo: 'media',
      admin: { description: 'Shown in the sidebar. Leave empty for the default mark.' },
    },
    {
      name: 'favicon',
      type: 'upload',
      relationTo: 'media',
      admin: {
        description: 'Browser tab icon. Square PNG works best. Leave empty for the default.',
      },
    },
  ],
}
