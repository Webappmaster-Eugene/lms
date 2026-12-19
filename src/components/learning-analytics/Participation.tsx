import Link from 'next/link'

import { daysLabel, share, type AnalyticsPeriod, type PracticeDifficulty, type TrainerCoverage, type LessonPractice, type WeeklyReturn } from '@/lib/learning-analytics'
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

const trainerModes = {
  disabled: 'Тренажёр выключен',
  assigned: 'Только по назначению',
  all: 'Весь тренажёр с учётом исключений',
}

export function PracticeAccess({ coverage }: { coverage: TrainerCoverage }) {
  return <section className="student-analytics__section" aria-label="Доступ к практике">
    <h2>Доступ к практике сейчас</h2>
    <p className="student-analytics__notice">Учитываются включённые учётные записи учеников без заморозки и отметки «Тестовый». Фильтр периода влияет на отправки, доступ показан на текущий момент.</p>
    <div className="student-analytics__table-wrap" role="region" aria-label="Доступ к задачам тренажёра" tabIndex={0}>
      <table className="student-analytics__table">
        <thead><tr><th scope="col">Задачи</th><th scope="col">Опубликовано</th><th scope="col">Ученики с доступом хотя бы к одной задаче</th></tr></thead>
        <tbody>
          <tr><th scope="row">Весь тренажёр</th><td>{coverage.tasks}</td><td>{coverage.withTasks} из {coverage.students}</td></tr>
          <tr><th scope="row">В том числе SQL</th><td>{coverage.sqlTasks}</td><td>{coverage.withSql} из {coverage.students}</td></tr>
        </tbody>
      </table>
    </div>
    {coverage.assignedSqlTasks > 0 && <p className="student-analytics__notice">Задач SQL только по назначению - {coverage.assignedSqlTasks}. Для них нужен доступ к теме тренажёра или отдельной задаче. Сам курс SQL их не открывает.</p>}
    {coverage.students === 0 ? <p>Нет активных учеников.</p> : coverage.withoutTasks.length === 0 ? <p>Каждому ученику доступна хотя бы одна задача.</p> :
      <details>
        <summary>Без доступных задач - {coverage.withoutTasks.length}</summary>
        <p>Откройте настройки ученика, чтобы проверить назначения. Переход не меняет доступ.</p>
        <ul className="learning-analytics__unopened">{coverage.withoutTasks.map((student) => <li key={student.id}>
          <Link prefetch={false} href={`/admin/learning-access?user=${student.id}`}>{student.name || 'Ученик'} · № {student.id}</Link> <small>{trainerModes[student.mode]}</small>
        </li>)}</ul>
      </details>}
  </section>
}

export function LinkedTasks({ tasks }: { tasks: LessonPractice[] }) {
  return <details>
    <summary>Задач в уроке - {tasks.length}</summary>
    <ul>{tasks.map((task) => <li key={task.href}>
      <Link prefetch={false} href={task.href}>{task.title}</Link>
      {task.assignedOnly && <small>Только по назначению</small>}
    </li>)}</ul>
  </details>
}
