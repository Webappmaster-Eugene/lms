import { confirmEnrollmentIdentity } from '@/server/enrollment-identity'
import { beforeAll, describe, expect, it } from 'vitest'
import type { CollectionSlug, Payload } from 'payload'

import type { User } from '@/payload-types'
import { buildFixtureContext, cleanupTutoringFixture, tutoringFileForCreate, makeValid, VALID, type FixtureContext } from '../helpers/fixtures'
import { createAdmin, createStudent, createSumTask, getTestPayload, login, rest, uid, type TestUser } from '../helpers/payload'

/**
 * Контроль доступа на настоящем Local API с `overrideAccess: false` — так же,
 * как Payload проверяет REST, GraphQL и админку. Матрица ниже — спецификация
 * прав: изменение `access` в коллекции без правки матрицы роняет тест.
 */
type Who = 'anon' | 'owner' | 'other' | 'admin'
// published — опубликованное видит любой вошедший, черновики — только админ
type Rule = 'student' | 'public' | 'auth' | 'published' | 'own' | 'admin' | 'nobody' | 'member'

type Matrix = { create: Rule; read: Rule; update: Rule; delete: Rule }

const CONTENT: Matrix = { create: 'admin', read: 'auth', update: 'admin', delete: 'admin' }
const PUBLISHABLE: Matrix = { ...CONTENT, read: 'published' }

const MATRIX: Record<string, Matrix> = {
  users: { create: 'admin', read: 'own', update: 'own', delete: 'admin' },
  roadmaps: PUBLISHABLE,
  'roadmap-nodes': CONTENT,
  'roadmap-edges': CONTENT,
  courses: PUBLISHABLE,
  sections: PUBLISHABLE,
  lessons: PUBLISHABLE,
  // Гайды не входят в доступ к обучению: ученику без отдельного назначения не виден ни один.
  guides: { create: 'admin', read: 'admin', update: 'admin', delete: 'admin' },
  // Справочник категорий: названия видят все вошедшие, меняет только админ.
  'guide-categories': CONTENT,
  'learning-access-grants': { create: 'admin', read: 'admin', update: 'admin', delete: 'admin' },
  // Условия буткемпов (цена, оферта, проекты GitLab) ведёт только админ; публичная форма их не читает.
  'bootcamp-programs': { create: 'admin', read: 'admin', update: 'admin', delete: 'admin' },
  // Здесь файл еще не прикреплен к лекции. Доступ участника к опубликованному PDF проверяет tutoring.test.ts.
  'tutoring-deck-files': { create: 'nobody', read: 'admin', update: 'nobody', delete: 'nobody' },
  'tutoring-introductions': { create: 'nobody', read: 'own', update: 'nobody', delete: 'nobody' },
  'tutoring-meetings': { create: 'admin', read: 'own', update: 'admin', delete: 'admin' },
  'tutoring-streams': { create: 'admin', read: 'admin', update: 'admin', delete: 'admin' },
  'tutoring-participants': { create: 'admin', read: 'admin', update: 'admin', delete: 'admin' },
  'tutoring-reviews': { create: 'admin', read: 'admin', update: 'admin', delete: 'admin' },
  'tutoring-calendars': { create: 'nobody', read: 'nobody', update: 'nobody', delete: 'nobody' },
  'tutoring-charges': { create: 'nobody', read: 'admin', update: 'nobody', delete: 'nobody' },
  'tutoring-projects': { create: 'nobody', read: 'admin', update: 'nobody', delete: 'nobody' },
  'tutoring-checks': { create: 'nobody', read: 'admin', update: 'nobody', delete: 'nobody' },
  // Заявки с лендинга — персональные данные: публичная форма пишет через свой маршрут, а не REST.
  'bootcamp-leads': { create: 'admin', read: 'admin', update: 'admin', delete: 'admin' },
  // Зачисление создаёт и ведёт только сервер (кнопка в заявке и исполнитель в VM GitLab); удалить может админ.
  'bootcamp-enrollments': { create: 'nobody', read: 'admin', update: 'nobody', delete: 'admin' },
  'finance-entries': { create: 'admin', read: 'admin', update: 'admin', delete: 'nobody' },
  // Оплаты и журнал заявок пишет только сервер; удалить нельзя никому: это учёт денег и история решений.
  'bootcamp-payments': { create: 'nobody', read: 'admin', update: 'nobody', delete: 'nobody' },
  'bootcamp-refunds': { create: 'nobody', read: 'admin', update: 'nobody', delete: 'nobody' },
  'bootcamp-streams': { create: 'admin', read: 'admin', update: 'admin', delete: 'admin' },
  'bootcamp-week-submissions': { create: 'nobody', read: 'admin', update: 'nobody', delete: 'nobody' },
  'tutoring-merge-requests': { create: 'nobody', read: 'admin', update: 'nobody', delete: 'nobody' },
  'bootcamp-lead-events': { create: 'nobody', read: 'admin', update: 'nobody', delete: 'nobody' },
  'learning-access-audit': { create: 'nobody', read: 'admin', update: 'nobody', delete: 'nobody' },
  'learning-access-policies': { create: 'nobody', read: 'own', update: 'nobody', delete: 'nobody' },
  'auth-session-revocations': { create: 'nobody', read: 'nobody', update: 'nobody', delete: 'nobody' },
  // Замораживают только операции экрана учеников; в коллекции - история для администратора.
  'account-freezes': { create: 'nobody', read: 'admin', update: 'nobody', delete: 'nobody' },
  'student-session-telemetry': { create: 'nobody', read: 'nobody', update: 'nobody', delete: 'nobody' },
  'learning-history-entries': { create: 'nobody', read: 'nobody', update: 'nobody', delete: 'nobody' },
  'student-learning-events': { create: 'nobody', read: 'nobody', update: 'nobody', delete: 'nobody' },
  'student-activity-days': { create: 'nobody', read: 'nobody', update: 'nobody', delete: 'nobody' },
  'admin-digests': { create: 'nobody', read: 'nobody', update: 'nobody', delete: 'nobody' },
  'web-vitals-reports': { create: 'nobody', read: 'nobody', update: 'nobody', delete: 'nobody' },
  achievements: CONTENT,
  'interview-rooms': { create: 'nobody', read: 'member', update: 'nobody', delete: 'nobody' },
  'interview-directions': CONTENT,
  'interview-recordings': CONTENT,
  'interview-analysis-usage': { create: 'nobody', read: 'nobody', update: 'nobody', delete: 'nobody' },
  'trainer-topics': PUBLISHABLE,
  'trainer-tasks': PUBLISHABLE,
  'faq-items': { create: 'admin', read: 'public', update: 'admin', delete: 'admin' },
  'lesson-learning-states': { create: 'nobody', read: 'own', update: 'nobody', delete: 'nobody' },
  'user-progress': { create: 'auth', read: 'own', update: 'own', delete: 'admin' },
  'user-achievements': { create: 'admin', read: 'own', update: 'admin', delete: 'admin' },
  'points-transactions': { create: 'admin', read: 'own', update: 'nobody', delete: 'admin' },
  notes: { create: 'auth', read: 'own', update: 'own', delete: 'own' },
  bookmarks: { create: 'auth', read: 'own', update: 'own', delete: 'own' },
  // Отзыв удаляет только админ: ученик меняет ответ, а не стирает историю.
  'guide-reads': { create: 'auth', read: 'own', update: 'own', delete: 'admin' },
  'platform-feedback': { create: 'student', read: 'admin', update: 'nobody', delete: 'admin' },
  'lesson-feedback': { create: 'nobody', read: 'own', update: 'nobody', delete: 'admin' },
  comments: { create: 'auth', read: 'own', update: 'own', delete: 'admin' },
  // Заготовки - рабочий инструмент ментора: ученик их не видит.
  'reply-templates': { create: 'admin', read: 'admin', update: 'admin', delete: 'admin' },
  notifications: { create: 'admin', read: 'own', update: 'own', delete: 'admin' },
  'notification-preferences': { create: 'nobody', read: 'nobody', update: 'nobody', delete: 'nobody' },
  'push-subscriptions': { create: 'nobody', read: 'nobody', update: 'nobody', delete: 'nobody' },
  'notification-deliveries': { create: 'nobody', read: 'nobody', update: 'nobody', delete: 'nobody' },
  'admin-telegram-deliveries': { create: 'nobody', read: 'nobody', update: 'nobody', delete: 'nobody' },
  'video-checks': { create: 'nobody', read: 'nobody', update: 'nobody', delete: 'nobody' },
  'notification-job-state': { create: 'nobody', read: 'nobody', update: 'nobody', delete: 'nobody' },
  'email-broadcasts': { create: 'nobody', read: 'nobody', update: 'nobody', delete: 'nobody' },
  'email-broadcast-deliveries': { create: 'nobody', read: 'nobody', update: 'nobody', delete: 'nobody' },
  certificates: { create: 'admin', read: 'own', update: 'admin', delete: 'admin' },
  streaks: { create: 'admin', read: 'own', update: 'admin', delete: 'admin' },
  // Пишет только сервер после проверки в песочнице (/api/trainer/submit)
  'user-trainer-progress': { create: 'admin', read: 'own', update: 'admin', delete: 'admin' },
  'yandex-disk-imports': { create: 'admin', read: 'admin', update: 'admin', delete: 'admin' },
}

/** Безобидное поле для проверки update в каждой коллекции. */
const PATCH: Record<string, Record<string, unknown>> = {
  users: { bio: 'обновлено' },
  roadmaps: { order: 7 },
  'roadmap-nodes': { order: 7 },
  'roadmap-edges': { animated: true },
  courses: { order: 7 },
  sections: { order: 7 },
  lessons: { order: 7 },
  guides: { order: 7 },
  'guide-categories': { order: 7 },
  'learning-access-grants': { note: 'Обновлено' },
  // Этап админ через REST не меняет (поле только для кнопок пути заявки), заметки - меняет.
  'bootcamp-programs': { title: 'Обновлено' },
  'tutoring-deck-files': { filename: 'changed.pdf' },
  'tutoring-introductions': { instructorNotes: 'Новый сценарий' },
  'tutoring-meetings': { title: 'Схема оплаты' },
  'tutoring-streams': { title: 'Другой поток' },
  'tutoring-participants': { active: false },
  'tutoring-reviews': { feedback: 'Проверьте сумму' },
  'tutoring-calendars': { failures: 1 },
  'tutoring-charges': { minutes: 90 },
  'tutoring-projects': { attempts: 2 },
  'tutoring-checks': { passed: 2 },
  'bootcamp-leads': { note: 'Обновлено' },
  'bootcamp-enrollments': { error: 'Обновлено' },
  'finance-entries': { voided: true },
  'bootcamp-payments': { comment: 'Обновлено' },
  'bootcamp-refunds': { reason: 'Обновлено' },
  'bootcamp-streams': { title: 'Обновлено' },
  'bootcamp-week-submissions': { title: 'Обновлено' },
  'tutoring-merge-requests': { title: 'Обновлено' },
  'bootcamp-lead-events': { message: 'Обновлено' },
  'learning-access-audit': { effect: 'deny' },
  'learning-access-policies': { mode: 'all' },
  'auth-session-revocations': { expiresAt: new Date().toISOString() },
  'account-freezes': { note: 'Обновлено' },
  'student-session-telemetry': { device: 'phone' },
  'learning-history-entries': { path: '/courses' },
  'student-learning-events': { source: 'observed' },
  'student-activity-days': { minutes: 2 },
  'admin-digests': { summary: 'Обновлено' },
  'web-vitals-reports': { value: 2000 },
  achievements: { pointsReward: 7 },
  'interview-rooms': { title: 'обновлено' },
  'interview-directions': { order: 7 },
  'interview-recordings': { description: 'обновлено' },
  'interview-analysis-usage': { requests: 1 },
  'trainer-topics': { order: 7 },
  'trainer-tasks': { order: 7 },
  'faq-items': { order: 7 },
  'lesson-learning-states': { lastViewedAt: new Date().toISOString() },
  'user-progress': { lastAccessedAt: new Date().toISOString() },
  'user-achievements': { unlockedAt: new Date().toISOString() },
  'points-transactions': { description: 'обновлено' },
  notes: { content: 'обновлено' },
  bookmarks: { task: null },
  'guide-reads': { helpful: 'yes' },
  'platform-feedback': { ease: 2 },
  'lesson-feedback': { helpful: 'no' },
  comments: { content: 'обновлено' },
  'reply-templates': { title: 'Обновлено' },
  notifications: { isRead: true },
  'notification-preferences': { remindersEnabled: false },
  'push-subscriptions': { enabled: false },
  'notification-deliveries': { status: 'cancelled' },
  'admin-telegram-deliveries': { message: 'Изменение уведомления' },
  'video-checks': { failures: 1 },
  'notification-job-state': { userCursor: 0 },
  'email-broadcasts': { subject: 'обновлено' },
  'email-broadcast-deliveries': { status: 'skipped' },
  certificates: { title: 'обновлено' },
  streaks: { totalActiveDays: 7 },
  'user-trainer-progress': { userCode: '// обновлено' },
  'yandex-disk-imports': { errorLog: 'обновлено' },
}

let payload: Payload
let ctx: FixtureContext
let owner: TestUser
let other: TestUser
let admin: TestUser

function actor(who: Who): User | undefined {
  return { anon: undefined, owner, other, admin }[who]
}

function allowed(rule: Rule, who: Who): boolean {
  switch (rule) {
    case 'student':
      return who === 'owner' || who === 'other'
    case 'public':
      return true
    case 'auth':
    case 'published':
      return who !== 'anon'
    case 'own':
      // У users «своё» — это сам пользователь (документом выступает сам owner).
      return who === 'owner' || who === 'admin'
    case 'admin':
      return who === 'admin'
    case 'member':
      return who === 'owner'
    case 'nobody':
      return false
  }
}

/** Документ, которым владеет owner (для users — сам owner). */
async function ownedDoc(slug: string, overrides: Record<string, unknown> = {}): Promise<number> {
  if (slug === 'users') return owner.id
  if (slug === 'interview-analysis-usage') {
    const existing = await payload.find({ collection: slug, where: { owner: { equals: owner.id } }, limit: 1, depth: 0 })
    if (existing.docs[0]) return existing.docs[0].id
  }
  if (slug === 'learning-access-policies') {
    const policies = await payload.find({ collection: 'learning-access-policies', where: { user: { equals: owner.id } }, limit: 1, depth: 0 })
    if (!policies.docs[0]) throw new Error('Фабрика пользователя не создала политику доступа')
    return policies.docs[0].id
  }
  if (slug === 'streaks' || slug === 'notification-preferences' || slug === 'platform-feedback') {
    // Для записей с уникальным владельцем повторно используем существующий документ.
    const existing = await payload.find({ collection: slug, where: { user: { equals: owner.id } }, limit: 1 })
    if (existing.docs[0]) return existing.docs[0].id
  }
  const data = { ...(await makeValid(payload, slug, ctx, owner.id)), ...overrides }
  // Exercise owner access against published resources; revoked cases are covered separately.
  if (['user-progress', 'notes', 'comments'].includes(slug)) data.lesson = ctx.lessonId
  // Пара (user, task) уникальна — под каждый документ своя задача.
  if (slug === 'user-trainer-progress') data.task = (await createSumTask(payload)).id
  const doc = await payload.create({ collection: slug as CollectionSlug, data: data as never, file: tutoringFileForCreate(slug), ...(slug === 'learning-access-grants' ? { user: admin } : {}), ...(slug === 'platform-feedback' ? { user: owner } : {}), context: { skipHooks: true, ...(slug === 'auth-session-revocations' ? { syncAuthSessionRevocations: true } : {}), ...(slug === 'account-freezes' ? { syncAccountFreezes: true } : {}), ...(['student-session-telemetry', 'student-learning-events', 'student-activity-days'].includes(slug) ? { syncStudentAnalytics: true } : {}), ...(slug === 'admin-digests' ? { syncAdminDigests: true } : {}), ...(slug === 'bootcamp-week-submissions' ? { syncBootcampSubmissions: true } : {}), ...(slug === 'web-vitals-reports' ? { syncWebVitals: true } : {}) } })
  cleanupTutoringFixture(payload, slug, Number(doc.id))
  return doc.id as number
}

async function attempt(fn: () => Promise<unknown>): Promise<'ok' | 'denied'> {
  try {
    await fn()
    return 'ok'
  } catch (error) {
    const status = (error as { status?: number }).status
    const name = (error as Error).name
    if (status === 403 || status === 404 || status === 401 || name === 'Forbidden' || name === 'NotFound') return 'denied'
    throw error
  }
}

beforeAll(async () => {
  payload = await getTestPayload()
  ctx = await buildFixtureContext(payload)
  owner = await createStudent(payload)
  other = await createStudent(payload)
  admin = await createAdmin(payload)
  const stream = await payload.create({ collection: 'tutoring-streams', data: {
    title: uid('graduated'), program: 'nodejs', startsAt: '2027-02-16T17:00:00Z', status: 'archived', currentMeeting: 32,
  } })
  await payload.create({ collection: 'tutoring-participants', data: {
    student: owner.id, stream: stream.id, active: false, currentMeeting: 32, graduatedThrough: 32,
  } })
})

describe('матрица прав покрывает все коллекции', () => {
  it('для каждой коллекции есть строка матрицы и патч', () => {
    expect(Object.keys(MATRIX).sort()).toEqual(Object.keys(VALID).sort())
    expect(Object.keys(PATCH).sort()).toEqual(Object.keys(VALID).sort())
  })
})

const WHO: Who[] = ['anon', 'owner', 'other', 'admin']

describe.each(Object.keys(MATRIX))('права: %s', (slug) => {
  const rules = MATRIX[slug]

  async function visibleTo(who: Who, id: number): Promise<boolean> {
    let visible = false
    const outcome = await attempt(async () => {
      const result = await payload.find({
        collection: slug as CollectionSlug,
        where: { id: { equals: id } },
        user: actor(who),
        overrideAccess: false,
        depth: 0,
      })
      visible = result.totalDocs === 1
    })
    return outcome === 'ok' && visible
  }

  it.each(WHO)('read — %s', async (who) => {
    const id = await ownedDoc(slug, rules.read === 'published' ? { isPublished: true } : {})
    expect(await visibleTo(who, id)).toBe(allowed(rules.read, who))
  })

  if (rules.read === 'published') {
    it.each(WHO)('read черновика — %s', async (who) => {
      const id = await ownedDoc(slug, { isPublished: false })
      expect(await visibleTo(who, id)).toBe(who === 'admin')
    })
  }

  it.each(WHO)('create — %s', async (who) => {
    if (slug === 'users' && who === 'owner') return
    // У owner уже есть отзыв для проверок чтения. Новый ответ может дать только другой ученик.
    const user = slug === 'platform-feedback' && allowed('student', who) ? await createStudent(payload) : actor(who)
    const data = await makeValid(payload, slug, ctx, user?.id ?? owner.id)
    if (slug === 'user-trainer-progress') data.task = (await createSumTask(payload)).id
    if (slug === 'streaks') data.user = (await createStudent(payload)).id
    if (slug === 'tutoring-participants' && who === 'admin') {
      const target = await payload.findByID({ collection: 'users', id: Number(data.student) })
      await confirmEnrollmentIdentity(payload, admin, target.id, target.email)
    }
    const outcome = await attempt(async () => {
      const doc = await payload.create({
        collection: slug as CollectionSlug,
        data: data as never,
        file: tutoringFileForCreate(slug),
        user,
        overrideAccess: false,
        context: { skipHooks: true },
      })
      cleanupTutoringFixture(payload, slug, Number(doc.id))
    })
    expect(outcome === 'ok').toBe(allowed(rules.create, who))
  })

  it.each(WHO)('update — %s', async (who) => {
    const id = await ownedDoc(slug)
    const outcome = await attempt(() =>
      payload.update({
        collection: slug as CollectionSlug,
        id,
        data: PATCH[slug] as never,
        user: actor(who),
        overrideAccess: false,
        context: { skipHooks: true },
      }),
    )
    expect(outcome === 'ok').toBe(allowed(rules.update, who))
  })

  it.each(WHO)('delete — %s', async (who) => {
    // Удалять самого owner нельзя — он нужен остальным тестам; для users берём свежего студента.
    const target = slug === 'users' ? await createStudent(payload) : null
    const id = target ? target.id : await ownedDoc(slug)
    const as = slug === 'users' && who === 'owner' ? target! : actor(who)
    const outcome = await attempt(() =>
      payload.delete({ collection: slug as CollectionSlug, id, user: as, overrideAccess: false }),
    )
    expect(outcome === 'ok').toBe(allowed(rules.delete, who))
  })
})

describe('глобал site-settings', () => {
  it.each(WHO)('read — %s', async (who) => {
    const outcome = await attempt(() =>
      payload.findGlobal({ slug: 'site-settings', user: actor(who), overrideAccess: false }),
    )
    expect(outcome === 'ok').toBe(who !== 'anon')
  })

  it.each(WHO)('update — %s', async (who) => {
    const outcome = await attempt(() =>
      payload.updateGlobal({
        slug: 'site-settings',
        data: { platformDescription: `правка ${who}` },
        user: actor(who),
        overrideAccess: false,
      }),
    )
    expect(outcome === 'ok').toBe(who === 'admin')
  })
})

describe('доступ к админке', () => {
  it('студент не проходит проверку access.admin, админ проходит', async () => {
    const check = payload.collections.users.config.access.admin
    expect(check).toBeTypeOf('function')
    const req = (user: User) => ({ req: { user, payload } }) as never
    expect(await check!(req(owner))).toBe(false)
    expect(await check!(req(admin))).toBe(true)
  })
})

describe('попытки эскалации прав', () => {
  it('студент не может назначить себе роль admin (field-level access)', async () => {
    const student = await createStudent(payload)
    const updated = await payload.update({
      collection: 'users', id: student.id, data: { role: 'admin' }, user: student, overrideAccess: false,
    })
    expect(updated.role).toBe('student')
    const fresh = await payload.findByID({ collection: 'users', id: student.id })
    expect(fresh.role).toBe('student')
  })

  it('студент не может создать пользователя-админа', async () => {
    const outcome = await attempt(() =>
      payload.create({
        collection: 'users',
        data: { email: `evil-${Date.now()}@lms.test`, password: 'Evil-Pass-1', firstName: 'Злой', lastName: 'Студент', role: 'admin' },
        user: owner,
        overrideAccess: false,
      }),
    )
    expect(outcome).toBe('denied')
  })

  it('студент не может редактировать чужой профиль', async () => {
    const outcome = await attempt(() =>
      payload.update({ collection: 'users', id: other.id, data: { firstName: 'Взломан' }, user: owner, overrideAccess: false }),
    )
    expect(outcome).toBe('denied')
    expect((await payload.findByID({ collection: 'users', id: other.id })).firstName).not.toBe('Взломан')
  })

  it.each(['user-progress', 'notes', 'comments', 'bookmarks'])('%s: владелец на создании подставляется хуком, чужой user игнорируется', async (slug) => {
    const data = await makeValid(payload, slug, ctx, other.id)
    const doc = await payload.create({ collection: slug as CollectionSlug, data: data as never, user: owner, overrideAccess: false })
    expect((doc as { user: number | { id: number } }).user).toEqual(expect.objectContaining({ id: owner.id }))
  })

  it('user-trainer-progress: студент не может записать прогресс ни на чужое, ни на своё имя', async () => {
    const task = await createSumTask(payload)
    for (const user of [other.id, owner.id]) {
      await expect(
        payload.create({
          collection: 'user-trainer-progress',
          data: { user, task: task.id },
          user: owner,
          overrideAccess: false,
        }),
      ).rejects.toThrow()
    }
  })

  it('студент не видит скрытые поля задачи: эталон, разбор и ожидаемый вывод', async () => {
    const task = await createSumTask(payload)
    const asStudent = await payload.findByID({ collection: 'trainer-tasks', id: task.id, user: owner, overrideAccess: false })
    for (const field of ['solutionCode', 'solutionCodeTs', 'solutionNotes', 'expectedOutput'] as const) {
      expect(asStudent[field], field).toBeUndefined()
    }
    const asAdmin = await payload.findByID({ collection: 'trainer-tasks', id: task.id, user: admin, overrideAccess: false })
    expect(asAdmin.solutionCode).toContain('return a + b')
    expect(asAdmin.expectedOutput).toBe('секрет')
  })

  it('студент не видит чужие профили; свой профиль не содержит хеша пароля и токенов', async () => {
    await login(payload, other)
    await expect(payload.findByID({ collection: 'users', id: other.id, user: owner, overrideAccess: false })).rejects.toMatchObject({ status: 404 })
    const found = await payload.findByID({ collection: 'users', id: other.id, user: other, overrideAccess: false })
    expect(found.email).toBe(other.email)
    for (const secret of ['hash', 'salt', 'resetPasswordToken', 'resetPasswordExpiration', 'password', 'loginAttempts', 'lockUntil']) {
      expect(found, secret).not.toHaveProperty(secret)
    }
  })

  // ↓ Найденные дефекты: тест описывает ожидаемое поведение и помечен it.fails,
  //   пока продукт не исправлен. После исправления снять .fails.

  it('студент не должен менять себе totalPoints', async () => {
    const student = await createStudent(payload)
    await payload.update({ collection: 'users', id: student.id, data: { totalPoints: 100500 }, user: student, overrideAccess: false })
    const fresh = await payload.findByID({ collection: 'users', id: student.id })
    expect(fresh.totalPoints).toBe(0)
  })

  it('скрытый админом студент (isActive=false) не должен сам вернуть себя в лидерборд', async () => {
    const student = await createStudent(payload, { isActive: false })
    await payload.update({ collection: 'users', id: student.id, data: { isActive: true }, user: student, overrideAccess: false })
    const fresh = await payload.findByID({ collection: 'users', id: student.id })
    expect(fresh.isActive).toBe(false)
  })

  it('владелец заметки не переписывает её на другого пользователя через update', async () => {
    const note = await payload.create({
      collection: 'notes', data: { user: owner.id, lesson: ctx.lessonId, content: 'моё' }, user: owner, overrideAccess: false,
    })
    await payload.update({ collection: 'notes', id: note.id, data: { user: other.id }, user: owner, overrideAccess: false })
    const fresh = await payload.findByID({ collection: 'notes', id: note.id, depth: 0 })
    expect(fresh.user).toBe(owner.id)
  })

  it('студент не читает неопубликованные уроки через API', async () => {
    const draft = await payload.create({
      collection: 'lessons', data: { title: `Черновик ${Date.now()}`, course: ctx.courseId, isPublished: false } as never,
    })
    const outcome = await attempt(() => payload.findByID({ collection: 'lessons', id: draft.id, user: owner, overrideAccess: false }))
    expect(outcome).toBe('denied')
  })
})

describe('гайды и буткемпы темы роадмапа', () => {
  async function extrasNode() {
    const guide = await payload.create({ collection: 'guides', data: { title: uid('Гайд темы'), slug: uid('guide'), summary: 'Кратко', markdown: 'Текст', isPublished: true }, context: { skipHooks: true } })
    const bootcamp = await payload.create({ collection: 'courses', data: { title: uid('Буткемп'), slug: uid('bootcamp'), roadmap: ctx.roadmapId, isPublished: true, isBootcamp: true } })
    const node = await payload.create({ collection: 'roadmap-nodes', data: { nodeId: uid('extras'), label: 'Карьера', nodeType: 'topic', roadmap: ctx.roadmapId, guides: [guide.id], bootcamps: [bootcamp.id], positionX: 0, positionY: 0 } })
    return { guide, bootcamp, node }
  }

  it('ученик по REST не получает состав темы даже с depth и не ищет по нему; админ получает', async () => {
    const { guide, bootcamp, node } = await extrasNode()
    const studentToken = await login(payload, owner)
    const asStudent = await rest('GET', `/roadmap-nodes/${node.id}?depth=2`, { token: studentToken })
    expect(asStudent.status).toBe(200)
    expect(asStudent.json).toMatchObject({ id: node.id, label: 'Карьера' })
    expect(asStudent.json).not.toHaveProperty('guides')
    expect(asStudent.json).not.toHaveProperty('bootcamps')
    for (const query of [`where[guides][in]=${guide.id}`, `where[bootcamps][equals]=${bootcamp.id}`, `where[guides.title][like]=${encodeURIComponent('Гайд')}`]) {
      const found = await rest('GET', `/roadmap-nodes?${query}&depth=0`, { token: studentToken })
      // Payload отвергает фильтр по закрытому полю, а не отвечает пустым списком.
      expect(found.status, query).toBe(400)
      expect(JSON.stringify(found.json), query).not.toContain(`"id":${node.id}`)
    }
    const local = await payload.findByID({ collection: 'roadmap-nodes', id: node.id, depth: 2, user: owner, overrideAccess: false })
    expect(local).not.toHaveProperty('guides')
    const asAdmin = await rest('GET', `/roadmap-nodes/${node.id}?depth=2`, { token: await login(payload, admin) })
    expect(asAdmin.json).toMatchObject({ guides: [guide.id], bootcamps: [bootcamp.id] })
  })

  it('курс без флажка «Буткемп» в буткемпы темы не проходит валидацию', async () => {
    const outcome = payload.update({ collection: 'roadmap-nodes', id: ctx.nodeId, data: { bootcamps: [ctx.courseId] }, user: admin, overrideAccess: false })
    await expect(outcome).rejects.toMatchObject({ data: { errors: [expect.objectContaining({ path: 'bootcamps' })] } })
  })

  it('ученик не меняет состав темы', async () => {
    const { node } = await extrasNode()
    const outcome = await attempt(() => payload.update({ collection: 'roadmap-nodes', id: node.id, data: { guides: [] }, user: owner, overrideAccess: false }))
    expect(outcome).toBe('denied')
    expect((await payload.findByID({ collection: 'roadmap-nodes', id: node.id, depth: 0 })).guides).toHaveLength(1)
  })
})
