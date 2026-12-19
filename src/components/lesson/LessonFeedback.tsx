'use client'

import { useState } from 'react'
import { ThumbsDown, ThumbsUp } from 'lucide-react'

import { cn } from '@/lib/utils'
import type { LessonFeedback as Feedback } from '@/payload-types'

type Answer = Pick<Feedback, 'helpful' | 'comment'>

type Props = {
  lessonId: number
  userId: number
  initial: Answer | null
  maxComment: number
}

export function LessonFeedback({ lessonId, userId, initial, maxComment }: Props) {
  const [saved, setSaved] = useState(initial)
  const [comment, setComment] = useState(initial?.comment ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const dirty = comment.trim() !== (saved?.comment ?? '')

  async function save(answer: Answer) {
    if (busy) return
    setBusy(true)
    setMessage('')
    setError('')
    try {
      const result = await fetch('/api/lesson-feedback/rate', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lessonId, expectedUserId: userId, ...answer }),
      })
      if (!result.ok) {
        setError([401, 403, 404].includes(result.status)
          ? 'Проверьте доступ к уроку и обновите страницу.'
          : 'Не удалось сохранить отзыв. Попробуйте ещё раз.')
        return
      }
      const next: Answer = await result.json()
      setSaved(next)
      if (!dirty || answer.comment !== undefined) setComment(next.comment ?? '')
      setMessage(answer.comment === undefined ? 'Оценка сохранена' : next.comment ? 'Комментарий сохранён' : 'Комментарий удалён')
    } catch {
      setError('Не удалось сохранить отзыв. Проверьте соединение и попробуйте ещё раз.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="lesson-feedback-title" className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="lesson-feedback-title" className="mr-auto text-base font-semibold">Урок был полезен?</h2>
        <div className="flex gap-2">
          {(['yes', 'no'] as const).map(helpful => {
            const selected = saved?.helpful === helpful
            const Icon = helpful === 'yes' ? ThumbsUp : ThumbsDown
            return (
              <button
                key={helpful}
                type="button"
                aria-pressed={selected}
                disabled={busy}
                onClick={() => { if (!selected) void save({ helpful }) }}
                className={cn(
                  'inline-flex min-h-11 items-center gap-2 rounded-lg border px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60',
                  selected ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-accent',
                )}
              >
                <Icon className="size-4" aria-hidden="true" />
                {helpful === 'yes' ? 'Да' : 'Нет'}
              </button>
            )
          })}
        </div>
      </div>
      <p className="text-sm text-muted-foreground">Ментор увидит ваше имя и отзыв. Ответ можно изменить.</p>
      {saved && (
        <form className="space-y-2" onSubmit={event => {
          event.preventDefault()
          if (dirty) void save({ helpful: saved.helpful, comment: comment.trim() })
        }}>
          <label htmlFor="lesson-feedback-comment" className="block text-sm font-medium">
            {saved.helpful === 'yes' ? 'Что помогло разобраться?' : 'Что стоит объяснить подробнее?'}
          </label>
          <textarea
            id="lesson-feedback-comment"
            className="block w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-ring"
            rows={2}
            placeholder="Комментарий по желанию"
            value={comment}
            maxLength={maxComment}
            disabled={busy}
            onChange={event => { setComment(event.target.value); setMessage(''); setError('') }}
          />
          <button type="submit" disabled={!dirty || busy} className="min-h-11 rounded-lg border border-border px-4 text-sm font-medium hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60">
            {saved.comment && !comment.trim() ? 'Удалить комментарий' : 'Сохранить комментарий'}
          </button>
        </form>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {(busy || message) && <p role="status" className="text-sm text-muted-foreground">{busy ? 'Сохраняем…' : message}</p>}
    </section>
  )
}
