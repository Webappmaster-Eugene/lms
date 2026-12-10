import { sql } from '@payloadcms/db-postgres'
import type { PayloadRequest } from 'payload'
import { transactionDb } from '@/payload/hooks/learningAccessLock'

export type LearningEntry = {
  key: string
  kind: string
  at: string
  course?: number | null
  lesson?: number | null
  target?: number | null
  path?: string
  details?: Record<string, unknown>
}

export async function archiveLearningEntry(req: PayloadRequest, user: number, entry: LearningEntry) {
  const db = await transactionDb(req)
  await db.execute(sql`
    insert into learning_history_entries (user_id, key, kind, at, course_id, lesson_id, target_id, path, details)
    values (${user}, ${entry.key}, ${entry.kind}, ${entry.at}, ${entry.course ?? null},
      ${entry.lesson ?? null}, ${entry.target ?? null}, ${entry.path ?? null}, ${JSON.stringify(entry.details ?? null)}::jsonb)
    on conflict (key) do nothing
  `)
}
