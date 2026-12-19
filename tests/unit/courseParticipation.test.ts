import { describe, expect, it } from 'vitest'

import { lessonTaskPaths, summarizeTrainerCoverage } from '@/server/course-participation'
import type { LearningGrant } from '@/lib/learning-access'

const now = Date.parse('2026-12-20T08:00:00Z')
const sqlTasks = Array.from({ length: 500 }, (_, i) => ({ id: i + 1, topic: 88, sql: true, restricted: true }))
const students = [
  { id: 1, name: 'Первый', mode: 'all' },
  { id: 2, name: 'Второй', mode: 'assigned' },
  { id: 3, name: 'Третий', mode: 'disabled' },
] as const
const topic: LearningGrant = { target: { relationTo: 'trainer-topics', value: 88 }, effect: 'allow' }
const task: LearningGrant = { target: { relationTo: 'trainer-tasks', value: 500 }, effect: 'allow' }

describe('реальный доступ к задачам', () => {
  it('режим «все» не открывает даже одну из 500 задач SQL только по назначению', () => {
    const data = summarizeTrainerCoverage([...students], sqlTasks, new Map([[2, [task]], [3, [topic]]]), now)
    expect(data).toMatchObject({ students: 3, tasks: 500, sqlTasks: 500, assignedSqlTasks: 500, withTasks: 1, withSql: 1 })
    expect(data.withoutTasks.map((student) => student.id)).toEqual([1, 3])
  })

  it('считает учеников, а не назначения, проверяет срок и приоритет задачи над темой', () => {
    const grants = new Map<number, LearningGrant[]>([
      [1, [{ ...topic, expiresAt: new Date(now).toISOString() }, { ...task, startsAt: new Date(now + 1).toISOString() }]],
      [2, [{ ...topic, effect: 'deny' }, task]],
    ])
    const tasks = [...sqlTasks, { id: 501, topic: 44, sql: false, restricted: false }]
    const data = summarizeTrainerCoverage([...students], tasks, grants, now)
    expect(data).toMatchObject({ students: 3, tasks: 501, withTasks: 2, withSql: 1 })
    expect(data.withoutTasks.map((student) => student.id)).toEqual([3])
  })

  it('не считает доступом пустую тему или назначение с запретом последней задачи', () => {
    const grants = new Map<number, LearningGrant[]>([[2, [topic, { ...task, effect: 'deny' }]]])
    expect(summarizeTrainerCoverage([...students], sqlTasks.slice(-1), grants, now).withTasks).toBe(0)
    expect(summarizeTrainerCoverage([...students], [], grants, now).withoutTasks).toHaveLength(3)
  })
})

it('связь урока с задачей подтверждается локальной ссылкой Markdown, а не её примером в коде', () => {
  const links = lessonTaskPaths([
    '- [Проекция](/trainer/sql/select)',
    '- [Такой же путь на другом сайте](https://other.invalid/trainer/sql/select)',
    'Путь /trainer/sql/unknown без ссылки',
    '`[простой текст](/trainer/sql/code)`',
    '```md',
    '[Ещё пример](/trainer/sql/other)',
    '```',
  ].join('\n'))
  expect(links).toEqual(['/trainer/sql/select'])
})
