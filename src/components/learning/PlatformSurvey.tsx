'use client'

import { useState, type FormEvent } from 'react'

function Rating({ name, label, low, high, recommend = false }: {
  name: string; label: string; low: string; high: string; recommend?: boolean
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="font-medium">{label}</legend>
      <p className="mb-2 mt-1 text-muted-foreground">{recommend ? 0 : 1} - {low}, {recommend ? 10 : 5} - {high}</p>
      <div className="flex flex-wrap gap-1.5">
        {Array.from({ length: recommend ? 11 : 5 }, (_, i) => i + (recommend ? 0 : 1)).map(score => (
          <label key={score} className="cursor-pointer">
            <input type="radio" name={name} value={score} required className="peer sr-only" />
            <span className="grid size-11 place-items-center rounded-lg border border-input font-medium peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring">{score}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function PlatformSurvey({ userId }: { userId: number }) {
  const [status, setStatus] = useState<'idle' | 'saving' | 'error' | 'sent'>('idle')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (status === 'saving') return
    const form = new FormData(event.currentTarget)
    setStatus('saving')
    try {
      const result = await fetch('/api/platform-feedback?depth=0', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user: userId, satisfaction: Number(form.get('satisfaction')), ease: Number(form.get('ease')),
          recommendation: Number(form.get('recommendation')), obstacles: form.get('obstacles'), suggestions: form.get('suggestions'),
        }),
      })
      setStatus(result.ok ? 'sent' : 'error')
    } catch {
      setStatus('error')
    }
  }

  if (status === 'sent') return <p role="status" className="font-medium text-success">Спасибо! Ваш отзыв сохранён.</p>
  return (
    <details className="border-t border-border pt-2 text-sm">
      <summary className="cursor-pointer py-3 font-semibold text-primary focus-visible:outline-2 focus-visible:outline-ring">Оценить платформу</summary>
      <form onSubmit={submit}>
        <fieldset disabled={status === 'saving'} className="min-w-0 space-y-5">
          <p className="text-muted-foreground">Администратор увидит ваши ответы и имя. Выберите три оценки. Пояснения можно пропустить. Отправить отзыв можно один раз.</p>
          <Rating name="satisfaction" label="Насколько вы довольны платформой?" low="совсем не доволен" high="полностью доволен" />
          <Rating name="ease" label="Насколько удобно проходить уроки?" low="очень неудобно" high="очень удобно" />
          <label className="block font-medium">Что мешает заниматься чаще?
            <textarea name="obstacles" rows={2} maxLength={1000} className="mt-2 block w-full rounded-lg border border-input bg-background p-3 font-normal" />
          </label>
          <label className="block font-medium">Чего вам не хватает на платформе?
            <textarea name="suggestions" rows={2} maxLength={1000} className="mt-2 block w-full rounded-lg border border-input bg-background p-3 font-normal" />
          </label>
          <Rating name="recommendation" label="Насколько вероятно, что вы порекомендуете платформу знакомому?" low="точно нет" high="обязательно порекомендую" recommend />
          {status === 'error' && <p role="alert" className="text-destructive">Не удалось сохранить отзыв. Проверьте соединение и попробуйте ещё раз.</p>}
          <button type="submit" className="min-h-11 rounded-lg bg-primary px-4 font-medium text-primary-foreground disabled:opacity-60">
            {status === 'saving' ? 'Отправляем…' : 'Отправить отзыв'}
          </button>
        </fieldset>
      </form>
    </details>
  )
}
