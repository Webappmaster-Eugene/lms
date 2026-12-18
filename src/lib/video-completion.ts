import { videoCoverage, type VideoInterval } from '@/lib/learning-engagement'

export const VIDEO_THRESHOLD_EVENT = 'lms:video-threshold'

function savedIntervals(key: string): VideoInterval[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (!Array.isArray(value)) return []
    return value.filter((pair): pair is VideoInterval => Array.isArray(pair) && pair.length === 2 &&
      pair.every(Number.isFinite) && pair[0] >= 0 && pair[1] > pair[0])
  } catch {
    // В приватном режиме учитываем только воспроизведение открытой страницы.
    return []
  }
}

/** Подсказка локальна. Перемотка, повторы и восстановленная позиция не прибавляют просмотренных секунд. */
export function videoCompletion(video: HTMLVideoElement, storageKey: string, duration?: number | null) {
  const key = storageKey + ':played'
  let covered = savedIntervals(key)
  let prompted = false
  let dirty = false

  const remember = () => {
    if (!dirty) return
    try {
      localStorage.setItem(key, JSON.stringify(covered.slice(0, 100)))
    } catch (error) {
      console.warn('Не удалось сохранить просмотренные фрагменты', error)
    }
    dirty = false
  }
  const reached = () => {
    if (prompted) return true
    const length = duration ?? video.duration
    const played = video.played
    if (!Number.isFinite(length) || length <= 0 || !played.length) return false
    const ranges: VideoInterval[] = []
    for (let i = 0; i < played.length; i++) ranges.push([played.start(i), played.end(i)])
    covered = videoCoverage([...covered, ...ranges])
    dirty = true
    const seconds = covered.reduce((sum, [from, to]) => sum + Math.max(0, Math.min(to, length) - from), 0)
    if (seconds < length * 0.9) return false
    prompted = true
    remember()
    return true
  }
  return { reached, remember }
}
