import { periodStartDay } from '@/lib/learning-analytics'
import type { StudentActivityDay } from '@/payload-types'

type Row = Pick<StudentActivityDay, 'day' | 'minutes' | 'lessonsCompleted' | 'trainerSolved'>

export function learningWeek(rows: readonly Row[], now: number) {
  const days = Array.from({ length: 7 }, (_, index) => ({
    day: periodStartDay(7 - index, now), minutes: 0, lessons: 0, tasks: 0,
  }))
  for (const row of rows) {
    const day = days.find(item => item.day === row.day)
    if (!day) continue
    day.minutes += row.minutes
    day.lessons += row.lessonsCompleted
    day.tasks += row.trainerSolved
  }
  return {
    days,
    active: days.filter(day => day.minutes || day.lessons || day.tasks).length,
    minutes: days.reduce((sum, day) => sum + day.minutes, 0),
    lessons: days.reduce((sum, day) => sum + day.lessons, 0),
    tasks: days.reduce((sum, day) => sum + day.tasks, 0),
  }
}
