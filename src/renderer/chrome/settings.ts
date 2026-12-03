// The Settings panel: every field saves itself as soon as it changes.
import { LANGUAGES, languageInfo, type MessageKey } from '@shared/i18n'
import { assistantShortcut, BACKGROUND_PRESETS, SEARCH_ENGINES, type Settings } from '@shared/types'
import { systemLang, t } from '../i18n'
import { $, app, raven, sessionSet } from './dom'

const field = {
  language: $<HTMLSelectElement>('s-language'),
  theme: $<HTMLSelectElement>('s-theme'),
  accent: $<HTMLInputElement>('s-accent'),
  intro: $<HTMLInputElement>('s-intro'),
  whatsNew: $<HTMLInputElement>('s-whats-new'),
  background: $<HTMLSelectElement>('s-background'),
  homepage: $<HTMLInputElement>('s-homepage'),
  search: $<HTMLSelectElement>('s-search'),
  gpc: $<HTMLInputElement>('s-gpc'),
  history: $<HTMLInputElement>('s-history'),
  cookies: $<HTMLInputElement>('s-cookies'),
  allowlist: $<HTMLTextAreaElement>('s-allowlist'),
  blockTrackers: $<HTMLInputElement>('s-block-trackers'),
  blockerAllowlist: $<HTMLTextAreaElement>('s-blocker-allowlist'),
  httpsOnly: $<HTMLInputElement>('s-https-only'),
  sleepTabs: $<HTMLInputElement>('s-sleep-tabs'),
  sleepAfter: $<HTMLSelectElement>('s-sleep-after'),
  ai: $<HTMLInputElement>('s-ai'),
  assistantVisible: $<HTMLInputElement>('s-assistant-visible'),
  corner: $<HTMLSelectElement>('s-corner'),
  provider: $<HTMLSelectElement>('s-provider'),
  model: $<HTMLSelectElement>('s-model'),
  key: $<HTMLInputElement>('s-key'),
  keyStatus: $('s-key-status'),
  length: $<HTMLSelectElement>('s-length'),
  memory: $<HTMLSelectElement>('s-memory'),
  instructions: $<HTMLTextAreaElement>('s-instructions'),
  startup: $<HTMLSelectElement>('s-startup'),
  bookmarksBar: $<HTMLInputElement>('s-bookmarks-bar'),
  askDownload: $<HTMLInputElement>('s-ask-download'),
  autoUpdate: $<HTMLInputElement>('s-auto-update')
}

for (const id of ['s-made-by', 'start-credit']) $(id).textContent = t('settings.madeBy', { name: 'Majesty' })
field.search.replaceChildren(...SEARCH_ENGINES.map((e) => new Option(e.name, e.id)))
$('s-assistant-visible-text').textContent = t('settings.assistantVisible', { key: assistantShortcut(raven.platform) })
// Each language is listed in its own name, so anyone can find theirs.
field.language.replaceChildren(
  new Option(t('settings.languageAuto', { name: languageInfo(systemLang).name }), 'auto'),
  ...LANGUAGES.map((l) => new Option(l.name, l.code))
)
// none / one entry per built-in background / image ("preset:aurora"...).
field.background.replaceChildren(
  new Option(t('settings.bgNone'), 'none'),
  ...BACKGROUND_PRESETS.map((p) => new Option(t(`settings.bg_${p}`), `preset:${p}`)),
  new Option(t('settings.bgImage'), 'image')
)
field.sleepAfter.replaceChildren(
  ...[5, 15, 30].map((m) => new Option(t('settings.minutes', { count: m }), String(m))),
  ...[1, 2].map((h) => new Option(t('settings.hours', { count: h }), String(h * 60)))
)
field.memory.replaceChildren(
  new Option(`${t('settings.memoryLast', { count: 6 })} (${t('settings.fewestTokens')})`, '6'),
  ...[12, 24].map((n) => new Option(t('settings.memoryLast', { count: n }), String(n))),
  new Option(t('settings.memoryAll'), '0')
)

/** Show the current settings in the form. */
export async function fillSettings(): Promise<void> {
  if (!app.settings) return
  const s = app.settings
  const providers = await raven.ai.providers()
  field.language.value = s.language
  field.theme.value = s.theme
  field.accent.value = s.accentColor
  field.intro.checked = s.intro
  field.whatsNew.checked = s.whatsNew
  field.background.value = s.background.kind === 'preset' ? `preset:${s.background.preset}` : s.background.kind
  $('s-bg-choose').hidden = s.background.kind !== 'image'
  field.homepage.value = s.homepage
  field.search.value = s.searchEngine
  field.gpc.checked = s.privacy.sendGPC
  field.history.checked = s.privacy.history
  field.cookies.checked = s.cookieRejection.enabled
  field.allowlist.value = s.cookieRejection.allowlist.join('\n')
  field.blockTrackers.checked = s.privacy.blockTrackers
  field.blockerAllowlist.value = s.privacy.blockerAllowlist.join('\n')
  field.httpsOnly.checked = s.privacy.httpsOnly
  field.sleepTabs.checked = s.performance.sleepTabs
  field.sleepAfter.value = String(s.performance.sleepAfterMinutes)
  if (!field.sleepAfter.value) field.sleepAfter.value = '15'
  field.sleepAfter.disabled = !s.performance.sleepTabs
  field.ai.checked = s.ai.enabled
  field.assistantVisible.checked = s.assistant.visible
  field.corner.value = s.assistant.corner
  field.provider.replaceChildren(...providers.map((p) => new Option(p.name, p.id)))
  field.provider.value = s.ai.provider
  const provider = providers.find((p) => p.id === s.ai.provider)
  const models = [...(provider?.models ?? [])]
  if (!models.includes(s.ai.model)) models.unshift(s.ai.model)
  field.model.replaceChildren(...models.map((m) => new Option(m, m)))
  field.model.value = s.ai.model
  field.keyStatus.textContent = provider?.hasKey
    ? t('settings.keyAvailable')
    : t('settings.noKey', { provider: provider?.name ?? t('settings.thisProvider') })
  field.length.value = s.ai.replyLength
  field.memory.value = String(s.ai.memory)
  if (!field.memory.value) field.memory.value = '12'
  field.instructions.value = s.ai.customInstructions
  field.startup.value = s.startup
  field.bookmarksBar.checked = s.bookmarksBar
  field.askDownload.checked = s.downloads.askWhereToSave
  field.autoUpdate.checked = s.updates.auto
}

/** Save a setting when a field changes. `patch` builds the change from the current settings. */
function bind(input: HTMLElement, patch: (s: Settings) => Partial<Settings>): void {
  input.addEventListener('change', () => {
    if (app.settings) void raven.settings.update(patch(app.settings))
  })
}

/** A textarea with one hostname per line -> a clean list ("https://www.x.com/page" -> "www.x.com"). */
const hostList = (text: string): string[] =>
  text
    .split(/\s+/)
    .map((h) => h.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''))
    .filter(Boolean)

// Raven's pages reload in the new language (src/main/ipc.ts); Settings opens again afterwards.
field.language.addEventListener('change', () => {
  sessionSet('raven.reopen', 'settings')
  void raven.settings.update({ language: field.language.value })
})
bind(field.theme, () => ({ theme: field.theme.value as Settings['theme'] }))
bind(field.accent, () => ({ accentColor: field.accent.value }))
bind(field.intro, () => ({ intro: field.intro.checked }))
bind(field.whatsNew, () => ({ whatsNew: field.whatsNew.checked }))

field.background.addEventListener('change', async () => {
  const s = app.settings
  if (!s) return
  const value = field.background.value
  if (value === 'image') {
    // No picture yet: ask for one; cancelling goes back to what was chosen before.
    if (!(await raven.background.get()) && !(await raven.background.pick())) return void fillSettings()
    void raven.settings.update({ background: { ...s.background, kind: 'image' } })
  } else if (value.startsWith('preset:')) {
    void raven.settings.update({ background: { kind: 'preset', preset: value.slice(7) } })
  } else {
    // Back to plain: the stored picture is deleted, so it takes no space or memory.
    void raven.background.remove()
  }
})
// A new picture with the same setting: tell the start page to load it again (startPage.ts).
$('s-bg-choose').addEventListener('click', async () => {
  if (await raven.background.pick()) window.dispatchEvent(new Event('raven:background'))
})
bind(field.homepage, () => ({ homepage: field.homepage.value.trim() }))
bind(field.search, () => ({ searchEngine: field.search.value }))
bind(field.gpc, (s) => ({ privacy: { ...s.privacy, sendGPC: field.gpc.checked } }))
bind(field.history, (s) => ({ privacy: { ...s.privacy, history: field.history.checked } }))
bind(field.cookies, (s) => ({ cookieRejection: { ...s.cookieRejection, enabled: field.cookies.checked } }))
bind(field.allowlist, (s) => ({ cookieRejection: { ...s.cookieRejection, allowlist: hostList(field.allowlist.value) } }))
bind(field.blockTrackers, (s) => ({ privacy: { ...s.privacy, blockTrackers: field.blockTrackers.checked } }))
bind(field.blockerAllowlist, (s) => ({ privacy: { ...s.privacy, blockerAllowlist: hostList(field.blockerAllowlist.value) } }))
bind(field.httpsOnly, (s) => ({ privacy: { ...s.privacy, httpsOnly: field.httpsOnly.checked } }))
bind(field.sleepTabs, (s) => ({ performance: { ...s.performance, sleepTabs: field.sleepTabs.checked } }))
bind(field.sleepAfter, (s) => ({ performance: { ...s.performance, sleepAfterMinutes: Number(field.sleepAfter.value) } }))
bind(field.ai, (s) => ({ ai: { ...s.ai, enabled: field.ai.checked } }))
bind(field.assistantVisible, (s) => ({ assistant: { ...s.assistant, visible: field.assistantVisible.checked } }))
bind(field.corner, (s) => ({ assistant: { ...s.assistant, corner: field.corner.value as Settings['assistant']['corner'] } }))
bind(field.model, (s) => ({ ai: { ...s.ai, model: field.model.value } }))
bind(field.length, (s) => ({ ai: { ...s.ai, replyLength: field.length.value as Settings['ai']['replyLength'] } }))
bind(field.memory, (s) => ({ ai: { ...s.ai, memory: Number(field.memory.value) } }))
bind(field.instructions, (s) => ({ ai: { ...s.ai, customInstructions: field.instructions.value } }))
bind(field.startup, () => ({ startup: field.startup.value as Settings['startup'] }))
bind(field.bookmarksBar, () => ({ bookmarksBar: field.bookmarksBar.checked }))
bind(field.askDownload, (s) => ({ downloads: { ...s.downloads, askWhereToSave: field.askDownload.checked } }))
bind(field.autoUpdate, (s) => ({ updates: { ...s.updates, auto: field.autoUpdate.checked } }))

// Switching provider also picks that provider's first model, since models don't carry over.
field.provider.addEventListener('change', async () => {
  const s = app.settings
  if (!s || !field.provider.value) return
  const provider = (await raven.ai.providers()).find((p) => p.id === field.provider.value)
  const model = provider?.models.includes(s.ai.model) ? s.ai.model : (provider?.models[0] ?? s.ai.model)
  void raven.settings.update({ ai: { ...s.ai, provider: field.provider.value, model } })
})

/** What each provider's keys start with, so a key pasted in the wrong place is caught early. */
const KEY_CHECKS: Record<string, { ok: (key: string) => boolean; hint: MessageKey }> = {
  claude: { ok: (k) => k.startsWith('sk-ant-'), hint: 'settings.notAnthropicKey' },
  gemini: { ok: (k) => /^(AIza|AQ\.)/.test(k), hint: 'settings.notGoogleKey' },
  deepseek: { ok: (k) => k.startsWith('sk-') && !k.startsWith('sk-ant-'), hint: 'settings.notDeepSeekKey' }
}

$('s-key-save').addEventListener('click', async () => {
  const key = field.key.value.trim()
  const s = app.settings
  if (!key || !s) return
  const check = KEY_CHECKS[s.ai.provider]
  if (check && !check.ok(key)) {
    field.keyStatus.textContent = t(check.hint)
    return
  }
  try {
    await raven.ai.setKey(s.ai.provider, key)
    field.key.value = ''
    await fillSettings()
  } catch (err) {
    field.keyStatus.textContent = err instanceof Error ? err.message : String(err)
  }
})

$('s-key-clear').addEventListener('click', async () => {
  if (!app.settings) return
  await raven.ai.setKey(app.settings.ai.provider, null)
  await fillSettings()
})
