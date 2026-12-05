import { type BrowserWindow, clipboard, Menu, MenuItem, type MenuItemConstructorOptions, type WebContents } from 'electron'
import { ElectronChromeExtensions } from 'electron-chrome-extensions'
import { intlLocale } from '@shared/i18n'
import { type ChromeCommand, GROUP_COLORS, IPC } from '@shared/types'
import type { AssistantOverlay } from '../assistant'
import { currentLanguage, t } from '../i18n'
import { settingsStore } from '../settings/store'
import { searchUrl, type TabManager } from './tabs'

interface Ctx {
  win: BrowserWindow
  tabs: TabManager
  assistant: AssistantOverlay
}

/** Set by windows.ts, which imports this file (so it can't be imported here). */
let openNewWindow: () => void = () => {}
export function onNewWindow(fn: () => void): void {
  openNewWindow = fn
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
export function attachShortcuts(wc: WebContents, where: () => Ctx): void {
  const mac = process.platform === 'darwin'
  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return
    const ctx = where()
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
    if (mod && !input.shift && key === 'n') return run(() => openNewWindow())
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

/** Asks the toolbar UI to show a box for the group's name. */
function renameGroup(ctx: Ctx, groupId: number): void {
  ctx.win.webContents.focus()
  ctx.win.webContents.send(IPC.tabsGroupRename, groupId)
}

/** Right-click on a tab. */
export function showTabMenu(ctx: Ctx, id: number): void {
  const current = ctx.tabs.groupOf(id)
  const others = ctx.tabs.groupList().filter((g) => g.id !== current)
  const items: MenuItemConstructorOptions[] = [
    {
      label: t('tabMenu.newGroup'),
      click: () => {
        const group = ctx.tabs.addToGroup(id)
        if (group !== undefined) renameGroup(ctx, group)
      }
    }
  ]
  if (others.length)
    items.push({
      label: t('tabMenu.addTo'),
      submenu: others.map((g, i) => ({ label: g.name || `${t('tabMenu.group')} ${i + 1}`, click: () => ctx.tabs.addToGroup(id, g.id) }))
    })
  if (current !== undefined) items.push({ label: t('tabMenu.remove'), click: () => ctx.tabs.removeFromGroup(id) })
  if (ctx.tabs.isSplit(id)) items.push({ label: t('tabMenu.unsplit'), click: () => ctx.tabs.endSplit() })
  else items.push({ label: t('tabMenu.split'), enabled: ctx.tabs.canSplitWith(id), click: () => ctx.tabs.splitWith(id) })
  items.push({ type: 'separator' }, { label: t('tab.close'), click: () => ctx.tabs.close(id) })
  Menu.buildFromTemplate(items).popup({ window: ctx.win })
}

/** Right-click on a group's label. */
export function showGroupMenu(ctx: Ctx, groupId: number): void {
  const group = ctx.tabs.groupList().find((g) => g.id === groupId)
  if (!group) return
  const colors: readonly string[] = GROUP_COLORS
  Menu.buildFromTemplate([
    { label: t('tabMenu.rename'), click: () => renameGroup(ctx, groupId) },
    { label: t('tabMenu.color'), click: () => ctx.tabs.updateGroup(groupId, { color: colors[(colors.indexOf(group.color) + 1) % colors.length] }) },
    { type: 'separator' },
    { label: t('tabMenu.ungroup'), click: () => ctx.tabs.ungroup(groupId) },
    { label: t('tabMenu.closeGroup'), click: () => ctx.tabs.closeGroup(groupId) }
  ]).popup({ window: ctx.win })
}

/** The ⋮ menu in the toolbar. */
export function showMainMenu(ctx: Ctx): void {
  const id = ctx.tabs.activeTabId()
  const mod = process.platform === 'darwin' ? 'Cmd' : 'Ctrl'
  Menu.buildFromTemplate([
    { label: t('toolbar.newTab'), accelerator: `${mod}+T`, click: () => ctx.tabs.create() },
    { label: t('menu.newWindow'), accelerator: `${mod}+N`, click: () => openNewWindow() },
    { label: t('menu.reopenTab'), accelerator: `${mod}+Shift+T`, click: () => ctx.tabs.reopenClosed() },
    { type: 'separator' },
    { label: t('nav.privacy'), click: () => sendChromeCommand(ctx, 'privacy') },
    { label: t('nav.history'), accelerator: process.platform === 'darwin' ? 'Cmd+Y' : 'Ctrl+H', click: () => sendChromeCommand(ctx, 'history') },
    { label: t('nav.downloads'), accelerator: `${mod}+J`, click: () => sendChromeCommand(ctx, 'downloads') },
    { label: t('nav.passwords'), click: () => sendChromeCommand(ctx, 'passwords') },
    { label: t('nav.accounts'), click: () => sendChromeCommand(ctx, 'accounts') },
    { label: t('nav.extensions'), click: () => sendChromeCommand(ctx, 'extensions') },
    { label: t('nav.settings'), accelerator: `${mod}+,`, click: () => sendChromeCommand(ctx, 'settings') },
    { type: 'separator' },
    {
      label: t('menu.bookmarksBar'),
      type: 'checkbox',
      checked: settingsStore().get().bookmarksBar,
      accelerator: `${mod}+Shift+B`,
      click: () => toggleBookmarksBar()
    },
    { label: t('menu.find'), accelerator: `${mod}+F`, click: () => sendChromeCommand(ctx, 'find') },
    { label: t('common.print'), accelerator: `${mod}+P`, click: () => id !== null && ctx.tabs.get(id)?.webContents.print() },
    { label: t('menu.devTools'), accelerator: 'F12', click: () => id !== null && ctx.tabs.toggleDevTools(id) },
    { label: t('menu.callRaven'), accelerator: `${mod}+Shift+A`, click: () => ctx.assistant.toggle() }
  ]).popup({ window: ctx.win })
}

/**
 * The shield's menu: what Raven blocked on this page, whether it rejected the
 * cookie banner (now or on an earlier visit), and per-site switches.
 */
export function showShieldMenu(ctx: Ctx, x: number, y: number): void {
  const id = ctx.tabs.activeTabId()
  const tab = ctx.tabs.activeInfo()
  if (id === null || !tab || tab.isNewTab || !/^https?:/i.test(tab.url)) return
  const host = new URL(tab.url).hostname.replace(/^www\./, '')
  const settings = settingsStore().get()
  const listed = (list: string[]): boolean => list.some((h) => host === h || host.endsWith(`.${h}`))
  const blockingHere = settings.privacy.blockTrackers && !listed(settings.privacy.blockerAllowlist)
  const rejectingHere = settings.cookieRejection.enabled && !listed(settings.cookieRejection.allowlist)
  const reload = (): void => ctx.tabs.get(id)?.webContents.reload()
  const rejectedOn = (time: number): string =>
    new Date(time).toDateString() === new Date().toDateString()
      ? t('shield.bannerRejectedToday')
      : t('shield.bannerRejectedOn', {
          date: new Date(time).toLocaleDateString(intlLocale(currentLanguage()), { day: 'numeric', month: 'long', year: 'numeric' })
        })

  const blocked = ctx.tabs.blockedHosts(id)
  const items: MenuItemConstructorOptions[] = [
    { label: host, enabled: false },
    { type: 'separator' },
    {
      label: !blockingHere
        ? t('shield.allowedHere')
        : tab.trackersBlocked
          ? t('shield.blocked', { count: tab.trackersBlocked })
          : t('shield.noTrackers'),
      enabled: false
    }
  ]
  if (blocked.length)
    items.push({
      label: t('shield.blockedSites'),
      submenu: blocked.slice(0, 15).map(([h, n]) => ({ label: `${h}  (${n})`, enabled: false }))
    })
  items.push({
    label: !rejectingHere
      ? t('shield.bannersAllowedHere')
      : tab.bannersRejected
        ? t('shield.bannerRejected')
        : tab.bannerRejectedAt
          ? rejectedOn(tab.bannerRejectedAt)
          : t('shield.noBanner'),
    enabled: false
  })
  // Switching a site off adds it to the matching "leave alone" list in Settings; switching it on removes it.
  const toggle = (key: 'privacy' | 'cookieRejection', on: boolean): void => {
    const s = settingsStore().get()
    const list = key === 'privacy' ? s.privacy.blockerAllowlist : s.cookieRejection.allowlist
    const next = on ? list.filter((h) => !(host === h || host.endsWith(`.${h}`))) : [...list, host]
    if (key === 'privacy') settingsStore().update({ privacy: { ...s.privacy, blockerAllowlist: next } })
    else settingsStore().update({ cookieRejection: { ...s.cookieRejection, allowlist: next } })
    reload()
  }
  items.push(
    { type: 'separator' },
    {
      label: t('shield.blockHere'),
      type: 'checkbox',
      checked: blockingHere,
      enabled: settings.privacy.blockTrackers,
      click: (item) => toggle('privacy', item.checked)
    },
    {
      label: t('shield.rejectHere'),
      type: 'checkbox',
      checked: rejectingHere,
      enabled: settings.cookieRejection.enabled,
      click: (item) => toggle('cookieRejection', item.checked)
    },
    { type: 'separator' },
    { label: t('shield.fullReport'), click: () => sendChromeCommand(ctx, 'privacy') },
    { label: t('shield.settings'), click: () => sendChromeCommand(ctx, 'settings') }
  )
  Menu.buildFromTemplate(items).popup({ window: ctx.win, x: Math.round(x), y: Math.round(y) })
}

/** Right-click menu for web pages, like Chrome/Firefox. */
export function attachContextMenu(wc: WebContents, where: () => Ctx): void {
  wc.on('context-menu', (_e, params) => {
    const ctx = where()
    const items: MenuItemConstructorOptions[] = []
    const sep = (): void => {
      if (items.length && items[items.length - 1].type !== 'separator') items.push({ type: 'separator' })
    }

    if (params.linkURL) {
      items.push(
        { label: t('context.openLinkInNewTab'), click: () => ctx.tabs.create(params.linkURL, { background: true }) },
        { label: t('context.copyLink'), click: () => clipboard.writeText(params.linkURL) }
      )
      sep()
    }
    if (params.mediaType === 'image' && params.srcURL) {
      items.push(
        { label: t('context.openImageInNewTab'), click: () => ctx.tabs.create(params.srcURL, { background: true }) },
        // Goes through the normal downloads (also data: images, like Google's thumbnails).
        { label: t('context.saveImage'), click: () => wc.downloadURL(params.srcURL) },
        { label: t('context.copyImage'), click: () => wc.copyImageAt(params.x, params.y) },
        { label: t('context.copyImageAddress'), click: () => clipboard.writeText(params.srcURL) }
      )
      sep()
    }
    if (params.isEditable) {
      items.push(
        { role: 'undo', label: t('edit.undo'), enabled: params.editFlags.canUndo },
        { role: 'redo', label: t('edit.redo'), enabled: params.editFlags.canRedo },
        { type: 'separator' },
        { role: 'cut', label: t('edit.cut'), enabled: params.editFlags.canCut },
        { role: 'copy', label: t('edit.copy'), enabled: params.editFlags.canCopy },
        { role: 'paste', label: t('edit.paste'), enabled: params.editFlags.canPaste },
        { role: 'selectAll', label: t('edit.selectAll') }
      )
      sep()
    } else if (params.selectionText.trim()) {
      const text = params.selectionText.trim()
      const short = text.length > 30 ? `${text.slice(0, 30)}…` : text
      items.push(
        { role: 'copy', label: t('edit.copy') },
        { label: t('context.searchFor', { text: short }), click: () => ctx.tabs.create(searchUrl(text)) },
        { label: t('context.askAbout'), click: () => ctx.assistant.ask(t('context.explainPrompt', { text })) }
      )
      sep()
    }
    if (!params.linkURL && !params.isEditable && !params.selectionText.trim() && params.mediaType === 'none') {
      items.push(
        { label: t('common.back'), enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() },
        { label: t('common.forward'), enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() },
        { label: t('common.reload'), click: () => wc.reload() },
        { type: 'separator' },
        { label: t('toolbar.addFavorite'), click: () => toggleFavorite(ctx) },
        { label: t('context.askAboutPage'), click: () => ctx.assistant.ask(t('context.summarizePrompt'), true) },
        { label: t('common.print'), click: () => wc.print() }
      )
      sep()
    }
    const id = ctx.tabs.activeTabId()
    items.push(
      { label: t('context.viewSource'), click: () => id !== null && void ctx.tabs.viewSource(id) },
      { label: t('context.inspect'), click: () => ctx.tabs.inspectElement(wc, params.x, params.y) }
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
