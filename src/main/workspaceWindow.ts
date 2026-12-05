// The workspace window (notes as cards and as a graph). One at a time, created only when
// asked for, so it costs nothing while closed.
import { BrowserWindow, nativeTheme, type WebContents } from 'electron'
import { loadUiPage, preloadPath } from './paths'

let win: BrowserWindow | undefined

export function openWorkspace(): void {
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore()
    return win.focus()
  }
  win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 640,
    minHeight: 440,
    title: 'Raven',
    autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#16151c' : '#f6f5fa',
    webPreferences: { preload: preloadPath('workspace'), sandbox: true, contextIsolation: true, nodeIntegration: false }
  })
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.on('closed', () => (win = undefined))
  void loadUiPage(win.webContents, 'workspace')
}

export const workspaceContents = (): WebContents | undefined => (win && !win.isDestroyed() ? win.webContents : undefined)

export const closeWorkspace = (): void => {
  if (win && !win.isDestroyed()) win.close()
}
