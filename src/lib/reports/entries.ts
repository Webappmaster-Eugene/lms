import { moscowDay } from '@/lib/learning-analytics'

export const entryLabels = {
  income: 'Прочие поступления',
  refund: 'Прочие возвраты',
  mentor: 'Оплата наставников',
  ads: 'Продвижение',
  software: 'Сервисы и инфраструктура',
  fees: 'Комиссии вручную',
  tax: 'Налоги',
  other: 'Прочие расходы',
} as const

export type EntryCategory = keyof typeof entryLabels

export function validDay(input: unknown, today = moscowDay()): input is string {
  if (typeof input !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input) || input < '2000-01-01' || input > today) return false
  const stamp = Date.parse(input + 'T00:00:00Z')
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === input
}

// Комиссия приходит текстом в рублях. Отсутствие значения отличается от нулевой комиссии.
export function toKopecks(raw: string | number | null): number | null {
  const match = /^(\d{1,12})(?:[.,](\d{1,2})0*)?$/.exec(String(raw).trim())
  if (!match) return null
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
}
