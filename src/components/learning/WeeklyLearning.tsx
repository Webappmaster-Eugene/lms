import Link from 'next/link'
import { formatMinutes, moscowDay, periodStartDay } from '@/lib/learning-analytics'
import { learningWeek } from '@/lib/learning-week'
import { collectAllPages } from '@/lib/paginate'
import { logger } from '@/lib/telemetry'
import { getLearningRequest } from '@/server/learning-request'
import { PlatformSurvey } from './PlatformSurvey'

const weekday = new Intl.DateTimeFormat('ru-RU', { weekday: 'short', timeZone: 'Europe/Moscow' })
const date = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'Europe/Moscow' })

export async function WeeklyLearning() {
  const { payload, user, req } = await getLearningRequest()
  if (!user || user.role !== 'student') return null
  const today = moscowDay()
  const now = Date.parse(today)
  const from = periodStartDay(7, now)
  const owner = { user: { equals: user.id } }
  // Дневная сводка закрыта в REST. Читаем только показатели текущего ученика.
  const data = await Promise.all([
    collectAllPages(({ page, limit }) => payload.find({
      collection: 'student-activity-days', req, overrideAccess: true, depth: 0,
      where: { ...owner, day: { greater_than_equal: from, less_than_equal: today } },
      select: { day: true, minutes: true, lessonsCompleted: true, trainerSolved: true },
      sort: 'id', page, limit,
    }), { label: 'занятия за неделю' }),
    payload.count({
      collection: 'lesson-learning-states', req, overrideAccess: false,
      where: { ...owner, lastViewedAt: { greater_than_equal: from + 'T00:00:00+03:00' } },
    }),
    payload.count({ collection: 'platform-feedback', req, overrideAccess: true, where: owner }),
  ]).catch((error: unknown) => {
    logger.error('Не удалось загрузить неделю ученика', error)
    return null
  })
  if (!data) return <p role="status" className="text-sm text-muted-foreground">Не удалось загрузить статистику за неделю. Обновите страницу позже.</p>
  const [rows, views, responses] = data
  const week = learningWeek(rows, now)
  const peak = Math.max(1, ...week.days.map(day => day.minutes))
  return (
    <section aria-labelledby="week-title" className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="week-title" className="text-lg font-semibold">Последние 7 дней</h2>
        <span className="text-sm text-muted-foreground">{date.format(Date.parse(from))} - {date.format(now)} (МСК)</span>
      </div>
      <div className="grid gap-5 sm:grid-cols-2 sm:items-center">
        <dl className="space-y-1 text-sm tabular-nums">
          {[
            ['Дней активности', week.active],
            ['Время с открытой вкладкой', week.minutes ? formatMinutes(week.minutes) : '0 мин'],
            ['Открыто разных уроков', views.totalDocs],
            ['Пройдено уроков', week.lessons],
            ['Решено задач', week.tasks],
          ].map(([label, value]) => (
            <div key={label} className="flex justify-between gap-2"><dt className="text-muted-foreground">{label}</dt><dd className="shrink-0 font-semibold">{value}</dd></div>
          ))}
        </dl>
        <figure>
          <figcaption className="mb-2 text-sm text-muted-foreground">Минуты по дням</figcaption>
          <ol className="grid grid-cols-7 gap-1 text-center text-xs tabular-nums">
            {week.days.map(day => (
              <li key={day.day} className="flex flex-col items-center gap-1">
                <span>{day.minutes}</span>
                <div className="flex h-12 w-2/3 max-w-8 items-end overflow-hidden rounded-sm bg-muted" aria-hidden="true">
                  <div className="w-full bg-primary" style={{ height: day.minutes ? Math.max(5, day.minutes / peak * 100) + '%' : 0 }} />
                </div>
                <time dateTime={day.day} aria-label={date.format(Date.parse(day.day))}>{weekday.format(Date.parse(day.day))}</time>
              </li>
            ))}
          </ol>
        </figure>
      </div>
      <p className="text-sm text-muted-foreground">Время учитывается, пока вкладка видна. Чтобы засчитать урок, нажмите «Отметить пройденным». <Link href="/settings/notifications" className="text-primary underline underline-offset-4">Настроить напоминания</Link></p>
      {responses.totalDocs === 0 && <PlatformSurvey key={user.id} userId={user.id} />}
    </section>
  )
}
