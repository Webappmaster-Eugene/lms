import { describe, it, expect } from 'vitest'
import { groupCoursesByNode, nextStepTopicId, summarizeNode, type NodeCourse } from '@/lib/roadmap-node-courses'

/**
 * Узел карты рассчитан на тему, а не на один курс: по React их четыре,
 * по TypeScript — три. Раньше 21 курс из 47 не попадал на карту вовсе.
 */

function course(overrides: Partial<NodeCourse> & { id: string }): NodeCourse {
  return {
    slug: `slug-${overrides.id}`,
    title: `Курс ${overrides.id}`,
    nodeId: null,
    totalLessons: 10,
    completedCount: 0,
    prerequisitesMet: true,
    ...overrides,
  }
}

describe('курс, попавший в тему двумя путями', () => {
  it('считается один раз, основной курс остаётся первым', () => {
    const primary = course({ id: '1', totalLessons: 4, completedCount: 4 })
    const shared = course({ id: '2', totalLessons: 6, completedCount: 3 })

    const summary = summarizeNode(primary, [shared, { ...primary }, { ...shared }])

    expect(summary.courses.map((item) => item.id)).toEqual(['1', '2'])
    expect(summary).toMatchObject({ totalLessons: 10, completedLessons: 7, progressPercent: 70, status: 'in-progress' })
  })
})

describe('распределение курсов по темам', () => {
  it('курс без темы на карту не попадает', () => {
    const byNode = groupCoursesByNode([course({ id: '1' }), course({ id: '2', nodeId: '7' })])

    expect(byNode.get('7')).toHaveLength(1)
    expect([...byNode.keys()]).toEqual(['7'])
  })

  it('несколько курсов одной темы собираются вместе', () => {
    const byNode = groupCoursesByNode([
      course({ id: '1', nodeId: '7' }),
      course({ id: '2', nodeId: '7' }),
      course({ id: '3', nodeId: '8' }),
    ])

    expect(byNode.get('7')?.map((c) => c.id)).toEqual(['1', '2'])
    expect(byNode.get('8')?.map((c) => c.id)).toEqual(['3'])
  })
})

describe('состояние узла по его курсам', () => {
  it('основной курс идёт первым и не дублируется', () => {
    const primary = course({ id: '1', nodeId: '7' })
    const summary = summarizeNode(primary, [course({ id: '2', nodeId: '7' }), primary])

    expect(summary.courses.map((c) => c.id)).toEqual(['1', '2'])
  })

  it('уроки и прогресс считаются по всем курсам темы', () => {
    const summary = summarizeNode(course({ id: '1', totalLessons: 40, completedCount: 10 }), [
      course({ id: '2', totalLessons: 60, completedCount: 20 }),
    ])

    expect(summary.totalLessons).toBe(100)
    expect(summary.completedLessons).toBe(30)
    expect(summary.progressPercent).toBe(30)
    expect(summary.status).toBe('in-progress')
  })

  it('прогресс не округляется до нуля: 3 урока из 631 - начатая тема', () => {
    const summary = summarizeNode(course({ id: '1', totalLessons: 631, completedCount: 3 }), [])

    expect(summary.progressPercent).toBeCloseTo((3 / 631) * 100, 5)
    expect(summary.status).toBe('in-progress')
  })

  it('тема считается пройденной, только когда пройдены все её курсы', () => {
    const done = summarizeNode(course({ id: '1', totalLessons: 5, completedCount: 5 }), [
      course({ id: '2', totalLessons: 3, completedCount: 3 }),
    ])
    const partial = summarizeNode(course({ id: '1', totalLessons: 5, completedCount: 5 }), [
      course({ id: '2', totalLessons: 3, completedCount: 1 }),
    ])

    expect(done.status).toBe('completed')
    expect(partial.status).toBe('in-progress')
  })

  it('невыполненные пререквизиты закрывают тему целиком', () => {
    const summary = summarizeNode(course({ id: '1' }), [
      course({ id: '2', prerequisitesMet: false }),
    ])

    expect(summary.status).toBe('locked')
  })

  it('тема без уроков помечается «скоро», а категория — нет', () => {
    const empty = summarizeNode(null, [])
    const category = summarizeNode(null, [], true)

    expect(empty.comingSoon).toBe(true)
    expect(empty.status).toBe('locked')
    expect(category.comingSoon).toBe(false)
  })

  it('курс без уроков не делает тему доступной', () => {
    const summary = summarizeNode(course({ id: '1', totalLessons: 0 }), [])

    expect(summary.comingSoon).toBe(true)
  })

  it('тема из одних гайдов и буткемпов не «готовится», но в прогресс они не входят', () => {
    const extrasOnly = summarizeNode(null, [], false, 2)
    expect(extrasOnly.comingSoon).toBe(false)
    expect(extrasOnly).toMatchObject({ totalLessons: 0, completedLessons: 0, progressPercent: 0 })

    const withCourse = summarizeNode(course({ id: '1', totalLessons: 4, completedCount: 1 }), [], false, 3)
    expect(withCourse).toMatchObject({ totalLessons: 4, completedLessons: 1, progressPercent: 25, comingSoon: false })
    expect(summarizeNode(null, [], true, 2).comingSoon).toBe(false)
  })
})

describe('тема следующего шага', () => {
  const topics = [
    { id: '1', nodeType: 'category', courseIds: ['10'] },
    { id: '2', nodeType: 'topic', courseIds: ['10'] },
    { id: '3', nodeType: 'topic', courseIds: ['10', '11'] },
    { id: '4', nodeType: 'subtopic', courseIds: ['10'] },
  ]

  it('курс в нескольких темах подсвечивает одну - свою', () => {
    expect(nextStepTopicId(topics, { id: '10', nodeId: '3' })).toBe('3')
  })

  it('без своей темы на карте - первая тема по порядку, категория не в счёт', () => {
    expect(nextStepTopicId(topics, { id: '10', nodeId: null })).toBe('2')
    expect(nextStepTopicId(topics, { id: '10', nodeId: '99' })).toBe('2')
  })

  it('нет следующего курса или он не стоит ни в одной теме - подсветки нет', () => {
    expect(nextStepTopicId(topics, null)).toBeNull()
    expect(nextStepTopicId(topics, { id: '12', nodeId: null })).toBeNull()
  })
})

describe('необязательные курсы в теме', () => {
  const extra = course({ id: 'extra', isOptional: true, completedCount: 6, prerequisitesMet: false })

  it('показывает все курсы, но считает только обязательные, даже если основной отмечен дополнительным', () => {
    const required = course({ id: 'core', totalLessons: 4, completedCount: 4 })
    const summary = summarizeNode(extra, [required, extra])
    expect(summary.courses).toEqual([extra, required])
    expect(summary).toMatchObject({ status: 'completed', totalLessons: 4, completedLessons: 4, progressPercent: 100 })
  })

  it('частично пройденный дополнительный курс не начинает тему', () => {
    const summary = summarizeNode(course({ id: 'core', isOptional: null }), [extra])
    expect(summary).toMatchObject({ status: 'available', totalLessons: 10, completedLessons: 0, progressPercent: 0 })
  })

  it('тема только с дополнительным курсом доступна и не завершается при нулевом знаменателе', () => {
    const summary = summarizeNode(null, [{ ...extra, completedCount: 10 }])
    expect(summary).toMatchObject({ status: 'available', totalLessons: 0, completedLessons: 0, progressPercent: 0, comingSoon: false })
  })
})
