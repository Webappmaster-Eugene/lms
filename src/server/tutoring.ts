import 'server-only'

import { sql } from '@payloadcms/db-postgres'
import type { Payload, PayloadRequest } from 'payload'

import { tutoringDisplayText } from '@/lib/tutoring-display'
import { relationId } from '@/lib/content-management/pages'
import { collectAllPages } from '@/lib/paginate'
import { isTutoringMeeting, tutoringHttpsUrl, type TutoringProgram, type TutoringStatus } from '@/lib/tutoring'
import type { TutoringMeeting, TutoringParticipant, TutoringReview, User } from '@/payload-types'
import { inTransaction, txDb } from '@/server/bootcamp-lead-events'
import { getAuthoritativeLearningPolicy } from '@/server/learning-access-policy'
import { archiveLearningEntry } from '@/server/learning-history-write'
import { tutoringOpenThrough } from '@/server/tutoring-access'
import { tutoringHomeworkProject, tutoringMergeRequest } from '@/server/tutoring-student-project'

export class TutoringProblem extends Error {}

export async function tutoringMeetings(payload: Payload, req: PayloadRequest, program: TutoringProgram, openThrough?: number) {
  const meetings = await collectAllPages(({ page, limit }) => payload.find({
    collection: 'tutoring-meetings', req, overrideAccess: true, depth: 0, page, limit, sort: 'number',
    where: { program: { equals: program }, ...(openThrough !== undefined ? { number: { less_than_equal: openThrough } } : {}) },
    select: { number: true, title: true, filename: true, deckPdf: true },
  }), { label: 'Программа репетиторства' })
  return meetings.map(row => ({ ...row, title: tutoringDisplayText(row.title) }))
}

type MeetingMaterial = Pick<TutoringMeeting, 'id' | 'title' | 'number' | 'homework' | 'filename' | 'deckPdf' | 'deckPptx' | 'deckOrigin' | 'updatedAt' | 'instructorNotes'>

export async function tutoringMeeting(payload: Payload, req: PayloadRequest, program: TutoringProgram, number: number, mentor: boolean): Promise<MeetingMaterial | null> {
  const { docs } = await payload.find({
    collection: 'tutoring-meetings', req, overrideAccess: true, depth: 1, limit: 1,
    where: { and: [{ program: { equals: program } }, { number: { equals: number } }] },
    select: { title: true, number: true, homework: true, filename: true, deckPdf: true, updatedAt: true, ...(mentor ? { deckPptx: true, deckOrigin: true, instructorNotes: true } as const : {}) },
    populate: { 'tutoring-deck-files': { filename: true } },
  })
  const meeting = docs[0]
  return meeting ? { ...meeting, title: tutoringDisplayText(meeting.title) } : null
}

export async function tutoringReviews(payload: Payload, req: PayloadRequest, participants: number[]) {
  if (!participants.length) return []
  return collectAllPages(({ page, limit }) => payload.find({
    collection: 'tutoring-reviews', req, overrideAccess: true, depth: 0, page, limit, sort: 'meeting',
    where: { participant: { in: participants } },
  }), { label: 'Журнал репетиторства' })
}

export async function tutoringParticipants(payload: Payload, req: PayloadRequest, streamId: number) {
  return collectAllPages(({ page, limit }) => payload.find({
    collection: 'tutoring-participants', req, overrideAccess: true, depth: 1, page, limit, sort: 'createdAt',
    where: { stream: { equals: streamId } },
    populate: { users: { email: true, firstName: true, lastName: true } },
  }), { label: 'Ученики в потоке репетиторства' })
}

type ReviewAction =
  | { kind: 'submit'; actor: User; url: string }
  | { kind: 'grade'; actor: User; status: TutoringStatus; feedback: string; expectedUpdatedAt: string }

export async function writeTutoringReview(payload: Payload, streamId: number, memberId: number, meeting: number, action: ReviewAction) {
  return inTransaction(payload, action.actor, async (req) => {
    if (action.kind === 'grade' && (await getAuthoritativeLearningPolicy(payload, action.actor.id, req)).role !== 'admin') {
      throw new TutoringProblem('Оценку сохраняет наставник')
    }
    const tx = await txDb(req)
    // Match account cleanup: the user row is locked before the participant row.
    await tx.execute(sql`select id from users where id = (select student_id from tutoring_participants where id = ${memberId}) for update`)
    await tx.execute(sql`select id from tutoring_participants where id = ${memberId} for update`)
    const member = await payload.findByID({ collection: 'tutoring-participants', id: memberId, depth: 1, req, overrideAccess: true })
    const stream = member.stream
    const student = relationId(member.student)
    if (student === null || !stream || typeof stream === 'number' || stream.id !== streamId || !isTutoringMeeting(meeting, stream.program)) {
      throw new TutoringProblem('Участник или встреча не найдены')
    }
    if (stream.awaitingFirstLecture) throw new TutoringProblem('Задание пока недоступно')
    if (action.kind === 'submit' && (student !== action.actor.id ||
      !member.active || stream.status !== 'active' || meeting > tutoringOpenThrough(stream, member))) {
      throw new TutoringProblem('Задание пока недоступно')
    }
    const material = await tutoringMeeting(payload, req, stream.program, meeting, false)
    if (!material) throw new TutoringProblem('Задание для этой встречи ещё не загружено')
    const { docs: [existing] } = await payload.find({
      collection: 'tutoring-reviews', req, overrideAccess: true, depth: 0, limit: 1,
      where: { and: [{ participant: { equals: memberId } }, { meeting: { equals: meeting } }] },
    })
    if (action.kind === 'submit' && (existing?.status === 'accepted' || existing?.status === 'submitted')) {
      throw new TutoringProblem(existing.status === 'accepted' ? 'Эта работа уже принята' : 'Работа уже на проверке')
    }
    if (action.kind === 'submit' && existing?.submissionUrl && action.url !== existing.submissionUrl) {
      throw new TutoringProblem('Исправления нужно сдать в той же работе GitLab')
    }
    if (action.kind === 'submit' && !existing?.submissionUrl) {
      if (!tutoringHttpsUrl(action.url)) throw new TutoringProblem('Введите HTTPS-ссылку на работу')
      const { project, waiting } = await tutoringHomeworkProject(payload, req, action.actor.id, stream.program)
      if (waiting) throw new TutoringProblem('Отправить работу можно после выдачи проекта GitLab')
      if (project?.projectUrl && !tutoringMergeRequest(project.projectUrl, action.url)) {
        throw new TutoringProblem('Вставьте ссылку на запрос на слияние своего учебного проекта')
      }
    }
    if (action.kind === 'grade' && (existing?.updatedAt ?? '') !== action.expectedUpdatedAt) {
      throw new TutoringProblem('Работа уже изменилась. Проверьте новую версию перед сохранением')
    }
    const data = action.kind === 'submit'
      ? { status: 'submitted' as const, submissionUrl: action.url }
      : { status: action.status, feedback: action.feedback }
    const saved = existing
      ? await payload.update({ collection: 'tutoring-reviews', id: existing.id, req, data, overrideAccess: true })
      : await payload.create({ collection: 'tutoring-reviews', req, data: { participant: memberId, meeting, ...data }, overrideAccess: true })
    await archiveLearningEntry(req, student, {
      key: `tutoring:${saved.id}:${saved.updatedAt}:${action.kind}`,
      kind: action.kind === 'submit' ? 'tutoring_submission' : 'tutoring_grade',
      at: saved.updatedAt, target: saved.id,
      details: { title: `${stream.title} · ${material.title}`, status: saved.status, ...(action.kind === 'grade' ? { comment: action.feedback } : {}) },
    })
    return saved
  })
}

export function tutoringStudentName(member: TutoringParticipant) {
  const student = member.student
  if (typeof student === 'number') return `Ученик №${student}`
  if (student.firstName === 'Ученик' && student.lastName === 'менторства') return student.email
  return [student.firstName, student.lastName].filter(Boolean).join(' ') || student.email
}

export function tutoringReviewMap(reviews: TutoringReview[]) {
  return new Map(reviews.map(review => [review.meeting, review]))
}
