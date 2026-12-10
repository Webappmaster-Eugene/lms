import 'server-only'

import { commitTransaction, createLocalReq, initTransaction, killTransaction, type Payload } from 'payload'
import type { User } from '@/payload-types'
import { StudentAnalyticsError } from '@/lib/student-analytics'
import { learningVideos } from '@/lib/learning-state'
import type { VideoInterval } from '@/lib/learning-engagement'
import { transactionDb } from '@/payload/hooks/learningAccessLock'
import { relationId } from '@/lib/relation-id'
import { accessibleLearningLesson } from '@/server/learning-state'
import { archiveLearningEntry } from '@/server/learning-history-write'
import { getAuthoritativeLearningPolicy } from '@/server/learning-access-policy'
import { sql } from '@payloadcms/db-postgres'

export function videoObservation(raw: unknown, now = Date.now()) {
  const invalid = () => new StudentAnalyticsError('Некорректные данные о воспроизведении')
  if (!raw || typeof raw !== 'object') throw invalid()
  const { key, lessonId, videoId, duration, intervals, at } = raw as Record<string, unknown>
  if (typeof key !== 'string' || !/^[0-9a-f-]{36}$/.test(key) ||
    typeof lessonId !== 'number' || !Number.isSafeInteger(lessonId) || lessonId < 1 ||
    typeof videoId !== 'string' || videoId.length > 160 ||
    typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0 || duration > 604800 ||
    typeof at !== 'number' || !Number.isFinite(at) || at < now - 86_400_000 || at > now + 60_000 ||
    !Array.isArray(intervals) || intervals.length < 1 || intervals.length > 20) throw invalid()
  const ranges: VideoInterval[] = intervals.map((item: unknown) => {
    if (!Array.isArray(item) || item.length !== 2 || typeof item[0] !== 'number' || typeof item[1] !== 'number') throw invalid()
    const [start, end] = item
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end > duration) throw invalid()
    return [start, end]
  })
  if (ranges.reduce((seconds, [start, end]) => seconds + end - start, 0) > 180) throw invalid()
  return { key, lessonId, videoId, duration, intervals: ranges, at: new Date(Math.min(at, now)).toISOString() }
}

export async function recordVideoEngagement(payload: Payload, user: User, headers: Headers, raw: unknown) {
  const input = videoObservation(raw)
  if ((await getAuthoritativeLearningPolicy(payload, user.id)).role !== 'student') return { recorded: false }
  const req = await createLocalReq({ user, req: { headers } }, payload)
  try {
    await initTransaction(req)
    const db = await transactionDb(req)
    await db.execute(sql`select id from users where id = ${user.id} for update`)
    const sid = '_sid' in user ? user._sid : null
    const current = await payload.findByID({ collection: 'users', id: user.id, select: { sessions: true, isActive: true }, req, overrideAccess: true })
    if (!sid || current.isActive === false || !current.sessions?.some(session => session.id === sid && Date.parse(session.expiresAt) > Date.now())) {
      throw new StudentAnalyticsError('Сессия завершена', 401)
    }
    const lesson = await accessibleLearningLesson(payload, user, input.lessonId, req)
    const video = learningVideos(lesson).find(item => item.id === input.videoId)
    if (!video) throw new StudentAnalyticsError('Видео обновлено. Обновите страницу', 409)
    await archiveLearningEntry(req, user.id, {
      key: `video:${user.id}:${input.key}`, kind: 'video_playback', at: input.at, lesson: lesson.id,
      course: relationId(lesson.course), details: { id: video.id, title: video.title, duration: input.duration, intervals: input.intervals },
    })
    await commitTransaction(req)
    return { recorded: true }
  } catch (error) { await killTransaction(req); throw error }
}
