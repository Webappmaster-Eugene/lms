import 'server-only'

import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'
import { COURSE_PAUSE_DAYS, weeklyReturns, weekStarts, type PracticeDifficulty } from '@/lib/learning-analytics'

type Db = { execute: (query: ReturnType<typeof sql>) => Promise<unknown> }
async function rows<T>(payload: Payload, query: ReturnType<typeof sql>) {
  const result = await (payload.db as unknown as { drizzle: Db }).drizzle.execute(query)
  return (result as { rows: T[] }).rows
}

// Выбранная программа состоит только из опубликованных уроков. Архив видимой вкладки,
// плеер и сохранённая позиция могут относиться к одному и тому же открытию.
export async function lessonParticipation(payload: Payload, ids: string, who: string, since: string, now: number) {
  const until = new Date(now).toISOString()
  const cutoff = new Date(now - COURSE_PAUSE_DAYS * 86_400_000).toISOString()
  type Row = {
    user_id: number; lesson_id: number; opened: boolean; completed: boolean
    opened_period: boolean; completed_period: boolean; paused: boolean
  }
  return rows<Row>(payload, sql`
    with signals as (
      select user_id, lesson_id::int, max(at) as opened, null::timestamptz as finished, false as done
      from learning_history_entries
      where kind in ('lesson_view','video_playback') and at <= ${until}::timestamptz
        and lesson_id = any(${ids}::int[]) and user_id = any(${who}::int[]) group by 1, 2
      union all
      select user_id, lesson_id, last_viewed_at, null, false from lesson_learning_states
      where lesson_id = any(${ids}::int[]) and user_id = any(${who}::int[]) and last_viewed_at <= ${until}::timestamptz
      union all
      select user_id, lesson_id, null, completed_at, true from user_progress
      where lesson_id = any(${ids}::int[]) and user_id = any(${who}::int[]) and is_completed
        and (completed_at is null or completed_at <= ${until}::timestamptz)
    ), pairs as (
      select user_id, lesson_id, max(opened) as opened, max(finished) as finished, bool_or(done) as done
      from signals group by 1, 2
    )
    select user_id, lesson_id, opened is not null as opened, done as completed,
      coalesce(opened >= ${since}::timestamptz, false) as opened_period,
      coalesce(finished >= ${since}::timestamptz, false) as completed_period,
      not done and opened is not null and opened <= ${cutoff}::timestamptz
        and row_number() over (partition by user_id order by greatest(opened,finished) desc nulls last, done desc, lesson_id desc) = 1 as paused
    from pairs
  `)
}

/** Только полные недели. Сигналы одной вкладки и повторные открытия схлопываются внутри недели. */
export async function weeklyLessonReturns(payload: Payload, ids: string, who: string, now: number) {
  const starts = weekStarts(10, now)
  const from = starts[0] + 'T00:00:00+03:00'
  const until = starts[starts.length - 1] + 'T00:00:00+03:00'
  const signals = await rows<{ user: number; week: string }>(payload, sql`
    with events as (
      select user_id, lesson_id, at from learning_history_entries where kind in ('lesson_view','video_playback')
      union all select user_id, lesson_id, last_viewed_at from lesson_learning_states
      union all select user_id, lesson_id, completed_at from user_progress where is_completed
    )
    select distinct user_id as "user", to_char(date_trunc('week', at at time zone 'Europe/Moscow'), 'YYYY-MM-DD') as week
    from events where user_id = any(${who}::int[]) and lesson_id = any(${ids}::int[])
      and at >= ${from}::timestamptz and at < ${until}::timestamptz
  `)
  return weeklyReturns(starts.slice(0, -1), signals)
}

/** Только отправки из серверного журнала. Успех проверяется по текущему подтверждённому результату. */
export async function practiceDifficulty(payload: Payload, who: string, since: string, now: number) {
  return rows<PracticeDifficulty>(payload, sql`
    with submitted as (
      select user_id, target_id as task_id, count(*) filter (where details->>'status' = 'failed') as failed
      from learning_history_entries
      where kind = 'trainer_attempt' and at between ${since}::timestamptz and ${new Date(now).toISOString()}::timestamptz
        and user_id = any(${who}::int[]) group by 1, 2
    ), attempts as (
      select s.*, not exists (
        select 1 from user_trainer_progress p where p.task_id = s.task_id and p.user_id = s.user_id and p.is_completed and p.verified_by::text = 'server'
      ) as unsolved
      from submitted s
    )
    select task.title, '/trainer/' || topic.slug || '/' || task.slug as href, count(*)::int as submitted,
      count(*) filter (where a.unsolved)::int as unsolved,
      count(*) filter (where a.unsolved and a.failed >= 2)::int as repeated
    from attempts a join trainer_tasks task on task.id = a.task_id join trainer_topics topic on topic.id = task.topic_id
    where task.is_published and topic.is_published group by task.id, topic.slug
    order by repeated desc, unsolved desc, submitted desc, task.id limit 10
  `)
}
