'use client'

import { useEffect, type RefObject } from 'react'
import { contentKey } from '@/lib/content-management/keys'
import { useLessonLearning } from '@/components/lesson/LessonLearningProvider'
import { playbackInterval, type VideoInterval, type VideoSample } from '@/lib/learning-engagement'

type Batch = { key: string; duration: number; intervals: VideoInterval[]; at: number }

export function useVideoEngagement(ref: RefObject<HTMLVideoElement | null>, videoId: string, expectedDuration?: number | null) {
  const learning = useLessonLearning()
  const lessonId = learning?.lessonId
  const userId = learning?.userId
  useEffect(() => {
    const video = ref.current
    if (!video || !lessonId || !userId || !/:[0-9a-f]+$/.test(videoId)) return
    let previous: VideoSample | null = null
    let ranges: VideoInterval[] = []
    let batchStarted = 0
    const pending = new Map<string, Batch>()
    const sending = new Set<string>()
    const flush = (keepalive = false) => {
      const duration = Number.isFinite(video.duration) ? video.duration : expectedDuration
      if (ranges.length && duration && duration > 0) {
        const intervals = ranges.flatMap(([start, end]): VideoInterval[] => start < duration ? [[start, Math.min(end, duration)]] : [])
        if (intervals.length) {
          const key = contentKey()
          pending.set(key, { key, duration, intervals, at: batchStarted })
        }
      }
      ranges = []
      if (pending.size > 24) {
        const oldest = pending.keys().next().value
        if (oldest) pending.delete(oldest)
      }
      for (const [key, batch] of pending) {
        if (sending.has(key)) continue
        sending.add(key)
        void fetch('/api/activity', {
          method: 'POST', credentials: 'same-origin', keepalive, headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ expectedUserId: userId, video: { ...batch, videoId, lessonId } }),
          signal: AbortSignal.timeout(10_000),
        }).then(response => { if (response.ok || (response.status >= 400 && response.status < 500 && response.status !== 429)) pending.delete(key) })
          .catch(() => { /* Repeat with the same key on the next flush. */ })
          .finally(() => sending.delete(key))
      }
    }
    const reset = () => { previous = null }
    const sample = () => {
      if (video.paused || video.seeking || video.ended) { reset(); return }
      const current = { seconds: video.currentTime, time: performance.now(), rate: video.playbackRate }
      const interval = previous && playbackInterval(previous, current)
      previous = current
      if (!interval) return
      if (!ranges.length) batchStarted = Date.now()
      const last = ranges.at(-1)
      if (last && last[1] === interval[0]) last[1] = interval[1]
      else ranges.push(interval)
      if (ranges.length >= 20) flush()
    }
    const stop = () => { reset(); flush(true) }
    const resets = ['seeking', 'seeked', 'ratechange', 'waiting', 'emptied', 'playing']
    for (const event of resets) video.addEventListener(event, reset)
    video.addEventListener('timeupdate', sample)
    video.addEventListener('pause', stop)
    video.addEventListener('ended', stop)
    const retry = () => flush()
    window.addEventListener('online', retry)
    window.addEventListener('pagehide', stop)
    const timer = window.setInterval(flush, 15_000)
    return () => {
      for (const event of resets) video.removeEventListener(event, reset)
      video.removeEventListener('timeupdate', sample)
      video.removeEventListener('pause', stop)
      video.removeEventListener('ended', stop)
      window.removeEventListener('online', retry)
      window.removeEventListener('pagehide', stop)
      window.clearInterval(timer)
      stop()
    }
  }, [ref, videoId, expectedDuration, lessonId, userId])
}
