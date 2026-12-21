import { expect, test } from '@playwright/test'
import { adminContext, createAccount, deleteAccount } from '../fixtures/accounts'
import { CONTENT } from '../fixtures/data'

test('новый ученик входит, проходит все уроки и получает сертификат с телефона', async ({ browser }) => {
  test.setTimeout(150_000)
  const admin = await adminContext(browser)
  const account = await createAccount(admin.request, { firstName: 'Алексей', lastName: 'Учеников' })
  const learner = await browser.newContext({ viewport: { width: 375, height: 812 }, storageState: { cookies: [], origins: [] } })
  try {
    const page = await learner.newPage()
    await page.goto('/courses')
    await expect(page).toHaveURL(/\/login\?redirect=/)
    await page.getByLabel('Email').fill(account.email)
    await page.getByLabel('Пароль').fill(account.password)
    await page.getByRole('button', { name: 'Войти' }).click()
    await expect(page).toHaveURL(/\/courses$/)
    await page.getByRole('main').getByRole('link', { name: new RegExp(CONTENT.course.title) }).first().click()
    await expect(page.getByRole('heading', { name: CONTENT.course.title, level: 1 })).toBeVisible()
    for (const [index, lesson] of CONTENT.lessons.entries()) {
      await page.getByRole('main').locator(`a[href="/lessons/${lesson.slug}"]:visible`).last().click()
      await expect(page.getByRole('heading', { name: lesson.title, level: 1 })).toBeVisible()
      const done = page.getByRole('button', { name: 'Отметить пройденным' })
      await done.scrollIntoViewIfNeeded()
      await done.click()
      await expect(page.getByRole('button', { name: 'Урок пройден' })).toBeVisible()
      await page.reload()
      await expect(page.getByRole('button', { name: 'Урок пройден' })).toBeVisible()
      const contents = page.getByRole('button', { name: 'Показать содержание' })
      await expect(contents).toContainText(`${index + 1}/${CONTENT.lessons.length}`)
      await contents.click()
      await expect(page.getByRole('progressbar', { name: 'Прогресс курса' })).toHaveAttribute('aria-valuenow', String(Math.round((index + 1) * 100 / CONTENT.lessons.length)))
      await page.keyboard.press('Escape')
      await expect(contents).toHaveAttribute('aria-expanded', 'false')
    }
    await page.goto('/certificates')
    await page.getByRole('link', { name: new RegExp(`${CONTENT.course.title}.*Курс`) }).click()
    await expect(page.getByRole('heading', { name: account.name, level: 1 })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Скачать PDF' })).toBeVisible()
  } finally {
    await learner.close()
    await deleteAccount(admin.request, account)
    await admin.close()
  }
})
