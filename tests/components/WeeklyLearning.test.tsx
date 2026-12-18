import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PlatformSurvey } from '@/components/learning/PlatformSurvey'
import { WeeklyLearning } from '@/components/learning/WeeklyLearning'
import { learningWeek } from '@/lib/learning-week'

const request = vi.hoisted(() => vi.fn())
vi.mock('@/server/learning-request', () => ({ getLearningRequest: request }))
vi.mock('@/lib/telemetry', () => ({ logger: { error: vi.fn() } }))
vi.mock('next/link', async () => (await import('../helpers/component-mocks')).linkMock())

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('неделя ученика', () => {
  it('объединяет курсы в один день, берёт семь московских дней, включая сегодня', () => {
    const row = { day: '2026-12-12', minutes: 5, lessonsCompleted: 1, trainerSolved: 0 }
    const week = learningWeek([
      { ...row, day: '2026-12-11' }, row, row,
      { ...row, day: '2026-12-18', minutes: 0, lessonsCompleted: 0, trainerSolved: 1 },
      { ...row, day: '2026-12-19' },
    ], Date.parse('2026-12-17T21:00:00Z'))
    expect(week).toMatchObject({ active: 2, minutes: 10, lessons: 2, tasks: 1 })
    expect(week.days).toHaveLength(7)
    expect(week.days[0]).toMatchObject({ day: '2026-12-12', minutes: 10 })
    expect(week.days[6].day).toBe('2026-12-18')
  })

  it('ограничивает все выборки владельцем, скрывает заполненную анкету и показывает пустую неделю', async () => {
    const find = vi.fn().mockResolvedValue({ docs: [], hasNextPage: false })
    const count = vi.fn().mockResolvedValueOnce({ totalDocs: 0 }).mockResolvedValueOnce({ totalDocs: 1 })
    request.mockResolvedValue({ user: { id: 8, role: 'student' }, req: {}, payload: { count, find } })
    render(await WeeklyLearning())
    for (const [options] of [...find.mock.calls, ...count.mock.calls]) expect(options.where.user).toEqual({ equals: 8 })
    expect(screen.getByText('0 мин')).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(7)
    expect(screen.queryByText('Оценить платформу')).not.toBeInTheDocument()
  })

  it('не показывает форму администраторам', async () => {
    request.mockResolvedValue({ user: { id: 1, role: 'admin' } })
    expect(await WeeklyLearning()).toBeNull()
  })
})

it('ученик может пропустить опрос, отправить нулевую рекомендацию и повторить запрос без потери текста', async () => {
  const fetcher = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(Response.json({}, { status: 201 }))
  vi.stubGlobal('fetch', fetcher)
  const user = userEvent.setup()
  render(<PlatformSurvey userId={8} />)
  await user.click(screen.getByText('Оценить платформу'))
  await user.click(screen.getByRole('button', { name: 'Отправить отзыв' }))
  expect(fetcher).not.toHaveBeenCalled()
  for (const [label, value] of [[/довольны/, '5'], [/удобно проходить/, '4'], [/порекомендуете/, '0']] as const) {
    await user.click(within(screen.getByRole('group', { name: label })).getByRole('radio', { name: value }))
  }
  await user.type(screen.getByLabelText('Чего вам не хватает на платформе?'), 'Конспекты')
  await user.click(screen.getByRole('button', { name: 'Отправить отзыв' }))
  expect(await screen.findByRole('alert')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Отправить отзыв' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Ваш отзыв сохранён')
  expect(fetcher.mock.calls[1][0]).toBe('/api/platform-feedback?depth=0')
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ user: 8, satisfaction: 5, ease: 4, recommendation: 0, obstacles: '', suggestions: 'Конспекты' })
})
