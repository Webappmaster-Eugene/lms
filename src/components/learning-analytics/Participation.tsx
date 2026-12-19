import Link from 'next/link'

import { daysLabel, share, type AnalyticsPeriod, type PracticeDifficulty, type WeeklyReturn } from '@/lib/learning-analytics'
import { formatPercent, progressBarStyle } from '@/lib/progress-percent'

function Week({ start }: { start: string }) {
  return <time dateTime={start}>{start.split('-').reverse().join('.')}</time>
}

export function WeeklyRetention({ weeks }: { weeks: WeeklyReturn[] }) {
  return <section className="student-analytics__section" aria-label="Возврат по неделям">
    <h2>Возврат по неделям</h2>
    <p className="student-analytics__notice">Сравниваем соседние полные недели с понедельника по Москве, независимо от выбранного периода. Ученик вернулся, если открывал или завершал уроки в обе недели. Несколько посещений за неделю учитываются один раз.</p>
    {!weeks.some((row) => row.active) ? <p>Пока нет полных недель с занятиями, для которых можно рассчитать возврат.</p> :
      <div className="student-analytics__table-wrap" role="region" aria-label="Возврат к урокам" tabIndex={0}>
        <table className="student-analytics__table">
          <thead><tr><th scope="col">Неделя с</th><th scope="col">Занимались</th><th scope="col">Вернулись на следующей неделе</th><th scope="col">Доля вернувшихся</th></tr></thead>
          <tbody>{weeks.slice().reverse().map(({ week, nextWeek, active, returned }) => {
            const percent = share(returned, active)
            return <tr key={week}>
              <th scope="row"><Week start={week} /></th><td>{active}</td>
              <td>{active ? returned : '-'} <small>с <Week start={nextWeek} /></small></td>
              <td>{percent === null ? 'Нет базы' : <span className="student-analytics__progress"><span className="student-analytics__bar" aria-hidden="true"><span style={progressBarStyle(percent)} /></span>{formatPercent(percent)}</span>}</td>
            </tr>
          })}</tbody>
        </table>
      </div>}
  </section>
}

export function Practice({ tasks, period }: { tasks: PracticeDifficulty[]; period: AnalyticsPeriod }) {
  return <section className="student-analytics__section" aria-label="Практика в тренажёре">
    <h2>Практика в тренажёре</h2>
    <p className="student-analytics__notice">Ученики, отправлявшие решение на сервер за {daysLabel(period)}. В списке до десяти задач. Сначала показаны те, где больше учеников с повторными ошибками. Пробные запуски не учитываются.</p>
    {tasks.length === 0 ? <p>В журнале нет отправок за этот период.</p> :
      <div className="student-analytics__table-wrap" role="region" aria-label="Отправки в тренажёре" tabIndex={0}>
        <table className="student-analytics__table">
          <thead><tr><th scope="col">Задача</th><th scope="col">Отправляли</th><th scope="col">Пока без решения</th><th scope="col">Из них дважды или чаще не прошли тесты за период</th></tr></thead>
          <tbody>{tasks.map((task) => <tr key={task.href}>
            <th scope="row"><Link href={task.href}>{task.title}</Link></th><td>{task.submitted}</td><td>{task.unsolved}</td><td>{task.repeated}</td>
          </tr>)}</tbody>
        </table>
      </div>}
  </section>
}
