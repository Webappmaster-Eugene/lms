import { getPayload } from '@/lib/payload'
import { moscowDay } from '@/lib/learning-analytics'
import { isSection, preset, rangeError, sectionKeys } from '@/lib/reports/model'
import { logger } from '@/lib/telemetry'
import { getAuthoritativeLearningPolicy } from '@/server/learning-access-policy'
import { buildReport } from '@/server/reports/data'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const privateHeaders = {
  'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization',
  'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow',
}
const error = (message: string, status: number) => Response.json({ error: message }, { status, headers: privateHeaders })

export async function GET(request: Request) {
  try {
    const payload = await getPayload()
    const headers = new Headers(request.headers)
    const authorization = headers.get('authorization')
    if (authorization !== null) {
      if (!/^(JWT|Bearer) \S+$/.test(authorization)) return error('Войдите в аккаунт', 401)
      headers.delete('cookie')
    }
    const { user } = await payload.auth({ headers })
    if (!user) return error('Войдите в аккаунт', 401)
    const policy = await getAuthoritativeLearningPolicy(payload, user.id)
    if (policy.role !== 'admin') return error('Отчёты доступны только администратору', 403)
    const params = new URL(request.url).searchParams
    const format = params.get('format') ?? 'json'
    const section = params.get('section') ?? 'all'
    const today = moscowDay()
    const range = params.has('from') || params.has('to')
      ? { from: params.get('from') ?? '', to: params.get('to') ?? '' }
      : preset('Месяц', today)
    const message = rangeError(range, today)
    if (message) return error(message, 400)
    if (!['json', 'xlsx', 'pdf'].includes(format)) return error('Неизвестный формат отчёта', 400)
    if (section !== 'all' && !isSection(section)) return error('Неизвестный раздел', 400)
    const mask = params.get('mask') ?? '0'
    if (mask !== '0' && mask !== '1') return error('Неверный режим отображения имён', 400)
    const report = await buildReport(payload, range, mask === '1')
    if (format === 'json') return Response.json(report, { headers: privateHeaders })
    const selected = section === 'all' ? sectionKeys : [section]
    const file = format === 'xlsx'
      ? await (await import('@/server/reports/xlsx')).makeWorkbook(report, selected)
      : await (await import('@/server/reports/pdf')).makePDF(report, selected)
    return new Response(file, { headers: {
      ...privateHeaders,
      'Content-Type': format === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf',
      'Content-Disposition': `attachment; filename="mentorcareer-${section}-${range.from}-${range.to}.${format}"`,
    } })
  } catch (reason) {
    logger.error('Admin report generation failed', reason instanceof Error ? reason.name : 'Unknown error')
    return error('Не удалось сформировать отчёт. Попробуйте ещё раз.', 500)
  }
}
