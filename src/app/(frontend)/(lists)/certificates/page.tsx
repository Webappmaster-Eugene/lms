import type { Metadata } from 'next'
import { getLearningRequest } from '@/server/learning-request'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { Award } from 'lucide-react'
import { formatDate } from '@/lib/utils'
import { collectAllPages } from '@/lib/paginate'

export const metadata: Metadata = {
  title: 'Сертификаты',
}

export default async function CertificatesPage() {
  const { payload, user } = await getLearningRequest()

  if (!user) redirect('/login')

  const docs = await collectAllPages(
    ({ page, limit }) =>
      payload.find({
        collection: 'certificates',
        depth: 0,
        select: { title: true, type: true, certificateNumber: true, issuedAt: true },
        where: { user: { equals: user.id } },
        sort: ['-issuedAt', 'id'],
        page,
        limit,
      }),
    { label: `сертификаты пользователя ${user.id}` },
  )

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-2">
        <h1 className="text-xl font-bold text-foreground sm:text-2xl">Мои сертификаты</h1>
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Сертификат появляется здесь автоматически, когда вы проходите все уроки курса или роадмапа. Он подтверждает, что программа пройдена целиком, - его можно открыть и показать работодателю.
        </p>
      </div>

      {docs.length === 0 ? (
        <div className="flex flex-col items-center gap-4 py-16">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-muted">
            <Award className="h-8 w-8 text-muted-foreground" />
          </div>
          <p className="text-muted-foreground">
            Завершите курс или роадмап, чтобы получить сертификат
          </p>
          <Link href="/" className="text-sm font-medium text-primary underline-offset-2 hover:underline">
            Продолжить обучение
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {docs.map((cert) => (
            <Link
              key={cert.id}
              href={`/certificates/${cert.id}`}
              className="block rounded-xl border border-border bg-card p-6 space-y-4 transition-colors hover:border-primary/50"
            >
              <div className="flex items-start gap-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-warning/10">
                  <Award className="h-6 w-6 text-warning" />
                </div>
                <div className="flex-1">
                  <p className="font-semibold text-foreground">{cert.title}</p>
                  <p className="text-sm text-muted-foreground">
                    {cert.type === 'course' ? 'Курс' : 'Роадмап'}
                  </p>
                </div>
              </div>

              <div className="space-y-1 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Номер</span>
                  <span className="font-mono text-xs text-foreground">{cert.certificateNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Дата выдачи</span>
                  <span className="text-foreground">{formatDate(cert.issuedAt)}</span>
                </div>
              </div>

              <div className="border-t border-dashed border-border pt-3 text-center">
                <p className="text-xs text-muted-foreground">
                  Сертификат MentorCareer LMS
                </p>
                <p className="text-xs font-semibold text-foreground mt-1">
                  {user.firstName} {user.lastName}
                </p>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
