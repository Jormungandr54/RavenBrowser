// Raven's windows: creating them, finding the one something belongs to, moving tabs
// between them, and saving what is open in all of them.
import { app, BrowserWindow, nativeTheme, screen, type WebContents } from 'electron'
import type { ElectronChromeExtensions } from 'electron-chrome-extensions'
import iconIco from '../../build/icon.ico?asset'
import iconPng from '../../build/icon.png?asset'
import { AssistantOverlay } from './assistant'
import { attachContextMenu, attachShortcuts, onNewWindow } from './browser/commands'
import { writeSession } from './browser/session'
import { TabManager } from './browser/tabs'
import { loadUiPage, preloadPath } from './paths'
import { closeWorkspace } from './workspaceWindow'

export interface RavenWindow {
  win: BrowserWindow
  tabs: TabManager
  assistant: AssistantOverlay
}

/**
 * Tiling Wayland compositors (Hyprland, Sway…) draw no title bars, so Electron
 * would draw its own above the tab strip. There the window has no frame and
 * the tab strip, already a drag area, works as the title bar. Desktops with
 * window buttons (GNOME, KDE, Windows, macOS) keep the normal frame.
 */
const TILING_COMPOSITOR = /hyprland|sway|river|niri|qtile/i
const frameless = process.platform === 'linux' && TILING_COMPOSITOR.test(process.env.XDG_CURRENT_DESKTOP ?? '')

/** Tab strip height in the UI (styles.css #tabstrip); the window buttons are drawn this tall. */
const TABSTRIP_HEIGHT = 38

/**
 * No native title bar: the tab strip takes its place. On Windows and Linux the
 * system draws its own minimize/maximize/close buttons over the strip's right
 * end (Window Controls Overlay), in the strip's colors; macOS keeps its
 * traffic lights on the left. Tiling compositors get no buttons at all.
 */
function titleBarOptions(): Electron.BrowserWindowConstructorOptions {
  if (frameless) return { frame: false }
  if (process.platform === 'darwin') return { titleBarStyle: 'hiddenInset' }
  return { titleBarStyle: 'hidden', titleBarOverlay: titleBarColors() }
}

/** Matches --surface-2 and --text in theme.css. */
function titleBarColors(): Electron.TitleBarOverlay {
  const dark = nativeTheme.shouldUseDarkColors
  return { color: dark ? '#2b2936' : '#ecebf3', symbolColor: dark ? '#ecebf3' : '#1c1a24', height: TABSTRIP_HEIGHT }
}

const windows: RavenWindow[] = []
let extensions: () => ElectronChromeExtensions | undefined = () => undefined
/** Set while Raven quits: windows close one by one then, and the session must keep them all. */
let quitting = false

export function setupWindows(chromeExtensions: ElectronChromeExtensions): void {
  extensions = () => chromeExtensions
  onNewWindow(() => createWindow((tabs) => tabs.create()))
  app.on('before-quit', () => {
    saveSession(true)
    quitting = true
  })
}

export const allWindows = (): RavenWindow[] => windows.filter((w) => !w.win.isDestroyed())

/** The window in front, or the one used last. */
export function focusedWindow(): RavenWindow | undefined {
  const focused = BrowserWindow.getFocusedWindow()
  return allWindows().find((w) => w.win === focused) ?? allWindows().at(-1)
}

/** The window whose UI, assistant or tab this WebContents is. */
export function windowFor(wc: WebContents | number): RavenWindow | undefined {
  const id = typeof wc === 'number' ? wc : wc.id
  return allWindows().find(
    (w) => w.win.webContents.id === id || w.assistant.view.webContents.id === id || w.tabs.idOf(id) !== undefined
  )
}

/** Raven's own pages in every window: the only senders the main process trusts. */
export const uiContents = (): WebContents[] =>
  allWindows()
    .flatMap((w) => [w.win.webContents, w.assistant.view.webContents])
    .filter((wc) => !wc.isDestroyed())

let saveTimer: ReturnType<typeof setTimeout> | undefined

/** Remember what is open in every window, shortly after a change (or `now`). */
export function saveSession(now = false): void {
  if (quitting) return
  clearTimeout(saveTimer)
  const write = (): void => writeSession(allWindows().map((w) => w.tabs.snapshot()))
  if (now) write()
  else saveTimer = setTimeout(write, 1000)
}

/**
 * A new window. `start` opens its first tabs once the UI is ready.
 * `at` is where its top left corner goes (a tab dragged out of another window).
 */
export function createWindow(start: (tabs: TabManager) => void, at?: { x: number; y: number }): RavenWindow {
  const behind = focusedWindow()?.win.getBounds()
  const position = at ?? (behind ? { x: behind.x + 30, y: behind.y + 30 } : {})
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    ...position,
    minWidth: 480,
    minHeight: 360,
    title: 'RavenBrowser',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#16151c' : '#f6f5fa',
    autoHideMenuBar: true,
    ...titleBarOptions(),
    // Windows uses the multi-size .ico (crisp in the taskbar); macOS takes the icon from the app bundle.
    icon: process.platform === 'win32' ? iconIco : process.platform === 'darwin' ? undefined : iconPng,
    webPreferences: {
      preload: preloadPath('ui'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  // Keep the window buttons in the strip's colors when the theme changes.
  if (!frameless && process.platform !== 'darwin') {
    const recolor = (): void => {
      if (!win.isDestroyed()) win.setTitleBarOverlay(titleBarColors())
    }
    nativeTheme.on('updated', recolor)
    win.on('closed', () => nativeTheme.off('updated', recolor))
  }

  const tabs = new TabManager(win)
  const assistant = new AssistantOverlay(win)
  const ctx: RavenWindow = { win, tabs, assistant }
  const extra = windows.length > 0
  windows.push(ctx)
  tabs.onTopViews = () => assistant.raise()
  assistant.chromeHeight = () => tabs.chromeHeight
  assistant.onHidden = () => tabs.focusActive()
  tabs.onChange = () => saveSession()
  // A tab can move to another window, so shortcuts and menus look up where it is now.
  tabs.onNewContents = (wc) => {
    const where = (): RavenWindow => windowFor(wc) ?? focusedWindow() ?? ctx
    attachShortcuts(wc, where)
    attachContextMenu(wc, where)
  }
  tabs.tabEvents = {
    created: (wc) => extensions()?.addTab(wc, win),
    activated: (wc) => extensions()?.selectTab(wc),
    closed: (wc) => extensions()?.removeTab(wc)
  }
  // Closing the last tab closes the window, unless it is the only one.
  tabs.onEmpty = () => {
    if (allWindows().length < 2) return false
    win.close()
    return true
  }
  attachShortcuts(win.webContents, () => ctx)
  attachShortcuts(assistant.view.webContents, () => ctx)

  // Closing the only window quits Raven: keep its tabs for next time.
  win.on('close', () => {
    if (allWindows().length < 2) {
      saveSession(true)
      quitting = true
    }
    tabs.closing = true
  })
  win.on('closed', () => {
    windows.splice(windows.indexOf(ctx), 1)
    // macOS keeps running with no windows; the next one starts saving again.
    if (!windows.length) {
      quitting = false
      // The workspace doesn't keep Raven running on its own.
      closeWorkspace()
    } else saveSession()
  })

  // Don't let Raven's own UI navigate away from itself.
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  void loadUiPage(win.webContents, 'chrome', extra ? '?extra' : '').then(() => start(tabs))
  return ctx
}

/** How far below a window's top a dropped tab still counts as being on its tab strip. */
const DROP_HEIGHT = 60

/**
 * A tab was dragged out of its strip and released at a point on the screen: it
 * joins the window whose tab strip is there, or else gets a window of its own.
 */
export function detachTab(source: RavenWindow, id: number, x: number, y: number): void {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return
  const target = allWindows().find((w) => {
    if (w === source || w.win.isMinimized()) return false
    const b = w.win.getContentBounds()
    return x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + DROP_HEIGHT
  })
  // A window's only tab is already in a window of its own.
  if (!target && source.tabs.count < 2) return
  const tab = source.tabs.release(id)
  if (!tab) return
  if (target) {
    target.tabs.adopt(tab)
    target.win.focus()
  } else {
    const area = screen.getDisplayNearestPoint({ x: Math.round(x), y: Math.round(y) }).workArea
    const at = { x: Math.max(area.x, Math.round(x) - 120), y: Math.max(area.y, Math.round(y) - 20) }
    createWindow((tabs) => tabs.adopt(tab), at)
  }
  if (!source.tabs.count) source.win.close()
}
