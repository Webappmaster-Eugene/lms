import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { APP_URL, storageStateOf } from '../fixtures/env'

test('отчёты администратора, ручные расходы, выбор периода и оба формата выгрузки', async ({ browser }, testInfo) => {
  const admin = await browser.newContext({ storageState: storageStateOf('admin') })
  const student = await browser.newContext({ storageState: storageStateOf('student') })
  const endpoint = APP_URL + '/api/manage/reports'
  const entries = APP_URL + '/api/finance-entries'
  let created: number | undefined
  try {
    expect((await student.request.get(endpoint + '?format=pdf')).status()).toBe(403)
    expect((await student.request.get(entries)).status()).toBe(403)
    const page = await admin.newPage()
    await page.goto('/admin')
    await page.locator('.learning-engagement--dashboard').getByRole('link', { name: 'Отчёты и P&L' }).click()
    const content = page.locator('.reports')
    await expect(content.getByRole('heading', { name: 'Сводка' })).toBeVisible()
    await expect(content.getByRole('link', { name: 'Добавить доход или расход' })).toHaveAttribute('href', '/admin/collections/finance-entries/create')
    await content.getByRole('link', { name: 'Добавить доход или расход' }).click()
    await page.locator('#field-title').fill('Проверка рекламы')
    await page.locator('#field-category .rs__control').click()
    await page.locator('.rs__option', { hasText: 'Продвижение' }).first().click()
    await page.locator('#field-day').fill('2021-08-03')
    await page.locator('#field-amountRubles').fill('187.50')
    await page.getByRole('button', { name: 'Save' }).first().click()
    await expect(page).toHaveURL(/\/admin\/collections\/finance-entries\/\d+/)
    created = Number(new URL(page.url()).pathname.split('/').at(-1))
    await page.goto('/admin/reports')
    await content.getByLabel('С', { exact: true }).fill('2021-08-01')
    await content.getByLabel('По включительно').fill('2021-08-31')
    await content.getByRole('button', { name: 'Показать', exact: true }).click()
    await content.getByRole('button', { name: 'P&L', exact: true }).click()
    await expect(content.getByRole('row', { name: /Продвижение/ })).toContainText('187,50')
    await page.reload()
    await expect(content.getByRole('row', { name: /Продвижение/ })).toContainText('187,50')
    await content.getByLabel('Состав файла').selectOption('section')
    for (const [label, ext] of [['Скачать Excel', 'xlsx'], ['Скачать PDF', 'pdf']]) {
      const transfer = page.waitForEvent('download')
      await content.getByRole('button', { name: label }).click()
      const file = await transfer
      expect(file.suggestedFilename()).toBe(`mentorcareer-pnl-2021-08-01-2021-08-31.${ext}`)
      expect(await file.failure()).toBeNull()
    }
    await content.getByRole('button', { name: 'Операции', exact: true }).click()
    await expect(content.getByText('Проверка рекламы')).toBeVisible()
    await content.getByLabel('Скрыть имена и описания').check()
    await expect(content.getByRole('cell', { name: 'Продвижение' })).toBeVisible()
    await expect(content.getByText('Проверка рекламы')).toHaveCount(0)
    await content.getByRole('button', { name: 'Месяц', exact: true }).click()
    await content.getByRole('button', { name: 'Сводка', exact: true }).click()
    await expect(content.getByRole('heading', { name: 'Сводка' })).toBeVisible()
    for (const [width, theme] of [[1440,'light'], [390,'dark'], [320,'light']] as const) {
      await page.setViewportSize({ width, height: 920 })
      await page.evaluate(value => { document.documentElement.dataset.theme = value }, theme)
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      await content.screenshot({ path: testInfo.outputPath(`reports-${width}.png`) })
      const audit = await new AxeBuilder({ page }).include('.reports').withRules(['color-contrast','label','button-name','link-name']).analyze()
      expect(audit.violations).toEqual([])
    }
  } finally {
    if (created) await admin.request.patch(`${entries}/${created}`, { data: { voided: true } })
    await admin.close()
    await student.close()
  }
})
