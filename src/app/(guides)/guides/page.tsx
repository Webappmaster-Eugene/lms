import { Suspense } from 'react'
import { PageSkeleton } from '@/components/ui/PageSkeleton'
import type { Metadata } from 'next'
import Link from 'next/link'
import { CheckCircle2, Clock, Compass, Globe } from 'lucide-react'
import { HELP_LINK, LockedSection } from '@/components/access/LockedSection'
import { collectAllPages } from '@/lib/paginate'
import { guideRobots } from '@/lib/guide-seo'
import { guideIsNew } from '@/lib/guides'
import { learningRelationId } from '@/lib/learning-access'
import { cn, formatDate } from '@/lib/utils'
import { getLearningRequest } from '@/server/learning-request'
import { OG_IMAGE, SITE_NAME, siteUrl } from '@/lib/site-metadata'

const catalogMetadata: Metadata = {
  title: 'Гайды',
  description: 'Практические гайды MentorCareer: карьера в IT, работа с ИИ и разработка. Открытые инструкции для чтения и пересылки.',
  alternates: { canonical: new URL('/guides', siteUrl()).toString() },
  openGraph: { type: 'website', title: 'Гайды MentorCareer', description: 'Практические инструкции: карьера, работа с ИИ и разработка.', url: new URL('/guides', siteUrl()).toString(), siteName: SITE_NAME, locale: 'ru_RU', images: [OG_IMAGE] },
  twitter: { card: 'summary_large_image', title: 'Гайды MentorCareer', description: 'Практические инструкции: карьера, работа с ИИ и разработка.', images: [OG_IMAGE.url] },
}

export async function generateMetadata(): Promise<Metadata> {
  const { user } = await getLearningRequest()
  return { ...catalogMetadata, robots: guideRobots(!user) }
}

type Props = {
  searchParams: Promise<{ category?: string | string[] }>
}

export default function GuidesPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton label="Загружаем гайды…" />}>
      <GuideList {...props} />
    </Suspense>
  )
}

async function GuideList({ searchParams }: Props) {
  const { payload, user, req } = await getLearningRequest()
  const requestedParam = (await searchParams).category
  const requestedSlug = Array.isArray(requestedParam) ? requestedParam[0] : requestedParam

  // Отбор делает access: ученик получает назначенные ему опубликованные гайды, админ — все, включая черновики.
  const [guides, reads, categories] = await Promise.all([
    collectAllPages(
      ({ page, limit }) =>
        payload.find({
          collection: 'guides',
          sort: ['order', 'id'],
          select: { title: true, slug: true, summary: true, category: true, readingMinutes: true, reviewedAt: true, announcedAt: true, isPublished: true, isPublic: true, updatedAt: true },
          depth: 0,
          overrideAccess: false,
          req,
          page,
          limit,
        }),
      { label: 'гайды' },
    ),
    user ? collectAllPages(
      ({ page, limit }) => payload.find({ collection: 'guide-reads', where: { user: { equals: user.id } }, select: { guide: true }, depth: 0, sort: 'id', overrideAccess: false, req, page, limit }),
      { label: 'прочитанные гайды' },
    ) : Promise.resolve([]),
    collectAllPages(
      ({ page, limit }) => payload.find({ collection: 'guide-categories', sort: ['order', 'title'], select: { title: true, slug: true }, depth: 0, overrideAccess: true, req, page, limit }),
      { label: 'категории гайдов' },
    ),
  ])
  const read = new Set(reads.map((item) => learningRelationId(item.guide)))
  const categoryById = new Map(categories.map((item) => [item.id, item]))
  const guideCategoryId = (guide: (typeof guides)[number]) => learningRelationId(guide.category)
  const activeCategory = requestedSlug ? categories.find((item) => item.slug === requestedSlug) ?? null : null
  // Фильтр показываем только для категорий, в которых у ученика есть хотя бы один гайд.
  const present = categories.filter((item) => guides.some((guide) => guideCategoryId(guide) === item.id))
  const shown = activeCategory ? guides.filter((guide) => guideCategoryId(guide) === activeCategory.id) : guides

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-1">
        <div className="flex items-center gap-3">
          <Compass className="h-7 w-7 text-primary" aria-hidden="true" />
          <h1 className="text-xl font-bold text-foreground sm:text-2xl">Гайды</h1>
        </div>
        <p className="text-sm text-muted-foreground">Практические инструкции: карьера, работа с ИИ, своё дело - открывайте в любом порядке</p>
        {user && guides.some((guide) => guide.isPublished && guide.isPublic) && (
          <p className="flex items-start gap-1.5 text-sm text-muted-foreground">
            <Globe className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
            С меткой «Публичный» гайд открывается без входа - ссылкой можно поделиться с кем угодно
          </p>
        )}
      </div>

      {/* Фильтр нужен, когда гайды есть хотя бы в двух категориях. */}
      {present.length > 1 && (
        <nav aria-label="Категории гайдов" className="flex flex-wrap gap-2">
          {[{ slug: null, label: 'Все' }, ...present.map((item) => ({ slug: item.slug, label: item.title }))].map((item) => {
            const current = item.slug === (activeCategory?.slug ?? null)
            return (
              <Link
                key={item.slug ?? 'all'}
                href={item.slug ? `/guides?category=${item.slug}` : '/guides'}
                aria-current={current ? 'page' : undefined}
                className={cn(
                  'inline-flex min-h-[36px] items-center rounded-full border px-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-ring',
                  current ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                {item.label}
              </Link>
            )
          })}
        </nav>
      )}

      {shown.length === 0 && !activeCategory && user && user.role !== 'admin' ? (
        <LockedSection title="Гайды вам пока не открыты" description="Гайды открывает ментор: по одному под вашу задачу или сразу все." help={<>Если нужен гайд по конкретной теме, напишите в разделе {HELP_LINK}.</>} />
      ) : shown.length === 0 ? (
        <div className="rounded-xl border border-border bg-card px-5 py-12 text-center text-muted-foreground">
          {activeCategory ? (
            <p>В этой категории гайдов пока нет. <Link href="/guides" className="font-medium text-primary underline-offset-2 hover:underline">Показать все</Link></p>
          ) : !user ? (
            <p>Открытых гайдов пока нет. <Link href="/login?redirect=%2Fguides" className="font-medium text-primary underline-offset-2 hover:underline">Войти в LMS</Link></p>
          ) : (
            <p>Гайдов пока нет. Создайте первый в CMS - раздел «Гайды»</p>
          )}
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {shown.map((guide) => {
            const isRead = read.has(guide.id)
            const isNew = !!user && user.role !== 'admin' && guideIsNew(guide.announcedAt, isRead)
            const categoryId = guideCategoryId(guide)
            const label = categoryId != null ? categoryById.get(categoryId)?.title ?? null : null
            // Гость видит только публичные гайды — метка на каждой карточке ему ничего не сообщает.
            const showPublic = !!user && guide.isPublic === true
            return (
              <li key={guide.id}>
                <Link
                  href={`/guides/${guide.slug}`}
                  className="group flex h-full flex-col rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary/50 hover:bg-accent/50 focus-visible:outline-2 focus-visible:outline-ring sm:p-5"
                >
                  {(!guide.isPublished || showPublic || isNew || label) && (
                    <span className="mb-2 flex flex-wrap items-center gap-2">
                      {!guide.isPublished && <span className="rounded-md bg-secondary px-2 py-1 text-xs font-medium text-muted-foreground">Черновик</span>}
                      {showPublic && (
                        <span className={cn('inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium', guide.isPublished ? 'bg-success/10 text-success' : 'bg-secondary text-muted-foreground')}>
                          <Globe className="h-3 w-3" aria-hidden="true" />
                          {guide.isPublished ? 'Публичный' : 'Публичный после публикации'}
                        </span>
                      )}
                      {isNew && <span className="rounded-md bg-primary px-2 py-1 text-xs font-medium text-primary-foreground">Новое</span>}
                      {label && <span className="text-xs font-semibold uppercase tracking-wide text-primary">{label}</span>}
                    </span>
                  )}
                  <h2 className="font-semibold text-foreground transition-colors group-hover:text-primary">{guide.title}</h2>
                  <p className="mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">{guide.summary}</p>
                  <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    {guide.readingMinutes ? <span className="flex items-center gap-1"><Clock className="h-3 w-3" aria-hidden="true" />{guide.readingMinutes} мин чтения</span> : null}
                    {guide.reviewedAt
                      ? <span>Проверен <time dateTime={guide.reviewedAt}>{formatDate(guide.reviewedAt)}</time></span>
                      : <span>Обновлён <time dateTime={guide.updatedAt}>{formatDate(guide.updatedAt)}</time></span>}
                    {isRead && <span className="flex items-center gap-1"><CheckCircle2 className="h-3 w-3" aria-hidden="true" />Прочитан</span>}
                  </p>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
