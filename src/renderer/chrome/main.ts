// Raven's window UI: tab strip, toolbar, bars under it, find in page, and start-up.
// The start page lives in startPage.ts, the ⋮ hub (settings and panels) in panels.ts and settings.ts.
import type { TabGroup, TabInfo, UpdateInfo } from '@shared/types'
import { applyTheme } from '../applyTheme'
import { localize, t } from '../i18n'
import { hydrateIcons, icon } from '../icons'
import logoUrl from '../logo.svg'
import { playIntro } from './intro'
import { $, activeTab, app, el, hostname, openUrl, raven, sessionGet, sessionSet } from './dom'
import { closeHub, loadDownloads, openHub, refreshPanels, toggleHub } from './panels'
import { applyBackground, renderStart } from './startPage'
import { checkNews } from './news'
import { startTour } from './tour'

const address = $<HTMLInputElement>('address')
document.documentElement.classList.add(`platform-${raven.platform}`)
localize()
hydrateIcons()

/** Chrome Web Store extension page -> its id. */
const storeId = (url: string): string | undefined =>
  url.match(/^https:\/\/(?:chromewebstore\.google\.com\/detail\/(?:[^/]+\/)?|chrome\.google\.com\/webstore\/detail\/(?:[^/]+\/)?)([a-p]{32})/)?.[1]

// ---------- tabs + toolbar

/** The 4 tabs you used last (not the one in front), newest first: they get a fading underline. */
const RECENT_STRENGTH = [1, 0.7, 0.45, 0.25]

// ---------- what is being dragged along the strip follows the cursor; the rest slides out of its way

interface Held {
  /** The strip's elements that are being dragged (one tab, or a group's label and tabs). */
  is: (node: HTMLElement) => boolean
  /** Where on them they were grabbed, from their left edge. */
  grab: number
  /** The pointer now. */
  x: number
}
let held: Held | undefined
const heldNodes = (): HTMLElement[] => (held ? ([...$('tabs').children] as HTMLElement[]).filter(held.is) : [])

/** Puts the held elements under the cursor, without leaving the strip. */
function placeHeld(): void {
  const nodes = heldNodes()
  if (!held || !nodes.length) return
  const strip = $('tabs').getBoundingClientRect()
  const first = nodes[0]
  const last = nodes.at(-1)!
  const width = Math.abs(last.offsetLeft - first.offsetLeft) + (last.offsetLeft < first.offsetLeft ? first : last).offsetWidth
  const slot = strip.left + Math.min(first.offsetLeft, last.offsetLeft)
  const left = Math.max(strip.left, Math.min(held.x - held.grab, strip.right - width))
  for (const node of nodes) {
    node.classList.add('held')
    node.style.transform = `translateX(${left - slot}px)`
  }
}

/** Starts (or keeps) dragging the elements matching `is`; `down` is where they were pressed. */
function hold(is: Held['is'], down: PointerEvent, e: PointerEvent): void {
  if (!held) {
    const nodes = ([...$('tabs').children] as HTMLElement[]).filter(is)
    if (!nodes.length) return
    held = { is, grab: down.clientX - Math.min(...nodes.map((n) => n.getBoundingClientRect().left)), x: e.clientX }
  }
  held.x = e.clientX
  placeHeld()
}

/** Let go: whatever was held settles into its place. */
function release(): void {
  const nodes = heldNodes()
  held = undefined
  for (const node of nodes) {
    const from = node.style.transform
    node.style.transform = ''
    node.classList.remove('held')
    if (from) node.animate([{ transform: from }, { transform: 'none' }], { duration: 140, easing: 'ease-out' })
  }
}

function renderTabs(): void {
  const recent = app.state.tabs
    .filter((t) => t.id !== app.state.activeId && t.leftAt)
    .sort((a, b) => b.leftAt! - a.leftAt!)
    .slice(0, RECENT_STRENGTH.length)
    .map((t) => t.id)
  const nodes: HTMLElement[] = []
  let lastGroup: number | undefined
  for (const tab of app.state.tabs) {
    const group = app.state.groups.find((g) => g.id === tab.group)
    if (group && group.id !== lastGroup) nodes.push(groupChip(group))
    lastGroup = group?.id
    // A collapsed group shows only its label (and the tab in front, if it's one of them).
    if (group?.collapsed && tab.id !== app.state.activeId) continue
    nodes.push(tabItem(tab, group))
  }
  const key = (node: HTMLElement): string => node.dataset.id ?? `group-${node.dataset.group}`
  const before = new Map([...$('tabs').children].map((n) => [key(n as HTMLElement), (n as HTMLElement).offsetLeft]))
  $('tabs').replaceChildren(...nodes)
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    for (const node of nodes) {
      const from = before.get(key(node))
      const delta = from === undefined || held?.is(node) ? 0 : from - node.offsetLeft
      if (delta) node.animate([{ transform: `translateX(${delta}px)` }, { transform: 'none' }], { duration: 160, easing: 'ease-out' })
    }
  placeHeld()
  // One line over each group: mark where it begins and ends.
  const grouped = nodes.filter((n) => n.dataset.id && n.classList.contains('grouped'))
  for (const node of grouped) {
    const previous = node.previousElementSibling as HTMLElement | null
    const next = node.nextElementSibling as HTMLElement | null
    node.classList.toggle('group-first', !previous?.classList.contains('grouped') || previous.dataset.in !== node.dataset.in)
    node.classList.toggle('group-last', !next?.classList.contains('grouped') || next.dataset.in !== node.dataset.in)
  }

  function tabItem(tab: TabInfo, group: TabGroup | undefined): HTMLElement {
      const classes = ['tab', tab.id === app.state.activeId && 'active', tab.loading && 'loading', tab.asleep && 'asleep']
      const item = el('div', classes.filter(Boolean).join(' '))
      item.setAttribute('role', 'tab')
      item.dataset.id = String(tab.id)
      if (app.state.split && (app.state.split.left === tab.id || app.state.split.right === tab.id)) item.classList.add('split')
      if (group) {
        item.classList.add('grouped')
        item.dataset.in = String(group.id)
        item.style.setProperty('--group', group.color)
      }
      item.addEventListener('contextmenu', (e) => {
        e.preventDefault()
        void raven.tabs.menu(tab.id)
      })
      const rank = recent.indexOf(tab.id)
      if (rank >= 0) {
        item.classList.add('recent')
        item.style.setProperty('--recent', String(RECENT_STRENGTH[rank]))
      }
      item.title = tab.asleep ? t('tab.sleeping', { title: tab.title }) : tab.title

      let favicon: HTMLElement
      const src = tab.isNewTab ? logoUrl : tab.loading ? undefined : tab.favicon
      if (src) {
        favicon = el('img')
        ;(favicon as HTMLImageElement).src = src
      } else favicon = el('span', 'dot')

      const close = el('button', 'icon close')
      close.append(icon('close', 14))
      close.title = `${t('tab.close')} (Ctrl+W)`
      close.addEventListener('mousedown', (e) => e.stopPropagation())
      close.addEventListener('click', () => void raven.tabs.close(tab.id))

      item.addEventListener('mousedown', (e) => {
        if (e.button === 1) void raven.tabs.close(tab.id)
        else if (e.button === 0) void raven.tabs.activate(tab.id)
      })
      item.append(favicon, el('span', 'title', tab.title), close)
      return item
  }
}

/** A group's label: click to collapse or expand, right-click for its menu. */
function groupChip(group: TabGroup): HTMLElement {
  const chip = el('button', `group-chip${group.collapsed ? ' collapsed' : ''}`, group.name)
  chip.type = 'button'
  chip.dataset.group = String(group.id)
  chip.style.setProperty('--group', group.color)
  chip.title = group.name || t('tabMenu.group')
  chip.setAttribute('aria-expanded', String(!group.collapsed))
  chip.addEventListener('click', () => {
    if (!draggedGroup) void raven.tabs.updateGroup(group.id, { collapsed: !group.collapsed })
  })
  chip.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    void raven.tabs.groupMenu(group.id)
  })
  return chip
}

// The name box sits over the group's label, outside the strip, which is redrawn all the time.
let nameBox: HTMLInputElement | undefined
function askGroupName(groupId: number): void {
  nameBox?.remove()
  const chip = $('tabs').querySelector<HTMLElement>(`[data-group="${groupId}"]`)
  const group = app.state.groups.find((g) => g.id === groupId)
  if (!chip || !group) return
  const input = el('input', 'group-name')
  nameBox = input
  input.value = group.name
  input.maxLength = 40
  input.placeholder = t('tabMenu.group')
  input.style.left = `${Math.min(chip.getBoundingClientRect().left, window.innerWidth - 180)}px`
  const done = (save: boolean): void => {
    if (nameBox !== input) return
    nameBox = undefined
    input.remove()
    if (save) void raven.tabs.updateGroup(groupId, { name: input.value })
  }
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') done(true)
    if (e.key === 'Escape') done(false)
  })
  input.addEventListener('blur', () => done(true))
  $('chrome').append(input)
  input.focus()
  input.select()
}
// The group may have just been made: wait for the strip to show it.
raven.tabs.onRenameGroup((id) => setTimeout(() => askGroupName(id), 50))

// ---------- drag a tab along the strip to reorder it, or out of the toolbar to move it to another window
// Pointer events rather than HTML drag and drop: pressing a tab activates it, which redraws
// the strip, and a native drag can't survive its element being replaced.

/** The horizontal middle of something in the strip, where it will be once it stops sliding. */
const middleOf = (from: HTMLElement, to = from): number =>
  $('tabs').getBoundingClientRect().left + (from.offsetLeft + from.offsetWidth / 2 + to.offsetLeft + to.offsetWidth / 2) / 2
const passedBy = (x: number, middle: number): boolean => (document.documentElement.dir === 'rtl' ? x < middle : x > middle)

// Dragging a group's label moves the whole group.
let draggedGroup = false
$('tabs').addEventListener('pointerdown', (down) => {
  draggedGroup = false
  const chip = (down.target as HTMLElement).closest<HTMLElement>('.group-chip')
  if (down.button !== 0 || !chip) return
  const id = Number(chip.dataset.group)
  const move = (e: PointerEvent): void => {
    if (!draggedGroup && Math.abs(e.clientX - down.clientX) < 6) return
    if (!draggedGroup) $('tabs').setPointerCapture(down.pointerId)
    draggedGroup = true
    hold((node) => node.dataset.group === String(id) || node.dataset.in === String(id), down, e)
    // The rest of the strip as blocks: each other tab, or each other group as a whole.
    const blocks: { group: number | undefined; tabs: number; nodes: HTMLElement[] }[] = []
    for (const node of $('tabs').children as HTMLCollectionOf<HTMLElement>) {
      const group = Number(node.dataset.group ?? node.dataset.in) || undefined
      if (group === id) continue
      let block = blocks.at(-1)
      if (!block || group === undefined || block.group !== group) {
        block = { group, tabs: group === undefined ? 1 : app.state.tabs.filter((t) => t.group === group).length, nodes: [] }
        blocks.push(block)
      }
      block.nodes.push(node)
    }
    const index = blocks.filter((b) => passedBy(e.clientX, middleOf(b.nodes[0], b.nodes.at(-1)))).reduce((n, b) => n + b.tabs, 0)
    void raven.tabs.moveGroup(id, index)
  }
  const stop = (): void => {
    release()
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', stop)
    window.removeEventListener('pointercancel', stop)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', stop)
  window.addEventListener('pointercancel', stop)
})

$('tabs').addEventListener('pointerdown', (down) => {
  const pressed = (down.target as HTMLElement).closest<HTMLElement>('.tab')
  if (down.button !== 0 || !pressed || (down.target as HTMLElement).closest('.close')) return
  const id = Number(pressed.dataset.id)
  let dragging = false
  /** Dragged clear of the tab strip: releasing there moves the tab to another window. */
  const outside = (e: PointerEvent): boolean => e.clientY < -30 || e.clientY > 90 || e.clientX < 0 || e.clientX > window.innerWidth
  let out = false
  /** Shows or hides the card that follows the cursor outside the strip. */
  const setOut = (value: boolean): void => {
    if (out === value) return
    out = value
    document.body.classList.toggle('tab-out', out)
    void raven.tabs.dragOut(out ? id : null)
  }
  const move = (e: PointerEvent): void => {
    // A few pixels of slack, so a click with a shaky hand stays a click.
    if (!dragging && Math.abs(e.clientX - down.clientX) < 6 && Math.abs(e.clientY - down.clientY) < 20) return
    // Keep getting events once the pointer leaves the window (the strip itself is never replaced).
    if (!dragging) $('tabs').setPointerCapture(down.pointerId)
    dragging = true
    setOut(outside(e))
    // Outside the strip the floating card takes over.
    if (outside(e)) return release()
    hold((node) => node.dataset.id === String(id), down, e)
    // The new position is just after the last visible tab whose middle the pointer has passed.
    const passed = [...$('tabs').querySelectorAll<HTMLElement>('.tab')].filter((tab) => Number(tab.dataset.id) !== id && passedBy(e.clientX, middleOf(tab)))
    const others = app.state.tabs.map((tab) => tab.id).filter((other) => other !== id)
    const last = passed.at(-1)
    const index = last ? others.indexOf(Number(last.dataset.id)) + 1 : 0
    if (app.state.tabs.findIndex((tab) => tab.id === id) !== index) void raven.tabs.move(id, index)
  }
  const stop = (e: PointerEvent): void => {
    setOut(false)
    release()
    if (dragging && e.type === 'pointerup' && outside(e)) void raven.tabs.detach(id, e.screenX, e.screenY)
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', stop)
    window.removeEventListener('pointercancel', stop)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', stop)
  window.addEventListener('pointercancel', stop)
})

function renderDivider(): void {
  const { split, activeId } = app.state
  const shown = !!split && (activeId === split.left || activeId === split.right)
  $('split-divider').hidden = !shown
  if (shown) $('split-divider').style.left = `calc(${split.ratio * 100}% - 4px)`
}

$('split-divider').addEventListener('pointerdown', (down) => {
  if (down.button !== 0) return
  const divider = $('split-divider')
  // Keep getting events while the pointer is over the pages.
  divider.setPointerCapture(down.pointerId)
  const move = (e: PointerEvent): void => void raven.tabs.splitRatio(e.clientX / window.innerWidth)
  const stop = (): void => {
    divider.removeEventListener('pointermove', move)
    divider.removeEventListener('lostpointercapture', stop)
  }
  divider.addEventListener('pointermove', move)
  divider.addEventListener('lostpointercapture', stop)
})
$('split-divider').addEventListener('dblclick', () => void raven.tabs.splitRatio(0.5))

function render(): void {
  renderTabs()
  renderDivider()
  const active = activeTab()
  $<HTMLButtonElement>('back').disabled = !active?.canGoBack
  $<HTMLButtonElement>('forward').disabled = !active?.canGoForward
  $<HTMLButtonElement>('remember').disabled = !active || !/^https?:/i.test(active.url)
  if (document.activeElement !== address) address.value = active?.url ?? ''
  document.title = active ? `${active.title} - RavenBrowser` : 'RavenBrowser'

  // The shield counts what Raven blocked here; a cookie banner rejected on an earlier visit counts too.
  const rejected = active?.bannersRejected || (active?.bannerRejectedAt ? 1 : 0)
  const blocked = active?.trackersBlocked ?? 0
  const shield = $<HTMLButtonElement>('shield')
  $('shield-count').textContent = String(rejected + blocked)
  shield.classList.toggle('active', rejected + blocked > 0)
  shield.disabled = !active || active.isNewTab
  shield.title = [t('shield.blocked', { count: blocked }), rejected ? t('shield.bannerRejected') : '', t('shield.details')]
    .filter(Boolean)
    .join(' · ')

  const zoom = $<HTMLButtonElement>('zoom')
  zoom.hidden = !active || active.zoom === 100
  zoom.textContent = `${active?.zoom ?? 100}%`

  $('add-extension').hidden = !storeId(active?.url ?? '')

  const isFav = !!active && !!app.settings?.favorites.some((f) => f.url === active.url)
  const star = $<HTMLButtonElement>('star')
  star.classList.toggle('on', isFav)
  star.disabled = !active || active.isNewTab
  star.title = `${t(isFav ? 'toolbar.removeFavorite' : 'toolbar.addFavorite')} (Ctrl+D)`

  renderBookmarks()

  const showStart = !!active?.isNewTab
  const wasHidden = $('newtab').hidden
  $('newtab').hidden = !showStart
  if (showStart && wasHidden) renderStart()
  else if (!showStart && !wasHidden) void applyBackground()
  // Landing on a new tab (opened, switched to, or Home): the cursor goes to the
  // search box so you can type right away.
  if (showStart && (wasHidden || active.id !== focusedNewTab)) setTimeout(() => $('newtab-input').focus(), 0)
  focusedNewTab = showStart ? active.id : null
}
let focusedNewTab: number | null = null

const withActive = (fn: (id: number) => void) => (): void => {
  if (app.state.activeId !== null) fn(app.state.activeId)
}

$('new-tab').addEventListener('click', () => void raven.tabs.create())
$('back').addEventListener('click', withActive((id) => void raven.tabs.back(id)))
$('forward').addEventListener('click', withActive((id) => void raven.tabs.forward(id)))
$('reload').addEventListener('click', withActive((id) => void raven.tabs.reload(id)))
$('home').addEventListener('click', () => {
  if (!activeTab()?.isNewTab) void raven.tabs.create()
})
$('star').addEventListener('click', () => void raven.favorites.toggleCurrent())
$('zoom').addEventListener('click', withActive((id) => void raven.tabs.zoom(id, 0)))
$('menu').addEventListener('click', () => void raven.chrome.openMenu())
$('shield').addEventListener('click', () => {
  const r = $('shield').getBoundingClientRect()
  void raven.chrome.openShieldMenu(r.left, r.bottom + 4)
})
$('add-extension').addEventListener('click', async () => {
  const button = $<HTMLButtonElement>('add-extension')
  const label = button.querySelector('span')!
  button.disabled = true
  label.textContent = t('common.installing')
  try {
    const ext = await raven.extensions.install(activeTab()?.url ?? '')
    label.textContent = ext.error ? t('extension.installedProblems') : t('extension.added', { name: ext.name })
  } catch (err) {
    label.textContent = t('extension.failed')
    button.title = err instanceof Error ? err.message : String(err)
  }
  setTimeout(() => {
    button.disabled = false
    label.textContent = t('toolbar.addToRaven')
    button.title = ''
  }, 3500)
})
$('address-form').addEventListener('submit', (e) => {
  e.preventDefault()
  if (app.state.activeId !== null && address.value.trim()) void raven.tabs.navigate(app.state.activeId, address.value)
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
  // Only real changes count, not the first state after the page (re)loads.
  const known = app.state.activeId !== null
  const switched = known && s.activeId !== app.state.activeId
  const opened = known && s.tabs.length > app.state.tabs.length
  app.state = s
  if (switched) {
    closeFind()
    $('site-box').hidden = true
    // A different tab: forget what was being typed for the previous one.
    if (document.activeElement === address) address.blur()
    $<HTMLInputElement>('newtab-input').value = ''
  }
  // Opening or switching to a tab shows that tab, not Settings or another panel.
  if (switched || opened) closeHub()
  render()
})

// ---------- drag a link or an image from a page onto the tab strip: it opens in a new tab;
// dropped on the start page, it opens there. Only web addresses are accepted.

function droppedUrl(e: DragEvent): string | undefined {
  const data = e.dataTransfer
  if (!data) return undefined
  const list = data.getData('text/uri-list')
  // Some pages only give the image as HTML: take the address from its src.
  const fromHtml = /<img[^>]+src=["']([^"']+)["']/i.exec(data.getData('text/html'))?.[1]
  const text = list.split(/\r?\n/).find((l) => l && !l.startsWith('#')) || fromHtml || data.getData('text/plain').trim()
  return /^https?:\/\/\S+$/i.test(text) ? text : undefined
}
const draggable = (e: DragEvent): boolean =>
  ['text/uri-list', 'text/plain', 'text/html'].some((t) => e.dataTransfer?.types.includes(t))

// The tab strip is the window's grab area (app-region: drag), and Windows doesn't deliver drops
// there. While something is being dragged over Raven's toolbar it stops being one ('dragging').
let dragTimer: ReturnType<typeof setTimeout> | undefined
const endDrag = (): void => document.body.classList.remove('dragging')
document.addEventListener('dragenter', (e) => {
  if (draggable(e)) document.body.classList.add('dragging')
})
document.addEventListener('dragover', (e) => {
  if (!draggable(e)) return
  document.body.classList.add('dragging')
  // No dragend arrives here when the drag started in a page: end it once the pointer is gone.
  clearTimeout(dragTimer)
  dragTimer = setTimeout(endDrag, 400)
  if ((e.target as HTMLElement).closest('input, textarea')) return
  e.preventDefault()
})
document.addEventListener('drop', (e) => {
  endDrag()
  if ((e.target as HTMLElement).closest('input, textarea')) return
  const url = droppedUrl(e)
  if (!url) return
  e.preventDefault()
  if ((e.target as HTMLElement).closest('#tabstrip')) void raven.tabs.create(url)
  else if (activeTab()?.isNewTab && app.state.activeId !== null) void raven.tabs.navigate(app.state.activeId, url)
})

// Commands from keyboard shortcuts and the ⋮ menu (both handled in the main process).
raven.chrome.onCommand((command) => {
  if (command === 'focus-address') {
    if (activeTab()?.isNewTab) $('newtab-input').focus()
    else address.focus()
  } else if (command === 'find') openFind()
  else toggleHub(command)
})

// Tell main how tall the toolbar area is: the page view starts below it, and bars come and go.
new ResizeObserver(() => {
  const h = Math.round($('chrome').getBoundingClientRect().height)
  document.documentElement.style.setProperty('--chrome-h', `${h}px`)
  void raven.chrome.setHeight(h)
}).observe($('chrome'))

// ---------- favorites bar

function renderBookmarks(): void {
  const bar = $('bookmarks')
  bar.hidden = !app.settings?.bookmarksBar
  if (bar.hidden) return
  const favs = app.settings?.favorites ?? []
  if (!favs.length) {
    bar.replaceChildren(el('span', 'empty', t('bookmarks.empty')))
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
  const key = offer.update ? (offer.username ? 'passwordBar.updateUser' : 'passwordBar.update') : offer.username ? 'passwordBar.saveUser' : 'passwordBar.save'
  $('infobar-text').textContent = t(key, { user: offer.username, host: offer.host })
  $('pw-save').textContent = t(offer.update ? 'passwordBar.updateButton' : 'common.save')
})
$('pw-save').addEventListener('click', () => void raven.passwords.decide('save'))
$('pw-never').addEventListener('click', () => void raven.passwords.decide('never'))
$('pw-dismiss').addEventListener('click', () => void raven.passwords.decide('dismiss'))

// ---------- updates: a bar when a new version is ready, status line in Settings

let updateDismissed = ''

function renderUpdate(info: UpdateInfo): void {
  const st = info.status
  const ready = st.state === 'ready' && st.version !== updateDismissed
  $('updatebar').hidden = !ready
  if (st.state === 'ready') $('updatebar-text').textContent = t('update.readyBar', { version: st.version })
  const text: Record<UpdateInfo['status']['state'], string> = {
    unsupported: st.state === 'unsupported' ? t(st.reason) : '',
    idle: '',
    checking: t('update.checking'),
    none: t('update.none'),
    downloading: st.state === 'downloading' ? t('update.downloading', { version: st.version, percent: st.percent }) : '',
    ready: st.state === 'ready' ? t('update.ready', { version: st.version }) : '',
    error: st.state === 'error' ? t('update.error', { message: st.message.split('\n')[0].slice(0, 120) }) : ''
  }
  $('s-update-status').textContent = `${t('update.version', { version: info.version })} ${text[st.state]}`
  $('s-update-check').hidden = st.state === 'unsupported' || st.state === 'checking' || st.state === 'downloading' || st.state === 'ready'
}

raven.updates.onChange(renderUpdate)
$('update-restart').addEventListener('click', () => void raven.updates.install())
// "Later" hides the bar for this version; it still installs when Raven quits.
$('update-later').addEventListener('click', async () => {
  const info = await raven.updates.info()
  if (info.status.state === 'ready') updateDismissed = info.status.version
  renderUpdate(info)
})
$('s-update-check').addEventListener('click', () => void raven.updates.check())
$('s-show-tour').addEventListener('click', () => startTour())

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
  if (app.state.activeId !== null) void raven.tabs.stopFind(app.state.activeId)
}

function find(forward: boolean): void {
  const text = findInput.value
  if (app.state.activeId === null) return
  if (!text) {
    void raven.tabs.stopFind(app.state.activeId)
    $('find-count').textContent = ''
    findInput.classList.remove('none')
    findText = ''
    return
  }
  void raven.tabs.find(app.state.activeId, text, forward, text === findText)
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

// ---------- start-up

raven.settings.onChange((s) => {
  app.settings = s
  applyTheme(s)
  render()
  if (!$('newtab').hidden) renderStart()
  refreshPanels()
})
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (app.settings) applyTheme(app.settings)
})

void (async () => {
  app.settings = await raven.settings.get()
  applyTheme(app.settings)
  // After a language change the page reloads: no logo animation again, and Settings stays open.
  const reopen = sessionGet('raven.reopen')
  // The tour's language picker reloads the page: the tour continues in the new language.
  const touring = sessionGet('raven.tour')
  // A window opened while Raven is already running starts straight away.
  const extra = location.search === '?extra'
  playIntro(app.settings.intro && !reopen && !touring && !extra)
  if (reopen === 'settings') openHub('settings')
  sessionSet('raven.reopen', null)
  sessionSet('raven.tour', null)
  // Fresh install: the tour starts once the logo animation is gone.
  if (touring || (!app.settings.tutorialDone && !reopen && !extra)) {
    const waitForIntro = (): void => {
      if (document.getElementById('intro')) setTimeout(waitForIntro, 150)
      else setTimeout(startTour, 300)
    }
    waitForIntro()
  }
  app.state = await raven.tabs.state()
  render()
  const update = await raven.updates.info()
  renderUpdate(update)
  checkNews(update.version)
  await loadDownloads()
})()
