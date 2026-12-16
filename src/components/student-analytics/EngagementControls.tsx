'use client'

import { Skeleton } from '@/components/ui/Skeleton'
import { useEffect, useState } from 'react'
import { apiFetch, readJson } from '@/lib/http-client'
import { moscowDay } from '@/lib/learning-analytics'

export const analyticsEndpoint = '/api/manage/student-analytics'

export function useEngagement<T>(query: string) {
  const [result, setResult] = useState<{ query: string; data?: T; error?: string }>()
  const [revision, retry] = useState(0)
  useEffect(() => {
    const abort = new AbortController()
    async function load() {
      try {
        const response = await apiFetch(`${analyticsEndpoint}?${query}`, { signal: abort.signal, credentials: 'same-origin' })
        const data = await readJson<T & { error?: string }>(response)
        if (!response.ok || !data) throw new Error(data?.error ?? 'Не удалось загрузить аналитику')
        if (!abort.signal.aborted) setResult({ query, data })
      } catch (error) {
        if (!abort.signal.aborted) setResult({ query, error: error instanceof Error ? error.message : 'Не удалось загрузить аналитику' })
      }
    }
    void load()
    return () => abort.abort()
  }, [query, revision])
  const current = result?.query === query ? result : null
  return { data: current?.data, previous: result, error: current?.error, retry: () => { setResult(undefined); retry(value => value + 1) } }
}

export function EngagementStatus({ error, retry }: { error?: string; retry: () => void }) {
  return error ? <div role="alert"><p>{error}</p><button type="button" onClick={retry}>Повторить загрузку</button></div>
    : <Skeleton label="Загружаем данные…" shape="table" />
}

export type EngagementSelection = { period: string; from: string; to: string }
export function engagementSelection(params?: Pick<URLSearchParams, 'get'>): EngagementSelection {
  const period = params?.get('period') ?? '30'
  return { period: ['7', '30', '90', 'all', 'custom'].includes(period) ? period : '30', from: params?.get('from') ?? '', to: params?.get('to') ?? '' }
}

export function selectionParams(value: EngagementSelection) {
  const params = new URLSearchParams({ period: value.period })
  if (value.period === 'custom') {
    if (value.from) params.set('from', value.from)
    if (value.to) params.set('to', value.to)
  }
  return params
}

export function EngagementRangePicker({ value, onChange }: { value: EngagementSelection; onChange: (selection: EngagementSelection) => void }) {
  const today = moscowDay()
  return <div className="learning-engagement__filters">
    <label>Период<select value={value.period} onChange={event => {
      const period = event.currentTarget.value
      onChange({ period, from: value.from || moscowDay(Date.now() - 29 * 86_400_000), to: value.to || today })
    }}>
      <option value="7">7 дней</option><option value="30">30 дней</option><option value="90">90 дней</option>
      <option value="all">Весь срок</option><option value="custom">Выбрать даты</option>
    </select></label>
    {value.period === 'custom' && <>
      <label>Начало<input type="date" value={value.from} max={value.to || today} onChange={event => onChange({ ...value, from: event.currentTarget.value })} /></label>
      <label>Конец<input type="date" value={value.to} min={value.from} max={today} onChange={event => onChange({ ...value, to: event.currentTarget.value })} /></label>
    </>}
    {(value.period !== 'custom' || !value.to || value.to === today) && <small>Сегодня показан неполный день. Время московское.</small>}
  </div>
}

export function EngagementPages({ page, hasNextPage, onChange, label }: { page: number; hasNextPage: boolean; onChange: (page: number) => void; label: string }) {
  if (page === 1 && !hasNextPage) return null
  return <nav className="student-analytics__pages" aria-label={label}>
    <button type="button" disabled={page === 1} onClick={() => onChange(page - 1)}>Назад</button>
    <span>Страница {page}</span>
    <button type="button" disabled={!hasNextPage} onClick={() => onChange(page + 1)}>Далее</button>
  </nav>
}
