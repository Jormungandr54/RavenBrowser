// The assistant's texts, from the shared translations (@shared/i18n, assistant.* keys).
import type { ConfirmQuery } from '@shared/types'
import { t as tr } from '../i18n'

export const t = {
  noKey: tr('assistant.noKey'),
  pasteKey: tr('assistant.pasteKey'),
  keySaved: tr('assistant.keySaved'),
  keyFailed: tr('assistant.keyFailed'),
  wrongKey: (provider: string) => tr('assistant.wrongKey', { provider }),
  leaving: (key: string) => tr('assistant.leaving', { key }),
  placeholder: tr('assistant.placeholder'),
  newChat: tr('assistant.newChat'),
  page: tr('assistant.sendPage'),
  tokens: tr('assistant.tokens'),
  reading: tr('assistant.reading'),
  stop: tr('assistant.stop'),
  send: tr('assistant.send'),
  close: tr('common.close'),
  name: tr('assistant.name'),
  empty: tr('assistant.empty'),
  emptyHint: tr('assistant.emptyHint'),
  usage: (input: number, output: number, cached: number) =>
    [tr('assistant.usage', { input, output }), cached ? tr('assistant.cached', { count: cached }) : ''].filter(Boolean).join(' · ')
}

/** Starter ideas on the empty chat. `page` = also send the page's text. */
export const suggestions = [
  { text: tr('assistant.suggestSummarize'), page: true },
  { text: tr('assistant.suggestExplain'), page: false },
  { text: tr('assistant.suggestRecipe'), page: false }
]

/** Questions shown before the assistant does something risky; `detail` and `site` come from the web page. */
export const confirmText: Record<ConfirmQuery['kind'], (detail: string, site: string) => string> & {
  allow: string
  deny: string
  allowed: string
  denied: string
} = {
  click: (detail, site) => tr('assistant.confirmClick', { detail, site }),
  submit: (detail, site) => (detail ? tr('assistant.confirmSubmitNamed', { detail, site }) : tr('assistant.confirmSubmit', { site })),
  sensitive: (_detail, site) => tr('assistant.confirmSensitive', { site }),
  navigate: (detail, site) => tr('assistant.confirmNavigate', { detail, site }),
  allow: tr('assistant.allow'),
  deny: tr('assistant.deny'),
  allowed: tr('assistant.allowed'),
  denied: tr('assistant.denied')
}
