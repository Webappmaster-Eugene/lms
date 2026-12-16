'use client'

import { Skeleton } from '@/components/ui/Skeleton'
import { useEffect } from 'react'
import dynamic from 'next/dynamic'
import { usePathname, useSearchParams } from 'next/navigation'
import { boundedQueryText, queryHref, sharedVideoId } from '@/lib/shared-url'
import { ShareButton } from '@/components/ui/ShareButton'
import { List, Network } from 'lucide-react'

import { useHydrated } from '@/hooks/use-hydrated'
import { cn } from '@/lib/utils'
import { RoadmapTopicList } from './RoadmapTopicList'
import type { AnyRoadmapNode, GraphEdge, GraphNode, NodeCourse } from './types'

const RoadmapGraph = dynamic(() => import('./RoadmapGraph').then((module) => module.RoadmapGraph), {
  ssr: false,
  loading: () => <Skeleton label="Загружаем карту…" shape="diagram" count={5} className="grid h-[650px] content-center rounded-xl border border-border bg-muted/20 sm:h-[800px]" />,
})

function isTopicNode(node: AnyRoadmapNode): node is GraphNode {
  return node.type === 'topic' || node.type === 'subtopic'
}

type View = 'map' | 'list'

/** На телефоне список читабельнее; явная ссылка всегда важнее ширины. */
const NARROW_QUERY = '(max-width: 639px)'

type Props = {
  nodes: AnyRoadmapNode[]
  edges: GraphEdge[]
  looseCourses: NodeCourse[]
  nextStepNodeId: string | null
  managementRoadmapId?: number
}

/**
 * Роадмап двумя видами: карта для обзора и список по этапам для телефона и
 * клавиатуры. Выбор запоминается; без выбора на узком экране открыт список.
 */
export function RoadmapExplorer({ nodes, edges, looseCourses, nextStepNodeId, managementRoadmapId }: Props) {
  const hydrated = useHydrated()
  const search = useSearchParams()
  const pathname = usePathname()
  const current = search.toString()
  const rawView = search.get('view')
  const view: View = rawView === 'map' || rawView === 'list' ? rawView : hydrated && window.matchMedia(NARROW_QUERY).matches ? 'list' : 'map'
  const selectedTopic = sharedVideoId(search.get('topic'))
  const query = boundedQueryText(search.get('q'))
  const hasMap = nodes.some(isTopicNode)
  const topicNodes = nodes.filter(isTopicNode)

  // Вид, тема и поиск — состояние браузера, сервер их не читает: адрес меняется через history API
  // без перерисовки тяжёлой страницы роадмапа на сервере.
  const choose = (next: View) => window.history.pushState(null, '', queryHref(pathname, current, { view: next }))
  const chooseTopic = (topic: string | null) => window.history.pushState(null, '', queryHref(pathname, current, { topic, view }))
  const changeQuery = (next: string) => window.history.replaceState(null, '', queryHref(pathname, current, { q: next.slice(0, 160), view }))
  useEffect(() => {
    if (hydrated && hasMap && rawView !== 'map' && rawView !== 'list') window.history.replaceState(null, '', queryHref(pathname, current, { view }))
  }, [hydrated, hasMap, rawView, pathname, current, view])

  if (!hasMap) return <RoadmapTopicList nodes={topicNodes} looseCourses={looseCourses} managementRoadmapId={managementRoadmapId} selectedTopic={selectedTopic} onTopicChange={chooseTopic} />

  // До гидратации ширина экрана неизвестна: список на узком экране, место под карту на широком.
  if (!hydrated) {
    return (
      <div>
        <div className="sm:hidden">
          <RoadmapTopicList nodes={topicNodes} looseCourses={looseCourses} managementRoadmapId={managementRoadmapId} selectedTopic={selectedTopic} onTopicChange={chooseTopic} />
        </div>
        <Skeleton label="Загружаем карту…" shape="diagram" count={5} className="hidden h-[800px] content-center rounded-xl border border-border bg-muted/20 sm:grid" />
      </div>
    )
  }

  const tab = (value: View, label: string, Icon: typeof List) => (
    <button
      type="button"
      role="tab"
      aria-selected={view === value}
      onClick={() => choose(value)}
      className={cn(
        'inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring',
        view === value ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
      )}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
      {label}
    </button>
  )

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Вид роадмапа" className="inline-flex rounded-lg bg-secondary p-1">
          {tab('map', 'Карта', Network)}
          {tab('list', 'Список по этапам', List)}
        </div>
        <ShareButton />
      </div>
      <p className="text-sm text-muted-foreground">Проходите темы по порядку: слева направо, затем переходите на следующую строку. В списке сохраняется та же последовательность.</p>
      {view === 'map' ? (
        <RoadmapGraph nodes={nodes} edges={edges} nextStepNodeId={nextStepNodeId} managementRoadmapId={managementRoadmapId} selectedTopic={selectedTopic} onTopicChange={chooseTopic} searchQuery={query} onSearchQueryChange={changeQuery} />
      ) : (
        <RoadmapTopicList nodes={topicNodes} looseCourses={looseCourses} managementRoadmapId={managementRoadmapId} selectedTopic={selectedTopic} onTopicChange={chooseTopic} />
      )}
    </div>
  )
}
