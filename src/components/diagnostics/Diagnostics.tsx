import type { PayloadRequest } from 'payload'
import Link from 'next/link'
import { logger } from '@/lib/telemetry'
import { diagnosticReport, formatTime } from '@/server/diagnostics/data'
import './diagnostics.scss'

function Refresh() {
  return <form action="/admin/diagnostics" method="get"><button type="submit">Обновить данные</button></form>
}

export async function Diagnostics({ req }: { req: PayloadRequest }) {
  const report = await diagnosticReport(req).catch(() => {
    logger.error('Failed to load platform diagnostics')
    return null
  })
  if (!report) return <section className="diagnostics">
    <h1>Диагностика LMS</h1>
    <p role="alert">Не удалось собрать результаты. Проверьте подключение и повторите запрос.</p>
    <Refresh />
  </section>
  const { areas, video, now } = report
  const checked = video.total ? Math.round(video.checked / video.total * 100) : 0
  return <section className="diagnostics" aria-labelledby="diagnostic-title">
    <header>
      <div>
        <Link prefetch={false} href="/admin/reports">Отчёты и P&amp;L</Link>
        <h1 id="diagnostic-title">Диагностика LMS</h1>
        <p>Состояние на {formatTime(new Date(now))} МСК</p>
      </div>
      <Refresh />
    </header>
    <nav aria-label="Результаты диагностики">
      {areas.map((a, i) => <a key={a.title} href={`#diagnostic-${i}`}>
        {a.title} <strong>{a.items.length}</strong>
      </a>)}
    </nav>
    {areas.map((area, i) => <section key={area.title} id={`diagnostic-${i}`} aria-labelledby={`diagnostic-title-${i}`}>
      <h2 id={`diagnostic-title-${i}`}>{area.title}</h2>
      {i === 0 && <div className="diagnostics__coverage">
        <div><strong>Проверено {video.checked} из {video.total} видео на Диске</strong>
          <span>{video.latest ? 'Последняя проверка ' + formatTime(new Date(video.latest)) + ' МСК' : 'Первые результаты ещё не получены'}</span>
        </div>
        <progress aria-label="Охват проверкой видео" value={video.checked} max={video.total || 1}>{checked}%</progress>
        <p>Ожидают проверки {video.total - video.checked}. Вне проверки Диска {video.other}. Фоновая проверка идёт автоматически.</p>
        {video.late > 0 && <p className="diagnostics__late">Повторная проверка задержалась более чем на час у {video.late} видео. Проверьте планировщик.</p>}
      </div>}
      <p>{area.help}</p>
      {area.items.length === 0
        ? <p className="diagnostics__empty">{i === 0 && video.checked < video.total ? 'Среди полученных результатов сбоев нет. Проверка продолжается.' : 'Нет замечаний по этим условиям.'}</p>
        : <ul>{area.items.map((item, index) => <li key={index} data-urgent={item.urgent}>
          <div>
            <strong>{item.urgent && <span className="diagnostics__flag">Приоритет</span>}{item.title}</strong>
            <p>{item.detail}</p>
          </div>
          <Link prefetch={false} href={item.href} aria-label={item.action + '. ' + item.title}>{item.action}</Link>
        </li>)}</ul>}
    </section>)}
  </section>
}
