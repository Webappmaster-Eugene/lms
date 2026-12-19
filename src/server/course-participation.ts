import 'server-only'

import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import { unified } from 'unified'
import type { LearningGrant } from '@/lib/learning-access'
import { buildTrainerAccess, type TrainerAccessMode } from '@/lib/trainer-access'
import { COURSE_PAUSE_DAYS, weeklyReturns, weekStarts, type PracticeDifficulty, type TrainerCoverage, type LessonPractice } from '@/lib/learning-analytics'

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

type ActiveStudent = { id: number; name: string; mode: TrainerAccessMode }
type PublishedTask = { id: number; topic: number; sql: boolean; restricted: boolean }

/** На входе только опубликованные задачи опубликованных тем. Видимость каталога не означает доступ к решению. */
export function summarizeTrainerCoverage(students: ActiveStudent[], tasks: PublishedTask[], grants: Map<number, LearningGrant[]>, now: number): TrainerCoverage {
  const topics = new Map(tasks.map((task) => [task.topic, { id: task.topic, assignedOnly: task.restricted, isPublished: true }]))
  const metadata = { topics: [...topics.values()], tasks: tasks.map(({ id, topic }) => ({ id, topic, isPublished: true })) }
  const sqlIds = new Set(tasks.filter((task) => task.sql).map((task) => task.id))
  const result: TrainerCoverage = {
    students: students.length, withTasks: 0, withSql: 0, withoutTasks: [],
    tasks: tasks.length, sqlTasks: sqlIds.size, assignedSqlTasks: tasks.filter((task) => task.sql && task.restricted).length,
  }
  for (const student of students) {
    const { accessibleTaskIds } = buildTrainerAccess(
      { id: student.id, role: 'student', isActive: true, trainerAccessMode: student.mode },
      grants.get(student.id) ?? [], metadata, now,
    )
    if (accessibleTaskIds.length) result.withTasks++
    else result.withoutTasks.push(student)
    if (accessibleTaskIds.some((id) => sqlIds.has(id))) result.withSql++
  }
  return result
}

/** Активность учётки и действующие заморозки проверяются на момент отчёта, независимо от периода отправок. */
export async function trainerCoverage(payload: Payload, now: number) {
  const stamp = new Date(now).toISOString()
  type GrantRow = { user_id: number; effect: 'allow' | 'deny'; topic: number | null; task: number | null; starts_at: string | null; expires_at: string | null }
  const [students, tasks, rules] = await Promise.all([
    rows<ActiveStudent>(payload, sql`
      select u.id, trim(concat_ws(' ',u.first_name,u.last_name)) as name,
        coalesce(case when p.id is null then u.trainer_access_mode::text else p.trainer_mode::text end, 'all') as mode
      from users u left join learning_access_policies p on p.user_id = u.id
      where coalesce(p.role::text,u.role::text) = 'student' and u.is_active is true and not coalesce(u.is_test_student,false)
        and not exists (select 1 from account_freezes f where f.user_id = u.id and f.starts_at <= ${stamp}::timestamptz
          and (f.ends_at is null or f.ends_at > ${stamp}::timestamptz))
      order by u.last_name,u.first_name,u.id`),
    rows<PublishedTask>(payload, sql`
      select t.id,t.topic_id as topic,p.category = 'sql' as "sql",coalesce(p.assigned_only,false) as restricted
      from trainer_tasks t join trainer_topics p on p.id = t.topic_id where t.is_published and p.is_published`),
    rows<GrantRow>(payload, sql`
      select g.user_id,g.effect,g.starts_at,g.expires_at,r.trainer_topics_id as topic,r.trainer_tasks_id as task
      from learning_access_grants g join learning_access_grants_rels r on r.parent_id = g.id
      where r.path = 'target' and (r.trainer_tasks_id is not null or r.trainer_topics_id is not null)`),
  ])
  const grants = new Map<number, LearningGrant[]>()
  for (const rule of rules) {
    const list = grants.get(rule.user_id) ?? []
    list.push({
      target: rule.task === null ? { relationTo: 'trainer-topics', value: rule.topic } : { relationTo: 'trainer-tasks', value: rule.task },
      effect: rule.effect, startsAt: rule.starts_at, expiresAt: rule.expires_at,
    })
    grants.set(rule.user_id, list)
  }
  return summarizeTrainerCoverage(students, tasks, grants, now)
}

const parser = unified().use(remarkParse).use(remarkGfm)
type LinkNode = { type: string; url?: string; children?: LinkNode[] }

/** Ссылки из программы урока, включая раздел «Практика» курса SQL. Примеры кода и обычный текст не считаются. */
export function lessonTaskPaths(markdown: string): string[] {
  const paths: string[] = []
  function visit(node: LinkNode) {
    if (node.type === 'link' && node.url?.startsWith('/trainer/')) paths.push(node.url)
    node.children?.forEach(visit)
  }
  visit(parser.parse(markdown))
  return paths
}

export async function lessonPractice(payload: Payload, ids: string) {
  const blocks = await rows<{ lesson: number; url: string | null; markdown: string | null }>(payload, sql`
    select _parent_id as lesson, url, null as markdown from lessons_blocks_link
      where _parent_id = any(${ids}::int[]) and url like '/trainer/%'
    union all
    select _parent_id, null, markdown from lessons_blocks_markdown
      where _parent_id = any(${ids}::int[]) and markdown like '%/trainer/%'
  `)
  const result = new Map<number, LessonPractice[]>()
  if (!blocks.length) return result
  const tasks = await rows<LessonPractice>(payload, sql`
    select t.title,'/trainer/' || p.slug || '/' || t.slug as href,coalesce(p.assigned_only,false) as "assignedOnly"
    from trainer_tasks t join trainer_topics p on p.id = t.topic_id where t.is_published and p.is_published`)
  const byHref = new Map(tasks.map((task) => [task.href, task]))
  for (const block of blocks) {
    const links = block.url ? [block.url] : lessonTaskPaths(block.markdown ?? '')
    const linked = result.get(block.lesson) ?? []
    for (const href of links) {
      const task = byHref.get(href.split(/[?#]/, 1)[0])
      if (task && !linked.includes(task)) linked.push(task)
    }
    result.set(block.lesson, linked)
  }
  return result
}
