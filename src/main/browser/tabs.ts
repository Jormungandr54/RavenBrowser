import { app, type BrowserWindow, type WebContents, WebContentsView, shell } from 'electron'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  CHROME_HEIGHT,
  IPC,
  SEARCH_ENGINES,
  type TabInfo,
  type TabsState
} from '@shared/types'
import { preloadPath } from '../paths'
import { BROWSING_PARTITION } from '../privacy/session'
import { applyGoogleSignInFix } from '../privacy/userAgent'
import { settingsStore } from '../settings/store'
import { history } from './history'

interface Tab {
  view: WebContentsView
  bannersRejected: number
  /** Showing Raven's new tab page (drawn by the chrome UI) instead of a site. */
  isNewTab: boolean
  favicon?: string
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

/** Open tabs saved for "continue where you left off". */
export interface SavedSession {
  urls: string[]
  active: number
}

const sessionFile = (): string => join(app.getPath('userData'), 'session.json')

export function loadSavedSession(): SavedSession | undefined {
  try {
    if (!existsSync(sessionFile())) return undefined
    const data = JSON.parse(readFileSync(sessionFile(), 'utf-8')) as SavedSession
    const urls = Array.isArray(data.urls) ? data.urls.filter((u) => typeof u === 'string' && /^(https?|file):/i.test(u)) : []
    return urls.length ? { urls, active: Math.min(Math.max(0, Number(data.active) || 0), urls.length - 1) } : undefined
  } catch {
    return undefined
  }
}

/**
 * Each tab is a WebContentsView placed under the chrome UI (tab strip + toolbar).
 * Websites run sandboxed, with context isolation and no Node access; the only
 * preload they get is the cookie-banner rejecter.
 */
export class TabManager {
  private tabs = new Map<number, Tab>()
  private order: number[] = []
  private activeId: number | null = null
  private panelOpen = false
  /** Recently closed tabs' URLs, newest last (for Ctrl+Shift+T). */
  private closed: string[] = []
  /** Height of the chrome UI above the page (grows with the bookmarks bar, info bars). */
  private chromeH = CHROME_HEIGHT
  private saveTimer: ReturnType<typeof setTimeout> | undefined
  /** Stop saving the session once the window is closing (tabs are torn down then). */
  private closing = false

  /** Called after a tab is raised so overlays (the assistant) stay on top. */
  onTopViews: () => void = () => {}
  /** Called for every new page WebContents (tabs and popups): shortcuts, context menu. */
  onNewContents: (wc: WebContents) => void = () => {}
  /** Tab lifecycle, for the extension system (chrome.tabs). */
  tabEvents: {
    created?: (wc: WebContents) => void
    activated?: (wc: WebContents) => void
    closed?: (wc: WebContents) => void
  } = {}

  constructor(private readonly win: BrowserWindow) {
    win.on('resize', () => this.layout())
    win.on('close', () => {
      this.saveSession(true)
      this.closing = true
    })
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

  /** Reopen the tabs from a saved session; the active one loads first. */
  restore(saved: SavedSession): void {
    const ids = saved.urls.map((url) => this.create(url, { background: true }))
    this.activate(ids[saved.active] ?? ids[0])
  }

  /** Open a tab. No URL = the new tab page. */
  create(url?: string, opts: { background?: boolean } = {}): number {
    const view = new WebContentsView({ webPreferences: pageWebPreferences })
    const wc = view.webContents
    const id = wc.id
    const tab: Tab = { view, bannersRejected: 0, isNewTab: !url }
    this.tabs.set(id, tab)
    const activeIdx = this.activeId === null ? -1 : this.order.indexOf(this.activeId)
    // Like Chrome: tabs opened from a page go right after the current one.
    if (url && activeIdx >= 0) this.order.splice(activeIdx + 1, 0, id)
    else this.order.push(id)

    const push = (): void => this.broadcast()
    wc.on('page-title-updated', (_e, title) => {
      history().update(wc.getURL(), { title })
      push()
    })
    wc.on('did-start-loading', push)
    wc.on('did-stop-loading', push)
    wc.on('did-navigate', (_e, navUrl) => {
      tab.bannersRejected = 0
      if (navUrl !== 'about:blank') this.setNewTab(tab, false)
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
      if (id === this.activeId && !this.win.isDestroyed())
        this.win.webContents.send(IPC.tabsFindResult, {
          active: result.activeMatchOrdinal,
          matches: result.matches
        })
    })
    this.handleWindowOpen(wc)
    applyGoogleSignInFix(wc)
    this.onNewContents(wc)
    this.tabEvents.created?.(wc)

    if (url) void wc.loadURL(url)
    if (!opts.background) this.activate(id)
    else this.broadcast()
    return id
  }

  /** Popups (e.g. "Sign in with Google") keep their link to the opener; links open as tabs. */
  private handleWindowOpen(wc: WebContents): void {
    wc.setWindowOpenHandler(({ url, disposition }) => {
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
            parent: this.win,
            webPreferences: pageWebPreferences
          }
        }
      }
      if (/^https?:/i.test(url)) this.create(url, { background: disposition === 'background-tab' })
      return { action: 'deny' }
    })
    wc.on('did-create-window', (child) => {
      this.handleWindowOpen(child.webContents)
      applyGoogleSignInFix(child.webContents)
      this.onNewContents(child.webContents)
    })
  }

  close(id: number): void {
    const tab = this.tabs.get(id)
    if (!tab) return
    // Forget the tab before telling anyone: the extension system reacts by
    // asking us to close it again, and that second call must be a no-op.
    this.tabs.delete(id)
    const idx = this.order.indexOf(id)
    if (idx >= 0) this.order.splice(idx, 1)

    const url = tab.view.webContents.getURL()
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
    if (this.order.length === 0) this.create()
    this.broadcast()
  }

  reopenClosed(): void {
    const url = this.closed.pop()
    if (url) this.create(url)
  }

  activate(id: number): void {
    const tab = this.tabs.get(id)
    if (!tab) return
    if (this.activeId !== null && this.activeId !== id) {
      this.tabs.get(this.activeId)?.view.setVisible(false)
      this.tabs.get(this.activeId)?.view.webContents.stopFindInPage('clearSelection')
    }
    this.activeId = id
    // (Re)adding moves the view to the top; overlays are re-raised after.
    this.win.contentView.addChildView(tab.view)
    this.updateVisibility()
    this.layout()
    this.onTopViews()
    this.tabEvents.activated?.(tab.view.webContents)
    this.focusActive()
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
      source = `Could not load the source: ${err instanceof Error ? err.message : String(err)}`
    }
    const escape = (s: string): string =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const lines = source
      .split('\n')
      .map((line) => `<li>${escape(line) || ' '}</li>`)
      .join('')
    const html = `<!doctype html><meta charset="utf-8"><title>Source of ${escape(url)}</title>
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

  recordBannerRejected(webContentsId: number): void {
    const tab = this.tabs.get(webContentsId)
    if (!tab) return
    tab.bannersRejected++
    this.broadcast()
  }

  state(): TabsState {
    const tabs: TabInfo[] = this.order.map((id) => {
      const tab = this.tabs.get(id)!
      const wc = tab.view.webContents
      const url = wc.getURL()
      return {
        id,
        title: tab.isNewTab ? 'New tab' : wc.getTitle() || url || 'Loading…',
        url: tab.isNewTab ? '' : url,
        isNewTab: tab.isNewTab,
        loading: wc.isLoading(),
        canGoBack: wc.navigationHistory.canGoBack(),
        canGoForward: wc.navigationHistory.canGoForward(),
        favicon: tab.isNewTab ? undefined : tab.favicon,
        bannersRejected: tab.bannersRejected,
        zoom: Math.round(wc.getZoomFactor() * 100)
      }
    })
    return { tabs, activeId: this.activeId }
  }

  private setNewTab(tab: Tab, isNewTab: boolean): void {
    if (tab.isNewTab === isNewTab) return
    tab.isNewTab = isNewTab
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
    const tab = this.activeId === null ? undefined : this.tabs.get(this.activeId)
    if (tab) tab.view.setVisible(!this.panelOpen && !tab.isNewTab)
  }

  private layout(): void {
    const view = this.active()
    if (!view) return
    const [width, height] = this.win.getContentSize()
    view.setBounds({ x: 0, y: this.chromeH, width, height: Math.max(0, height - this.chromeH) })
  }

  private broadcast(): void {
    if (!this.win.isDestroyed()) this.win.webContents.send(IPC.tabsState, this.state())
    this.saveSession()
  }

  /** Remember the open tabs (local file) so the next start can reopen them. */
  private saveSession(now = false): void {
    if (this.closing) return
    clearTimeout(this.saveTimer)
    const write = (): void => {
      const tabs = this.order.map((id) => this.tabs.get(id)!)
      const urls: string[] = []
      let active = 0
      for (const tab of tabs) {
        const url = tab.view.webContents.isDestroyed() ? '' : tab.view.webContents.getURL()
        if (tab.isNewTab || !/^(https?|file):/i.test(url)) continue
        if (this.order[tabs.indexOf(tab)] === this.activeId) active = urls.length
        urls.push(url)
      }
      try {
        const tmp = `${sessionFile()}.tmp`
        writeFileSync(tmp, JSON.stringify({ urls, active } satisfies SavedSession))
        renameSync(tmp, sessionFile())
      } catch {
        /* not worth crashing over */
      }
    }
    if (now) write()
    else this.saveTimer = setTimeout(write, 1000)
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
