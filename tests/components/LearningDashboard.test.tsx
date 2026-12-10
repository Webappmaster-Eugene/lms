import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LearningDashboard } from '@/components/student-analytics/LearningDashboard'
import { engagementMetrics } from '@/lib/learning-engagement'

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('period=custom&from=2026-11-03&to=2026-12-02') }))
afterEach(() => vi.unstubAllGlobals())

describe('дашборд обучения', () => {
  it('показывает учеников выбранного показателя и сохраняет даты в карточке', async () => {
    const fetch = vi.fn(async (url: string) => {
      const params = new URL(url, 'https://lms.test').searchParams
      return Response.json({
        students: 4, logins: 9, days: 31, helpful: { yes: 0, no: 0 },
        metrics: Object.fromEntries(Object.keys(engagementMetrics).map(key => [key, { students: 1, count: 25 }])),
        matches: params.get('metric') === 'opened' ? [{ id: 25, title: 'Иван Студентов', count: 25 }] : [],
        trend: [], hasNextPage: false,
      })
    })
    vi.stubGlobal('fetch', fetch)
    const user = userEvent.setup()
    render(<LearningDashboard />)
    const button = await screen.findByRole('button', { name: /Открывали уроки/ })
    await user.click(button)
    const link = await screen.findByRole('link', { name: 'Иван Студентов' })
    expect(link.getAttribute('href')).toBe('/admin/student-analytics?user=25&period=custom&from=2026-11-03&to=2026-12-02&metric=opened#student-analytics-report')
    expect(button).toHaveAttribute('aria-pressed', 'true')
  })
})
