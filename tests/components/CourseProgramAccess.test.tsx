import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToReadableStream } from 'react-dom/server.node'
import { screen } from '@testing-library/react'
import { renderServerPage } from '../helpers/render-server-page'

afterEach(() => { document.body.replaceChildren() })

const mocks = vi.hoisted(() => ({ find: vi.fn(), findByID: vi.fn(), auth: vi.fn(), policy: vi.fn(), bootcampLectureArea: vi.fn(), req: { user: { id: 7, role: 'student' } } }))
vi.mock('@/lib/payload', () => ({ getPayload: async () => mocks }))
vi.mock('next/headers', () => ({ headers: async () => new Headers() }))
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('not-found') }, redirect: (to: string) => { throw new Error(`redirect ${to}`) } }))
vi.mock('payload', () => ({ createLocalReq: async () => mocks.req }))
vi.mock('next/link', async () => (await import('../helpers/component-mocks')).linkMock())
vi.mock('@/server/tutoring-bootcamps', () => ({ bootcampLectureArea: mocks.bootcampLectureArea, bootcampArea: async () => ({ manuals: [{ id: 10, slug: 'node' }], isAdmin: false }) }))
vi.mock('@/components/bootcamp/BuyerAccess', () => ({ BuyerAccess: () => <aside>Учебный проект</aside> }))
vi.mock('@/server/learning-access', () => ({ getLearningAccess: (...args: unknown[]) => mocks.policy(...args) }))
vi.mock('@payloadcms/richtext-lexical/react', () => ({ RichText: () => <p>Описание назначенного курса</p> }))

const { default: CourseDetailPage } = await import('@/app/(frontend)/courses/[slug]/page')
const { default: BootcampDetailPage } = await import('@/app/(frontend)/bootcamp/[slug]/page')

const lessons = [
  { id: 1, title: 'Закрытая тема', slug: 'closed-topic', course: 10, section: null, isPublished: true, order: 0 },
  { id: 2, title: 'Назначенная тема', slug: 'assigned-topic', course: 10, section: null, isPublished: true, order: 1 },
]
const page = (docs: unknown[]) => ({ docs, hasNextPage: false, page: 1, totalPages: 1, totalDocs: docs.length })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.bootcampLectureArea.mockResolvedValue(null)
  mocks.auth.mockResolvedValue({ user: mocks.req.user })
  mocks.find.mockImplementation(async ({ collection }: { collection: string }) => {
    if (collection === 'courses') return page([{ id: 10, title: 'Node.js', slug: 'node', roadmap: null }])
    if (collection === 'lessons') return page(lessons)
    return page([])
  })
  mocks.findByID.mockResolvedValue({ id: 10, description: null })
})

describe('серверная программа курса', () => {
  it('отдаёт скелетон, пока программа ещё читается, а затем саму программу', async () => {
    const { promise, resolve } = Promise.withResolvers<void>()
    mocks.policy.mockResolvedValue({ canBrowseCourse: () => true, canBrowseLessonMetadata: () => true, canAccessCourse: () => false, canAccessLessonMetadata: () => false })
    mocks.find.mockImplementation(async ({ collection }: { collection: string }) => {
      if (collection === 'courses') return page([{ id: 10, title: 'Node.js', slug: 'node' }])
      if (collection !== 'lessons') return page([])
      await promise
      return page(lessons)
    })
    const course = await CourseDetailPage({ params: Promise.resolve({ slug: 'node' }) })
    const stream = await renderToReadableStream(<main>{course}</main>)
    const reader = stream.getReader()
    const first = await reader.read()
    resolve()
    const shell = new TextDecoder().decode(first.value)
    expect(shell).toContain('Загружаем программу курса…')
    expect(shell).not.toContain('Назначенная тема')
    await stream.allReady
    let content = ''
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      content += new TextDecoder().decode(chunk.value)
    }
    expect(content).toContain('Назначенная тема')
  })

  it('показывает покупателю буткемпа общие лекции отдельной вкладкой', async () => {
    mocks.bootcampLectureArea.mockResolvedValue({ base: '/bootcamp/node/lectures' })
    mocks.policy.mockResolvedValue({ canBrowseCourse: () => true, canBrowseLessonMetadata: () => true, canAccessCourse: () => true, canReadCourseDescription: () => false, canAccessLessonMetadata: () => true })
    mocks.find.mockImplementation(async ({ collection }: { collection: string }) => {
      if (collection === 'courses') return page([{ id: 10, title: 'Node.js', slug: 'node', roadmap: null, isBootcamp: true }])
      return page([])
    })
    document.body.innerHTML = await renderServerPage(await BootcampDetailPage({ params: Promise.resolve({ slug: 'node' }) }))
    expect(screen.getByRole('link', { name: 'Лекции' })).toHaveAttribute('href', '/bootcamp/node/lectures')
    expect(screen.queryByRole('link', { name: 'Менторство' })).not.toBeInTheDocument()
  })

  it('показывает только метаданные неназначенных уроков и не читает описание курса', async () => {
    mocks.policy.mockResolvedValue({ canBrowseCourse: () => true, canBrowseLessonMetadata: () => true, canAccessCourse: () => false, canAccessLessonMetadata: () => false })
    document.body.innerHTML = await renderServerPage(await CourseDetailPage({ params: Promise.resolve({ slug: 'node' }) }))
    expect(screen.getByText('Закрытая тема')).toBeInTheDocument()
    expect(screen.getAllByText('Доступ к этому уроку не назначен')).toHaveLength(2)
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(mocks.findByID).not.toHaveBeenCalled()
    const query = mocks.find.mock.calls.find(([args]) => args.collection === 'lessons')?.[0]
    expect(query).toMatchObject({ depth: 0, overrideAccess: true, req: mocks.req })
    expect(query.select).not.toHaveProperty('content')
    expect(query.select).not.toHaveProperty('description')
  })

  it('начинает с назначенного урока, сохраняя общий знаменатель прогресса', async () => {
    mocks.policy.mockResolvedValue({ canBrowseCourse: () => true, canBrowseLessonMetadata: () => true, canAccessCourse: () => true, canReadCourseDescription: () => false, canAccessLessonMetadata: ({ id }: { id: number }) => id === 2 })
    document.body.innerHTML = await renderServerPage(await CourseDetailPage({ params: Promise.resolve({ slug: 'node' }) }))
    expect(screen.getByText('0/2 (0%)')).toBeInTheDocument()
    expect(screen.getByText(/Вам назначено 1 из 2 уроков/)).toBeInTheDocument()
    expect(screen.getAllByRole('link').every((link) => link.getAttribute('href') === '/lessons/assigned-topic')).toBe(true)
    expect(screen.queryByText('Курс пройден.')).not.toBeInTheDocument()
    expect(mocks.policy).toHaveBeenCalledTimes(1)
  })

  it('проверяет настоящую сессию до чтения программы', async () => {
    mocks.auth.mockResolvedValue({ user: null })
    await expect(CourseDetailPage({ params: Promise.resolve({ slug: 'node' }) })).rejects.toThrow('redirect /login')
    expect(mocks.find).not.toHaveBeenCalled()
    expect(mocks.policy).not.toHaveBeenCalled()
  })

  it('скрывает опубликованный курс в неопубликованном роадмапе', async () => {
    mocks.policy.mockResolvedValue({ canBrowseCourse: () => false })
    await expect(CourseDetailPage({ params: Promise.resolve({ slug: 'node' }) })).rejects.toThrow('not-found')
    expect(mocks.findByID).not.toHaveBeenCalled()
    expect(mocks.find).toHaveBeenCalledTimes(1)
  })

  it('не показывает метаданные урока из скрытой секции', async () => {
    mocks.policy.mockResolvedValue({ canBrowseCourse: () => true, canBrowseLessonMetadata: ({ id }: { id: number }) => id === 2, canAccessCourse: () => false, canAccessLessonMetadata: () => false })
    document.body.innerHTML = await renderServerPage(await CourseDetailPage({ params: Promise.resolve({ slug: 'node' }) }))
    expect(screen.queryByText('Закрытая тема')).not.toBeInTheDocument()
    expect(screen.getByText('Назначенная тема')).toBeInTheDocument()
    expect(screen.getByText('0/1 (0%)')).toBeInTheDocument()
  })

  it('показывает описание раздела под названием, читая его с проверкой доступа', async () => {
    mocks.policy.mockResolvedValue({ canBrowseCourse: () => true, canBrowseSection: () => true, canBrowseLessonMetadata: () => true, canAccessCourse: () => true, canReadCourseDescription: () => false, canAccessLessonMetadata: () => true })
    mocks.find.mockImplementation(async ({ collection }: { collection: string }) => {
      if (collection === 'courses') return page([{ id: 10, title: 'Node.js', slug: 'node', roadmap: null }])
      if (collection === 'sections') return page([{ id: 5, title: 'Неделя 1', order: 0, description: 'Рантайм Node.js и событийный цикл' }, { id: 6, title: 'Неделя 2', order: 1, description: null }])
      if (collection === 'lessons') return page([{ ...lessons[0], section: 5 }, { ...lessons[1], section: 6 }])
      return page([])
    })
    document.body.innerHTML = await renderServerPage(await CourseDetailPage({ params: Promise.resolve({ slug: 'node' }) }))
    expect(screen.getByText('Рантайм Node.js и событийный цикл')).toBeInTheDocument()
    expect(screen.getByText('Неделя 2').closest('details')?.querySelectorAll('p.whitespace-pre-line')).toHaveLength(0)
    const query = mocks.find.mock.calls.find(([args]) => args.collection === 'sections')?.[0]
    // При скрытом каталоге описание обнуляет хук коллекции — он работает только без overrideAccess.
    expect(query).toMatchObject({ overrideAccess: false, select: { title: true, order: true, description: true } })
  })

  it('старый полный прогресс не объявляет закрытый курс пройденным', async () => {
    mocks.policy.mockResolvedValue({ canBrowseCourse: () => true, canBrowseLessonMetadata: () => true, canAccessCourse: () => false, canAccessLessonMetadata: () => false })
    mocks.find.mockImplementation(async ({ collection }: { collection: string }) => {
      if (collection === 'courses') return page([{ id: 10, title: 'Node.js', slug: 'node', roadmap: null }])
      if (collection === 'lessons') return page(lessons)
      if (collection === 'user-progress') return page([{ id: 20, lesson: 1 }, { id: 21, lesson: 2 }])
      return page([])
    })
    document.body.innerHTML = await renderServerPage(await CourseDetailPage({ params: Promise.resolve({ slug: 'node' }) }))
    expect(screen.getByText('2/2 (100%)')).toBeInTheDocument()
    expect(screen.queryByText(/Курс пройден/)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Сертификаты' })).not.toBeInTheDocument()
  })

  it('буткемп из «Курсов» уводит в свой раздел, не загружая программу', async () => {
    mocks.policy.mockResolvedValue({ canBrowseCourse: () => true })
    mocks.find.mockImplementation(async ({ collection }: { collection: string }) => collection === 'courses' ? page([{ id: 10, title: 'Node.js', slug: 'node', roadmap: 3, isBootcamp: true }]) : page(lessons))
    await expect(CourseDetailPage({ params: Promise.resolve({ slug: 'node' }) })).rejects.toThrow('redirect /bootcamp/node')
    expect(mocks.find).toHaveBeenCalledTimes(1)
  })

  it('обычный курс по адресу буткемпа не открывается', async () => {
    mocks.policy.mockResolvedValue({ canBrowseCourse: () => true })
    await expect(BootcampDetailPage({ params: Promise.resolve({ slug: 'node' }) })).rejects.toThrow('not-found')
    expect(mocks.find).toHaveBeenCalledTimes(1)
  })

  it('буткемп открывается в своём разделе без ссылки в роадмап', async () => {
    mocks.policy.mockResolvedValue({ canBrowseCourse: () => true, canBrowseLessonMetadata: () => true, canBrowseSection: () => true, canAccessCourse: () => true, canReadCourseDescription: () => false, canAccessLessonMetadata: () => true })
    mocks.find.mockImplementation(async ({ collection }: { collection: string }) => {
      if (collection === 'courses') return page([{ id: 10, title: 'Буткемп Node.js', slug: 'node', roadmap: 3, isBootcamp: true }])
      if (collection === 'lessons') return page(lessons)
      return page([])
    })
    document.body.innerHTML = await renderServerPage(await BootcampDetailPage({ params: Promise.resolve({ slug: 'node' }) }))
    expect(screen.getByRole('heading', { level: 1, name: 'Буткемп Node.js' })).toBeInTheDocument()
    expect(screen.getByText('Начать буткемп')).toBeInTheDocument()
    expect(mocks.find.mock.calls.some(([args]) => args.collection === 'roadmaps')).toBe(false)
  })
})
