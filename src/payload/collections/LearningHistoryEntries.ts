import type { CollectionConfig } from 'payload'

export const LearningHistoryEntries: CollectionConfig = {
  slug: 'learning-history-entries',
  lockDocuments: false,
  admin: { hidden: true },
  access: { create: () => false, read: () => false, update: () => false, delete: () => false },
  indexes: [{ fields: ['user', 'at'] }, { fields: ['kind', 'at'] }],
  fields: [
    { name: 'user', type: 'relationship', relationTo: 'users', required: true },
    { name: 'key', type: 'text', required: true, unique: true },
    { name: 'kind', type: 'text', required: true },
    { name: 'at', type: 'date', required: true },
    { name: 'courseId', type: 'number' },
    { name: 'lessonId', type: 'number' },
    { name: 'targetId', type: 'number' },
    { name: 'path', type: 'text' },
    { name: 'details', type: 'json' },
  ],
}
