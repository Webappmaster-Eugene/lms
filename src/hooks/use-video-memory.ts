'use client'

import { learningStorageKey, readLocalLearningPosition, saveLocalLearningPosition, useLessonLearning } from '@/components/lesson/LessonLearningProvider'
import { VIDEO_THRESHOLD_EVENT, videoCompletion } from '@/lib/video-completion'
import { useVideoEngagement } from '@/hooks/use-video-engagement'
import { newerPosition, type VideoPosition } from '@/lib/learning-state'

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { useSearchParams } from 'next/navigation'
import { sharedPlaybackRate, sharedVideoId } from '@/lib/shared-url'

import {
  clearPosition,
  readPosition,
  readRate,
  resumeTarget,
  savePosition,
  parseTimeParam,
  saveRate,
  VIDEO_ENDED_EVENT,
  VIDEO_SEEK_EVENT,
} from '@/lib/video-memory'

/** Основное видео урока — первое на странице: к нему относятся метки из заметок. */
const isPrimary = (video: HTMLVideoElement) => document.querySelector('video') === video

/** Как часто записывать позицию во время просмотра. */
const SAVE_EVERY_SECONDS = 5

type Options = {
  /** Длительность из урока — у потока MPEG-TS браузер её не знает. */
  duration?: number | null
  /**
   * Можно ли уже прыгнуть в эту секунду. Нативный плеер докачает нужный кусок
   * сам, а поток MPEG-TS перематывается только по загруженной части.
   */
  canSeek?: (video: HTMLVideoElement, seconds: number) => boolean
}

// У MP4 с HE-AAC до декодирования первого кадра браузер может дважды
// уточнять частоту звука. Перемотка между этими событиями срывает декодирование.
const nativeCanSeek = (video: HTMLVideoElement) => video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA

/**
 * Продолжение с места остановки и запомненная скорость.
 * `key` — исходный адрес ролика: адрес прокси у одного видео бывает разным.
 */
export function useVideoMemory(videoRef: RefObject<HTMLVideoElement | null>, key: string, options: Options = {}) {
  const { duration = null, canSeek = nativeCanSeek } = options
  useVideoEngagement(videoRef, key, duration)
  const search = useSearchParams().toString()
  const learning = useLessonLearning()
  const userId = learning?.userId
  const lessonId = learning?.lessonId
  const syncReady = learning?.ready ?? true
  const syncPositions = learning?.positions
  const syncSave = learning?.save
  const storageKey = userId && lessonId ? learningStorageKey(userId, lessonId, key) : null
  const interactedRef = useRef(false)
  const restoringRef = useRef(false)
  const observedRef = useRef<VideoPosition | undefined>(undefined)
  const networkSavedAt = useRef(0)
  const saveObservedRef = useRef<(seconds: number, ended?: boolean, keepalive?: boolean) => void>(() => undefined)
  const [waitingFrom, setWaitingFrom] = useState<number | null>(null)
  const [resumedFrom, setResumedFrom] = useState<number | null>(null)
  const [rate, setRateState] = useState(1)
  const pendingRef = useRef<number | null>(null)
  /** Последняя позиция, заданная не воспроизведением: восстановленная или выбранная на шкале. */
  const positionRef = useRef(0)
  /** Элемент перезагружен и ждёт метаданных: цель в pendingRef пересчитывать нельзя. */
  const reloadingRef = useRef(false)
  const linkRequestRef = useRef<{ token: string; applied: boolean } | null>(null)
  const restoredRef = useRef(false)
  // «Продолжили с …» — только про возврат к месту остановки, не про переход по метке заметки.
  const announceRef = useRef(true)
  const lastSavedRef = useRef(0)
  const rateRef = useRef(1)

  useEffect(() => {
    const video = videoRef.current
    if (!video) return

    const href = window.location.href
    const params = new URLSearchParams(search)
    const selectedVideo = params.get('video')
    const targetsThisVideo = selectedVideo ? selectedVideo === key : isPrimary(video)
    const linkedTime = targetsThisVideo ? parseTimeParam(params.get('t')) : null
    const token = `${new URL(href).pathname}:${key}:${linkedTime}`
    if (linkedTime !== null && linkRequestRef.current?.token !== token) {
      linkRequestRef.current = { token, applied: false }
      announceRef.current = false
    }
    const fromLink = linkedTime !== null && !linkRequestRef.current?.applied ? linkedTime : null
    const saved = storageKey ? newerPosition(syncPositions?.[key], readLocalLearningPosition(storageKey)) : undefined
    if (!reloadingRef.current) pendingRef.current = linkedTime !== null ? fromLink : (interactedRef.current || restoredRef.current ? null : storageKey ? (saved && !saved.ended && saved.seconds > 0 ? saved.seconds : null) : resumeTarget(readPosition(key), duration))
    if (saved && !observedRef.current) observedRef.current = saved
    let alive = true
    const persistObserved = (seconds: number, ended = false, keepalive = false) => {
      if (!storageKey || !syncSave) { if (!ended) savePosition(key, seconds); return }
      const previous = observedRef.current
      // A late pause/pagehide from an idle tab keeps the timestamp of the real change.
      const position = previous && previous.seconds === Math.floor(seconds) && previous.ended === ended
        ? previous : { seconds: Math.floor(seconds), at: Date.now(), ended }
      observedRef.current = position
      saveLocalLearningPosition(storageKey, position)
      syncSave(key, position, keepalive)
      networkSavedAt.current = Date.now()
    }
    saveObservedRef.current = persistObserved
    if (syncReady && storageKey && saved && (!syncPositions?.[key] || saved.at > syncPositions[key].at)) {
      syncSave?.(key, saved)
    }
    const initialRate = (targetsThisVideo ? sharedPlaybackRate(params.get('rate')) : null) ?? readRate()
    rateRef.current = initialRate
    setRateState(initialRate)
    video.playbackRate = initialRate
    // Загрузка src и подключение MediaSource возвращают скорость к defaultPlaybackRate.
    video.defaultPlaybackRate = initialRate

    const tryResume = () => {
      const requested = pendingRef.current
      if (!syncReady || requested === null) return
      const length = duration ?? (Number.isFinite(video.duration) ? video.duration : null)
      const target = length && length > 0 ? Math.min(requested, Math.max(0, length - 0.001)) : requested
      if (!canSeek(video, target)) { setWaitingFrom(target); return }
      setWaitingFrom(null)
      pendingRef.current = null
      reloadingRef.current = false
      restoringRef.current = true
      restoredRef.current = true
      positionRef.current = target
      video.currentTime = target
      if (fromLink !== null && linkRequestRef.current) linkRequestRef.current.applied = true
      if (announceRef.current) setResumedFrom(target)
    }

    const completion = storageKey ? videoCompletion(video, storageKey, duration) : null
    let notified = false
    const onTime = () => {
      if (pendingRef.current !== null) return
      if (!storageKey) interactedRef.current = true
      if (!interactedRef.current) return
      if (!notified && !video.seeking && completion?.reached()) {
        notified = true
        window.dispatchEvent(new CustomEvent(VIDEO_THRESHOLD_EVENT, { detail: { lessonId } }))
      }
      const t = video.currentTime
      if (storageKey && (!observedRef.current || observedRef.current.seconds !== Math.floor(t))) {
        observedRef.current = { seconds: Math.floor(t), at: Date.now(), ended: false }
      }
      if (Math.abs(t - lastSavedRef.current) < SAVE_EVERY_SECONDS) return
      lastSavedRef.current = t
      if (storageKey && Date.now() - networkSavedAt.current < 10_000) {
        if (observedRef.current) saveLocalLearningPosition(storageKey, observedRef.current)
      } else persistObserved(t)
    }
    const onPause = () => {
      completion?.remember()
      if (pendingRef.current === null && interactedRef.current) persistObserved(video.currentTime)
    }
    let finished = false
    const onEnded = () => {
      finished = true
      persistObserved(video.currentTime, true)
      clearPosition(key)
      if (!completion || completion.reached() || !Number.isFinite(duration ?? video.duration)) {
        window.dispatchEvent(new CustomEvent(VIDEO_ENDED_EVENT, { detail: { lessonId } }))
      }
      completion?.remember()
    }
    const onPlay = () => {
      interactedRef.current = true
      finished = false
      if (!syncReady) pendingRef.current = null
    }
    const onSeeked = () => {
      if (restoringRef.current) { restoringRef.current = false; return }
      interactedRef.current = true
      positionRef.current = video.currentTime
      if (pendingRef.current === null) persistObserved(video.currentTime)
    }
    const onPageHide = () => {
      completion?.remember()
      if (!finished && interactedRef.current && pendingRef.current === null) persistObserved(video.currentTime, false, true)
    }
    // Прерванная подготовка (lesson-video-warmup) обнуляет позицию: вернём её с новыми метаданными.
    // Пока цель ждёт в pendingRef, ни пауза, ни уход со страницы не запишут ноль.
    const onEmptied = () => {
      if (positionRef.current <= 0) return
      pendingRef.current = positionRef.current
      reloadingRef.current = true
    }
    const onOnline = () => {
      if (alive && storageKey) {
        const local = readLocalLearningPosition(storageKey)
        if (local) syncSave?.(key, local)
      }
    }
    // Новый источник сбрасывает скорость на 1 — возвращаем выбранную.
    const onMetadata = () => {
      video.playbackRate = rateRef.current
      tryResume()
    }
    // Скорость, поменянная во встроенном меню браузера, тоже запоминается.
    const onRate = () => {
      if (video.playbackRate === rateRef.current) return
      rateRef.current = video.playbackRate
      setRateState(video.playbackRate)
      saveRate(video.playbackRate)
      video.defaultPlaybackRate = video.playbackRate
      const url = new URL(window.location.href)
      const id = sharedVideoId(key)
      const nextRate = sharedPlaybackRate(String(video.playbackRate))
      if (nextRate !== null) {
        if (id) url.searchParams.set('video', id)
        else if (!isPrimary(video)) return
        url.searchParams.set('rate', String(nextRate))
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
      }
    }

    const onSeek = (event: Event) => {
      const seconds = (event as CustomEvent<{ seconds?: number }>).detail?.seconds
      if (typeof seconds !== 'number' || !isPrimary(video)) return
      announceRef.current = false
      pendingRef.current = seconds
      setResumedFrom(null)
      tryResume()
      // Метка может вести в часть, которую не качают: очередь подготовки занята другим видео.
      if (pendingRef.current !== null && video.preload === 'none') video.preload = 'metadata'
      video.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
    }

    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('online', onOnline)
    video.addEventListener('seeked', onSeeked)
    video.addEventListener('emptied', onEmptied)
    window.addEventListener(VIDEO_SEEK_EVENT, onSeek)
    video.addEventListener('loadedmetadata', onMetadata)
    video.addEventListener('loadeddata', tryResume)
    video.addEventListener('progress', tryResume)
    video.addEventListener('canplay', tryResume)
    video.addEventListener('timeupdate', onTime)
    video.addEventListener('pause', onPause)
    video.addEventListener('ended', onEnded)
    video.addEventListener('play', onPlay)
    video.addEventListener('ratechange', onRate)
    tryResume()

    return () => {
      // Переход на другой урок посреди просмотра — паузы не будет, фиксируем здесь.
      alive = false
      if (!finished) onPageHide()
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('online', onOnline)
      video.removeEventListener('seeked', onSeeked)
      video.removeEventListener('emptied', onEmptied)
      window.removeEventListener(VIDEO_SEEK_EVENT, onSeek)
      video.removeEventListener('loadedmetadata', onMetadata)
      video.removeEventListener('loadeddata', tryResume)
      video.removeEventListener('progress', tryResume)
      video.removeEventListener('canplay', tryResume)
      video.removeEventListener('timeupdate', onTime)
      video.removeEventListener('pause', onPause)
      video.removeEventListener('ended', onEnded)
      video.removeEventListener('play', onPlay)
      video.removeEventListener('ratechange', onRate)
    }
  }, [videoRef, key, duration, canSeek, lessonId, storageKey, syncReady, syncPositions, syncSave, search])

  const setRate = useCallback(
    (next: number) => {
      rateRef.current = next
      setRateState(next)
      saveRate(next)
      if (videoRef.current) {
        videoRef.current.playbackRate = next
        videoRef.current.defaultPlaybackRate = next
      }
      if (sharedPlaybackRate(String(next)) !== null) {
        const url = new URL(window.location.href)
        const id = sharedVideoId(key)
        if (id) url.searchParams.set('video', id)
        else if (!videoRef.current || !isPrimary(videoRef.current)) return
        url.searchParams.set('rate', String(next))
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
      }
    },
    [videoRef, key],
  )

  const restart = useCallback(() => {
    pendingRef.current = null
    reloadingRef.current = false
    positionRef.current = 0
    if (linkRequestRef.current) linkRequestRef.current.applied = true
    setWaitingFrom(null)
    clearPosition(key)
    setResumedFrom(null)
    lastSavedRef.current = 0
    interactedRef.current = true
    if (videoRef.current) videoRef.current.currentTime = 0
    if (storageKey) saveObservedRef.current(0)
  }, [videoRef, key, storageKey])

  return { resumedFrom, waitingFrom, restart, rate, setRate }
}
