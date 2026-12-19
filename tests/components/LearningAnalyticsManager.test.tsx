import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { LearningAnalyticsManager } from '@/components/learning-analytics/LearningAnalyticsManager'
import type { CourseDetail, CoursesOverview } from '@/lib/learning-analytics'

const overview: CoursesOverview = {
  period: 30, roadmap: null, students: 6,
  courseChoices: [{ id: 7, title: 'Node.js с нуля' }, { id: 9, title: 'Новый курс SQL' }],
  trainerCoverage: {
    students: 4, withTasks: 3, withSql: 1, tasks: 686, sqlTasks: 500, assignedSqlTasks: 500,
    withoutTasks: [{ id: 32, name: 'Тестовый пример', mode: 'disabled' }],
  },
  weeklyReturn: [{ week: '2026-12-07', nextWeek: '2026-12-14', active: 4, returned: 2 }],
  practice: [{ title: 'Сумма', href: '/trainer/js/sum', submitted: 3, unsolved: 2, repeated: 1 }],
  roadmaps: [{ id: 3, title: 'Backend Node.js', href: '/roadmaps/backend-nodejs', courses: 15, lessons: 600, access: 2, started: 2, completed: 0, medianProgress: 12, period: { minutes: 420, active: 2 } }],
  courses: [{ id: 7, title: 'Node.js с нуля', href: '/courses/node', roadmap: 'Backend Node.js', lessons: 40, access: 2, started: 2, completed: 0, medianProgress: 30, period: { minutes: 380, lessons: 9, active: 2 }, questions: 3, stuckAt: { title: 'Event loop', href: '/lessons/event-loop', students: 2 } }, { id: 8, title: 'Алгоритмы', href: '/courses/algo', roadmap: 'Backend Node.js', lessons: 631, access: 2, started: 1, completed: 0, medianProgress: 0.48, period: { minutes: 30, lessons: 3, active: 1 }, questions: 0, stuckAt: null }],
  unopened: Array.from({ length: 32 }, (_, index) => ({ id: 100 + index, title: `Курс ${index + 1}`, href: `/courses/c${index}`, access: 1 })),
}
const detail: CourseDetail = {
  period: 30, id: 7, title: 'Node.js с нуля', href: '/courses/node', started: 2,
  lessons: [
    { id: 1, title: 'Введение', href: '/lessons/intro', position: 1, tasks: [], completed: 2, viewed: 2, videoEnded: 2, questions: 0, notes: 1, drop: false, paused: 0, period: { opened: 2, completed: 2, helpful: 0, unhelpful: 0, questions: 0 } },
    { id: 2, title: 'Event loop', href: '/lessons/event-loop', position: 2, tasks: [{ title: 'Сортировка строк', href: '/trainer/sql/sort', assignedOnly: true }], completed: 0, viewed: 2, videoEnded: 1, questions: 3, notes: 0, drop: true, paused: 1, period: { opened: 2, completed: 0, helpful: 3, unhelpful: 1, questions: 1 } },
  ],
}
const fetchMock = vi.fn(async (raw: string | URL | Request) => {
  const url = new URL(String(raw), 'http://localhost')
  return Response.json(url.searchParams.has('course') ? detail : overview)
})

beforeEach(() => { vi.stubGlobal('fetch', fetchMock); fetchMock.mockClear() })

describe('аналитика курсов и роадмапов', () => {
  it('показывает роадмапы, курсы в работе и урок, на котором стоят', async () => {
    render(<LearningAnalyticsManager />)
    const roadmaps = await screen.findByRole('region', { name: 'Таблица роадмапов' })
    expect(within(roadmaps).getByRole('row', { name: /Backend Node\.js/ })).toHaveTextContent('12%')
    const courses = screen.getByRole('region', { name: 'Таблица курсов' })
    const row = within(courses).getByRole('row', { name: /Node\.js с нуля/ })
    expect(within(row).getByRole('link', { name: 'Event loop' })).toHaveAttribute('href', '/lessons/event-loop')
    expect(within(row).getByText('6 ч 20 мин')).toBeInTheDocument()
    expect(within(courses).getByRole('row', { name: /Алгоритмы/ })).toHaveTextContent('меньше 1%')
    const unopened = screen.getByRole('region', { name: 'Открыты, но никто не начал' })
    expect(within(unopened).getByText('Ещё 2')).toBeInTheDocument()
  })

  it('роадмап и период уходят в запрос, курс открывается по урокам', async () => {
    const user = userEvent.setup()
    render(<LearningAnalyticsManager />)
    await screen.findByRole('region', { name: 'Таблица курсов' })
    await user.selectOptions(screen.getByLabelText('Роадмап'), '3')
    await waitFor(() => expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain('roadmap=3'))
    await user.selectOptions(screen.getByLabelText('Период'), '90')
    await waitFor(() => expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain('period=90'))
    await user.click(await screen.findByRole('button', { name: /Node\.js с нуля/ }))
    const lessons = await screen.findByRole('region', { name: 'Уроки курса' })
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain('course=7&period=90')
    expect(within(lessons).getByText('3 / 1')).toBeInTheDocument()
    await user.click(within(lessons).getByText('Задач в уроке - 1'))
    expect(within(lessons).getByRole('link', { name: 'Сортировка строк' })).toHaveAttribute('href', '/trainer/sql/sort')
    expect(within(lessons).getByText('Только по назначению')).toBeInTheDocument()
    expect(within(lessons).getByText('Нет оценок')).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: /Только с паузами/ }))
    expect(within(lessons).queryByText('Введение')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Сводка за всё время' }))
    expect(within(lessons).getByText('Наибольшее снижение числа завершений')).toBeInTheDocument()
    expect(within(within(lessons).getByRole('row', { name: /Введение/ })).getByText('2 из 2')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Закрыть' }))
    expect(screen.queryByRole('region', { name: 'Уроки курса' })).not.toBeInTheDocument()
  })

  it('ошибка загрузки видна, а не выдаётся за пустую таблицу', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'Не удалось загрузить аналитику курсов' }, { status: 500 })))
    render(<LearningAnalyticsManager />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось загрузить аналитику курсов')
    expect(screen.queryByRole('region', { name: 'Таблица курсов' })).not.toBeInTheDocument()
  })
})

it('показывает базу возврата и отправки без подтверждённых решений', async () => {
  render(<LearningAnalyticsManager />)
  const weeks = await screen.findByRole('region', { name: 'Возврат к урокам' })
  expect(within(weeks).getByText('50%')).toBeInTheDocument()
  expect(within(weeks).getByText('4')).toBeInTheDocument()
  const practice = screen.getByRole('region', { name: 'Отправки в тренажёре' })
  expect(within(practice).getByRole('link', { name: 'Сумма' })).toHaveAttribute('href', '/trainer/js/sum')
  await userEvent.selectOptions(screen.getByLabelText('Роадмап'), '3')
  expect(screen.queryByRole('region', { name: 'Отправки в тренажёре' })).toBeNull()
})

it('считает доступ по активным аккаунтам и ведёт в настройки конкретного ученика без автосохранения', async () => {
  render(<LearningAnalyticsManager />)
  const access = await screen.findByRole('region', { name: 'Доступ к практике' })
  expect(within(access).getByRole('row', { name: /Весь тренажёр/ })).toHaveTextContent('3 из 4')
  expect(within(access).getByRole('row', { name: /В том числе SQL/ })).toHaveTextContent('1 из 4')
  expect(within(access).getByText(/Задач SQL только по назначению/)).toHaveTextContent('500')
  await userEvent.click(within(access).getByText('Без доступных задач - 1'))
  expect(within(access).getByRole('link', { name: /Тестовый пример/ })).toHaveAttribute('href', '/admin/learning-access?user=32')
  expect(within(access).getByText('Тренажёр выключен')).toBeInTheDocument()
  await userEvent.selectOptions(screen.getByLabelText('Роадмап'), '3')
  expect(screen.queryByRole('region', { name: 'Доступ к практике' })).toBeNull()
})

it('позволяет проверить ссылки на практику даже до первого открытия курса учеником', async () => {
  render(<LearningAnalyticsManager />)
  await userEvent.selectOptions(await screen.findByLabelText('Уроки и задачи курса'), '9')
  await waitFor(() => expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain('course=9&period=30'))
  expect(await screen.findByText('Задач в уроке - 1')).toBeInTheDocument()
})
