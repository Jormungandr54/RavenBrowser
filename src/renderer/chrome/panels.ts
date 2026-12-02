// The full-window hub: Settings, History, Downloads, Passwords, Accounts, Extensions.
// Opened from the gear button, the ⋮ menu or shortcuts; the same shortcut closes it again.
import type { DownloadInfo, HistoryEntry, PrivacyReport, SavedPassword } from '@shared/types'
import { icon } from '../icons'
import { $, app, avatar, el, hostname, openUrl, raven } from './dom'
import { fillSettings } from './settings'

export type Section = 'settings' | 'history' | 'privacy' | 'downloads' | 'passwords' | 'accounts' | 'extensions'

const panelOpen = (section: Section): boolean =>
  !$('hub').hidden && !document.querySelector<HTMLElement>(`[data-panel="${section}"]`)!.hidden

function showSection(section: Section): void {
  for (const b of document.querySelectorAll<HTMLButtonElement>('.hub-nav [data-section]'))
    b.classList.toggle('active', b.dataset.section === section)
  for (const p of document.querySelectorAll<HTMLElement>('.panel[data-panel]')) p.hidden = p.dataset.panel !== section
  $('settings-btn').classList.toggle('on', section === 'settings')
  if (section === 'settings') void fillSettings()
  if (section === 'history') void renderHistory()
  if (section === 'privacy') void renderPrivacy()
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
  $('settings-btn').classList.remove('on')
  void raven.chrome.setPanelOpen(false)
}

/** Shortcuts and the gear button: open that page, or close the hub if it's already showing. */
export function toggleHub(section: Section): void {
  if (panelOpen(section)) closeHub()
  else openHub(section)
}

for (const b of document.querySelectorAll<HTMLButtonElement>('.hub-nav [data-section]'))
  b.addEventListener('click', () => showSection(b.dataset.section as Section))
$('hub-close').addEventListener('click', closeHub)
$('settings-btn').addEventListener('click', () => toggleHub('settings'))
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('hub').hidden) closeHub()
})

/** Settings changed: redraw the panel that shows them, if it's open. */
export function refreshPanels(): void {
  if (panelOpen('settings')) void fillSettings()
  if (panelOpen('passwords')) void renderPasswords()
}

// ---------- history

let historyEntries: HistoryEntry[] = []

/** "Today", "Yesterday" or the date, in the system language like the rest of the dates. */
function dayLabel(time: number): string {
  const day = new Date(time).setHours(0, 0, 0, 0)
  const daysAgo = Math.round((new Date().setHours(0, 0, 0, 0) - day) / 86_400_000)
  const label =
    daysAgo <= 1
      ? new Intl.RelativeTimeFormat(navigator.language, { numeric: 'auto' }).format(-daysAgo, 'day')
      : new Date(time).toLocaleDateString(navigator.language, { weekday: 'long', day: 'numeric', month: 'long' })
  return label.charAt(0).toUpperCase() + label.slice(1)
}

async function renderHistory(): Promise<void> {
  historyEntries = await raven.history.list(1000)
  drawHistory()
}

function drawHistory(): void {
  const list = $('history-list')
  if (!app.settings?.privacy.history) {
    list.replaceChildren(el('p', 'muted', 'History is turned off (Settings → Browsing).'))
    return
  }
  const q = $<HTMLInputElement>('history-search').value.trim().toLowerCase()
  const shown = historyEntries.filter((h) => !q || h.title.toLowerCase().includes(q) || h.url.toLowerCase().includes(q))
  if (!shown.length) {
    list.replaceChildren(el('p', 'muted', q ? 'No matches.' : 'Pages you visit will show up here.'))
    return
  }
  const groups = new Map<string, HistoryEntry[]>()
  for (const h of shown) {
    const label = dayLabel(h.time)
    groups.set(label, [...(groups.get(label) ?? []), h])
  }
  list.replaceChildren(
    ...[...groups].flatMap(([label, entries]) => {
      const ul = el('ul', 'list compact history')
      for (const h of entries) {
        const li = el('li')
        const link = el('a', 'grow')
        link.href = h.url
        link.title = h.url
        link.addEventListener('click', (e) => {
          e.preventDefault()
          openUrl(h.url, e)
          if (!(e.ctrlKey || e.metaKey)) closeHub()
        })
        link.addEventListener('auxclick', (e) => {
          if (e.button === 1) void raven.tabs.create(h.url)
        })
        const time = new Date(h.time).toLocaleTimeString(navigator.language, { hour: '2-digit', minute: '2-digit' })
        link.append(el('span', 'time', time))
        if (h.favicon) {
          const img = el('img')
          img.src = h.favicon
          img.alt = ''
          img.addEventListener('error', () => img.replaceWith(avatar(hostname(h.url))))
          link.append(img)
        } else link.append(avatar(hostname(h.url)))
        link.append(el('span', 'title', h.title || hostname(h.url)), el('span', 'sub', hostname(h.url)))
        const remove = el('button', 'icon')
        remove.title = 'Remove from history'
        remove.append(icon('close', 14))
        remove.addEventListener('click', async () => {
          await raven.history.remove(h.url)
          historyEntries = historyEntries.filter((x) => x.url !== h.url)
          drawHistory()
        })
        li.append(link, remove)
        ul.append(li)
      }
      return [el('h2', '', label), ul]
    })
  )
}

$('history-search').addEventListener('input', drawHistory)
$('clear-all-history').addEventListener('click', async () => {
  if (!confirm('Delete all history? This cannot be undone.')) return
  await raven.history.clear()
  void renderHistory()
})

// ---------- privacy report

let report: PrivacyReport = { sites: [], banners: {} }

/** Plain words for what a page tried to load (Electron's resource types). */
const KIND: Record<string, string> = {
  script: 'script',
  image: 'tracking pixel or image',
  xhr: 'data request',
  ping: 'ping',
  subFrame: 'embedded frame',
  stylesheet: 'style sheet',
  media: 'media',
  font: 'font',
  webSocket: 'live connection',
  object: 'plugin',
  cspReport: 'report',
  other: 'other'
}

const dateTime = (t: number): string =>
  new Date(t).toLocaleString(navigator.language, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

async function renderPrivacy(): Promise<void> {
  report = await raven.privacy.report()
  drawPrivacy()
}

function drawPrivacy(): void {
  const list = $('privacy-list')
  const summary = $('privacy-summary')
  if (!app.settings?.privacy.history) {
    summary.replaceChildren()
    list.replaceChildren(el('p', 'muted', 'The report is off because history is turned off (Settings → Browsing).'))
    return
  }
  // One row per site: sites with blocked trackers, plus sites where only a banner was rejected.
  const banners = report.banners
  const sites = [...report.sites]
  for (const [site, b] of Object.entries(banners))
    if (!sites.some((s) => s.site === site)) sites.push({ site, lastVisit: b.time, total: 0, destinations: [] })
  sites.sort((a, b) => b.lastVisit - a.lastVisit)

  const trackers = sites.reduce((n, s) => n + s.total, 0)
  const companies = new Set(sites.flatMap((s) => s.destinations.map((d) => d.domain)))
  summary.replaceChildren(
    ...[
      [String(trackers), 'ads and trackers blocked'],
      [String(companies.size), 'tracking domains stopped'],
      [String(Object.keys(banners).length), 'cookie banners rejected'],
      [String(sites.length), 'sites']
    ].map(([n, label]) => {
      const box = el('div')
      box.append(el('strong', '', n), el('span', '', label))
      return box
    })
  )

  const q = $<HTMLInputElement>('privacy-search').value.trim().toLowerCase()
  const shown = sites.filter((s) => !q || s.site.includes(q) || s.destinations.some((d) => d.domain.includes(q) || d.hosts.some((h) => h.includes(q))))
  if (!shown.length) {
    list.replaceChildren(el('p', 'muted', q ? 'No matches.' : 'Nothing blocked yet. Browse a little and come back.'))
    return
  }
  list.replaceChildren(
    ...shown.map((s) => {
      const card = el('details', 'site-report')
      const head = el('summary')
      const text = el('div', 'grow')
      const banner = banners[s.site]
      const parts = [s.total ? `${s.total} blocked · ${s.destinations.length} tracking domain${s.destinations.length === 1 ? '' : 's'}` : 'No trackers blocked']
      if (banner) parts.push(`cookie banner rejected${banner.platform !== 'other' ? ` (${banner.platform})` : ''}`)
      text.append(el('div', 'title', s.site), el('div', 'sub', parts.join(' · ')))
      head.append(avatar(s.site), text, el('span', 'when', dateTime(s.lastVisit)))
      card.append(head)

      const body = el('div', 'site-body')
      if (banner) {
        const row = el('div', 'banner-row')
        row.append(icon('check', 14), el('span', '', `Raven pressed "reject" on this site's cookie banner${banner.platform !== 'other' ? `, made with ${banner.platform}` : ''}, on ${dateTime(banner.time)}. The site remembers that choice.`))
        body.append(row)
      }
      if (s.destinations.length) {
        const table = el('table', 'dest')
        const thead = el('tr')
        thead.append(el('th', '', 'Where it was going'), el('th', '', 'What'), el('th', 'num', 'Blocked'))
        table.append(thead)
        for (const d of s.destinations) {
          const tr = el('tr')
          const where = el('td')
          where.append(el('div', 'domain', d.domain))
          const hosts = d.hosts.filter((h) => h !== d.domain)
          if (hosts.length) where.append(el('div', 'sub', hosts.join(', ')))
          const example = el('div', 'example', d.example)
          example.title = d.example
          where.append(example)
          tr.append(where, el('td', 'kinds', d.types.map((t) => KIND[t] ?? t).join(', ')), el('td', 'num', String(d.count)))
          table.append(tr)
        }
        body.append(table)
      }
      card.append(body)
      return card
    })
  )
}

$('privacy-search').addEventListener('input', drawPrivacy)
$('clear-privacy').addEventListener('click', async () => {
  if (!confirm('Clear the privacy report? Raven also forgets which sites it rejected cookie banners on.')) return
  await raven.privacy.clear()
  void renderPrivacy()
})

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
            completed: `${size(d.total || d.received)} · ${hostname(d.url)}${d.risky ? ' · ⚠ Can run programs, open with care' : ''}`,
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
            const remove = el('button', 'icon')
            remove.append(icon('close', 14))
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
            const pw = await raven.passwords.reveal(p.id)
            if (pw === undefined) return // cancelled at the sign-in prompt, or it couldn't be decrypted
            secret.textContent = pw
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
    status.textContent = ext ? (ext.error ? `Installed ${ext.name}, but it couldn't start: ${ext.error}` : `${ext.name} installed.`) : ''
  } catch (err) {
    status.textContent = `Couldn't install: ${err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err)}`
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
