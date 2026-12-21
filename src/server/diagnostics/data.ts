import 'server-only'
import { sql } from '@payloadcms/db-postgres'
import type { Payload, PayloadRequest } from 'payload'
import { buildLearningAccess, learningGrantIsActive, learningRelationId, type LearningGrant } from '@/lib/learning-access'
import { formatMinutes, INACTIVE_DAYS } from '@/lib/learning-analytics'
import { collectAllPages } from '@/lib/paginate'
import { getLearningCatalog } from '@/server/learning-catalog'
import { studentRows } from '@/server/learning-analytics'
import { getAuthoritativeLearningPolicy } from '@/server/learning-access-policy'
import { query, videos } from './video'

export type Finding = { title: string; detail: string; href: string; action: string; urgent?: boolean }
export type Area = { title: string; help: string; items: Finding[] }
export const formatTime = (date: string | Date) => new Date(date).toLocaleString('ru-RU', {
  timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
})

const reasons: Record<string, string> = {
  missing: 'Файл не найден', timeout: 'Превышено время ожидания', range: 'Нет полного ответа на запрос начала файла',
  unavailable: 'Диск не отдал видео', invalid: 'Неверная ссылка', limited: 'Диск ограничил частоту запросов',
}

async function media(payload: Payload) {
  type Row = { lesson: number; slug: string; title: string; result: string | null; checked: string | null; failures: number; disk: boolean; due: string }
  const checks = await query<Row>(payload, sql`
    select v.lesson,v.slug,v.title,v.disk,c.result,c.checked_at as checked,c.failures::int,c.due_at as due
    from (${videos}) v left join video_checks c on c.source=v.source order by v.lesson
  `)
  const items: Finding[] = []
  let checked = 0
  let other = 0
  let late = 0
  let latest = 0
  for (const row of checks) {
    if (!row.disk) { other++; continue }
    if (!row.checked || !row.result) continue
    checked++
    latest = Math.max(latest, new Date(row.checked).getTime())
    if (new Date(row.due).getTime() < Date.now() - 3_600_000) late++
    if (row.result === 'ok') continue
    items.push({
      title: row.title, href: `/lessons/${row.slug}`, action: 'Открыть урок', urgent: row.failures > 1,
      detail: `${reasons[row.result] ?? 'Ошибка проверки'}. Сбоев подряд - ${row.failures}. Проверка ${formatTime(row.checked)}, повтор после ${formatTime(row.due)}.`,
    })
  }
  const hidden = await query<{ id: number; title: string }>(payload, sql`
    select id,title from interview_recordings where category in ('mentor','community') and status='failed' order by id
  `)
  return { items, total: checks.length - other, checked, other, late, latest, hidden }
}

async function billing(payload: Payload): Promise<Finding[]> {
  const cases = await query<{ kind: string; id: number; person: number | null }>(payload, sql`
    with live as (
      select l.id,l.paid_at from bootcamp_leads l where not coalesce(l.is_test,false)
    ), paid as (
      select p.* from bootcamp_payments p join live l on p.lead_id=l.id
      where not coalesce(p.is_test,false) and p.status='paid'
    )
    select 'missing' as kind,l.id,e.lms_user_id as person from live l join bootcamp_enrollments e on e.lead_id=l.id
      left join users u on e.lms_user_id=u.id
      where e.status='done' and e.revoked_at is null and not coalesce(u.is_test_student,false)
      and not exists(select 1 from paid p where p.lead_id=l.id and p.paid_at is not null)
    union all
    select 'payment',p.id,null from paid p join live l on l.id=p.lead_id
      where p.paid_at is null or l.paid_at is null
    union all
    select 'declined',max(p.id),null from bootcamp_payments p join live l on p.lead_id=l.id
      where not coalesce(p.is_test,false) and p.fail_return_at > now() - interval '7 days'
        and p.status <> 'paid' and l.paid_at is null and not exists(select 1 from paid x where x.lead_id=l.id) group by p.lead_id
    union all
    select 'enrollment',e.id,e.lms_user_id from bootcamp_enrollments e join live l on e.lead_id=l.id
      where e.status='failed' or (e.status in ('queued','running') and e.updated_at < now() - interval '1 hour')
    union all
    select 'refund',r.id,null from bootcamp_refunds r join paid p on p.id=r.payment_id
      where r.status='processing' and r.updated_at < now() - interval '1 day'
    union all
    select 'rate',s.id,null from tutoring_streams s
      where s.status='active' and not coalesce(s.is_test,false) and s.hourly_kopecks is null and exists (
        select 1 from tutoring_participants t join users u on u.id=t.student_id
        where t.stream_id=s.id and t.active and not coalesce(u.is_test_student,false)
      )
    union all
    select 'tutoring',c.id,t.student_id from tutoring_charges c join tutoring_participants t on t.id=c.participant_id
      join users u on u.id=t.student_id join tutoring_streams s on s.id=t.stream_id
      where not coalesce(s.is_test,false) and not coalesce(u.is_test_student,false) and c.status='paid'
      and c.amount_kopecks>0 and c.paid_at is null
    order by 1,2
  `)
  const hints: Record<string, [string, string, string]> = {
    missing: ['Зачисление без платёжной записи', 'Сверьте с выпиской и условиями зачисления. Это не признак долга.', 'bootcamp-leads'],
    declined: ['Возврат со страницы ошибки оплаты', 'За 7 дней был неудачный переход. Подтверждённой оплаты по заявке нет. Сверьте статус у провайдера.', 'bootcamp-payments'],
    enrollment: ['Зачисление требует проверки', 'Ошибка или больше часа без обновлений. Проверьте этапы выдачи доступа.', 'bootcamp-enrollments'],
    payment: ['Несогласованная оплата', 'Сверьте даты платежа и заявки.', 'bootcamp-payments'],
    refund: ['Возврат без обновлений больше суток', 'Сверьте статус возврата с платёжной системой.', 'bootcamp-refunds'],
    rate: ['В потоке нет ставки', 'Проверьте условия менторства. При расчёте вне LMS начисления могут отсутствовать.', 'tutoring-streams'],
    tutoring: ['Нет даты оплаты занятия', 'Платёж без даты не попадает в P&L.', 'tutoring-charges'],
  }
  return cases.map(({ kind, id, person }) => {
    const [label, detail, collection] = hints[kind]
    return { title: `${label} №${id}${person ? ', ученик №' + person : ''}`, detail,
      urgent: kind !== 'rate' && kind !== 'missing', href: `/admin/collections/${collection}/${id}`, action: 'Проверить' }
  })
}

async function learners(payload: Payload, req: PayloadRequest, now: number) {
  const [roster, catalog, grants, nodes, modes] = await Promise.all([
    studentRows(payload, req, { period: 30, withCourses: false }, now),
    getLearningCatalog(payload, req),
    collectAllPages(({ page, limit }) => payload.find({ collection: 'learning-access-grants', depth: 0, page, limit, sort: 'id', req,
      select: { user: true, effect: true, target: true, startsAt: true, expiresAt: true } }), { label: 'назначения для сверки' }),
    query<{ id: number; label: string }>(payload, sql`select id,label from roadmap_nodes where node_type in ('topic','subtopic')`),
    query<{ id: number; mode: 'all' | 'assigned' }>(payload, sql`
      select u.id,coalesce(p.mode::text,u.learning_access_mode::text) as mode from users u
      left join learning_access_policies p on p.user_id=u.id
    `),
  ])
  const activity: Finding[] = []
  const access: Finding[] = []
  const labels = new Map(nodes.map(n => [n.id, n.label]))
  const byStudent = new Map<number, LearningGrant[]>()
  for (const grant of grants) {
    const id = learningRelationId(grant.user)
    if (!id || !learningGrantIsActive(grant, now)) continue
    const entries = byStudent.get(id) ?? []
    entries.push(grant)
    byStudent.set(id, entries)
  }
  const userMode = new Map(modes.map(row => [row.id, row.mode]))
  const published = new Set(catalog.roadmaps.filter(r => r.isPublished).map(r => r.id))
  const topics = catalog.nodes.flatMap(node => {
    const map = learningRelationId(node.roadmap)
    if (!map || !published.has(map) || !labels.has(node.id)) return []
    const ids = new Set([node.course, ...node.sharedCourses ?? []].map(learningRelationId))
    for (const c of catalog.courses) if (learningRelationId(c.roadmapNode) === node.id) ids.add(c.id)
    ids.delete(null)
    if (!ids.size && (node.guides?.length || node.bootcamps?.length)) return []
    if (!ids.size) access.push({ title: labels.get(node.id) ?? 'Тема', detail: 'Нет курса или другого материала.',
      href: `/admin/roadmap-editor/${map}`, action: 'Открыть карту', urgent: true })
    return ids.size ? [{ map, id: node.id, courses: ids }] : []
  })
  let covered = 0
  for (const row of roster) {
    if (row.isTestStudent || row.state === 'disabled' || row.state === 'frozen') continue
    const ruleList = byStudent.get(row.id) ?? []
    const assigned = new Set(ruleList.filter(g => g.effect === 'allow' && g.target.relationTo === 'roadmaps').map(g => learningRelationId(g.target.value)))
    if (assigned.size) {
      const policy = buildLearningAccess({ id: row.id, role: 'student', learningAccessMode: userMode.get(row.id) }, ruleList, { ...catalog, lessons: [] }, now)
      for (const topic of topics) {
        if (!assigned.has(topic.map)) continue
        covered++
        if (!policy.accessibleCourseIds.some(id => topic.courses.has(id))) access.push({
          title: `Ученик №${row.id} · ${labels.get(topic.id)}`,
          detail: 'Карта назначена, все связанные курсы закрыты. Сверьте исключения и программу ученика.',
          action: 'Проверить доступ', href: `/admin/learning-access?user=${row.id}`, urgent: true,
        })
      }
    }
    const stalled = row.period.minutes >= 60 && !row.period.lessons && !row.period.tasks
    if (row.state === 'inactive' || stalled || row.waitingQuestions) activity.push({
      title: `Ученик №${row.id} · ${row.title}`, href: `/admin/student-analytics?user=${row.id}&period=30`, action: 'История ученика',
      detail: [row.state === 'inactive' && `Нет активности ${INACTIVE_DAYS} дней или дольше.`,
        stalled && `За 30 дней вкладка была открыта ${formatMinutes(row.period.minutes)}, без завершённых уроков и задач.`,
        row.waitingQuestions && `Вопросов без ответа - ${row.waitingQuestions}.`].filter(Boolean).join(' '),
    })
  }
  return { activity, access, covered }
}

export async function diagnosticReport(req: PayloadRequest) {
  const { payload, user } = req
  if (!user || (await getAuthoritativeLearningPolicy(payload, user.id, req)).role !== 'admin') throw new Error('Доступ запрещён')
  const now = Date.now()
  const [video, students, finance] = await Promise.all([media(payload), learners(payload, req, now), billing(payload)])
  const areas: Area[] = [
    { title: 'Видео уроков', help: 'Проверяются первые 4 КБ на Диске. После первого сбоя предусмотрен повтор. Декодирование нужно проверить в плеере.', items: video.items },
    { title: 'Доступ к темам', help: `Проверено сочетаний ученика и темы назначенной карты - ${students.covered}. Закрытый курс другой карты может требовать отдельного назначения.`, items: students.access },
    { title: 'Оплаты и зачисления', help: 'Проверяем расхождения и задержки по данным LMS. Проверка не списывает деньги и не меняет доступ.', items: finance },
    { title: 'Активность', help: 'Нет активности 14 дней, вопросы без ответа или час с открытой вкладкой за 30 дней без завершений. Тестовые и замороженные аккаунты исключены.', items: students.activity },
    { title: 'Собеседования', help: 'Скрытые общие записи. Перед публикацией проверьте качество, согласие участников и отсутствие дублей.', items: video.hidden.map(r => ({
      title: `№${r.id} · ${r.title}`, detail: 'Не показывается в библиотеке.', action: 'Проверить запись', href: `/admin/collections/interview-recordings/${r.id}`,
    })) },
  ]
  return { now, areas, video: { total: video.total, checked: video.checked, other: video.other, late: video.late, latest: video.latest } }
}
