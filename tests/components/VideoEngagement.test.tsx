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
