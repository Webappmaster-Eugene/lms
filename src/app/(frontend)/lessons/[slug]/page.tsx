import { Suspense } from 'react'
import { Skeleton } from '@/components/ui/Skeleton'
import type { Lesson, User } from '@/payload-types'
import type { LearningAccessSnapshot } from '@/lib/learning-access'
import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, Clock } from 'lucide-react'
import { LessonLearningProvider } from '@/components/lesson/LessonLearningProvider'
import { routeSlug } from '@/lib/route-slug'
import { learningVideos } from '@/lib/learning-state'
import { ContentBlockRenderer } from '@/components/lesson/ContentBlockRenderer'
import { CompletionButton } from '@/components/lesson/CompletionButton'
import { LessonNotes } from '@/components/lesson/LessonNotes'
import { LessonFeedback } from '@/components/lesson/LessonFeedback'
import { LESSON_FEEDBACK_MAX } from '@/payload/collections/LessonFeedback'
import { LessonComments } from '@/components/lesson/LessonComments'
import { LessonKeyboardNav } from '@/components/lesson/LessonKeyboardNav'
import { LessonNavigation } from '@/components/lesson/LessonNavigation'
import { LessonSwipeNav } from '@/components/lesson/LessonSwipeNav'
import { LessonPlaybackGuard } from '@/components/lesson/LessonPlaybackGuard'
import { StudyNotesAnchor } from '@/components/lesson/StudyNotes'
import { studyNotesText } from '@/lib/lesson-notes'
import { CourseSidebar } from '@/components/course/CourseSidebar'
import { BookmarkButton } from '@/components/bookmarks/BookmarkButton'
import { findBookmarkId } from '@/lib/bookmarks'
import { collectAllPages } from '@/lib/paginate'
import { relationKey } from '@/lib/course-lessons'
import { lessonPosition, orderCourseLessons, type LessonPosition } from '@/lib/roadmap-next-step'
import { protectLessonVideoSources } from '@/lib/lesson-video-source'
import { ShareButton } from '@/components/ui/ShareButton'
import { getLearningAccess } from '@/server/learning-access'
import { recordLearningAccess } from '@/lib/learning-observability'
import { loadPublishedProgrammeLessons } from '@/lib/course-completion'
import { getLearningRequest } from '@/server/learning-request'
import { getLearningState } from '@/server/learning-state'
import { metaDescription, titleWithContext } from '@/lib/site-metadata'
import { coursePath } from '@/lib/course-path'

type Props = {
  params: Promise<{ slug: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const slug = routeSlug((await params).slug)
  const { payload, user, req } = await getLearningRequest()
  if (!user) return { title: 'Урок' }
  const result = await payload.find({
    collection: 'lessons',
    where: { slug: { equals: slug }, isPublished: { equals: true } },
    limit: 1,
    depth: 1,
    select: { title: true, description: true, course: true },
    populate: { courses: { title: true } },
    overrideAccess: false,
    req,
  })
  const lesson = result.docs[0]
  if (!lesson) return { title: 'Урок' }
  const course = typeof lesson.course === 'object' ? lesson.course : null
  return {
    title: titleWithContext(lesson.title, course?.title),
    description: metaDescription(lesson.description),
  }
}

export default async function LessonPage({ params }: Props) {
  const slug = routeSlug((await params).slug)
  const { payload, user, req } = await getLearningRequest()
  if (!user) redirect(`/login?redirect=${encodeURIComponent(`/lessons/${slug}`)}`)
  // До проверки доступа читаем только метаданные.
  const [policy, metadataResult] = await Promise.all([
    getLearningAccess(payload, user, req),
    payload.find({
      collection: 'lessons',
      where: { slug: { equals: slug }, isPublished: { equals: true } },
      limit: 1,
      depth: 0,
      select: { title: true, slug: true, course: true, section: true, isPublished: true },
      overrideAccess: true,
      req,
    }),
  ])
  const metadata = metadataResult.docs[0]
  if (!metadata) return notFound()
  if (!policy.canBrowseLessonMetadata(metadata)) return notFound()
  if (!policy.canAccessLessonMetadata(metadata)) {
    recordLearningAccess({ resource: 'lesson', outcome: 'deny', reason: 'restricted', userId: user.id, resourceId: metadata.id })
    return (
      <div className="mx-auto max-w-2xl space-y-5 rounded-xl border border-border bg-card p-6">
        <p className="text-sm text-muted-foreground">Программа обучения</p>
        <h1 className="text-2xl font-bold text-foreground">{metadata.title}</h1>
        <p className="text-muted-foreground">Доступ к этому уроку пока не назначен. Вы можете посмотреть программу и обратиться к ментору, чтобы обсудить обучение.</p>
        <Link href="/roadmaps" className="inline-flex rounded-lg bg-primary px-4 py-2 text-primary-foreground">Посмотреть роадмапы</Link>
      </div>
    )
  }

  // Загружаем урок
  const lessonResult = await payload.find({
    collection: 'lessons',
    where: {
      slug: { equals: slug },
      isPublished: { equals: true },
    },
    limit: 1,
    depth: 1,
    select: { title: true, slug: true, description: true, content: true, course: true, section: true, estimatedMinutes: true, isPublished: true, updatedAt: true, createdAt: true },
    populate: {
      courses: { title: true, slug: true, isBootcamp: true },
      sections: { title: true },
    },
    // Source IDs are derived before redaction; the policy above authorizes this server-only read.
    overrideAccess: true,
    user,
    req,
  })

  const lesson = lessonResult.docs[0]
  if (!lesson || lesson.id !== metadata.id) return notFound()

  // Отправляем материал с первым HTML урока. Позиция нужна до создания плеера,
  // иначе браузеру пришлось бы менять уже показанный кадр после гидратации.
  const initialLearningState = await getLearningState(payload, user, lesson, req)
  return <LessonBody key={lesson.id} lesson={lesson} user={user} policy={policy} payload={payload} req={req} initialLearningState={initialLearningState} />
}

type LessonContext = Awaited<ReturnType<typeof getLearningRequest>> & {
  user: User
  lesson: Lesson
  policy: LearningAccessSnapshot
}

async function lessonNavigation({ lesson, policy, payload, req }: LessonContext) {
  const course = typeof lesson.course === 'object' ? lesson.course : null

  // Загружаем секции и уроки курса для sidebar и nav
  let sidebarSections: Array<{
    id: string
    title: string
    order: number
    lessons: Array<{ id: string; title: string; slug: string; order: number }>
  }> = []
  let allCourseLessons: { id: number }[] = []
  let position: LessonPosition | null = null

  if (course) {
    const [sectionDocs, lessonDocs] = await Promise.all([
      collectAllPages(
        ({ page, limit }) =>
          payload.find({
            collection: 'sections',
            overrideAccess: false,
            req,
            select: { title: true, course: true, isPublished: true, order: true },
            depth: 0,
            where: {
              course: { equals: course.id },
              isPublished: { equals: true },
            },
            sort: ['order', 'id'],
            page,
            limit,
          }),
        { label: `секции курса ${course.id}` },
      ),
      collectAllPages(
        ({ page, limit }) =>
          payload.find({
            collection: 'lessons',
            overrideAccess: false,
            req,
            select: { title: true, slug: true, course: true, section: true, order: true, isPublished: true },
            depth: 0,
            where: {
              course: { equals: course.id },
              isPublished: { equals: true },
            },
            sort: ['order', 'id'],
            page,
            limit,
          }),
        { label: `уроки курса ${course.id}` },
      ),
    ])

    allCourseLessons = lessonDocs
    const accessible = lessonDocs.filter((item) => policy.canAccessLessonMetadata(item))

    // Порядок как на странице курса: секции по их порядку, уроки скрытых секций не участвуют.
    const sectionRank = new Map(sectionDocs.map((section, index) => [String(section.id), index]))
    const ordered = orderCourseLessons(
      accessible.map((l) => ({
        id: String(l.id),
        slug: l.slug,
        title: l.title,
        courseId: String(course.id),
        sectionId: relationKey(l.section),
        order: l.order ?? 0,
      })),
      sectionRank,
    )
    position = lessonPosition(ordered.get(String(course.id)) ?? [], String(lesson.id))

    // Группируем уроки по секциям
    const sectionMap = new Map<string, typeof lessonDocs>()
    const unsectioned: typeof lessonDocs = []

    for (const l of accessible) {
      const sectionId = typeof l.section === 'object'
        ? l.section?.id ? String(l.section.id) : null
        : l.section ? String(l.section) : null

      if (sectionId) {
        const arr = sectionMap.get(sectionId) ?? []
        arr.push(l)
        sectionMap.set(sectionId, arr)
      } else {
        unsectioned.push(l)
      }
    }

    sidebarSections = sectionDocs.flatMap((s) => {
      const sLessons = sectionMap.get(String(s.id)) ?? []
      if (sLessons.length === 0) return []
      return [{
        id: String(s.id),
        title: s.title,
        order: s.order ?? 0,
        lessons: sLessons.map((l) => ({
          id: String(l.id),
          title: l.title,
          slug: l.slug,
          order: l.order ?? 0,
        })),
      }]
    })

    // Если есть уроки без секции, добавляем "виртуальную" секцию
    if (unsectioned.length > 0) {
      sidebarSections.push({
        id: '__unsectioned',
        title: 'Другие уроки',
        order: 999,
        lessons: unsectioned.map((l) => ({
          id: String(l.id),
          title: l.title,
          slug: l.slug,
          order: l.order ?? 0,
        })),
      })
    }
  }

  return { course, sidebarSections, allCourseLessons, position }
}

type Navigation = ReturnType<typeof lessonNavigation>

async function lessonProgress({ payload, req, user, lesson }: LessonContext, navigation: Navigation) {
  const { allCourseLessons } = await navigation
  // Для повторной отметки нужен ID даже у снятого прогресса текущего урока.
  const lessonIds = allCourseLessons.map(item => item.id)
  if (!lessonIds.includes(lesson.id)) lessonIds.push(lesson.id)
  const progressDocs = await collectAllPages(
    ({ page, limit }) =>
      payload.find({
        collection: 'user-progress',
        overrideAccess: false,
        req,
        where: {
          user: { equals: user.id },
          lesson: { in: lessonIds },
          or: [{ isCompleted: { equals: true } }, { lesson: { equals: lesson.id } }],
        },
        select: { lesson: true, isCompleted: true },
        depth: 0,
        sort: 'id',
        page,
        limit,
      }),
    { label: `прогресс пользователя ${user.id} для урока ${lesson.id}` },
  )
  const current = progressDocs.find(item => relationKey(item.lesson) === String(lesson.id))
  const completedLessonIds = new Set(progressDocs.flatMap(item => item.isCompleted ? relationKey(item.lesson) ?? [] : []))
  return { completedLessonIds, progressId: current ? String(current.id) : undefined }
}

type Progress = ReturnType<typeof lessonProgress>

async function Sidebar({ navigation, progress, currentId, assignedOnly }: {
  navigation: Navigation
  progress: Progress
  currentId: number
  assignedOnly: boolean
}) {
  const [{ course, sidebarSections, allCourseLessons }, { completedLessonIds }] = await Promise.all([navigation, progress])
  if (!sidebarSections.length) return null
  return (
    <CourseSidebar
      key={currentId}
      courseTitle={course?.title ?? ''}
      sections={sidebarSections}
      completedLessonIds={completedLessonIds}
      currentLessonId={String(currentId)}
      totalLessons={allCourseLessons.length}
      totalCompleted={allCourseLessons.filter((item) => completedLessonIds.has(String(item.id))).length}
      assignedOnly={assignedOnly}
    />
  )
}

async function Completion({ navigation, progress, lesson, req }: {
  navigation: Navigation
  progress: Progress
  lesson: Lesson
  req: LessonContext['req']
}) {
  const [{ course, allCourseLessons, position }, { completedLessonIds, progressId }] = await Promise.all([navigation, progress])
  const totalLessons = allCourseLessons.length
  // Полную программу сверяем только перед последней отметкой, чтобы не обещать
  // сертификат за частичное назначение и не перечитывать весь курс на каждом уроке.
  const lastLesson = totalLessons > 0 && allCourseLessons.every((l) => l.id === lesson.id || completedLessonIds.has(String(l.id)))
  const othersDone = Boolean(course && lastLesson && (await loadPublishedProgrammeLessons(req, [course.id])).length === totalLessons)

  return (
    <CompletionButton
      key={lesson.id}
      lessonId={lesson.id}
      isCompleted={completedLessonIds.has(String(lesson.id))}
      progressId={progressId}
      next={position?.next ?? null}
      completesCourse={othersDone}
      courseHref={course ? coursePath(course) : null}
    />
  )
}

async function Feedback({ lesson, user, payload, req }: LessonContext) {
  const result = await payload.find({
    collection: 'lesson-feedback',
    where: { user: { equals: user.id }, lesson: { equals: lesson.id } },
    select: { helpful: true, comment: true },
    depth: 0,
    limit: 1,
    overrideAccess: false,
    req,
  }).catch((error: unknown) => {
    payload.logger.warn({ lessonId: lesson.id, error: error instanceof Error ? error.name : 'UnknownError' }, 'Не удалось прочитать оценку урока')
    return null
  })
  if (!result) return <p role="status">Отзывы временно недоступны. Урок можно продолжить.</p>
  const [existing] = result.docs
  const initial = existing ? { helpful: existing.helpful, comment: existing.comment ?? null } : null
  return <LessonFeedback key={`${user.id}:${lesson.id}`} lessonId={lesson.id} userId={user.id} initial={initial} maxComment={LESSON_FEEDBACK_MAX} />
}

async function LessonBookmark({ payload, user, lesson }: LessonContext) {
  const bookmarkId = await findBookmarkId(payload, user.id, { lesson: lesson.id })
  return <BookmarkButton target={{ lesson: lesson.id }} initialId={bookmarkId} />
}

async function LessonNumber({ navigation, assignedOnly }: { navigation: Navigation; assignedOnly: boolean }) {
  const { position } = await navigation
  return position ? <span>{assignedOnly ? 'Назначенный урок' : 'Урок'} {position.index} из {position.total}</span> : null
}

async function LessonLinks({ navigation, lesson }: { navigation: Navigation; lesson: Lesson }) {
  const { position } = await navigation
  const prevLesson = position?.prev ?? null
  const nextLesson = position?.next ?? null
  return (
    <>
      <LessonKeyboardNav
        prevHref={prevLesson ? `/lessons/${prevLesson.slug}` : null}
        nextHref={nextLesson ? `/lessons/${nextLesson.slug}` : null}
      />
      <LessonSwipeNav key={String(lesson.id)} slug={lesson.slug} previous={prevLesson} next={nextLesson} />
      <LessonNavigation previous={prevLesson} next={nextLesson} />
    </>
  )
}

function LessonBody(context: LessonContext & { initialLearningState: Awaited<ReturnType<typeof getLearningState>> }) {
  const { lesson, user, policy, req, initialLearningState } = context
  const course = typeof lesson.course === 'object' ? lesson.course : null
  // Содержание курса и отметки загружаются независимо от материала текущего урока.
  const navigation = lessonNavigation(context)
  const progress = lessonProgress(context, navigation)
  const visibleLesson = user.role === 'admin' ? lesson : protectLessonVideoSources(lesson)
  const blocks = visibleLesson.content ?? []
  const hasStudyNotes = blocks.some((block) => studyNotesText(block) !== null)

  const hasSidebar = Boolean(course)

  return (
    <div className={`min-h-[calc(100dvh-7rem)] min-w-0 print:min-h-0 ${hasSidebar ? 'flex flex-col gap-6 lg:flex-row' : ''}`}>
      {hasSidebar && (
        <Suspense fallback={<Skeleton label="Загружаем прогресс курса…" shape="text" count={6} className="block h-12 overflow-hidden rounded-xl border border-border p-3 lg:order-last lg:h-auto lg:w-72 lg:shrink-0 lg:self-start" />}>
          <Sidebar navigation={navigation} progress={progress} currentId={lesson.id} assignedOnly={policy.catalogVisibility === 'assigned'} />
        </Suspense>
      )}
      {/* Предел ширины: на широком экране плеер и картинки иначе растягиваются и мылятся. */}
      <div className={`mx-auto w-full min-w-0 max-w-5xl space-y-8 [overflow-wrap:anywhere] ${hasSidebar ? 'flex-1' : ''}`}>
        {/* Навигация */}
        {course && (
          <Link
            href={coursePath(course)}
            className="inline-flex min-h-11 max-w-full items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span className="min-w-0 break-words">{course.title}</span>
          </Link>
        )}

        {/* Заголовок */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h1 className="min-w-0 text-xl font-bold text-foreground sm:text-2xl">{lesson.title}</h1>
            <ShareButton title={lesson.title} />
            {user?.role === 'admin' && <Link href={`/manage/lessons/${lesson.id}`} className="inline-flex min-h-[44px] items-center rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring">Редактировать урок</Link>}
            <Suspense fallback={<span aria-hidden="true" className="h-[38px] w-36" />}>
              <LessonBookmark {...context} />
            </Suspense>
          </div>
          {visibleLesson.description && (
            <p className="text-muted-foreground">{visibleLesson.description}</p>
          )}
          {(course || lesson.estimatedMinutes || hasStudyNotes) && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              {course && (
                <Suspense fallback={<span aria-hidden="true" className="h-5 w-28" />}>
                  <LessonNumber navigation={navigation} assignedOnly={policy.catalogVisibility === 'assigned'} />
                </Suspense>
              )}
              {lesson.estimatedMinutes && (
                <span className="flex items-center gap-1.5">
                  <Clock className="h-4 w-4" />~{lesson.estimatedMinutes} мин
                </span>
              )}
              {hasStudyNotes && <StudyNotesAnchor />}
            </div>
          )}
        </div>

        <LessonLearningProvider key={`${user.id}:${lesson.id}`} userId={user.id} lessonId={lesson.id} initialState={initialLearningState}>
          <ContentBlockRenderer blocks={blocks} learningVideos={learningVideos(lesson)} />
        </LessonLearningProvider>

        {/* Заметки */}
        <LessonNotes lessonId={lesson.id} />

        {/* Кнопка завершения */}
        <div className="flex justify-center border-t border-border pt-8">
          <Suspense fallback={<Skeleton label="Загружаем отметку урока…" shape="line" count={1} className="block w-48 py-4" />}>
            <Completion navigation={navigation} progress={progress} lesson={lesson} req={req} />
          </Suspense>
        </div>

        {/* Навигация prev/next */}
        <LessonPlaybackGuard />
        <Suspense fallback={null}><LessonLinks navigation={navigation} lesson={lesson} /></Suspense>

        {user.role === 'student' && (
          <Suspense fallback={null}>
            <Feedback {...context} />
          </Suspense>
        )}

        {/* Обсуждение */}
        <div className="border-t border-border pt-8">
          <LessonComments lessonId={lesson.id} userId={user.id} />
        </div>
      </div>
    </div>
  )
}
