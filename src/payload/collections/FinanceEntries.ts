import type { CollectionConfig } from 'payload'
import { moscowDay } from '@/lib/learning-analytics'
import { entryLabels, toKopecks, validDay } from '@/lib/reports/entries'
import { isAdmin } from '@/payload/access/isAdmin'

export const FinanceEntries: CollectionConfig = {
  slug: 'finance-entries',
  labels: { singular: 'Ручная операция', plural: 'Доходы и расходы' },
  lockDocuments: false,
  admin: {
    group: 'Аналитика',
    useAsTitle: 'title',
    defaultColumns: ['day', 'title', 'category', 'amountRubles', 'voided'],
    description: 'Вносите только операции вне LMS. Оплаты за буткемпы и менторство, возвраты за буткемпы и известные комиссии Робокассы уже попадают в отчёт.',
  },
  defaultSort: '-day',
  access: { read: isAdmin, create: isAdmin, update: isAdmin, delete: () => false },
  fields: [
    { name: 'title', type: 'text', label: 'Назначение', required: true, maxLength: 120,
      admin: { description: 'Например, «Аренда сервера за март». Не указывайте платёжные реквизиты.' } },
    { name: 'category', type: 'select', label: 'Статья', required: true,
      options: Object.entries(entryLabels).map(([value, label]) => ({ value, label })) },
    { name: 'amountRubles', type: 'number', label: 'Сумма в рублях', required: true, min: 0.01, max: 999999999.99,
      admin: { step: 0.01, description: 'Положительное число, до двух знаков после запятой. Знак определяет статья.' },
      validate: (value: unknown) => typeof value === 'number' && value > 0 && value <= 999999999.99 && toKopecks(value) !== null || 'Укажите сумму от 0,01 до 999 999 999,99 ₽ с точностью до копейки' },
    { name: 'day', type: 'text', label: 'Дата операции по Москве', required: true, index: true,
      defaultValue: () => moscowDay(), admin: { description: 'Год-месяц-день, например 2026-02-28.' },
      validate: (value: unknown) => validDay(value) || 'Введите дату в формате ГГГГ-ММ-ДД, не позднее сегодняшней' },
    { name: 'voided', type: 'checkbox', label: 'Аннулировать и исключить из отчётов', defaultValue: false },
  ],
}
