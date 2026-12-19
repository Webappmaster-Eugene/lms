'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { formatMinutes } from '@/lib/learning-analytics'
import { historySubjects, type HistorySubject, type CourseEngagement, type EngagementHistory, type HistoryEntry, type LessonEngagement, type VideoInterval } from '@/lib/learning-engagement'
import { EngagementPages, EngagementRangePicker, EngagementStatus, engagementSelection, selectionParams, useEngagement } from './EngagementControls'
import './learning-engagement.scss'

const dates = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Moscow' })
const clock = new Intl.DateTimeFormat('ru-RU', { timeStyle: 'short', timeZone: 'Europe/Moscow' })
const action: Record<string, string> = {
  login: 'Авторизация', page_view: 'Открыта страница', lesson_view: 'Открыт урок', lesson_position: 'Последнее сохранённое открытие',
  lesson_completed: 'Урок отмечен пройденным', video_playback: 'Воспроизведение видео', trainer_attempt: 'Отправлено решение',
  trainer_completed: 'Задача решена', course_completed: 'Курс завершён', certificate_issued: 'Выдан сертификат',
  achievement_unlocked: 'Получено достижение', guide_read: 'Гайд отмечен прочитанным', guide_feedback: 'Отзыв о гайде',
  lesson_question: 'Вопрос к уроку', lesson_reply: 'Ответ на вопрос', bootcamp_enrollment: 'Зачисление в буткемп',
  trainer_view: 'Открыта задача', tutoring_view: 'Открыты материалы занятия', guide_view: 'Открыт гайд',
  bootcamp_submission: 'Сдача на буткемпе', bootcamp_review: 'Проверка работы', bootcamp_merged: 'Работа принята',
  tutoring_enrollment: 'Участие в потоке', tutoring_review: 'Работа по менторству', trainer_state: 'Сохранённый результат задачи',
  tutoring_submission: 'Сдача работы по менторству', tutoring_grade: 'Проверка работы наставником', tutoring_attendance: 'Присутствовал на встрече',
}
const statusLabels: Record<string, string> = {
  yes: 'Помог', no: 'Не помог', passed: 'Тесты прошли', failed: 'Тесты не прошли',
  open: 'Открыт', resolved: 'Закрыт', active: 'Активен', inactive: 'Неактивен', done: 'Зачислен',
  assigned: 'Задано', submitted: 'На проверке', accepted: 'Принято', changes: 'На доработке',
  error: 'Ошибка выполнения', timeout: 'Превышено время выполнения', queued: 'В очереди', running: 'В обработке',
}
const pages: Record<string, string> = {
  '/': 'Главная LMS', '/courses': 'Каталог курсов', '/roadmaps': 'Роадмапы', '/trainer': 'Тренажёр',
  '/trainer/tasks': 'Задачи тренажёра', '/bootcamp': 'Буткемпы', '/tutoring': 'Менторство', '/guides': 'Гайды',
}
const time = (seconds: number) => [Math.floor(seconds / 60), String(Math.floor(seconds % 60)).padStart(2, '0')].join(':')
const date = (value: string | null) => value ? dates.format(new Date(value)) : 'Нет данных'

function Segments({ intervals, duration }: { intervals: VideoInterval[]; duration: number }) {
  if (!intervals.length) return null
  return <div>
    <div className="learning-engagement__coverage" aria-hidden="true">
      {intervals.map(([start, end], index) => <span key={index} style={{ insetInlineStart: `${100 * start / duration}%`, inlineSize: `${100 * (end - start) / duration}%` }} />)}
    </div>
    <small>Отрезки {intervals.map(([start, end]) => `${time(start)}-${time(end)}`).join(', ')}</small>
  </div>
}

function EntryList({ entries, onLesson, showDate = true }: { entries: HistoryEntry[]; onLesson?: (lesson: number) => void; showDate?: boolean }) {
  return <ol className="learning-engagement__events">{entries.map(entry => <li key={entry.key}>
    <time dateTime={entry.at}>{showDate ? date(entry.at) : clock.format(new Date(entry.at))}{entry.lastAt !== entry.at && `-${clock.format(new Date(entry.lastAt))}`}</time>
    <div><small>{action[entry.kind] ?? 'Действие в LMS'}{entry.count > 1 ? ` · ${entry.count} сигналов` : ''}</small>
      <div>{entry.kind === 'login' ? null : entry.lessonId && onLesson ? <button className="learning-engagement__link" type="button" onClick={() => onLesson(entry.lessonId as number)}>{entry.title}</button>
        : entry.href ? <Link href={entry.href}>{pages[entry.title] ?? entry.title}</Link> : <strong>{pages[entry.title] ?? entry.title}</strong>}</div>
      {entry.status && <p>{statusLabels[entry.status] ?? entry.status}</p>}
      {entry.attempts !== null && <small>Попыток {entry.attempts}</small>}
      {entry.comment && <p className="learning-engagement__comment">{entry.comment}</p>}
      {entry.video && <Segments intervals={entry.video.intervals} duration={entry.video.duration} />}
    </div>
  </li>)}</ol>
}

function LessonDetail({ user, lesson, query }: { user: number; lesson: number; query: string }) {
  const [page, setPage] = useState(1)
  const result = useEngagement<LessonEngagement & { hasNextPage: boolean }>(`kind=lesson&user=${user}&lesson=${lesson}&page=${page}&${query}`)
  const { data } = result
  if (!data) return <EngagementStatus {...result} />
  return <div className="learning-engagement__detail">
    <dl className="learning-engagement__facts">
      <div><dt>Первое открытие в истории</dt><dd>{date(data.firstViewedAt)}</dd></div>
      <div><dt>Последнее открытие</dt><dd>{date(data.lastViewedAt)}</dd></div>
      <div><dt>Отмечен пройденным</dt><dd>{data.completedAt ? date(data.completedAt) : 'Пока нет'}</dd></div>
      <div><dt>Видимая вкладка за период</dt><dd>{formatMinutes(data.minutes)}</dd></div>
    </dl>
    {data.videos.map(video => {
      const covered = video.coverage.reduce((sum,[start,end]) => sum + end - start,0)
      const percent = video.duration ? Math.floor(Math.min(100, 100 * covered / video.duration)) : null
      return <div key={video.id} className="learning-engagement__video"><h4>{video.title}</h4>
        {percent !== null && video.duration ? <><p>{percent}% видео воспроизведено · {time(covered)} из {time(video.duration)}. С повторами {time(video.playedSeconds)}.</p>
          <Segments intervals={video.coverage} duration={video.duration} /></> : <p>Нет данных о воспроизведении.</p>}
        {video.position !== null && <small>Последняя сохранённая позиция {time(video.position)}</small>}
      </div>
    })}
    {data.tasks.length > 0 && <><h4>Задачи из урока</h4><small>За всё время. Учитываются отправки на сервер, пробные запуски не видны.</small><ul>{data.tasks.map(task => <li key={task.id}>
      <Link href={task.href}>{task.title}</Link> · отправок {task.attempts}{task.status ? ` · ${statusLabels[task.status] ?? task.status}` : ''}
      {task.completedAt ? ` · решена ${date(task.completedAt)}` : ''}
    </li>)}</ul></>}
    <h4>Действия по уроку за период</h4>
    {data.entries.length ? <EntryList entries={data.entries} /> : <p>За выбранный период действий нет.</p>}
    <EngagementPages page={page} hasNextPage={data.hasNextPage} onChange={setPage} label="Страницы истории урока" />
  </div>
}

function SessionDetail({ user, session, query, onLesson }: { user: number; session: string; query: string; onLesson: (id: number) => void }) {
  const [page, setPage] = useState(1)
  const result = useEngagement<{ entries: HistoryEntry[]; hasNextPage: boolean }>(`kind=session&user=${user}&session=${encodeURIComponent(session)}&page=${page}&${query}`)
  if (!result.data) return <EngagementStatus {...result} />
  return <>
    <EntryList entries={result.data.entries} onLesson={onLesson} showDate={false} />
    <EngagementPages page={page} hasNextPage={result.data.hasNextPage} onChange={setPage} label="Страницы занятия" />
  </>
}

function MaterialHistory({ user, query, subject, onLesson }: { user: number; query: string; subject: HistorySubject; onLesson: (id: number) => void }) {
  const [page, setPage] = useState(1)
  const result = useEngagement<{ entries: HistoryEntry[]; hasNextPage: boolean }>(`kind=materials&user=${user}&subject=${subject}&page=${page}&${query}`)
  if (!result.data) return <EngagementStatus {...result} />
  return <>
    {result.data.entries.length ? <EntryList entries={result.data.entries} onLesson={onLesson} /> : <p>За выбранный период записей нет.</p>}
    <EngagementPages page={page} hasNextPage={result.data.hasNextPage} onChange={setPage} label="Страницы истории по материалам" />
  </>
}

export function StudentEngagement({ user }: { user: number }) {
  const search = useSearchParams()
  const [selection, setSelection] = useState(() => engagementSelection(search))
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState<string | null>(null)
  const [subject, setSubject] = useState<HistorySubject | ''>(() => {
    const metric = search.get('metric')
    if (metric === 'opened' || metric === 'lessons') return 'lessons'
    if (metric === 'tasks') return 'trainer'
    if (metric === 'feedback') return 'feedback'
    if (metric === 'courses') return 'results'
    return ''
  })
  const [lesson, setLesson] = useState<number | null>(null)
  function showLesson(id: number) {
    setLesson(id)
    requestAnimationFrame(() => {
      const details = document.getElementById('student-engagement-lesson')
      details?.scrollIntoView?.({ block: 'nearest' })
      details?.focus()
    })
  }
  const params = selectionParams(selection)
  const query = params.toString()
  const result = useEngagement<EngagementHistory>(`kind=history&user=${user}&page=${page}&${query}`)
  const { data } = result
  const back = selectionParams(selection)
  for (const key of ['metric','test']) {
    const value = search.get(key)
    if (value) back.set(key, value)
  }
  function applyRange(value: ReturnType<typeof engagementSelection>) {
    setSelection(value)
    setPage(1)
    setOpen(null)
    const location = new URL(window.location.href)
    const next = selectionParams(value)
    for (const key of ['period', 'from', 'to']) {
      const field = next.get(key)
      if (field) location.searchParams.set(key, field)
      else location.searchParams.delete(key)
    }
    window.history.replaceState(null, '', location)
  }
  return <section className="student-analytics__section learning-engagement" aria-label="История занятий">
    <header className="learning-engagement__header"><h2>История занятий</h2><Link href={`/admin?${back}`}>На дашборд</Link></header>
    <EngagementRangePicker value={selection} onChange={applyRange} />
    <p className="learning-engagement__note">До начала сбора отдельных событий могли сохраниться только дневные итоги и последняя позиция.</p>
    {data ? <>
      <dl className="learning-engagement__facts"><div><dt>Дней посещения</dt><dd>{data.activeDays}</dd></div>
        <div><dt>Время видимой вкладки</dt><dd>{formatMinutes(data.minutes)}</dd></div>
        <div><dt>Авторизаций</dt><dd>{data.logins}</dd></div>
        <div><dt>Уроков открыто</dt><dd>{data.opened}</dd></div><div><dt>Уроков пройдено</dt><dd>{data.completed}</dd></div>
        <div><dt>Курсов начато</dt><dd>{data.started}</dd></div><div><dt>Курсов завершено</dt><dd>{data.courses}</dd></div>
        <div><dt>Задач решено</dt><dd>{data.solved}</dd></div></dl>
      <nav className="learning-engagement__filters" aria-label="Разделы истории">
        <button type="button" aria-pressed={!subject} onClick={() => setSubject('')}>Все занятия</button>
        {(Object.keys(historySubjects) as HistorySubject[]).map(key => <button key={key} type="button" aria-pressed={subject === key} onClick={() => setSubject(key)}>{historySubjects[key]}</button>)}
      </nav>
      {subject ? <MaterialHistory key={`${subject}:${query}`} user={user} subject={subject} query={query} onLesson={showLesson} /> : <>
      {data.sessions.length === 0 && <p>За выбранный период подробных записей нет.</p>}
      {data.sessions.map(session => <details key={session.id} className="learning-engagement__fold" onToggle={event => {
        if (event.currentTarget.open) setOpen(session.id)
        else setOpen(current => current === session.id ? null : current)
      }} open={open === session.id}>
        <summary>{date(session.at)} · {pages[session.label] ?? session.label}</summary>
        {open === session.id && <SessionDetail key={session.id} user={user} session={session.id} query={query} onLesson={showLesson} />}
      </details>)}
      <EngagementPages page={page} hasNextPage={data.hasNextPage} label="Страницы истории занятий" onChange={value => { setPage(value); setOpen(null) }} />
      {data.days.length > 0 && <details className="learning-engagement__fold"><summary>Дневные итоги</summary>
        <table><thead><tr><th>Дата</th><th>Видимая вкладка</th><th>Уроки</th><th>Задачи</th></tr></thead>
          <tbody>{data.days.map(day => <tr key={day.day}><td>{day.day.split('-').reverse().join('.')}</td><td>{formatMinutes(day.minutes)}</td><td>{day.lessons}</td><td>{day.tasks}</td></tr>)}</tbody>
        </table>
      </details>}
      </>}
      {lesson !== null && <div className="learning-engagement__detail" id="student-engagement-lesson" tabIndex={-1}><h3>Подробности урока</h3>
        <button type="button" onClick={() => setLesson(null)}>Закрыть урок</button>
        <LessonDetail key={lesson} user={user} lesson={lesson} query={query} />
      </div>}
    </> : <EngagementStatus {...result} />}
  </section>
}

function CourseDetail({ user, course }: { user: number; course: number }) {
  const search = useSearchParams()
  const [page, setPage] = useState(1)
  const [lesson, setLesson] = useState<number | null>(null)
  const result = useEngagement<CourseEngagement>(`kind=course&user=${user}&course=${course}&page=${page}`)
  if (!result.data) return <EngagementStatus {...result} />
  return <div className="learning-engagement">
    <ul className="learning-engagement__course-lessons">{result.data.lessons.map(item => <li key={item.id}>
      <button className="learning-engagement__link" type="button" aria-expanded={lesson === item.id} onClick={() => setLesson(lesson === item.id ? null : item.id)}>{item.title}</button>
      <small>{item.section} · {item.completedAt ? 'Пройден' : item.at ? 'Открывался' : 'Без активности'}{item.published ? '' : ' · Снят с публикации'}</small>
      {lesson === item.id && <LessonDetail user={user} lesson={item.id} query={selectionParams(engagementSelection(search)).toString()} />}
    </li>)}</ul>
    <EngagementPages page={page} hasNextPage={result.data.hasNextPage} label="Страницы уроков курса" onChange={value => { setPage(value); setLesson(null) }} />
  </div>
}
export function CourseEngagementPanel({ user, course }: { user: number; course: number }) {
  const [open, setOpen] = useState(false)
  return <details className="learning-engagement__fold" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Уроки и прохождение</summary>
    {open && <CourseDetail user={user} course={course} />}
  </details>
}
