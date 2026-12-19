import { beforeAll, expect, it } from 'vitest'
import type { Payload } from 'payload'

import { PUT } from '@/app/api/lesson-feedback/rate/route'
import { createAdmin, createCourseTree, createStudent, getTestPayload, login, rest, type CourseTree, type TestUser } from '../helpers/payload'

let payload: Payload
let tree: CourseTree
let student: TestUser
let token: string

beforeAll(async () => {
  payload = await getTestPayload()
  tree = await createCourseTree(payload, { lessons: 4 })
  student = await createStudent(payload)
  token = await login(payload, student)
})

function rate(data: Record<string, unknown>, auth = token, headers: Record<string, string> = {}) {
  return PUT(new Request('http://lms.test/api/lesson-feedback/rate', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: 'JWT ' + auth } : {}), ...headers },
    body: JSON.stringify({ lessonId: tree.lessons[0].id, expectedUserId: student.id, helpful: 'yes', ...data }),
  }))
}

it('только свой аккаунт ученика, текущий урок и корректная оценка', async () => {
  const admin = await createAdmin(payload)
  expect((await rate({}, '')).status).toBe(401)
  expect((await rate({ expectedUserId: admin.id }, await login(payload, admin))).status).toBe(403)
  expect((await rate({ expectedUserId: admin.id })).status).toBe(403)
  const cookie = 'payload-token=' + token
  // Payload отклоняет cookie с чужим Origin ещё в payload.auth(). Токен проверяет сам маршрут.
  expect((await rate({}, '', { cookie, origin: 'https://other.test' })).status).toBe(401)
  expect((await rate({}, token, { origin: 'https://other.test' })).status).toBe(403)
  expect((await rate({}, '', { cookie, origin: 'http://lms.test', authorization: 'broken' })).status).toBe(401)
  for (const bad of [{ user: admin.id }, { id: 1 }, { helpful: 'maybe' }, { comment: 123 }, { comment: 'я'.repeat(1001) }, { lessonId: 1.5 }]) {
    expect((await rate(bad)).status).toBe(400)
  }
  expect((await rate({ comment: 'а'.repeat(5000) })).status).toBe(413)
  expect((await rate({ lessonId: 2_000_000_000 })).status).toBe(404)
  expect((await payload.count({ collection: 'lesson-feedback', where: { user: { equals: student.id } } })).totalDocs).toBe(0)
})

it('сохраняет только последний ответ, даже при параллельной отправке, без прогресса и уведомлений', async () => {
  const first = await Promise.all([rate({ helpful: 'no' }), rate({ helpful: 'yes' })])
  expect(first.map(r => r.status)).toEqual([200, 200])
  const where = { user: { equals: student.id }, lesson: { equals: tree.lessons[0].id } }
  const current = async () => (await payload.find({ collection: 'lesson-feedback', where, depth: 0 })).docs
  const saved = await rate({ helpful: 'no', comment: '   Пример устарел   ' }, '', {
    cookie: 'payload-token=' + token, origin: 'http://lms.test',
  })
  expect(saved.status).toBe(200)
  expect(saved.headers.get('Cache-Control')).toBe('private, no-store')
  expect(await saved.json()).toEqual({ helpful: 'no', comment: 'Пример устарел' })
  const before = await current()
  expect(before).toMatchObject([{ user: student.id, lesson: tree.lessons[0].id, helpful: 'no', comment: 'Пример устарел' }])
  await rate({ helpful: 'no' })
  expect(await current()).toEqual(before)
  expect(await (await rate({ helpful: 'yes' })).json()).toEqual({ helpful: 'yes', comment: 'Пример устарел' })
  await rate({ comment: '   ' })
  expect(await current()).toMatchObject([{ id: before[0].id, helpful: 'yes', comment: null }])
  for (const collection of ['user-progress', 'lesson-learning-states', 'points-transactions', 'user-achievements', 'certificates', 'notifications'] as const) {
    expect((await payload.count({ collection, where: { user: { equals: student.id } } })).totalDocs, collection).toBe(0)
  }
})

it('REST не обходит маршрут, чужой отзыв не виден, отзыв удаляется с уроком', async () => {
  const lesson = tree.lessons[1].id
  const other = await login(payload, await createStudent(payload))
  const path = '/lesson-feedback?depth=0&where[lesson][equals]=' + lesson
  expect((await rate({ lessonId: lesson })).status).toBe(200)
  const mine = await rest('GET', path, { token })
  expect(mine.json.docs).toMatchObject([{ user: student.id, lesson }])
  expect((await rest('GET', path, { token: other })).json.docs).toEqual([])
  expect((await rest('POST', '/lesson-feedback', { token, body: { user: student.id, lesson, helpful: 'yes' } })).status).toBe(403)
  const id = (mine.json.docs as { id: number }[])[0].id
  expect((await rest('PATCH', '/lesson-feedback/' + id, { token, body: { helpful: 'no' } })).status).toBe(403)
  expect((await rest('DELETE', '/lesson-feedback/' + id, { token })).status).toBe(403)
  await payload.delete({ collection: 'lessons', id: lesson })
  expect((await payload.count({ collection: 'lesson-feedback', where: { lesson: { equals: lesson } } })).totalDocs).toBe(0)
})

it('закрытый или снятый с публикации урок оценивать нельзя, удаление аккаунта очищает отзыв', async () => {
  const lessonId = tree.lessons[2].id
  const reader = await createStudent(payload)
  const readerToken = await login(payload, reader)
  const data = { lessonId, expectedUserId: reader.id }
  const restricted = await createStudent(payload, { learningAccessMode: 'assigned' })
  expect((await rate({ lessonId, expectedUserId: restricted.id }, await login(payload, restricted))).status).toBe(404)
  expect((await rate(data, readerToken)).status).toBe(200)
  await payload.update({ collection: 'lessons', id: lessonId, data: { isPublished: false } })
  expect((await rate({ ...data, helpful: 'no' }, readerToken)).status).toBe(404)
  expect((await rest('GET', '/lesson-feedback?depth=0', { token: readerToken })).json.docs).toEqual([])
  const where = { user: { equals: reader.id } }
  expect((await payload.find({ collection: 'lesson-feedback', where, depth: 0 })).docs).toMatchObject([{ helpful: 'yes' }])
  await payload.delete({ collection: 'users', id: reader.id })
  expect((await payload.count({ collection: 'lesson-feedback', where })).totalDocs).toBe(0)
})
