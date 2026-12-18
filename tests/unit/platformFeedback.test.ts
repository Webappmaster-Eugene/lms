import type { Access, CollectionBeforeValidateHook } from 'payload'
import { describe, expect, it, vi } from 'vitest'

import { PlatformFeedback } from '@/payload/collections/PlatformFeedback'

const access = PlatformFeedback.access
const validate = PlatformFeedback.hooks?.beforeValidate?.[0]
if (!access?.create || !access.read || !access.update || !access.delete || !validate) throw new Error('Не настроена защита отзывов')

function request(role: 'admin' | 'student' | null) {
  return {
    req: {
      user: role ? { id: 12, role: role === 'admin' ? 'student' : 'admin' } : null,
      payload: { find: vi.fn(async () => ({ docs: [{ role }] })) },
    },
  } as unknown as Parameters<Access>[0]
}

const answer = { user: 12, satisfaction: 5, ease: 1, recommendation: 0 }
const submit = async (data: Record<string, unknown>) => validate({
  ...request('student'), operation: 'create', data,
} as Parameters<CollectionBeforeValidateHook>[0])

describe('отзывы о платформе', () => {
  it.each(['student', 'admin', null] as const)('проверяет роль %s по политике, даже когда в сессии устаревшие данные', async role => {
    const input = request(role)
    expect(await access.create?.(input)).toBe(role === 'student')
    expect(await access.read?.(input)).toBe(role === 'admin')
    expect(await access.update?.(input)).toBe(false)
    expect(await access.delete?.(input)).toBe(role === 'admin')
  })

  it('отклоняет чужой идентификатор, дробную оценку и объект вместо текста', async () => {
    await expect(submit({ ...answer, user: 7 })).rejects.toMatchObject({ status: 403 })
    await expect(submit({ ...answer, ease: 1.5 })).rejects.toMatchObject({ status: 400 })
    await expect(submit({ ...answer, obstacles: {} })).rejects.toMatchObject({ status: 400 })
  })

  it('сохраняет нулевую рекомендацию и отбрасывает посторонние поля', async () => {
    expect(await submit({ ...answer, suggestions: '  Конспект  ', id: 200 })).toEqual({ ...answer, suggestions: 'Конспект' })
  })
})
