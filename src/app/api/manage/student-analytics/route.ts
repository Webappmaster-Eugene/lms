import { createLocalReq } from 'payload'
import { getPayload } from '@/lib/payload'
import { StudentAnalyticsError } from '@/lib/student-analytics'
import { logger } from '@/lib/telemetry'
import { getAuthoritativeLearningPolicy } from '@/server/learning-access-policy'
import { studentAnalyticsSnapshot } from '@/server/student-analytics'
import { studentLearning, studentsOverview } from '@/server/learning-analytics'
import { parsePeriod, parseStudentFilter, parseStudentSort } from '@/lib/learning-analytics'
import { engagementMetrics, historySubjects, type EngagementMetric, type HistorySubject } from '@/lib/learning-engagement'
import { engagementCourse, engagementHistory, engagementLesson, engagementMaterials, engagementOverview, engagementRange, engagementSession } from '@/server/learning-engagement'

export const dynamic = 'force-dynamic'
const response = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' } })
function positive(raw: string | null, fallback?: number) {
  const value = raw === null && fallback !== undefined ? fallback : Number(raw)
  if (!Number.isSafeInteger(value) || value < 1 || value > 1_000_000) throw new StudentAnalyticsError('Некорректный номер')
  return value
}

export async function GET(request: Request) {
  try {
    const payload = await getPayload()
    const headers = new Headers(request.headers)
    const authorization = headers.get('authorization')
    if (authorization !== null) {
      if (!/^(JWT|Bearer) \S+$/.test(authorization)) return response({ error: 'Войдите в аккаунт' }, 401)
      headers.delete('cookie')
    }
    const { user } = await payload.auth({ headers })
    if (!user) return response({ error: 'Войдите в аккаунт' }, 401)
    if ((await getAuthoritativeLearningPolicy(payload, user.id)).role !== 'admin') return response({ error: 'Просмотр доступен только администратору' }, 403)
    const url = new URL(request.url)
    const req = await createLocalReq({ user }, payload)
    const kind = url.searchParams.get('kind')
    if (kind === 'overview') {
      const rawMetric = url.searchParams.get('metric') ?? 'visited'
      if (!Object.hasOwn(engagementMetrics, rawMetric)) throw new StudentAnalyticsError('Неизвестный показатель')
      return response(await engagementOverview(payload, engagementRange(url.searchParams), url.searchParams.get('test') === '1', rawMetric as EngagementMetric, positive(url.searchParams.get('page'), 1)))
    }
    if (kind === 'history' || kind === 'session' || kind === 'lesson' || kind === 'course' || kind === 'materials') {
      const target = positive(url.searchParams.get('user'))
      await payload.findByID({ collection: 'users', id: target, select: {}, depth: 0, overrideAccess: false, req })
      const range = engagementRange(url.searchParams)
      const page = positive(url.searchParams.get('page'), 1)
      if (kind === 'history') return response(await engagementHistory(payload, target, range, page))
      if (kind === 'materials') {
        const subject = url.searchParams.get('subject') ?? ''
        if (!Object.hasOwn(historySubjects, subject)) throw new StudentAnalyticsError('Неизвестный раздел')
        return response(await engagementMaterials(payload, target, range, subject as HistorySubject, page))
      }
      if (kind === 'course') return response(await engagementCourse(payload, target, positive(url.searchParams.get('course')), page))
      if (kind === 'lesson') return response(await engagementLesson(payload, target, positive(url.searchParams.get('lesson')), range, page))
      const session = url.searchParams.get('session') ?? ''
      if (!session || session.length > 512) throw new StudentAnalyticsError('Некорректный номер занятия')
      return response(await engagementSession(payload, target, range, session, page))
    }
    if (kind === 'students') {
      const search = (url.searchParams.get('search') ?? '').trim()
      if (search.length > 100) throw new StudentAnalyticsError('Поиск слишком длинный')
      return response(await studentsOverview(payload, req, {
        period: parsePeriod(url.searchParams.get('period')),
        filter: parseStudentFilter(url.searchParams.get('filter')),
        search,
        showTest: url.searchParams.get('test') === '1',
        sort: parseStudentSort(url.searchParams.get('sort')),
        descending: url.searchParams.get('dir') !== 'asc',
        page: positive(url.searchParams.get('page'), 1),
      }))
    }
    const userId = positive(url.searchParams.get('user'))
    const snapshot = await studentAnalyticsSnapshot(payload, user, userId, positive(url.searchParams.get('sessionsPage'), 1), positive(url.searchParams.get('eventsPage'), 1))
    // Обучение и заморозка - только у учеников: у администратора нет назначений и сроков доступа.
    return response(snapshot.student.role === 'admin' ? snapshot : { ...snapshot, learning: await studentLearning(payload, req, userId) })
  } catch (error) {
    if (error instanceof StudentAnalyticsError) return response({ error: error.message }, error.status)
    const status = error instanceof Error && 'status' in error && typeof error.status === 'number' ? error.status : 500
    if (status < 500) return response({ error: 'Ученик не найден' }, status)
    logger.error('Student analytics read failed', error)
    return response({ error: 'Не удалось загрузить аналитику' }, 500)
  }
}
