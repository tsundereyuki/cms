import type { CollectionConfig } from 'payload'

import { isAdmin } from '@/access'
import { uniqueSlugField } from '@/fields/slug'
import { gitBackupAfterChange, gitBackupAfterDelete } from '@/lib/git-backup-hooks'

const adminOnly = {
  read: isAdmin,
  create: isAdmin,
  update: isAdmin,
  delete: isAdmin,
}

export const Categories: CollectionConfig = {
  slug: 'categories',
  labels: { singular: 'Category', plural: 'Categories' },
  access: adminOnly,
  hooks: { afterChange: [gitBackupAfterChange], afterDelete: [gitBackupAfterDelete] },
  admin: {
    useAsTitle: 'name',
    group: 'Taxonomy',
    defaultColumns: ['name', 'slug', 'updatedAt'],
  },
  defaultSort: 'name',
  fields: [
    { name: 'name', type: 'text', required: true, maxLength: 100 },
    uniqueSlugField('name'),
    { name: 'description', type: 'textarea', maxLength: 1000 },
    {
      name: 'posts',
      type: 'join',
      collection: 'posts',
      on: 'categories',
      admin: { defaultColumns: ['title', '_status', 'publishedAt'] },
    },
  ],
}

export const Tags: CollectionConfig = {
  slug: 'tags',
  labels: { singular: 'Tag', plural: 'Tags' },
  access: adminOnly,
  hooks: { afterChange: [gitBackupAfterChange], afterDelete: [gitBackupAfterDelete] },
  admin: {
    useAsTitle: 'name',
    group: 'Taxonomy',
    defaultColumns: ['name', 'slug', 'updatedAt'],
  },
  defaultSort: 'name',
  fields: [
    { name: 'name', type: 'text', required: true, maxLength: 60 },
    uniqueSlugField('name'),
    {
      name: 'posts',
      type: 'join',
      collection: 'posts',
      on: 'tags',
      admin: { defaultColumns: ['title', '_status', 'publishedAt'] },
    },
  ],
}

/** Public author profiles. Kept separate from admin `users` so no account data is ever exposed. */
export const Authors: CollectionConfig = {
  slug: 'authors',
  labels: { singular: 'Author', plural: 'Authors' },
  access: adminOnly,
  hooks: { afterChange: [gitBackupAfterChange], afterDelete: [gitBackupAfterDelete] },
  admin: {
    useAsTitle: 'name',
    group: 'Taxonomy',
    defaultColumns: ['name', 'slug', 'updatedAt'],
  },
  fields: [
    { name: 'name', type: 'text', required: true, maxLength: 100 },
    uniqueSlugField('name'),
    { name: 'bio', type: 'textarea', maxLength: 2000 },
    { name: 'avatar', type: 'upload', relationTo: 'media' },
    { name: 'website', type: 'text' },
  ],
}
