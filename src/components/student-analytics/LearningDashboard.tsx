'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { engagementMetrics, type EngagementMetric, type EngagementOverview } from '@/lib/learning-engagement'
import { EngagementPages, EngagementRangePicker, EngagementStatus, engagementSelection, selectionParams, useEngagement } from './EngagementControls'
import './student-analytics.scss'
import './learning-engagement.scss'

const units: Record<EngagementMetric, string> = {
  visited:'дней посещения суммарно', returned:'дней посещения суммарно', opened:'открытий разных уроков', lessons:'уроков завершено',
  started:'курсов начато', courses:'курсов завершено', tasks:'задач решено', feedback:'оценок оставлено',
}

function Trend({ points }: { points: EngagementOverview['trend'] }) {
  const visible = points.slice(-31)
  const scale = Math.max(1, ...visible.map(point => point.visitors))
  if (!visible.length) return null
  return <details className="learning-engagement__fold">
    <summary>Посещения и завершения по дням</summary>
    {points.length > visible.length && <p>Показаны последние 31 день с данными выбранного периода.</p>}
    <table><thead><tr><th scope="col">Дата</th><th scope="col">Ученики</th><th scope="col">Уроки завершены</th></tr></thead>
      <tbody>{visible.map(point => <tr key={point.day}><td>{point.day.split('-').reverse().join('.')}</td>
        <td><meter aria-label="Ученики" max={scale} value={point.visitors} /> {point.visitors}</td><td>{point.lessons}</td></tr>)}</tbody>
    </table>
  </details>
}

export function LearningDashboard() {
  const search = useSearchParams()
  const rawMetric = search.get('metric') ?? ''
  const [metric, setMetric] = useState<EngagementMetric>(Object.hasOwn(engagementMetrics, rawMetric) ? rawMetric as EngagementMetric : 'visited')
  const [selection, setSelection] = useState(() => engagementSelection(search))
  const [test, setTest] = useState(search.get('test') === '1')
  const [page, setPage] = useState(1)
  const options = selectionParams(selection)
  if (test) options.set('test', '1')
  const filters = options.toString()
  options.set('metric', metric)
  const learnerParams = options.toString()
  options.set('kind', 'overview')
  options.set('page', String(page))
  const result = useEngagement<EngagementOverview>(options.toString())
  const { data } = result
  const stats = data ?? (result.previous?.query.startsWith(`${filters}&`) ? result.previous.data : undefined)
  return <section className="student-analytics learning-engagement learning-engagement--dashboard" aria-labelledby="engagement-heading">
    <header className="learning-engagement__header"><div><h2 id="engagement-heading">Как учатся в MentorCareer</h2>{stats && <p>Учеников в выборке <strong>{stats.students}</strong></p>}</div>
      <Link href="/admin/reports">Отчёты и P&amp;L</Link>
      <Link href={`/admin/student-analytics?${learnerParams}`}>Все ученики</Link></header>
    <EngagementRangePicker value={selection} onChange={value => { setSelection(value); setPage(1) }} />
    <label className="learning-engagement__check"><input type="checkbox" checked={test} onChange={event => { setTest(event.currentTarget.checked); setPage(1) }} /> Показывать тестовых учеников</label>
    {stats ? <>
      <div className="learning-engagement__metrics" aria-label="Показатели обучения">
        {(Object.keys(engagementMetrics) as EngagementMetric[]).map(key => <button key={key} type="button" aria-pressed={metric === key}
          onClick={() => { setMetric(key); setPage(1) }}>
          <strong>{stats.metrics[key].students}</strong><span>{engagementMetrics[key]}</span>
          <small>{stats.metrics[key].count} {units[key]}</small>
        </button>)}
      </div>
      <p className="learning-engagement__note">Авторизаций <strong>{stats.logins}</strong>. Возвращения с сохранённым входом учитываются в днях посещения.</p>
      <div className="learning-engagement__matches" aria-busy={!data && !result.error}><h3>{engagementMetrics[metric]}</h3>
        {data ? <>
        {data.matches.length > 0 ? <ul>{data.matches.map(student => <li key={student.id}>
          <Link href={`/admin/student-analytics?user=${student.id}&${learnerParams}#student-analytics-report`}>{student.title}</Link>
          <span>{student.count} {units[metric]}</span>
        </li>)}</ul> : <p>За выбранный период записей нет.</p>}
        <EngagementPages page={page} hasNextPage={data.hasNextPage} onChange={setPage} label="Страницы списка учеников" />
        </> : <EngagementStatus {...result} />}
      </div>
      <Trend points={stats.trend} />
      <p className="learning-engagement__note">Отзывы о гайдах · {stats.helpful.yes + stats.helpful.no ? `помогли ${stats.helpful.yes}, не помогли ${stats.helpful.no}` : 'отзывов пока нет'}.</p>
    </> : <EngagementStatus {...result} />}
  </section>
}
