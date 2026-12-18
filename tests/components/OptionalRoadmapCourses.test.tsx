import { describe, expect, it, vi } from 'vitest'

import { renderServerPage } from '../helpers/render-server-page'

vi.mock('next/link', async () => (await import('../helpers/component-mocks')).linkMock())
vi.mock('next/navigation', async () => (await import('../helpers/url-navigation')).urlNavigationMock())
vi.mock('@/server/learning-request', () => ({ getLearningRequest: vi.fn() }))
vi.mock('@/server/learning-access', () => ({ getLearningAccess: () => ({
  catalogVisibility: 'catalog',
  canBrowseRoadmap: () => true,
  canBrowseCourse: () => true,
  canAccessCourse: () => true,
  canBrowseLessonMetadata: () => true,
  canAccessLessonMetadata: () => true,
  canReadNodeDescription: () => true,
  canBrowseNode: () => true,
}) }))
vi.mock('@/server/learning-catalog', () => ({
  getRoadmapContent: vi.fn(),
  getLearningCatalog: () => ({}),
  sharedRoadmapsByCourse: () => new Map(),
}))
vi.mock('@/server/roadmap-node-extras', () => ({ getRoadmapNodeExtras: () => new Map() }))

const { getLearningRequest } = await import('@/server/learning-request')
const { getRoadmapContent } = await import('@/server/learning-catalog')
const { default: Roadmaps } = await import('@/app/(frontend)/(lists)/roadmaps/page')
const { default: Roadmap } = await import('@/app/(frontend)/roadmaps/[slug]/page')

async function renderProgramme(completed: number[], onlyOptional = false) {
  const courses = [
    { id: 1, title: 'Вёрстка', slug: 'layout', isOptional: true, isPublished: true, roadmap: 7, roadmapNode: 8 },
    { id: 2, title: 'HTML', slug: 'html', isOptional: false, isPublished: true, roadmap: 7, roadmapNode: 8, prerequisites: [1] },
  ].filter((course) => !onlyOptional || course.isOptional)
  const docs: Record<string, unknown[]> = {
    roadmaps: [{ id: 7, title: 'Фронтенд', slug: 'frontend' }],
    courses,
    lessons: courses.map(({ id, title, slug }) => ({ id, title, slug, course: id, isPublished: true })),
    'user-progress': completed.map((lesson) => ({ lesson })),
    sections: [],
  }
  const find = ({ collection }: { collection: string }) => ({ docs: docs[collection], hasNextPage: false })
  vi.mocked(getLearningRequest).mockResolvedValue({ payload: { find }, user: { id: 4, role: 'student' }, req: {} } as unknown as Awaited<ReturnType<typeof getLearningRequest>>)
  vi.mocked(getRoadmapContent).mockResolvedValue({
    courses,
    nodes: [{ id: 8, nodeId: 'frontend-base', roadmap: 7, label: 'Веб', nodeType: 'topic', course: 1, sharedCourses: [], bootcamps: [], guides: [], positionX: 0, positionY: 0 }],
    edges: [],
  })
  const list = await renderServerPage(await Roadmaps())
  const detail = await renderServerPage(await Roadmap({ params: Promise.resolve({ slug: 'frontend' }) }))
  return { list, detail }
}

describe('обязательная программа на страницах ученика', () => {
  it('карточка и карта показывают завершение без дополнительного курса, а сам курс доступен', async () => {
    const { list, detail } = await renderProgramme([2])
    expect(list).toContain('100%')
    expect(list).toContain('Пройден')
    expect(detail).toContain('Обязательная программа пройдена')
    expect(detail).toContain('href="/courses/layout"')
    expect(detail).toContain('Необязательный курс')
    expect(detail).not.toContain('Следующий шаг')
  })

  it('факультатив в пререквизитах не перехватывает и не блокирует следующий шаг', async () => {
    const { detail } = await renderProgramme([])
    expect(detail).toContain('Следующий шаг')
    expect(detail).toContain('href="/courses/html"')
    expect(detail).not.toContain('Рекомендуем сначала пройти')
    expect((await renderProgramme([1])).list).toContain('Не начат')
  })

  it('карта только с факультативами не обещает сертификат и не считает тему пустой', async () => {
    const { list, detail } = await renderProgramme([1], true)
    expect(list).toContain('Нет обязательных уроков')
    expect(detail).toContain('Нет обязательных уроков')
    expect(detail).not.toContain('Сертификаты')
    expect(detail).not.toContain('готовится')
    expect(detail).toContain('href="/courses/layout"')
  })
})
