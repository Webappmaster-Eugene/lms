import { moscowDay } from '@/lib/learning-analytics'
import { validDay } from './entries'

export type Range = { from: string; to: string }
export const periods = ['Месяц', 'Прошлый месяц', '30 дней', 'Квартал', 'Год'] as const
export const sections = {
  overview: 'Сводка', pnl: 'P&L', students: 'Ученики', daily: 'Посещения', operations: 'Операции', months: 'По месяцам',
}
export type Section = keyof typeof sections
export type Value = string | number | null
export type Format = 'label' | 'day' | 'count' | 'money' | 'percent' | 'points'
export type Column = { label: string; format: Format; width: number }
export type Row = { cells: Value[]; emphasis?: boolean; href?: string; format?: Format }
export type Sheet = { title: string; columns: Column[]; rows: Row[]; notes: string[]; warnings?: string[] }
export type Report = {
  range: Range
  previous: Range
  generatedAt: string
  anonymous: boolean
  pendingPayments: { participant: number; marked: string; label: string }[]
  sheets: Record<Section, Sheet>
}
export const asDate = (day: string) => day.split('-').reverse().join('.')
export const periodLabel = (range: Range) => `${asDate(range.from)} - ${asDate(range.to)}`
const timestamp = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', year: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
})
export const generatedLabel = (report: Report) => 'Сформирован ' + timestamp.format(new Date(report.generatedAt)) + ' МСК'
const dayMs = 86_400_000
export function shift(day: string, days: number) {
  return new Date(Date.parse(day + 'T00:00:00Z') + days * dayMs).toISOString().slice(0, 10)
}

export function preset(label: typeof periods[number], today: string): Range {
  const month = today.slice(0, 7) + '-01'
  if (label === 'Прошлый месяц') {
    const to = shift(month, -1)
    return { from: to.slice(0, 7) + '-01', to }
  }
  if (label === '30 дней') return { from: shift(today, -29), to: today }
  if (label === 'Год') return { from: today.slice(0, 4) + '-01-01', to: today }
  if (label === 'Квартал') {
    const start = 1 + 3 * Math.floor((Number(today.slice(5, 7)) - 1) / 3)
    return { from: today.slice(0, 5) + String(start).padStart(2, '0') + '-01', to: today }
  }
  return { from: month, to: today }
}

export function previousPeriod({ from, to }: Range): Range {
  const end = shift(from, -1)
  if (from.endsWith('-01') && shift(to, 1).endsWith('-01')) {
    const start = new Date(from)
    const length = (new Date(to).getUTCFullYear() - start.getUTCFullYear()) * 12 + new Date(to).getUTCMonth() - start.getUTCMonth() + 1
    start.setUTCMonth(start.getUTCMonth() - length)
    return { from: start.toISOString().slice(0, 10), to: end }
  }
  const days = (Date.parse(to) - Date.parse(from)) / dayMs + 1
  return { from: shift(from, -days), to: end }
}

export function rangeError({ from, to }: Range, today = moscowDay()) {
  if (!validDay(from, today) || !validDay(to, today)) return 'Укажите существующие даты не позднее сегодняшней по Москве.'
  if (from > to) return 'Дата начала должна быть не позже даты окончания.'
  if (to > shift(from, 365)) return 'Выберите период не длиннее 366 дней.'
  return null
}

const rubles = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const integers = new Intl.NumberFormat('ru-RU')
const points = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })
export function cellFormat(row: Row, column: Column, index: number): Format {
  if (row.format === 'percent' && index === 3) return 'points'
  return index > 0 && row.format ? row.format : column.format
}

const percent = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 1 })
export function display(value: Value, format: Format) {
  if (value === null) return '-'
  if (typeof value === 'string') return format === 'day' ? asDate(value) : value
  if (format === 'points') return points.format(value * 100) + ' п. п.'
  if (format === 'money') return rubles.format((value || 0) / 100) + ' ₽'
  return format === 'percent' ? percent.format(value) : integers.format(value)
}

export function isSection(key: string): key is Section {
  return Object.hasOwn(sections, key)
}
export const sectionKeys = Object.keys(sections).filter(isSection)
