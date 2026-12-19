import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createLocalReq, type Payload } from 'payload'

import { GET } from '@/app/api/manage/learning-analytics/route'
import { saveTrainerProgress } from '@/lib/trainer/save-progress'
import { courseDetail, coursesOverview } from '@/server/course-analytics'
import { median, type CourseDetail, type CoursesOverview } from '@/lib/learning-analytics'
import { createAdmin, createCourseTree, createStudent, createSumTask, getTestPayload, login, uid, type CourseTree, type TestUser } from '../helpers/payload'

let payload: Payload
let admin: TestUser
let adminToken: string
let fast: TestUser
let slow: TestUser
let idle: TestUser
let tester: TestUser
let tree: CourseTree
let spare: { id: number; title: string }
// Ученики других файлов с режимом «все курсы» видят и курсы этого теста: база общая на весь прогон.
let everyone = 0

const request = (query: string, auth = adminToken) => new Request(`http://lms.test/api/manage/learning-analytics?${query}`, { headers: { Authorization: `JWT ${auth}` } })
const overview = async (query = '') => {
  const response = await GET(request(query))
  expect(response.status).toBe(200)
  return response.json() as Promise<CoursesOverview>
}
const complete = (user: TestUser, lesson: number) => payload.create({ collection: 'user-progress', data: { user: user.id, lesson, isCompleted: true, completedAt: new Date().toISOString() } })
const grant = async (user: TestUser, relationTo: 'courses' | 'roadmaps', value: number) => payload.create({ collection: 'learning-access-grants', req: await createLocalReq({ user: admin }, payload), data: { user: user.id, target: { relationTo, value }, effect: 'allow', ruleKey: 'server-generated' } })

beforeAll(async () => {
  payload = await getTestPayload()
  admin = await createAdmin(payload)
  adminToken = await login(payload, admin)
  // Курс, к которому никто не получал назначения: его видят только ученики с режимом «все курсы».
  const probe = await createCourseTree(payload, { lessons: 1 })
  everyone = (await overview()).unopened.find((course) => course.id === probe.course.id)?.access ?? 0
  tree = await createCourseTree(payload, { lessons: 3 })
  // Курс другой карты в теме роадмапа в его программу не входит - как и у сертификата.
  const foreign = await createCourseTree(payload, { lessons: 2 })
  await payload.create({ collection: 'roadmap-nodes', data: { nodeId: uid('shared-node'), label: uid('Тема'), nodeType: 'topic', roadmap: tree.roadmap.id, positionX: 0, positionY: 0, sharedCourses: [foreign.course.id] } as never })
  const key = uid('spare')
  spare = await payload.create({ collection: 'courses', data: { title: `Нетронутый ${key}`, slug: `spare-${key}`, roadmap: tree.roadmap.id, isPublished: true } })
  await payload.create({ collection: 'lessons', data: { title: `Урок ${key}`, slug: `spare-lesson-${key}`, course: spare.id, isPublished: true, order: 1 } })
  fast = await createStudent(payload, { learningAccessMode: 'assigned' })
  slow = await createStudent(payload, { learningAccessMode: 'assigned' })
  idle = await createStudent(payload, { learningAccessMode: 'assigned' })
  tester = await createStudent(payload, { learningAccessMode: 'assigned', isTestStudent: true })
  for (const user of [fast, slow, tester]) await grant(user, 'courses', tree.course.id)
  await grant(idle, 'roadmaps', tree.roadmap.id)
  await complete(fast, tree.lessons[0].id)
  await complete(fast, tree.lessons[1].id)
  await complete(slow, tree.lessons[0].id)
  // Тестовый ученик прошёл всё - в аналитике его быть не должно.
  for (const lesson of tree.lessons) await complete(tester, lesson.id)
  await payload.create({ collection: 'lesson-learning-states', data: { user: slow.id, lesson: tree.lessons[1].id, lastViewedAt: new Date().toISOString(), lastVideoId: 'clip', positions: { clip: { seconds: 300, at: Date.now(), ended: true } } }, depth: 0 })
  await payload.create({ collection: 'comments', data: { lesson: tree.lessons[1].id, content: 'Не понял второй урок' } as never, user: slow, overrideAccess: false })
})

afterAll(async () => {
  for (const user of [fast, slow, idle, tester, admin]) if (user) await payload.delete({ collection: 'users', id: user.id })
})

describe('аналитика курсов и роадмапов', () => {
  it('курс: доступ, начали, закончили, медиана и урок, на котором стоят', async () => {
    const data = await overview(`roadmap=${tree.roadmap.id}`)
    const row = data.courses.find((course) => course.id === tree.course.id)
    expect(row).toMatchObject({ lessons: 3, access: 3 + everyone, started: 2, completed: 0, medianProgress: 50, questions: 1 })
    expect(row?.stuckAt).toMatchObject({ title: tree.lessons[1].title, href: `/lessons/${tree.lessons[1].slug}`, students: 1 })
    expect(row?.period.lessons).toBe(3)
    expect(data.unopened).toEqual([expect.objectContaining({ id: spare.id, access: 1 + everyone })])
  })

  it('роадмап считает программу целиком: с доступом, начали, медиана по всем с доступом', async () => {
    const data = await overview()
    const row = data.roadmaps.find((roadmap) => roadmap.id === tree.roadmap.id)
    expect(row).toMatchObject({ courses: 2, lessons: 4, access: 3 + everyone, started: 2, completed: 0 })
    // Прогресс по 4 урокам программы: 50%, 25%, у остальных с доступом 0%.
    expect(row?.medianProgress).toBe(median([50, 25, 0, ...Array<number>(everyone).fill(0)]))
  })

  it('прохождение всех уроков делает курс законченным', async () => {
    await complete(fast, tree.lessons[2].id)
    const row = (await overview(`roadmap=${tree.roadmap.id}`)).courses.find((course) => course.id === tree.course.id)
    expect(row).toMatchObject({ started: 2, completed: 1 })
    expect(row?.stuckAt?.title).toBe(tree.lessons[1].title)
  })

  it('курс по урокам: прошли, открывали, досмотрели видео, вопросы и место, где бросают', async () => {
    const response = await GET(request(`course=${tree.course.id}`))
    expect(response.status).toBe(200)
    const detail = await response.json() as CourseDetail
    expect(detail.started).toBe(2)
    expect(detail.lessons.map((lesson) => lesson.completed)).toEqual([2, 1, 1])
    expect(detail.lessons[1]).toMatchObject({ viewed: 1, videoEnded: 1, questions: 1, drop: true })
    expect(detail.lessons.filter((lesson) => lesson.drop)).toHaveLength(1)
  })

  it('ученику и чужим запросам отвечает ошибкой', async () => {
    expect((await GET(request('', await login(payload, slow)))).status).toBe(403)
    expect((await GET(request('course=abc'))).status).toBe(400)
    expect((await GET(request('course=999999999'))).status).toBe(404)
  })
})

it('отчёт по карте исключает необязательные уроки, но сохраняет их в разрезе курсов', async () => {
  const other = await createCourseTree(payload, { lessons: 1 })
  const extra = await payload.create({ collection: 'courses', data: { title: uid('Дополнение'), slug: uid('extra-course'), roadmap: other.roadmap.id, isPublished: true, isOptional: true } })
  const lesson = await payload.create({ collection: 'lessons', data: { title: uid('Дополнение'), slug: uid('extra-lesson'), course: extra.id, isPublished: true } })
  await grant(idle, 'roadmaps', other.roadmap.id)
  await complete(idle, lesson.id)
  const data = await overview(`roadmap=${other.roadmap.id}`)
  expect(data.roadmaps.find((item) => item.id === other.roadmap.id)).toMatchObject({ courses: 1, lessons: 1, started: 0, completed: 0 })
  expect(data.courses.find((item) => item.id === extra.id)).toMatchObject({ lessons: 1, started: 1, completed: 1 })
})

describe('участие в занятиях', () => {
  const view = (user: TestUser, lessonId: number, at: string) => payload.create({
    collection: 'learning-history-entries', overrideAccess: true,
    data: { user: user.id, kind: 'lesson_view', lessonId, at, key: uid('lesson-view') },
  })

  it('считает уникальных учеников с реальным открытием и показывает паузу только у последнего незавершённого урока', async () => {
    const course = await createCourseTree(payload, { lessons: 3 })
    const [one, two, three] = course.lessons
    const now = Date.parse('2026-12-19T15:00:00Z')
    for (const user of [slow, admin, tester]) {
      await view(user, one.id, '2026-12-10T09:00:00Z')
      await view(user, one.id, '2026-12-10T09:01:00Z')
      await view(user, two.id, '2026-12-12T15:00:00Z')
    }
    await view(fast, one.id, '2026-12-11T09:00:00Z')
    await view(fast, three.id, '2026-12-12T15:00:01Z')
    await view(idle, one.id, '2026-12-12T21:00:00Z')
    await view(idle, two.id, '2026-12-12T20:59:59Z')
    await payload.create({ collection: 'lesson-learning-states', data: { user: slow.id, lesson: one.id, lastViewedAt: '2026-12-10T09:01:00Z' } })

    const detail = await courseDetail(payload, course.course.id, 30, now)
    expect(detail?.started).toBe(3)
    expect(detail?.lessons.map((row) => row.period.opened)).toEqual([3, 2, 1])
    expect(detail?.lessons.map((row) => row.paused)).toEqual([0, 1, 0])
    const short = await courseDetail(payload, course.course.id, 7, now)
    expect(short?.lessons.map((row) => row.period.opened)).toEqual([1, 0, 0])
    expect(short?.lessons.map((row) => row.paused)).toEqual([0, 1, 0])
  })

  it('учитывает только текущие оценки учеников за период, без комментариев и персональных данных', async () => {
    const course = await createCourseTree(payload, { lessons: 1 })
    const lesson = course.lessons[0].id
    for (const user of [slow, fast, admin, tester]) {
      const row = await payload.create({ collection: 'lesson-feedback', data: { user: user.id, lesson, helpful: 'no', comment: 'Содержание личного комментария' } })
      if (user === fast) await payload.update({ collection: 'lesson-feedback', id: row.id, data: { helpful: 'yes' } })
    }
    await complete(fast, lesson)
    const result = await GET(request(`course=${course.course.id}&period=7`))
    expect(result.status).toBe(200)
    const detail = await result.json() as CourseDetail
    expect(detail.period).toBe(7)
    expect(detail.lessons[0].period).toMatchObject({ helpful: 1, unhelpful: 1, completed: 1 })
    expect(JSON.stringify(detail)).not.toContain('личного комментария')
    const later = await courseDetail(payload, course.course.id, 7, Date.now() + 10 * 86_400_000)
    expect(later?.lessons[0].period).toMatchObject({ helpful: 0, unhelpful: 0, completed: 0 })
  })

  it('возврат сравнивает соседние полные недели по Москве и ограничивается выбранной картой', async () => {
    const course = await createCourseTree(payload, { lessons: 1 })
    const lesson = course.lessons[0].id
    for (const user of [fast, slow, admin, tester]) await view(user, lesson, '2026-12-06T20:59:59Z')
    for (const user of [fast, admin, tester]) await view(user, lesson, '2026-12-06T21:00:00Z')
    await view(fast, lesson, '2026-12-06T21:01:00Z')
    await view(slow, tree.lessons[0].id, '2026-12-07T09:00:00Z')
    await view(slow, lesson, '2026-12-14T08:00:00Z')
    const result = await coursesOverview(payload, await createLocalReq({ user: admin }, payload), { period: 7, roadmap: course.roadmap.id }, Date.parse('2026-12-19T15:00:00Z'))
    expect(result.weeklyReturn.at(-1)).toEqual({ week: '2026-11-30', nextWeek: '2026-12-07', active: 2, returned: 1 })
    expect(result.courses.find((row) => row.id === course.course.id)?.started).toBe(2)
  })

  it('считает сдавших на проверку по ученикам и отделяет повторные ошибки от уже решённых задач', async () => {
    const task = await createSumTask(payload)
    const attempt = (user: TestUser, passed: boolean) => saveTrainerProgress({
      payload, user, task, language: 'js', code: 'example',
      result: { status: passed ? 'passed' : 'failed', tests: [], totalCount: 1, passedCount: passed ? 1 : 0, consoleOutput: [], totalMs: 1 },
    })
    for (const user of [fast, slow, tester]) {
      await attempt(user, false)
      await attempt(user, false)
    }
    await attempt(fast, true)
    const data = await overview('period=7')
    expect(data.practice.find((row) => row.title === task.title)).toMatchObject({ submitted: 2, unsolved: 1, repeated: 1 })
  })
})
