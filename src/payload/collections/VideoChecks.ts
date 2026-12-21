import type { CollectionConfig } from 'payload'

// Служебное состояние планировщика. В админку попадают только результаты по опубликованным урокам.
export const VideoChecks: CollectionConfig = {
  slug: 'video-checks',
  admin: { hidden: true },
  lockDocuments: false,
  access: { create: () => false, read: () => false, update: () => false, delete: () => false },
  fields: [
    { name: 'source', type: 'text', required: true, unique: true },
    { name: 'dueAt', type: 'date', required: true, index: true },
    { name: 'checkedAt', type: 'date' },
    { name: 'result', type: 'text' },
    { name: 'failures', type: 'number', required: true, defaultValue: 0 },
    { name: 'claim', type: 'text' },
  ],
}
