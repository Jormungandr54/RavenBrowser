import { app, BrowserWindow, Menu, nativeTheme } from 'electron'
import { loadSavedSession } from './browser/session'
import { toUrl } from './browser/tabs'
import { setupChromeExtensions } from './extensions/chromeApi'
import { ExtensionManager } from './extensions/manager'
import { registerIpc } from './ipc'
import { handleUiScheme, registerUiScheme } from './paths'
import { setBlockedListener } from './privacy/blocker'
import { browsingSession, hardenSession } from './privacy/session'
import { settingsStore } from './settings/store'
import { setupUpdater } from './updater'
import { allWindows, createWindow, focusedWindow, setupWindows, windowFor } from './windows'

// One window per app instance; a second launch focuses the existing one.
if (!app.requestSingleInstanceLock()) app.quit()

// Windows groups taskbar buttons and picks their icon by this id; without it,
// a development build shows Electron's icon instead of Raven's.
if (process.platform === 'win32') app.setAppUserModelId('org.ravenbrowser.app')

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

function applyTheme(): void {
  nativeTheme.themeSource = settingsStore().get().theme
}

/** Start-up: the windows from last time, or one new window. */
function openStartWindows(): void {
  const { homepage: home, startup } = settingsStore().get()
  const saved = startup === 'restore' ? loadSavedSession() : []
  if (!saved.length) createWindow((tabs) => tabs.create(home ? toUrl(home) : undefined))
  else for (const window of saved) createWindow((tabs) => tabs.restore(window))
}

// A second launch brings Raven to the front.
app.on('second-instance', () => {
  const current = focusedWindow()
  if (current?.win.isMinimized()) current.win.restore()
  current?.win.focus()
})

app.whenReady().then(async () => {
  handleUiScheme()
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null)
  applyTheme()
  settingsStore().onChange(applyTheme)
  setBlockedListener((webContentsId, url, type) => {
    for (const w of allWindows()) w.tabs.recordTrackerBlocked(webContentsId, url, type)
  })
  hardenSession(browsingSession())
  // Extensions must be loaded before pages open so their scripts run on them.
  setupWindows(setupChromeExtensions(browsingSession(), focusedWindow, windowFor))
  const extensions = new ExtensionManager(browsingSession())
  await extensions.loadAll()
  registerIpc(extensions)
  openStartWindows()
  setupUpdater()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) openStartWindows()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
