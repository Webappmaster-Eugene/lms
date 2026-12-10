export type VideoInterval = [start: number, end: number]
export type VideoSample = { seconds: number; time: number; rate: number }

export function playbackInterval(previous: VideoSample, next: VideoSample): VideoInterval | null {
  const elapsed = (next.time - previous.time) / 1000
  const distance = next.seconds - previous.seconds
  if (elapsed <= 0 || elapsed > 3 || distance <= 0 || distance > elapsed * previous.rate * 1.25 + 0.25) return null
  return [previous.seconds, next.seconds]
}

export function videoCoverage(intervals: readonly VideoInterval[]): VideoInterval[] {
  const covered: VideoInterval[] = []
  for (const [start, end] of [...intervals].sort((a, b) => a[0] - b[0])) {
    const current = covered.at(-1)
    if (current && start <= current[1]) current[1] = Math.max(end, current[1])
    else covered.push([start, end])
  }
  return covered
}

export type HistoryEntry = {
  key: string
  kind: string
  at: string
  lastAt: string
  title: string
  href: string | null
  lessonId: number | null
  courseId: number | null
  count: number
  status: string | null
  comment: string | null
  attempts: number | null
  video: { id: string; duration: number; intervals: VideoInterval[] } | null
}

export const historySubjects = {
  lessons: 'Уроки и видео',
  trainer: 'Тренажёр',
  mentoring: 'Буткемпы и менторство',
  feedback: 'Гайды, вопросы и отзывы',
  results: 'Сертификаты и достижения',
} as const
export type HistorySubject = keyof typeof historySubjects

export type EngagementMetric = 'visited' | 'returned' | 'opened' | 'lessons' | 'started' | 'courses' | 'tasks' | 'feedback'
export const engagementMetrics: Record<EngagementMetric, string> = {
  visited: 'Посетили LMS', returned: 'Вернулись в другой день', opened: 'Открывали уроки', lessons: 'Завершали уроки',
  started: 'Начали курсы', courses: 'Завершили курсы', tasks: 'Решили задачи', feedback: 'Оставили оценки гайдов',
}

export type EngagementOverview = {
  students: number
  logins: number
  days: number
  helpful: { yes: number; no: number }
  metrics: Record<EngagementMetric, { students: number; count: number }>
  trend: { day: string; visitors: number; lessons: number }[]
  matches: { id: number; title: string; count: number }[]
  hasNextPage: boolean
}

export type EngagementHistory = {
  sessions: { id: string; at: string; lastAt: string; count: number; label: string }[]
  days: { day: string; minutes: number; lessons: number; tasks: number }[]
  hasNextPage: boolean
  minutes: number
  activeDays: number
  logins: number
  opened: number
  completed: number
  started: number
  courses: number
  solved: number
}

export type LessonEngagement = {
  entries: HistoryEntry[]
  completedAt: string | null
  lastViewedAt: string | null
  firstViewedAt: string | null
  minutes: number
  videos: { id: string; title: string; duration: number | null; coverage: VideoInterval[]; playedSeconds: number; position: number | null }[]
  tasks: { id: number; title: string; href: string; attempts: number; status: string | null; completedAt: string | null }[]
}

export type CourseEngagement = {
  lessons: { id: number; title: string; section: string; published: boolean; at: string | null; completedAt: string | null }[]
  hasNextPage: boolean
}
