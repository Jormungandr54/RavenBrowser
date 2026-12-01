import { app, BrowserWindow, Menu, nativeTheme } from 'electron'
import appIcon from '../../build/icon.png?asset'
import { AssistantOverlay } from './assistant'
import { attachContextMenu, attachShortcuts } from './browser/commands'
import { loadSavedSession, TabManager, toUrl } from './browser/tabs'
import type { ElectronChromeExtensions } from 'electron-chrome-extensions'
import { setupChromeExtensions } from './extensions/chromeApi'
import { ExtensionManager } from './extensions/manager'
import { registerIpc } from './ipc'
import { handleUiScheme, loadUiPage, preloadPath, registerUiScheme } from './paths'
import { setBlockedListener } from './privacy/blocker'
import { browsingSession, hardenSession } from './privacy/session'
import { settingsStore } from './settings/store'
import { setupUpdater } from './updater'

// One window per app instance; a second launch focuses the existing one.
if (!app.requestSingleInstanceLock()) app.quit()

registerUiScheme()

// Chromium only uses the Linux keychain on desktops it recognizes (GNOME, KDE,
// XFCE…). On others, like Hyprland or Sway, it silently falls back to a fixed
// key, which would leave saved passwords and API keys unprotected. Outside KDE
// (kwallet), ask for the Secret Service (gnome-keyring, KeePassXC…) unless the
// user picked a store with --password-store.
if (
  process.platform === 'linux' &&
  !app.commandLine.hasSwitch('password-store') &&
  !/kde/i.test(process.env.XDG_CURRENT_DESKTOP ?? '')
) {
  app.commandLine.appendSwitch('password-store', 'gnome-libsecret')
}

/**
 * Tiling Wayland compositors (Hyprland, Sway…) draw no title bars, so Electron
 * would draw its own above the tab strip. There the window has no frame and
 * the tab strip, already a drag area, works as the title bar. Desktops with
 * window buttons (GNOME, KDE, Windows, macOS) keep the normal frame.
 */
const TILING_COMPOSITOR = /hyprland|sway|river|niri|qtile/i
const frameless = process.platform === 'linux' && TILING_COMPOSITOR.test(process.env.XDG_CURRENT_DESKTOP ?? '')

function applyTheme(): void {
  nativeTheme.themeSource = settingsStore().get().theme
}

let extensions: ExtensionManager
let chromeExtensions: ElectronChromeExtensions
let current: { win: BrowserWindow; tabs: TabManager } | undefined

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 480,
    minHeight: 360,
    title: 'RavenBrowser',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#16151c' : '#f6f5fa',
    autoHideMenuBar: true,
    frame: !frameless,
    // macOS takes the icon from the app bundle.
    icon: process.platform === 'darwin' ? undefined : appIcon,
    webPreferences: {
      preload: preloadPath('ui'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  const tabs = new TabManager(win)
  const assistant = new AssistantOverlay(win)
  tabs.onTopViews = () => assistant.raise()
  assistant.chromeHeight = () => tabs.chromeHeight
  assistant.onHidden = () => tabs.focusActive()
  const ctx = { win, tabs, assistant }
  tabs.onNewContents = (wc) => {
    attachShortcuts(wc, ctx)
    attachContextMenu(wc, ctx)
  }
  current = { win, tabs }
  win.on('closed', () => {
    if (current?.win === win) current = undefined
  })
  tabs.tabEvents = {
    created: (wc) => chromeExtensions.addTab(wc, win),
    activated: (wc) => chromeExtensions.selectTab(wc),
    closed: (wc) => chromeExtensions.removeTab(wc)
  }
  attachShortcuts(win.webContents, ctx)
  attachShortcuts(assistant.view.webContents, ctx)

  registerIpc({
    win,
    tabs,
    assistant,
    extensions,
    trusted: () =>
      win.isDestroyed()
        ? []
        : [win.webContents, assistant.view.webContents].filter((wc) => !wc.isDestroyed()),
    onDispose: (fn) => win.on('closed', fn)
  })

  // Don't let Raven's own UI navigate away from itself.
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  const { homepage: home, startup } = settingsStore().get()
  const saved = startup === 'restore' ? loadSavedSession() : undefined
  void loadUiPage(win.webContents, 'chrome').then(() => {
    if (saved) tabs.restore(saved)
    else tabs.create(home ? toUrl(home) : undefined)
  })

  app.on('second-instance', () => {
    if (win.isMinimized()) win.restore()
    win.focus()
  })
}

app.whenReady().then(async () => {
  handleUiScheme()
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null)
  applyTheme()
  settingsStore().onChange(applyTheme)
  setBlockedListener((webContentsId) => current?.tabs.recordTrackerBlocked(webContentsId))
  hardenSession(browsingSession())
  // Extensions must be loaded before pages open so their scripts run on them.
  chromeExtensions = setupChromeExtensions(browsingSession(), () => current)
  extensions = new ExtensionManager(browsingSession())
  await extensions.loadAll()
  createWindow()
  setupUpdater()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
