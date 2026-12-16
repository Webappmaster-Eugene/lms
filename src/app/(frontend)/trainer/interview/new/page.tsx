import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getTrainerAccess } from '@/server/trainer-access'
import { getLearningRequest } from '@/server/learning-request'
import { InterviewStart } from '@/components/trainer/interview/InterviewStart'

export const metadata: Metadata = { title: 'Собеседование' }
export default async function InterviewNewPage({ searchParams }: { searchParams: Promise<{ taskId?: string }> }) {
  const { taskId } = await searchParams
  const { payload, user, req } = await getLearningRequest()
  if (!user) redirect(`/login?redirect=${encodeURIComponent(`/trainer/interview/new${taskId ? `?taskId=${taskId}` : ''}`)}`)
  if (!user.isActive) return <p>Аккаунт неактивен. Обратитесь к наставнику.</p>
  if (!(await getTrainerAccess(payload, user, req)).hasAccess) return <p>Доступ к тренажёру не назначен. Обратитесь к наставнику.</p>
  return <div className="mx-auto max-w-6xl p-4 md:p-8"><InterviewStart taskId={taskId} /></div>
}
