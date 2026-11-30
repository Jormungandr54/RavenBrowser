import type { Settings } from '@shared/types'

/** Apply theme + accent color from Settings to the current page. */
export function applyTheme(settings: Settings): void {
  const root = document.documentElement
  const dark =
    settings.theme === 'dark' ||
    (settings.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  root.dataset.theme = dark ? 'dark' : 'light'
  root.style.setProperty('--accent', settings.accentColor)
}
