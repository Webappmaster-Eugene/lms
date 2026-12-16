import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getLearningRequest } from '@/server/learning-request'
import { NotificationInbox } from '@/components/notifications/NotificationInbox'

export const metadata: Metadata = { title: 'Уведомления' }

export default async function NotificationsPage() {
  const { user } = await getLearningRequest()
  if (!user) redirect('/login?redirect=%2Fnotifications')
  return <div className="mx-auto max-w-3xl space-y-6"><div className="space-y-2"><h1 className="text-xl font-bold sm:text-2xl">Уведомления</h1><p className="text-sm text-muted-foreground">Ответы ментора, достижения и напоминания - в одном месте.</p></div><NotificationInbox userId={user.id} /></div>
}
