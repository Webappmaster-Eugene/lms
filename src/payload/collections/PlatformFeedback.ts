import { APIError, type CollectionConfig } from 'payload'
import { isAdmin } from '@/payload/access/isAdmin'
import { getAuthoritativeLearningPolicy } from '@/server/learning-access-policy'

export const PlatformFeedback: CollectionConfig = {
  slug: 'platform-feedback',
  labels: { singular: 'Отзыв о платформе', plural: 'Отзывы о платформе' },
  admin: {
    group: 'Аналитика',
    defaultColumns: ['user', 'satisfaction', 'ease', 'recommendation', 'createdAt'],
    description: 'Один ответ на ученика. Удовлетворённость и удобство от 1 до 5, готовность рекомендовать от 0 до 10.',
  },
  lockDocuments: false,
  access: {
    create: async ({ req }) => Boolean(req.user && (await getAuthoritativeLearningPolicy(req.payload, req.user.id, req)).role === 'student'),
    read: isAdmin,
    update: () => false,
    delete: isAdmin,
  },
  hooks: {
    beforeValidate: [({ data, req }) => {
      if (!req.user || !data || data.user !== req.user.id) throw new APIError('Проверьте, под каким аккаунтом вы вошли.', 403)
      const { satisfaction, ease, recommendation, obstacles, suggestions } = data
      if (![satisfaction, ease, recommendation].every(Number.isInteger)) throw new APIError('Выберите целые оценки.', 400)
      for (const text of [obstacles, suggestions]) {
        if (text != null && typeof text !== 'string') throw new APIError('Проверьте текст отзыва.', 400)
      }
      return { user: req.user.id, satisfaction, ease, recommendation, obstacles: obstacles?.trim(), suggestions: suggestions?.trim() }
    }],
  },
  fields: [
    { name: 'user', label: 'Ученик', type: 'relationship', relationTo: 'users', required: true, unique: true },
    { name: 'satisfaction', label: 'Удовлетворённость', type: 'number', required: true, min: 1, max: 5 },
    { name: 'ease', label: 'Удобство уроков', type: 'number', required: true, min: 1, max: 5 },
    { name: 'recommendation', label: 'Готовность рекомендовать', type: 'number', required: true, min: 0, max: 10 },
    { name: 'obstacles', label: 'Что мешает заниматься чаще', type: 'textarea', maxLength: 1000 },
    { name: 'suggestions', label: 'Чего не хватает', type: 'textarea', maxLength: 1000 },
  ],
}
