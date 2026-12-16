import type { ReactNode } from 'react'
import { renderToReadableStream } from 'react-dom/server.node'

/** Проверяем итоговый HTML со всеми частями асинхронной страницы. */
export async function renderServerPage(page: ReactNode) {
  const errors: unknown[] = []
  const stream = await renderToReadableStream(page, { onError: (error) => { errors.push(error) } })
  await stream.allReady
  if (errors.length) throw errors[0]
  return new Response(stream).text()
}
