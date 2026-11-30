import { SEARCH_ENGINES, type Settings, type TabsState } from '@shared/types'
import { applyTheme } from '../applyTheme'

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T
const { raven } = window

let state: TabsState = { tabs: [], activeId: null }
let settings: Settings | undefined
const address = $<HTMLInputElement>('address')
const activeTab = () => state.tabs.find((t) => t.id === state.activeId)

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
      close.title = 'Close tab (Ctrl+W)'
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

  const active = activeTab()
  $<HTMLButtonElement>('back').disabled = !active?.canGoBack
  $<HTMLButtonElement>('forward').disabled = !active?.canGoForward
  if (document.activeElement !== address) address.value = active?.url ?? ''
  const rejected = active?.bannersRejected ?? 0
  $('shield-count').textContent = String(rejected)
  $('shield').classList.toggle('active', rejected > 0)
  document.title = active ? `${active.title} - RavenBrowser` : 'RavenBrowser'

  const zoom = $<HTMLButtonElement>('zoom')
  zoom.hidden = !active || active.zoom === 100
  zoom.textContent = `${active?.zoom ?? 100}%`

  const isFav = !!active && !!settings?.favorites.some((f) => f.url === active.url)
  const star = $<HTMLButtonElement>('star')
  star.textContent = isFav ? '★' : '☆'
  star.classList.toggle('on', isFav)
  star.disabled = !active || active.isNewTab
  star.title = isFav ? 'Remove from favorites (Ctrl+D)' : 'Add to favorites (Ctrl+D)'

  const showNewTab = !!active?.isNewTab
  const wasHidden = $('newtab').hidden
  $('newtab').hidden = !showNewTab
  if (showNewTab && wasHidden) {
    renderFavorites()
    setTimeout(() => $('newtab-input').focus(), 0)
  }
}

const withActive = (fn: (id: number) => void) => (): void => {
  if (state.activeId !== null) fn(state.activeId)
}

$('new-tab').addEventListener('click', () => void raven.tabs.create())
$('back').addEventListener('click', withActive((id) => void raven.tabs.back(id)))
$('forward').addEventListener('click', withActive((id) => void raven.tabs.forward(id)))
$('reload').addEventListener('click', withActive((id) => void raven.tabs.reload(id)))
$('star').addEventListener('click', () => void raven.favorites.toggleCurrent())
$('zoom').addEventListener('click', withActive((id) => void raven.tabs.zoom(id, 0)))
$('address-form').addEventListener('submit', (e) => {
  e.preventDefault()
  if (state.activeId !== null && address.value.trim()) void raven.tabs.navigate(state.activeId, address.value)
  address.blur()
})
address.addEventListener('focus', () => address.select())
address.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    address.value = activeTab()?.url ?? ''
    address.blur()
  }
})

raven.tabs.onState((s) => {
  const switched = s.activeId !== state.activeId
  state = s
  if (switched) closeFind()
  render()
})

// ---------- commands from keyboard shortcuts (handled in main)

raven.chrome.onCommand((command) => {
  if (command === 'focus-address') {
    if (activeTab()?.isNewTab) $('newtab-input').focus()
    else address.focus()
  } else if (command === 'find') openFind()
  else if (command === 'settings') setSettingsOpen(true)
})

// ---------- find in page

const findInput = $<HTMLInputElement>('find-input')
let findText = ''

function openFind(): void {
  if (!activeTab() || activeTab()!.isNewTab) return
  $('findbar').hidden = false
  findInput.focus()
  findInput.select()
}

function closeFind(): void {
  if ($('findbar').hidden) return
  $('findbar').hidden = true
  $('find-count').textContent = ''
  findText = ''
  if (state.activeId !== null) void raven.tabs.stopFind(state.activeId)
}

function find(forward: boolean): void {
  const text = findInput.value
  if (state.activeId === null) return
  if (!text) {
    void raven.tabs.stopFind(state.activeId)
    $('find-count').textContent = ''
    findInput.classList.remove('none')
    findText = ''
    return
  }
  void raven.tabs.find(state.activeId, text, forward, text === findText)
  findText = text
}

findInput.addEventListener('input', () => find(true))
$('findbar').addEventListener('submit', (e) => {
  e.preventDefault()
  find(true)
})
findInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeFind()
  if (e.key === 'Enter' && e.shiftKey) {
    e.preventDefault()
    find(false)
  }
})
$('find-prev').addEventListener('click', () => find(false))
$('find-close').addEventListener('click', closeFind)
raven.tabs.onFindResult((r) => {
  $('find-count').textContent = r.matches ? `${r.active}/${r.matches}` : '0/0'
  findInput.classList.toggle('none', r.matches === 0)
})

// ---------- new tab page + favorites

$('newtab-search').addEventListener('submit', (e) => {
  e.preventDefault()
  const input = $<HTMLInputElement>('newtab-input')
  if (state.activeId !== null && input.value.trim()) void raven.tabs.navigate(state.activeId, input.value)
  input.value = ''
})

function renderFavorites(): void {
  const favorites = settings?.favorites ?? []
  const tiles = favorites.map((fav) => {
    const el = document.createElement('a')
    el.className = 'fav'
    el.href = fav.url
    el.title = fav.url
    el.addEventListener('click', (e) => {
      e.preventDefault()
      if (state.activeId === null) return
      if (e.ctrlKey || e.metaKey) void raven.tabs.create(fav.url)
      else void raven.tabs.navigate(state.activeId, fav.url)
    })
    el.addEventListener('auxclick', (e) => {
      if (e.button === 1) void raven.tabs.create(fav.url)
    })

    const tile = document.createElement('span')
    tile.className = 'tile'
    const letter = (fav.title || hostname(fav.url)).trim().charAt(0).toUpperCase()
    if (fav.icon) {
      const img = document.createElement('img')
      img.src = fav.icon
      img.alt = ''
      img.addEventListener('error', () => tile.replaceChildren(letter))
      tile.append(img)
    } else tile.textContent = letter

    const name = document.createElement('span')
    name.className = 'name'
    name.textContent = fav.title || hostname(fav.url)

    const remove = document.createElement('button')
    remove.className = 'remove'
    remove.textContent = '✕'
    remove.title = 'Remove'
    remove.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      void raven.favorites.remove(fav.url)
    })

    el.append(tile, name, remove)
    return el
  })

  const add = document.createElement('button')
  add.className = 'fav'
  add.innerHTML = '<span class="tile">+</span><span class="name">Add site</span>'
  add.addEventListener('click', () => {
    $('fav-form').hidden = false
    $('fav-title').focus()
  })
  $('favorites').replaceChildren(...tiles, add)
}

$('fav-form').addEventListener('submit', (e) => {
  e.preventDefault()
  const title = $<HTMLInputElement>('fav-title')
  const url = $<HTMLInputElement>('fav-url')
  let href = url.value.trim()
  if (!/^https?:\/\//i.test(href)) href = `https://${href}`
  void raven.favorites.add({ title: title.value.trim(), url: href })
  title.value = ''
  url.value = ''
  $('fav-form').hidden = true
})
$('fav-cancel').addEventListener('click', () => {
  $('fav-form').hidden = true
})

function hostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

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
  length: $<HTMLSelectElement>('s-length'),
  memory: $<HTMLSelectElement>('s-memory'),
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
  field.length.value = s.ai.replyLength
  field.memory.value = String(s.ai.memory)
  if (!field.memory.value) field.memory.value = '12'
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
bind(field.homepage, () => ({ homepage: field.homepage.value.trim() }))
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
bind(field.length, (s) => ({ ai: { ...s.ai, replyLength: field.length.value as Settings['ai']['replyLength'] } }))
bind(field.memory, (s) => ({ ai: { ...s.ai, memory: Number(field.memory.value) } }))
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
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('settings').hidden) setSettingsOpen(false)
})

// ---------- boot

raven.settings.onChange((s) => {
  settings = s
  applyTheme(s)
  render()
  if (!$('newtab').hidden) renderFavorites()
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
