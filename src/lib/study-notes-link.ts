/**
 * Браузер может перейти по якорю до гидратации, а роутер при старте
 * восстановить адрес без него. Запоминаем цель только для исходного урока.
 */
let pending: { path: string; hash: string } | undefined

function capture(event?: HashChangeEvent) {
  const { pathname, hash } = event?.newURL ? new URL(event.newURL) : window.location
  pending = /^#konspekt\d*(?:-\d+){0,2}$/.test(hash) ? { path: pathname, hash } : undefined
}

function stop() {
  pending = undefined
  window.removeEventListener('hashchange', capture)
  window.removeEventListener('pagehide', stop)
}

export function watchInitialStudyLink() {
  if (!window.location.pathname.startsWith('/lessons/')) return
  capture()
  window.addEventListener('hashchange', capture)
  window.addEventListener('pagehide', stop)
  // У урока без конспекта нечему снять подписку после запуска.
  window.setTimeout(stop, 30_000)
}

export function restoreStudyLink() {
  const { pathname, hash } = window.location
  if (!hash && pending?.path === pathname && document.getElementById(pending.hash.slice(1))) {
    window.history.replaceState(window.history.state, '', pending.hash)
  }
  stop()
}
