import { afterEach, expect, it, vi } from 'vitest'
import { checkDiskVideo } from '@/server/diagnostics/video'

const video = 'https://disk.yandex.com/d/test/movie.mp4'
const api = () => Response.json({ href: 'https://downloader.disk.yandex.ru/link' })
const bytes = (length = 4096) => new Response(new Uint8Array(length), {
  status: 206, headers: { 'Content-Range': 'bytes 0-4095/100000' },
})
afterEach(() => vi.unstubAllGlobals())

it('не отправляет произвольные адреса в сеть и проверяет каждый переход', async () => {
  const request = vi.fn().mockResolvedValueOnce(api()).mockResolvedValueOnce(Response.redirect('https://example.org/other'))
  vi.stubGlobal('fetch', request)
  expect(await checkDiskVideo('https://example.org/test')).toBe('invalid')
  expect(request).not.toHaveBeenCalled()
  expect(await checkDiskVideo(video)).not.toBe('ok')
  expect(request).toHaveBeenCalledTimes(2)
})

it('читает начало файла без передачи прав приложения хранилищу', async () => {
  const request = vi.fn().mockResolvedValueOnce(api()).mockResolvedValueOnce(bytes())
  vi.stubGlobal('fetch', request)
  expect(await checkDiskVideo(video)).toBe('ok')
  const options = request.mock.calls[1][1]
  expect(options.redirect).toBe('manual')
  const headers = new Headers(options.headers)
  expect(headers.get('range')).toBe('bytes=0-4095')
  expect(headers.has('authorization')).toBe(false)
})

it('не считает пустое тело, ответ без диапазона и отказ провайдера успешным видео', async () => {
  for (const [response, expected] of [[bytes(0), 'range'], [bytes(38), 'range'], [Response.json({}), 'range'],
    [new Response(null, { status: 429 }), 'limited'], [new Response(null, { status: 503 }), 'unavailable'],
    [new Response(null, { status: 404 }), 'missing']] as const) {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(api()).mockResolvedValueOnce(response))
    expect(await checkDiskVideo(video)).toBe(expected)
  }
})
