import type { CollectionConfig } from 'payload'

import { isAdmin } from '@/payload/access/isAdmin'
import { learningStateRead } from '@/payload/access/learningStateRead'

export const LESSON_FEEDBACK_MAX = 1000

export const LessonFeedback: CollectionConfig = {
  slug: 'lesson-feedback',
  labels: { singular: 'Отзыв об уроке', plural: 'Отзывы об уроках' },
  admin: {
    group: 'Аналитика',
    defaultColumns: ['lesson', 'user', 'helpful', 'comment', 'updatedAt'],
    description: 'Последняя оценка каждого ученика. Ученик может изменить оценку и комментарий на странице урока.',
  },
  lockDocuments: false,
  access: {
    // Только маршрут оценки проверяет доступ к уроку и сохраняет ответ от имени ученика.
    create: () => false,
    read: learningStateRead(),
    update: () => false,
    delete: isAdmin,
  },
  indexes: [{ fields: ['user', 'lesson'], unique: true }],
  fields: [
    { name: 'user', label: 'Ученик', type: 'relationship', relationTo: 'users', required: true, index: true },
    { name: 'lesson', label: 'Урок', type: 'relationship', relationTo: 'lessons', required: true, index: true },
    {
      name: 'helpful',
      label: 'Урок был полезен?',
      type: 'select',
      required: true,
      options: [{ label: 'Да', value: 'yes' }, { label: 'Нет', value: 'no' }],
    },
    { name: 'comment', label: 'Комментарий', type: 'textarea', maxLength: LESSON_FEEDBACK_MAX },
  ],
}
