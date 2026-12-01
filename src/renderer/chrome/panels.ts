// The full-window hub behind the ⋮ menu: Settings, Downloads, Passwords, Accounts, Extensions.
import type { DownloadInfo, SavedPassword } from '@shared/types'
import { $, app, avatar, el, hostname, raven } from './dom'
import { fillSettings } from './settings'

export type Section = 'settings' | 'downloads' | 'passwords' | 'accounts' | 'extensions'

const panelOpen = (section: Section): boolean =>
  !$('hub').hidden && !document.querySelector<HTMLElement>(`[data-panel="${section}"]`)!.hidden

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

export function openHub(section: Section): void {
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

/** Settings changed: redraw the panel that shows them, if it's open. */
export function refreshPanels(): void {
  if (panelOpen('settings')) void fillSettings()
  if (panelOpen('passwords')) void renderPasswords()
}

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
  if (!panelOpen('downloads')) return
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

/** Show downloads that were already running when the UI loaded. */
export async function loadDownloads(): Promise<void> {
  downloadList = await raven.downloads.list()
  seenDone = new Set(downloadList.filter((d) => d.state === 'completed').map((d) => d.id))
  renderDownloadButton()
}

// ---------- passwords

let passwordEntries: SavedPassword[] = []
const offerPasswords = $<HTMLInputElement>('s-offer-passwords')

offerPasswords.addEventListener('change', () => {
  const s = app.settings
  if (s) void raven.settings.update({ passwords: { ...s.passwords, offerToSave: offerPasswords.checked } })
})

async function renderPasswords(): Promise<void> {
  const info = await raven.passwords.list()
  passwordEntries = info.entries
  $('pw-insecure').hidden = info.secure
  offerPasswords.checked = app.settings?.passwords.offerToSave ?? true
  drawPasswords()
  const never = app.settings?.passwords.neverSave ?? []
  $('never-save').replaceChildren(
    ...(never.length
      ? never.map((origin) => {
          const li = el('li')
          const undo = el('button', '', 'Allow again')
          undo.addEventListener('click', () => {
            const s = app.settings
            if (s) void raven.settings.update({ passwords: { ...s.passwords, neverSave: s.passwords.neverSave.filter((o) => o !== origin) } })
          })
          li.append(el('div', 'grow', hostname(origin)), undo)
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

// ---------- accounts (sites you're signed in to)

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

// ---------- extensions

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
          const source = x.source === 'store' ? 'Chrome Web Store' : 'Folder'
          text.append(el('div', 'title', `${x.name} `), el('div', 'sub', `${x.version} · ${source} · ${x.description}`))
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
