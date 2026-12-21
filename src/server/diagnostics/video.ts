import 'server-only'
import { randomUUID } from 'node:crypto'
import { sql } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'
import { fetchPublicDownloadHref, YandexDiskError } from '@/lib/yandex-disk'
import { parsePublicResourceUrl } from '@/lib/yandex-disk-url'
import { safeLearningUpstream } from '@/server/learning-upstream'

type Sql = ReturnType<typeof sql>
export async function query<T>(payload: Payload, statement: Sql): Promise<T[]> {
  const db = (payload.db as unknown as { drizzle: { execute: (s: Sql) => Promise<{ rows: T[] }> } }).drizzle
  return (await db.execute(statement)).rows
}

// При замене ссылки меняется идентификатор. В журнал не попадают URL Диска и данные учеников.
export const videos = sql`
  select l.id as lesson, l.title, l.slug, v.video_url as url,
    md5(v.video_url) as source, l.description ilike '%временно недоступ%' as priority,
    v.video_url ~* '^https?://(disk[.](360[.])?yandex[.](ru|com|kz|by)|yadi[.]sk)/' as disk
  from lessons_blocks_video v
  join lessons l on l.id=v._parent_id and l.is_published
  join courses c on c.id=l.course_id and c.is_published
  join roadmaps r on r.id=c.roadmap_id and r.is_published
  left join sections s on s.id=l.section_id
  where l.section_id is null or (s.is_published and s.course_id=c.id)
`

export type ProbeResult = 'ok' | 'missing' | 'timeout' | 'range' | 'unavailable' | 'limited' | 'invalid'

async function readStart(href: string, signal: AbortSignal): Promise<ProbeResult> {
  let target = safeLearningUpstream(href)
  for (let hop = 0; hop <= 3; hop++) {
    const response = await fetch(target, {
      signal, redirect: 'manual', cache: 'no-store', headers: { Range: 'bytes=0-4095', 'Accept-Encoding': 'identity' },
    })
    try {
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const next = response.headers.get('location')
        if (!next) return 'invalid'
        target = safeLearningUpstream(new URL(next, target).href)
        continue
      }
      if (response.status === 404) return 'missing'
      if (response.status === 429) return 'limited'
      if (response.status >= 400) return 'unavailable'
      const range = /^bytes 0-4095\/(\d+)$/.exec(response.headers.get('content-range') ?? '')
      if (response.status !== 206 || !range || Number(range[1]) < 4096 || !response.body) return 'range'
      const reader = response.body.getReader()
      try {
        let bytes = 0
        while (bytes < 4096) {
          const chunk = await reader.read()
          if (chunk.done) return 'range'
          bytes += chunk.value.byteLength
        }
        return bytes === 4096 ? 'ok' : 'range'
      } finally { reader.releaseLock() }
    } finally { await response.body?.cancel().catch(() => undefined) }
  }
  return 'invalid'
}

export async function checkDiskVideo(url: string): Promise<ProbeResult> {
  const ref = parsePublicResourceUrl(url)
  if (!ref) return 'invalid'
  const signal = AbortSignal.timeout(12_000)
  try {
    const href = await fetchPublicDownloadHref(ref, { signal, token: process.env.YANDEX_DISK_TOKEN || undefined })
    return await readStart(href, signal)
  } catch (error) {
    if (signal.aborted) return 'timeout'
    if (error instanceof YandexDiskError && error.statusCode === 404) return 'missing'
    if (error instanceof YandexDiskError && error.statusCode === 429) return 'limited'
    return 'unavailable'
  }
}

// Одна короткая аренда на источник. Не держим транзакцию во время сетевых запросов.
export async function checkNextVideos(payload: Payload, probe = checkDiskVideo) {
  const claim = randomUUID()
  const batch = await query<{ source: string; url: string }>(payload, sql`
    with candidates as (
      select v.source, v.url, bool_or(v.priority) as priority, max(c.failures) as failures, max(c.due_at) as due
      from (${videos}) v left join video_checks c on c.source=v.source
      where v.disk and (c.due_at is null or c.due_at <= now())
      group by v.source,v.url
      order by priority desc nulls last, (max(c.failures)>0) desc nulls last, due nulls first, v.source
      limit 3
    ), claimed as (
      insert into video_checks (source, claim, due_at)
        select source, ${claim}, now() + interval '2 minutes' from candidates
        on conflict (source) do update set claim=excluded.claim, due_at=excluded.due_at
          where video_checks.due_at <= now()
        returning source
    ) select source,url from candidates join claimed using (source)
  `)
  await Promise.all(batch.map(async ({ source, url }) => {
    const result = await probe(url)
    await query(payload, sql`
      update video_checks set checked_at=now(), updated_at=now(), claim=null, result=${result},
        failures=case when ${result}='ok' then 0 else failures+1 end,
        due_at=now() + case when ${result}='ok' then interval '48 hours'
          when failures=0 then interval '15 minutes' else interval '4 hours' end
      where source=${source} and claim=${claim}
    `)
  }))
  return batch.length
}
