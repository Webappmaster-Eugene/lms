import { useRef } from 'react'
import { act, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useVideoEngagement } from '@/hooks/use-video-engagement'

vi.mock('@/components/lesson/LessonLearningProvider', () => ({
  useLessonLearning: () => ({ lessonId: 20, userId: 11 }),
}))

function Player() {
  const ref = useRef<HTMLVideoElement>(null)
  useVideoEngagement(ref, 'recording:84ef')
  return <video ref={ref} />
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('сбор участков воспроизведения', () => {
  it('при уходе из урока отправляет просмотр и в браузере без randomUUID', () => {
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetch)
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) })
    let now = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const { container, unmount } = render(<Player />)
    const video = container.querySelector('video')
    if (!video) throw new Error('Видеоплеер не создан')
    Object.defineProperties(video, { paused: { value: false }, duration: { value: 100 } })
    video.dispatchEvent(new Event('timeupdate'))
    now += 1000
    video.currentTime = 1
    video.dispatchEvent(new Event('timeupdate'))
    unmount()

    expect(fetch).toHaveBeenCalledTimes(1)
    const data = JSON.parse(String(fetch.mock.calls[0][1].body))
    expect(data.video.key).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/)
    expect(data.video.intervals).toEqual([[0, 1]])
  })

  it('сохраняет просмотр на удвоенной скорости, исключает перемотку и повторяет пакет с тем же ключом', async () => {
    const fetch = vi.fn().mockRejectedValueOnce(new Error('Временно нет сети')).mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetch)
    let now = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const { container } = render(<Player />)
    const video = container.querySelector('video')
    if (!video) throw new Error('Видеоплеер не создан')
    Object.defineProperties(video, { paused: { value: false }, duration: { value: 100 }, playbackRate: { value: 2 } })
    const at = (seconds: number) => {
      video.currentTime = seconds
      video.dispatchEvent(new Event('timeupdate'))
      now += 1000
    }
    act(() => {
      at(0)
      at(2)
      video.dispatchEvent(new Event('seeking'))
      at(50)
      at(52)
      video.dispatchEvent(new Event('pause'))
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    const first = JSON.parse(String(fetch.mock.calls[0][1].body))
    expect(first).toMatchObject({ expectedUserId: 11, video: { lessonId: 20, videoId: 'recording:84ef', intervals: [[0, 2], [50, 52]] } })
    await waitFor(() => {
      window.dispatchEvent(new Event('online'))
      expect(fetch).toHaveBeenCalledTimes(2)
    })
    expect(JSON.parse(String(fetch.mock.calls[1][1].body))).toEqual(first)
  })
})
