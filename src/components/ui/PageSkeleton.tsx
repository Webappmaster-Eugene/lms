type Layout = 'list' | 'dashboard' | 'catalog' | 'grid' | 'lesson' | 'task' | 'course' | 'roadmap'

export function PageSkeleton({ layout = 'list', label = 'Загружаем страницу…' }: { layout?: Layout; label?: string }) {
  const grid = layout === 'grid' || layout === 'catalog'
  const detail = layout === 'lesson' || layout === 'task'
  // Пока идёт потоковая загрузка, футер не должен занимать место текста или видео.
  // Вычитаем высоту шапки и вертикальные отступы main.
  const reserve = layout === 'dashboard' || layout === 'lesson' ? 'min-h-[calc(100dvh-7rem)] print:min-h-0' : ''
  const width = detail ? '' : layout === 'roadmap' ? 'max-w-[1400px]' : layout === 'course' ? 'max-w-4xl' : 'max-w-5xl'
  return (
    <div role="status" className={`mx-auto min-w-0 ${width} ${reserve}`}>
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className={`flex min-w-0 flex-col gap-6 motion-safe:animate-pulse ${detail ? 'lg:flex-row' : ''}`}>
        {detail && (
          <div className={`shrink-0 space-y-4 rounded-xl border border-border bg-card p-4 ${layout === 'task' ? 'lg:w-2/5' : 'lg:order-last lg:w-72'}`}>
            <div className="h-4 w-2/3 rounded bg-muted" />
            <div className="hidden space-y-5 lg:block">
              {[78, 92, 63, 88, 67, 75, 83].map(width => <div key={width} style={{ width: `${width}%` }} className="h-3 rounded bg-muted" />)}
            </div>
          </div>
        )}
        <div className={`mx-auto w-full min-w-0 flex-1 space-y-6 ${layout === 'lesson' ? 'max-w-5xl' : ''}`}>
          <div className="h-8 w-2/3 max-w-xs rounded-lg bg-foreground/10" />
          <div className="h-4 w-4/5 max-w-xl rounded bg-foreground/10" />
          {layout === 'dashboard' && <div className="h-32 rounded-xl bg-foreground/10" />}
          {layout === 'catalog' && <div className="h-12 rounded-lg border border-border bg-card" />}
          {detail ? (
            <div className="space-y-5 rounded-xl border border-border bg-card p-5">
              {[62, 92, 84, 74, 48, 80, 57].map(width => <div key={width} style={{ width: `${width}%` }} className="h-4 rounded bg-muted" />)}
            </div>
          ) : (
            <div className={grid ? `grid gap-4 sm:grid-cols-2 ${layout === 'catalog' ? 'lg:grid-cols-3' : ''}` : 'grid gap-3'}>
              {Array.from({ length: grid ? 6 : 4 }, (_, index) => (
                <div key={index} className="space-y-3 rounded-xl border border-border bg-card p-5">
                  <div className="h-5 w-3/5 rounded bg-muted" />
                  <div className="h-3 w-4/5 rounded bg-muted" />
                  {grid && <div className="mt-10 h-2 rounded-full bg-muted" />}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
