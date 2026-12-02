// The language of everything the main process shows (menus, dialogs, warning pages, errors)
// and the texts it hands to Raven's UI pages.
import { app } from 'electron'
import { en, languageInfo, resolveLanguage, translator, type Translate } from '@shared/i18n'
import { LOCALES } from '@shared/i18n/locales'
import type { UiLanguage } from '@shared/types'
import { settingsStore } from './settings/store'

let cache: { lang: string; messages: Record<string, string>; t: Translate } | undefined

const systemLanguage = (): string => resolveLanguage('auto', app.getPreferredSystemLanguages())

/** The language in use: the one picked in Settings, or the system's. */
export const currentLanguage = (): string => resolveLanguage(settingsStore().get().language, app.getPreferredSystemLanguages())

function load(): NonNullable<typeof cache> {
  const lang = currentLanguage()
  if (cache?.lang !== lang) {
    const messages: Record<string, string> = { ...en, ...(LOCALES[lang] as Record<string, string> | undefined) }
    cache = { lang, messages, t: translator(messages, lang) }
  }
  return cache
}

/** A text in the current language. */
export const t: Translate = (key, vars) => load().t(key, vars)

/** What a UI page needs to show itself in the current language. */
export function uiLanguage(): UiLanguage {
  const { lang, messages } = load()
  return { lang, dir: languageInfo(lang).dir, systemLang: systemLanguage(), messages }
}
