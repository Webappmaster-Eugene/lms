import 'server-only'

import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'
import { reportActivity } from '@/server/learning-engagement'
import { type Range, previousPeriod } from '@/lib/reports/model'
import { compileReport, type Operation } from './aggregate'

type Db = { execute: (query: ReturnType<typeof sql>) => Promise<unknown> }

async function money(payload: Payload, range: Range) {
  const from = sql`(${range.from}::date::timestamp at time zone 'Europe/Moscow')`
  const until = sql`((${range.to}::date + 1)::timestamp at time zone 'Europe/Moscow')`
  // Одна строка на реальное движение. Возвраты не размножают оплату при частичных списаниях.
  const result = await (payload.db as unknown as { drizzle: Db }).drizzle.execute(sql`
    with payments as (
      select p.id, p.lead_id, p.paid_at, p.method, p.fee, p.amount_kopecks, l.program, l.name
      from bootcamp_payments p join bootcamp_leads l on l.id = p.lead_id
      where p.status = 'paid' and not coalesce(p.is_test,false) and not coalesce(l.is_test,false)
    ), legacy as (
      select t.id, t.student_id, (t.paid_at at time zone 'Europe/Moscow')::date::text as marked,
        t.legacy_payment_day as day, (t.legacy_payment_rubles * 100)::text as amount,
        s.program::text as program, trim(concat_ws(' ',u.first_name,u.last_name)) as title,
        t.legacy_payment_state = 'paid' and t.legacy_payment_rubles > 0 and t.legacy_payment_day is not null
        and not exists (
          select 1 from tutoring_charges c where c.participant_id = t.id and c.status = 'paid'
            and c.amount_kopecks = t.legacy_payment_rubles * 100
            and (c.paid_at at time zone 'Europe/Moscow')::date::text = t.legacy_payment_day
        ) as confirmed
      from tutoring_participants t join users u on u.id = t.student_id
      join tutoring_streams s on s.id = t.stream_id
      where t.paid_at is not null and t.legacy_payment_state is distinct from 'excluded'
        and not coalesce(s.is_test,false) and not coalesce(u.is_test_student,false)
    )
    select 'bootcamp' as kind, p.id, (p.paid_at at time zone 'Europe/Moscow')::date::text as day,
      p.amount_kopecks::text as amount, p.fee, p.method::text as method, p.program::text as program, p.name as title
    from payments p where p.paid_at >= ${from} and p.paid_at < ${until}
    union all
    select 'return', r.id, (r.finished_at at time zone 'Europe/Moscow')::date::text,
      r.amount_kopecks::text, null, r.method::text, p.program::text, p.name
    from bootcamp_refunds r join payments p on p.id = r.payment_id and p.lead_id = r.lead_id
    where r.status = 'done' and r.finished_at >= ${from} and r.finished_at < ${until}
    union all
    select 'tutoring', c.id, (c.paid_at at time zone 'Europe/Moscow')::date::text,
      c.amount_kopecks::text, null, null, s.program::text, trim(concat_ws(' ',u.first_name,u.last_name))
    from tutoring_charges c join tutoring_participants t on t.id = c.participant_id
    join users u on u.id = t.student_id join tutoring_streams s on s.id = t.stream_id
    where not coalesce(s.is_test,false) and not coalesce(u.is_test_student,false) and c.status = 'paid' and c.amount_kopecks > 0
      and c.paid_at >= ${from} and c.paid_at < ${until}
    union all
    select 'legacy', id, day, amount, null, 'manual', program, title from legacy
    where confirmed and day between ${range.from} and ${range.to}
    union all
    select 'pending', id, marked, null, null, null, null, 'Ученик №' || student_id from legacy
    where confirmed is not true
    union all
    select m.category::text, m.id, m.day, (m.amount_rubles * 100)::text, null, null, null, m.title
    from finance_entries m where not coalesce(m.voided,false) and m.day >= ${range.from} and m.day <= ${range.to}
    order by day desc, kind, id desc
  `)
  // Старый флажок подтверждал зачисление, фактическую дату перевода он не сохранял.
  const entries = (result as { rows: (Operation | { kind: 'pending'; id: number; day: string; title: string })[] }).rows
  const pending = entries.flatMap(row => row.kind === 'pending' ? [{ participant: row.id, marked: row.day, label: row.title }] : [])
  return { pending, operations: entries.filter(row => row.kind !== 'pending') }
}

export async function buildReport(payload: Payload, range: Range, anonymous: boolean) {
  const combined = { from: previousPeriod(range).from, to: range.to }
  const [students, ledger] = await Promise.all([reportActivity(payload, combined), money(payload, combined)])
  return compileReport(range, students, ledger.operations, anonymous, ledger.pending)
}
