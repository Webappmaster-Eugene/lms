import type { AdminViewServerProps } from 'payload'
import { DefaultTemplate } from '@payloadcms/next/templates'
import { redirect } from 'next/navigation'
import { adminLoginHref } from '@/lib/admin-login-redirect'

import { getLearningAccess } from '@/server/learning-access'
import { parseStudentFilter } from '@/lib/learning-analytics'
import { StudentAnalyticsManager } from './StudentAnalyticsManager'

export async function StudentAnalyticsView({ params, searchParams, initPageResult }: AdminViewServerProps) {
  const { req, locale, permissions, visibleEntities } = initPageResult
  if (!req.user) redirect(adminLoginHref(req.headers, '/admin/login'))
  if (!(await getLearningAccess(req.payload, req.user, req)).admin) redirect('/')
  const raw = searchParams?.user
  const initialUserId = typeof raw === 'string' && /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw)) && Number(raw) > 0 ? Number(raw) : null
  const initialFilter = parseStudentFilter(searchParams?.filter)
  return (
    <DefaultTemplate i18n={req.i18n} locale={locale} params={params} payload={req.payload} permissions={permissions} req={req} searchParams={searchParams} user={req.user} visibleEntities={visibleEntities}>
      <StudentAnalyticsManager initialUserId={initialUserId} initialFilter={initialFilter} initialShowTest={searchParams?.test === '1'} />
    </DefaultTemplate>
  )
}
