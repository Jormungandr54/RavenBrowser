// Texts for Raven's UI pages, in the language the main process picked (see src/main/i18n.ts).
import { intlLocale, translator, type Translate } from '@shared/i18n'
import type { UiLanguage } from '@shared/types'

const ui = (window as unknown as { raven: { i18n: UiLanguage | null } }).raven.i18n ?? {
  lang: 'en',
  dir: 'ltr',
  systemLang: 'en',
  messages: {}
}

/** The language in use and the one "auto" would pick. */
export const lang = ui.lang
export const systemLang = ui.systemLang
/** For dates and numbers (Intl.DateTimeFormat, toLocaleString...). */
export const locale = intlLocale(ui.lang)
export const t: Translate = translator(ui.messages, ui.lang)

document.documentElement.lang = ui.lang
document.documentElement.dir = ui.dir

/**
 * Translates the page's static texts, marked in the HTML:
 *   data-i18n="key"              the element's text
 *   data-i18n-placeholder="key"  its placeholder
 *   data-i18n-title="key"        its tooltip and accessible name; data-keys="Ctrl+T" adds the shortcut to the tooltip
 */
export function localize(root: ParentNode = document): void {
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n]')) el.textContent = t(el.dataset.i18n!)
  for (const el of root.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder!)
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n-title]')) {
    const text = t(el.dataset.i18nTitle!)
    el.title = el.dataset.keys ? `${text} (${el.dataset.keys})` : text
    el.setAttribute('aria-label', text)
  }
}

/**
 * A text whose `{name}` values are DOM nodes (a link, a bold word...) rather than
 * plain text, so their position can change from one language to another.
 */
export function tNodes(key: string, nodes: Record<string, Node>): Node[] {
  return t(key)
    .split(/(\{\w+\})/)
    .filter(Boolean)
    .map((part) => (/^\{\w+\}$/.test(part) && nodes[part.slice(1, -1)]) || document.createTextNode(part))
}
