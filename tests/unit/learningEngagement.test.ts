import { describe, expect, it } from 'vitest'
import { playbackInterval, videoCoverage } from '@/lib/learning-engagement'

describe('телеметрия видео', () => {
  it('учитывает скорость 2×, игнорирует перемотку, паузу в сигналах и обратный скачок', () => {
    const start = { seconds: 100, time: 1000, rate: 2 }
    expect(playbackInterval(start, { ...start, seconds: 102, time: 2000 })).toEqual([100, 102])
    expect(playbackInterval(start, { ...start, seconds: 700, time: 2000 })).toBeNull()
    expect(playbackInterval(start, { ...start, seconds: 80, time: 2000 })).toBeNull()
    expect(playbackInterval(start, { ...start, seconds: 102, time: 8000 })).toBeNull()
  })

  it('объединяет наложение нескольких просмотров и сохраняет пропущенные части', () => {
    expect(videoCoverage([[50,55],[5,10],[2,5],[1,2],[9,17],[16,18]])).toEqual([[1,18],[50,55]])
  })
})
