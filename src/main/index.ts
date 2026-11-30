import { app, BrowserWindow, Menu, nativeTheme } from 'electron'
import { AssistantOverlay } from './assistant'
import { attachContextMenu, attachShortcuts } from './browser/commands'
import { TabManager, toUrl } from './browser/tabs'
import { registerIpc } from './ipc'
import { loadUiPage, preloadPath } from './paths'
import { browsingSession, hardenSession } from './privacy/session'
import { settingsStore } from './settings/store'

// One window per app instance; a second launch focuses the existing one.
if (!app.requestSingleInstanceLock()) app.quit()

function applyTheme(): void {
  nativeTheme.themeSource = settingsStore().get().theme
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 480,
    minHeight: 360,
    title: 'RavenBrowser',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#16151c' : '#f6f5fa',
    autoHideMenuBar: true,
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
  const ctx = { win, tabs, assistant }
  tabs.onNewContents = (wc) => {
    attachShortcuts(wc, ctx)
    attachContextMenu(wc, ctx)
  }
  attachShortcuts(win.webContents, ctx)
  attachShortcuts(assistant.view.webContents, ctx)

  registerIpc({
    win,
    tabs,
    assistant,
    trusted: () =>
      win.isDestroyed()
        ? []
        : [win.webContents, assistant.view.webContents].filter((wc) => !wc.isDestroyed()),
    onDispose: (fn) => win.on('closed', fn)
  })

  // Don't let Raven's own UI navigate away from itself.
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  const home = settingsStore().get().homepage
  void loadUiPage(win.webContents, 'chrome').then(() => tabs.create(home ? toUrl(home) : undefined))

  app.on('second-instance', () => {
    if (win.isMinimized()) win.restore()
    win.focus()
  })
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null)
  applyTheme()
  settingsStore().onChange(applyTheme)
  hardenSession(browsingSession())
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
