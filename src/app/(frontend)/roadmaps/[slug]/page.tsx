import { Suspense } from 'react'
import { PageSkeleton } from '@/components/ui/PageSkeleton'
import type { Metadata } from 'next'
import { getLearningRequest } from '@/server/learning-request'
import { notFound, redirect } from 'next/navigation'
import { getLearningAccess } from '@/server/learning-access'
import { getRoadmapContent } from '@/server/learning-catalog'
import { getRoadmapNodeExtras } from '@/server/roadmap-node-extras'
import { lexicalPlainText } from '@/lib/lexical-text'
import { routeSlug } from '@/lib/route-slug'
import { orderRoadmapNodes } from '@/lib/roadmap-sequence'
import { groupCoursesByNode, nextStepTopicId, summarizeNode } from '@/lib/roadmap-node-courses'
import {
  blockingPrerequisites,
  nextLesson,
  orderCourseLessons,
  pickSequentialNextStep,
  type LessonLink,
  type LessonRef,
} from '@/lib/roadmap-next-step'
import { collectAllPages } from '@/lib/paginate'
import { pluralize } from '@/lib/utils'
import { protectProgramText } from '@/lib/lesson-video-source'
import Link from 'next/link'
import { ArrowLeft, ArrowRight, PartyPopper, Pencil, Settings } from 'lucide-react'
import { RoadmapExplorer } from '@/components/roadmap/RoadmapExplorer'
import type { GraphEdge, AnyRoadmapNode, NodeCourse, NodeExtra } from '@/components/roadmap/types'
import { completionPercent, formatPercent, progressBarStyle } from '@/lib/progress-percent'
import type {
  RoadmapNode as PayloadRoadmapNode,
  RoadmapEdge as PayloadRoadmapEdge,
} from '@/payload-types'

type Props = {
  params: Promise<{ slug: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const slug = routeSlug((await params).slug)
  const { payload, user, req } = await getLearningRequest()
  if (!user) return { title: 'Вход' }
  const access = await getLearningAccess(payload, user, req)
  const result = await payload.find({
    collection: 'roadmaps',
    where: { slug: { equals: slug }, isPublished: { equals: true } },
    limit: 1,
    depth: 0,
    select: { title: true },
    overrideAccess: false,
    req,
  })
  const roadmap = result.docs[0]
  return { title: roadmap && access.canBrowseRoadmap(roadmap.id) ? roadmap.title : 'Роадмап' }
}

export default async function RoadmapDetailPage({ params }: Props) {
  const data = await loadRoadmap(params)
  return (
    <Suspense key={data.roadmap.id} fallback={<PageSkeleton layout="roadmap" label="Загружаем роадмап…" />}>
      <RoadmapBody {...data} />
    </Suspense>
  )
}

async function loadRoadmap(params: Props['params']) {
  const slug = routeSlug((await params).slug)
  const { payload, user, req } = await getLearningRequest()
  if (!user) redirect('/login')
  const access = await getLearningAccess(payload, user, req)

  const roadmapResult = await payload.find({
    collection: 'roadmaps',
    where: {
      slug: { equals: slug },
      isPublished: { equals: true },
    },
    limit: 1,
    depth: 0,
    select: { title: true, slug: true, description: true },
    overrideAccess: false,
    req,
  })

  const roadmap = roadmapResult.docs[0]
  if (!roadmap || !access.canBrowseRoadmap(roadmap.id)) return notFound()
  return { roadmap, payload, user, req, access }
}

async function RoadmapBody({ roadmap, payload, user, req, access }: Awaited<ReturnType<typeof loadRoadmap>>) {
  const roadmapDescription = lexicalPlainText(roadmap.description)

  const content = await getRoadmapContent(payload, roadmap.id, req)
  const nodeDocs = orderRoadmapNodes(content.nodes.filter((node) => access.canBrowseNode(node.id)), roadmap.slug)
  const edgeDocs = content.edges
  const nodeRank = new Map(nodeDocs.map((node, index) => [String(node.id), index]))
  // Курс может стоять в нескольких темах: место в списке задаёт первая из них.
  const mainCourseRank = new Map<string, number>()
  nodeDocs.forEach((node, index) => {
    const courseId = resolveRelationId(node.course)
    for (const id of [...(courseId ? [courseId] : []), ...node.sharedCourses.map(String)]) {
      if (!mainCourseRank.has(id)) mainCourseRank.set(id, index)
    }
  })
  const rankCourse = (course: (typeof content.courses)[number]) =>
    nodeRank.get(resolveRelationId(course.roadmapNode) ?? '') ?? mainCourseRank.get(String(course.id)) ?? Number.MAX_SAFE_INTEGER
  // Курс другого роадмапа держится только на своей теме: без неё он не должен всплыть в «других курсах» карты.
  const visibleSharedCourses = new Set(nodeDocs.flatMap((node) => node.sharedCourses))
  const visibleCourses = content.courses.filter((course) => course.isPublished && access.canBrowseCourse(course.id) && (resolveRelationId(course.roadmap) === String(roadmap.id) || visibleSharedCourses.has(course.id)))
    .sort((first, second) => rankCourse(first) - rankCourse(second) || (first.order ?? 0) - (second.order ?? 0) || first.id - second.id)
  const courseIds = visibleCourses.map((c) => String(c.id))
  const ownCourseIds = new Set(visibleCourses.filter((course) => resolveRelationId(course.roadmap) === String(roadmap.id)).map((course) => String(course.id)))

  const [loadedLessonDocs, sectionDocs, progressDocs, extrasByNode] = await Promise.all([
    courseIds.length > 0
      ? collectAllPages(
          ({ page, limit }) =>
            payload.find({
              collection: 'lessons',
              where: {
                and: [{ course: { in: courseIds }, isPublished: { equals: true } }, access.browseLessonWhere],
              },
              select: { course: true, section: true, order: true, slug: true, title: true, isPublished: true },
              overrideAccess: true,
              req,
              depth: 0,
              sort: 'id',
              page,
              limit,
            }),
          { label: `уроки роадмапа «${roadmap.slug}»` },
        )
      : [],
    // Порядок секций нужен, чтобы «Продолжить» вёл в тот же урок, что первым
    // стоит на странице курса.
    courseIds.length > 0
      ? collectAllPages(
          ({ page, limit }) =>
            payload.find({
              collection: 'sections',
              where: { course: { in: courseIds }, isPublished: { equals: true } },
              select: { order: true },
              overrideAccess: false,
              req,
              depth: 0,
              sort: ['order', 'id'],
              page,
              limit,
            }),
          { label: `секции роадмапа «${roadmap.slug}»` },
        )
      : [],
    user
      ? collectAllPages(
          ({ page, limit }) =>
            payload.find({
              collection: 'user-progress',
              where: {
                user: { equals: user.id },
                isCompleted: { equals: true },
              },
              select: { lesson: true },
              overrideAccess: false,
              req,
              depth: 0,
              sort: 'id',
              page,
              limit,
            }),
          { label: `прогресс пользователя ${user.id}` },
        )
      : [],
    getRoadmapNodeExtras(payload, user, access, nodeDocs, req),
  ])

  const lessonDocs = loadedLessonDocs.filter((lesson) => access.canBrowseLessonMetadata(lesson))

  // Группируем уроки по курсу
  const lessonsByCourse = new Map<string, string[]>()
  for (const lesson of lessonDocs) {
    const cId = String(typeof lesson.course === 'object' ? lesson.course.id : lesson.course)
    const courseLessons = lessonsByCourse.get(cId) ?? []
    courseLessons.push(String(lesson.id))
    lessonsByCourse.set(cId, courseLessons)
  }

  const completedLessonIds = new Set(
    progressDocs.map((p) => String(typeof p.lesson === 'object' ? p.lesson.id : p.lesson)),
  )

  const accessibleLessons = new Set(lessonDocs.filter((lesson) => access.canAccessLessonMetadata(lesson)).map((lesson) => String(lesson.id)))
  const sectionRank = new Map(sectionDocs.map((section, index) => [String(section.id), index]))
  const lessonRefs: LessonRef[] = lessonDocs.map((lesson) => ({
    id: String(lesson.id),
    slug: lesson.slug,
    title: lesson.title,
    courseId: String(resolveRelationId(lesson.course)),
    sectionId: resolveRelationId(lesson.section),
    order: lesson.order ?? 0,
  }))
  const orderedLessons = orderCourseLessons(lessonRefs, sectionRank)

  const isCourseComplete = (courseId: string): boolean | null => {
    const ids = lessonsByCourse.get(courseId)
    return ids && ids.length > 0 ? ids.every((id) => completedLessonIds.has(id)) : null
  }

  // Вычисляем прогресс для каждого курса (без доп. запросов!)
  const coursesWithProgress = visibleCourses.map((course) => {
    const cId = String(course.id)
    const courseLessonIds = lessonsByCourse.get(cId) ?? []
    const totalLessons = courseLessonIds.length
    const completedCount = courseLessonIds.filter((id) => completedLessonIds.has(id)).length
    const isCompleted = totalLessons > 0 && completedCount === totalLessons

    // Пререквизиты: проверяем по тем же данным (без доп. запросов)
    let prerequisitesMet = true
    if (access.catalogVisibility !== 'assigned' && course.prerequisites && Array.isArray(course.prerequisites)) {
      for (const prereq of course.prerequisites) {
        const prereqId = String(typeof prereq === 'object' ? prereq.id : prereq)
        const prereqLessonIds = lessonsByCourse.get(prereqId) ?? []
        if (prereqLessonIds.length > 0) {
          const prereqCompleted = prereqLessonIds.every((id) => completedLessonIds.has(id))
          if (!prereqCompleted) {
            prerequisitesMet = false
            break
          }
        }
      }
    }

    const prerequisites = (access.catalogVisibility === 'assigned' ? [] : course.prerequisites ?? []).flatMap((p) => {
      const prerequisite = visibleCourses.find((candidate) => String(candidate.id) === resolveRelationId(p))
      return prerequisite ? [{ id: String(prerequisite.id), title: prerequisite.title }] : []
    })

    return {
      id: cId,
      title: course.title,
      slug: course.slug,
      estimatedHours: access.catalogVisibility === 'catalog' ? course.estimatedHours : null,
      nextLesson: nextLesson((orderedLessons.get(cId) ?? []).filter((lesson) => accessibleLessons.has(lesson.id)), completedLessonIds),
      accessAllowed: access.canAccessCourse(course.id),
      accessibleLessons: courseLessonIds.filter((id) => accessibleLessons.has(id)).length,
      blockedBy: prerequisitesMet ? [] : blockingPrerequisites(prerequisites, isCourseComplete),
      nodeId: resolveRelationId(course.roadmapNode),
      totalLessons,
      completedCount,
      isCompleted,
      prerequisitesMet,
      progressPercent: completionPercent(completedCount, totalLessons),
    }
  })

  // Итого
  const totalLessons = coursesWithProgress.reduce((s, c) => s + c.totalLessons, 0)
  // Процент и «Все курсы пройдены» - только по своим курсам карты, как бонус и сертификат:
  // курсы других карт в её темах в программу не входят.
  const ownCourses = coursesWithProgress.filter((course) => ownCourseIds.has(course.id))
  const ownLessons = ownCourses.reduce((s, c) => s + c.totalLessons, 0)
  const ownCompleted = ownCourses.reduce((s, c) => s + c.completedCount, 0)
  const overallPercent = completionPercent(ownCompleted, ownLessons)
  const allDone = ownLessons > 0 && ownCompleted === ownLessons && ownCourses.every((course) => course.accessibleLessons === course.totalLessons)
  const nextStep = pickSequentialNextStep(coursesWithProgress.filter((course) => course.accessAllowed))

  // Трансформация в формат ReactFlow
  const { graphNodes, graphEdges, placedCourseIds } = buildGraphData(
    nodeDocs.filter((node) => access.canBrowseNode(node.id)).map((node) => access.canReadNodeDescription(node.id) ? node : { ...node, description: null, bullets: [] }),
    edgeDocs,
    coursesWithProgress,
    nextStep?.id ?? null,
    extrasByNode,
    user?.role === 'admin',
  )
  const nextStepNodeId =
    graphNodes.find((n) => n.type !== 'annotation' && (n.data as { isNextStep?: boolean }).isNextStep)?.id ?? null
  const looseCourses = coursesWithProgress.filter((c) => !placedCourseIds.has(c.id)).map(toNodeCourse)

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <Link
        href="/roadmaps"
        className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
      >
        <ArrowLeft className="h-4 w-4" />
        Все роадмапы
      </Link>

      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold text-foreground">{roadmap.title}</h1>
          {user?.role === 'admin' && (
            <div className="flex flex-wrap gap-2">
              <Link href={`/manage/roadmaps/${roadmap.id}`} className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground focus-visible:outline-2 focus-visible:outline-ring">
                Курсы и уроки
              </Link>
              <Link href={`/manage/courses/new?roadmap=${roadmap.id}`} className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring">
                Добавить курс
              </Link>
              <a href={`/admin/roadmap-editor/${roadmap.id}`} className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground focus-visible:outline-2 focus-visible:outline-ring">
                <Pencil className="h-4 w-4" aria-hidden="true" />
                Редактировать карту
              </a>
              <a href={`/admin/collections/roadmaps/${roadmap.id}`} className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring">
                <Settings className="h-4 w-4" aria-hidden="true" />
                Настройки роадмапа
              </a>
            </div>
          )}
        </div>
        {roadmapDescription && <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">{roadmapDescription}</p>}
        <div className="mt-3 flex items-center gap-4 text-sm text-muted-foreground">
          <span>{pluralize(coursesWithProgress.length, 'курс', 'курса', 'курсов')}</span>
          <span>{pluralize(totalLessons, 'урок', 'урока', 'уроков')}</span>
          {graphNodes.length > 0 && (
            <span className="hidden sm:inline">
              Нажмите на тему, чтобы увидеть её курсы и продолжить
            </span>
          )}
        </div>

        <div className="mt-4 max-w-md">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">{access.catalogVisibility === 'assigned' ? 'Прогресс назначенного обучения' : 'Общий прогресс'}</span>
            <span className="font-medium text-foreground">{formatPercent(overallPercent)}</span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full rounded-full bg-primary transition-all duration-500"
              style={progressBarStyle(overallPercent)}
            />
          </div>
        </div>
      </div>

      <NextStepCard
        nextStep={nextStep}
        allDone={allDone}
        assignedOnly={access.catalogVisibility === 'assigned'}
      />

      <section>
        <h2 className="mb-3 text-lg font-semibold text-foreground">
          {graphNodes.length > 0 ? 'Карта навыков' : 'Курсы роадмапа'}
        </h2>
        <RoadmapExplorer
          nodes={graphNodes}
          edges={graphEdges}
          looseCourses={looseCourses}
          nextStepNodeId={nextStepNodeId}
          managementRoadmapId={user?.role === 'admin' ? roadmap.id : undefined}
        />
      </section>

    </div>
  )
}

type CourseWithProgress = {
  id: string
  title: string
  slug: string
  estimatedHours: number | null | undefined
  nextLesson: LessonLink | null
  blockedBy: string[]
  accessAllowed: boolean
  accessibleLessons: number
  /** Тема карты, к которой курс привязан (может быть не задана). */
  nodeId: string | null
  totalLessons: number
  completedCount: number
  isCompleted: boolean
  prerequisitesMet: boolean
  progressPercent: number
}

function toNodeCourse(course: CourseWithProgress): NodeCourse {
  return {
    slug: course.slug,
    title: course.title,
    totalLessons: course.totalLessons,
    completedLessons: course.completedCount,
    nextLesson: course.nextLesson,
    blockedBy: course.blockedBy,
    accessAllowed: course.accessAllowed,
    accessibleLessons: course.accessibleLessons,
  }
}

function NextStepCard({ nextStep, allDone, assignedOnly = false }: { nextStep: CourseWithProgress | null; allDone: boolean; assignedOnly?: boolean }) {
  if (allDone) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-success/40 bg-success/10 p-4">
        <PartyPopper className="h-6 w-6 shrink-0 text-success" aria-hidden="true" />
        <p className="text-sm text-foreground">
          {assignedOnly ? 'Все назначенные уроки пройдены. Ваши сертификаты - в разделе ' : 'Все курсы роадмапа пройдены. Сертификаты - в разделе '}
          <Link href="/certificates" className="font-medium underline underline-offset-2">
            «Сертификаты»
          </Link>
          .
        </p>
      </div>
    )
  }
  if (!nextStep?.nextLesson) return null

  const started = nextStep.completedCount > 0
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-primary/40 bg-primary/5 p-4 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium uppercase tracking-wide text-primary">
          {started ? 'Продолжить обучение' : 'Следующий шаг'}
        </p>
        <p className="mt-1 font-semibold text-foreground">{nextStep.nextLesson.title}</p>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Курс «{nextStep.title}» · {nextStep.completedCount}/{nextStep.totalLessons} уроков
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link
          href={`/lessons/${nextStep.nextLesson.slug}`}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          {started ? 'Продолжить' : 'Начать'}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
        <Link
          href={`/courses/${nextStep.slug}`}
          className="inline-flex items-center rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-accent"
        >
          Программа курса
        </Link>
      </div>
    </div>
  )
}

function resolveRelationId(ref: unknown): string | null {
  if (ref && typeof ref === 'object' && 'id' in ref) {
    return String((ref as { id: number | string }).id)
  }
  if (typeof ref === 'number' || typeof ref === 'string') {
    return String(ref)
  }
  return null
}

function buildGraphData(
  rawNodes: (Pick<PayloadRoadmapNode, 'id' | 'nodeId' | 'label' | 'nodeType' | 'course' | 'positionX' | 'positionY' | 'description' | 'icon' | 'stage' | 'color' | 'bullets'> & { sharedCourses: number[] })[],
  rawEdges: Pick<PayloadRoadmapEdge, 'id' | 'edgeId' | 'source' | 'target' | 'edgeType' | 'animated'>[],
  coursesWithProgress: CourseWithProgress[],
  nextStepCourseId: string | null,
  extrasByNode: Map<number, NodeExtra[]>,
  canManage = false,
): { graphNodes: AnyRoadmapNode[]; graphEdges: GraphEdge[]; placedCourseIds: Set<string> } {
  const courseMap = new Map(coursesWithProgress.map((c) => [c.id, c]))
  const byNode = groupCoursesByNode(coursesWithProgress)

  const nodeIdSet = new Set<string>()
  const placedCourseIds = new Set<string>()

  const summaries = rawNodes.map((n) => {
    const linkedCourseId = resolveRelationId(n.course)
    const linkedCourse = linkedCourseId ? courseMap.get(linkedCourseId) ?? null : null
    const extras = n.nodeType === 'category' ? [] : extrasByNode.get(n.id) ?? []
    // Тема без опубликованного курса с уроками и без гайдов и буткемпов — не тупик, а «скоро»:
    // клик по ней никуда не ведёт, но каркас карты сохраняется.
    const summary = summarizeNode(
      linkedCourse,
      [...(byNode.get(String(n.id)) ?? []), ...n.sharedCourses.flatMap((id) => courseMap.get(String(id)) ?? [])],
      n.nodeType === 'category',
      extras.length,
    )
    return { linkedCourse, extras, summary }
  })
  const nextStepCourse = nextStepCourseId ? courseMap.get(nextStepCourseId) ?? null : null
  const nextStepTopic = nextStepTopicId(
    rawNodes.map((n, index) => ({ id: String(n.id), nodeType: n.nodeType, courseIds: summaries[index].summary.courses.map((c) => c.id) })),
    nextStepCourse,
  )

  let learningOrder = 0
  const graphNodes: AnyRoadmapNode[] = rawNodes.map((n, index) => {
    nodeIdSet.add(n.nodeId)

    const { linkedCourse, extras, summary } = summaries[index]
    const { courses: nodeCourses, totalLessons, completedLessons, progressPercent, comingSoon } = summary
    const fullCourses = nodeCourses.flatMap((c) => courseMap.get(c.id) ?? [])
    // Прогресс и статус темы с уроками — только по курсам. Тема без уроков открыта, если открыт
    // хоть один её гайд или буткемп.
    const extrasOnly = n.nodeType !== 'category' && !comingSoon && totalLessons === 0
    const status = extrasOnly ? (extras.some((extra) => extra.accessAllowed) ? 'available' : 'locked')
      : comingSoon || (fullCourses.length > 0 && !fullCourses.some((course) => course.accessAllowed)) ? 'locked'
        : totalLessons > 0 && completedLessons === totalLessons && fullCourses.every((course) => course.accessibleLessons === course.totalLessons) ? 'completed'
          : completedLessons > 0 ? 'in-progress' : 'available'
    if (n.nodeType !== 'category') for (const c of fullCourses) placedCourseIds.add(c.id)

    const bullets = Array.isArray(n.bullets)
      ? n.bullets.map((b) => b.text).filter((t): t is string => typeof t === 'string' && t.length > 0)
      : []

    return {
      id: n.nodeId,
      type: n.nodeType,
      position: { x: n.positionX, y: n.positionY },
      data: {
        ...(canManage ? { managementNodeId: n.id } : {}),
        label: n.label,
        sequenceOrder: index,
        ...(n.nodeType !== 'category' ? { learningOrder: ++learningOrder } : {}),
        nodeType: n.nodeType,
        courseSlug: comingSoon ? null : (linkedCourse ?? nodeCourses[0])?.slug ?? null,
        courses: comingSoon ? [] : fullCourses.map(toNodeCourse),
        extras,
        comingSoon,
        icon: n.icon ?? null,
        description: n.description ? (canManage ? n.description : protectProgramText(n.description)) : null,
        status,
        progressPercent,
        totalLessons,
        completedLessons,
        stage: n.stage ?? null,
        color: n.color ?? null,
        bullets: canManage ? bullets : bullets.map(protectProgramText),
        isNextStep: nextStepTopic === String(n.id),
      },
    }
  })

  const nodesById = new Map(rawNodes.map((node) => [String(node.id), node.nodeId]))
  const graphEdges: GraphEdge[] = rawEdges
    .map((e) => ({
      id: e.edgeId,
      source: nodesById.get(resolveRelationId(e.source) ?? '') ?? '',
      target: nodesById.get(resolveRelationId(e.target) ?? '') ?? '',
      type: e.edgeType ?? 'smoothstep',
      animated: e.animated === true,
    }))
    .filter((e) => {
      const valid = nodeIdSet.has(e.source) && nodeIdSet.has(e.target)
      if (!valid && process.env.NODE_ENV !== 'production') {
        console.warn(
          `[roadmap] orphan edge "${e.id}": source=${e.source || '<empty>'}, target=${e.target || '<empty>'}. Возможно, узел был удалён или seed неконсистентен.`,
        )
      }
      return valid
    })

  return { graphNodes, graphEdges, placedCourseIds }
}
