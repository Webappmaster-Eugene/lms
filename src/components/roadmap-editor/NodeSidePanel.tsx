'use client'

import { Skeleton } from '@/components/ui/Skeleton'
import { useCallback, useId } from 'react'

import { useAsyncData } from '@/hooks/use-async-data'
import { X, Trash2, Plus, GripVertical } from 'lucide-react'
import type { EditorNode, EditorNodeData } from './types'
import type { NodeColor, NodeStage } from '@/components/roadmap/stage-colors'
import { getEditorColors } from './editor-colors'

const ICON_OPTIONS = [
  { value: '', label: 'Без иконки' },
  { value: 'book-open', label: 'BookOpen' },
  { value: 'box', label: 'Box' },
  { value: 'circle-dot', label: 'CircleDot' },
  { value: 'cloud', label: 'Cloud' },
  { value: 'code2', label: 'Code2' },
  { value: 'cpu', label: 'Cpu' },
  { value: 'database', label: 'Database' },
  { value: 'file-code', label: 'FileCode' },
  { value: 'folder-tree', label: 'FolderTree' },
  { value: 'git-branch', label: 'GitBranch' },
  { value: 'globe', label: 'Globe' },
  { value: 'key-round', label: 'KeyRound' },
  { value: 'layers', label: 'Layers' },
  { value: 'layout', label: 'Layout' },
  { value: 'lock', label: 'Lock' },
  { value: 'monitor', label: 'Monitor' },
  { value: 'network', label: 'Network' },
  { value: 'palette', label: 'Palette' },
  { value: 'puzzle', label: 'Puzzle' },
  { value: 'rocket', label: 'Rocket' },
  { value: 'server', label: 'Server' },
  { value: 'settings', label: 'Settings' },
  { value: 'shield', label: 'Shield' },
  { value: 'smartphone', label: 'Smartphone' },
  { value: 'terminal', label: 'Terminal' },
  { value: 'test-tube', label: 'TestTube' },
  { value: 'workflow', label: 'Workflow' },
  { value: 'zap', label: 'Zap' },
] as const

const NODE_TYPE_OPTIONS: { value: EditorNodeData['nodeType']; label: string }[] = [
  { value: 'category', label: 'Категория' },
  { value: 'topic', label: 'Тема' },
  { value: 'subtopic', label: 'Подтема' },
]

const STAGE_OPTIONS: { value: NodeStage | ''; label: string }[] = [
  { value: '', label: 'Не указана' },
  { value: 'start', label: 'Start' },
  { value: 'base', label: 'Base (1 неделя)' },
  { value: 'stage1', label: 'Trainee (2-4 недели)' },
  { value: 'stage2', label: 'Junior (1 неделя)' },
  { value: 'practice', label: 'Middle (1-2 месяца)' },
  { value: 'advanced', label: 'Senior' },
  { value: 'growth', label: 'Growth' },
]

const COLOR_OPTIONS: { value: NodeColor | ''; label: string }[] = [
  { value: '', label: 'По стадии' },
  { value: 'yellow', label: 'Yellow (Base)' },
  { value: 'lime', label: 'Lime (Key)' },
  { value: 'white', label: 'White (Neutral)' },
  { value: 'gray', label: 'Gray (Additional)' },
  { value: 'pink', label: 'Pink (Start/End)' },
  { value: 'blue', label: 'Blue (Info)' },
  { value: 'red', label: 'Red (Critical)' },
]

const inputStyle: React.CSSProperties = {
  width: '100%', borderRadius: 6, border: '1px solid #3a3a5c', background: '#1a1a2e',
  padding: '6px 12px', fontSize: 13, color: '#e0e0e0', outline: 'none',
}
const selectStyle: React.CSSProperties = { ...inputStyle, appearance: 'auto' as React.CSSProperties['appearance'] }
const readonlyStyle: React.CSSProperties = { ...inputStyle, background: '#151528', color: '#666', fontFamily: 'monospace' }
const icoSm: React.CSSProperties = { width: 12, height: 12, flexShrink: 0 }

type Props = {
  node: EditorNode
  roadmapId: number
  onUpdate: (nodeId: string, data: Partial<EditorNodeData>) => void
  onDelete: () => void
  onClose: () => void
}

type CourseOption = { id: number; title: string; slug: string; isBootcamp?: boolean | null }
type ExtraOption = { id: number; title: string; isPublished?: boolean | null; roadmap?: number | null; isBootcamp?: boolean | null }
type ExtraOptions = { items: ExtraOption[]; failed: boolean }

const NO_OPTIONS: ExtraOptions = { items: [], failed: false }

/** Список для чекбоксов; сбой загрузки показывается в панели, а не выглядит пустым списком. */
function extraOptionsLoader(url: string, what: string) {
  return async (signal: AbortSignal): Promise<ExtraOptions> => {
    try {
      const res = await fetch(url, { credentials: 'include', signal })
      if (!res.ok) throw new Error(`${what}: HTTP ${res.status}`)
      const json = (await res.json()) as { docs?: ExtraOption[] }
      if (!Array.isArray(json.docs)) throw new Error(`${what}: ответ без списка`)
      return { items: json.docs, failed: false }
    } catch (error) {
      if (signal.aborted) throw error
      console.error(`[roadmap-editor] Не удалось загрузить ${what}`, error)
      return { items: [], failed: true }
    }
  }
}

const loadGuides = extraOptionsLoader('/api/guides?limit=500&sort=title&depth=0&select[title]=true&select[isPublished]=true', 'гайды')
const loadBootcamps = extraOptionsLoader('/api/courses?where[isBootcamp][equals]=true&limit=100&depth=0&select[title]=true&select[isPublished]=true', 'буткемпы')
const loadAllCourses = extraOptionsLoader('/api/courses?limit=1000&sort=title&depth=0&select[title]=true&select[isPublished]=true&select[roadmap]=true&select[isBootcamp]=true', 'курсы для темы')

export function NodeSidePanel({ node, roadmapId, onUpdate, onDelete, onClose }: Props) {
  const data = node.data as EditorNodeData
  const loadCourses = useCallback(
    async (signal: AbortSignal): Promise<CourseOption[]> => {
      const res = await fetch(
        `/api/courses?where[roadmap][equals]=${roadmapId}&limit=200&sort=order&depth=0`,
        { credentials: 'include', signal },
      )
      const json = (await res.json()) as { docs: CourseOption[] }
      return json.docs
    },
    [roadmapId],
  )

  const { data: courses, loading: coursesLoading } = useAsyncData<CourseOption[]>(loadCourses, [])
  const { data: guides, loading: guidesLoading } = useAsyncData<ExtraOptions>(loadGuides, NO_OPTIONS)
  const { data: bootcamps, loading: bootcampsLoading } = useAsyncData<ExtraOptions>(loadBootcamps, NO_OPTIONS)
  const { data: allCourses, loading: allCoursesLoading } = useAsyncData<ExtraOptions>(loadAllCourses, NO_OPTIONS)
  // Курсы своей карты тоже можно: тема показывает цельный курс, где лежат её уроки, вместо сборного.
  const sharedCourseOptions = { ...allCourses, items: allCourses.items.filter((course) => !course.isBootcamp && course.id !== data.courseId) }
  // Буткемп привязывается только своим списком; уже выбранный оставляем, чтобы его можно было снять.
  const courseOptions = courses.filter((course) => !course.isBootcamp || course.id === data.courseId)

  const update = useCallback(
    (partial: Partial<EditorNodeData>) => { onUpdate(node.id, partial) },
    [onUpdate, node.id],
  )

  const addBullet = useCallback(() => {
    update({ bullets: [...data.bullets, ''] })
  }, [update, data.bullets])

  const removeBullet = useCallback(
    (index: number) => { update({ bullets: data.bullets.filter((_, i) => i !== index) }) },
    [update, data.bullets],
  )

  const updateBullet = useCallback(
    (index: number, text: string) => {
      const b = [...data.bullets]
      b[index] = text
      update({ bullets: b })
    },
    [update, data.bullets],
  )

  const pc = getEditorColors(data.color, data.stage)

  return (
    <div
      style={{
        display: 'flex', flexDirection: 'column', width: 360, flexShrink: 0, height: '100%',
        borderLeft: '1px solid #3a3a5c', background: '#1e1e38', overflow: 'hidden',
        animation: 'slideInRight 0.2s ease-out',
      }}
    >
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #3a3a5c', padding: '12px 16px' }}>
        <h2 style={{ fontSize: 14, fontWeight: 600, color: '#e0e0e0', margin: 0 }}>Свойства узла</h2>
        <button type="button" onClick={onClose} aria-label="Закрыть свойства узла" style={{ background: 'none', border: 'none', color: '#888', cursor: 'pointer', padding: 4, borderRadius: 4 }}>
          <X style={{ width: 16, height: 16 }} />
        </button>
      </div>

      {/* Scrollable fields */}
      <div style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Preview */}
        <div style={{ borderRadius: 8, border: `2px solid ${pc.border}`, background: pc.bg, color: pc.text, padding: '8px 12px', textAlign: 'center', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
          {data.label || 'Preview'}
        </div>

        <Field label="Название">
          {(id) => <input id={id} type="text" value={data.label} onChange={(e) => update({ label: e.target.value })} style={inputStyle} placeholder="Название узла" />}
        </Field>

        <Field label="Node ID">
          {(id) => (
            <input
              id={id}
              type="text"
              value={data.nodeId}
              readOnly={data.payloadId != null}
              onChange={(e) => data.payloadId == null && update({ nodeId: e.target.value })}
              style={data.payloadId != null ? readonlyStyle : { ...inputStyle, fontFamily: 'monospace' }}
            />
          )}
        </Field>

        <Field label="Тип узла">
          {(id) => (
            <select
              id={id}
              value={data.nodeType}
              onChange={(e) => {
                const nodeType = e.target.value as EditorNodeData['nodeType']
                // Категория — заголовок этапа: состав темы на ней не показывается, снимаем его сразу.
                update(nodeType === 'category' ? { nodeType, guideIds: [], bootcampIds: [], sharedCourseIds: [] } : { nodeType })
              }}
              style={selectStyle}
            >
              {NODE_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          )}
        </Field>

        <Field label="Стадия">
          {(id) => (
            <select id={id} value={data.stage ?? ''} onChange={(e) => update({ stage: (e.target.value || null) as NodeStage | null })} style={selectStyle}>
              {STAGE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          )}
        </Field>

        <Field label="Цвет">
          {(id) => (
            <select id={id} value={data.color ?? ''} onChange={(e) => update({ color: (e.target.value || null) as NodeColor | null })} style={selectStyle}>
              {COLOR_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          )}
        </Field>

        <Field label="Иконка">
          {(id) => (
            <select id={id} value={data.icon ?? ''} onChange={(e) => update({ icon: e.target.value || null })} style={selectStyle}>
              {ICON_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          )}
        </Field>

        <Field label="Описание (tooltip)">
          {(id) => (
            <>
              <textarea
                id={id}
                value={data.description ?? ''}
                onChange={(e) => update({ description: e.target.value || null })}
                maxLength={300}
                rows={2}
                style={{ ...inputStyle, resize: 'none' }}
                placeholder="Краткое описание (max 300)"
              />
              <span style={{ fontSize: 10, color: '#666' }}>{(data.description ?? '').length}/300</span>
            </>
          )}
        </Field>

        <Field label="Порядок">
          {(id) => <input id={id} type="number" value={data.order} onChange={(e) => update({ order: Number(e.target.value) || 0 })} style={inputStyle} />}
        </Field>

        <Field label="Привязанный курс">
          {(id) => (
            <select
              id={id}
              value={data.courseId ?? ''}
              onChange={(e) => {
                const courseId = e.target.value ? Number(e.target.value) : null
                const course = courses.find((c) => c.id === courseId)
                update({ courseId, courseName: course?.title ?? null })
              }}
              disabled={coursesLoading}
              style={selectStyle}
            >
              <option value="">Не привязан</option>
              {courseOptions.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          )}
        </Field>

        {data.nodeType !== 'category' && (
          <>
            <ExtraChecklist
              label="Дополнительные курсы темы"
              hint="Цельные курсы этой или другой карты, где есть уроки по теме. Курс остаётся в своей теме, а здесь входит в тему, прогресс и завершение карты."
              unknownLabel="Курс"
              options={sharedCourseOptions}
              loading={allCoursesLoading}
              selected={data.sharedCourseIds}
              max={10}
              onChange={(sharedCourseIds) => update({ sharedCourseIds })}
            />
            <ExtraChecklist
              label="Буткемпы темы"
              hint="Видны в теме даже без доступа, с замком. В прогресс не входят."
              unknownLabel="Буткемп"
              options={bootcamps}
              loading={bootcampsLoading}
              selected={data.bootcampIds}
              max={3}
              onChange={(bootcampIds) => update({ bootcampIds })}
            />
            <ExtraChecklist
              label="Гайды темы"
              hint="Видны в теме даже без доступа, с замком. В прогресс не входят."
              unknownLabel="Гайд"
              options={guides}
              loading={guidesLoading}
              selected={data.guideIds}
              max={20}
              onChange={(guideIds) => update({ guideIds })}
            />
          </>
        )}

        <FieldGroup label="Позиция">
          <div style={{ display: 'flex', gap: 8 }}>
            <label style={{ flex: 1 }}>
              <span style={{ fontSize: 10, color: '#666' }}>X</span>
              <input type="text" value={Math.round(node.position.x)} readOnly style={readonlyStyle} />
            </label>
            <label style={{ flex: 1 }}>
              <span style={{ fontSize: 10, color: '#666' }}>Y</span>
              <input type="text" value={Math.round(node.position.y)} readOnly style={readonlyStyle} />
            </label>
          </div>
        </FieldGroup>

        <FieldGroup label={`Под-темы (${data.bullets.length})`}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {data.bullets.map((bullet, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <GripVertical style={{ ...icoSm, color: '#555' }} />
                <input
                  type="text"
                  value={bullet}
                  onChange={(e) => updateBullet(i, e.target.value)}
                  style={{ ...inputStyle, flex: 1, padding: '4px 8px', fontSize: 12 }}
                  placeholder={`Под-тема ${i + 1}`}
                  aria-label={`Под-тема ${i + 1}`}
                />
                <button
                  type="button"
                  onClick={() => removeBullet(i)}
                  aria-label={bullet.trim() ? `Удалить под-тему «${bullet.trim()}»` : `Удалить под-тему ${i + 1}`}
                  style={{ background: 'none', border: 'none', color: '#666', cursor: 'pointer', padding: 2 }}
                >
                  <X style={icoSm} />
                </button>
              </div>
            ))}
            {data.bullets.length < 20 && (
              <button
                type="button"
                onClick={addBullet}
                style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, color: '#818cf8', background: 'none', border: 'none', cursor: 'pointer', padding: '4px 0' }}
              >
                <Plus style={icoSm} />
                Добавить под-тему
              </button>
            )}
          </div>
        </FieldGroup>
      </div>

      {/* Delete */}
      <div style={{ borderTop: '1px solid #3a3a5c', padding: 16 }}>
        <button
          type="button"
          onClick={onDelete}
          style={{
            display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'center', gap: 8,
            borderRadius: 6, border: '1px solid #7f1d1d', background: '#1c0a0a', padding: '8px 12px',
            fontSize: 13, fontWeight: 500, color: '#fca5a5', cursor: 'pointer',
          }}
        >
          <Trash2 style={{ width: 16, height: 16 }} />
          Удалить узел
        </button>
      </div>
    </div>
  )
}

const fieldLabelStyle: React.CSSProperties = { display: 'block', marginBottom: 4, fontSize: 12, fontWeight: 500, color: '#888' }
const hintStyle: React.CSSProperties = { display: 'block', margin: '0 0 6px', fontSize: 11, color: '#777' }

/**
 * Чекбоксы гайдов или буткемпов темы. Порядок показа — порядок отметки. Выбранный id, которого нет
 * в загруженном списке (удалён или не влез), остаётся видимым, чтобы его можно было снять.
 */
function ExtraChecklist({ label, hint, unknownLabel, options, loading, selected, max, onChange }: {
  label: string
  hint: string
  unknownLabel: string
  options: ExtraOptions
  loading: boolean
  selected: number[]
  max: number
  onChange: (ids: number[]) => void
}) {
  const known = new Set(options.items.map((item) => item.id))
  const items = [...options.items, ...selected.filter((id) => !known.has(id)).map((id) => ({ id, title: `${unknownLabel} #${id}`, isPublished: true }))]
  const full = selected.length >= max
  return (
    <FieldGroup label={`${label} (${selected.length})`}>
      <span style={hintStyle}>{hint}</span>
      {loading ? (
        <Skeleton label="Загружаем список…" shape="text" />
      ) : options.failed ? (
        <span role="alert" style={{ ...hintStyle, color: '#fca5a5' }}>Список не загрузился. Привязки сохранятся как есть.</span>
      ) : items.length === 0 ? (
        <span style={hintStyle}>Пока нечего привязать</span>
      ) : null}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 180, overflowY: 'auto' }}>
        {items.map((item) => {
          const checked = selected.includes(item.id)
          return (
            <label key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#e0e0e0' }}>
              <input
                type="checkbox"
                checked={checked}
                disabled={!checked && full}
                onChange={() => onChange(checked ? selected.filter((id) => id !== item.id) : [...selected, item.id])}
              />
              <span>{item.title}{item.isPublished === false ? ' (черновик)' : ''}</span>
            </label>
          )
        })}
      </div>
      {full && <span style={hintStyle}>Не больше {max}</span>}
    </FieldGroup>
  )
}

function Field({ label, children }: { label: string; children: (id: string) => React.ReactNode }) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} style={fieldLabelStyle}>{label}</label>
      {children(id)}
    </div>
  )
}

// <label> подписывает только одно поле, а здесь под общей подписью несколько.
function FieldGroup({ label, children }: { label: string; children: React.ReactNode }) {
  const id = useId()
  return (
    <div role="group" aria-labelledby={id}>
      <span id={id} style={fieldLabelStyle}>{label}</span>
      {children}
    </div>
  )
}
