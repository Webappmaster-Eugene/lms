import 'server-only'

import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'
import { moscowDay } from '@/lib/learning-analytics'
import { engagementMetrics, videoCoverage, type CourseEngagement, type EngagementHistory, type EngagementMetric, type EngagementOverview, type HistoryEntry, type HistorySubject, type LessonEngagement } from '@/lib/learning-engagement'
import { StudentAnalyticsError } from '@/lib/student-analytics'
import { learningVideos, readVideoPositions } from '@/lib/learning-state'
import { populateLearningVideoFiles } from '@/server/learning-videos'
import { createLocalReq } from 'payload'

const pageSize = 25
type Executor = { execute: (query: ReturnType<typeof sql>) => Promise<unknown> }
async function rows<T>(payload: Payload, query: ReturnType<typeof sql>): Promise<T[]> {
  const result = await (payload.db as unknown as { drizzle: Executor }).drizzle.execute(query)
  return (result as { rows: T[] }).rows
}

export function engagementRange(params: URLSearchParams, now = Date.now()) {
  const today = moscowDay(now)
  const checkedDate = (input: string) => {
    const parsed = Date.parse(input + 'T00:00:00Z')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input) || !Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== input) throw new StudentAnalyticsError('Некорректная дата')
    return input
  }
  const supplied = params.get('from')
  const period = params.get('period')
  const to = checkedDate(params.get('to') ?? today)
  const days = period === '7' || period === '90' ? Number(period) : 30
  const from = supplied ? checkedDate(supplied) : period === 'all' ? '2000-01-01' : moscowDay(Date.parse(to + 'T12:00:00+03:00') - (days - 1) * 86_400_000)
  if (from > to || from < '2000-01-01' || to > today) throw new StudentAnalyticsError('Некорректный диапазон дат')
  return { from, to }
}
type Range = ReturnType<typeof engagementRange>
const within = (range: Range) => sql`at >= (${range.from}::date::timestamp at time zone 'Europe/Moscow') and at < ((${range.to}::date + 1)::timestamp at time zone 'Europe/Moscow')`

// The archive holds observations. Older installations also have durable result records and last known positions.
const events = sql`
  select a.key, a.user_id, a.kind, a.at, a.course_id::int, a.lesson_id::int, a.target_id::int, a.path, a.details
    from learning_history_entries a join cohort u on u.id = a.user_id
    where a.kind not in ('lesson_completed','trainer_completed','certificate_issued','achievement_unlocked')
  union all
  select 'position:' || s.id, s.user_id, 'lesson_position', s.last_viewed_at, l.course_id, l.id, null, null, null
    from lesson_learning_states s join cohort u on u.id = s.user_id join lessons l on l.id = s.lesson_id
    where not exists (select 1 from learning_history_entries a where a.user_id = s.user_id and a.lesson_id = l.id and a.kind = 'lesson_view')
  union all
  select 'lesson:' || p.id, p.user_id, 'lesson_completed', p.completed_at, l.course_id, l.id, null, null, null
    from user_progress p join cohort u on u.id = p.user_id join lessons l on l.id = p.lesson_id
    where p.is_completed and p.completed_at is not null
  union all
  select 'task:' || p.id, p.user_id, 'trainer_completed', p.completed_at, null, null, p.task_id, null, null
    from user_trainer_progress p join cohort u on u.id = p.user_id
    where p.is_completed and p.verified_by::text = 'server' and p.completed_at is not null
  union all
  select 'trainer-state:' || p.id, p.user_id, 'trainer_state', p.updated_at, null, null, p.task_id, null,
    jsonb_build_object('status',p.last_result->>'status','attempts',p.attempts)
    from user_trainer_progress p join cohort u on u.id = p.user_id
    where p.attempts > 0 and not exists (select 1 from learning_history_entries a where a.user_id = p.user_id and a.target_id = p.task_id and a.kind = 'trainer_attempt')
  union all
  select 'certificate:' || c.id, c.user_id, case when c.type::text = 'course' then 'course_completed' else 'certificate_issued' end,
    c.issued_at, case when c.type::text = 'course' and c.related_entity ~ '^[0-9]{1,9}$' then c.related_entity::int end,
    null, c.id, null, jsonb_build_object('title', c.title)
    from certificates c join cohort u on u.id = c.user_id
  union all
  select 'achievement:' || a.id, a.user_id, 'achievement_unlocked', a.unlocked_at, null, null, a.achievement_id, null, null
    from user_achievements a join cohort u on u.id = a.user_id where a.unlocked_at is not null
  union all
  select 'guide:' || g.id, g.user_id, 'guide_read', g.created_at, null, null, g.guide_id, null, null
    from guide_reads g join cohort u on u.id = g.user_id
  union all
  select 'feedback:' || g.id, g.user_id, 'guide_feedback', g.feedback_at, null, null, g.guide_id, null,
    jsonb_build_object('status', g.helpful, 'comment', g.comment)
    from guide_reads g join cohort u on u.id = g.user_id where g.feedback_at is not null
  union all
  select 'question:' || c.id, c.user_id, 'lesson_question', c.created_at, l.course_id, l.id, c.id, null,
    jsonb_build_object('status', case when c.is_resolved then 'resolved' else 'open' end, 'comment', c.content)
    from comments c join cohort u on u.id = c.user_id join lessons l on l.id = c.lesson_id
    where c.deleted_at is null and c.parent_comment_id is null
  union all
  select 'reply:' || c.id, q.user_id, 'lesson_reply', c.created_at, l.course_id, l.id, c.id, null,
    jsonb_build_object('comment', c.content)
    from comments c join comments q on q.id = c.parent_comment_id join cohort u on u.id = q.user_id
    join lessons l on l.id = q.lesson_id where c.deleted_at is null and q.deleted_at is null
  union all
  select 'bootcamp-enrollment:' || b.id, b.lms_user_id, 'bootcamp_enrollment', b.created_at, null, null, b.id, null,
    jsonb_build_object('title', coalesce(s.title, b.program), 'status', b.status::text)
    from bootcamp_enrollments b join cohort u on u.id = b.lms_user_id
    left join bootcamp_streams s on s.gitlab_group = b.stream_group
  union all
  select 'bootcamp:' || w.id || ':' || action.kind, b.lms_user_id, action.kind, action.at,
    null, null, w.id, null, jsonb_build_object('title', concat(coalesce(s.title,b.program), ' · этап ', w.week, ' · ', w.title), 'status', action.status)
    from bootcamp_week_submissions w join bootcamp_enrollments b on b.id = w.enrollment_id
    join cohort u on u.id = b.lms_user_id left join bootcamp_streams s on s.gitlab_group = b.stream_group
    cross join lateral (values ('bootcamp_submission',w.opened_at,null::text), ('bootcamp_review',w.verdict_at,w.verdict::text), ('bootcamp_merged',w.merged_at,null::text)) as action(kind,at,status)
    where action.at is not null
  union all
  select 'tutoring-enrollment:' || p.id, p.student_id, 'tutoring_enrollment', p.created_at, null, null, p.id, null,
    jsonb_build_object('title', s.title, 'status', case when p.active then 'active' else 'inactive' end)
    from tutoring_participants p join cohort u on u.id = p.student_id join tutoring_streams s on s.id = p.stream_id
  union all
  select 'tutoring-attendance:' || a.id, p.student_id, 'tutoring_attendance', a.attended_at, null, null, a.id, null,
    jsonb_build_object('title', concat(s.title, ' · встреча ', a.meeting), 'comment', concat(a.minutes, ' мин'))
    from tutoring_charges a join tutoring_participants p on p.id = a.participant_id join cohort u on u.id = p.student_id
    join tutoring_streams s on s.id = p.stream_id where a.attended_at is not null
  union all
  select 'tutoring:' || r.id, p.student_id, 'tutoring_review', r.updated_at, null, null, r.id, null,
    jsonb_build_object('title', concat(s.title, ' · занятие ', r.meeting, ' · ', m.title), 'status', r.status::text, 'comment', r.feedback)
    from tutoring_reviews r join tutoring_participants p on p.id = r.participant_id join cohort u on u.id = p.student_id
    join tutoring_streams s on s.id = p.stream_id left join tutoring_meetings m on m.program::text = s.program::text and m.number = r.meeting
    where (r.status::text <> 'assigned' or r.submission_url is not null) and not exists (
      select 1 from learning_history_entries a where a.user_id = p.student_id and a.target_id = r.id and a.at = r.updated_at
        and a.kind in ('tutoring_submission','tutoring_grade')
    )
`
const activity = sql`
  select user_id, (at at time zone 'Europe/Moscow')::date as day from event_log
    where kind in ('login','page_view','lesson_view','lesson_position','video_playback','lesson_completed','trainer_attempt','trainer_completed','guide_read','trainer_view','tutoring_view','guide_view')
  union
  select d.user_id, d.day::date from student_activity_days d join cohort u on u.id = d.user_id
`
const topicUrl = sql`'/trainer/' || topic.slug || '/' || task.slug`
const entrySelect = sql`
  select e.key, e.kind, e.at as "at", e.at as "lastAt", e.lesson_id as "lessonId", e.course_id as "courseId", 1 as count,
    coalesce(l.title, task.title, g.title, a.title, e.details->>'title', c.title,
      pt.title, pg.title, rm.title, tm.title, e.path, 'Материал недоступен') as title,
    case when l.slug is not null then '/lessons/' || l.slug
      when c.slug is not null then (case when c.is_bootcamp then '/bootcamp/' else '/courses/' end) || c.slug
      when task.slug is not null then ${topicUrl}
      when g.slug is not null then '/guides/' || g.slug
      when e.path ~ '^/(courses|lessons|trainer|guides|roadmaps|bootcamp|tutoring)(/[a-zA-Z0-9_-]+)+$' then e.path
    end as href,
    e.details->>'status' as status, e.details->>'comment' as comment, (e.details->>'attempts')::int as attempts,
    case when e.kind = 'video_playback' then e.details end as video
`
const entryJoins = sql`
  left join lessons l on l.id = e.lesson_id
  left join courses c on c.id = e.course_id and (e.lesson_id is null or l.id is null)
  left join trainer_tasks task on e.kind in ('trainer_attempt','trainer_completed','trainer_view','trainer_state') and task.id = e.target_id
  left join trainer_topics topic on topic.id = task.topic_id
  left join guides g on e.kind in ('guide_read','guide_feedback','guide_view') and g.id = e.target_id
  left join achievements a on e.kind = 'achievement_unlocked' and a.id = e.target_id
  left join trainer_tasks pt on e.path = '/trainer/' || split_part(e.path,'/',3) || '/' || pt.slug
  left join guides pg on e.path = '/guides/' || pg.slug
  left join roadmaps rm on e.path = '/roadmaps/' || rm.slug
  left join tutoring_meetings tm on e.path ~ '^/tutoring/(nodejs|react-next)/lectures/[0-9]{1,2}$'
    and tm.program::text = split_part(e.path,'/',3) and tm.number::text = split_part(e.path,'/',5)
`
const studentCohort = (user: number) => sql`select id from users where id = ${user}`

export async function engagementOverview(payload: Payload, range: Range, includeTest: boolean, metric: EngagementMetric, page: number): Promise<EngagementOverview> {
  const [result] = await rows<EngagementOverview>(payload, sql`
    with cohort as (
      select u.id, coalesce(nullif(trim(concat_ws(' ',u.first_name,u.last_name)),''), u.email) as title
      from users u left join learning_access_policies p on p.user_id = u.id
      where coalesce(p.role::text,u.role::text) = 'student' and (${includeTest} or not coalesce(u.is_test_student,false))
        and (u.created_at at time zone 'Europe/Moscow')::date <= ${range.to}::date
    ), event_log as (${events}), activity as (${activity}),
    dates as (select user_id, day from activity where day between ${range.from}::date and ${range.to}::date),
    selected as (select * from event_log where ${within(range)}),
    starts as (select user_id, course_id, min(at) as at from event_log
      where course_id is not null and kind in ('lesson_view','lesson_position','lesson_completed','video_playback') group by 1,2),
    per_student as (
      select user_id, 'visited' as metric, count(*)::int as count from dates group by 1
      union all select user_id, 'returned', count(*)::int from dates group by 1 having count(*) > 1
      union all select user_id, 'opened', count(distinct lesson_id)::int from selected where kind in ('lesson_view','lesson_position','video_playback') and lesson_id is not null group by 1
      union all select user_id, 'lessons', count(distinct lesson_id)::int from selected where kind = 'lesson_completed' group by 1
      union all select user_id, 'started', count(*)::int from starts where ${within(range)} group by 1
      union all select user_id, 'courses', count(*)::int from selected where kind = 'course_completed' group by 1
      union all select user_id, 'tasks', count(distinct target_id)::int from selected where kind = 'trainer_completed' group by 1
      union all select user_id, 'feedback', count(*)::int from selected where kind = 'guide_feedback' and details->>'status' in ('yes','no') group by 1
    ),
    matches as (select p.user_id as id, u.title, p.count from per_student p join cohort u on u.id = p.user_id
      where p.metric = ${metric} order by p.count desc, u.title, u.id limit ${pageSize + 1} offset ${(page - 1) * pageSize}),
    trend as (
      select day, sum(visitors)::int as visitors, sum(lessons)::int as lessons from (
        select day, count(*) as visitors, 0 as lessons from dates group by 1
        union all select (at at time zone 'Europe/Moscow')::date, 0, count(*) from selected where kind = 'lesson_completed' group by 1
      ) d group by day
    )
    select (select count(*)::int from cohort) as students, (select count(*)::int from selected where kind='login') as logins,
      (select count(*)::int from dates) as days,
      (select jsonb_build_object('yes', count(*) filter (where details->>'status'='yes'), 'no', count(*) filter (where details->>'status'='no')) from selected where kind='guide_feedback') as helpful,
      coalesce((select jsonb_object_agg(metric, jsonb_build_object('students',students,'count',count)) from
        (select metric, count(*) as students, sum(count) as count from per_student group by 1) m), '{}'::jsonb) as metrics,
      coalesce((select jsonb_agg(trend order by day) from trend), '[]'::jsonb) as trend,
      coalesce((select jsonb_agg(matches order by count desc,title,id) from matches), '[]'::jsonb) as matches
  `)
  for (const key of Object.keys(engagementMetrics) as EngagementMetric[]) result.metrics[key] ??= { students: 0, count: 0 }
  return { ...result, matches: result.matches.slice(0,pageSize), hasNextPage: result.matches.length > pageSize }
}

function sessions(user: number, range: Range) {
  return sql`
    with cohort as (${studentCohort(user)}), event_log as (${events}),
    selected as (
      select *, lag(at) over (order by at,key) as previous from event_log where ${within(range)}
    ), grouped as (
      select *, sum(case when previous is null or at - previous >= interval '30 minutes'
        or (at at time zone 'Europe/Moscow')::date <> (previous at time zone 'Europe/Moscow')::date then 1 else 0 end)
        over (order by at,key) as session from selected
    )
  `
}

export async function engagementHistory(payload: Payload, user: number, range: Range, page: number): Promise<EngagementHistory> {
  const [result] = await rows<EngagementHistory>(payload, sql`
    ${sessions(user, range)},
    activity as (${activity}),
    session_rows as (
      select (array_agg(key order by at,key))[1] as id, min(at) as at, max(at) as "lastAt", count(*)::int as count,
        coalesce((array_agg(l.title order by g.at,g.key) filter (where l.title is not null))[1],
          (array_agg(g.details->>'title' order by g.at,g.key) filter (where g.details->>'title' is not null))[1],
          (array_agg(g.path order by g.at,g.key) filter (where g.path is not null))[1], 'Активность в LMS') as label
      from grouped g left join lessons l on l.id = g.lesson_id
      group by g.session order by at desc,id desc limit ${pageSize + 1} offset ${(page - 1) * pageSize}
    ), days as (
      select day, sum(minutes)::int as minutes, sum(lessons_completed)::int as lessons, sum(trainer_solved)::int as tasks
      from student_activity_days where user_id = ${user} and day between ${range.from} and ${range.to} group by day
    )
    select coalesce((select jsonb_agg(session_rows order by at desc,id desc) from session_rows), '[]'::jsonb) as sessions,
      coalesce((select jsonb_agg(days order by day desc) from (select * from days order by day desc limit ${pageSize} offset ${(page - 1) * pageSize}) days), '[]'::jsonb) as days,
      coalesce((select sum(minutes)::int from days),0) as minutes,
      (select count(*)::int from activity where day between ${range.from}::date and ${range.to}::date) as "activeDays",
      (select count(*)::int from selected where kind='login') as logins,
      (select count(distinct lesson_id)::int from selected where kind in ('lesson_view','lesson_position','video_playback')) as opened,
      (select count(distinct lesson_id)::int from selected where kind='lesson_completed') as completed,
      (select count(*)::int from selected where kind='course_completed') as courses,
      (select count(distinct target_id)::int from selected where kind='trainer_completed') as solved,
      (select count(*)::int from (select min(at) as at from event_log
         where course_id is not null and kind in ('lesson_view','lesson_position','video_playback','lesson_completed') group by course_id) first_seen where ${within(range)}) as started,
      (select count(*) > ${page * pageSize} from days) as "hasNextPage"
  `)
  return { ...result, sessions: result.sessions.slice(0,pageSize), hasNextPage: result.hasNextPage || result.sessions.length > pageSize }
}

export async function engagementSession(payload: Payload, user: number, range: Range, key: string, page: number) {
  const entries = await rows<HistoryEntry>(payload, sql`
    ${sessions(user, range)}
    ${entrySelect}
    from grouped e ${entryJoins}
    where e.session = (select session from grouped where key=${key})
    order by e.at,e.key limit ${pageSize + 1} offset ${(page - 1) * pageSize}
  `)
  const merged: HistoryEntry[] = []
  for (const entry of entries.slice(0,pageSize)) {
    const previous = merged.at(-1)
    if (previous && (entry.kind === 'page_view' || entry.kind === 'lesson_view') &&
      previous.kind === entry.kind && previous.href === entry.href && previous.title === entry.title) {
      previous.lastAt = entry.at
      previous.count += 1
    } else merged.push(entry)
  }
  return { entries: merged, hasNextPage: entries.length > pageSize }
}

const subjectEvents: Record<HistorySubject, string[]> = {
  lessons: ['lesson_view', 'lesson_position', 'lesson_completed', 'video_playback'],
  trainer: ['trainer_view', 'trainer_attempt', 'trainer_state', 'trainer_completed'],
  mentoring: ['bootcamp_enrollment', 'bootcamp_submission', 'bootcamp_review', 'bootcamp_merged', 'tutoring_enrollment', 'tutoring_review', 'tutoring_view', 'tutoring_submission', 'tutoring_grade', 'tutoring_attendance'],
  feedback: ['guide_view', 'guide_read', 'guide_feedback', 'lesson_question', 'lesson_reply'],
  results: ['course_completed', 'certificate_issued', 'achievement_unlocked'],
}

export async function engagementMaterials(payload: Payload, user: number, range: Range, subject: HistorySubject, page: number) {
  const entries = await rows<HistoryEntry>(payload, sql`
    with cohort as (${studentCohort(user)}), event_log as (${events})
    ${entrySelect}
    from event_log e ${entryJoins}
    where e.kind in (select jsonb_array_elements_text(${JSON.stringify(subjectEvents[subject])}::jsonb))
      and ${within(range)}
    order by e.at desc,e.key desc limit ${pageSize + 1} offset ${(page - 1) * pageSize}
  `)
  return { entries: entries.slice(0,pageSize), hasNextPage: entries.length > pageSize }
}

export async function engagementCourse(payload: Payload, user: number, course: number, page: number): Promise<CourseEngagement> {
  const lessons = await rows<CourseEngagement['lessons'][number]>(payload, sql`
    select l.id, l.title, coalesce(s.title,'Без раздела') as section, l.is_published as published,
      greatest(v.last_viewed_at, history.at) as at, p.completed_at as "completedAt"
    from lessons l left join sections s on s.id=l.section_id
    left join lesson_learning_states v on v.lesson_id=l.id and v.user_id=${user}
    left join user_progress p on p.lesson_id=l.id and p.user_id=${user} and p.is_completed
    left join lateral (select max(at) as at from learning_history_entries a
      where a.user_id=${user} and a.lesson_id=l.id and a.kind in ('lesson_view','video_playback')) history on true
    where l.course_id=${course} and (l.is_published or v.id is not null or p.id is not null or history.at is not null)
    order by s."order" nulls first,l."order",l.id limit ${pageSize + 1} offset ${(page - 1) * pageSize}
  `)
  return { lessons: lessons.slice(0,pageSize), hasNextPage: lessons.length > pageSize }
}

export async function engagementLesson(payload: Payload, user: number, lessonId: number, range: Range, page: number): Promise<LessonEngagement & { hasNextPage: boolean }> {
  const req = await createLocalReq({}, payload)
  const raw = await payload.findByID({ collection: 'lessons', id: lessonId, depth: 0, req, overrideAccess: true })
  const [lesson] = await populateLearningVideoFiles(payload, [raw], req)
  const [states, entries, plays, tasks] = await Promise.all([
    rows<{ positions: unknown; completedAt: string | null; lastViewedAt: string | null; firstViewedAt: string | null; minutes: number }>(payload, sql`
      select (select positions from lesson_learning_states where user_id=${user} and lesson_id=${lessonId}) as positions,
        (select completed_at from user_progress where user_id=${user} and lesson_id=${lessonId} and is_completed) as "completedAt",
        greatest(max(at), (select last_viewed_at from lesson_learning_states where user_id=${user} and lesson_id=${lessonId})) as "lastViewedAt",
        min(at) as "firstViewedAt",
        count(distinct date_trunc('minute',at)) filter (where kind='lesson_view' and ${within(range)})::int as minutes
      from learning_history_entries where user_id=${user} and lesson_id=${lessonId} and kind in ('lesson_view','video_playback')
    `),
    rows<HistoryEntry>(payload, sql`
      with cohort as (${studentCohort(user)}), event_log as (${events})
      ${entrySelect} from event_log e ${entryJoins}
      where e.lesson_id=${lessonId} and ${within(range)} order by e.at desc,e.key desc limit ${pageSize + 1} offset ${(page - 1) * pageSize}
    `),
    rows<{ details: NonNullable<HistoryEntry['video']> & { title: string } }>(payload, sql`
      select details from learning_history_entries where user_id=${user} and lesson_id=${lessonId} and kind='video_playback' order by at,id
    `),
    rows<LessonEngagement['tasks'][number]>(payload, sql`
      select task.id,task.title,${topicUrl} as href,coalesce(p.attempts,0)::int as attempts,
        p.last_result->>'status' as status, case when p.is_completed and p.verified_by::text = 'server' then p.completed_at end as "completedAt"
      from trainer_tasks task join trainer_topics topic on topic.id=task.topic_id
      left join user_trainer_progress p on p.task_id=task.id and p.user_id=${user}
      where '/trainer/' || topic.slug || '/' || task.slug in (select jsonb_array_elements_text(${JSON.stringify(JSON.stringify(lesson.content ?? []).match(/\/trainer\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+/g) ?? [])}::jsonb))
      order by task.title
    `),
  ])
  const [state] = states
  const positions = readVideoPositions(state.positions)
  const recorded = new Map(plays.map(({details}) => [details.id,details.title]))
  for (const video of learningVideos(lesson)) recorded.set(video.id,video.title)
  const videos = [...recorded].map(([id,title]) => {
    const samples = plays.filter(({details}) => details.id === id).map(row => row.details)
    const intervals = samples.flatMap(sample => sample.intervals)
    const covered = videoCoverage(intervals)
    const length = (ranges: typeof intervals) => ranges.reduce((sum,[start,end]) => sum + end - start,0)
    return {
      id, title, duration: samples.length ? Math.max(...samples.map(item => item.duration)) : null,
      coverage: covered, playedSeconds: length(intervals), position: positions[id]?.seconds ?? null,
    }
  })
  return {
    entries: entries.slice(0, pageSize), hasNextPage: entries.length > pageSize, videos, tasks,
    minutes: state.minutes, completedAt: state.completedAt, lastViewedAt: state.lastViewedAt, firstViewedAt: state.firstViewedAt,
  }
}

export type ReportDay = {
  id: number
  name: string
  joined: string
  day: string | null
  logins: number
  minutes: number
  lessons: number
  tasks: number
}

/** Один день на ученика, даже если он занимался на нескольких курсах. Та же база посещений, что на главной CMS. */
export function reportActivity(payload: Payload, range: Range) {
  return rows<ReportDay>(payload, sql`
    with cohort as (
      select u.id, trim(concat_ws(' ',u.first_name,u.last_name)) as name,
        (u.created_at at time zone 'Europe/Moscow')::date as joined
      from users u left join learning_access_policies p on p.user_id = u.id
      where coalesce(p.role::text,u.role::text) = 'student' and not coalesce(u.is_test_student,false)
        and u.created_at < ((${range.to}::date + 1)::timestamp at time zone 'Europe/Moscow')
    ), event_log as (
      select user_id, kind, at, lesson_id, target_id from (${events}) e where ${within(range)}
    ), activity as (${activity}),
    results as (
      select user_id, (at at time zone 'Europe/Moscow')::date as day,
        count(*) filter (where kind='login')::int as logins,
        count(distinct lesson_id) filter (where kind='lesson_completed')::int as lessons,
        count(distinct target_id) filter (where kind='trainer_completed')::int as tasks
      from event_log group by 1,2
    ), minutes as (
      select user_id, day::date as day, sum(minutes)::int as minutes from student_activity_days
      where day between ${range.from} and ${range.to} group by 1,2
    )
    select c.id, c.name, c.joined::text, a.day::text, coalesce(r.logins,0) as logins,
      coalesce(m.minutes,0) as minutes, coalesce(r.lessons,0) as lessons, coalesce(r.tasks,0) as tasks
    from cohort c left join activity a on a.user_id=c.id and a.day between ${range.from}::date and ${range.to}::date
    left join results r on r.user_id=c.id and r.day=a.day
    left join minutes m on m.user_id=c.id and m.day=a.day
    order by c.id,a.day
  `)
}
