import { afterEach, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { LessonFeedback } from '@/components/lesson/LessonFeedback'

const props = { lessonId: 25, userId: 17, maxComment: 1000 }
const first = { helpful: 'no', comment: 'Слишком быстро' } as const
const vote = (name: string) => screen.getByRole('button', { name })

afterEach(() => vi.unstubAllGlobals())

it('не отправляет отзыв при открытии и повторном выборе уже сохранённого ответа', async () => {
  const request = vi.fn().mockResolvedValueOnce(Response.json({ helpful: 'yes', comment: null }))
  vi.stubGlobal('fetch', request)
  const user = userEvent.setup()
  render(<LessonFeedback {...props} initial={null} />)
  expect(request).not.toHaveBeenCalled()
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  await user.click(vote('Да'))
  expect(await screen.findByRole('status')).toHaveTextContent('Оценка сохранена')
  expect(vote('Да')).toHaveAttribute('aria-pressed', 'true')
  await user.click(vote('Да'))
  expect(request).toHaveBeenCalledTimes(1)
  expect(request).toHaveBeenCalledWith('/api/lesson-feedback/rate', expect.objectContaining({
    method: 'PUT',
    body: JSON.stringify({ lessonId: 25, expectedUserId: 17, helpful: 'yes' }),
  }))
})

it('показывает прошлый ответ и сохраняет черновик комментария при смене оценки', async () => {
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json({ ...first, helpful: 'yes' }))
    .mockResolvedValueOnce(Response.json({ helpful: 'yes', comment: 'Разобрался' }))
    .mockResolvedValueOnce(Response.json({ helpful: 'yes', comment: null }))
  vi.stubGlobal('fetch', request)
  const user = userEvent.setup()
  render(<LessonFeedback {...props} initial={first} />)
  expect(vote('Нет')).toHaveAttribute('aria-pressed', 'true')
  const text = screen.getByRole('textbox')
  expect(text).toHaveValue(first.comment)
  expect(text).toHaveAttribute('maxlength', '1000')
  await user.clear(text)
  await user.type(text, ' Разобрался ')
  await user.click(vote('Да'))
  expect(text).toHaveValue(' Разобрался ')
  expect(JSON.parse(request.mock.calls[0][1].body)).not.toHaveProperty('comment')
  await user.click(vote('Сохранить комментарий'))
  expect(JSON.parse(request.mock.calls[1][1].body)).toMatchObject({ helpful: 'yes', comment: 'Разобрался' })
  expect(text).toHaveValue('Разобрался')
  await user.clear(text)
  await user.click(vote('Удалить комментарий'))
  expect(JSON.parse(request.mock.calls[2][1].body)).toMatchObject({ helpful: 'yes', comment: '' })
  expect(screen.getByRole('status')).toHaveTextContent('Комментарий удалён')
})

it('во время записи блокирует повторные действия, при сбое сохраняет прошлую оценку и текст', async () => {
  const pending = Promise.withResolvers<Response>()
  vi.stubGlobal('fetch', vi.fn().mockReturnValueOnce(pending.promise))
  const user = userEvent.setup()
  render(<LessonFeedback {...props} initial={first} />)
  await user.click(vote('Да'))
  expect(vote('Да')).toBeDisabled()
  expect(vote('Нет')).toBeDisabled()
  expect(screen.getByRole('textbox')).toBeDisabled()
  pending.resolve(new Response(null, { status: 500 }))
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Попробуйте ещё раз'))
  expect(vote('Нет')).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('textbox')).toHaveValue(first.comment)
  expect(vote('Да')).toBeEnabled()
})
