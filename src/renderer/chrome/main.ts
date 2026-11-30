import { type DownloadInfo, SEARCH_ENGINES, type SavedPassword, type Settings, type TabsState, type Task } from '@shared/types'
import { applyTheme } from '../applyTheme'

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T
const { raven } = window

let state: TabsState = { tabs: [], activeId: null }
let settings: Settings | undefined
const address = $<HTMLInputElement>('address')
const activeTab = () => state.tabs.find((t) => t.id === state.activeId)
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

/** Chrome Web Store extension page -> its id. */
const storeId = (url: string): string | undefined =>
  url.match(/^https:\/\/(?:chromewebstore\.google\.com\/detail\/(?:[^/]+\/)?|chrome\.google\.com\/webstore\/detail\/(?:[^/]+\/)?)([a-p]{32})/)?.[1]

// ---------- tabs + toolbar

function render(): void {
  $('tabs').replaceChildren(
    ...state.tabs.map((tab) => {
      const item = el('div', `tab${tab.id === state.activeId ? ' active' : ''}${tab.loading ? ' loading' : ''}`)
      item.setAttribute('role', 'tab')
      item.title = tab.title

      let icon: HTMLElement
      if (tab.favicon && !tab.loading) {
        icon = el('img')
        ;(icon as HTMLImageElement).src = tab.favicon
      } else icon = el('span', 'dot')

      const close = el('button', 'icon close', '✕')
      close.title = 'Close tab (Ctrl+W)'
      close.addEventListener('mousedown', (e) => e.stopPropagation())
      close.addEventListener('click', () => void raven.tabs.close(tab.id))

      item.addEventListener('mousedown', (e) => {
        if (e.button === 1) void raven.tabs.close(tab.id)
        else if (e.button === 0) void raven.tabs.activate(tab.id)
      })
      item.append(icon, el('span', 'title', tab.title), close)
      return item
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

  $('add-extension').hidden = !storeId(active?.url ?? '')

  const isFav = !!active && !!settings?.favorites.some((f) => f.url === active.url)
  const star = $<HTMLButtonElement>('star')
  star.textContent = isFav ? '★' : '☆'
  star.classList.toggle('on', isFav)
  star.disabled = !active || active.isNewTab
  star.title = isFav ? 'Remove from favorites (Ctrl+D)' : 'Add to favorites (Ctrl+D)'

  renderBookmarks()

  const showStart = !!active?.isNewTab
  const wasHidden = $('newtab').hidden
  $('newtab').hidden = !showStart
  if (showStart && wasHidden) renderStart()
  // Landing on a new tab (opened, switched to, or Home): the cursor goes to the
  // search box so you can type right away.
  if (showStart && (wasHidden || active.id !== focusedNewTab)) setTimeout(() => $('newtab-input').focus(), 0)
  focusedNewTab = showStart ? active.id : null
}
let focusedNewTab: number | null = null

const withActive = (fn: (id: number) => void) => (): void => {
  if (state.activeId !== null) fn(state.activeId)
}

$('new-tab').addEventListener('click', () => void raven.tabs.create())
$('back').addEventListener('click', withActive((id) => void raven.tabs.back(id)))
$('forward').addEventListener('click', withActive((id) => void raven.tabs.forward(id)))
$('reload').addEventListener('click', withActive((id) => void raven.tabs.reload(id)))
$('home').addEventListener('click', () => {
  const a = activeTab()
  if (a?.isNewTab) return
  void raven.tabs.create()
})
$('star').addEventListener('click', () => void raven.favorites.toggleCurrent())
$('zoom').addEventListener('click', withActive((id) => void raven.tabs.zoom(id, 0)))
$('menu').addEventListener('click', () => void raven.chrome.openMenu())
$('add-extension').addEventListener('click', async () => {
  const button = $<HTMLButtonElement>('add-extension')
  button.disabled = true
  button.textContent = '⏳ Installing…'
  try {
    const ext = await raven.extensions.install(activeTab()?.url ?? '')
    button.textContent = ext.error ? '⚠️ Installed with problems' : `✅ ${ext.name} added`
  } catch (err) {
    button.textContent = '⚠️ Failed'
    button.title = err instanceof Error ? err.message : String(err)
  }
  setTimeout(() => {
    button.disabled = false
    button.textContent = '🧩 Add to Raven'
    button.title = ''
  }, 3500)
})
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

// ---------- commands from keyboard shortcuts / the ⋮ menu (handled in main)

raven.chrome.onCommand((command) => {
  if (command === 'focus-address') {
    if (activeTab()?.isNewTab) $('newtab-input').focus()
    else address.focus()
  } else if (command === 'find') openFind()
  else openHub(command)
})

// ---------- height: tell main how tall the toolbar area is (bars come and go)

new ResizeObserver(() => {
  const h = Math.round($('chrome').getBoundingClientRect().height)
  document.documentElement.style.setProperty('--chrome-h', `${h}px`)
  void raven.chrome.setHeight(h)
}).observe($('chrome'))

// ---------- favorites bar

function renderBookmarks(): void {
  const bar = $('bookmarks')
  bar.hidden = !settings?.bookmarksBar
  if (bar.hidden) return
  const favs = settings?.favorites ?? []
  if (!favs.length) {
    bar.replaceChildren(el('span', 'empty', 'Press ☆ or Ctrl+D to add the page you are on.'))
    return
  }
  bar.replaceChildren(
    ...favs.map((fav) => {
      const a = el('a')
      a.href = fav.url
      a.title = `${fav.title}\n${fav.url}`
      a.addEventListener('click', (e) => {
        e.preventDefault()
        openUrl(fav.url, e)
      })
      a.addEventListener('auxclick', (e) => {
        if (e.button === 1) {
          e.preventDefault()
          void raven.tabs.create(fav.url)
        }
      })
      const name = fav.title || hostname(fav.url)
      const dot = el('span', 'dot', name.charAt(0).toUpperCase())
      if (fav.icon) {
        const img = el('img')
        img.src = fav.icon
        img.alt = ''
        img.addEventListener('error', () => img.replaceWith(dot))
        a.append(img)
      } else a.append(dot)
      a.append(el('span', '', name))
      return a
    })
  )
}

// ---------- "Save password?" bar

raven.passwords.onOffer((offer) => {
  $('infobar').hidden = !offer
  if (!offer) return
  const who = offer.username ? ` for ${offer.username}` : ''
  $('infobar-text').textContent = offer.update
    ? `Update the saved password${who} on ${offer.host}?`
    : `Save the password${who} on ${offer.host} in Raven?`
  $('pw-save').textContent = offer.update ? 'Update' : 'Save'
})
$('pw-save').addEventListener('click', () => void raven.passwords.decide('save'))
$('pw-never').addEventListener('click', () => void raven.passwords.decide('never'))
$('pw-dismiss').addEventListener('click', () => void raven.passwords.decide('dismiss'))

// ---------- downloads (toolbar button + panel)

let downloadList: DownloadInfo[] = []
let seenDone = new Set<string>()

function renderDownloadButton(): void {
  const button = $('downloads-btn')
  button.hidden = downloadList.length === 0
  const running = downloadList.filter((d) => d.state === 'progressing' || d.state === 'paused')
  const total = running.reduce((n, d) => n + d.total, 0)
  const received = running.reduce((n, d) => n + d.received, 0)
  button.style.setProperty('--p', running.length && total ? String(received / total) : '0')
  button.title = running.length ? `Downloading ${running.length} file${running.length === 1 ? '' : 's'} (Ctrl+J)` : 'Downloads (Ctrl+J)'
  // Bounce once when a download finishes.
  const finished = downloadList.filter((d) => d.state === 'completed' && !seenDone.has(d.id))
  if (finished.length) {
    button.classList.remove('done')
    void button.offsetWidth
    button.classList.add('done')
  }
  seenDone = new Set(downloadList.filter((d) => d.state === 'completed').map((d) => d.id))
}

function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let n = bytes / 1024
  let i = 0
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024
    i++
  }
  return `${n.toFixed(n < 10 ? 1 : 0)} ${units[i]}`
}

function renderDownloads(): void {
  if ($('downloads').closest<HTMLElement>('.panel')!.hidden) return
  $('downloads').replaceChildren(
    ...(downloadList.length
      ? downloadList.map((d) => {
          const li = el('li', d.state === 'cancelled' || d.state === 'interrupted' ? 'gone' : '')
          const text = el('div', 'grow')
          const status = {
            progressing: d.total ? `${size(d.received)} of ${size(d.total)}` : size(d.received),
            paused: `Paused · ${size(d.received)}${d.total ? ` of ${size(d.total)}` : ''}`,
            completed: `${size(d.total || d.received)} · ${hostname(d.url)}`,
            cancelled: 'Cancelled',
            interrupted: 'Failed or interrupted'
          }[d.state]
          text.append(el('div', 'title', d.filename), el('div', 'sub', status))
          if (d.state === 'progressing' || d.state === 'paused') {
            const bar = el('div', 'bar')
            const fill = el('span')
            fill.style.width = d.total ? `${Math.round((d.received / d.total) * 100)}%` : '30%'
            bar.append(fill)
            text.append(bar)
          }
          const actions = el('div', 'actions')
          const button = (label: string, action: Parameters<typeof raven.downloads.act>[1]): void => {
            const b = el('button', '', label)
            b.addEventListener('click', () => void raven.downloads.act(d.id, action))
            actions.append(b)
          }
          if (d.state === 'completed') {
            button('Open', 'open')
            button('Show in folder', 'show')
          }
          if (d.state === 'progressing') button('Pause', 'pause')
          if (d.state === 'paused') button('Resume', 'resume')
          if (d.state === 'progressing' || d.state === 'paused') button('Cancel', 'cancel')
          if (d.state !== 'progressing' && d.state !== 'paused') {
            const remove = el('button', 'icon', '✕')
            remove.title = 'Remove from list'
            remove.addEventListener('click', () => void raven.downloads.act(d.id, 'remove'))
            actions.append(remove)
          }
          li.append(avatar(d.filename.split('.').pop() || d.filename), text, actions)
          return li
        })
      : [el('li', 'muted', 'Files you download will show up here.')])
  )
}

raven.downloads.onChange((list) => {
  downloadList = list
  renderDownloadButton()
  renderDownloads()
})
$('downloads-btn').addEventListener('click', () => openHub('downloads'))
$('clear-downloads').addEventListener('click', () => void raven.downloads.act('', 'clear'))

// ---------- passwords panel

let passwordEntries: SavedPassword[] = []

async function renderPasswords(): Promise<void> {
  const info = await raven.passwords.list()
  passwordEntries = info.entries
  $('pw-insecure').hidden = info.secure
  field.offerPasswords.checked = settings?.passwords.offerToSave ?? true
  drawPasswords()
  const never = settings?.passwords.neverSave ?? []
  $('never-save').replaceChildren(
    ...(never.length
      ? never.map((origin) => {
          const li = el('li')
          const text = el('div', 'grow', hostname(origin))
          const undo = el('button', '', 'Allow again')
          undo.addEventListener('click', () => {
            if (settings)
              void raven.settings.update({
                passwords: { ...settings.passwords, neverSave: settings.passwords.neverSave.filter((o) => o !== origin) }
              })
          })
          li.append(text, undo)
          return li
        })
      : [el('li', 'muted', 'No sites.')])
  )
}

function drawPasswords(): void {
  const q = $<HTMLInputElement>('pw-search').value.trim().toLowerCase()
  const shown = passwordEntries.filter((p) => !q || p.origin.toLowerCase().includes(q) || p.username.toLowerCase().includes(q))
  $('passwords').replaceChildren(
    ...(shown.length
      ? shown.map((p) => {
          const li = el('li')
          const text = el('div', 'grow')
          const secret = el('code', '', '••••••••')
          const sub = el('div', 'sub')
          sub.append(p.username || '(no username)', ' · ', secret)
          text.append(el('div', 'title', hostname(p.origin)), sub)
          const actions = el('div', 'actions')
          const show = el('button', '', 'Show')
          show.addEventListener('click', async () => {
            if (show.textContent === 'Hide') {
              secret.textContent = '••••••••'
              show.textContent = 'Show'
              return
            }
            secret.textContent = (await raven.passwords.reveal(p.id)) ?? '(could not decrypt)'
            show.textContent = 'Hide'
          })
          const copy = el('button', '', 'Copy')
          copy.addEventListener('click', async () => {
            const pw = await raven.passwords.reveal(p.id)
            if (pw === undefined) return
            await navigator.clipboard.writeText(pw)
            copy.textContent = 'Copied'
            setTimeout(() => (copy.textContent = 'Copy'), 1500)
          })
          const del = el('button', '', 'Delete')
          del.addEventListener('click', async () => {
            if (!confirm(`Delete the saved login for ${p.username || 'this account'} on ${hostname(p.origin)}?`)) return
            await raven.passwords.remove(p.id)
            void renderPasswords()
          })
          actions.append(show, copy, del)
          li.append(avatar(hostname(p.origin)), text, actions)
          return li
        })
      : [el('li', 'muted', q ? 'No matches.' : 'No saved passwords yet. Raven offers to save them when you sign in to a site.')])
  )
}
$('pw-search').addEventListener('input', drawPasswords)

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

// ---------- start page (work center)

const lang = navigator.language
function tick(): void {
  const now = new Date()
  $('clock').textContent = now.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })
  $('date').textContent = now.toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'long' })
}
tick()
setInterval(tick, 10_000)

function renderStart(): void {
  const engine = SEARCH_ENGINES.find((e) => e.id === settings?.searchEngine) ?? SEARCH_ENGINES[0]
  $<HTMLInputElement>('newtab-input').placeholder = `Search with ${engine.name} or enter address`
  renderFavorites()
  renderTasks()
  if (document.activeElement !== $('notes')) $<HTMLTextAreaElement>('notes').value = settings?.workspace.notes ?? ''
  void renderRecent()
}

$('newtab-search').addEventListener('submit', (e) => {
  e.preventDefault()
  const input = $<HTMLInputElement>('newtab-input')
  if (state.activeId !== null && input.value.trim()) void raven.tabs.navigate(state.activeId, input.value)
  input.value = ''
})

function hostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

function openUrl(url: string, e?: MouseEvent): void {
  if (state.activeId === null) return
  if (e && (e.ctrlKey || e.metaKey || e.button === 1)) void raven.tabs.create(url)
  else void raven.tabs.navigate(state.activeId, url)
}

function renderFavorites(): void {
  const tiles = (settings?.favorites ?? []).map((fav) => {
    const a = el('a', 'fav')
    a.href = fav.url
    a.title = fav.url
    a.addEventListener('click', (e) => {
      e.preventDefault()
      openUrl(fav.url, e)
    })
    a.addEventListener('auxclick', (e) => {
      if (e.button === 1) void raven.tabs.create(fav.url)
    })
    const tile = el('span', 'tile')
    const letter = (fav.title || hostname(fav.url)).trim().charAt(0).toUpperCase()
    if (fav.icon) {
      const img = el('img')
      img.src = fav.icon
      img.alt = ''
      img.addEventListener('error', () => tile.replaceChildren(letter))
      tile.append(img)
    } else tile.textContent = letter
    const remove = el('button', 'remove', '✕')
    remove.title = 'Remove'
    remove.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      void raven.favorites.remove(fav.url)
    })
    a.append(tile, el('span', 'name', fav.title || hostname(fav.url)), remove)
    return a
  })
  const add = el('button', 'fav')
  add.append(el('span', 'tile', '+'), el('span', 'name', 'Add site'))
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

// Tasks
const saveTasks = (tasks: Task[]): void => {
  if (settings) void raven.settings.update({ workspace: { ...settings.workspace, tasks } })
}
function renderTasks(): void {
  const tasks = settings?.workspace.tasks ?? []
  const open = tasks.filter((t) => !t.done).length
  $('task-count').textContent = tasks.length ? `${open}/${tasks.length}` : ''
  $('tasks').replaceChildren(
    ...tasks.map((task) => {
      const li = el('li', task.done ? 'done' : '')
      const box = el('input')
      box.type = 'checkbox'
      box.checked = task.done
      box.addEventListener('change', () => saveTasks(tasks.map((t) => (t.id === task.id ? { ...t, done: box.checked } : t))))
      const del = el('button', '', '✕')
      del.title = 'Delete'
      del.addEventListener('click', () => saveTasks(tasks.filter((t) => t.id !== task.id)))
      li.append(box, el('span', '', task.text), del)
      return li
    })
  )
}
$('task-form').addEventListener('submit', (e) => {
  e.preventDefault()
  const input = $<HTMLInputElement>('task-input')
  const text = input.value.trim()
  if (!text || !settings) return
  saveTasks([...settings.workspace.tasks, { id: crypto.randomUUID(), text, done: false }])
  input.value = ''
})

// Notes (saved a moment after you stop typing)
let notesTimer: ReturnType<typeof setTimeout> | undefined
$('notes').addEventListener('input', () => {
  clearTimeout(notesTimer)
  notesTimer = setTimeout(() => {
    if (settings) void raven.settings.update({ workspace: { ...settings.workspace, notes: $<HTMLTextAreaElement>('notes').value } })
  }, 600)
})

// Recent
function ago(time: number): string {
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto', style: 'short' })
  const s = (time - Date.now()) / 1000
  if (s > -60) return rtf.format(Math.round(s), 'second')
  if (s > -3600) return rtf.format(Math.round(s / 60), 'minute')
  if (s > -86400) return rtf.format(Math.round(s / 3600), 'hour')
  return rtf.format(Math.round(s / 86400), 'day')
}
async function renderRecent(): Promise<void> {
  const entries = await raven.history.list(12)
  if (!settings?.privacy.history) {
    $('recent').replaceChildren(el('li', 'muted', 'History is turned off in Settings.'))
    return
  }
  if (!entries.length) {
    $('recent').replaceChildren(el('li', 'muted', 'Pages you visit will show up here.'))
    return
  }
  $('recent').replaceChildren(
    ...entries.map((h) => {
      const li = el('li')
      const a = el('a')
      a.href = h.url
      a.title = h.url
      a.addEventListener('click', (e) => {
        e.preventDefault()
        openUrl(h.url, e)
      })
      let icon: HTMLElement = el('span', 'dot')
      if (h.favicon) {
        const img = el('img')
        img.src = h.favicon
        img.alt = ''
        img.addEventListener('error', () => img.replaceWith(el('span', 'dot')))
        icon = img
      }
      a.append(icon, el('span', 't', h.title || hostname(h.url)), el('span', 'when', ago(h.time)))
      li.append(a)
      return li
    })
  )
}
$('clear-history').addEventListener('click', async () => {
  await raven.history.clear()
  void renderRecent()
})

// Ask Raven
$('ask-form').addEventListener('submit', (e) => {
  e.preventDefault()
  const input = $<HTMLInputElement>('ask-input')
  const text = input.value.trim()
  if (!text) return
  void raven.assistant.askFromUi(text)
  input.value = ''
})

// ---------- hub: settings / accounts / extensions

type Section = 'settings' | 'downloads' | 'passwords' | 'accounts' | 'extensions'

function showSection(section: Section): void {
  for (const b of document.querySelectorAll<HTMLButtonElement>('.hub-nav [data-section]'))
    b.classList.toggle('active', b.dataset.section === section)
  for (const p of document.querySelectorAll<HTMLElement>('.panel[data-panel]')) p.hidden = p.dataset.panel !== section
  if (section === 'settings') void fillSettings()
  if (section === 'accounts') void renderAccounts()
  if (section === 'extensions') void renderExtensions()
  if (section === 'downloads') renderDownloads()
  if (section === 'passwords') void renderPasswords()
}

function openHub(section: Section): void {
  $('hub').hidden = false
  void raven.chrome.setPanelOpen(true)
  showSection(section)
}

function closeHub(): void {
  $('hub').hidden = true
  void raven.chrome.setPanelOpen(false)
}

for (const b of document.querySelectorAll<HTMLButtonElement>('.hub-nav [data-section]'))
  b.addEventListener('click', () => showSection(b.dataset.section as Section))
$('close-hub').addEventListener('click', closeHub)
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('hub').hidden) closeHub()
})

// Accounts
function avatar(text: string): HTMLElement {
  return el('span', 'avatar', text.charAt(0).toUpperCase())
}

async function renderAccounts(): Promise<void> {
  $('accounts').replaceChildren(el('li', 'muted', 'Loading…'))
  const info = await raven.accounts.list()
  $('accounts').replaceChildren(
    ...(info.signedIn.length
      ? info.signedIn.map((a) => {
          const li = el('li')
          const text = el('div', 'grow')
          text.append(el('div', 'title', a.service), el('div', 'sub', a.user ? a.user : `Signed in on ${a.domain}`))
          const open = el('button', '', 'Open')
          open.addEventListener('click', () => {
            closeHub()
            void raven.tabs.create(a.url)
          })
          const out = el('button', '', 'Sign out')
          out.addEventListener('click', async () => {
            out.disabled = true
            out.textContent = 'Signing out…'
            await raven.accounts.signOut(a.domain)
            void renderAccounts()
          })
          li.append(avatar(a.service), text, open, out)
          return li
        })
      : [el('li', 'muted', "You're not signed in to any known service.")])
  )
  $('sites').replaceChildren(
    ...(info.others.length
      ? info.others.map((s) => {
          const li = el('li')
          const text = el('div', 'grow')
          text.append(el('div', '', s.domain), el('div', 'sub', `${s.cookies} cookie${s.cookies === 1 ? '' : 's'}`))
          const clear = el('button', '', 'Delete data')
          clear.addEventListener('click', async () => {
            clear.disabled = true
            await raven.accounts.signOut(s.domain)
            li.remove()
          })
          li.append(avatar(s.domain), text, clear)
          return li
        })
      : [el('li', 'muted', 'No other site is storing data.')])
  )
}
$('refresh-accounts').addEventListener('click', () => void renderAccounts())

// Extensions
async function renderExtensions(): Promise<void> {
  const list = await raven.extensions.list()
  $('extensions').replaceChildren(
    ...(list.length
      ? list.map((x) => {
          const li = el('li')
          if (x.icon) {
            const img = el('img')
            img.src = x.icon
            img.alt = ''
            li.append(img)
          } else li.append(avatar(x.name))
          const text = el('div', 'grow')
          text.append(el('div', 'title', `${x.name} `), el('div', 'sub', `${x.version} · ${x.source === 'store' ? 'Chrome Web Store' : 'Folder'} · ${x.description}`))
          if (x.error) text.append(el('div', 'err', x.error))
          const sw = el('label', 'switch')
          sw.title = x.enabled ? 'Turn off' : 'Turn on'
          const box = el('input')
          box.type = 'checkbox'
          box.checked = x.enabled
          box.addEventListener('change', async () => {
            await raven.extensions.setEnabled(x.id, box.checked)
            void renderExtensions()
          })
          sw.append(box, el('span'))
          const remove = el('button', '', 'Remove')
          remove.addEventListener('click', async () => {
            await raven.extensions.remove(x.id)
            void renderExtensions()
          })
          li.append(text, sw, remove)
          return li
        })
      : [el('li', 'muted', 'No extensions yet.')])
  )
}

async function install(work: () => Promise<unknown>): Promise<void> {
  const status = $('ext-status')
  status.textContent = 'Installing…'
  try {
    const ext = (await work()) as { name: string; error?: string } | null
    status.textContent = ext ? (ext.error ? `Installed ${ext.name}, but it couldn't start: ${ext.error}` : `✅ ${ext.name} installed`) : ''
  } catch (err) {
    status.textContent = `⚠️ ${err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err)}`
  }
  void renderExtensions()
}
$('ext-form').addEventListener('submit', (e) => {
  e.preventDefault()
  const input = $<HTMLInputElement>('ext-input')
  if (!input.value.trim()) return
  void install(() => raven.extensions.install(input.value.trim())).then(() => (input.value = ''))
})
$('ext-folder').addEventListener('click', () => void install(() => raven.extensions.loadFolder()))
$('open-store').addEventListener('click', (e) => {
  e.preventDefault()
  closeHub()
  void raven.tabs.create('https://chromewebstore.google.com/')
})

// Settings
const field = {
  theme: $<HTMLSelectElement>('s-theme'),
  accent: $<HTMLInputElement>('s-accent'),
  homepage: $<HTMLInputElement>('s-homepage'),
  search: $<HTMLSelectElement>('s-search'),
  gpc: $<HTMLInputElement>('s-gpc'),
  history: $<HTMLInputElement>('s-history'),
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
  instructions: $<HTMLTextAreaElement>('s-instructions'),
  startup: $<HTMLSelectElement>('s-startup'),
  bookmarksBar: $<HTMLInputElement>('s-bookmarks-bar'),
  askDownload: $<HTMLInputElement>('s-ask-download'),
  offerPasswords: $<HTMLInputElement>('s-offer-passwords')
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
  field.history.checked = s.privacy.history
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
    ? 'A key is available (saved keys are encrypted with your OS keychain).'
    : `No key saved for ${provider?.name ?? 'this provider'}. You can also paste it in Raven's chat.`
  field.length.value = s.ai.replyLength
  field.memory.value = String(s.ai.memory)
  if (!field.memory.value) field.memory.value = '12'
  field.instructions.value = s.ai.customInstructions
  field.startup.value = s.startup
  field.bookmarksBar.checked = s.bookmarksBar
  field.askDownload.checked = s.downloads.askWhereToSave
  field.offerPasswords.checked = s.passwords.offerToSave
}

/** Save a setting when a field changes. `patch` builds the change from the current settings. */
function bind(input: HTMLElement, patch: (s: Settings) => Partial<Settings>): void {
  input.addEventListener('change', () => {
    if (settings) void raven.settings.update(patch(settings))
  })
}

bind(field.theme, () => ({ theme: field.theme.value as Settings['theme'] }))
bind(field.accent, () => ({ accentColor: field.accent.value }))
bind(field.homepage, () => ({ homepage: field.homepage.value.trim() }))
bind(field.search, () => ({ searchEngine: field.search.value }))
bind(field.gpc, (s) => ({ privacy: { ...s.privacy, sendGPC: field.gpc.checked } }))
bind(field.history, (s) => ({ privacy: { ...s.privacy, history: field.history.checked } }))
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
// Switching provider also picks that provider's first model, since models don't carry over.
field.provider.addEventListener('change', async () => {
  if (!settings || !field.provider.value) return
  const provider = (await raven.ai.providers()).find((p) => p.id === field.provider.value)
  const model = provider?.models.includes(settings.ai.model) ? settings.ai.model : (provider?.models[0] ?? settings.ai.model)
  void raven.settings.update({ ai: { ...settings.ai, provider: field.provider.value, model } })
})
bind(field.model, (s) => ({ ai: { ...s.ai, model: field.model.value } }))
bind(field.length, (s) => ({ ai: { ...s.ai, replyLength: field.length.value as Settings['ai']['replyLength'] } }))
bind(field.memory, (s) => ({ ai: { ...s.ai, memory: Number(field.memory.value) } }))
bind(field.instructions, (s) => ({ ai: { ...s.ai, customInstructions: field.instructions.value } }))
bind(field.startup, () => ({ startup: field.startup.value as Settings['startup'] }))
bind(field.bookmarksBar, () => ({ bookmarksBar: field.bookmarksBar.checked }))
bind(field.askDownload, (s) => ({ downloads: { ...s.downloads, askWhereToSave: field.askDownload.checked } }))
bind(field.offerPasswords, (s) => ({ passwords: { ...s.passwords, offerToSave: field.offerPasswords.checked } }))

$('s-key-save').addEventListener('click', async () => {
  const key = field.key.value.trim()
  if (!key || !settings) return
  if (settings.ai.provider === 'claude' && !key.startsWith('sk-ant-')) {
    field.keyStatus.textContent = "That isn't an Anthropic key. Claude keys start with sk-ant- (create one at console.anthropic.com)."
    return
  }
  if (settings.ai.provider === 'gemini' && !/^(AIza|AQ\.)/.test(key)) {
    field.keyStatus.textContent = "That isn't a Google key. Gemini keys start with AIza or AQ. (create one at aistudio.google.com)."
    return
  }
  if (settings.ai.provider === 'deepseek' && (!key.startsWith('sk-') || key.startsWith('sk-ant-'))) {
    field.keyStatus.textContent = "That isn't a DeepSeek key. DeepSeek keys start with sk- (create one at platform.deepseek.com)."
    return
  }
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

// ---------- boot

raven.settings.onChange((s) => {
  settings = s
  applyTheme(s)
  render()
  if (!$('newtab').hidden) renderStart()
  if (!$('hub').hidden && !document.querySelector<HTMLElement>('[data-panel="settings"]')!.hidden) void fillSettings()
  if (!$('hub').hidden && !document.querySelector<HTMLElement>('[data-panel="passwords"]')!.hidden) {
    field.offerPasswords.checked = s.passwords.offerToSave
    void renderPasswords()
  }
})
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (settings) applyTheme(settings)
})

void (async () => {
  settings = await raven.settings.get()
  applyTheme(settings)
  state = await raven.tabs.state()
  render()
  downloadList = await raven.downloads.list()
  seenDone = new Set(downloadList.filter((d) => d.state === 'completed').map((d) => d.id))
  renderDownloadButton()
})()
