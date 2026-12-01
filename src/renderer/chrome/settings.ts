// The Settings panel: every field saves itself as soon as it changes.
import { assistantShortcut, SEARCH_ENGINES, type Settings } from '@shared/types'
import { $, app, raven } from './dom'

const field = {
  theme: $<HTMLSelectElement>('s-theme'),
  accent: $<HTMLInputElement>('s-accent'),
  intro: $<HTMLInputElement>('s-intro'),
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

field.search.replaceChildren(...SEARCH_ENGINES.map((e) => new Option(e.name, e.id)))
$('s-assistant-key').textContent = assistantShortcut(raven.platform)

/** Show the current settings in the form. */
export async function fillSettings(): Promise<void> {
  if (!app.settings) return
  const s = app.settings
  const providers = await raven.ai.providers()
  field.theme.value = s.theme
  field.accent.value = s.accentColor
  field.intro.checked = s.intro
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
    ? 'A key is available (saved keys are encrypted with your OS keychain).'
    : `No key saved for ${provider?.name ?? 'this provider'}. You can also paste it in Raven's chat.`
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

bind(field.theme, () => ({ theme: field.theme.value as Settings['theme'] }))
bind(field.accent, () => ({ accentColor: field.accent.value }))
bind(field.intro, () => ({ intro: field.intro.checked }))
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
const KEY_CHECKS: Record<string, { ok: (key: string) => boolean; hint: string }> = {
  claude: {
    ok: (k) => k.startsWith('sk-ant-'),
    hint: "That isn't an Anthropic key. Claude keys start with sk-ant- (create one at console.anthropic.com)."
  },
  gemini: {
    ok: (k) => /^(AIza|AQ\.)/.test(k),
    hint: "That isn't a Google key. Gemini keys start with AIza or AQ. (create one at aistudio.google.com)."
  },
  deepseek: {
    ok: (k) => k.startsWith('sk-') && !k.startsWith('sk-ant-'),
    hint: "That isn't a DeepSeek key. DeepSeek keys start with sk- (create one at platform.deepseek.com)."
  }
}

$('s-key-save').addEventListener('click', async () => {
  const key = field.key.value.trim()
  const s = app.settings
  if (!key || !s) return
  const check = KEY_CHECKS[s.ai.provider]
  if (check && !check.ok(key)) {
    field.keyStatus.textContent = check.hint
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
