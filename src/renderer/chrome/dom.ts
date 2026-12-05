// Shared state and small DOM helpers for the chrome UI (toolbar, start page, panels).
import type { Settings, TabsState } from '@shared/types'

export const { raven } = window

/** Latest tab list and settings from the main process. Updated by main.ts, read everywhere. */
export const app: { state: TabsState; settings: Settings | undefined } = {
  state: { tabs: [], groups: [], activeId: null },
  settings: undefined
}

export const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T

export const activeTab = () => app.state.tabs.find((t) => t.id === app.state.activeId)

/** Create an element with an optional class and text. */
export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

/** A round letter badge, used where a site or file has no icon. */
export const avatar = (text: string): HTMLElement => el('span', 'avatar', text.charAt(0).toUpperCase())

export function hostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** Open a link in the current tab, or a new one with Ctrl/Cmd or the middle button. */
export function openUrl(url: string, e?: MouseEvent): void {
  if (app.state.activeId === null) return
  if (e && (e.ctrlKey || e.metaKey || e.button === 1)) void raven.tabs.create(url)
  else void raven.tabs.navigate(app.state.activeId, url)
}

/** sessionStorage lasts until Raven closes and survives the page reloading (after a language change). */
export function sessionGet(key: string): string | null {
  try {
    return sessionStorage.getItem(key)
  } catch {
    return null
  }
}

export function sessionSet(key: string, value: string | null): void {
  try {
    if (value === null) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, value)
  } catch {
    /* storage unavailable: the page just reloads without reopening Settings */
  }
}
