import { type BrowserWindow, clipboard, Menu, MenuItem, type MenuItemConstructorOptions, type WebContents } from 'electron'
import { ElectronChromeExtensions } from 'electron-chrome-extensions'
import { type ChromeCommand, IPC } from '@shared/types'
import type { AssistantOverlay } from '../assistant'
import { settingsStore } from '../settings/store'
import { searchUrl, type TabManager } from './tabs'

interface Ctx {
  win: BrowserWindow
  tabs: TabManager
  assistant: AssistantOverlay
}

export function sendChromeCommand(ctx: Ctx, command: ChromeCommand): void {
  if (ctx.win.isDestroyed()) return
  ctx.win.webContents.focus()
  ctx.win.webContents.send(IPC.chromeCommand, command)
}

/** Add or remove the active page from favorites (☆ button / Ctrl+D). */
export function toggleFavorite(ctx: Ctx): void {
  const tab = ctx.tabs.activeInfo()
  if (!tab || tab.isNewTab || !/^https?:/i.test(tab.url)) return
  const { favorites } = settingsStore().get()
  const exists = favorites.some((f) => f.url === tab.url)
  settingsStore().update({
    favorites: exists
      ? favorites.filter((f) => f.url !== tab.url)
      : [...favorites, { title: tab.title, url: tab.url, icon: tab.favicon }]
  })
}

/** Ctrl+Shift+B: show or hide favorites under the toolbar. */
export function toggleBookmarksBar(): void {
  settingsStore().update({ bookmarksBar: !settingsStore().get().bookmarksBar })
}

/**
 * Browser keyboard shortcuts, handled in the main process so they work
 * wherever focus is: in a page, the toolbar or the assistant.
 */
export function attachShortcuts(wc: WebContents, ctx: Ctx): void {
  const mac = process.platform === 'darwin'
  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return
    const mod = mac ? input.meta : input.control
    const key = input.key.length === 1 ? input.key.toLowerCase() : input.key
    const id = ctx.tabs.activeTabId()
    const page = id === null ? undefined : ctx.tabs.get(id)?.webContents
    const run = (fn: () => void): void => {
      event.preventDefault()
      fn()
    }

    // Ctrl+Shift+A ("A" for assistant; Cmd+Shift+A on macOS): call or send away the
    // assistant. Every keyboard has these keys, and the combination types nothing.
    // Shortcuts match the character a key types (input.key), not its position, so
    // they follow the user's layout (on Dvorak, Ctrl+T is the key labeled T).
    if (mod && input.shift && !input.alt && key === 'a' && !input.isAutoRepeat) return run(() => ctx.assistant.toggle())

    if (mod && !input.shift && key === 't') return run(() => ctx.tabs.create())
    if (mod && input.shift && key === 't') return run(() => ctx.tabs.reopenClosed())
    if (mod && !input.shift && (key === 'w' || key === 'F4')) return run(() => id !== null && ctx.tabs.close(id))
    if (mod && key === 'Tab') return run(() => ctx.tabs.cycle(input.shift ? -1 : 1))
    if (mod && key === 'PageDown') return run(() => ctx.tabs.cycle(1))
    if (mod && key === 'PageUp') return run(() => ctx.tabs.cycle(-1))
    if (mod && /^[1-9]$/.test(key)) return run(() => ctx.tabs.activateIndex(Number(key)))

    if ((mod && key === 'l') || key === 'F6' || (input.alt && key === 'd'))
      return run(() => sendChromeCommand(ctx, 'focus-address'))
    if (mod && key === 'f') return run(() => sendChromeCommand(ctx, 'find'))
    if (mod && key === ',') return run(() => sendChromeCommand(ctx, 'settings'))
    // History: Ctrl+H, or Cmd+Y on macOS (Cmd+H hides the app there), like Chrome.
    if (mod && !input.shift && key === (mac ? 'y' : 'h')) return run(() => sendChromeCommand(ctx, 'history'))

    if ((mod && key === 'r') || key === 'F5') {
      const hard = input.shift || (key === 'F5' && input.control)
      return run(() => (hard ? page?.reloadIgnoringCache() : page?.reload()))
    }
    const back = mac ? mod && key === '[' : input.alt && key === 'ArrowLeft'
    const forward = mac ? mod && key === ']' : input.alt && key === 'ArrowRight'
    if (back) return run(() => page?.navigationHistory.goBack())
    if (forward) return run(() => page?.navigationHistory.goForward())
    if (input.alt && key === 'Home') return run(() => id !== null && ctx.tabs.goHome(id))

    if (mod && (key === '=' || key === '+')) return run(() => id !== null && ctx.tabs.zoom(id, 1))
    if (mod && (key === '-' || key === '_')) return run(() => id !== null && ctx.tabs.zoom(id, -1))
    if (mod && key === '0') return run(() => id !== null && ctx.tabs.zoom(id, 0))

    if (key === 'F12' || (mod && input.shift && (key === 'i' || key === 'j' || key === 'c')))
      return run(() => id !== null && ctx.tabs.toggleDevTools(id))
    if (mod && !input.shift && key === 'u') return run(() => id !== null && void ctx.tabs.viewSource(id))
    if (mod && input.shift && key === 'b') return run(() => toggleBookmarksBar())
    if (mod && !input.shift && key === 'j') return run(() => sendChromeCommand(ctx, 'downloads'))
    if (mod && key === 'd') return run(() => toggleFavorite(ctx))
    if (mod && key === 'p') return run(() => page?.print())
    if (key === 'F11') return run(() => ctx.win.setFullScreen(!ctx.win.isFullScreen()))
  })
}

/** The ⋮ menu in the toolbar. */
export function showMainMenu(ctx: Ctx): void {
  const id = ctx.tabs.activeTabId()
  const mod = process.platform === 'darwin' ? 'Cmd' : 'Ctrl'
  Menu.buildFromTemplate([
    { label: 'New tab', accelerator: `${mod}+T`, click: () => ctx.tabs.create() },
    { label: 'Reopen closed tab', accelerator: `${mod}+Shift+T`, click: () => ctx.tabs.reopenClosed() },
    { type: 'separator' },
    { label: 'History', accelerator: process.platform === 'darwin' ? 'Cmd+Y' : 'Ctrl+H', click: () => sendChromeCommand(ctx, 'history') },
    { label: 'Downloads', accelerator: `${mod}+J`, click: () => sendChromeCommand(ctx, 'downloads') },
    { label: 'Passwords', click: () => sendChromeCommand(ctx, 'passwords') },
    { label: 'Accounts', click: () => sendChromeCommand(ctx, 'accounts') },
    { label: 'Extensions', click: () => sendChromeCommand(ctx, 'extensions') },
    { label: 'Settings', accelerator: `${mod}+,`, click: () => sendChromeCommand(ctx, 'settings') },
    { type: 'separator' },
    {
      label: 'Show bookmarks bar',
      type: 'checkbox',
      checked: settingsStore().get().bookmarksBar,
      accelerator: `${mod}+Shift+B`,
      click: () => toggleBookmarksBar()
    },
    { label: 'Find in page…', accelerator: `${mod}+F`, click: () => sendChromeCommand(ctx, 'find') },
    { label: 'Print…', accelerator: `${mod}+P`, click: () => id !== null && ctx.tabs.get(id)?.webContents.print() },
    { label: 'Developer tools', accelerator: 'F12', click: () => id !== null && ctx.tabs.toggleDevTools(id) },
    { label: 'Call Raven', accelerator: `${mod}+Shift+A`, click: () => ctx.assistant.toggle() }
  ]).popup({ window: ctx.win })
}

/** Right-click menu for web pages, like Chrome/Firefox. */
export function attachContextMenu(wc: WebContents, ctx: Ctx): void {
  wc.on('context-menu', (_e, params) => {
    const items: MenuItemConstructorOptions[] = []
    const sep = (): void => {
      if (items.length && items[items.length - 1].type !== 'separator') items.push({ type: 'separator' })
    }

    if (params.linkURL) {
      items.push(
        { label: 'Open link in new tab', click: () => ctx.tabs.create(params.linkURL, { background: true }) },
        { label: 'Copy link address', click: () => clipboard.writeText(params.linkURL) }
      )
      sep()
    }
    if (params.mediaType === 'image' && params.srcURL) {
      items.push(
        { label: 'Open image in new tab', click: () => ctx.tabs.create(params.srcURL, { background: true }) },
        { label: 'Copy image', click: () => wc.copyImageAt(params.x, params.y) },
        { label: 'Copy image address', click: () => clipboard.writeText(params.srcURL) }
      )
      sep()
    }
    if (params.isEditable) {
      items.push(
        { role: 'undo', enabled: params.editFlags.canUndo },
        { role: 'redo', enabled: params.editFlags.canRedo },
        { type: 'separator' },
        { role: 'cut', enabled: params.editFlags.canCut },
        { role: 'copy', enabled: params.editFlags.canCopy },
        { role: 'paste', enabled: params.editFlags.canPaste },
        { role: 'selectAll' }
      )
      sep()
    } else if (params.selectionText.trim()) {
      const text = params.selectionText.trim()
      const short = text.length > 30 ? `${text.slice(0, 30)}…` : text
      items.push(
        { role: 'copy' },
        { label: `Search for “${short}”`, click: () => ctx.tabs.create(searchUrl(text)) },
        { label: 'Ask Raven about this', click: () => ctx.assistant.ask(`Explain this:\n"${text}"`) }
      )
      sep()
    }
    if (!params.linkURL && !params.isEditable && !params.selectionText.trim() && params.mediaType === 'none') {
      items.push(
        { label: 'Back', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() },
        { label: 'Forward', enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() },
        { label: 'Reload', click: () => wc.reload() },
        { type: 'separator' },
        { label: 'Add to favorites', click: () => toggleFavorite(ctx) },
        { label: 'Ask Raven about this page', click: () => ctx.assistant.ask('Summarize this page for me.', true) },
        { label: 'Print…', click: () => wc.print() }
      )
      sep()
    }
    const id = ctx.tabs.activeTabId()
    items.push(
      { label: 'View page source', click: () => id !== null && void ctx.tabs.viewSource(id) },
      { label: 'Inspect', click: () => ctx.tabs.inspectElement(wc, params.x, params.y) }
    )
    const menu = Menu.buildFromTemplate(items)
    // Items added by extensions (chrome.contextMenus).
    const extra = ElectronChromeExtensions.fromSession(wc.session)?.getContextMenuItems(wc, params) ?? []
    if (extra.length) {
      menu.append(new MenuItem({ type: 'separator' }))
      for (const item of extra) menu.append(item)
    }
    menu.popup()
  })
}
