export const ADMIN_SHORTCUTS = [
  { href: '/manage', label: 'Учебный контент' },
  { href: '/admin', label: 'CMS и настройки' },
  { href: '/admin/roadmap-editor', label: 'Редактор роадмапов' },
  { href: '/admin/collections/users', label: 'Ученики и администраторы' },
  { href: '/admin/learning-access', label: 'Ученики и доступы' },
  { href: '/admin/student-analytics', label: 'Аналитика учеников' },
  { href: '/admin/questions', label: 'Вопросы учеников' },
] as const

export const ADMIN_NAV_GROUPS = [
  {
    label: 'Аналитика',
    items: [
      { href: '/admin/diagnostics', label: 'Диагностика LMS' },
      { href: '/admin/reports', label: 'Отчёты и P&L' },
      { href: '/admin/collections/finance-entries', label: 'Доходы и расходы' },
      { href: '/admin/student-analytics', label: 'Ученики' },
      { href: '/admin/collections/platform-feedback', label: 'Отзывы о платформе' },
      { href: '/admin/collections/lesson-feedback', label: 'Отзывы об уроках' },
      { href: '/admin/learning-analytics', label: 'Курсы и роадмапы' },
      { href: '/admin/bootcamp-progress', label: 'Учёба буткемпа' },
      { href: '/admin/bootcamp-funnel', label: 'Воронка буткемпа' },
    ],
  },
  {
    label: 'Доступ учеников',
    items: [
      { href: '/admin/learning-access', label: 'Ученики и доступы' },
      { href: '/admin/collections/users', label: 'Ученики и администраторы' },
      { href: '/admin/collections/learning-access-grants', label: 'Правила доступа' },
      { href: '/admin/collections/learning-access-audit', label: 'Журнал назначений' },
      { href: '/admin/collections/account-freezes', label: 'Заморозки аккаунтов' },
    ],
  },
  {
    label: 'Буткемпы',
    items: [
      { href: '/admin/bootcamp-funnel', label: 'Воронка буткемпа' },
      { href: '/admin/bootcamp-progress', label: 'Учёба буткемпа' },
      { href: '/admin/collections/bootcamp-leads', label: 'Заявки на буткемп' },
      { href: '/admin/collections/bootcamp-enrollments', label: 'Зачисления' },
      { href: '/admin/collections/bootcamp-streams', label: 'Потоки буткемпа' },
      { href: '/admin/collections/bootcamp-week-submissions', label: 'Сдачи недель' },
      { href: '/admin/collections/bootcamp-payments', label: 'Оплаты буткемпа' },
      { href: '/admin/collections/bootcamp-refunds', label: 'Возвраты за буткемп' },
      { href: '/admin/collections/bootcamp-lead-events', label: 'Журнал заявок' },
      { href: '/admin/collections/bootcamp-entry-tasks', label: 'Входные задания' },
      { href: '/admin/collections/bootcamp-lead-resumes', label: 'Резюме кандидатов' },
      { href: '/admin/collections/bootcamp-programs', label: 'Программы буткемпов' },
    ],
  },
  {
    label: 'Менторство',
    items: [
      { href: '/tutoring', label: 'Лекции, группы и журнал' },
      { href: '/admin/google-calendar', label: 'Google Calendar' },
      { href: '/admin/collections/tutoring-introductions', label: 'Вводные встречи' },
      { href: '/admin/collections/tutoring-meetings', label: 'Материалы встреч' },
      { href: '/admin/collections/tutoring-deck-files', label: 'Файлы презентаций' },
      { href: '/admin/collections/tutoring-streams', label: 'Потоки репетиторства' },
      { href: '/admin/collections/tutoring-participants', label: 'Участники' },
      { href: '/admin/collections/tutoring-reviews', label: 'Сдачи и отзывы' },
      { href: '/admin/collections/tutoring-charges', label: 'Оплата встреч' },
      { href: '/admin/collections/tutoring-projects', label: 'Учебные проекты' },
      { href: '/admin/collections/tutoring-checks', label: 'Автопроверки' },
      { href: '/admin/collections/tutoring-merge-requests', label: 'Работы в GitLab' },
    ],
  },
  {
    label: 'Настройки контента в CMS',
    items: [
      { href: '/admin/collections/roadmaps', label: 'Роадмапы' },
      { href: '/admin/collections/courses', label: 'Курсы' },
      { href: '/admin/collections/sections', label: 'Разделы курсов' },
      { href: '/admin/collections/lessons', label: 'Уроки' },
      { href: '/admin/collections/guides', label: 'Гайды' },
      { href: '/admin/collections/guide-categories', label: 'Категории гайдов' },
      { href: '/admin/collections/guide-reads', label: 'Отзывы о гайдах' },
      { href: '/admin/collections/media', label: 'Медиафайлы' },
      { href: '/admin/collections/interview-directions', label: 'Направления собеседований' },
      { href: '/admin/collections/interview-recordings', label: 'Общие записи собеседований' },
      { href: '/admin/import-yandex', label: 'Импорт из Яндекс.Диска' },
      { href: '/admin/collections/yandex-disk-imports', label: 'История импорта' },
      { href: '/admin/collections/roadmap-nodes', label: 'Узлы роадмапов' },
      { href: '/admin/collections/roadmap-edges', label: 'Связи роадмапов' },
    ],
  },
  {
    label: 'Управление тренажёром',
    items: [
      { href: '/admin/collections/trainer-topics', label: 'Темы тренажёра' },
      { href: '/admin/collections/trainer-tasks', label: 'Задачи тренажёра' },
      { href: '/admin/collections/interview-rooms', label: 'Мои собеседования' },
      { href: '/admin/collections/user-trainer-progress', label: 'Результаты тренажёра' },
    ],
  },
  {
    label: 'Прогресс и награды',
    items: [
      { href: '/admin/collections/user-progress', label: 'Прогресс по урокам' },
      { href: '/admin/collections/lesson-learning-states', label: 'Места остановки учеников' },
      { href: '/admin/collections/certificates', label: 'Сертификаты учеников' },
      { href: '/admin/collections/streaks', label: 'Серии активности' },
      { href: '/admin/collections/achievements', label: 'Достижения' },
      { href: '/admin/collections/user-achievements', label: 'Достижения учеников' },
      { href: '/admin/collections/points-transactions', label: 'Начисления баллов' },
      { href: '/admin/collections/notes', label: 'Заметки учеников' },
      { href: '/admin/collections/bookmarks', label: 'Закладки учеников' },
    ],
  },
  {
    label: 'Общение и настройки',
    items: [
      { href: '/admin/collections/comments', label: 'Комментарии к урокам' },
      { href: '/admin/collections/reply-templates', label: 'Заготовки ответов' },
      { href: '/admin/collections/notifications', label: 'Уведомления' },
      { href: '/manage/broadcasts', label: 'Email-рассылки' },
      { href: '/admin/collections/faq-items', label: 'Вопросы и ответы' },
      { href: '/admin/globals/site-settings', label: 'Настройки платформы' },
    ],
  },
] as const

export function isAdminPathActive(pathname: string, href: string) {
  return pathname === href || (href !== '/admin' && pathname.startsWith(`${href}/`))
}
