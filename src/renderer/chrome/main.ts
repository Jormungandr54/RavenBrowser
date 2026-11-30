import { SEARCH_ENGINES, type Settings, type TabsState } from '@shared/types'
import { applyTheme } from '../applyTheme'

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T
const { raven } = window

let state: TabsState = { tabs: [], activeId: null }
let settings: Settings | undefined
const address = $<HTMLInputElement>('address')

// ---------- tabs + toolbar

function render(): void {
  $('tabs').replaceChildren(
    ...state.tabs.map((tab) => {
      const el = document.createElement('div')
      el.className = `tab${tab.id === state.activeId ? ' active' : ''}${tab.loading ? ' loading' : ''}`
      el.setAttribute('role', 'tab')
      el.title = tab.title

      let icon: HTMLElement
      if (tab.favicon && !tab.loading) {
        icon = document.createElement('img')
        ;(icon as HTMLImageElement).src = tab.favicon
      } else {
        icon = document.createElement('span')
        icon.className = 'dot'
      }

      const title = document.createElement('span')
      title.className = 'title'
      title.textContent = tab.title

      const close = document.createElement('button')
      close.className = 'icon close'
      close.textContent = '✕'
      close.title = 'Close tab'
      close.addEventListener('mousedown', (e) => e.stopPropagation())
      close.addEventListener('click', () => void raven.tabs.close(tab.id))

      el.addEventListener('mousedown', (e) => {
        if (e.button === 1) void raven.tabs.close(tab.id)
        else if (e.button === 0) void raven.tabs.activate(tab.id)
      })
      el.append(icon, title, close)
      return el
    })
  )

  const active = state.tabs.find((t) => t.id === state.activeId)
  $<HTMLButtonElement>('back').disabled = !active?.canGoBack
  $<HTMLButtonElement>('forward').disabled = !active?.canGoForward
  if (document.activeElement !== address) address.value = active?.url ?? ''
  const rejected = active?.bannersRejected ?? 0
  $('shield-count').textContent = String(rejected)
  $('shield').classList.toggle('active', rejected > 0)
  document.title = active ? `${active.title} - RavenBrowser` : 'RavenBrowser'
}

const withActive = (fn: (id: number) => void) => (): void => {
  if (state.activeId !== null) fn(state.activeId)
}

$('new-tab').addEventListener('click', () => void raven.tabs.create())
$('back').addEventListener('click', withActive((id) => void raven.tabs.back(id)))
$('forward').addEventListener('click', withActive((id) => void raven.tabs.forward(id)))
$('reload').addEventListener('click', withActive((id) => void raven.tabs.reload(id)))
$('address-form').addEventListener('submit', (e) => {
  e.preventDefault()
  if (state.activeId !== null && address.value.trim()) void raven.tabs.navigate(state.activeId, address.value)
  address.blur()
})
address.addEventListener('focus', () => address.select())

// Shortcuts while Raven's toolbar has focus. App-wide shortcuts (also inside
// pages) will move to menu accelerators in the main process later.
window.addEventListener('keydown', (e) => {
  const mod = raven.platform === 'darwin' ? e.metaKey : e.ctrlKey
  if (!mod) return
  if (e.key === 't') void raven.tabs.create()
  else if (e.key === 'w') withActive((id) => void raven.tabs.close(id))()
  else if (e.key === 'l') address.focus()
  else if (e.key === 'r') withActive((id) => void raven.tabs.reload(id))()
  else return
  e.preventDefault()
})

raven.tabs.onState((s) => {
  state = s
  render()
})

// ---------- settings panel

const field = {
  theme: $<HTMLSelectElement>('s-theme'),
  accent: $<HTMLInputElement>('s-accent'),
  homepage: $<HTMLInputElement>('s-homepage'),
  search: $<HTMLSelectElement>('s-search'),
  gpc: $<HTMLInputElement>('s-gpc'),
  cookies: $<HTMLInputElement>('s-cookies'),
  allowlist: $<HTMLTextAreaElement>('s-allowlist'),
  ai: $<HTMLInputElement>('s-ai'),
  assistantVisible: $<HTMLInputElement>('s-assistant-visible'),
  corner: $<HTMLSelectElement>('s-corner'),
  provider: $<HTMLSelectElement>('s-provider'),
  model: $<HTMLSelectElement>('s-model'),
  key: $<HTMLInputElement>('s-key'),
  keyStatus: $('s-key-status'),
  instructions: $<HTMLTextAreaElement>('s-instructions')
}

field.search.replaceChildren(...SEARCH_ENGINES.map((e) => new Option(e.name, e.id)))

async function fillSettings(): Promise<void> {
  if (!settings) return
  const s = settings
  const providers = await raven.ai.providers()
  field.theme.value = s.theme
  field.accent.value = s.accentColor
  field.homepage.value = s.homepage
  field.search.value = s.searchEngine
  field.gpc.checked = s.privacy.sendGPC
  field.cookies.checked = s.cookieRejection.enabled
  field.allowlist.value = s.cookieRejection.allowlist.join('\n')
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
    ? 'A key is saved (encrypted with your OS keychain).'
    : 'No key saved. The assistant will use ANTHROPIC_API_KEY if it is set.'
  field.instructions.value = s.ai.customInstructions
}

/** Save a setting when a field changes. `patch` builds the change from the current settings. */
function bind(el: HTMLElement, patch: (s: Settings) => Partial<Settings>): void {
  el.addEventListener('change', () => {
    if (settings) void raven.settings.update(patch(settings))
  })
}

bind(field.theme, () => ({ theme: field.theme.value as Settings['theme'] }))
bind(field.accent, () => ({ accentColor: field.accent.value }))
bind(field.homepage, () => ({ homepage: field.homepage.value }))
bind(field.search, () => ({ searchEngine: field.search.value }))
bind(field.gpc, () => ({ privacy: { sendGPC: field.gpc.checked } }))
bind(field.cookies, (s) => ({ cookieRejection: { ...s.cookieRejection, enabled: field.cookies.checked } }))
bind(field.allowlist, (s) => ({
  cookieRejection: {
    ...s.cookieRejection,
    allowlist: field.allowlist.value
      .split(/\s+/)
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean)
  }
}))
bind(field.ai, (s) => ({ ai: { ...s.ai, enabled: field.ai.checked } }))
bind(field.assistantVisible, (s) => ({ assistant: { ...s.assistant, visible: field.assistantVisible.checked } }))
bind(field.corner, (s) => ({
  assistant: { ...s.assistant, corner: field.corner.value as Settings['assistant']['corner'] }
}))
bind(field.provider, (s) => ({ ai: { ...s.ai, provider: field.provider.value } }))
bind(field.model, (s) => ({ ai: { ...s.ai, model: field.model.value } }))
bind(field.instructions, (s) => ({ ai: { ...s.ai, customInstructions: field.instructions.value } }))

$('s-key-save').addEventListener('click', async () => {
  const key = field.key.value.trim()
  if (!key || !settings) return
  try {
    await raven.ai.setKey(settings.ai.provider, key)
    field.key.value = ''
    await fillSettings()
  } catch (err) {
    field.keyStatus.textContent = err instanceof Error ? err.message : String(err)
  }
})
$('s-key-clear').addEventListener('click', async () => {
  if (!settings) return
  await raven.ai.setKey(settings.ai.provider, null)
  await fillSettings()
})

function setSettingsOpen(open: boolean): void {
  $('settings').hidden = !open
  void raven.chrome.setPanelOpen(open)
  if (open) void fillSettings()
}
$('open-settings').addEventListener('click', () => setSettingsOpen($('settings').hidden))
$('close-settings').addEventListener('click', () => setSettingsOpen(false))

// ---------- boot

raven.settings.onChange((s) => {
  settings = s
  applyTheme(s)
  if (!$('settings').hidden) void fillSettings()
})
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (settings) applyTheme(settings)
})

void (async () => {
  settings = await raven.settings.get()
  applyTheme(settings)
  state = await raven.tabs.state()
  render()
})()
