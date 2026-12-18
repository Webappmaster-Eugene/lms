import { expect, it } from 'vitest'
import { createAdmin, createStudent, getTestPayload, login, rest } from '../helpers/payload'

it('отзыв отправляет только сам ученик, читает администратор, удаление аккаунта очищает ответ', async () => {
  const payload = await getTestPayload()
  const student = await createStudent(payload)
  const other = await createStudent(payload)
  const admin = await createAdmin(payload)
  const token = await login(payload, student)
  const teacher = await login(payload, admin)
  const path = '/platform-feedback'
  const body = { user: student.id, satisfaction: 5, ease: 3, recommendation: 0, suggestions: '  Конспекты  ' }
  expect((await rest('POST', path, { body })).status).toBeGreaterThanOrEqual(400)
  expect((await rest('POST', path, { body: { ...body, user: admin.id }, token: teacher })).status).toBe(403)
  expect((await rest('POST', path, { body: { ...body, user: other.id }, token })).status).toBe(403)
  for (const invalid of [{ satisfaction: 0 }, { ease: 1.5 }, { recommendation: 11 }, { obstacles: 'я'.repeat(1001) }]) {
    expect((await rest('POST', path, { body: { ...body, ...invalid }, token })).status).toBe(400)
  }
  expect((await rest('POST', path + '?depth=0', { body, token })).status).toBe(201)
  expect((await rest('POST', path, { body, token })).status).toBeGreaterThanOrEqual(400)
  const url = path + '?depth=0&where[user][equals]=' + student.id
  expect((await rest('GET', url, { token: await login(payload, other) })).status).toBe(403)
  const response = await rest('GET', url, { token: teacher })
  expect(response.json.docs).toMatchObject([{ ...body, suggestions: 'Конспекты' }])
  await payload.delete({ collection: 'users', id: student.id })
  expect((await rest('GET', url, { token: teacher })).json.totalDocs).toBe(0)
})
