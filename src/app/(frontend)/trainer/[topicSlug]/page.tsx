import { cache, Suspense } from 'react'
import { PageSkeleton } from '@/components/ui/PageSkeleton'
import type { Metadata } from 'next'
import Link from 'next/link'
import { getLearningRequest } from '@/server/learning-request'
import { notFound } from 'next/navigation'
import { ArrowLeft, ArrowRight, CheckCircle2, Circle } from 'lucide-react'
import { TrainerCatalogLink } from '@/components/trainer/TrainerCatalogLink'
import { getTrainerAccess } from '@/server/trainer-access'
import { collectAllPages } from '@/lib/paginate'

type Props = {
  params: Promise<{ topicSlug: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { topicSlug } = await params
  const { topic } = await loadTopic(topicSlug)
  return { title: topic?.title ?? 'Тема' }
}

const loadTopic = cache(async (topicSlug: string) => {
  const { payload, user, req } = await getLearningRequest()
  const scope = await getTrainerAccess(payload, user, req)
  const topics = await payload.find({
    collection: 'trainer-topics',
    depth: 0,
    where: { slug: { equals: topicSlug }, isPublished: { equals: true }, ...(scope.admin ? {} : { id: { in: scope.browseTopicIds.length ? scope.browseTopicIds : [-1] } }) },
    limit: 1,
  })

  return { payload, user, scope, topic: topics.docs[0], topicSlug }
})

export default async function TopicTasksPage({ params }: Props) {
  const data = await loadTopic((await params).topicSlug)
  if (!data.topic) notFound()
  return (
    <Suspense key={data.topic.id} fallback={<PageSkeleton label="Загружаем задачи темы…" />}>
      <TopicTasks {...data} />
    </Suspense>
  )
}

async function TopicTasks({ topic, scope, user, payload, topicSlug }: Awaited<ReturnType<typeof loadTopic>>) {
  const tasks = await collectAllPages(
    ({ page, limit }) =>
      payload.find({
        collection: 'trainer-tasks',
        where: {
          topic: { equals: topic.id },
          isPublished: { equals: true },
          ...(scope.admin ? {} : { id: { in: scope.browseTaskIds.length ? scope.browseTaskIds : [-1] } }),
        },
        select: { title: true, slug: true, topic: true, difficulty: true, pointsReward: true },
        depth: 0,
        sort: ['order', 'id'],
        page,
        limit,
      }),
    { label: `задачи темы «${topic.slug}»` },
  )

  // Прогресс пользователя
  let completedTaskIds = new Set<string>()
  if (user && tasks.length > 0) {
    const taskIds = tasks.map((t) => String(t.id))
    const progressDocs = await collectAllPages(
      ({ page, limit }) =>
        payload.find({
          collection: 'user-trainer-progress',
          where: {
            user: { equals: user.id },
            task: { in: taskIds },
            isCompleted: { equals: true },
          },
          select: { task: true },
          depth: 0,
          sort: 'id',
          page,
          limit,
        }),
      { label: `прогресс пользователя ${user.id} по теме ${topic.id}` },
    )
    completedTaskIds = new Set(
      progressDocs.map((p) => String(typeof p.task === 'object' ? p.task.id : p.task)),
    )
  }

  const difficultyLabels: Record<string, { label: string; color: string }> = {
    easy: { label: 'Лёгкая', color: 'text-success' },
    medium: { label: 'Средняя', color: 'text-warning' },
    hard: { label: 'Сложная', color: 'text-destructive' },
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Link href="/trainer" className="hover:text-foreground transition-colors flex items-center gap-1">
          <ArrowLeft className="h-4 w-4" />
          Тренажёр
        </Link>
        <span>/</span>
        <span className="text-foreground">{topic.title}</span>
      </div>

      <div>
        <h1 className="text-2xl font-bold text-foreground">{topic.title}</h1>
        {scope.catalogVisibility === 'catalog' && topic.description && (
          <p className="mt-2 text-muted-foreground">{topic.description}</p>
        )}
        <p className="mt-2 text-sm text-muted-foreground">
          Решено: {completedTaskIds.size}/{tasks.length}
        </p>
      </div>

      {tasks.length === 0 ? (
        <p className="text-center text-muted-foreground py-12">Задачи скоро появятся</p>
      ) : (
        <div className="space-y-2">
          {tasks.map((task) => {
            const allowed = scope.canAccessTask(task.id)
            const isCompleted = completedTaskIds.has(String(task.id))
            const diff = difficultyLabels[task.difficulty ?? 'easy'] ?? difficultyLabels.easy

            return (
              <TrainerCatalogLink
                key={task.id}
                allowed={allowed}
                href={`/trainer/${topicSlug}/${task.slug}`}
                className="group flex items-center gap-4 rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary/50 hover:bg-accent/50"
              >
                {isCompleted ? (
                  <CheckCircle2 className="h-5 w-5 flex-shrink-0 text-success" />
                ) : (
                  <Circle className="h-5 w-5 flex-shrink-0 text-muted-foreground" />
                )}

                <div className="flex-1 min-w-0">
                  <p className="font-medium text-foreground truncate group-hover:text-primary transition-colors">
                    {task.title}{!allowed && <span className="ml-2 text-xs text-muted-foreground">Доступ не назначен</span>}
                  </p>
                </div>

                <span className={`text-xs font-medium ${diff.color}`}>
                  {diff.label}
                </span>

                <span className="text-xs text-muted-foreground">
                  +{task.pointsReward ?? 10} XP
                </span>

                <ArrowRight className="h-4 w-4 flex-shrink-0 text-muted-foreground group-hover:text-primary transition-colors" />
              </TrainerCatalogLink>
            )
          })}
        </div>
      )}
    </div>
  )
}
