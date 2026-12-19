import { describe, it, expect, beforeEach, vi } from 'vitest'

import { cleanupLessonRelations } from '@/payload/hooks/cleanupLessonRelations'

const remove = vi.fn()

type HookArgs = Parameters<typeof cleanupLessonRelations>[0]

function run(id: number | string = 847) {
  return cleanupLessonRelations({
    id,
    req: { payload: { delete: remove } },
  } as unknown as HookArgs)
}

beforeEach(() => {
  vi.clearAllMocks()
  remove.mockResolvedValue({ docs: [] })
})

describe('удаление урока', () => {
  it('удаляет отзывы, прогресс, заметки, комментарии и закладки по ID урока', async () => {
    await run(847)

    expect(remove.mock.calls.map(([args]) => args.collection)).toEqual([
      'lesson-feedback',
      'lesson-learning-states',
      'user-progress',
      'notes',
      'comments',
      'bookmarks',
    ])
    expect(remove.mock.calls.every(([args]) => args.where.lesson.equals === 847)).toBe(true)
  })

  it('запросы идут в транзакции запроса', async () => {
    await run()

    expect(remove.mock.calls.every(([args]) => 'req' in args)).toBe(true)
  })

  it('сбой очистки не проглатывается — удаление должно упасть явно', async () => {
    remove.mockRejectedValueOnce(new Error('нет доступа'))

    await expect(run()).rejects.toThrow('нет доступа')
  })
})
