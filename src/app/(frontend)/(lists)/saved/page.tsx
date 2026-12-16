import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

import { SavedList } from '@/components/bookmarks/SavedList'
import { loadSaved } from '@/lib/bookmarks'
import { getLearningRequest } from '@/server/learning-request'

export const metadata: Metadata = {
  title: 'Сохранённое',
}

export default async function SavedPage() {
  const { payload, user } = await getLearningRequest()
  if (!user) redirect('/login')

  const items = await loadSaved(payload, user.id, user)

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl font-bold text-foreground sm:text-2xl">Сохранённое</h1>
        <p className="text-sm text-muted-foreground">Уроки, задачи и гайды, к которым вы хотели вернуться</p>
      </div>
      <SavedList items={items} />
    </div>
  )
}
