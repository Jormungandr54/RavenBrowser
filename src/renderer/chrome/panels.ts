// The full-window hub: Settings, History, Downloads, Passwords, Accounts, Extensions.
// Opened from the gear button, the ⋮ menu or shortcuts; the same shortcut closes it again.
import type { DownloadInfo, HistoryEntry, PrivacyReport, SavedPassword } from '@shared/types'
import { locale, t, tNodes } from '../i18n'
import { icon } from '../icons'
import { $, app, avatar, el, hostname, openUrl, raven } from './dom'
import { renderNotes } from './notes'
import { fillSettings } from './settings'
import { renderSites } from './sites'

export type Section = 'notes' | 'settings' | 'history' | 'privacy' | 'downloads' | 'passwords' | 'accounts' | 'extensions'

const panelOpen = (section: Section): boolean =>
  !$('hub').hidden && !document.querySelector<HTMLElement>(`[data-panel="${section}"]`)!.hidden

// ---------- Settings submenu: one group (a heading and its fields) at a time

const settingsPanel = document.querySelector<HTMLElement>('[data-panel="settings"]')!
const subNav = el('div', 'hub-sub')
const groups: { id: string; box: HTMLElement; button: HTMLButtonElement }[] = []

/** Shows one group of Settings; the id is the heading's message key without "settings.". */
export function showSettingsGroup(id: string): void {
  for (const g of groups) {
    g.box.hidden = g.id !== id
    g.button.classList.toggle('active', g.id === id)
  }
}

// The groups come from the headings in index.html, so a new heading gets its own entry.
for (const heading of [...settingsPanel.querySelectorAll<HTMLElement>(':scope > h2')]) {
  const key = heading.dataset.i18n!
  const box = el('section', 'settings-group')
  heading.before(box)
  box.append(heading)
  while (box.nextElementSibling && box.nextElementSibling.tagName !== 'H2') box.append(box.nextElementSibling)
  const button = el('button')
  button.type = 'button'
  button.dataset.i18n = key
  const id = key.replace('settings.', '')
  button.addEventListener('click', () => showSettingsGroup(id))
  subNav.append(button)
  groups.push({ id, box, button })
}
document.querySelector('.hub-nav [data-section="settings"]')!.after(subNav)
showSettingsGroup(groups[0].id)

function showSection(section: Section): void {
  subNav.hidden = section !== 'settings'
  for (const b of document.querySelectorAll<HTMLButtonElement>('.hub-nav [data-section]'))
    b.classList.toggle('active', b.dataset.section === section)
  for (const p of document.querySelectorAll<HTMLElement>('.panel[data-panel]')) p.hidden = p.dataset.panel !== section
  $('settings-btn').classList.toggle('on', section === 'settings')
  if (section === 'settings') {
    void fillSettings()
    renderSites()
  }
  if (section === 'notes') void renderNotes()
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

export function closeHub(): void {
  if ($('hub').hidden) return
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
$('open-notes').addEventListener('click', () => openHub('notes'))
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('hub').hidden) closeHub()
})

/** Settings changed: redraw the panel that shows them, if it's open. */
export function refreshPanels(): void {
  if (panelOpen('settings')) {
    void fillSettings()
    renderSites()
  }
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
      ? new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-daysAgo, 'day')
      : new Date(time).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })
  return label.charAt(0).toUpperCase() + label.slice(1)
}

async function renderHistory(): Promise<void> {
  historyEntries = await raven.history.list(1000)
  drawHistory()
}

function drawHistory(): void {
  const list = $('history-list')
  if (!app.settings?.privacy.history) {
    list.replaceChildren(el('p', 'muted', t('history.off')))
    return
  }
  const q = $<HTMLInputElement>('history-search').value.trim().toLowerCase()
  const shown = historyEntries.filter((h) => !q || h.title.toLowerCase().includes(q) || h.url.toLowerCase().includes(q))
  if (!shown.length) {
    list.replaceChildren(el('p', 'muted', q ? t('common.noMatches') : t('history.empty')))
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
        const time = new Date(h.time).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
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
        remove.title = t('history.remove')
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
  if (!confirm(t('history.confirmClear'))) return
  await raven.history.clear()
  void renderHistory()
})

// ---------- privacy report

let report: PrivacyReport = { sites: [], banners: {} }

/** Plain words for what a page tried to load (Electron's resource types, kind.* texts). */
const kind = (type: string): string => {
  const text = t(`kind.${type}`)
  return text === `kind.${type}` ? type : text
}

const dateTime = (t: number): string =>
  new Date(t).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

async function renderPrivacy(): Promise<void> {
  report = await raven.privacy.report()
  drawPrivacy()
}

function drawPrivacy(): void {
  const list = $('privacy-list')
  const summary = $('privacy-summary')
  if (!app.settings?.privacy.history) {
    summary.replaceChildren()
    list.replaceChildren(el('p', 'muted', t('privacy.off')))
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
      [trackers, t('privacy.statBlocked')],
      [companies.size, t('privacy.statDomains')],
      [Object.keys(banners).length, t('privacy.statBanners')],
      [sites.length, t('privacy.statSites')]
    ].map(([n, label]) => {
      const box = el('div')
      box.append(el('strong', '', n.toLocaleString(locale)), el('span', '', String(label)))
      return box
    })
  )

  const q = $<HTMLInputElement>('privacy-search').value.trim().toLowerCase()
  const shown = sites.filter((s) => !q || s.site.includes(q) || s.destinations.some((d) => d.domain.includes(q) || d.hosts.some((h) => h.includes(q))))
  if (!shown.length) {
    list.replaceChildren(el('p', 'muted', q ? t('common.noMatches') : t('privacy.empty')))
    return
  }
  list.replaceChildren(
    ...shown.map((s) => {
      const card = el('details', 'site-report')
      const head = el('summary')
      const text = el('div', 'grow')
      const banner = banners[s.site]
      const parts = s.total
        ? [t('privacy.siteBlocked', { count: s.total }), t('privacy.trackingDomains', { count: s.destinations.length })]
        : [t('privacy.noTrackers')]
      if (banner) parts.push(banner.platform !== 'other' ? t('privacy.bannerRejectedBy', { platform: banner.platform }) : t('privacy.bannerRejected'))
      text.append(el('div', 'title', s.site), el('div', 'sub', parts.join(' · ')))
      head.append(avatar(s.site), text, el('span', 'when', dateTime(s.lastVisit)))
      card.append(head)

      const body = el('div', 'site-body')
      if (banner) {
        const row = el('div', 'banner-row')
        const when = dateTime(banner.time)
        const detail = banner.platform !== 'other' ? t('privacy.bannerDetailBy', { platform: banner.platform, date: when }) : t('privacy.bannerDetail', { date: when })
        row.append(icon('check', 14), el('span', '', detail))
        body.append(row)
      }
      if (s.destinations.length) {
        const table = el('table', 'dest')
        const thead = el('tr')
        thead.append(el('th', '', t('privacy.colWhere')), el('th', '', t('privacy.colWhat')), el('th', 'num', t('privacy.colBlocked')))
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
          tr.append(where, el('td', 'kinds', d.types.map(kind).join(', ')), el('td', 'num', String(d.count)))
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
  if (!confirm(t('privacy.confirmClear'))) return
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
  button.title = `${running.length ? t('downloads.downloading', { count: running.length }) : t('nav.downloads')} (Ctrl+J)`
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
          const progress = d.total ? t('downloads.progress', { received: size(d.received), total: size(d.total) }) : size(d.received)
          const status = {
            progressing: progress,
            paused: `${t('downloads.paused')} · ${progress}`,
            completed: `${size(d.total || d.received)} · ${hostname(d.url)}${d.risky ? ` · ${t('downloads.risky')}` : ''}`,
            cancelled: t('downloads.cancelled'),
            interrupted: t('downloads.failed')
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
            button(t('common.open'), 'open')
            button(t('downloads.showInFolder'), 'show')
          }
          if (d.state === 'progressing') button(t('downloads.pause'), 'pause')
          if (d.state === 'paused') button(t('downloads.resume'), 'resume')
          if (d.state === 'progressing' || d.state === 'paused') button(t('common.cancel'), 'cancel')
          if (d.state !== 'progressing' && d.state !== 'paused') {
            const remove = el('button', 'icon')
            remove.append(icon('close', 14))
            remove.title = t('downloads.removeFromList')
            remove.addEventListener('click', () => void raven.downloads.act(d.id, 'remove'))
            actions.append(remove)
          }
          li.append(avatar(d.filename.split('.').pop() || d.filename), text, actions)
          return li
        })
      : [el('li', 'muted', t('downloads.empty'))])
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
          const undo = el('button', '', t('passwords.allowAgain'))
          undo.addEventListener('click', () => {
            const s = app.settings
            if (s) void raven.settings.update({ passwords: { ...s.passwords, neverSave: s.passwords.neverSave.filter((o) => o !== origin) } })
          })
          li.append(el('div', 'grow', hostname(origin)), undo)
          return li
        })
      : [el('li', 'muted', t('passwords.noSites'))])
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
          sub.append(p.username || t('passwords.noUsername'), ' · ', secret)
          text.append(el('div', 'title', hostname(p.origin)), sub)
          const actions = el('div', 'actions')
          const show = el('button', '', t('passwords.show'))
          let shown = false
          show.addEventListener('click', async () => {
            if (shown) {
              secret.textContent = '••••••••'
              show.textContent = t('passwords.show')
              shown = false
              return
            }
            const pw = await raven.passwords.reveal(p.id)
            if (pw === undefined) return // cancelled at the sign-in prompt, or it couldn't be decrypted
            secret.textContent = pw
            show.textContent = t('passwords.hide')
            shown = true
          })
          const copy = el('button', '', t('passwords.copy'))
          copy.addEventListener('click', async () => {
            const pw = await raven.passwords.reveal(p.id)
            if (pw === undefined) return
            await navigator.clipboard.writeText(pw)
            copy.textContent = t('passwords.copied')
            setTimeout(() => (copy.textContent = t('passwords.copy')), 1500)
          })
          const del = el('button', '', t('common.delete'))
          del.addEventListener('click', async () => {
            if (!confirm(t('passwords.confirmDelete', { user: p.username || t('passwords.thisAccount'), site: hostname(p.origin) }))) return
            await raven.passwords.remove(p.id)
            void renderPasswords()
          })
          actions.append(show, copy, del)
          li.append(avatar(hostname(p.origin)), text, actions)
          return li
        })
      : [el('li', 'muted', q ? t('common.noMatches') : t('passwords.empty'))])
  )
}
$('pw-search').addEventListener('input', drawPasswords)

// ---------- accounts (sites you're signed in to)

async function renderAccounts(): Promise<void> {
  $('accounts').replaceChildren(el('li', 'muted', t('common.loading')))
  const info = await raven.accounts.list()
  $('accounts').replaceChildren(
    ...(info.signedIn.length
      ? info.signedIn.map((a) => {
          const li = el('li')
          const text = el('div', 'grow')
          text.append(el('div', 'title', a.service), el('div', 'sub', a.user ? a.user : t('accounts.signedInOn', { domain: a.domain })))
          const open = el('button', '', t('common.open'))
          open.addEventListener('click', () => {
            closeHub()
            void raven.tabs.create(a.url)
          })
          const out = el('button', '', t('accounts.signOut'))
          out.addEventListener('click', async () => {
            out.disabled = true
            out.textContent = t('accounts.signingOut')
            await raven.accounts.signOut(a.domain)
            void renderAccounts()
          })
          li.append(avatar(a.service), text, open, out)
          return li
        })
      : [el('li', 'muted', t('accounts.none'))])
  )
  $('sites').replaceChildren(
    ...(info.others.length
      ? info.others.map((s) => {
          const li = el('li')
          const text = el('div', 'grow')
          text.append(el('div', '', s.domain), el('div', 'sub', t('accounts.cookies', { count: s.cookies })))
          const clear = el('button', '', t('accounts.deleteData'))
          clear.addEventListener('click', async () => {
            clear.disabled = true
            await raven.accounts.signOut(s.domain)
            li.remove()
          })
          li.append(avatar(s.domain), text, clear)
          return li
        })
      : [el('li', 'muted', t('accounts.noOthers'))])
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
          const source = x.source === 'store' ? 'Chrome Web Store' : t('extensions.fromFolder')
          text.append(el('div', 'title', `${x.name} `), el('div', 'sub', `${x.version} · ${source} · ${x.description}`))
          if (x.error) text.append(el('div', 'err', x.error))
          const sw = el('label', 'switch')
          sw.title = t(x.enabled ? 'extensions.turnOff' : 'extensions.turnOn')
          const box = el('input')
          box.type = 'checkbox'
          box.checked = x.enabled
          box.addEventListener('change', async () => {
            await raven.extensions.setEnabled(x.id, box.checked)
            void renderExtensions()
          })
          sw.append(box, el('span'))
          const remove = el('button', '', t('common.remove'))
          remove.addEventListener('click', async () => {
            await raven.extensions.remove(x.id)
            void renderExtensions()
          })
          li.append(text, sw, remove)
          return li
        })
      : [el('li', 'muted', t('extensions.none'))])
  )
}

async function install(work: () => Promise<unknown>): Promise<void> {
  const status = $('ext-status')
  status.textContent = t('common.installing')
  try {
    const ext = (await work()) as { name: string; error?: string } | null
    status.textContent = ext
      ? ext.error
        ? t('extensions.installedBroken', { name: ext.name, error: ext.error })
        : t('extensions.installed', { name: ext.name })
      : ''
  } catch (err) {
    const error = err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err)
    status.textContent = t('extensions.installFailed', { error })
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
// "Open an extension in the {store} and press {button}…": the link and the bold label sit where each language puts them.
const storeLink = el('a', '', 'Chrome Web Store')
storeLink.href = '#'
$('ext-intro').replaceChildren(...tNodes('extensions.intro', { store: storeLink, button: el('b', '', t('toolbar.addToRaven')) }))
storeLink.addEventListener('click', (e) => {
  e.preventDefault()
  closeHub()
  void raven.tabs.create('https://chromewebstore.google.com/')
})
