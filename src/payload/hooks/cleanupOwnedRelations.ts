import type { CollectionBeforeDeleteHook, CollectionSlug } from 'payload'

import { logger } from '@/lib/telemetry'

/**
 * Удаляет записи, у которых обязательная связь указывает на удаляемый документ.
 *
 * Внешние ключи Payload создаёт с ON DELETE SET NULL, а колонка связи NOT NULL -
 * удаление студента с прогрессом или выданного достижения падало ошибкой NOT NULL,
 * и Payload отвечал «Something went wrong». Чистим зависимые записи заранее, в той же транзакции.
 */
function cleanupDependents(
  label: string,
  dependents: readonly { collection: CollectionSlug; field: string }[],
): CollectionBeforeDeleteHook {
  return async ({ req, id }) => {
    for (const { collection, field } of dependents) {
      try {
        const capability = collection === 'learning-access-policies' ? 'syncLearningAccessPolicy' : collection === 'auth-session-revocations' ? 'syncAuthSessionRevocations' : collection === 'account-freezes' ? 'syncAccountFreezes' : collection === 'student-session-telemetry' || collection === 'student-learning-events' || collection === 'student-activity-days' ? 'syncStudentAnalytics' : collection === 'web-vitals-reports' ? 'syncWebVitals' : collection === 'bootcamp-week-submissions' ? 'syncBootcampSubmissions' : null
        const previousCapability = capability ? req.context[capability] : undefined
        if (capability) req.context[capability] = true
        try {
          await req.payload.delete({ req, collection, where: { [field]: { equals: id } }, overrideAccess: true })
        } finally {
          if (capability) {
            if (previousCapability === undefined) delete req.context[capability]
            else req.context[capability] = previousCapability
          }
        }
      } catch (error) {
        logger.error(`Не удалось очистить связи: ${label}`, error, { 'doc.id': String(id), collection })
        throw error
      }
    }
  }
}

/** Всё, что принадлежит пользователю: прогресс, баллы, достижения, заметки, уведомления */
export const cleanupUserRelations = cleanupDependents('пользователь', [
  { collection: 'tutoring-participants', field: 'student' },
  { collection: 'tutoring-projects', field: 'student' },
  { collection: 'tutoring-calendars', field: 'owner' },
  { collection: 'web-vitals-reports', field: 'user' },
  { collection: 'learning-history-entries', field: 'user' },
  { collection: 'student-learning-events', field: 'user' },
  { collection: 'student-activity-days', field: 'user' },
  { collection: 'student-session-telemetry', field: 'user' },
  { collection: 'auth-session-revocations', field: 'user' },
  { collection: 'account-freezes', field: 'user' },
  { collection: 'learning-access-policies', field: 'user' },
  { collection: 'learning-access-grants', field: 'user' },
  { collection: 'lesson-learning-states', field: 'user' },
  { collection: 'user-progress', field: 'user' },
  { collection: 'user-trainer-progress', field: 'user' },
  { collection: 'points-transactions', field: 'user' },
  { collection: 'user-achievements', field: 'user' },
  { collection: 'certificates', field: 'user' },
  { collection: 'email-broadcast-deliveries', field: 'user' },
  { collection: 'notification-deliveries', field: 'user' },
  { collection: 'push-subscriptions', field: 'user' },
  { collection: 'notification-preferences', field: 'user' },
  { collection: 'notifications', field: 'user' },
  { collection: 'streaks', field: 'user' },
  { collection: 'notes', field: 'user' },
  { collection: 'bookmarks', field: 'user' },
  { collection: 'guide-reads', field: 'user' },
  { collection: 'platform-feedback', field: 'user' },
  { collection: 'lesson-feedback', field: 'user' },
  { collection: 'comments', field: 'user' },
  { collection: 'interview-rooms', field: 'owner' },
  // owner_id NOT NULL при ON DELETE SET NULL: без этой строки удаление ученика падает
  { collection: 'interview-analysis-usage', field: 'owner' },
])

/** Сдачи недель зачисления: без них удаление ошибочного зачисления упиралось бы в NOT NULL */
export const cleanupEnrollmentRelations = cleanupDependents('зачисление', [
  { collection: 'bootcamp-week-submissions', field: 'enrollment' },
])

/** Журнал доставки рассылки: без него удаление рассылки упиралось бы в NOT NULL */
export const cleanupBroadcastRelations = cleanupDependents('рассылка', [
  { collection: 'email-broadcast-deliveries', field: 'broadcast' },
])

/** Выданные экземпляры достижения; начисленные за него баллы остаются в истории */
export const cleanupAchievementRelations = cleanupDependents('достижение', [
  { collection: 'user-achievements', field: 'achievement' },
])

/** Прогресс и закладки задачи тренажёра: без них удаление задачи упиралось в NOT NULL */
export const cleanupTaskRelations = cleanupDependents('задача тренажёра', [
  { collection: 'user-trainer-progress', field: 'task' },
  { collection: 'bookmarks', field: 'task' },
])

/** Закладки на гайд: без них «Сохранённое» держало бы запись без цели */
export const cleanupGuideRelations = cleanupDependents('гайд', [
  { collection: 'bookmarks', field: 'guide' },
  { collection: 'guide-reads', field: 'guide' },
])

export const cleanupTutoringStream = cleanupDependents('поток репетиторства', [
  { collection: 'tutoring-participants', field: 'stream' },
])

export const cleanupTutoringParticipant = cleanupDependents('участник репетиторства', [
  { collection: 'tutoring-reviews', field: 'participant' },
  { collection: 'tutoring-charges', field: 'participant' },
])

export const cleanupTutoringProject = cleanupDependents('проект менторства', [
  { collection: 'tutoring-checks', field: 'project' },
  { collection: 'tutoring-merge-requests', field: 'project' },
])
