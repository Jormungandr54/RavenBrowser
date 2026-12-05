import { type BrowserWindow, type WebContents, WebContentsView, shell } from 'electron'
import {
  CHROME_HEIGHT,
  GROUP_COLORS,
  IPC,
  SEARCH_ENGINES,
  SPLIT_GAP,
  type TabGroup,
  type TabInfo,
  type TabsState
} from '@shared/types'
import { preloadPath } from '../paths'
import { blockLog } from '../privacy/blockLog'
import { consentLog } from '../privacy/consentLog'
import { allowInsecure, failedUpgrade, insecureWarningPage } from '../privacy/https'
import { BROWSING_PARTITION } from '../privacy/session'
import { applyGoogleSignInFix } from '../privacy/userAgent'
import { settingsStore } from '../settings/store'
import { history } from './history'
import type { SavedSession } from './session'
import { canSleep, restoreFromSleep, saveForSleep, SLEEP_CHECK_MS, type SleepState } from './tabSleep'
import { t } from '../i18n'

export interface Tab {
  /** The window the tab is in now; it changes when the tab is dragged to another one. */
  owner: TabManager
  /** Raven's own tab id. Stable for the tab's life; the WebContents behind it is replaced when it sleeps. */
  id: number
  view: WebContentsView
  bannersRejected: number
  trackersBlocked: number
  /** Blocked requests on the current page, by host (for the shield menu). */
  blockedHosts: Map<string, number>
  /** Showing Raven's new tab page (drawn by the chrome UI) instead of a site. */
  isNewTab: boolean
  favicon?: string
  /** Id of its TabGroup in the owner window. */
  group?: number
  /** When the tab was last in front (ms since epoch). */
  lastActive: number
  /** When you last switched away from it; unset for tabs never used (opened in the background). */
  leftAt?: number
  /** Set while the tab is unloaded to save memory. */
  sleep?: SleepState
  /** The http URL we're warning about while the "no secure connection" page is shown. */
  insecureUrl?: string
}

const ZOOM_STEPS = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500]

export const pageWebPreferences = {
  partition: BROWSING_PARTITION,
  preload: preloadPath('page'),
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  webviewTag: false,
  spellcheck: false,
  // Run the page preload in iframes too, so cookie banners and login forms
  // inside frames are handled. Pages are sandboxed: this gives frames no Node.
  nodeIntegrationInSubFrames: true
}

/**
 * A page may only open popups, new tabs or other programs (mailto:, tel:) right
 * after the person clicked or pressed a key in it, the way browsers treat
 * "user activation". Without it a page could open windows or launch the mail app
 * on its own, with no one asking.
 */
const ACTIVATION_MS = 5000
const lastInput = new WeakMap<WebContents, number>()

function trackUserInput(wc: WebContents): void {
  if (lastInput.has(wc)) return
  lastInput.set(wc, 0)
  wc.on('input-event', (_e, input) => {
    if (input.type === 'mouseDown' || input.type === 'rawKeyDown' || input.type === 'keyDown' || input.type === 'touchStart')
      lastInput.set(wc, Date.now())
  })
}

/** Whether the person has clicked or pressed a key in this page in the last few seconds. */
const hasRecentInput = (wc: WebContents): boolean => Date.now() - (lastInput.get(wc) ?? 0) <= ACTIVATION_MS

/** Tab ids are unique across windows, so a tab keeps its id when it moves. */
let nextId = 1
let nextGroupId = 1

/**
 * Each tab is a WebContentsView placed under the chrome UI (tab strip + toolbar).
 * Websites run sandboxed, with context isolation and no Node access; the only
 * preload they get is the cookie-banner rejecter.
 */
export class TabManager {
  private tabs = new Map<number, Tab>()
  private order: number[] = []
  /** Groups of this window. Their tabs are always next to each other in `order`. */
  private groups = new Map<number, TabGroup>()
  private activeId: number | null = null
  private panelOpen = false
  /** The pair shown side by side, if any. */
  private split: TabsState['split']
  /** Recently closed tabs' URLs, newest last (for Ctrl+Shift+T). */
  private closed: string[] = []
  /** Height of the chrome UI above the page (grows with the bookmarks bar, info bars). */
  private chromeH = CHROME_HEIGHT
  /** The window is closing: its tabs are being torn down. */
  closing = false
  private broadcastTimer: ReturnType<typeof setTimeout> | undefined
  /** WebContents id -> tab id, for events that only know the WebContents (page preload, blocker). */
  private byContents = new Map<number, number>()

  /** Called after a tab is raised so overlays (the assistant) stay on top. */
  onTopViews: () => void = () => {}
  /** Called for every new page WebContents (tabs and popups): shortcuts, context menu. */
  onNewContents: (wc: WebContents) => void = () => {}
  /** Something the saved session depends on may have changed. */
  onChange: () => void = () => {}
  /** The last tab went away; returns true when the window is closing because of it. */
  onEmpty: () => boolean = () => false
  /** Tab lifecycle, for the extension system (chrome.tabs). */
  tabEvents: {
    created?: (wc: WebContents) => void
    activated?: (wc: WebContents) => void
    closed?: (wc: WebContents) => void
  } = {}

  constructor(private readonly win: BrowserWindow) {
    win.on('resize', () => this.layout())
    const sleepTimer = setInterval(() => this.sleepIdleTabs(), SLEEP_CHECK_MS)
    win.on('closed', () => clearInterval(sleepTimer))
  }

  get chromeHeight(): number {
    return this.chromeH
  }

  /** The chrome UI measured itself (bars appeared or went away). */
  setChromeHeight(px: number): void {
    const h = Math.round(px)
    if (!Number.isFinite(h) || h < 40 || h > 400 || h === this.chromeH) return
    this.chromeH = h
    this.layout()
    this.onTopViews()
  }

  /**
   * Reopen the tabs from a saved session. Only the active one loads; the
   * others wait asleep until you open them, so start-up stays fast and light.
   */
  restore(saved: SavedSession): void {
    const ids = saved.urls.map((url, i) => this.create(url, { background: true, lazy: i !== saved.active }))
    const groupIds = (saved.groups ?? []).map((g) => {
      const id = nextGroupId++
      this.groups.set(id, { ...g, id })
      return id
    })
    ids.forEach((id, i) => (this.tabs.get(id)!.group = groupIds[saved.tabGroups?.[i] ?? -1]))
    this.activate(ids[saved.active] ?? ids[0])
  }

  /** Open a tab. No URL = the new tab page. `lazy` = don't load until activated. */
  create(url?: string, opts: { background?: boolean; lazy?: boolean } = {}): number {
    const id = nextId++
    const tab = {
      owner: this as TabManager,
      id,
      bannersRejected: 0,
      trackersBlocked: 0,
      blockedHosts: new Map(),
      isNewTab: !url,
      lastActive: Date.now()
    } as Tab
    if (url && opts.lazy) tab.sleep = { url, title: hostOf(url) }
    this.tabs.set(id, tab)
    const activeIdx = this.activeId === null ? -1 : this.order.indexOf(this.activeId)
    // Like Chrome: tabs opened from a page go right after the current one.
    if (url && activeIdx >= 0) {
      this.order.splice(activeIdx + 1, 0, id)
      // Opened from a grouped tab: it joins that group.
      tab.group = this.tabs.get(this.activeId!)?.group
    } else this.order.push(id)

    this.attachView(tab)
    if (url && !tab.sleep) void tab.view.webContents.loadURL(url)
    if (!opts.background) this.activate(id)
    else this.broadcast()
    return id
  }

  /** Give the tab a fresh web view (new tabs, and tabs going to sleep) and listen to it. */
  private attachView(tab: Tab): void {
    const view = new WebContentsView({ webPreferences: pageWebPreferences })
    const wc = view.webContents
    const id = tab.id
    tab.view = view
    this.byContents.set(wc.id, id)
    const wcId = wc.id
    wc.once('destroyed', () => tab.owner.byContents.delete(wcId))

    const push = (): void => tab.owner.broadcast()
    // In a split view, clicking into the other page makes it the current tab.
    wc.on('focus', () => tab.owner.focused(tab.id))
    wc.on('page-title-updated', (_e, title) => {
      history().update(wc.getURL(), { title })
      push()
    })
    wc.on('did-start-loading', push)
    wc.on('did-stop-loading', push)
    wc.on('did-navigate', (_e, navUrl) => {
      tab.bannersRejected = 0
      tab.trackersBlocked = 0
      tab.blockedHosts.clear()
      if (!navUrl.startsWith('data:')) tab.insecureUrl = undefined
      if (navUrl !== 'about:blank') tab.owner.setNewTab(tab, false)
      history().visit(navUrl, wc.getTitle())
      push()
    })
    wc.on('did-navigate-in-page', push)
    wc.on('page-favicon-updated', (_e, favicons) => {
      tab.favicon = favicons[0]
      history().update(wc.getURL(), { favicon: favicons[0] })
      push()
    })
    wc.on('found-in-page', (_e, result) => {
      const { activeId, win } = tab.owner
      if (id === activeId && !win.isDestroyed())
        win.webContents.send(IPC.tabsFindResult, {
          active: result.activeMatchOrdinal,
          matches: result.matches
        })
    })
    // HTTPS-first: if the secure version of a site fails, explain and let the user decide.
    wc.on('did-fail-load', (_e, errorCode, _desc, failedUrl, isMainFrame) => {
      if (!isMainFrame) return
      const httpUrl = failedUpgrade(failedUrl, errorCode)
      if (!httpUrl) return
      tab.insecureUrl = httpUrl
      void wc.loadURL(insecureWarningPage(httpUrl))
      push()
    })
    wc.on('will-navigate', (details) => {
      // "Continue anyway" on the warning page links to the http URL itself.
      if (tab.insecureUrl && details.url === tab.insecureUrl) allowInsecure(details.url)
    })
    this.handleWindowOpen(wc, () => tab.owner)
    applyGoogleSignInFix(wc)
    this.onNewContents(wc)
    // The extension system marks every tab it learns about as active and asks
    // us to select it. Ignore that, or background tabs would jump to the front
    // (and restored tabs would all load); then tell it which tab really is active.
    this.ignoringSelect(() => {
      this.tabEvents.created?.(wc)
      const active = this.activeId === null ? undefined : this.tabs.get(this.activeId)
      if (active && active !== tab) this.tabEvents.activated?.(active.view.webContents)
    })
  }

  /** The tab showing this WebContents, if it is one of ours. */
  idOf(wc: WebContents | number): number | undefined {
    return this.byContents.get(typeof wc === 'number' ? wc : wc.id)
  }

  private selectBlocked = false

  private ignoringSelect(fn: () => void): void {
    this.selectBlocked = true
    try {
      fn()
    } finally {
      this.selectBlocked = false
    }
  }

  /** Popups (e.g. "Sign in with Google") keep their link to the opener; links open as tabs. */
  private handleWindowOpen(wc: WebContents, owner: () => TabManager): void {
    trackUserInput(wc)
    wc.setWindowOpenHandler(({ url, disposition }) => {
      // Without a recent click or key press the page is acting on its own: no popup, tab or program.
      if (!hasRecentInput(wc)) return { action: 'deny' }
      if (/^mailto:|^tel:/i.test(url)) {
        void shell.openExternal(url)
        return { action: 'deny' }
      }
      if (disposition === 'new-window') {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 520,
            height: 680,
            autoHideMenuBar: true,
            parent: owner().win,
            webPreferences: pageWebPreferences
          }
        }
      }
      if (/^https?:/i.test(url)) owner().create(url, { background: disposition === 'background-tab' })
      return { action: 'deny' }
    })
    wc.on('did-create-window', (child) => {
      this.handleWindowOpen(child.webContents, owner)
      applyGoogleSignInFix(child.webContents)
      owner().onNewContents(child.webContents)
    })
  }

  close(id: number): void {
    const tab = this.tabs.get(id)
    if (!tab) return
    this.endSplit(id)
    // Forget the tab before telling anyone: the extension system reacts by
    // asking us to close it again, and that second call must be a no-op.
    this.tabs.delete(id)
    const idx = this.order.indexOf(id)
    if (idx >= 0) this.order.splice(idx, 1)
    this.pruneGroups()

    const url = this.tabUrl(tab)
    if (!tab.isNewTab && url) this.closed.push(url)
    if (this.closed.length > 25) this.closed.shift()
    this.win.contentView.removeChildView(tab.view)
    this.tabEvents.closed?.(tab.view.webContents)
    if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close()
    if (this.activeId === id) {
      const next = this.order[Math.min(idx, this.order.length - 1)]
      this.activeId = null
      if (next !== undefined) this.activate(next)
    }
    if (this.order.length === 0 && !this.onEmpty()) this.create()
    this.broadcast()
  }

  get count(): number {
    return this.order.length
  }

  /** Takes a tab out of this window without closing its page, to give it to another one. */
  release(id: number): Tab | undefined {
    const tab = this.tabs.get(id)
    if (!tab) return
    this.endSplit(id)
    this.tabs.delete(id)
    const idx = this.order.indexOf(id)
    this.order.splice(idx, 1)
    // Groups belong to a window: a tab that leaves is no longer in one.
    tab.group = undefined
    this.pruneGroups()
    const wc = tab.view.webContents
    this.byContents.delete(wc.id)
    this.win.contentView.removeChildView(tab.view)
    this.tabEvents.closed?.(wc)
    if (this.activeId === id) {
      this.activeId = null
      const next = this.order[Math.min(idx, this.order.length - 1)]
      if (next !== undefined) this.activate(next)
    }
    this.broadcast()
    return tab
  }

  /** Puts a tab released by another window at the end of this one, in front. */
  adopt(tab: Tab): void {
    tab.owner = this
    this.tabs.set(tab.id, tab)
    this.order.push(tab.id)
    const wc = tab.view.webContents
    this.byContents.set(wc.id, tab.id)
    tab.view.setVisible(false)
    this.ignoringSelect(() => this.tabEvents.created?.(wc))
    this.activate(tab.id)
  }

  reopenClosed(): void {
    const url = this.closed.pop()
    if (url) this.create(url)
  }

  activate(id: number): void {
    const tab = this.tabs.get(id)
    if (!tab || this.selectBlocked) return
    if (this.activeId !== null && this.activeId !== id) {
      const previous = this.tabs.get(this.activeId)
      if (previous) {
        previous.lastActive = Date.now()
        previous.leftAt = previous.lastActive
        previous.view.webContents.stopFindInPage('clearSelection')
      }
    }
    this.activeId = id
    tab.lastActive = Date.now()
    const group = this.groups.get(tab.group ?? -1)
    if (group) group.collapsed = false
    if (tab.sleep) this.wake(tab)
    // (Re)adding moves the view to the top; overlays are re-raised after.
    for (const shown of this.shownIds()) {
      const other = this.tabs.get(shown)!
      if (other.sleep) this.wake(other)
      this.win.contentView.addChildView(other.view)
    }
    this.updateVisibility()
    this.layout()
    this.onTopViews()
    this.tabEvents.activated?.(tab.view.webContents)
    this.focusActive()
    this.broadcast()
  }

  /** Put a tab at another position in the strip (dragging it there). */
  move(id: number, index: number): void {
    const from = this.order.indexOf(id)
    if (from < 0 || !Number.isInteger(index)) return
    this.order.splice(from, 1)
    const to = Math.max(0, Math.min(index, this.order.length))
    this.order.splice(to, 0, id)
    // Dropped between two tabs of a group: it joins. Dragged away from its group: it leaves.
    const tab = this.tabs.get(id)!
    const before = this.tabs.get(this.order[to - 1])?.group
    const after = this.tabs.get(this.order[to + 1])?.group
    if (before !== undefined && before === after) tab.group = before
    else if (tab.group !== before && tab.group !== after && this.members(tab.group).length > 1) tab.group = undefined
    this.pruneGroups()
    this.broadcast()
  }

  // ---------- groups

  private members(group: number | undefined): number[] {
    return group === undefined ? [] : this.order.filter((id) => this.tabs.get(id)!.group === group)
  }

  private pruneGroups(): void {
    for (const id of this.groups.keys()) if (!this.members(id).length) this.groups.delete(id)
  }

  groupList(): TabGroup[] {
    return [...this.groups.values()].map((g) => ({ ...g }))
  }

  groupOf(id: number): number | undefined {
    return this.tabs.get(id)?.group
  }

  /** Puts a tab in a group, or in a new one. Returns the group's id. */
  addToGroup(id: number, groupId?: number): number | undefined {
    const tab = this.tabs.get(id)
    if (!tab) return
    let target = groupId
    if (target === undefined) {
      target = nextGroupId++
      this.groups.set(target, { id: target, name: '', color: GROUP_COLORS[(target - 1) % GROUP_COLORS.length], collapsed: false })
    } else if (!this.groups.has(target) || tab.group === target) return
    // Leave the old group first, so its other tabs stay together.
    this.removeFromGroup(id)
    const last = this.members(target).at(-1)
    if (last !== undefined) {
      this.order.splice(this.order.indexOf(id), 1)
      this.order.splice(this.order.indexOf(last) + 1, 0, id)
    }
    tab.group = target
    this.pruneGroups()
    this.broadcast()
    return target
  }

  /** Takes a tab out of its group and puts it right after the group. */
  removeFromGroup(id: number): void {
    const tab = this.tabs.get(id)
    if (!tab || tab.group === undefined) return
    const last = this.members(tab.group).at(-1)!
    if (last !== id) {
      this.order.splice(this.order.indexOf(id), 1)
      this.order.splice(this.order.indexOf(last) + 1, 0, id)
    }
    tab.group = undefined
    this.pruneGroups()
    this.broadcast()
  }

  /** Rename, recolor or collapse a group. */
  updateGroup(groupId: number, patch: Partial<Pick<TabGroup, 'name' | 'color' | 'collapsed'>>): void {
    const group = this.groups.get(groupId)
    if (!group || !patch) return
    if (typeof patch.name === 'string') group.name = patch.name.trim().slice(0, 40)
    if ((GROUP_COLORS as readonly string[]).includes(patch.color ?? '')) group.color = patch.color!
    if (typeof patch.collapsed === 'boolean') group.collapsed = patch.collapsed
    this.broadcast()
  }

  /** Moves a whole group; `index` counts the tabs outside it that come before. */
  moveGroup(groupId: number, index: number): void {
    const members = this.members(groupId)
    if (!members.length || !Number.isInteger(index)) return
    const others = this.order.filter((id) => !members.includes(id))
    let to = Math.max(0, Math.min(index, others.length))
    // Never inside another group.
    const groupAt = (i: number): number | undefined => this.tabs.get(others[i])?.group
    while (to > 0 && to < others.length && groupAt(to) !== undefined && groupAt(to - 1) === groupAt(to)) to++
    others.splice(to, 0, ...members)
    if (others.join() === this.order.join()) return
    this.order = others
    this.broadcast()
  }

  /** Keeps the tabs, drops the group. */
  ungroup(groupId: number): void {
    for (const id of this.members(groupId)) this.tabs.get(id)!.group = undefined
    this.pruneGroups()
    this.broadcast()
  }

  closeGroup(groupId: number): void {
    for (const id of this.members(groupId)) this.close(id)
  }

  // ---------- split view

  /** The tabs on screen: the one in front, plus its partner in a split view. */
  private shownIds(): number[] {
    if (this.activeId === null) return []
    const { left, right } = this.split ?? {}
    return this.activeId === left || this.activeId === right ? [left!, right!] : [this.activeId]
  }

  /** Whether a tab can be put beside the current one (both need to be showing a website). */
  canSplitWith(id: number): boolean {
    const tab = this.tabs.get(id)
    const active = this.tabs.get(this.activeId ?? -1)
    return !!tab && !!active && tab !== active && !tab.isNewTab && !active.isNewTab
  }

  isSplit(id: number): boolean {
    return this.split?.left === id || this.split?.right === id
  }

  /** Shows a tab to the right of the current one. */
  splitWith(id: number): void {
    if (!this.canSplitWith(id)) return
    const left = this.activeId!
    this.endSplit()
    // Keep the pair next to each other in the strip.
    const at = this.order.filter((x) => x !== id).indexOf(left) + 1
    this.move(id, at)
    this.split = { left, right: id, ratio: 0.5 }
    this.activate(left)
  }

  /** Back to one page (when `id` is given, only if it is part of the pair). */
  endSplit(id?: number): void {
    if (!this.split || (id !== undefined && !this.isSplit(id))) return
    this.split = undefined
    this.updateVisibility()
    this.layout()
    this.broadcast()
  }

  setSplitRatio(ratio: number): void {
    if (!this.split || !Number.isFinite(ratio)) return
    this.split.ratio = Math.min(0.8, Math.max(0.2, ratio))
    this.layout()
    this.broadcast()
  }

  /** A page got the keyboard: if it is the other half of a split view, it becomes the current tab. */
  focused(id: number): void {
    if (id === this.activeId || !this.shownIds().includes(id)) return
    const previous = this.tabs.get(this.activeId!)!
    previous.lastActive = previous.leftAt = Date.now()
    this.activeId = id
    const tab = this.tabs.get(id)!
    tab.lastActive = Date.now()
    this.ignoringSelect(() => this.tabEvents.activated?.(tab.view.webContents))
    this.broadcast()
  }

  /** Ctrl+Tab / Ctrl+Shift+Tab. */
  cycle(step: 1 | -1): void {
    if (this.activeId === null || this.order.length < 2) return
    const idx = this.order.indexOf(this.activeId)
    this.activate(this.order[(idx + step + this.order.length) % this.order.length])
  }

  /** Ctrl+1..8 go to that tab, Ctrl+9 to the last one. */
  activateIndex(n: number): void {
    const id = n === 9 ? this.order[this.order.length - 1] : this.order[n - 1]
    if (id !== undefined) this.activate(id)
  }

  navigate(id: number, input: string): void {
    const tab = this.tabs.get(id)
    if (!tab) return
    tab.sleep = undefined
    this.setNewTab(tab, false)
    void tab.view.webContents.loadURL(toUrl(input))
  }

  /** Home: the configured homepage, or the new tab page. */
  goHome(id: number): void {
    const tab = this.tabs.get(id)
    if (!tab) return
    const home = settingsStore().get().homepage
    if (home) this.navigate(id, home)
    else {
      void tab.view.webContents.loadURL('about:blank').then(() => this.setNewTab(tab, true))
    }
  }

  zoom(id: number, direction: 1 | -1 | 0): void {
    const wc = this.tabs.get(id)?.view.webContents
    if (!wc) return
    const current = Math.round(wc.getZoomFactor() * 100)
    let next = 100
    if (direction > 0) next = ZOOM_STEPS.find((z) => z > current) ?? current
    if (direction < 0) next = [...ZOOM_STEPS].reverse().find((z) => z < current) ?? current
    wc.setZoomFactor(next / 100)
    this.broadcast()
  }

  find(id: number, text: string, forward: boolean, findNext: boolean): void {
    const wc = this.tabs.get(id)?.view.webContents
    if (!wc || !text) return
    wc.findInPage(text, { forward, findNext })
  }

  stopFind(id: number): void {
    this.tabs.get(id)?.view.webContents.stopFindInPage('keepSelection')
  }

  toggleDevTools(id: number): void {
    const wc = this.tabs.get(id)?.view.webContents
    if (!wc) return
    if (wc.isDevToolsOpened()) wc.closeDevTools()
    else wc.openDevTools({ mode: 'detach' })
  }

  inspectElement(wc: WebContents, x: number, y: number): void {
    if (!wc.isDevToolsOpened()) wc.openDevTools({ mode: 'detach' })
    wc.inspectElement(x, y)
  }

  /** Ctrl+U: open the page's HTML source in a new tab. */
  async viewSource(id: number): Promise<void> {
    const wc = this.tabs.get(id)?.view.webContents
    const url = wc?.getURL()
    if (!wc || !url || !/^https?:/i.test(url)) return
    let source: string
    try {
      source = await (await wc.session.fetch(url)).text()
    } catch (err) {
      source = t('source.error', { error: err instanceof Error ? err.message : String(err) })
    }
    const escape = (s: string): string =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const lines = source
      .split('\n')
      .map((line) => `<li>${escape(line) || ' '}</li>`)
      .join('')
    const html = `<!doctype html><meta charset="utf-8"><title>${escape(t('source.title', { url }))}</title>
<style>
  body{margin:0;font:12px/1.5 ui-monospace,Consolas,monospace;background:#fff;color:#222}
  @media (prefers-color-scheme:dark){body{background:#16151c;color:#ddd} ol{color:#777}}
  ol{margin:0;padding:8px 8px 8px 56px;color:#999} li{white-space:pre-wrap;word-break:break-all}
  li>*{color:initial}
</style><ol>${lines}</ol>`
    this.create(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
  }

  /** Hide the page while a full-window panel of the chrome UI (Settings) is open. */
  setPanelOpen(open: boolean): void {
    this.panelOpen = open
    this.updateVisibility()
  }

  active(): WebContentsView | undefined {
    return this.activeId === null ? undefined : this.tabs.get(this.activeId)?.view
  }

  activeTabId(): number | null {
    return this.activeId
  }

  activeInfo(): TabInfo | undefined {
    return this.state().tabs.find((t) => t.id === this.activeId)
  }

  get(id: number): WebContentsView | undefined {
    return this.tabs.get(id)?.view
  }

  recordBannerRejected(webContentsId: number, platform: string): void {
    const tab = this.tabs.get(this.idOf(webContentsId) ?? -1)
    if (!tab) return
    tab.bannersRejected++
    consentLog().record(hostOf(this.tabUrl(tab)), platform)
    this.broadcast()
  }

  /** An ad or tracker was blocked in this tab. Pages block dozens at once, so updates are batched. */
  recordTrackerBlocked(webContentsId: number, url: string, type: string): void {
    const tab = this.tabs.get(this.idOf(webContentsId) ?? -1)
    if (!tab) return
    tab.trackersBlocked++
    blockLog().record(hostOf(this.tabUrl(tab)), url, type)
    const host = hostOf(url)
    tab.blockedHosts.set(host, (tab.blockedHosts.get(host) ?? 0) + 1)
    this.broadcastTimer ??= setTimeout(() => {
      this.broadcastTimer = undefined
      this.broadcast()
    }, 300)
  }

  /** The hosts blocked on the tab's current page, most blocked first. */
  blockedHosts(id: number): [string, number][] {
    return [...(this.tabs.get(id)?.blockedHosts ?? [])].sort((a, b) => b[1] - a[1])
  }

  /** Put background tabs to sleep that nobody has looked at for a while (see tabSleep.ts). */
  private sleepIdleTabs(): void {
    const { sleepTabs, sleepAfterMinutes } = settingsStore().get().performance
    if (!sleepTabs || this.closing) return
    const cutoff = Date.now() - Math.max(1, sleepAfterMinutes) * 60_000
    for (const [id, tab] of this.tabs) {
      if (id === this.activeId || this.isSplit(id) || tab.sleep || tab.isNewTab || tab.lastActive > cutoff) continue
      if (canSleep(tab.view.webContents)) void this.putToSleep(id, tab)
    }
  }

  private async putToSleep(id: number, tab: Tab): Promise<void> {
    const wc = tab.view.webContents
    const saved = await saveForSleep(wc, wc.getTitle() || hostOf(wc.getURL()), tab.favicon)
    // The user may have switched to this tab meanwhile.
    if (id === this.activeId || this.isSplit(id) || tab.sleep || wc.isDestroyed() || this.closing) return
    tab.sleep = saved
    // Swap in a fresh, empty view and close the old one: its renderer process
    // and all the page's memory go away. History is restored into the new one on wake.
    const old = tab.view
    this.attachView(tab)
    // Forget the old view first: the extension system answers "closed" by asking to close that tab.
    this.byContents.delete(old.webContents.id)
    this.win.contentView.removeChildView(old)
    this.tabEvents.closed?.(old.webContents)
    if (!old.webContents.isDestroyed()) old.webContents.close()
    this.broadcast()
  }

  private wake(tab: Tab): void {
    const sleep = tab.sleep
    if (!sleep) return
    tab.sleep = undefined
    tab.favicon = sleep.favicon
    restoreFromSleep(tab.view.webContents, sleep)
  }

  /** The tab's real address, also while it sleeps or shows the HTTPS warning. */
  private tabUrl(tab: Tab): string {
    if (tab.sleep) return tab.sleep.url
    if (tab.insecureUrl) return tab.insecureUrl
    return tab.view.webContents.isDestroyed() ? '' : tab.view.webContents.getURL()
  }

  state(): TabsState {
    const tabs: TabInfo[] = this.order.map((id) => {
      const tab = this.tabs.get(id)!
      const wc = tab.view.webContents
      const url = this.tabUrl(tab)
      const sleep = tab.sleep
      const title = sleep
        ? sleep.title
        : tab.insecureUrl
          ? t('insecure.tabTitle', { host: hostOf(tab.insecureUrl) })
          : wc.getTitle() || url || t('common.loading')
      return {
        id,
        group: tab.group,
        title: tab.isNewTab ? t('toolbar.newTab') : title,
        url: tab.isNewTab ? '' : url,
        isNewTab: tab.isNewTab,
        loading: !sleep && wc.isLoading(),
        canGoBack: sleep ? (sleep.index ?? 0) > 0 : wc.navigationHistory.canGoBack(),
        canGoForward: sleep
          ? (sleep.index ?? 0) < (sleep.entries?.length ?? 1) - 1
          : wc.navigationHistory.canGoForward(),
        favicon: tab.isNewTab ? undefined : (sleep?.favicon ?? tab.favicon),
        bannersRejected: tab.bannersRejected,
        trackersBlocked: tab.trackersBlocked,
        bannerRejectedAt: tab.bannersRejected || tab.isNewTab ? undefined : consentLog().rejectedAt(hostOf(url)),
        asleep: !!sleep,
        leftAt: tab.leftAt,
        insecureWarning: !!tab.insecureUrl,
        zoom: Math.round(wc.getZoomFactor() * 100)
      }
    })
    return { tabs, groups: this.groupList(), split: this.split && { ...this.split }, activeId: this.activeId }
  }

  private setNewTab(tab: Tab, isNewTab: boolean): void {
    if (tab.isNewTab === isNewTab) return
    tab.isNewTab = isNewTab
    // The start page is drawn across the whole window, so it can't be half of a split view.
    if (isNewTab) this.endSplit(tab.id)
    if (isNewTab) tab.favicon = undefined
    this.updateVisibility()
    if (isNewTab && this.tabs.get(this.activeId ?? -1) === tab) this.focusActive()
    this.broadcast()
  }

  /**
   * Give the keyboard to the active tab: the page, or for the new tab page the
   * chrome UI (which puts the cursor in its search box), so you can type at once.
   */
  focusActive(): void {
    const tab = this.activeId === null ? undefined : this.tabs.get(this.activeId)
    if (!tab || this.win.isDestroyed()) return
    if (tab.isNewTab) this.win.webContents.focus()
    else tab.view.webContents.focus()
  }

  private updateVisibility(): void {
    const shown = this.shownIds()
    for (const [id, tab] of this.tabs) tab.view.setVisible(shown.includes(id) && !this.panelOpen && !tab.isNewTab)
  }

  private layout(): void {
    const shown = this.shownIds()
    if (!shown.length) return
    const [width, height] = this.win.getContentSize()
    const page = { y: this.chromeH, height: Math.max(0, height - this.chromeH) }
    if (shown.length === 1) return this.tabs.get(shown[0])!.view.setBounds({ x: 0, width, ...page })
    // The gap between the two is the divider, drawn by the toolbar UI underneath.
    const left = Math.round(width * this.split!.ratio - SPLIT_GAP / 2)
    this.tabs.get(shown[0])!.view.setBounds({ x: 0, width: left, ...page })
    this.tabs.get(shown[1])!.view.setBounds({ x: left + SPLIT_GAP, width: Math.max(0, width - left - SPLIT_GAP), ...page })
  }

  private broadcast(): void {
    if (!this.win.isDestroyed()) this.win.webContents.send(IPC.tabsState, this.state())
    if (!this.closing) this.onChange()
  }

  /** This window's tabs, as saved for "continue where you left off". */
  snapshot(): SavedSession {
    const urls: string[] = []
    const tabGroups: (number | null)[] = []
    const groups = this.groupList()
    let active = 0
    for (const id of this.order) {
      const tab = this.tabs.get(id)!
      const url = this.tabUrl(tab)
      if (tab.isNewTab || !/^(https?|file):/i.test(url)) continue
      if (id === this.activeId) active = urls.length
      urls.push(url)
      const group = groups.findIndex((g) => g.id === tab.group)
      tabGroups.push(group < 0 ? null : group)
    }
    return { urls, active, groups: groups.map(({ name, color, collapsed }) => ({ name, color, collapsed })), tabGroups }
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname || url
  } catch {
    return url
  }
}

/** Turn address-bar input into a URL: keep URLs, add https:// to hostnames, search the rest. */
export function toUrl(input: string): string {
  const text = input.trim()
  if (/^(https?|file|about|data):/i.test(text)) return text
  if (/^localhost(:\d+)?(\/|$)/i.test(text)) return `http://${text}`
  if (!/\s/.test(text) && /^[^\s/]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i.test(text)) return `https://${text}`
  return searchUrl(text)
}

export function searchUrl(query: string): string {
  const settings = settingsStore().get()
  const engine = SEARCH_ENGINES.find((e) => e.id === settings.searchEngine) ?? SEARCH_ENGINES[0]
  return engine.url.replace('%s', encodeURIComponent(query))
}
