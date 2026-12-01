import { dialog, ipcMain, type BrowserWindow, type WebContents } from 'electron'
import Anthropic from '@anthropic-ai/sdk'
import {
  type AssistantMode,
  type ChatEvent,
  type ChatOptions,
  type DownloadAction,
  type Favorite,
  IPC,
  type Settings
} from '@shared/types'
import { chat, listProviders, resetConversations } from './ai'
import { browserToolset } from './ai/browserTools'
import { PAGE_TEXT_LIMIT, type PageContext, withPage } from './ai/conversation'
import type { AssistantOverlay } from './assistant'
import { listAccounts, signOut } from './browser/accounts'
import { showMainMenu, showShieldMenu, toggleFavorite } from './browser/commands'
import { downloads } from './browser/downloads'
import { history } from './browser/history'
import type { ExtensionManager } from './extensions/manager'
import { registerPasswordIpc } from './passwords/ipc'
import { CMP_RULES } from '../preload/consent/rules'
import { blockLog } from './privacy/blockLog'
import { consentLog } from './privacy/consentLog'
import { browsingSession } from './privacy/session'
import type { TabManager } from './browser/tabs'
import { settingsStore } from './settings/store'
import { checkForUpdates, installUpdate, onUpdateChange, updateInfo } from './updater'

/**
 * Wires IPC between Raven's own UI (chrome + assistant) and the main process.
 * Only Raven's UI views are trusted; websites can only reach the two
 * consent:* channels.
 */
export function registerIpc(opts: {
  win: BrowserWindow
  tabs: TabManager
  assistant: AssistantOverlay
  extensions: ExtensionManager
  trusted: () => WebContents[]
  onDispose: (fn: () => void) => void
}): void {
  const { tabs, assistant } = opts
  const store = settingsStore()

  // Re-registering (macOS re-creates the window on dock click) replaces old handlers.
  for (const channel of Object.values(IPC)) {
    ipcMain.removeHandler(channel)
    ipcMain.removeAllListeners(channel)
  }

  const isTrusted = (sender: WebContents): boolean => opts.trusted().some((wc) => wc.id === sender.id)
  const handle = <A extends unknown[], R>(channel: string, fn: (...args: A) => R): void => {
    ipcMain.handle(channel, (event, ...args) => {
      if (!isTrusted(event.sender)) throw new Error('Untrusted sender')
      return fn(...(args as A))
    })
  }

  // ---- tabs
  handle(IPC.tabsNew, (url?: string) => tabs.create(url))
  handle(IPC.tabsClose, (id: number) => tabs.close(id))
  handle(IPC.tabsActivate, (id: number) => tabs.activate(id))
  handle(IPC.tabsNavigate, (id: number, input: string) => tabs.navigate(id, input))
  handle(IPC.tabsBack, (id: number) => tabs.get(id)?.webContents.navigationHistory.goBack())
  handle(IPC.tabsForward, (id: number) => tabs.get(id)?.webContents.navigationHistory.goForward())
  handle(IPC.tabsReload, (id: number) => tabs.get(id)?.webContents.reload())
  handle(IPC.tabsState, () => tabs.state())
  handle(IPC.tabsFind, (id: number, text: string, forward: boolean, findNext: boolean) =>
    tabs.find(id, text, forward, findNext)
  )
  handle(IPC.tabsStopFind, (id: number) => tabs.stopFind(id))
  handle(IPC.tabsZoom, (id: number, direction: 1 | -1 | 0) => tabs.zoom(id, direction))

  // ---- history
  handle(IPC.historyList, (limit?: number) => history().list(limit))
  handle(IPC.historyClear, () => {
    history().clear()
    consentLog().clear()
    blockLog().clear()
  })

  // ---- privacy report (what was blocked, per site)
  handle(IPC.privacyReport, () => ({ sites: blockLog().list(), banners: consentLog().all() }))
  handle(IPC.privacyReportClear, () => {
    blockLog().clear()
    consentLog().clear()
  })
  handle(IPC.historyRemove, (url: string) => history().remove(String(url)))

  // ---- downloads
  handle(IPC.downloadsList, () => downloads().all())
  handle(IPC.downloadsAction, (id: string, action: DownloadAction) => downloads().act(id, action))
  opts.onDispose(
    downloads().onChange((list) => {
      if (!opts.win.isDestroyed()) opts.win.webContents.send(IPC.downloadsChanged, list)
    })
  )

  // ---- passwords
  registerPasswordIpc({ handle, chrome: () => (opts.win.isDestroyed() ? undefined : opts.win.webContents) })

  // ---- accounts (signed-in sites)
  handle(IPC.accountsList, () => listAccounts(browsingSession()))
  handle(IPC.accountsSignOut, (site: string) => signOut(browsingSession(), site))

  // ---- extensions
  handle(IPC.extensionsList, () => opts.extensions.list())
  handle(IPC.extensionsInstall, (input: string) => opts.extensions.installFromStore(input))
  handle(IPC.extensionsLoadFolder, async () => {
    const pick = await dialog.showOpenDialog(opts.win, {
      title: 'Choose an unpacked extension folder (with manifest.json)',
      properties: ['openDirectory']
    })
    if (pick.canceled || !pick.filePaths[0]) return null
    return opts.extensions.loadFolder(pick.filePaths[0])
  })
  handle(IPC.extensionsSetEnabled, (id: string, enabled: boolean) => opts.extensions.setEnabled(id, enabled))
  handle(IPC.extensionsRemove, (id: string) => opts.extensions.remove(id))

  // ---- favorites
  const ctx = { win: opts.win, tabs, assistant }
  handle(IPC.favoritesToggle, () => toggleFavorite(ctx))
  handle(IPC.favoritesAdd, (fav: Favorite) => {
    const { favorites } = store.get()
    if (!favorites.some((f) => f.url === fav.url)) store.update({ favorites: [...favorites, fav] })
  })
  handle(IPC.favoritesRemove, (url: string) =>
    store.update({ favorites: store.get().favorites.filter((f) => f.url !== url) })
  )

  // ---- updates
  handle(IPC.updateInfo, () => updateInfo())
  handle(IPC.updateCheck, () => checkForUpdates())
  handle(IPC.updateInstall, () => installUpdate())
  opts.onDispose(
    onUpdateChange((info) => {
      if (!opts.win.isDestroyed()) opts.win.webContents.send(IPC.updateChanged, info)
    })
  )

  // ---- settings
  handle(IPC.settingsGet, () => store.get())
  handle(IPC.settingsSet, (patch: Partial<Settings>) => store.update(patch))
  opts.onDispose(
    store.onChange((s) => {
      for (const wc of opts.trusted()) wc.send(IPC.settingsChanged, s)
    })
  )

  // ---- assistant overlay + chrome UI
  handle(IPC.assistantMode, (mode: AssistantMode) => assistant.setMode(mode))
  handle(IPC.assistantLeave, () => assistant.leave())
  handle(IPC.chromePanel, (open: boolean) => tabs.setPanelOpen(open))
  handle(IPC.chromeMenu, () => showMainMenu(ctx))
  handle(IPC.chromeShieldMenu, (x: number, y: number) => showShieldMenu(ctx, Number(x) || 0, Number(y) || 0))
  handle(IPC.chromeHeight, (px: number) => tabs.setChromeHeight(px))
  handle(IPC.assistantAskFromUi, (text: string) => assistant.ask(text))

  // ---- AI
  const tools = browserToolset(tabs)
  const running = new Map<string, AbortController>()
  handle(IPC.aiProviders, () => listProviders())
  handle(IPC.aiSetKey, (provider: string, key: string | null) => store.setApiKey(provider, key))
  handle(IPC.aiCancel, (requestId: string) => running.get(requestId)?.abort())
  handle(IPC.aiReset, () => {
    for (const c of running.values()) c.abort()
    resetConversations()
  })

  handle(IPC.aiChat, async (requestId: string, text: string, options: ChatOptions) => {
    const sender = assistant.view.webContents
    const send = (e: ChatEvent): void => {
      if (!sender.isDestroyed()) sender.send(IPC.aiEvent, e)
    }
    const { ai } = store.get()
    if (!ai.enabled) return send({ requestId, type: 'error', message: 'The assistant is turned off in Settings.' })

    const controller = new AbortController()
    running.set(requestId, controller)
    const page = await pageContext(tabs, options.includePage)
    if (page?.trimmed)
      send({
        requestId,
        type: 'notice',
        text: `This page is long, so only its first ${PAGE_TEXT_LIMIT.toLocaleString()} characters were sent.`
      })

    try {
      const reply = await chat(ai.provider, {
        model: ai.model,
        userText: withPage(text, page?.context),
        customInstructions: ai.customInstructions,
        replyLength: ai.replyLength,
        memory: ai.memory,
        tools,
        signal: controller.signal,
        onDelta: (delta) => send({ requestId, type: 'delta', text: delta }),
        onAction: (line) => send({ requestId, type: 'action', text: line })
      })
      send({ requestId, type: 'done', usage: reply.usage })
    } catch (err) {
      if (controller.signal.aborted || err instanceof Anthropic.APIUserAbortError) send({ requestId, type: 'done' })
      else send({ requestId, type: 'error', message: err instanceof Error ? err.message : String(err) })
    } finally {
      running.delete(requestId)
    }
  })

  // ---- cookie rejection (called from the page preload inside websites)
  ipcMain.on(IPC.consentConfig, (event) => {
    const { cookieRejection } = store.get()
    let host = ''
    try {
      host = new URL(event.sender.getURL()).hostname
    } catch {
      /* about:blank etc. */
    }
    const allowed = cookieRejection.allowlist.some((h) => host === h || host.endsWith(`.${h}`))
    event.returnValue = { enabled: cookieRejection.enabled && !allowed }
  })
  // The page says which consent platform it was; it's untrusted, so only known names are kept.
  ipcMain.on(IPC.consentRejected, (event, platform: unknown) => {
    const known = CMP_RULES.some((r) => r.name === platform)
    tabs.recordBannerRejected(event.sender.id, known ? String(platform) : 'other')
  })
}

/** What the assistant gets to know about the current page. Page text only when asked. */
async function pageContext(
  tabs: TabManager,
  includeText: boolean
): Promise<{ context: PageContext; trimmed: boolean } | undefined> {
  const info = tabs.activeInfo()
  const wc = tabs.active()?.webContents
  if (!info || info.isNewTab || !wc || !/^https?:/i.test(info.url)) return undefined
  const read = (code: string): Promise<string> =>
    wc.executeJavaScript(code, false).then(String, () => '')
  const selection = (await read('String(window.getSelection() ?? "")')).trim()
  let text = includeText ? (await read('document.body ? document.body.innerText : ""')).replace(/\n{3,}/g, '\n\n').trim() : ''
  const trimmed = text.length > PAGE_TEXT_LIMIT
  if (trimmed) text = text.slice(0, PAGE_TEXT_LIMIT)
  return {
    context: { url: info.url, title: info.title, selection: selection || undefined, text: text || undefined },
    trimmed
  }
}
