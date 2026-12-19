import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { renderToReadableStream } from 'react-dom/server.node'
import { renderServerPage } from '../helpers/render-server-page'

const mocks = vi.hoisted(() => ({ find: vi.fn(), history: vi.fn(), loadCourse: vi.fn(), week: vi.fn(() => null) }))
vi.mock('@/server/learning-request', () => ({
  getLearningRequest: async () => ({
    payload: { find: mocks.find, count: async () => ({ totalDocs: 0 }) },
    user: { id: 8, role: 'student', firstName: 'Иван' },
    req: {},
  }),
}))
vi.mock('@/server/learning-access', () => ({
  getLearningAccess: async () => ({ accessibleCourseIds: [10], canAccessLessonMetadata: () => true }),
}))
vi.mock('@/server/learning-history', () => ({ recentLearningCourses: mocks.history }))
vi.mock('@/lib/course-lessons', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/course-lessons')>(),
  loadCourseLessons: mocks.loadCourse,
}))
vi.mock('@/components/learning/WeeklyLearning', () => ({ WeeklyLearning: mocks.week }))
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }))

const { default: DashboardPage } = await import('@/app/(frontend)/(lists)/page')
const programme = {
  allIds: new Map([['10', ['1', '2']]]),
  ordered: new Map([['10', [
    { id: '1', slug: 'intro', title: 'Введение' },
    { id: '2', slug: 'second', title: 'Второй урок' },
  ]]]),
}

describe('потоковая загрузка главной', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.find.mockImplementation(async ({ collection }: { collection: string }) => {
      const docs = {
        courses: [{ id: 10, title: 'Мой курс', slug: 'course' }],
        'user-progress': [{ lesson: 1, updatedAt: '2026-12-19T10:00:00Z' }],
        lessons: [{ id: 1, course: 10 }],
      }
      return { docs: docs[collection as keyof typeof docs] ?? [], hasNextPage: false, totalDocs: 0 }
    })
    mocks.loadCourse.mockResolvedValue(programme)
    mocks.history.mockResolvedValue([])
  })

  it('показывает точную ссылку с позицией до загрузки программ курсов', async () => {
    mocks.history.mockResolvedValue([{
      lessonId: 1, title: 'Недавний урок', courseId: 10, course: 'Мой курс', courseSlug: 'course',
      href: '/lessons/intro?video=last#video-last', lastViewedAt: '2026-12-20T08:00:00Z',
      videoTitle: 'Часть 2', seconds: 85,
    }])
    const slow = Promise.withResolvers<typeof programme>()
    mocks.loadCourse.mockReturnValue(slow.promise)
    const stream = await renderToReadableStream(<main>{await DashboardPage()}</main>)
    const reader = stream.getReader()
    const decoder = new TextDecoder()
    let html = ''
    try {
      while (!html.includes('Ваше обучение')) {
        const chunk = await reader.read()
        if (chunk.done) break
        html += decoder.decode(chunk.value, { stream: true })
      }
      expect(html).toContain('Недавний урок')
      expect(html).toContain('href="/lessons/intro?video=last#video-last"')
      expect(html).toContain('1:25')
      expect(html).not.toContain('Мои курсы')
      expect(mocks.week).toHaveBeenCalledOnce()
    } finally {
      slow.resolve(programme)
    }
    await stream.allReady
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      html += decoder.decode(chunk.value, { stream: true })
    }
    expect(html).toContain('Мои курсы')
    expect(mocks.loadCourse).toHaveBeenCalledOnce()
    expect(mocks.history).toHaveBeenCalledOnce()
    expect(mocks.find).toHaveBeenCalledWith(expect.objectContaining({
      collection: 'user-progress', overrideAccess: false, where: { user: { equals: 8 }, isCompleted: { equals: true } },
    }))
  })

  it('без истории предлагает первый непройденный урок начатого курса', async () => {
    const html = await renderServerPage(await DashboardPage())
    expect(html).toContain('href="/lessons/second"')
    expect(html).toContain('Второй урок')
    expect(html).not.toContain('Ваше обучение')
  })
})
