import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { adminContext, createAccount, deleteAccount } from '../fixtures/accounts'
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
    const dashboard = page.locator('.learning-engagement--dashboard')
    await expect(dashboard.getByLabel('Показатели обучения')).toBeVisible()
    await dashboard.getByRole('link', { name: 'Отчёты и P&L' }).click()
    await expect(page).toHaveURL(/\/admin\/reports(?:\?|$)/)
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
    await expect(content.getByText(/^Сформирован .* МСК$/)).toBeVisible()
    const changed = await admin.request.patch(`${entries}/${created}`, { data: { amountRubles: 234.56 } })
    expect(changed.ok()).toBe(true)
    await content.getByLabel('Состав файла').selectOption('section')
    const stamps = new Set<string>()
    for (const [label, ext] of [['Скачать Excel', 'xlsx'], ['Скачать PDF', 'pdf']]) {
      const response = page.waitForResponse(r => r.url().startsWith(endpoint) && r.request().method() === 'POST')
      const transfer = page.waitForEvent('download')
      await content.getByRole('button', { name: label }).click()
      const exportResult = await response
      expect(exportResult.ok()).toBe(true)
      const stamp = exportResult.headers()['x-report-generated-at']
      expect(stamp).toBeTruthy()
      expect(exportResult.request().postDataJSON().generatedAt).toBe(stamp)
      stamps.add(stamp)
      const file = await transfer
      expect(file.suggestedFilename()).toBe(`mentorcareer-pnl-2021-08-01-2021-08-31.${ext}`)
      expect(await file.failure()).toBeNull()
    }
    expect(stamps.size).toBe(1)
    await expect(content.getByRole('row', { name: /Продвижение/ })).toContainText('187,50')
    await content.getByRole('button', { name: 'Обновить отчёт', exact: true }).click()
    await expect(content.getByRole('row', { name: /Продвижение/ })).toContainText('234,56')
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

test('сверка старого поступления из P&L сохраняет отдельную сумму и день в карточке участника', async ({ browser }) => {
  const admin = await adminContext(browser)
  const { request } = admin
  const learner = await createAccount(request)
  let streamId: number | undefined
  try {
    const stream = await request.post('/api/tutoring-streams', { data: {
      program: 'nodejs', title: 'Сверка ' + Date.now(), startsAt: '2021-08-03T17:00:00Z', status: 'archived', currentMeeting: 1,
    } })
    expect(stream.ok()).toBe(true)
    streamId = (await stream.json()).doc.id
    const enrolled = await request.post('/api/tutoring-participants', { data: {
      student: learner.id, stream: streamId, active: false, currentMeeting: 1, paidAt: '2021-08-03T17:00:00Z',
    } })
    expect(enrolled.ok()).toBe(true)
    const participant = (await enrolled.json()).doc.id
    const page = await admin.newPage()
    const url = '/admin/reports?from=2021-07-01&to=2021-07-31&section=pnl'
    await page.goto(url)
    await page.locator('.reports__review summary').click()
    await page.locator(`.reports__review a[href="/admin/collections/tutoring-participants/${participant}"]`).click()
    await page.locator('#field-legacyPaymentState .rs__control').click()
    await page.locator('.rs__option', { hasText: 'Подтверждена отдельная оплата' }).first().click()
    await page.locator('#field-legacyPaymentDay').fill('2021-07-29')
    await page.locator('#field-legacyPaymentRubles').fill('2500.77')
    const save = page.waitForResponse(r => r.url().includes(`/api/tutoring-participants/${participant}`) && r.request().method() === 'PATCH')
    await page.getByRole('button', { name: 'Save' }).first().click()
    expect((await save).ok()).toBe(true)
    await page.goto(url)
    await expect(page.locator('.reports').getByRole('row', { name: /Менторство/ })).toContainText('2 500,77')
    await expect(page.locator(`.reports__review a[href="/admin/collections/tutoring-participants/${participant}"]`)).toHaveCount(0)
  } finally {
    if (streamId) await request.delete(`/api/tutoring-streams/${streamId}`)
    await deleteAccount(request, learner)
    await admin.close()
  }
})
