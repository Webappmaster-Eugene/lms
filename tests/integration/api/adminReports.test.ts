import type { Payload } from 'payload'
import { beforeAll, expect, it } from 'vitest'
import ExcelJS from 'exceljs'
import { readSnapshot } from '@/server/reports/snapshot'
import { GET, POST } from '@/app/api/manage/reports/route'
import { moscowDay } from '@/lib/learning-analytics'
import type { Report } from '@/lib/reports/model'
import { createAdmin, createStudent, getTestPayload, login, uid, type TestUser } from '../helpers/payload'

let payload: Payload
let admin: TestUser
let student: TestUser
let tester: TestUser
let token: string
const range = 'from=2022-10-12&to=2022-10-12'
function get(params: string, auth = token) {
  return GET(new Request(`http://lms.test/api/manage/reports?${params}`, { headers: auth ? { Authorization: 'JWT ' + auth } : {} }))
}
async function report(params: string) {
  const response = await get(params)
  expect(response.status).toBe(200)
  expect(response.headers.get('Cache-Control')).toContain('no-store')
  return await response.json() as Report
}

beforeAll(async () => {
  payload = await getTestPayload()
  admin = await createAdmin(payload)
  student = await createStudent(payload, { firstName: uid('learner') })
  tester = await createStudent(payload, { firstName: uid('tester'), isTestStudent: true })
  token = await login(payload, admin)
})

it('не раскрывает отчёты и операции гостям и ученикам, отклоняет неверные выборки', async () => {
  const other = await login(payload, await createStudent(payload))
  for (const format of ['json', 'xlsx', 'pdf']) {
    expect((await get('format=' + format, '')).status).toBe(401)
    expect((await get('format=' + format, other)).status).toBe(403)
  }
  for (const params of ['from=2022-02-31&to=2022-03-04', 'from=2020-01-01&to=2022-01-01', 'to=2022-01-01', 'format=csv', 'section=constructor', 'mask=true']) {
    expect((await get(params)).status).toBe(400)
  }
  const data = { day: '2022-10-12', amountRubles: 1.01, category: 'mentor' as const, title: 'Пробный расход' }
  await expect(payload.find({ collection: 'finance-entries', user: student, overrideAccess: false })).rejects.toThrow()
  await expect(payload.create({ collection: 'finance-entries', user: student, overrideAccess: false, data })).rejects.toThrow()
  for (const invalid of [{ day: '2022-02-31' }, { amountRubles: 0 }, { amountRubles: -1 }, { amountRubles: 0.001 }]) {
    await expect(payload.create({ collection: 'finance-entries', user: admin, overrideAccess: false, data: { ...data, ...invalid } })).rejects.toThrow()
  }
})

it('различает входы, дни посещения и минуты по нескольким курсам, скрывает тестовые аккаунты', async () => {
  const day = moscowDay()
  const at = day + 'T00:00:00+03:00'
  for (const user of [student, tester, admin]) {
    for (const kind of ['login','login','page_view']) await payload.create({ collection: 'learning-history-entries',
      data: { user: user.id, kind, key: uid('entry'), at } })
    for (const minutes of [3, 5]) await payload.create({ collection: 'student-activity-days',
      context: { syncStudentAnalytics: true }, data: { key: uid('day'), user: user.id, day, minutes, lessonsCompleted: 0, trainerSolved: 0 } })
  }
  const data = await report(`from=${day}&to=${day}`)
  const list = data.sheets.students.rows
  const row = list.find(r => r.href?.includes('user=' + student.id + '&'))
  expect(row?.cells.slice(2, 6)).toEqual([day, 1, 2, 8])
  for (const user of [tester, admin]) expect(list.some(r => r.href?.includes('user=' + user.id + '&'))).toBe(false)
  const masked = await report(`from=${day}&to=${day}&mask=1`)
  expect(JSON.stringify(masked)).not.toContain(student.firstName)
  expect(masked.sheets.students.rows.every(r => !r.href)).toBe(true)
})

it('включает оплаты и завершённые возвраты каждый своей датой, отдельно считает комиссию и менторство', async () => {
  const start = '2022-10-11T21:00:00Z'
  const finish = '2022-10-12T21:00:00Z'
  async function lead(isTest: boolean) {
    return payload.create({ collection: 'bootcamp-leads', data: { program: 'nodejs', status: 'new', submissionCount: 1, email: uid('lead') + '@mail.test', consentVersion: '2022', consentAt: start, entryTaskToken: uid('token'), isTest } })
  }
  const normal = await lead(false)
  const fake = await lead(true)
  const payment = (lead: number, paidAt: string, isTest = false, status: 'pending' | 'paid' = 'paid') =>
    payload.create({ collection: 'bootcamp-payments', data: { lead, status, paidAt, method: 'robokassa', amountKopecks: 12345, isTest, fee: '1.50' } })
  const first = await payment(normal.id, start)
  const old = await payment(normal.id, '2022-10-11T20:59:59Z')
  await payment(normal.id, finish)
  await payment(normal.id, start, true)
  await payment(fake.id, start)
  await payment(normal.id, start, false, 'pending')
  for (const [id, status] of [[first.id,'done'],[first.id,'done'],[old.id,'done'],[first.id,'processing']] as const) {
    await payload.create({ collection: 'bootcamp-refunds', data: { lead: normal.id, payment: id, amountKopecks: 101, method: 'manual', status, reason: 'Корректировка', requestedBy: admin.id, finishedAt: start } })
  }
  // Платежи из архива тоже учитываются, а открытый поток добавил бы задания в очередь GitLab.
  const stream = await payload.create({ collection: 'tutoring-streams', data: { title: uid('stream'), program: 'nodejs', startsAt: '2022-10-11T17:00:00Z', status: 'archived', currentMeeting: 1 } })
  for (const who of [tester, student]) {
    const member = await payload.create({ collection: 'tutoring-participants', data: { student: who.id, stream: stream.id, active: true, currentMeeting: 1 } })
    await payload.create({ collection: 'tutoring-charges', data: { participant: member.id, meeting: 2, hourlyKopecks: 5010, minutes: 60, amountKopecks: 5010, status: 'paid', paidAt: start, updatedBy: admin.id } })
  }
  const entry = await payload.create({ collection: 'finance-entries', overrideAccess: false, user: admin,
    data: { category: 'software', day: '2022-10-12', title: 'Услуга сервера', amountRubles: 4.55 } })
  await expect(payload.update({ collection: 'finance-entries', id: entry.id, data: { voided: true }, overrideAccess: false, user: student })).rejects.toThrow()
  const data = await report(range)
  const pnl = data.sheets.pnl.rows
  expect(pnl.find(r => r.cells[0] === 'Поступления')?.cells.slice(1,3)).toEqual([17355,12345])
  expect(pnl.find(r => r.cells[0] === 'Результат по записям')?.cells[1]).toBe(16447)
  expect(data.sheets.operations.rows).toHaveLength(6)
  expect(data.sheets.operations.rows.reduce((s,r) => s + Number(r.cells[5]), 0)).toBe(16447)
  const masked = await report(range + '&mask=1')
  expect(JSON.stringify(masked)).not.toContain('Услуга сервера')
  await payload.update({ collection: 'finance-entries', id: entry.id, data: { voided: true }, overrideAccess: false, user: admin })
  expect((await report(range)).sheets.operations.rows).toHaveLength(5)
})

it('скачивает настоящий Excel и PDF через закрытый маршрут', async () => {
  for (const [format, header] of [['pdf','%PDF-'],['xlsx','PK']]) {
    const response = await get(`${range}&section=pnl&format=${format}`)
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Disposition')).toContain(`pnl-2022-10-12-2022-10-12.${format}`)
    expect(response.headers.get('Cache-Control')).toContain('no-store')
    expect(Buffer.from(await response.arrayBuffer()).subarray(0, header.length).toString()).toBe(header)
  }
})

it('фиксирует суммы для обеих выгрузок, проверяет владельца, маску, даты и целостность снимка', async () => {
  const params = 'from=2021-08-03&to=2021-08-03&mask=1'
  const entry = await payload.create({ collection: 'finance-entries', data: {
    title: uid('server'), amountRubles: 25.31, day: '2021-08-03', category: 'software',
  } })
  const response = await get(params)
  const snapshot: Report = await response.json()
  const signature = response.headers.get('X-Report-Signature') ?? ''
  expect(signature).toHaveLength(64)
  expect(readSnapshot(admin.id, signature, snapshot, Date.parse(snapshot.generatedAt) + 3600000)).toBeNull()
  const download = (format: string, auth = token, selection = params, body = snapshot) => POST(new Request(
    `http://lms.test/api/manage/reports?${selection}&format=${format}&section=operations`,
    { method: 'POST', headers: { Authorization: 'JWT ' + auth, 'Content-Type': 'application/json', 'X-Report-Signature': signature },
      body: JSON.stringify(body) },
  ))
  await payload.update({ collection: 'finance-entries', id: entry.id, data: { amountRubles: 11.02 } })
  const excel = await download('xlsx')
  expect(excel.status).toBe(200)
  const book = new ExcelJS.Workbook()
  await book.xlsx.load(await excel.arrayBuffer())
  expect(book.worksheets[0].getCell('D4').value).toBe(-25.31)
  expect(book.worksheets[0].getCell('A2').value).toContain('Сформирован')
  await payload.update({ collection: 'finance-entries', id: entry.id, data: { voided: true } })
  const pdf = await download('pdf')
  expect(pdf.status).toBe(200)
  expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-')
  for (const file of [excel, pdf]) expect(file.headers.get('X-Report-Generated-At')).toBe(snapshot.generatedAt)
  expect((await report(params)).sheets.operations.rows).toHaveLength(0)
  expect((await download('xlsx', '', params)).status).toBe(401)
  expect((await download('pdf', await login(payload, await createStudent(payload)))).status).toBe(403)
  expect((await download('pdf', await login(payload, await createAdmin(payload)))).status).toBe(409)
  expect((await download('pdf', token, params.replace('mask=1', 'mask=0'))).status).toBe(409)
  expect((await download('pdf', token, params.replace('from=2021-08-03', 'from=2021-08-01'))).status).toBe(409)
  const altered = structuredClone(snapshot)
  altered.sheets.operations.rows[0].cells[3] = 100
  expect((await download('pdf', token, params, altered)).status).toBe(409)
})

it('сверяет старую отметку по фактической дате, исключает тестовых и не удваивает оплату занятия', async () => {
  const params = 'from=2020-03-01&to=2020-03-31'
  const stream = await payload.create({ collection: 'tutoring-streams', data: {
    title: uid('archive'), program: 'nodejs', startsAt: '2020-03-03T17:00:00Z', status: 'archived', currentMeeting: 1,
  } })
  const member = (id: number) => payload.create({ collection: 'tutoring-participants', data: {
    student: id, stream: stream.id, active: true, currentMeeting: 1, paidAt: '2020-02-28T15:00:00Z',
  } })
  const real = await member(student.id)
  const test = await member(tester.id)
  const access = { collection: 'tutoring-participants' as const, id: real.id, user: admin, overrideAccess: false }
  const paid = { legacyPaymentState: 'paid' as const, legacyPaymentDay: '2020-03-01', legacyPaymentRubles: 123.45 }
  const unresolved = await report(params)
  expect(unresolved.pendingPayments).toContainEqual({ participant: real.id, marked: '2020-02-28', label: 'Ученик №' + student.id })
  expect(unresolved.pendingPayments.some(item => item.participant === test.id)).toBe(false)
  expect((await report(params + '&mask=1')).pendingPayments).toEqual([])
  expect(unresolved.sheets.operations.rows).toHaveLength(0)
  for (const data of [{ legacyPaymentState: 'paid' as const }, { ...paid, legacyPaymentDay: '2020-02-30' },
    { ...paid, legacyPaymentRubles: 0.001 }, { ...paid, legacyPaymentRubles: 0 }]) {
    await expect(payload.update({ ...access, data })).rejects.toThrow()
  }
  for (const invalid of [-1, 0, 0.001, 1000000000]) {
    await expect(payload.update({ ...access, data: { legacyPaymentRubles: invalid } })).rejects.toThrow()
  }
  await payload.update({ ...access, id: test.id, data: paid })
  await payload.update({ ...access, data: paid })
  const verified = await report(params)
  expect(verified.pendingPayments.some(item => item.participant === real.id)).toBe(false)
  expect(verified.sheets.pnl.rows.find(row => row.cells[0] === 'Менторство')?.cells.slice(1,3)).toEqual([12345,0])
  expect(verified.sheets.operations.rows).toHaveLength(1)
  expect(verified.sheets.operations.rows[0].cells[0]).toBe('2020-03-01')
  expect(verified.sheets.operations.rows[0].href).toBe('/admin/collections/tutoring-participants/' + real.id)
  await payload.create({ collection: 'tutoring-charges', data: {
    participant: real.id, meeting: 2, hourlyKopecks: 12345, minutes: 60, amountKopecks: 12345,
    status: 'paid', paidAt: '2020-02-29T21:05:00Z', updatedBy: admin.id,
  } })
  const duplicate = await report(params)
  expect(duplicate.sheets.operations.rows).toHaveLength(1)
  expect(duplicate.sheets.operations.rows[0].href).toContain('tutoring-charges')
  expect(duplicate.pendingPayments.some(item => item.participant === real.id)).toBe(true)
  await payload.update({ collection: 'tutoring-streams', id: stream.id, data: { isTest: true } })
  const control = await report(params)
  expect(control.sheets.operations.rows).toHaveLength(0)
  expect(control.pendingPayments.some(item => item.participant === real.id)).toBe(false)
  await payload.update({ collection: 'tutoring-streams', id: stream.id, data: { isTest: false } })
  expect((await report(params)).sheets.operations.rows).toHaveLength(1)
  const excluded = await payload.update({ ...access, data: { legacyPaymentState: 'excluded' } })
  expect(excluded.legacyPaymentDay).toBeNull()
  expect(excluded.legacyPaymentRubles).toBeNull()
  expect(excluded.paidAt).toBe(real.paidAt)
  expect((await report(params)).pendingPayments.some(item => item.participant === real.id)).toBe(false)
})
