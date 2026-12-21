import { ValidationError, type CollectionConfig } from 'payload'
import { sql } from '@payloadcms/db-postgres'

import { toKopecks, validDay } from '@/lib/reports/entries'
import { introductionScheduleError } from '@/lib/tutoring-schedule'
import { PPTX_MIME, TUTORING_DECK_DIRECTORY } from '@/lib/tutoring-file-types'

import { isMoscowTuesday, isTutoringMeeting, isTutoringProgram, scheduledTutoringMeeting, tutoringHttpsUrl, tutoringPrograms, tutoringStatuses } from '@/lib/tutoring'
import { isAdmin, isAdminField } from '@/payload/access/isAdmin'
import { hasEnrollmentIdentity } from '@/payload/hooks/protectEnrollmentIdentity'
import { getAccountFreeze } from '@/server/account-freeze'
import { getAuthoritativeLearningPolicy } from '@/server/learning-access-policy'
import { cleanupTutoringParticipant, cleanupTutoringStream } from '@/payload/hooks/cleanupOwnedRelations'
import { tutoringDeckAccess, tutoringPresentationAccess } from '@/server/tutoring-access'
import { enqueueMissingTutoringProjects } from '@/server/tutoring-project-queue'
import { rowsOf, txDb } from '@/server/bootcamp-lead-events'

const group = 'Менторство'

export const TutoringDeckFiles: CollectionConfig = {
  slug: 'tutoring-deck-files',
  labels: { singular: 'Файл презентации', plural: 'Файлы презентаций' },
  admin: { group, useAsTitle: 'filename' },
  access: { read: tutoringDeckAccess, create: () => false, update: () => false, delete: () => false },
  upload: {
    staticDir: TUTORING_DECK_DIRECTORY,
    mimeTypes: ['application/pdf', PPTX_MIME],
    modifyResponseHeaders: ({ headers }) => {
      headers.set('Cache-Control', 'private, no-store')
      headers.set('Content-Disposition', headers.get('Content-Type') === 'application/pdf' ? 'inline' : 'attachment')
      headers.set('X-Content-Type-Options', 'nosniff')
      return headers
    },
  },
  fields: [],
}
const programs = Object.entries(tutoringPrograms).map(([value, { label }]) => ({ value, label }))
const statuses = Object.entries(tutoringStatuses).map(([value, label]) => ({ value, label }))
const urlField = (value: unknown) => !value || (typeof value === 'string' && tutoringHttpsUrl(value)) || 'Нужна ссылка HTTPS без логина и пароля'
const bad = (path: string, message: string): never => { throw new ValidationError({ errors: [{ path, message }] }) }
const relId = (value: unknown): unknown => value && typeof value === 'object' && 'id' in value ? value.id : value

export const TutoringMeetings: CollectionConfig = {
  slug: 'tutoring-meetings',
  admin: { group, useAsTitle: 'title', defaultColumns: ['program', 'number', 'title'] },
  labels: { singular: 'Материалы встречи', plural: 'Материалы встреч' },
  access: { read: tutoringPresentationAccess, create: isAdmin, update: isAdmin, delete: isAdmin },
  indexes: [{ fields: ['program', 'number'], unique: true }],
  upload: {
    staticDir: 'media/tutoring',
    filesRequiredOnCreate: false,
    mimeTypes: ['application/pdf'],
    modifyResponseHeaders: ({ headers }) => {
      headers.set('Cache-Control', 'private, no-store')
      headers.set('Content-Disposition', 'inline')
      headers.set('X-Content-Type-Options', 'nosniff')
      return headers
    },
  },
  hooks: { beforeValidate: [({ data, originalDoc, operation, req }) => {
    const program: unknown = data?.program ?? originalDoc?.program
    const number: unknown = data?.number ?? originalDoc?.number
    if (!isTutoringProgram(program) || !isTutoringMeeting(number, program)) bad('number', 'Укажите номер встречи из программы')
    if (operation === 'create' && !req.file && (!data?.deckPdf || !data.deckPptx)) bad('deckPdf', 'Загрузите презентацию лекции')
    if (operation === 'update' && originalDoc && (program !== originalDoc.program || number !== originalDoc.number)) bad('number', 'Номер и программа встречи задаются при создании')
    return data
  }] },
  fields: [
    { name: 'program', type: 'select', required: true, options: programs, label: 'Программа' },
    { name: 'number', type: 'number', required: true, min: 1, max: 32, label: 'Порядковый номер' },
    { name: 'title', type: 'text', required: true, maxLength: 240, label: 'Тема' },
    { name: 'homework', type: 'array', required: true, minRows: 1, maxRows: 2, label: 'Домашняя работа', fields: [
      { name: 'stage', type: 'number', required: true, min: 0, max: 20, label: 'Этап программы' },
      { name: 'description', type: 'textarea', required: true, maxLength: 1200, label: 'Задание на встречу' },
      { name: 'assignment', type: 'textarea', maxLength: 50000, label: 'Условия и проверка проекта' },
      { name: 'practice', type: 'text', maxLength: 200, label: 'Путь к практикуму' },
    ] },
    { name: 'instructorNotes', type: 'textarea', maxLength: 80000, label: 'Заметки ведущего', access: { read: isAdminField } },
    { name: 'deckPdf', type: 'upload', relationTo: 'tutoring-deck-files', label: 'PDF слайдов', admin: { readOnly: true }, access: { create: () => false, update: () => false } },
    { name: 'deckPptx', type: 'upload', relationTo: 'tutoring-deck-files', label: 'Редактируемый PPTX', admin: { readOnly: true }, access: { read: isAdminField, create: () => false, update: () => false } },
    { name: 'deckOrigin', type: 'select', options: ['import', 'manual'], label: 'Источник презентации', admin: { readOnly: true },
      access: { read: isAdminField, create: () => false, update: () => false } },
    { name: 'sourceDigest', type: 'text', maxLength: 64, admin: { readOnly: true }, access: { read: isAdminField } },
  ],
}

export const TutoringStreams: CollectionConfig = {
  slug: 'tutoring-streams',
  labels: { singular: 'Поток репетиторства', plural: 'Потоки репетиторства' },
  admin: { group, useAsTitle: 'title', defaultColumns: ['title', 'program', 'status', 'startsAt'] },
  access: { read: isAdmin, create: isAdmin, update: isAdmin, delete: isAdmin },
  hooks: { beforeDelete: [cleanupTutoringStream], afterChange: [async ({ req, doc, previousDoc, operation }) => {
    if (operation === 'update' && doc.status === 'active' && previousDoc.status !== 'active') {
      await enqueueMissingTutoringProjects(req, { stream: doc.id })
    }
  }], beforeValidate: [({ data, originalDoc, operation }) => {
    const program: unknown = data?.program ?? originalDoc?.program
    if (operation === 'update' && originalDoc && originalDoc.program !== program) bad('program', 'Программа потока задаётся при создании')
    if (!isTutoringProgram(program) || !isTutoringMeeting(data?.currentMeeting ?? originalDoc?.currentMeeting ?? 1, program)) {
      bad('currentMeeting', 'Укажите встречу из программы потока')
    }
    const waiting = data?.awaitingFirstLecture === undefined ? originalDoc?.awaitingFirstLecture : data.awaitingFirstLecture
    if (waiting && operation === 'update' && !originalDoc?.awaitingFirstLecture) {
      bad('awaitingFirstLecture', 'Технические занятия уже открыты')
    }
    if (waiting && (data?.currentMeeting ?? originalDoc?.currentMeeting ?? 1) !== 1) {
      bad('currentMeeting', 'Сначала откройте первую лекцию потоку')
    }
    if (!isMoscowTuesday(data?.startsAt ?? originalDoc?.startsAt)) bad('startsAt', 'Первая встреча должна быть во вторник по Москве')
    for (const field of ['scheduleDates', 'scheduleOverrides'] as const) {
      const rows = data?.[field]
      if (rows == null) continue
      if (!Array.isArray(rows)) bad(field, 'Укажите список дат встреч')
      const numbers = new Set<number>()
      for (const row of rows) {
        if (!row || !isTutoringProgram(program) || !isTutoringMeeting(row.meeting, program) || numbers.has(row.meeting) ||
          typeof row.startsAt !== 'string' || !Number.isFinite(Date.parse(row.startsAt))) {
          bad(field, 'Укажите уникальный номер и дату встречи потока')
        }
        numbers.add(row.meeting)
      }
    }
    const intro = data?.introductionStartsAt === undefined ? originalDoc?.introductionStartsAt : data.introductionStartsAt
    if (intro != null && isTutoringProgram(program)) {
      const stream = {
        startsAt: data?.startsAt ?? originalDoc?.startsAt,
        scheduleDates: data?.scheduleDates === undefined ? originalDoc?.scheduleDates : data.scheduleDates,
        scheduleOverrides: data?.scheduleOverrides === undefined ? originalDoc?.scheduleOverrides : data.scheduleOverrides,
      }
      const starts = Array.from({ length: tutoringPrograms[program].meetings }, (_, n) =>
        scheduledTutoringMeeting(stream, n + 1).start.getTime())
      const error = introductionScheduleError(intro, starts, !waiting && starts.some(date => date <= Date.now()))
      if (error) bad('introductionStartsAt', error)
    }
    return data
  }] },
  fields: [
    { name: 'title', type: 'text', required: true, maxLength: 120, label: 'Название потока' },
    { name: 'isTest', type: 'checkbox', defaultValue: false, label: 'Тестовый поток',
      admin: { description: 'Не включать оплаты потока в P&L и финансовую диагностику. Доступ и активность учеников сохраняются.' } },
    { name: 'hourlyKopecks', type: 'number', min: 1, max: 100000000, label: 'Ставка за час в копейках' },
    { name: 'creationKey', type: 'text', unique: true, maxLength: 36, admin: { hidden: true }, access: { update: () => false } },
    { name: 'pendingInviteEmails', type: 'textarea', label: 'Адреса для приглашения при открытии потока', admin: { readOnly: true } },
    { name: 'invitesAwaitingIdentity', type: 'json', label: 'Приглашения до сверки почты', admin: { readOnly: true },
      access: { create: ({ req }) => req.context.tutoringIdentityQueue === true, update: ({ req }) => req.context.tutoringIdentityQueue === true } },
    { name: 'program', type: 'select', required: true, options: programs, label: 'Программа' },
    { name: 'startsAt', type: 'date', required: true, label: 'Первая встреча', admin: { date: { pickerAppearance: 'dayAndTime' } } },
    { name: 'awaitingFirstLecture', type: 'checkbox', label: 'Открыта только вводная встреча',
      access: { update: () => false }, admin: { readOnly: true } },
    { name: 'introductionStartsAt', type: 'date', label: 'Вводная встреча',
      access: { update: () => false }, admin: { date: { pickerAppearance: 'dayAndTime' } } },
    {
      name: 'scheduleDates', type: 'array', maxRows: 32, admin: { hidden: true },
      access: { create: () => false, update: () => false },
      fields: [
        { name: 'meeting', type: 'number', required: true, min: 1, max: 32 },
        { name: 'startsAt', type: 'date', required: true },
      ],
    },
    {
      name: 'scheduleOverrides', type: 'array', maxRows: 32, admin: { hidden: true },
      access: { create: () => false, update: () => false },
      fields: [
        { name: 'meeting', type: 'number', required: true, min: 1, max: 32 },
        { name: 'startsAt', type: 'date', required: true },
      ],
    },
    { name: 'status', type: 'select', defaultValue: 'draft', required: true, label: 'Доступ', options: [
      { label: 'Черновик', value: 'draft' }, { label: 'Открыт', value: 'active' }, { label: 'Архив', value: 'archived' },
    ] },
    { name: 'currentMeeting', type: 'number', defaultValue: 1, required: true, min: 1, max: 32, label: 'Открыто до встречи включительно' },
    { name: 'meetingUrl', type: 'text', maxLength: 1000, validate: urlField, label: 'Ссылка на созвон' },
  ],
}

export const TutoringParticipants: CollectionConfig = {
  slug: 'tutoring-participants',
  labels: { singular: 'Участник репетиторства', plural: 'Участники репетиторства' },
  admin: { group, defaultColumns: ['student', 'stream', 'currentMeeting', 'active'] },
  access: { read: isAdmin, create: isAdmin, update: isAdmin, delete: isAdmin },
  indexes: [{ fields: ['stream', 'student'], unique: true }, { fields: ['student', 'active'] }],
  hooks: { beforeDelete: [cleanupTutoringParticipant], beforeChange: [async ({ req, data, operation, context, originalDoc }) => {
    if (operation === 'update' && originalDoc?.graduatedThrough != null && data.active === true) {
      // Возвращение в поток заменяет доступ выпускника текущим доступом участника.
      data.graduatedThrough = null
    }
    const reactivating = operation === 'update' && req.user && originalDoc?.active === false && data.active === true
    if (operation !== 'create' && !reactivating) return data
    const student = relId(data.student ?? originalDoc?.student)
    if (typeof student !== 'number') return data
    const db = await txDb(req)
    const [account] = rowsOf<{ email: string }>(await db.execute(sql`select email from users where id = ${student} for share`))
    if (!account || (context.tutoringInviteEmail && context.tutoringInviteEmail !== account.email.toLowerCase())) {
      bad('student', 'Адрес ученика изменился. Проверьте почту и повторите добавление')
    }
    if (req.user && data.active !== false) {
      if ((await getAuthoritativeLearningPolicy(req.payload, student, req)).role !== 'student' || (await getAccountFreeze(req.payload, student, req)).active) {
        bad('student', 'Проверьте состояние учетной записи в разделе «Ученики и доступы»')
      }
      if (!await hasEnrollmentIdentity(req, student, account.email)) {
        bad('student', 'Сначала сверьте адрес в карточке ученика в разделе «Ученики и доступы»')
      }
    }
    return { ...data, gitlabInviteEmail: account.email.toLowerCase() }
  }], afterChange: [async ({ req, doc, previousDoc, operation }) => {
    if (doc.active && (operation === 'create' || !previousDoc.active)) {
      await enqueueMissingTutoringProjects(req, { participant: doc.id })
    }
  }], beforeValidate: [async ({ data, originalDoc, operation, req }) => {
    if (data && ['legacyPaymentState', 'legacyPaymentDay', 'legacyPaymentRubles', 'paidAt'].some(key => key in data)) {
      const field = (name: string) => data[name] === undefined ? originalDoc?.[name] : data[name]
      const state = field('legacyPaymentState')
      if (state && state !== 'pending' && !field('paidAt')) {
        bad('legacyPaymentState', 'Для сверки нужна историческая отметка')
      }
      const amount = field('legacyPaymentRubles')
      if ((state === 'paid' || amount != null) &&
        (typeof amount !== 'number' || amount <= 0 || amount > 999999999.99 || toKopecks(amount) === null)) {
        bad('legacyPaymentRubles', 'Укажите положительную сумму в рублях с точностью до копейки')
      }
      if (state === 'paid') {
        if (!validDay(field('legacyPaymentDay'))) bad('legacyPaymentDay', 'Укажите фактическую дату оплаты в формате ГГГГ-ММ-ДД не позднее сегодняшней')
      } else {
        data.legacyPaymentDay = null
        data.legacyPaymentRubles = null
      }
    }
    const stream = relId(data?.stream ?? originalDoc?.stream)
    const student = relId(data?.student ?? originalDoc?.student)
    if (operation === 'update' && originalDoc && (stream !== relId(originalDoc.stream) || student !== relId(originalDoc.student))) {
      bad('student', 'Участник закреплён за учеником и потоком')
    }
    if (typeof stream !== 'number') return data
    const doc = await req.payload.findByID({ collection: 'tutoring-streams', id: stream, depth: 0, req, overrideAccess: true })
    const current = data?.currentMeeting ?? originalDoc?.currentMeeting ?? 1
    if (!isTutoringMeeting(current, doc.program) || (doc.awaitingFirstLecture && current !== 1)) {
      bad('currentMeeting', 'Откройте технические встречи и выберите номер из программы потока')
    }
    return data
  }] },
  fields: [
    { name: 'stream', type: 'relationship', relationTo: 'tutoring-streams', required: true, label: 'Поток', index: true },
    { name: 'student', type: 'relationship', relationTo: 'users', required: true, label: 'Ученик', index: true },
    { name: 'gitlabInviteEmail', type: 'email', label: 'Почта приглашения в GitLab', admin: { readOnly: true },
      access: { create: () => false, update: () => false } },
    { name: 'introSubmissionUrl', type: 'text', maxLength: 1000, label: 'Пробная работа вводной встречи',
      admin: { readOnly: true }, access: { create: () => false, update: () => false } },
    { name: 'graduatedThrough', type: 'number', min: 0, max: 32, label: 'Материалы выпускника до встречи',
      admin: { readOnly: true }, access: { create: () => false, update: () => false } },
    { name: 'paidAt', type: 'date', label: 'Историческая отметка при зачислении', admin: { readOnly: true } },
    { name: 'legacyPaymentState', type: 'select', label: 'Сверка старой оплаты',
      options: [
        { value: 'pending', label: 'Нужна сверка' },
        { value: 'paid', label: 'Подтверждена отдельная оплата' },
        { value: 'excluded', label: 'Оплаты не было или она уже учтена' },
      ],
      admin: { condition: data => Boolean(data?.paidAt),
        description: 'Сначала проверьте журнал и оплаченные занятия. Не дублируйте поступления. Выбор без подтверждённой оплаты очистит дату и сумму сверки.' } },
    { name: 'legacyPaymentDay', type: 'text', label: 'Дата перевода по Москве',
      admin: { condition: data => Boolean(data?.paidAt) && data?.legacyPaymentState === 'paid',
        description: 'ГГГГ-ММ-ДД по выписке. Дата зачисления на курс может отличаться.' } },
    { name: 'legacyPaymentRubles', type: 'number', label: 'Получено рублей', min: 0.01, max: 999999999.99,
      admin: { condition: data => Boolean(data?.paidAt) && data?.legacyPaymentState === 'paid', step: 0.01 } },
    { name: 'active', type: 'checkbox', defaultValue: true, required: true, label: 'Доступ открыт' },
    { name: 'currentMeeting', type: 'number', defaultValue: 1, required: true, min: 1, max: 32, label: 'Текущая встреча ученика' },
  ],
}

export const TutoringReviews: CollectionConfig = {
  slug: 'tutoring-reviews',
  labels: { singular: 'Сдача репетиторства', plural: 'Сдачи репетиторства' },
  admin: { group, defaultColumns: ['participant', 'meeting', 'status'] },
  access: { read: isAdmin, create: isAdmin, update: isAdmin, delete: isAdmin },
  indexes: [{ fields: ['participant', 'meeting'], unique: true }],
  hooks: { beforeValidate: [async ({ data, originalDoc, operation, req }) => {
    const participant = relId(data?.participant ?? originalDoc?.participant)
    const meeting = data?.meeting ?? originalDoc?.meeting
    if (operation === 'update' && originalDoc && (participant !== relId(originalDoc.participant) || meeting !== originalDoc.meeting)) {
      bad('meeting', 'Сдача закреплена за встречей и участником')
    }
    if (typeof participant !== 'number') return data
    const member = await req.payload.findByID({ collection: 'tutoring-participants', id: participant, depth: 1, req, overrideAccess: true })
    const stream = member.stream
    if (typeof stream === 'number' || !stream || !isTutoringMeeting(meeting, stream.program)) bad('meeting', 'Укажите встречу из программы ученика')
    return data
  }] },
  fields: [
    { name: 'participant', type: 'relationship', relationTo: 'tutoring-participants', required: true, index: true, label: 'Участник' },
    { name: 'meeting', type: 'number', required: true, min: 1, max: 32, label: 'Встреча' },
    { name: 'status', type: 'select', required: true, defaultValue: 'assigned', options: statuses, label: 'Статус' },
    { name: 'submissionUrl', type: 'text', maxLength: 1000, validate: urlField, label: 'Ссылка на работу' },
    { name: 'feedback', type: 'textarea', maxLength: 3000, label: 'Комментарий наставника' },
  ],
}
