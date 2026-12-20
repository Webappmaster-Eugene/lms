import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'
import type { Report } from '@/lib/reports/model'

const lifetime = 60 * 60 * 1000

// Подписываем ровно тот JSON, который видит администратор. На сервере не храним копии отчётов.
export function signReport(admin: number, json: string) {
  const secret = process.env.PAYLOAD_SECRET
  if (!secret) throw new Error('Не настроена подпись отчёта')
  return createHmac('sha256', secret).update(`lms-admin-report-v1:${admin}:`).update(json).digest('hex')
}

export function readSnapshot(admin: number, signature: string | null, input: unknown, now = Date.now()): Report | null {
  if (typeof input !== 'object' || !input || !signature || !/^[a-f0-9]{64}$/.test(signature)) return null
  const json = JSON.stringify(input)
  if (!timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(signReport(admin, json), 'hex'))) return null
  // Принимаем только объект, который этот сервер ранее выдал тому же администратору.
  const report = input as Report
  const age = now - Date.parse(report.generatedAt)
  return age >= 0 && age < lifetime ? report : null
}
