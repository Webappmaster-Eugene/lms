import { expect, test } from '@playwright/test'
import { CONTENT, USERS } from '../fixtures/data'
import { storageStateOf } from '../fixtures/env'

test.use({ storageState: storageStateOf('doer') })

const topic = `/trainer/${CONTENT.topic.slug}`

test('скелетон не превращает отсутствующий материал в HTTP 200', async ({ request }) => {
  for (const path of [
    '/courses/missing-course',
    // Покупки у тестового ученика нет, адрес буткемпа ему не раскрывается.
    `/courses/${CONTENT.bootcamp.slug}`,
    `/lessons/${CONTENT.draftLesson.slug}`,
    '/roadmaps/missing-roadmap',
    '/trainer/missing-topic',
    `${topic}/missing-task`,
    '/guides/missing-guide',
  ]) {
    const response = await request.get(path, { maxRedirects: 0 })
    expect(response.status(), path).toBe(404)
  }
})

test.describe('доступ к буткемпу', () => {
  test.use({ storageState: storageStateOf('admin') })

  test('старый адрес открытого буткемпа перенаправляет через HTTP', async ({ request }) => {
    const redirect = await request.get(`/courses/${CONTENT.bootcamp.slug}`, { maxRedirects: 0 })
    expect(redirect.status()).toBe(307)
    expect(redirect.headers().location).toContain(`/bootcamp/${CONTENT.bootcamp.slug}`)
  })
})

test('сервер отдаёт содержимое открытых материалов в HTML', async ({ request }) => {
  for (const [path, title] of [
    ['/', USERS.doer.firstName],
    ['/profile', USERS.doer.firstName],
    ['/certificates', 'Мои сертификаты'],
    ['/courses', 'Курсы'],
    ['/trainer', 'Тренажёр кода'],
    ['/trainer/tasks', 'Все задачи'],
    ['/guides', 'Гайды'],
    [`/courses/${CONTENT.course.slug}`, CONTENT.course.title],
    [`/lessons/${CONTENT.lessons[0].slug}`, CONTENT.lessons[0].title],
    [`/roadmaps/${CONTENT.roadmap.slug}`, CONTENT.roadmap.title],
    [`/guides/${CONTENT.guide.slug}`, CONTENT.guide.title],
    [topic, CONTENT.topic.title],
    [`${topic}/${CONTENT.task.slug}`, CONTENT.task.title],
  ]) {
    const response = await request.get(path, { maxRedirects: 0 })
    expect(response.status(), path).toBe(200)
    const html = await response.text()
    expect(html.match(/<h1\b[^>]*>(.*?)<\/h1>/s)?.[1], path).toContain(title)
  }
})
