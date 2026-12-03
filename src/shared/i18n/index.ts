// Raven's languages: which ones exist, how one is picked, and how a text is looked up.
import { en, type MessageKey } from './en'

export { en, type MessageKey }

export interface Language {
  /** BCP 47 code, also the file name in ./locales. */
  code: string
  /** The language's name in that language, as shown in Settings. */
  name: string
  /** Text direction. */
  dir: 'ltr' | 'rtl'
}

export const LANGUAGES: Language[] = [
  { code: 'en', name: 'English', dir: 'ltr' },
  { code: 'es', name: 'Español (España)', dir: 'ltr' },
  { code: 'es-419', name: 'Español (Latinoamérica)', dir: 'ltr' },
  { code: 'ca', name: 'Català', dir: 'ltr' },
  { code: 'eu', name: 'Euskara', dir: 'ltr' },
  { code: 'oc-aranes', name: 'Aranés', dir: 'ltr' },
  { code: 'fr', name: 'Français', dir: 'ltr' },
  { code: 'zh-CN', name: '简体中文', dir: 'ltr' },
  { code: 'hi', name: 'हिन्दी', dir: 'ltr' },
  { code: 'ar', name: 'العربية', dir: 'rtl' },
  { code: 'pt-BR', name: 'Português (Brasil)', dir: 'ltr' },
  { code: 'bn', name: 'বাংলা', dir: 'ltr' },
  { code: 'ru', name: 'Русский', dir: 'ltr' },
  { code: 'ja', name: '日本語', dir: 'ltr' },
  { code: 'de', name: 'Deutsch', dir: 'ltr' },
  { code: 'id', name: 'Bahasa Indonesia', dir: 'ltr' },
  { code: 'ko', name: '한국어', dir: 'ltr' },
  { code: 'it', name: 'Italiano', dir: 'ltr' },
  { code: 'tr', name: 'Türkçe', dir: 'ltr' },
  { code: 'ur', name: 'اردو', dir: 'rtl' },
  { code: 'vi', name: 'Tiếng Việt', dir: 'ltr' },
  { code: 'pl', name: 'Polski', dir: 'ltr' },
  { code: 'nl', name: 'Nederlands', dir: 'ltr' },
  { code: 'fa', name: 'فارسی', dir: 'rtl' },
  { code: 'uk', name: 'Українська', dir: 'ltr' },
  { code: 'th', name: 'ไทย', dir: 'ltr' },
  { code: 'sw', name: 'Kiswahili', dir: 'ltr' }
]

export const LANGUAGE_CODES = LANGUAGES.map((l) => l.code)

/**
 * A translation: any of the English keys, plus extra plural forms a language
 * needs (`key#few`, `key#many`...). Missing keys fall back to English.
 */
export type Locale = { [K in MessageKey]?: string } & { [K: `${string}#${Intl.LDMLPluralRule}`]: string }

/** Which of Raven's languages fits one system locale ("ca-ES", "es-MX", "zh-Hant-TW"...), if any. */
function match(locale: string): string | undefined {
  const tag = locale.toLowerCase().replace(/_/g, '-')
  const base = tag.split('-')[0]
  const exact = LANGUAGE_CODES.find((c) => c.toLowerCase() === tag)
  if (exact) return exact
  // Spain's Spanish for es-ES; every other region (Mexico, Argentina, the US...) gets Latin American Spanish.
  if (base === 'es') return tag === 'es' || tag.startsWith('es-es') ? 'es' : 'es-419'
  if (base === 'oc') return 'oc-aranes'
  if (base === 'pt') return 'pt-BR'
  if (base === 'zh') return 'zh-CN'
  return LANGUAGE_CODES.find((c) => c === base)
}

/** The language to use: the one chosen in Settings, else the first system language Raven has, else English. */
export function resolveLanguage(setting: string, systemLocales: readonly string[]): string {
  if (setting !== 'auto' && LANGUAGE_CODES.includes(setting)) return setting
  for (const locale of systemLocales) {
    const hit = match(locale)
    if (hit) return hit
  }
  return 'en'
}

export const languageInfo = (code: string): Language => LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0]

/** The locale for dates and numbers (Intl doesn't know Aranese, so it uses Occitan). */
export const intlLocale = (code: string): string => (code === 'oc-aranes' ? 'oc' : code)

export type Vars = Record<string, string | number>
export type Translate = (key: MessageKey | `${string}#${string}` | (string & {}), vars?: Vars) => string

/**
 * Looks texts up in `messages` (one language, already merged over English).
 * With a `count`, `key` is a plural base: `key#one`, `key#few`... is picked for
 * that number, falling back to `key#other`.
 */
export function translator(messages: Record<string, string>, lang: string): Translate {
  const plural = new Intl.PluralRules(intlLocale(lang))
  const number = new Intl.NumberFormat(intlLocale(lang))
  return (key, vars) => {
    let text = messages[key]
    if (text === undefined && vars && typeof vars.count === 'number')
      text = messages[`${key}#${plural.select(vars.count)}`] ?? messages[`${key}#other`]
    if (text === undefined) return key
    if (!vars) return text
    return text.replace(/\{(\w+)\}/g, (all, name: string) => {
      const v = vars[name]
      if (v === undefined) return all
      return typeof v === 'number' ? number.format(v) : v
    })
  }
}
