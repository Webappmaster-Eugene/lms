import { entryLabels, toKopecks, type EntryCategory } from '@/lib/reports/entries'
import { periodLabel, previousPeriod, rangeError, shift, type Column, type Format, type Range, type Report, type Row } from '@/lib/reports/model'
import type { ReportDay } from '@/server/learning-engagement'

export type Operation = {
  kind: EntryCategory | 'bootcamp' | 'tutoring' | 'legacy' | 'return'
  id: number
  day: string
  amount: string
  fee: string | null
  method: 'robokassa' | 'manual' | null
  program: string | null
  title: string | null
}

const plus = (a: number, b: number) => {
  const value = a + b
  if (!Number.isSafeInteger(value)) throw new Error('Сумма за пределами допустимой точности')
  return value
}
const costs = ['mentor', 'ads', 'software', 'fees', 'tax', 'other'] as const
const labels = { ...entryLabels, legacy: 'Менторство до журнала', bootcamp: 'Буткемпы', tutoring: 'Менторство', return: 'Возвраты за буткемпы' }
const sources = { legacy: 'tutoring-participants', bootcamp: 'bootcamp-payments', tutoring: 'tutoring-charges', return: 'bootcamp-refunds' }

function financials(operations: Operation[], anonymous: boolean) {
  const amounts = { income: 0, refund: 0, mentor: 0, ads: 0, software: 0, fees: 0, tax: 0, other: 0, bootcamp: 0, tutoring: 0, return: 0 }
  let payments = 0
  let bankFees = 0
  let missing = 0
  const rows: Row[] = []
  for (const op of operations) {
    const { id } = op
    const kind = op.kind === 'legacy' ? 'tutoring' : op.kind
    const amount = Number(op.amount)
    if (!Number.isSafeInteger(amount) || amount <= 0 || !Object.hasOwn(amounts, kind)) throw new Error('Некорректная операция')
    amounts[kind] = plus(amounts[kind], amount)
    const receipt = kind === 'bootcamp' || kind === 'tutoring' || kind === 'income'
    const collection = op.kind === 'legacy' || op.kind === 'bootcamp' || op.kind === 'tutoring' || op.kind === 'return'
      ? sources[op.kind] : 'finance-entries'
    if (receipt) payments++
    const fee = kind === 'bootcamp' && op.method === 'robokassa' ? toKopecks(op.fee) : 0
    if (fee === null) missing++
    bankFees = plus(bankFees, fee ?? 0)
    const program = op.program === 'nodejs' ? 'Node.js' : op.program === 'react-next' ? 'React + Next.js' : op.program
    const source = op.method === 'robokassa' ? 'Робокасса' : op.method === 'manual' ? 'Вручную' : null
    const detail = [program, source, anonymous ? null : op.title].filter(Boolean).join(' · ')
    const signed = receipt ? amount : -amount
    rows.push({
      cells: [op.day, labels[op.kind], detail || '-', signed, fee, plus(signed, -(fee ?? 0))],
      href: anonymous ? undefined : `/admin/collections/${collection}/${id}`,
    })
  }
  const gross = plus(plus(amounts.bootcamp, amounts.tutoring), amounts.income)
  const refunds = plus(amounts.return, amounts.refund)
  const net = plus(gross, -refunds)
  const expenses = costs.reduce((total, key) => plus(total, amounts[key]), bankFees)
  const result = plus(net, -expenses)
  return { ...amounts, payments, bankFees, missing, gross, refunds, net, expenses, result, margin: net > 0 ? result / net : null, rows }
}

function blank() {
  return { visitors: 0, logins: 0, minutes: 0, lessons: 0, tasks: 0 }
}

function study(range: Range, days: ReportDay[], anonymous: boolean) {
  const students = new Map<number, ReturnType<typeof blank> & { name: string; joined: string; last: string | null }>()
  const daily = new Map<string, ReturnType<typeof blank>>()
  for (let d = range.from; d <= range.to; d = shift(d, 1)) daily.set(d, blank())
  const totals = blank()
  for (const row of days) {
    if (row.joined > range.to) continue
    let student = students.get(row.id)
    if (!student) {
      student = { ...blank(), name: anonymous ? `Ученик ${students.size + 1}` : row.name || `Ученик №${row.id}`, joined: row.joined, last: null }
      students.set(row.id, student)
    }
    const day = row.day && daily.get(row.day)
    if (!day || !row.day) continue
    if (!student.last || row.day > student.last) student.last = row.day
    day.visitors++
    student.visitors++
    for (const target of [day, student, totals]) {
      target.logins += row.logins
      target.minutes += row.minutes
      target.lessons += row.lessons
      target.tasks += row.tasks
    }
  }
  const list = [...students.entries()].sort(([, a], [, b]) => b.visitors - a.visitors || b.minutes - a.minutes || a.name.localeCompare(b.name, 'ru'))
  return {
    ...totals,
    total: list.length,
    joined: list.filter(([, s]) => s.joined >= range.from).length,
    visitors: list.filter(([, s]) => s.visitors > 0).length,
    returned: list.filter(([, s]) => s.visitors > 1).length,
    students: list.map(([id, s]): Row => ({
      cells: [s.name, s.joined, s.last, s.visitors, s.logins, s.minutes, s.lessons, s.tasks],
      href: anonymous ? undefined : `/admin/student-analytics?user=${id}&period=custom&from=${range.from}&to=${range.to}`,
    })),
    daily: [...daily].map(([day, s]): Row => ({ cells: [day, s.visitors, s.logins, s.minutes, s.lessons, s.tasks] })),
  }
}

function col(label: string, format: Format, width = 17): Column {
  return { label, format, width }
}
function compare(label: string, value: number | null, old: number | null, format: Format = 'count', emphasis = false): Row {
  return { cells: [label, value, old, value === null || old === null ? null : value - old], format, emphasis }
}

export function compileReport(range: Range, days: ReportDay[], operations: Operation[], anonymous: boolean, pending: Report['pendingPayments'] = []): Report {
  if (rangeError(range)) throw new Error('Некорректный диапазон отчёта')
  const previous = previousPeriod(range)
  const current = operations.filter(t => t.day >= range.from && t.day <= range.to)
  const a = financials(current, anonymous)
  const b = financials(operations.filter(t => t.day >= previous.from && t.day <= previous.to), anonymous)
  const s = study(range, days, anonymous)
  const p = study(previous, days, anonymous)
  const activityNotes = [
    'Ученик учитывается один раз за день с активностью. Вход считается при авторизации. При сохранённой сессии можно заниматься без повторного входа.',
    'Минуты отражают сигналы видимой вкладки. Завершения уроков и решения задач считаются по подтверждённому прогрессу. Тестовые аккаунты исключены.',
  ]
  const financeNotes = [
    'По факту оплаты в рублях. Возврат учитывается в день завершения. Счета в ожидании, отменённые операции и тестовые данные исключены.',
    'Результат учитывает только внесённые расходы. Комиссии берутся из оплат Робокассы. Прочие расходы и доходы вносите вручную без повторов.',
  ]
  const warnings: string[] = []
  if (pending.length) warnings.push(`Старые отметки менторства на сверке за всё время - ${pending.length}. Суммы без подтверждения и возможные повторы не включены.`)
  if (a.missing || b.missing) warnings.push(`Не удалось определить комиссию у ${a.missing} оплат за выбранный период и ${b.missing} за предыдущий. Неизвестные комиссии не вычтены.`)
  if (!current.length) warnings.push('За период нет денежных операций. Учитываются только реальные оплаты, возвраты и ручные записи.')
  else if (!a.expenses || !current.some(op => costs.some(k => k === op.kind))) warnings.push('Расходы вручную не внесены. Сверьте результат с фактическими затратами.')
  financeNotes.push('Старые оплаты менторства учитываются только после проверки суммы и даты перевода.')
  const periods = [col('Показатель', 'label', 38), col('Период', 'count', 22), col('Ранее', 'count', 22), col('Изменение', 'count', 22)]
  const comparison = `Сравнение с периодом ${periodLabel(previous)}.`
  const activityColumns = [col('Входы', 'count', 10), col('Минуты', 'count', 12), col('Уроки', 'count', 10), col('Задачи', 'count', 10)]
  const months = new Map<string, Operation[]>()
  for (const row of s.daily) months.set(String(row.cells[0]).slice(0, 7), [])
  for (const op of current) months.get(op.day.slice(0, 7))?.push(op)
  return {
    range, previous, generatedAt: new Date().toISOString(), anonymous,
    pendingPayments: anonymous ? [] : pending,
    sheets: {
      overview: {
        title: 'Сводка', columns: periods, warnings, notes: [comparison, ...activityNotes, ...financeNotes],
        rows: [
          compare('Учеников к концу периода', s.total, p.total),
          compare('Новых учеников', s.joined, p.joined),
          compare('Посетили платформу', s.visitors, p.visitors, 'count', true),
          compare('Были в два дня и более', s.returned, p.returned),
          compare('Входов в аккаунт', s.logins, p.logins),
          compare('Минут на платформе', s.minutes, p.minutes),
          compare('Завершено уроков', s.lessons, p.lessons),
          compare('Решено задач', s.tasks, p.tasks),
          compare('Получено оплат', a.payments, b.payments),
          compare('Поступления', a.gross, b.gross, 'money'),
          compare('Возвраты', -a.refunds, -b.refunds, 'money'),
          compare('Расходы', -a.expenses, -b.expenses, 'money'),
          compare('Результат по записям', a.result, b.result, 'money', true),
        ],
      },
      pnl: {
        title: 'Управленческий P&L', columns: periods, warnings, notes: [comparison, 'Маржа показывает долю результата в поступлениях после возвратов. При нулевой или отрицательной базе она не рассчитывается.', ...financeNotes],
        rows: [
          compare('Поступления', a.gross, b.gross, 'money', true),
          compare('Буткемпы', a.bootcamp, b.bootcamp, 'money'),
          compare('Менторство', a.tutoring, b.tutoring, 'money'),
          compare(entryLabels.income, a.income, b.income, 'money'),
          compare('Возвраты за буткемпы', -a.return, -b.return, 'money'),
          compare(entryLabels.refund, -a.refund, -b.refund, 'money'),
          compare('После возвратов', a.net, b.net, 'money', true),
          compare('Комиссии Робокассы', -a.bankFees, -b.bankFees, 'money'),
          ...costs.map(key => compare(entryLabels[key], -a[key], -b[key], 'money')),
          compare('Всего расходов', -a.expenses, -b.expenses, 'money', true),
          compare('Результат по записям', a.result, b.result, 'money', true),
          compare('Маржа', a.margin, b.margin, 'percent'),
        ],
      },
      students: {
        title: 'Ученики', notes: [...activityNotes, 'Последнее посещение и число активных дней относятся к выбранному периоду.'],
        columns: [col('Ученик', 'label', 30), col('Регистрация', 'day', 16), col('Был в LMS', 'day', 16), col('Дней', 'count', 9), ...activityColumns],
        rows: s.students,
      },
      daily: { title: 'Посещения по дням', notes: activityNotes, columns: [col('Дата', 'day'), col('Учеников', 'count'), ...activityColumns], rows: s.daily },
      operations: {
        title: 'Денежные операции', warnings, notes: [...financeNotes, 'Знак минус означает расход или возврат. Прочерк в комиссии означает неизвестную сумму.'],
        columns: [col('Дата', 'day', 15), col('Статья', 'label', 23), col('Назначение', 'label', 33), col('Сумма', 'money'), col('Комиссия', 'money'), col('Итого', 'money')],
        rows: a.rows,
      },
      months: {
        title: 'Финансы по месяцам', warnings, notes: ['В каждом месяце учтены только даты в выбранном периоде.', ...financeNotes],
        columns: [col('Месяц', 'label', 14), col('Оплаты', 'count', 11), col('Поступления', 'money', 19), col('Возвраты', 'money'), col('Расходы', 'money'), col('Результат', 'money', 19)],
        rows: [...months].map(([month, entries]) => {
          const totals = financials(entries, true)
          return { cells: [month.split('-').reverse().join('.'), totals.payments, totals.gross, -totals.refunds, -totals.expenses, totals.result] }
        }),
      },
    },
  }
}
