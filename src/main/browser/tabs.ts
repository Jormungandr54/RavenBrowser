import { type BrowserWindow, WebContentsView, shell } from 'electron'
import { CHROME_HEIGHT, IPC, SEARCH_ENGINES, type TabInfo, type TabsState } from '@shared/types'
import { preloadPath } from '../paths'
import { BROWSING_PARTITION } from '../privacy/session'
import { settingsStore } from '../settings/store'

interface Tab {
  view: WebContentsView
  bannersRejected: number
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

  constructor(private readonly win: BrowserWindow) {
    win.on('resize', () => this.layout())
  }

  create(url?: string): number {
    const view = new WebContentsView({
      webPreferences: {
        partition: BROWSING_PARTITION,
        preload: preloadPath('page'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: false,
        spellcheck: false
      }
    })
    const wc = view.webContents
    const id = wc.id
    this.tabs.set(id, { view, bannersRejected: 0 })
    this.order.push(id)

    const push = (): void => this.broadcast()
    wc.on('page-title-updated', push)
    wc.on('did-start-loading', push)
    wc.on('did-stop-loading', push)
    wc.on('did-navigate', () => {
      const tab = this.tabs.get(id)
      if (tab) tab.bannersRejected = 0
      push()
    })
    wc.on('did-navigate-in-page', push)
    wc.on('page-favicon-updated', (_e, favicons) => {
      this.favicons.set(id, favicons[0])
      push()
    })
    // Links that want a new window open as a new tab instead.
    wc.setWindowOpenHandler(({ url: target }) => {
      if (/^https?:/i.test(target)) this.activate(this.create(target))
      else if (/^mailto:/i.test(target)) void shell.openExternal(target)
      return { action: 'deny' }
    })

    void wc.loadURL(url ?? settingsStore().get().homepage)
    this.activate(id)
    return id
  }

  close(id: number): void {
    const tab = this.tabs.get(id)
    if (!tab) return
    this.win.contentView.removeChildView(tab.view)
    tab.view.webContents.close()
    this.tabs.delete(id)
    this.favicons.delete(id)
    const idx = this.order.indexOf(id)
    this.order.splice(idx, 1)
    if (this.activeId === id) {
      const next = this.order[Math.min(idx, this.order.length - 1)]
      this.activeId = null
      if (next !== undefined) this.activate(next)
    }
    if (this.order.length === 0) this.create()
    this.broadcast()
  }

  activate(id: number): void {
    const tab = this.tabs.get(id)
    if (!tab) return
    if (this.activeId !== null && this.activeId !== id) {
      const prev = this.tabs.get(this.activeId)
      if (prev) prev.view.setVisible(false)
    }
    this.activeId = id
    // (Re)adding moves the view to the top of the stack, under any overlay
    // the caller re-adds afterwards (see onTopViews).
    this.win.contentView.addChildView(tab.view)
    tab.view.setVisible(!this.panelOpen)
    this.layout()
    this.onTopViews()
    this.broadcast()
  }

  navigate(id: number, input: string): void {
    this.tabs.get(id)?.view.webContents.loadURL(toUrl(input))
  }

  active(): WebContentsView | undefined {
    return this.activeId === null ? undefined : this.tabs.get(this.activeId)?.view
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

  /** Hide the page while a full-window panel of the chrome UI (Settings) is open. */
  setPanelOpen(open: boolean): void {
    this.panelOpen = open
    this.active()?.setVisible(!open)
  }

  private panelOpen = false

  /** Called after a tab is raised so overlays (the assistant) stay on top. */
  onTopViews: () => void = () => {}

  state(): TabsState {
    const tabs: TabInfo[] = this.order.map((id) => {
      const { view, bannersRejected } = this.tabs.get(id)!
      const wc = view.webContents
      return {
        id,
        title: wc.getTitle() || 'New tab',
        url: wc.getURL(),
        loading: wc.isLoading(),
        canGoBack: wc.navigationHistory.canGoBack(),
        canGoForward: wc.navigationHistory.canGoForward(),
        favicon: this.favicons.get(id),
        bannersRejected
      }
    })
    return { tabs, activeId: this.activeId }
  }

  private favicons = new Map<number, string>()

  private layout(): void {
    const view = this.active()
    if (!view) return
    const [width, height] = this.win.getContentSize()
    view.setBounds({ x: 0, y: CHROME_HEIGHT, width, height: Math.max(0, height - CHROME_HEIGHT) })
  }

  private broadcast(): void {
    if (!this.win.isDestroyed()) this.win.webContents.send(IPC.tabsState, this.state())
  }
}

/** Turn address-bar input into a URL: keep URLs, add https:// to hostnames, search the rest. */
export function toUrl(input: string): string {
  const text = input.trim()
  if (/^(https?|file|about|data):/i.test(text)) return text
  if (/^localhost(:\d+)?(\/|$)/i.test(text)) return `http://${text}`
  if (!/\s/.test(text) && /^[^\s/]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i.test(text)) return `https://${text}`
  const settings = settingsStore().get()
  const engine = SEARCH_ENGINES.find((e) => e.id === settings.searchEngine) ?? SEARCH_ENGINES[0]
  return engine.url.replace('%s', encodeURIComponent(text))
}
