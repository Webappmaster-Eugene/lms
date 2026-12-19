import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToReadableStream } from 'react-dom/server.node'
import { renderServerPage } from '../helpers/render-server-page'

const mocks = vi.hoisted(() => ({ find: vi.fn(), warn: vi.fn(), programme: vi.fn(), allowed: true, visible: true }))
vi.mock('@/server/learning-request', () => ({
  getLearningRequest: async () => ({ payload: { find: mocks.find, logger: { warn: mocks.warn } }, user: { id: 8, role: 'student' }, req: {} }),
}))
vi.mock('@/server/learning-access', () => ({
  getLearningAccess: async () => ({ canBrowseLessonMetadata: () => mocks.visible, canAccessLessonMetadata: () => mocks.allowed }),
}))
vi.mock('@/server/learning-state', () => ({ getLearningState: async () => ({ userId: 8, positions: {} }) }))
vi.mock('@/lib/learning-observability', () => ({ recordLearningAccess: vi.fn() }))
vi.mock('@/lib/course-completion', () => ({ loadPublishedProgrammeLessons: mocks.programme }))
vi.mock('next/link', async () => (await import('../helpers/component-mocks')).linkMock())
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('404') }, useRouter: () => ({}) }))
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/components/lesson/LessonComments', () => ({ LessonComments: () => null }))
vi.mock('@/components/lesson/CompletionButton', () => ({
  CompletionButton: ({ completesCourse, isCompleted, progressId }: { completesCourse: boolean; isCompleted: boolean; progressId?: string }) => (
    <button data-progress={progressId} aria-pressed={isCompleted}>{completesCourse ? 'Завершить курс' : 'Завершить урок'}</button>
  ),
}))

const { default: LessonPage } = await import('@/app/(frontend)/lessons/[slug]/page')
const params = { params: Promise.resolve({ slug: 'intro' }) }
const lesson = { id: 1, title: 'Введение', slug: 'intro', course: 10, isPublished: true }
const lessons = [lesson, { ...lesson, id: 2, title: 'Продолжение', slug: 'next' }]
const page = (docs: unknown[]) => ({ docs, hasNextPage: false })

function setup(progress: Promise<number[]>, feedbackFails = false, secondary?: Promise<void>) {
  mocks.find.mockImplementation(async ({ collection, where, depth }: { collection: string; where: Record<string, unknown>; depth: number }) => {
    if (feedbackFails && collection === 'lesson-feedback') throw new Error('test')
    if (collection === 'user-progress') {
      const completed = await progress
      return page([
        ...completed.map(lesson => ({ id: lesson + 40, lesson, isCompleted: true })),
        ...(completed.includes(1) ? [] : [{ id: 41, lesson: 1, isCompleted: false }]),
      ])
    }
    if (collection === 'bookmarks' || collection === 'sections' || (collection === 'lessons' && !where.slug)) await secondary
    if (collection !== 'lessons') return page([])
    if (!where.slug) return page(lessons)
    if (!depth) return page([lesson])
    return page([{ ...lesson, course: { id: 10, title: 'Курс', slug: 'course' }, content: [{ blockType: 'text', content: 'Материал урока' }] }])
  })
}

describe('потоковая загрузка урока', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.allowed = true
    mocks.visible = true
    setup(Promise.resolve([]))
  })

  it('проверяет доступ до выдачи скелетона и чтения материала', async () => {
    mocks.visible = false
    await expect(LessonPage(params)).rejects.toThrow('404')
    mocks.visible = true
    mocks.allowed = false
    const html = await renderServerPage(await LessonPage(params))
    expect(html).toContain('Доступ к этому уроку пока не назначен')
    expect(html).not.toContain('Загружаем урок')
    expect(html).not.toContain('Урок был полезен?')
    expect(mocks.find.mock.calls.some(([query]) => query.collection === 'lesson-feedback')).toBe(false)
    expect(mocks.find.mock.calls.every(([query]) => query.depth === 0)).toBe(true)
  })

  it('отдаёт материал, пока прогресс ещё не пришёл, и пропускает ненужную проверку сертификата', async () => {
    const { promise, resolve } = Promise.withResolvers<number[]>()
    setup(promise)
    const stream = await renderToReadableStream(<main>{await LessonPage(params)}</main>)
    const reader = stream.getReader()
    const decoder = new TextDecoder()
    let html = ''
    try {
      while (!html.includes('Материал урока')) {
        const chunk = await reader.read()
        if (chunk.done) break
        html += decoder.decode(chunk.value, { stream: true })
      }
      expect(html).toContain('Материал урока')
      expect(html).not.toContain('Завершить урок')
    } finally {
      resolve([])
    }
    await stream.allReady
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      html += decoder.decode(chunk.value, { stream: true })
    }
    expect(html).toContain('Завершить урок')
    expect(html).toContain('Урок был полезен?')
    expect(mocks.find).toHaveBeenCalledWith(expect.objectContaining({
      collection: 'lesson-feedback', overrideAccess: false, depth: 0,
      where: { user: { equals: 8 }, lesson: { equals: 1 } },
    }))
    expect(mocks.programme).not.toHaveBeenCalled()
  })

  it('отдаёт урок до программы курса и закладки, затем возвращает единственную запись снятой отметки', async () => {
    const secondary = Promise.withResolvers<void>()
    setup(Promise.resolve([]), false, secondary.promise)
    const stream = await renderToReadableStream(<main>{await LessonPage(params)}</main>)
    const reader = stream.getReader()
    const decoder = new TextDecoder()
    let html = ''
    try {
      while (!html.includes('Материал урока')) {
        const chunk = await reader.read()
        if (chunk.done) break
        html += decoder.decode(chunk.value, { stream: true })
      }
      expect(html).toContain('Материал урока')
      expect(html).not.toContain('Продолжение')
      expect(html).not.toContain('В сохранённое')
      expect(html).not.toContain('Завершить урок')
    } finally {
      secondary.resolve()
    }
    await stream.allReady
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      html += decoder.decode(chunk.value, { stream: true })
    }
    expect(html).toContain('Продолжение')
    expect(html).toContain('В сохранённое')
    expect(html).toContain('data-progress="41" aria-pressed="false"')
    const requests = mocks.find.mock.calls.filter(([query]) => query.collection === 'user-progress')
    expect(requests).toHaveLength(1)
    expect(requests[0][0]).toMatchObject({
      overrideAccess: false, depth: 0,
      where: { user: { equals: 8 }, lesson: { in: [1, 2] }, or: [{ isCompleted: { equals: true } }, { lesson: { equals: 1 } }] },
    })
  })

  it('при сбое чтения отзыва оставляет урок и завершение, не показывает пустую оценку', async () => {
    setup(Promise.resolve([]), true)
    const html = await renderServerPage(await LessonPage(params))
    expect(html).toContain('Материал урока')
    expect(html).toContain('Завершить урок')
    expect(html).toContain('Отзывы временно недоступны')
    expect(html).not.toContain('Урок был полезен?')
    expect(mocks.warn).toHaveBeenCalledOnce()
  })

  it.each([2, 3])('сверяет полную программу из %i уроков перед последней отметкой', async count => {
    setup(Promise.resolve([2]))
    mocks.programme.mockResolvedValue(Array.from({ length: count }, (_, index) => ({ id: index + 1 })))
    const html = await renderServerPage(await LessonPage(params))
    expect(html).toContain(count === 2 ? 'Завершить курс' : 'Завершить урок')
    expect(mocks.programme).toHaveBeenCalledOnce()
  })
})
