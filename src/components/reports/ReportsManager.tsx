'use client'

import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { apiFetch } from '@/lib/http-client'
import { moscowDay } from '@/lib/learning-analytics'
import { asDate, cellFormat, display, generatedLabel, isSection, periodLabel, periods, preset, rangeError, sectionKeys, sections, type Range, type Report, type Section, type Sheet } from '@/lib/reports/model'
import './reports.scss'

const endpoint = '/api/manage/reports'
const pageSize = 31

async function request(params: URLSearchParams, init: RequestInit) {
  const response = await apiFetch(`${endpoint}?${params}`, { ...init, cache: 'no-store' })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new Error(body?.error || 'Отчёт недоступен. Проверьте соединение и права доступа.')
  }
  return response
}

type Snapshot = { report: Report; signature: string }

function Downloads({ query, section, snapshot }: { query: string; section: Section; snapshot: Snapshot }) {
  const exportRequest = useRef<AbortController | null>(null)
  useEffect(() => () => exportRequest.current?.abort(), [])
  const [whole, setWhole] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  async function save(format: 'pdf' | 'xlsx') {
    setError('')
    setBusy(format)
    const params = new URLSearchParams(query)
    const part = whole ? 'all' : section
    params.set('format', format)
    params.set('section', part)
    try {
      const controller = new AbortController()
      exportRequest.current = controller
      const response = await request(params, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'X-Report-Signature': snapshot.signature },
        body: JSON.stringify(snapshot.report),
      })
      const blob = await response.blob()
      if (controller.signal.aborted) return
      if (response.headers.get('X-Report-Generated-At') !== snapshot.report.generatedAt) {
        throw new Error('Время выгрузки не совпадает с отчётом. Обновите страницу.')
      }
      const href = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = href
      link.download = `mentorcareer-${part}-${params.get('from')}-${params.get('to')}.${format}`
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(href), 30_000)
    } catch (reason) {
      setError(reason instanceof TypeError ? 'Не удалось скачать файл. Проверьте соединение.' : reason instanceof Error ? reason.message : 'Повторите скачивание.')
    } finally {
      setBusy('')
    }
  }
  return <div className="reports__downloads">
    <select aria-label="Состав файла" value={whole ? 'all' : 'section'} onChange={event => setWhole(event.target.value === 'all')}>
      <option value="all">Весь отчёт</option><option value="section">Только «{sections[section]}»</option>
    </select>
    <button type="button" disabled={!!busy} onClick={() => void save('xlsx')}>{busy === 'xlsx' ? 'Готовим…' : 'Скачать Excel'}</button>
    <button type="button" disabled={!!busy} onClick={() => void save('pdf')}>{busy === 'pdf' ? 'Готовим…' : 'Скачать PDF'}</button>
    {error && <span role="alert">{error}</span>}
  </div>
}

function Visits({ sheet }: { sheet: Sheet }) {
  const rows = sheet.rows
  const peak = Math.max(0, ...rows.map(({ cells }) => Number(cells[1])))
  const peakDay = rows.find(({ cells }) => cells[1] === peak)
  return <figure className="reports__trend">
    <figcaption><strong>Ученики по дням</strong>
      {peak && peakDay ? <span>Максимум за день составил {peak}, {asDate(String(peakDay.cells[0]))}</span> : <span>В этом периоде посещений нет</span>}
    </figcaption>
    <div className="reports__plot" data-long={rows.length > 100} aria-hidden="true">
      {rows.map(({ cells }) => <i key={String(cells[0])} title={`${asDate(String(cells[0]))} · ${cells[1]} уч.`}
        style={{ height: Number(cells[1]) ? `${100 * Number(cells[1]) / peak}%` : '2px', opacity: cells[1] ? 1 : 0.25 }} />)}
    </div>
    {rows.length > 1 && <div className="reports__axis"><span>{asDate(String(rows[0].cells[0]))}</span><span>{asDate(String(rows[rows.length - 1].cells[0]))}</span></div>}
  </figure>
}

function DataTable({ sheet, section }: { sheet: Sheet; section: Section }) {
  const [page, setPage] = useState(1)
  const pages = Math.ceil(sheet.rows.length / pageSize)
  const rows = sheet.rows.slice((page - 1) * pageSize, page * pageSize)
  if (!rows.length) return <p className="reports__empty">
    {section === 'operations' ? 'Оплат, возвратов и ручных операций за этот период нет.' : 'За этот период данных нет.'}
  </p>
  return <>
    <div className="reports__scroll" role="region" aria-label={sheet.title} tabIndex={0}>
      <table><thead><tr>{sheet.columns.map((column, i) => <th key={column.label} scope="col" data-text={column.format === 'label' || i === 0}>{column.label}</th>)}</tr></thead>
        <tbody>{rows.map((entry, rowIndex) => <tr key={rowIndex} data-total={entry.emphasis}>
          {sheet.columns.map((column, i) => {
            const value = entry.cells[i]
            const text = display(value, cellFormat(entry, column, i))
            const cell = entry.href && i === 0 ? <Link prefetch={false} href={entry.href}>{text}</Link> : text
            return i === 0 ? <th key={column.label} scope="row" data-text>{cell}</th> :
              <td key={column.label} data-text={column.format === 'label'} data-negative={typeof value === 'number' && value < 0}>{cell}</td>
          })}
        </tr>)}</tbody>
      </table>
    </div>
    {pages > 1 && <nav aria-label="Страницы отчёта" className="reports__pages">
      <button disabled={page === 1} onClick={() => setPage(page - 1)}>Назад</button>
      <span>{page} из {pages} · всего строк {sheet.rows.length}</span>
      <button disabled={page === pages} onClick={() => setPage(page + 1)}>Далее</button>
    </nav>}
  </>
}

export function ReportsManager() {
  const today = moscowDay()
  const search = useSearchParams()
  const [period, setPeriod] = useState<Range>(() => {
    const requested = { from: search.get('from') ?? '', to: search.get('to') ?? '' }
    return rangeError(requested, today) ? preset('Месяц', today) : requested
  })
  const [draft, setDraft] = useState(period)
  const [section, setSection] = useState<Section>(() => {
    const requested = search.get('section') ?? ''
    return isSection(requested) ? requested : 'overview'
  })
  const [mask, setMask] = useState(search.get('mask') === '1')
  const [refresh, setRefresh] = useState(0)
  const [result, setResult] = useState<{ key: string; snapshot?: Snapshot; error?: string }>()
  const query = new URLSearchParams({ ...period, mask: mask ? '1' : '0' }).toString()
  const key = query + ':' + refresh
  const active = result?.key === key ? result : null
  const snapshot = active?.snapshot
  const report = snapshot?.report
  const problem = rangeError(draft, today)
  const changed = period.from !== draft.from || period.to !== draft.to

  useEffect(() => {
    const controller = new AbortController()
    request(new URLSearchParams(query), { signal: controller.signal })
      .then(async response => {
        const signature = response.headers.get('X-Report-Signature')
        if (!signature) throw new Error('Не удалось зафиксировать отчёт. Обновите страницу.')
        const report: Report = await response.json()
        if (!controller.signal.aborted) setResult({ key, snapshot: { signature, report } })
      })
      .catch(reason => {
        if (!controller.signal.aborted) setResult({ key, error: reason instanceof TypeError ? 'Не удалось загрузить данные. Проверьте соединение.' : reason.message })
      })
    return () => controller.abort()
  }, [key, query])

  useEffect(() => {
    const url = new URL(window.location.href)
    url.searchParams.set('from', period.from)
    url.searchParams.set('to', period.to)
    url.searchParams.set('section', section)
    url.searchParams.set('mask', mask ? '1' : '0')
    window.history.replaceState(null, '', url.pathname + url.search)
  }, [period, section, mask])

  const apply = (range: Range) => {
    setDraft(range)
    setPeriod(range)
    setRefresh(n => n + 1)
  }
  return <section className="reports" aria-labelledby="reports-title">
    <header className="reports__title">
      <h1 id="reports-title">Отчёты и P&amp;L</h1>
      <div className="reports__actions">
        <Link prefetch={false} href="/admin/diagnostics">Диагностика LMS</Link>
        <Link prefetch={false} href="/admin/collections/finance-entries">Журнал ручных операций</Link>
        <Link prefetch={false} href="/admin/collections/finance-entries/create" className="reports__primary">Добавить доход или расход</Link>
      </div>
    </header>
    <div className="reports__presets">{periods.map(label => {
      const range = preset(label, today)
      return <button key={label} type="button" aria-pressed={period.from === range.from && period.to === range.to}
        onClick={() => apply(range)}>{label}</button>
    })}</div>
    <form className="reports__range" onSubmit={event => { event.preventDefault(); if (!problem) apply(draft) }}>
      <label>С<input type="date" required min="2000-01-01" max={today} value={draft.from} onChange={e => setDraft({ ...draft, from: e.target.value })} /></label>
      <label>По включительно<input type="date" required min="2000-01-01" max={today} value={draft.to} onChange={e => setDraft({ ...draft, to: e.target.value })} /></label>
      <button type="submit" disabled={!!problem}>{changed ? 'Показать' : 'Обновить отчёт'}</button>
      <label className="reports__mask"><input type="checkbox" checked={mask} onChange={e => setMask(e.target.checked)} />Скрыть имена и описания</label>
    </form>
    {problem && <p role="alert">{problem}</p>}
    <nav aria-label="Раздел отчёта" className="reports__tabs">{sectionKeys.map(item =>
      <button key={item} type="button" aria-pressed={section === item} onClick={() => setSection(item)}>{sections[item]}</button>
    )}</nav>
    {!active && <p role="status">Собираем отчёт…</p>}
    {active?.error && <div role="alert"><p>{active.error}</p><button onClick={() => apply(period)}>Повторить</button></div>}
    {report && snapshot && <>
      <div className="reports__toolbar">
        <div><h2>{report.sheets[section].title}</h2><p>{periodLabel(report.range)} · Москва</p><p>{generatedLabel(report)}</p></div>
        {changed ? <p role="status">Нажмите «Показать», чтобы применить даты и скачать файл.</p> : <Downloads key={key} query={query} section={section} snapshot={snapshot} />}
      </div>
      {(section === 'overview' || section === 'daily') && <Visits sheet={report.sheets.daily} />}
      {(section === 'overview' || section === 'pnl') && <p className="reports__comparison">В колонке «Ранее» указан период {periodLabel(report.previous)}.</p>}
      {report.sheets[section].warnings?.map(message => <p key={message} className="reports__warning">{message}</p>)}
      {report.sheets[section].warnings && report.pendingPayments.length > 0 && <details className="reports__review">
        <summary>Сверить старые отметки менторства ({report.pendingPayments.length})</summary>
        <p>Проверьте поступление по выписке. Если эта оплата уже учтена в журнале или в занятиях, исключите отметку. После сохранения обновите отчёт.</p>
        <ul>{report.pendingPayments.map(({ participant, marked, label }) => <li key={participant}>
          <Link prefetch={false} href={`/admin/collections/tutoring-participants/${participant}`}>{label}, отметка от {asDate(marked)}</Link>
        </li>)}</ul>
      </details>}
      <DataTable key={key + section} sheet={report.sheets[section]} section={section} />
      <details className="reports__notes"><summary>Как считаются показатели и что попадёт в файл</summary>
        {report.sheets[section].notes.map(text => <p key={text}>{text}</p>)}
        <p>В файл попадут все строки выбранных разделов. Excel и PDF сохраняют данные на указанное время. Снимок доступен один час. Для новых данных нажмите «Обновить отчёт».</p>
      </details>
    </>}
  </section>
}
