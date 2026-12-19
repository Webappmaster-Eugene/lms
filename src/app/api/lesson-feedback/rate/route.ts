import { commitTransaction, createLocalReq, initTransaction, killTransaction } from 'payload'

import { getPayload } from '@/lib/payload'
import { LESSON_FEEDBACK_MAX } from '@/payload/collections/LessonFeedback'
import { lockLearningAccess } from '@/payload/hooks/learningAccessLock'
import { sameOriginRequest } from '@/server/error-tunnel'
import { canAccessLesson } from '@/server/learning-access'
import { getAuthoritativeLearningPolicy } from '@/server/learning-access-policy'
import { readRequestJson, RequestBodyError } from '@/server/read-json-body'

function response(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export async function PUT(request: Request) {
  const headers = new Headers(request.headers)
  const authorization = headers.get('authorization')
  if (authorization !== null) {
    if (!/^(?:JWT|Bearer) \S+$/.test(authorization)) return response({ error: 'Войдите в аккаунт' }, 401)
    headers.delete('cookie')
  }
  const payload = await getPayload()
  const { user } = await payload.auth({ headers })
  if (!user) return response({ error: 'Войдите в аккаунт' }, 401)
  if ((authorization === null || headers.has('origin') || headers.has('sec-fetch-site')) && !sameOriginRequest(request)) {
    return response({ error: 'Сохраните отзыв на странице урока' }, 403)
  }
  const req = await createLocalReq({ user }, payload)
  try {
    const body = await readRequestJson(request, 8192)
    if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(key => !['lessonId', 'expectedUserId', 'helpful', 'comment'].includes(key))) {
      return response({ error: 'Проверьте данные отзыва' }, 400)
    }
    const { lessonId, expectedUserId, helpful, comment } = body as Record<string, unknown>
    if (expectedUserId !== user.id) return response({ error: 'Аккаунт изменился. Обновите страницу' }, 403)
    if (typeof lessonId !== 'number' || !Number.isSafeInteger(lessonId) || lessonId < 1 || lessonId > 2147483647 ||
      (helpful !== 'yes' && helpful !== 'no') ||
      (comment !== undefined && (typeof comment !== 'string' || comment.length > LESSON_FEEDBACK_MAX))) {
      return response({ error: 'Проверьте данные отзыва' }, 400)
    }

    if (!await initTransaction(req)) throw new Error('Для записи отзыва нужна транзакция')
    // Блокировку разделяют изменение доступа и одновременные ответы из двух вкладок.
    await lockLearningAccess(req, user.id)
    if ((await getAuthoritativeLearningPolicy(payload, user.id, req)).role !== 'student') {
      await killTransaction(req)
      return response({ error: 'Оценивать уроки могут только ученики' }, 403)
    }
    if (!await canAccessLesson(payload, user, lessonId, req)) {
      await killTransaction(req)
      return response({ error: 'Урок недоступен' }, 404)
    }
    const options = { collection: 'lesson-feedback', depth: 0, overrideAccess: true, req } as const
    const { docs: [existing] } = await payload.find({
      ...options, where: { user: { equals: user.id }, lesson: { equals: lessonId } }, limit: 1,
    })
    if (existing && (existing.user !== user.id || existing.lesson !== lessonId)) {
      await killTransaction(req)
      return response({ error: 'Доступ запрещён' }, 403)
    }
    const text = comment === undefined ? existing?.comment ?? null : comment.trim() || null
    if (!existing) {
      await payload.create({ ...options, data: { user: user.id, lesson: lessonId, helpful, comment: text } })
    } else if (existing.helpful !== helpful || (existing.comment ?? null) !== text) {
      await payload.update({ ...options, id: existing.id, data: { helpful, comment: text } })
    }
    await commitTransaction(req)
    return response({ helpful, comment: text })
  } catch (error) {
    await killTransaction(req)
    if (error instanceof RequestBodyError) return response({ error: error.message }, error.status)
    payload.logger.error({ error: error instanceof Error ? error.name : 'UnknownError' }, 'Не удалось сохранить отзыв об уроке')
    return response({ error: 'Не удалось сохранить отзыв' }, 500)
  }
}
