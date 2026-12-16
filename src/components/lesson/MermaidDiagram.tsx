'use client'

import { Skeleton } from '@/components/ui/Skeleton'
import { useEffect, useId, useState } from 'react'
import { useNearViewport } from '@/hooks/use-near-viewport'

import { BRAND_COLORS } from '@/lib/brand-mark'

import { CodeBlock } from './CodeBlock'
import { MarkdownImage } from './MarkdownImage'

type Mermaid = typeof import('mermaid').default

declare global {
  interface Window { mermaid?: Mermaid }
}

/** Готовая сборка mermaid со своего домена (scripts/copy-mermaid.mjs): через webpack она не влезала в память сборки. */
export const MERMAID_SCRIPT = '/mermaid/mermaid.min.js'

/** Цвета знака и светлой темы платформы вместо сиреневой темы mermaid по умолчанию. */
const MERMAID_THEME = {
  primaryColor: '#e1efe9',
  primaryBorderColor: BRAND_COLORS.green,
  primaryTextColor: BRAND_COLORS.ink,
  secondaryColor: '#fff6d1',
  secondaryBorderColor: '#c9a21a',
  tertiaryColor: '#f3f6f4',
  tertiaryBorderColor: '#cad6d2',
  lineColor: '#48605a',
  textColor: BRAND_COLORS.ink,
  clusterBkg: '#f3f6f4',
  clusterBorder: '#cad6d2',
  edgeLabelBackground: '#ffffff',
  noteBkgColor: '#fff6d1',
  noteBorderColor: '#c9a21a',
  noteTextColor: BRAND_COLORS.ink,
}

let loader: Promise<Mermaid> | undefined
// Рендер mermaid держит общее состояние: две схемы, нарисованные одновременно, мешают друг другу.
let queue: Promise<unknown> = Promise.resolve()

function mermaidScript(): Promise<Mermaid> {
  return new Promise((resolve, reject) => {
    if (window.mermaid) { resolve(window.mermaid); return }
    const script = document.createElement('script')
    script.src = MERMAID_SCRIPT
    script.async = true
    script.onload = () => (window.mermaid ? resolve(window.mermaid) : reject(new Error('mermaid не определился после загрузки')))
    script.onerror = () => {
      script.remove()
      reject(new Error(`Не удалось загрузить ${MERMAID_SCRIPT}`))
    }
    document.head.appendChild(script)
  })
}

function loadMermaid(): Promise<Mermaid> {
  loader ??= mermaidScript().then((mermaid) => {
    // Без HTML-подписей SVG рисуется и внутри <img>: просмотр схем показывает её картинкой.
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      // Схема лежит на белой подложке в обеих темах, поэтому цвета одни, светлые.
      theme: 'base',
      themeVariables: MERMAID_THEME,
      htmlLabels: false,
      flowchart: { htmlLabels: false },
    })
    return mermaid
  }).catch((error: unknown) => {
    loader = undefined
    throw error
  })
  return loader
}

function renderMermaid(id: string, code: string): Promise<string> {
  const job = queue.then(async () => {
    const mermaid = await loadMermaid()
    await mermaid.parse(code)
    const { svg } = await mermaid.render(id, code)
    return svg
  })
  queue = job.catch(() => undefined)
  return job
}

/**
 * mermaid задаёт SVG ширину 100% и max-width в стиле: внутри <img> такая ширина не
 * определяется, и схема сжимается до мелкого шрифта. Размеры из viewBox дают натуральную
 * величину, а не шире колонки её делает уже рамка просмотра.
 */
export function sizedSvg(svg: string): string {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
  const root = doc.documentElement
  if (root.nodeName !== 'svg' || doc.getElementsByTagName('parsererror').length) return svg
  const box = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
  if (box.length !== 4 || !box.every(Number.isFinite) || box[2] <= 0 || box[3] <= 0) return svg
  root.setAttribute('width', String(Math.ceil(box[2])))
  root.setAttribute('height', String(Math.ceil(box[3])))
  root.style.removeProperty('max-width')
  if (!root.getAttribute('style')?.trim()) root.removeAttribute('style')
  return new XMLSerializer().serializeToString(root)
}

function svgDataUri(svg: string): string {
  const bytes = new TextEncoder().encode(svg)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return `data:image/svg+xml;base64,${btoa(binary)}`
}

/** Подпись для просмотра схемы: accTitle из самой схемы, иначе общее слово. */
function mermaidTitle(code: string): string {
  return code.match(/^\s*accTitle\s*:\s*(.+)$/m)?.[1].trim() || 'Схема'
}

/**
 * Схема из блока ```mermaid. Рисуется в браузере, библиотека грузится только на страницах
 * со схемами. Если схема не разбирается, ученик видит её текст, а не пустое место.
 */
export function MermaidDiagram({ code }: { code: string }) {
  const [frame, near] = useNearViewport<HTMLDivElement>()
  const id = `mermaid-${useId().replace(/[^\w-]/g, '')}`
  // Результат помнит, для какого текста он получен: новая схема сразу показывается как загружающаяся.
  const [result, setResult] = useState<{ code: string; src: string | null } | null>(null)
  const state = result?.code === code ? result : null

  useEffect(() => {
    if (!near) return
    let cancelled = false
    renderMermaid(id, code).then(
      (svg) => { if (!cancelled) setResult({ code, src: svgDataUri(sizedSvg(svg)) }) },
      (error: unknown) => {
        console.warn('Не удалось нарисовать схему урока', error)
        if (!cancelled) setResult({ code, src: null })
      },
    )
    return () => { cancelled = true }
  }, [id, code, near])

  if (state?.src) return <MarkdownImage src={state.src} alt={mermaidTitle(code)} />
  if (state) {
    return (
      <div className="not-prose">
        <p className="text-sm text-muted-foreground">Схему не удалось нарисовать, ниже её текст.</p>
        <CodeBlock code={code} language="mermaid">
          <pre className="overflow-x-auto bg-secondary p-4 text-sm leading-relaxed text-foreground">{code}</pre>
        </CodeBlock>
      </div>
    )
  }
  return (
    <div ref={frame} className="not-prose my-6 rounded-xl border border-border bg-card py-4">
      <Skeleton label="Рисуем схему…" shape="diagram" />
    </div>
  )
}
