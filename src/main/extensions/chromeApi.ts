import { type BrowserWindow, session, type Session } from 'electron'
import { ElectronChromeExtensions } from 'electron-chrome-extensions'
import type { TabManager } from '../browser/tabs'

interface Browser {
  win: BrowserWindow
  tabs: TabManager
}

/**
 * Electron only knows part of Chrome's extension APIs. electron-chrome-extensions
 * adds the rest (chrome.tabs, chrome.windows, toolbar buttons and their popups,
 * context menus…) and we tell it how Raven's tabs work.
 */
export function setupChromeExtensions(ses: Session, browser: () => Browser | undefined): ElectronChromeExtensions {
  // Extension icons in the toolbar are served over crx:// in the UI's session.
  ElectronChromeExtensions.handleCRXProtocol(session.defaultSession)

  return new ElectronChromeExtensions({
    session: ses,
    async createTab(details) {
      const b = browser()
      if (!b) throw new Error('No browser window')
      const id = b.tabs.create(details.url, { background: details.active === false })
      return [b.tabs.get(id)!.webContents, b.win]
    },
    // Extensions name tabs by WebContents; Raven's tab ids are its own.
    selectTab(tab) {
      const b = browser()
      const id = b?.tabs.idOf(tab)
      if (id !== undefined) b!.tabs.activate(id)
    },
    removeTab(tab) {
      const b = browser()
      const id = b?.tabs.idOf(tab)
      if (id !== undefined) b!.tabs.close(id)
    },
    async createWindow(details) {
      // Raven has one window: open the requested pages as tabs instead.
      const b = browser()
      if (!b) throw new Error('No browser window')
      const urls = ([] as string[]).concat(details.url ?? [])
      for (const url of urls) b.tabs.create(url)
      if (!urls.length) b.tabs.create()
      return b.win
    }
  })
}
