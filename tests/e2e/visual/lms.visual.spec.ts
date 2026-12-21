import { test } from '@playwright/test'

import { CONTENT, USERS } from '../fixtures/data'
import { query } from '../fixtures/db'
import { storageStateOf } from '../fixtures/env'
import { snap, useTheme, WIDTHS, type Theme } from './stabilize'

/**
 * Скриншоты платформы: ключевые страницы × 375/1440 × светлая/тёмная тема.
 * Данные — фиксированный сид, студент без прогресса (состояние меняет только
 * отдельный пользователь e2e-сценариев). Эталоны — только из Linux-контейнера.
 */
test.skip(process.platform !== 'linux', 'эталоны сняты в контейнере Playwright — запускайте pnpm test:visual')

const PUBLIC: [string, string][] = [
  ['login', '/login'],
  ['forgot-password', '/forgot-password'],
]

const INNER: [string, string][] = [
  ['dashboard', '/'],
  ['courses', '/courses'],
  ['course', `/courses/${CONTENT.course.slug}`],
  ['lesson', `/lessons/${CONTENT.lessons[0].slug}`],
  ['trainer', '/trainer'],
  ['trainer-topic', `/trainer/${CONTENT.topic.slug}`],
  ['trainer-task', `/trainer/${CONTENT.topic.slug}/${CONTENT.task.slug}`],
  ['roadmaps', '/roadmaps'],
  ['leaderboard', '/leaderboard'],
  ['profile', '/profile'],
  ['help', '/help'],
  ['contacts', '/contacts'],
  ['certificates', '/certificates'],
  ['notes', '/notes'],
  ['questions', '/questions'],
  ['saved', '/saved'],
  ['guides', '/guides'],
  ['guide', `/guides/${CONTENT.guide.slug}`],
]

// Четыре состояния главной в эталонах: новый ученик, два возвращения и две минуты.
// Время, потраченное другими тестами, не должно переходить в новый день на диаграмме.
async function prepareDashboard(minutes: number) {
  const [student] = await query<{ id: number }>(
    "select id from users where email=$1 and current_database() ~ '^lms_e2e_[0-9]+$'", [USERS.student.email],
  )
  if (!student) throw new Error('В одноразовой базе нет ученика для скриншота')
  await query('delete from student_activity_days where user_id=$1', [student.id])
  await query('delete from lesson_learning_states where user_id=$1', [student.id])
  if (!minutes) return
  await query(`with state as (
    insert into lesson_learning_states (user_id,lesson_id,last_viewed_at)
      select $1,id,now() from lessons where slug=$2 returning user_id
    ) insert into student_activity_days (key,user_id,day,minutes)
      select 'visual-week-' || user_id,user_id,(now() at time zone 'Europe/Moscow')::date::text,$3 from state`,
    [student.id, CONTENT.lessons[0].slug, minutes])
}

for (const theme of ['light', 'dark'] as Theme[]) {
  for (const width of WIDTHS) {
    test.describe(`${theme} ${width}px`, () => {
      test.use({ viewport: { width, height: 900 } })

      for (const [name, path] of PUBLIC) {
        test(name, async ({ page }) => {
          await useTheme(page, theme)
          await page.goto(path)
          await snap(page, `${name}-${theme}-${width}`)
        })
      }

      test.describe('студент', () => {
        test.use({ storageState: storageStateOf('student') })

        for (const [name, path] of INNER) {
          test(name, async ({ page }) => {
            await useTheme(page, theme)
            if (name === 'dashboard') {
              const minutes = (theme === 'dark' ? 1 : 0) + (width === 1440 ? 1 : 0)
              await prepareDashboard(minutes)
            }
            await page.goto(path)
            await snap(page, `${name}-${theme}-${width}`)
          })
        }

        test('404', async ({ page }) => {
          await useTheme(page, theme)
          await page.goto('/no-such-page')
          await snap(page, `not-found-${theme}-${width}`)
        })
      })
    })
  }
}
