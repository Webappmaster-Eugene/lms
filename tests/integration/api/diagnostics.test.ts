import { createLocalReq } from 'payload'
import { expect, it } from 'vitest'
import { sql } from '@payloadcms/db-postgres'
import { checkNextVideos, query } from '@/server/diagnostics/video'
import { diagnosticReport } from '@/server/diagnostics/data'
import { createAdmin, createCourseTree, createStudent, getTestPayload, uid } from '../helpers/payload'

it('видит закрытые темы только на выданной карте, не меняет доступы и не даёт читать отчёт ученику', async () => {
  const payload = await getTestPayload()
  const admin = await createAdmin(payload)
  const student = await createStudent(payload, { learningAccessMode: 'assigned' })
  const req = await createLocalReq({ user: admin }, payload)
  const tree = await createCourseTree(payload)
  const other = await createCourseTree(payload)
  const label = uid('cross')
  await payload.create({ collection: 'roadmap-nodes', data: {
    nodeId: uid('node'), label, nodeType: 'topic', roadmap: tree.roadmap.id,
    sharedCourses: [other.course.id], positionX: 0, positionY: 0,
  } })
  const grant = (relationTo: 'roadmaps' | 'courses', value: number) => payload.create({
    collection: 'learning-access-grants', req, data: { user: student.id, target: { relationTo, value }, effect: 'allow', ruleKey: 'server-generated' },
  })
  await expect(diagnosticReport(await createLocalReq({ user: student }, payload))).rejects.toThrow('Доступ запрещён')
  const problems = async () => (await diagnosticReport(req)).areas.flatMap(a => a.items)
    .filter(x => x.title.includes(label) && x.href.endsWith('user=' + student.id))
  expect(await problems()).toHaveLength(0)
  await grant('roadmaps', tree.roadmap.id)
  expect(await problems()).toHaveLength(1)
  await grant('courses', other.course.id)
  expect(await problems()).toHaveLength(0)
})

it('диагностика различает отсутствие проверки, сбой и восстановление, без общей аренды и утечки адреса', async () => {
  const payload = await getTestPayload()
  const admin = await createAdmin(payload)
  const req = await createLocalReq({ user: admin }, payload)
  const { lessons: [lesson] } = await createCourseTree(payload)
  const url = 'https://disk.yandex.com/d/' + uid('sample') + '/demo.mp4'
  const setVideo = (videoUrl: string) => payload.update({ collection: 'lessons', id: lesson.id, data: {
    description: 'Видео временно недоступно.', content: [{ blockType: 'video', title: 'Проба', videoUrl, displayMode: 'embed' }],
  } })
  await setVideo(url)
  const videoProblems = async () => (await diagnosticReport(req)).areas.flatMap(a => a.items).filter(x => x.href === '/lessons/' + lesson.slug)
  expect(await videoProblems()).toEqual([])
  const seen: string[] = []
  const check = () => checkNextVideos(payload, async value => {
    seen.push(value)
    return value === url ? 'unavailable' : 'ok'
  })
  await Promise.all([check(), check()])
  expect(seen.filter(x => x === url)).toHaveLength(1)
  const first = await videoProblems()
  expect(first).toHaveLength(1)
  expect(first[0].urgent).toBe(false)
  expect(JSON.stringify(await diagnosticReport(req))).not.toContain(url)
  const due = () => query(payload, sql`update video_checks set due_at=now()-interval '1 minute' where source=md5(${url})`)
  await due()
  await check()
  expect((await videoProblems())[0].urgent).toBe(true)
  await setVideo(url + '.new.mp4')
  expect(await videoProblems()).toEqual([])
  await setVideo(url)
  await due()
  await checkNextVideos(payload, async () => 'ok')
  expect(await videoProblems()).toEqual([])
})

it('отмечает поток без ставки только с реальным участником', async () => {
  const payload = await getTestPayload()
  const req = await createLocalReq({ user: await createAdmin(payload) }, payload)
  const group = await payload.create({ collection: 'tutoring-streams', data: {
    title: uid('audit'), program: 'nodejs', status: 'active', startsAt: '2021-08-03T17:00:00Z', currentMeeting: 1,
  } })
  const find = async () => (await diagnosticReport(req)).areas.flatMap(a => a.items).filter(x => x.href.endsWith('/tutoring-streams/' + group.id))
  const accounts: number[] = []
  try {
    for (const isTestStudent of [true, false]) {
      const student = await createStudent(payload, { isTestStudent })
      accounts.push(student.id)
      await payload.create({ collection: 'tutoring-participants', data: { student: student.id, stream: group.id, currentMeeting: 1, active: true } })
      expect(await find()).toHaveLength(isTestStudent ? 0 : 1)
    }
    await payload.update({ collection: 'tutoring-streams', id: group.id, data: { isTest: true } })
    expect(await find()).toHaveLength(0)
    await payload.update({ collection: 'tutoring-streams', id: group.id, data: { isTest: false, hourlyKopecks: 250000 } })
    expect(await find()).toEqual([])
  } finally {
    await payload.delete({ collection: 'tutoring-streams', id: group.id })
    for (const id of accounts) await payload.delete({ collection: 'users', id })
  }
})

it('показывает сбой оплаты и отсутствие платежа у зачисленного, исключает тестовые счета и снимает сигнал после сверки', async () => {
  const payload = await getTestPayload()
  const req = await createLocalReq({ user: await createAdmin(payload) }, payload)
  const email = uid('billing') + '@lms.test'
  const stamp = new Date().toISOString()
  const lead = await payload.create({ collection: 'bootcamp-leads', data: {
    program: 'nodejs', status: 'enrolled', email, submissionCount: 1, consentAt: stamp, consentVersion: '1', entryTaskToken: uid('entry'),
  } })
  await payload.create({ collection: 'bootcamp-enrollments', data: {
    lead: lead.id, email, firstName: 'Тест', lastName: 'Проверка', gitlabUsername: uid('user'), streamGroup: uid('stream'), status: 'done',
  } })
  const payment = (isTest: boolean) => payload.create({ collection: 'bootcamp-payments', data: {
    lead: lead.id, amountKopecks: 1122, method: 'robokassa', isTest, status: 'pending', failReturnAt: stamp,
  } })
  const test = await payment(true)
  const actual = await payment(false)
  const list = async () => (await diagnosticReport(req)).areas.flatMap(a => a.items).map(i => i.href)
  const entry = '/admin/collections/bootcamp-leads/' + lead.id
  const bill = '/admin/collections/bootcamp-payments/' + actual.id
  const issues = await list()
  expect(issues).toContain(entry)
  expect(issues).toContain(bill)
  expect(issues).not.toContain('/admin/collections/bootcamp-payments/' + test.id)
  await payload.update({ collection: 'bootcamp-leads', id: lead.id, data: { isTest: true } })
  const excluded = await list()
  expect(excluded).not.toContain(entry)
  expect(excluded).not.toContain(bill)
  await payload.update({ collection: 'bootcamp-leads', id: lead.id, data: { isTest: false } })
  await payload.update({ collection: 'bootcamp-payments', id: actual.id, data: { status: 'paid', paidAt: stamp } })
  expect(await list()).toContain(bill)
  await payload.update({ collection: 'bootcamp-leads', id: lead.id, data: { paidAt: stamp } })
  const after = await list()
  expect(after).not.toContain(entry)
  expect(after).not.toContain(bill)
})

it('отличает отсутствие входов и активность без завершений от тестовой учётки', async () => {
  const payload = await getTestPayload()
  const req = await createLocalReq({ user: await createAdmin(payload) }, payload)
  const student = await createStudent(payload)
  const test = await createStudent(payload, { isTestStudent: true })
  const idle = await createStudent(payload)
  await query(payload, sql`update users set created_at=now()-interval '16 days' where id=${idle.id}`)
  const today = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10)
  for (const user of [student, test]) {
    await payload.create({ collection: 'student-activity-days', context: { syncStudentAnalytics: true },
      data: { user: user.id, key: uid('activity'), day: today, minutes: 73, lessonsCompleted: 0, trainerSolved: 0 } })
  }
  const findings = (await diagnosticReport(req)).areas.flatMap(a => a.items)
  const issue = (id: number) => findings.find(i => i.href.includes('student-analytics?user=' + id + '&'))
  expect(issue(student.id)?.detail).toContain('без завершённых уроков')
  expect(issue(idle.id)?.detail).toContain('Нет активности')
  expect(issue(test.id)).toBeUndefined()
})
