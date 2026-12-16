'use client'

import { Skeleton } from '@/components/ui/Skeleton'
import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { Download, FileDown, RotateCw } from 'lucide-react'

import { SlideDeck, type HistoryDirection } from '@/components/lesson/SlideDeck'
import { AnnotationTools, PdfAnnotations, type AnnotationTool, type PdfMark } from '@/components/lesson/PdfAnnotations'
import { useNearViewport } from '@/hooks/use-near-viewport'
import { requestLoadSlot } from '@/lib/load-queue'
import { openPdf, type PdfDocument } from '@/lib/pdf-document'
import { slideKind, slideSourceUrl, type SlideItem } from '@/lib/slides'

type Props = { title: string; description?: string | null; items: SlideItem[]; annotations?: boolean }
type Group =
  | { kind: 'images'; key: string; part: number; slides: SlideItem[] }
  | { kind: 'pdf' | 'file'; key: string; item: SlideItem }

const RETRY_DELAY_MS = 1500
const MIN_ASPECT = 4 / 3
const MAX_ASPECT = 21 / 9
const actionClass = 'inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-background px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring'

/** Картинки подряд листаются одной презентацией; PDF и прочие файлы показываются отдельно, в порядке списка. */
function groupItems(items: SlideItem[]): Group[] {
  const groups: Group[] = []
  let decks = 0
  for (const [index, item] of items.entries()) {
    const kind = slideKind(item.fileName)
    const key = item.id ?? `${index}`
    const last = groups.at(-1)
    if (kind !== 'image') groups.push({ kind, key, item })
    else if (last?.kind === 'images') last.slides.push(item)
    else groups.push({ kind: 'images', key, part: decks += 1, slides: [item] })
  }
  return groups
}

/** Подпись, а без неё — имя файла без расширения: «гайд на софты», а не «гайд на софты.pdf». */
function displayName(item: SlideItem, fallback: string): string {
  return item.caption?.trim() || item.fileName?.replace(/\.[a-z\d]{1,12}$/i, '').trim() || fallback
}

function retryUrl(url: string, attempt: number): string {
  return attempt ? `${url}${url.includes('?') ? '&' : '?'}retry=${attempt}` : url
}

function Failure({ text, onRetry }: { text: string; onRetry: () => void }) {
  function retry(event: MouseEvent<HTMLButtonElement>) {
    // Кнопка исчезнет вместе с сообщением. Фокус остаётся в презентации: с пустой страницы
    // следующая стрелка увела бы на соседний урок.
    event.currentTarget.closest<HTMLElement>('[data-slide-deck]')?.focus()
    onRetry()
  }
  return (
    <div role="alert" className="flex max-w-sm flex-col items-center gap-3 p-6 text-center">
      <p className="text-sm text-muted-foreground">{text}</p>
      <button type="button" className={actionClass} onClick={retry}>
        <RotateCw aria-hidden="true" className="h-4 w-4" />Попробовать снова
      </button>
    </div>
  )
}

function Waiting({ text, detail }: { text: string; detail?: string | null }) {
  return (
    <div className="absolute inset-0 grid content-center gap-2 overflow-hidden p-4 text-center text-sm">
      <Skeleton label={text} shape="slide" count={4} />
      {/* Проценты меняются десятки раз за загрузку: внутри role="status" их зачитывали бы все подряд. */}
      {detail && <span aria-hidden="true" className="tabular-nums text-muted-foreground">{detail}</span>}
    </div>
  )
}

function ImageSlide({ item, label, current, near, onSize }: {
  item: SlideItem
  label: string
  current: boolean
  near: boolean
  onSize?: (width: number, height: number) => void
}) {
  const [attempt, setAttempt] = useState(0)
  // Попытка, для которой подошла очередь: <img> появляется только после этого и только в браузере.
  // Картинка из серверной разметки успевала загрузиться до того, как React повесит onLoad,
  // и слайд навсегда оставался под надписью «Загружаем слайд…».
  const [shown, setShown] = useState<number | null>(null)
  const [result, setResult] = useState<{ attempt: number; status: 'ready' | 'failed' } | null>(null)
  const slot = useRef<(() => void) | null>(null)
  const status = result?.attempt === attempt ? result.status : 'loading'

  const free = useCallback(() => {
    slot.current?.()
    slot.current = null
  }, [])
  useEffect(() => free, [free])

  useEffect(() => {
    if (!near || status !== 'loading' || slot.current) return
    let cancel: (() => void) | null = null
    let started = false
    const ask = () => {
      cancel = requestLoadSlot(() => { started = true; setShown(attempt) }, current)
      slot.current = cancel
    }
    // Одиночный сбой хранилища обычно проходит сам — вторая попытка идёт с паузой и без участия ученика.
    const pause = attempt === 1 ? window.setTimeout(ask, RETRY_DELAY_MS) : null
    if (pause === null) ask()
    return () => {
      if (pause !== null) window.clearTimeout(pause)
      // Начатая загрузка доходит до конца и остаётся в памяти: возврат к просмотренному слайду
      // не должен ждать хранилище заново. Заявку, до которой очередь не дошла, снимаем.
      if (started || !cancel) return
      cancel()
      if (slot.current === cancel) slot.current = null
    }
  }, [attempt, current, near, status])

  function failed() {
    free()
    if (attempt === 0) {
      setShown(null)
      setAttempt(1)
    } else {
      setResult({ attempt, status: 'failed' })
    }
  }

  if (status === 'failed') return <Failure text="Слайд не загрузился." onRetry={() => setAttempt(attempt + 1)} />
  if (!near && shown !== attempt) return null
  return (
    <>
      {status === 'loading' && <Waiting text="Загружаем слайд…" />}
      {shown === attempt && (
        // eslint-disable-next-line @next/next/no-img-element -- файл отдаёт защищённый прокси урока, оптимизатор Next его не достанет
        <img
          key={attempt}
          src={retryUrl(slideSourceUrl(item.url), attempt)}
          alt={label}
          draggable={false}
          decoding="async"
          onLoad={(event) => {
            free()
            setResult({ attempt, status: 'ready' })
            onSize?.(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)
          }}
          onError={failed}
          // Слайд занимает всю сцену: на весь экран небольшой скриншот иначе остался бы островком посередине.
          className={`h-full w-full object-contain ${status === 'ready' ? '' : 'opacity-0'}`}
        />
      )}
    </>
  )
}

function ImageDeck({ label, slides }: { label: string; slides: SlideItem[] }) {
  // Презентация в конце длинного урока не качает слайды, пока до неё не долистали.
  const [frame, visible] = useNearViewport<HTMLDivElement>()
  // Сцена подстраивается под первый слайд: у скриншотов одной презентации пропорции близкие,
  // а единая рамка 16:9 оставляла бы у широких слайдов пустые поля. Границы не дают ей прыгнуть в крайности.
  const [aspect, setAspect] = useState(16 / 9)
  return (
    <div ref={frame}>
      <SlideDeck label={label} count={slides.length} aspect={aspect} caption={(index) => slides[index]?.caption?.trim() || null}>
        {({ index, current, near }) => (
          <ImageSlide
            item={slides[index]}
            label={slides[index].caption?.trim() || `${label}, слайд ${index + 1}`}
            current={current}
            near={visible && near}
            onSize={index === 0 ? (width, height) => { if (width > 0 && height > 0) setAspect(Math.min(MAX_ASPECT, Math.max(MIN_ASPECT, width / height))) } : undefined}
          />
        )}
      </SlideDeck>
    </div>
  )
}

/** Монтируется только рядом с текущей страницей: холсты десятков страниц в памяти вешают телефон. */
function PdfPage({ pdf, page, label, annotation }: { pdf: PdfDocument; page: number; label: string; annotation?: ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [state, setState] = useState<{ attempt: number; status: 'loading' | 'ready' | 'failed' }>({ attempt: 0, status: 'loading' })
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  const { attempt } = state
  const overlay = Boolean(annotation) && state.status === 'ready'
  useEffect(() => {
    const element = canvas.current
    if (!overlay || !element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setSize({ width, height })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [overlay])
  useEffect(() => {
    const element = canvas.current
    if (!element) return
    let cancelled = false
    let stop: (() => void) | undefined
    // Запас по плотности, чтобы страница оставалась чёткой и на весь экран.
    const width = Math.min(2400, Math.max(1200, Math.ceil(window.innerWidth * (window.devicePixelRatio || 1))))
    pdf.render(page, element, width)
      .then((rendering) => {
        stop = rendering.cancel
        if (cancelled) rendering.cancel()
        return rendering.done
      })
      .then(() => { if (!cancelled) setState({ attempt, status: 'ready' }) })
      .catch(() => { if (!cancelled) setState({ attempt, status: 'failed' }) })
    return () => { cancelled = true; stop?.() }
  }, [attempt, pdf, page])
  if (state.status === 'failed') {
    return <Failure text="Страница не отрисовалась." onRetry={() => setState({ attempt: attempt + 1, status: 'loading' })} />
  }
  return (
    <>
      {state.status === 'loading' && <Waiting text="Готовим страницу…" />}
      <canvas ref={canvas} role="img" aria-label={label} className={`max-h-full max-w-full ${state.status === 'ready' ? '' : 'opacity-0'}`} />
      {overlay && size && size.width > 0 && size.height > 0 && (
        <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 overflow-hidden [container-type:inline-size]"
          style={size}>{annotation}</div>
      )}
    </>
  )
}

function DownloadLink({ item, text, compact = false }: { item: SlideItem; text: string; compact?: boolean }) {
  return (
    <a href={slideSourceUrl(item.url)} download={item.fileName ?? true} aria-label={compact ? text : undefined}
      title={compact ? text : undefined} className={compact ? `${actionClass} min-w-11 justify-center` : actionClass}>
      <Download aria-hidden="true" className="h-4 w-4" />
      {compact ? <span className="hidden @min-[26rem]:inline">{text}</span> : text}
    </a>
  )
}

type PdfState =
  | { key: string; status: 'loading'; share: number | null }
  | { key: string; status: 'failed' }
  | { key: string; status: 'ready'; pdf: PdfDocument; aspect: number }

type AnnotationStep = PdfMark | 'clear'
type AnnotationHistory = { steps: AnnotationStep[]; cursor: number }
const emptyHistory: AnnotationHistory = { steps: [], cursor: 0 }

function canClearHistory({ steps, cursor }: AnnotationHistory) {
  return cursor > 0 && steps[cursor - 1] !== 'clear'
}

function visibleMarks({ steps, cursor }: AnnotationHistory): PdfMark[] {
  if (!canClearHistory({ steps, cursor })) return []
  const start = steps.lastIndexOf('clear', cursor - 1) + 1
  return steps.slice(start, cursor).filter(step => step !== 'clear')
}

function ReadyPdfDeck({ name, item, pdf, aspect, annotations }: {
  name: string; item: SlideItem; pdf: PdfDocument; aspect: number; annotations: boolean
}) {
  const [tool, setTool] = useState<AnnotationTool | null>(null)
  const [histories, setHistories] = useState<Record<number, AnnotationHistory>>({})

  const updateHistory = useCallback((index: number, update: (current: AnnotationHistory) => AnnotationHistory) => {
    setHistories(previous => {
      const current = previous[index] ?? emptyHistory
      const next = update(current)
      return current === next ? previous : { ...previous, [index]: next }
    })
  }, [])

  const moveHistory = useCallback((index: number, direction: HistoryDirection) => {
    updateHistory(index, current => {
      const cursor = current.cursor + (direction === 'undo' ? -1 : 1)
      return cursor < 0 || cursor > current.steps.length ? current : { ...current, cursor }
    })
  }, [updateHistory])

  function recordStep(index: number, step: AnnotationStep) {
    updateHistory(index, current => step === 'clear' && !canClearHistory(current) ? current : {
      steps: [...current.steps.slice(0, current.cursor), step], cursor: current.cursor + 1,
    })
  }

  return <SlideDeck label={name} count={pdf.pages} aspect={aspect} pages caption={annotations ? undefined : () => name}
    actions={<DownloadLink item={item} text="Скачать PDF" compact={annotations} />}
    onHistoryAction={annotations ? moveHistory : undefined}
    tools={annotations ? index => {
      const history = histories[index] ?? emptyHistory
      return <AnnotationTools tool={tool} toggle={next => setTool(value => value === next ? null : next)}
        canUndo={history.cursor > 0} canRedo={history.cursor < history.steps.length} canClear={canClearHistory(history)}
        undo={() => moveHistory(index, 'undo')} redo={() => moveHistory(index, 'redo')} clear={() => recordStep(index, 'clear')} />
    } : undefined}>
    {({ index, current, near }) => {
      if (!near) return null
      const active = current ? tool : null
      const pageMarks = visibleMarks(histories[index] ?? emptyHistory)
      const annotation = annotations && (active || pageMarks.length) ? <PdfAnnotations
        key={active ?? 'view'} tool={active} marks={pageMarks} add={mark => recordStep(index, mark)} /> : null
      return <PdfPage pdf={pdf} page={index + 1} label={`${name}, страница ${index + 1}`} annotation={annotation} />
    }}
  </SlideDeck>
}

function PdfDeck({ title, item, annotations }: { title: string; item: SlideItem; annotations: boolean }) {
  const [frame, visible] = useNearViewport<HTMLDivElement>()
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<PdfState | null>(null)
  const source = slideSourceUrl(item.url)
  // Ответ относится и к попытке, и к файлу: после замены файла в блоке старый документ показывать нельзя.
  const key = `${attempt}:${source}`
  useEffect(() => {
    if (!visible) return
    const controller = new AbortController()
    let opened: PdfDocument | undefined
    const release = requestLoadSlot(() => {
      openPdf(retryUrl(source, attempt), controller.signal, (share) => setState({ key, status: 'loading', share }))
        .then(async (pdf) => {
          // Блок уже закрыт или запрошена новая попытка: открытый документ никому не достанется.
          if (controller.signal.aborted) { void pdf.destroy(); return }
          opened = pdf
          const size = await pdf.pageSize(1)
          if (!controller.signal.aborted) setState({ key, status: 'ready', pdf, aspect: size.width / size.height })
        })
        .catch(() => { if (!controller.signal.aborted) setState({ key, status: 'failed' }) })
        // К этому моменту release уже присвоен: openPdf асинхронный и раньше следующей микрозадачи не завершится.
        .finally(() => release())
    })
    return () => { controller.abort(); release(); void opened?.destroy() }
  }, [attempt, key, source, visible])

  const name = displayName(item, title)
  // Состояние прошлой попытки или прошлого файла к текущему не относится: до ответа показываем загрузку.
  const view: PdfState = state?.key === key ? state : { key, status: 'loading', share: null }
  return (
    <div ref={frame} data-slide-deck="" tabIndex={-1} className="outline-none">
      {view.status === 'ready'
        ? (
            <ReadyPdfDeck key={key} name={name} item={item} pdf={view.pdf} aspect={view.aspect} annotations={annotations} />
          )
        : (
            <div className="relative flex aspect-video max-h-[max(12rem,calc(100dvh-12rem))] min-h-48 flex-col items-center justify-center gap-3 rounded-xl border border-border bg-card p-6">
              {view.status === 'loading'
                ? <Waiting text={`Открываем «${name}»…`} detail={view.share === null ? null : `${Math.round(view.share * 100)}%`} />
                : <>
                    <Failure text={`Не удалось открыть «${name}». Файл можно скачать и посмотреть на устройстве.`} onRetry={() => setAttempt((value) => value + 1)} />
                    <DownloadLink item={item} text="Скачать PDF" />
                  </>}
            </div>
          )}
    </div>
  )
}

function FileCard({ item }: { item: SlideItem }) {
  return (
    <a
      href={slideSourceUrl(item.url)}
      download={item.fileName ?? true}
      className="group flex items-center gap-4 rounded-xl border border-border bg-card p-5 transition-colors hover:border-primary/50"
    >
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-info/10">
        <FileDown aria-hidden="true" className="h-5 w-5 text-info" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-medium text-foreground transition-colors group-hover:text-primary">{displayName(item, 'Файл')}</p>
        <p className="mt-1 text-xs text-muted-foreground">{item.fileName ? `${item.fileName} · скачать` : 'Скачать файл'}</p>
      </div>
    </a>
  )
}

export function SlidesBlock({ title, description, items, annotations = false }: Props) {
  const groups = groupItems(items)
  const decks = groups.filter((group) => group.kind === 'images').length
  return (
    <section aria-label={title} className="space-y-3">
      <div>
        <h3 className="font-semibold text-foreground">{title}</h3>
        {description && <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">{description}</p>}
      </div>
      {groups.length === 0 && <p className="text-sm text-muted-foreground">В этой презентации пока нет файлов.</p>}
      {groups.map((group) => group.kind === 'images'
        // Несколько листалок в одном блоке различаются по названию: иначе экранный диктор назовёт их одинаково.
        ? <ImageDeck key={group.key} label={decks > 1 ? `${title}, часть ${group.part}` : title} slides={group.slides} />
        : group.kind === 'pdf'
          ? <PdfDeck key={group.key} title={title} item={group.item} annotations={annotations} />
          : <FileCard key={group.key} item={group.item} />)}
    </section>
  )
}
