import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { query } from '../fixtures/db'
import { CONTENT } from '../fixtures/data'
import { adminContext } from '../fixtures/accounts'
import { APP_URL, storageStateOf } from '../fixtures/env'

test('диагностика видна администратору и закрыта для ученика, в том числе по прямой ссылке', async ({ browser }, testInfo) => {
  const admin = await adminContext(browser)
  const student = await browser.newContext({ baseURL: APP_URL, storageState: storageStateOf('student') })
  let lesson: number | undefined
  const source = 'https://disk.yandex.com/d/diagnostic-' + Date.now() + '/test.mp4'
  try {
    const learner = await student.newPage()
    await learner.goto('/admin/diagnostics')
    await expect(learner).not.toHaveURL(/\/admin\/diagnostics$/)
    await expect(learner.locator('.diagnostics')).toHaveCount(0)
    expect((await student.request.get('/api/video-checks')).status()).toBe(403)
    const page = await admin.newPage()
    await page.goto('/admin/reports')
    await page.locator('.reports').getByRole('link', { name: 'Диагностика LMS' }).click()
    const content = page.locator('.diagnostics')
    await expect(content.getByRole('heading', { name: 'Диагностика LMS' })).toBeVisible()
    await expect(content.getByRole('heading', { level: 2 })).toHaveCount(5)
    await expect(content.getByText('Первые результаты ещё не получены')).toBeVisible()
    const [course] = (await (await admin.request.get('/api/courses?depth=0&where[slug][equals]=' + CONTENT.course.slug)).json()).docs
    const saved = await admin.request.post('/api/lessons', { data: {
      course: course.id, title: 'Пробный урок с недоступным видео', slug: 'probe-' + Date.now(), isPublished: true,
      order: 901, content: [{ blockType: 'video', title: 'Урок', videoUrl: source, displayMode: 'embed' }],
    } })
    expect(saved.ok()).toBe(true)
    const { doc } = await saved.json()
    lesson = doc.id
    await query(`insert into video_checks(source, due_at, checked_at, failures, result)
      values(md5($1),now()+interval '4 hours',now(),2,'unavailable')`, [source])
    await content.getByRole('button', { name: 'Обновить данные' }).click()
    await expect(content.getByRole('link', { name: /Пробный урок с недоступным видео/ })).toHaveAttribute('href', '/lessons/' + doc.slug)
    await expect(content.getByText('Приоритет')).toBeVisible()
    await expect(content.getByRole('heading', { name: 'Доступ к темам' })).toBeVisible()
    for (const [width, theme] of [[1440, 'light'], [375, 'dark'], [320, 'light']] as const) {
      await page.setViewportSize({ width, height: 900 })
      await page.evaluate(value => { document.documentElement.dataset.theme = value }, theme)
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      await content.screenshot({ path: testInfo.outputPath(`diagnostics-${width}.png`) })
      const audit = await new AxeBuilder({ page }).include('.diagnostics').withRules(['color-contrast', 'label', 'button-name', 'link-name']).analyze()
      expect(audit.violations).toEqual([])
    }
  } finally {
    if (lesson) {
      await admin.request.delete('/api/lessons/' + lesson)
      await query('delete from video_checks where source=md5($1)', [source])
    }
    await admin.close()
    await student.close()
  }
})
