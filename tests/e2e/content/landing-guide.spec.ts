import { expect, test, type Locator, type Page } from '@playwright/test'

import { LANDING_URL, LANDING_USE } from '../fixtures/env'

test.use(LANDING_USE)

for (const width of [390, 1440]) {
  test(`обе программы доступны из инструкции и друг у друга при ширине ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    const chooser = page.getByRole('navigation', { name: 'Выбор буткемпа' })
    const node = '/bootcamp/nodejs/'
    const react = '/bootcamp/react-next/'
    await page.goto('/')
    for (const path of [node, react]) {
      await expect(chooser.locator(`a[href="${path}"]`)).toBeVisible()
    }
    await chooser.getByText('Буткемпы').click()
    await expect(page).toHaveURL(new URL('/bootcamp/', LANDING_URL).href)
    for (const path of [node, react]) {
      await expect(page.locator(`main a[href="${path}program/"]`)).toBeVisible()
    }
    await page.getByRole('link', { name: 'Буткемп Node.js', exact: true }).click()
    await expect(chooser.locator('[aria-current="page"]')).toHaveAttribute('href', node)
    await chooser.getByText('React + Next.js').click()
    await expect(chooser.locator('[aria-current="page"]')).toHaveAttribute('href', react)
    await expect(page.locator('#apply')).toContainText('Сейчас набор ещё не открыт')
    await expect(page.locator('[data-lead-form]')).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Задать вопрос в Telegram' })).toBeVisible()
    await expect(chooser.locator(`a[href="${node}"]`)).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  })
}

test('инструкция ссылается на платформу и сайт автора, сохраняя учебное содержание', async ({ page }) => {
  await page.goto('/')
  const external = await page.locator('a[href^="https:"]').evaluateAll(links => links.map(link => new URL((link as HTMLAnchorElement).href).origin))
  expect(new Set(external)).toEqual(new Set(['https://learn.mentorcareer.ru', 'https://nadtocheev.ru']))
  await expect(page.locator('header a[href="https://nadtocheev.ru"]')).toBeVisible()
  await expect(page.locator('footer a[href="https://nadtocheev.ru"]')).toBeVisible()
  const text = await page.locator('body').innerText()
  expect(text).not.toMatch(/Надточеев|оплата после|до оффера|записаться на|лет опыта/i)
  expect(text).not.toMatch(/Ctrl|⌘|горячие клавиши/i)
  expect(await page.locator('img[src^="/guide/"]').count()).toBeGreaterThanOrEqual(10)
  await expect(page.getByText('Зелёные тесты после «Запустить» ещё не означают зачёт. Всегда завершайте решение успешной отправкой на сервер.')).toBeVisible()
})

// Робокасса проверяет сайт магазина с корня info.mentorcareer.ru: оттуда должен вести путь к услуге, оплате с возвратом и политике.
test('с главной есть путь к буткемпу, условиям оплаты и политике данных', async ({ page }) => {
  await page.goto('/')
  for (const href of ['/bootcamp/nodejs/', '/bootcamp/nodejs/payment/', '/privacy/']) {
    await expect(page.locator(`footer a[href="${href}"]`)).toBeVisible()
  }
})

test('шаги выбираются с экрана, показ можно остановить, увеличение закрывается с возвратом фокуса', async ({ page }) => {
  await page.goto('/#trainer')
  const guide = page.locator('#trainer [data-walkthrough]')
  const step = guide.getByRole('button', { name: 'Шаг 3: Получите зачёт: «Отправить»' })
  await step.click()
  await expect(step).toHaveAttribute('aria-pressed', 'true')
  await expect(guide.locator('[data-step="2"]')).toHaveAttribute('data-active', 'true')
  await guide.getByRole('button', { name: 'Показать шаги' }).click()
  await expect(guide.getByRole('button', { name: 'Остановить' })).toHaveAttribute('aria-pressed', 'true')
  await guide.getByRole('button', { name: 'Остановить' }).click()
  await expect(guide.getByRole('button', { name: 'Показать шаги' })).toHaveAttribute('aria-pressed', 'false')
  const zoom = guide.getByRole('button', { name: 'Увеличить' })
  await zoom.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('dialog').locator('img')).toHaveAttribute('src', /trainer\.webp$/)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).not.toBeVisible()
  await expect(zoom).toBeFocused()
})

test('показ шагов сразу приближает первый шаг, сам переходит дальше и в конце возвращает общий вид', async ({ page }) => {
  await page.clock.install()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  // На телефоне показа шагов нет, его заменяет листание: см. тест ниже.
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#trainer')
  const guide = page.locator('#trainer [data-walkthrough]')
  const label = guide.locator('[data-tour-label]')
  const canvas = guide.locator('.screen-canvas')
  await expect(canvas).toHaveCSS('transform', 'none')
  await guide.getByRole('button', { name: 'Показать шаги' }).click()
  await expect(label).toHaveText('Шаг 1 из 3 · Прочитайте условие и тесты')
  await expect(canvas).not.toHaveCSS('transform', 'none')
  await page.clock.runFor(9_000)
  await expect(label).toHaveText('Шаг 2 из 3 · Проверьте код: «Запустить»')
  await expect(guide.locator('[data-step="1"]')).toHaveAttribute('data-active', 'true')
  await page.clock.runFor(20_000)
  await expect(guide.getByRole('button', { name: 'Показать шаги' })).toHaveAttribute('aria-pressed', 'false')
  await expect(guide.locator('[data-step="2"]')).toHaveAttribute('data-active', 'true')
  await expect(label).toHaveText('Показываем на экране')
  await expect(canvas).toHaveCSS('transform', 'none')
})

/** Проводит мышью по кадру по горизонтали: те же pointer-события, что и от пальца. */
async function swipe(page: Page, frame: Locator, dx: number, dy = 0) {
  const box = await frame.boundingBox()
  if (!box) throw new Error('кадр скриншота не на экране')
  // Не из центра: там метка активного шага.
  const x = box.x + box.width / 2 - dx / 2
  const y = box.y + box.height * 0.25
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 6 })
  await page.mouse.up()
}

test('на телефоне снимок сразу крупно у первого шага, шаги листаются кнопками и пальцем', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#trainer')
  const guide = page.locator('#trainer [data-walkthrough]')
  const canvas = guide.locator('.screen-canvas')
  const frame = guide.locator('.screen-image')
  const count = guide.locator('[data-focus-count]')
  await expect(guide).toHaveClass(/focus-mode/)
  await expect(count).toHaveText('Шаг 1 из 3')
  await expect(canvas).not.toHaveCSS('transform', 'none')
  await expect(guide.getByRole('button', { name: 'Шаг 1: Прочитайте условие и тесты' })).toHaveAttribute('aria-pressed', 'true')
  await expect(guide.getByRole('button', { name: 'Показать шаги' })).toBeHidden()
  await expect(guide.getByRole('button', { name: 'Назад' })).toHaveAttribute('aria-disabled', 'true')
  // Под кадром только текст активного шага.
  await expect(guide.locator('[data-step="0"] p')).toBeVisible()
  await expect(guide.locator('[data-step="1"] p')).toBeHidden()
  // Снимок в 3/4 исходного размера, а не сжат целиком до ширины экрана.
  const scale = await canvas.evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).a * element.clientWidth / 1440)
  expect(scale).toBeCloseTo(0.75, 2)
  // Метка активного шага по центру кадра.
  const [spot, box] = await Promise.all([guide.locator('[data-hotspot="0"]').boundingBox(), frame.boundingBox()])
  expect(Math.abs((spot?.x ?? 0) + (spot?.width ?? 0) / 2 - ((box?.x ?? 0) + (box?.width ?? 0) / 2))).toBeLessThan(2)

  await guide.getByRole('button', { name: 'Дальше' }).click()
  await expect(count).toHaveText('Шаг 2 из 3')
  await expect(guide.getByRole('button', { name: 'Шаг 2: Проверьте код: «Запустить»' })).toHaveAttribute('aria-pressed', 'true')
  await expect(guide.locator('.guide-status')).toHaveText('Шаг 2 из 3: Проверьте код: «Запустить»')
  await expect(guide.locator('[data-step="1"] p')).toBeVisible()

  await swipe(page, frame, -120)
  await expect(count).toHaveText('Шаг 3 из 3')
  await expect(guide.getByRole('button', { name: 'Дальше' })).toHaveAttribute('aria-disabled', 'true')
  await swipe(page, frame, 120)
  await expect(count).toHaveText('Шаг 2 из 3')
  // Короткое и вертикальное движение - не листание.
  await swipe(page, frame, -20)
  await swipe(page, frame, -50, 120)
  await expect(count).toHaveText('Шаг 2 из 3')

  const full = guide.getByRole('button', { name: 'Весь экран' })
  await full.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  const scroller = dialog.locator('.dialog-image-scroll')
  // Окно открыто крупно у метки шага, а не в левом верхнем углу снимка.
  await expect.poll(() => scroller.evaluate((element) => element.scrollLeft + element.scrollTop)).toBeGreaterThan(0)
  expect(await scroller.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true)
  await dialog.getByRole('button', { name: 'Целиком' }).click()
  await expect(dialog.getByRole('button', { name: 'Крупно' })).toBeVisible()
  expect(await scroller.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(full).toBeFocused()

  // Поворот в широкий экран возвращает обычный вид.
  await page.setViewportSize({ width: 1024, height: 768 })
  await expect(guide).not.toHaveClass(/focus-mode/)
  await expect(canvas).toHaveCSS('transform', 'none')
  await expect(guide.getByRole('button', { name: 'Показать шаги' })).toBeVisible()
})

test('на телефоне статичный скриншот открывается касанием, горизонтальной прокрутки нет', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/#courses')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  const figure = page.locator('#courses figure.extra-screen')
  await figure.locator('img').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('dialog').locator('img')).toHaveAttribute('src', /course\.webp$/)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(figure.getByRole('button', { name: 'Увеличить' })).toBeFocused()
})

test('чек-лист сохраняется после перезагрузки и не отправляет результат в LMS', async ({ page }) => {
  await page.goto('/#checklist')
  const writes: string[] = []
  page.on('request', request => {
    if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.url())
  })
  await page.getByRole('checkbox', { name: 'Войти в свой аккаунт', exact: true }).check()
  await page.reload()
  await expect(page.getByRole('checkbox', { name: 'Войти в свой аккаунт', exact: true })).toBeChecked()
  await expect(page.locator('.checklist-progress')).toHaveText('Выполнено 1 из 6')
  expect(writes).toEqual([])
})

test('мобильная версия не прокручивается по горизонтали, все разделы доступны без JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 375, height: 812 } })
  const page = await context.newPage()
  await page.goto(LANDING_URL)
  await expect(page.getByRole('heading', { name: 'Напишите код, проверьте и отправьте решение' })).toBeVisible()
  await expect(page.locator('#trainer .screen-steps')).toContainText('Отправьте решение на сервер')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.locator('#faq summary').filter({ hasText: 'Тесты зелёные, а задача не засчитана?' }).click()
  await expect(page.locator('#faq details[open]')).toContainText('Для зачёта нажмите «Отправить»')
  await context.close()
})


test('оглавление ищет раздел, показывает пустой результат и очищает поиск после перехода', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  const search = page.getByRole('searchbox', { name: 'Найти раздел инструкции' })
  const nav = page.getByRole('navigation', { name: 'Оглавление инструкции' })
  await search.fill('неизвестный раздел')
  await expect(page.getByText('Ничего не найдено. Попробуйте другое название.')).toBeVisible()
  await expect(nav.locator('a:visible')).toHaveCount(0)
  await search.fill('код')
  await expect(nav.locator('a:visible')).toHaveCount(1)
  await search.press('Enter')
  await expect(page).toHaveURL(/#trainer$/)
  await expect(search).toHaveValue('')
  await expect(nav.locator('a:visible')).toHaveCount(13)
})

test('мобильное оглавление доступно из середины инструкции и сворачивается после перехода', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#trainer')
  const contents = page.locator('.contents details')
  const summary = contents.locator('summary').first()
  await expect(summary).toBeInViewport()
  await expect(page.locator('[data-current-section]')).toHaveText('Практика в тренажёре')
  await summary.click()
  await expect(contents).toHaveAttribute('open', '')
  await page.getByRole('navigation', { name: 'Оглавление инструкции' }).getByRole('link', { name: 'Частые вопросы', exact: true }).click()
  await expect(page).toHaveURL(/#faq$/)
  await expect(contents).not.toHaveAttribute('open', '')
  await expect(page.locator('#faq h2')).toBeInViewport()
  await expect(page.locator('#faq h2')).toBeFocused()
})
