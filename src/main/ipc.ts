import { BrowserWindow, dialog, ipcMain, type WebContents } from 'electron'
import Anthropic from '@anthropic-ai/sdk'
import {
  type AssistantMode,
  type ChatEvent,
  type ChatOptions,
  type DownloadAction,
  type Favorite,
  IPC,
  type Settings,
  type TabGroup
} from '@shared/types'
import { chat, listProviders, resetConversations } from './ai'
import { browserToolset } from './ai/browserTools'
import { PAGE_TEXT_LIMIT, type PageContext, withPage } from './ai/conversation'
import { VISIBLE_TEXT_JS, WORLD } from './ai/untrusted'
import { listAccounts, signOut } from './browser/accounts'
import { showGroupMenu, showMainMenu, showShieldMenu, showTabMenu, toggleFavorite } from './browser/commands'
import { downloads } from './browser/downloads'
import { hideDragGhost, showDragGhost } from './browser/dragGhost'
import { history } from './browser/history'
import type { ExtensionManager } from './extensions/manager'
import { registerPasswordIpc } from './passwords/ipc'
import { CMP_RULES } from '../preload/consent/rules'
import { blockLog } from './privacy/blockLog'
import { backgroundImage, pickBackground, removeBackground } from './background'
import { currentLanguage, t, uiLanguage } from './i18n'
import { consentLog } from './privacy/consentLog'
import { registerNotesIpc } from './notes'
import { openWorkspace, workspaceContents } from './workspaceWindow'
import { browsingSession } from './privacy/session'
import type { TabManager } from './browser/tabs'
import { settingsStore } from './settings/store'
import { checkForUpdates, installUpdate, onUpdateChange, updateInfo } from './updater'
import { allWindows, detachTab, type RavenWindow, uiContents, windowFor } from './windows'

/**
 * Wires IPC between Raven's own UI (chrome + assistant, in every window) and the
 * main process. Only Raven's UI views are trusted; websites can only reach the
 * two consent:* channels. Called once.
 */
export function registerIpc(extensions: ExtensionManager): void {
  const store = settingsStore()

  /**
   * What the assistant overlay may call. Everything else (passwords, extensions,
   * downloads, tabs, favorites...) is only for the browser UI, so a flaw in the
   * chat page can't reach it.
   */
  const ASSISTANT_CHANNELS = new Set<string>([
    IPC.aiProviders,
    IPC.aiSetKey,
    IPC.aiChat,
    IPC.aiCancel,
    IPC.aiReset,
    IPC.aiConfirm,
    IPC.settingsGet,
    IPC.settingsSet,
    IPC.assistantMode,
    IPC.assistantLeave
  ])
  const isAssistant = (sender: WebContents): boolean => allWindows().some((w) => w.assistant.view.webContents.id === sender.id)
  /** The workspace window only handles notes and reads the look. */
  const WORKSPACE_CHANNELS = new Set<string>([
    IPC.notesList,
    IPC.notesRead,
    IPC.notesWrite,
    IPC.notesRename,
    IPC.notesDelete,
    IPC.notesFolder,
    IPC.notesChooseFolder,
    IPC.settingsGet
  ])
  const isWorkspace = (sender: WebContents): boolean => workspaceContents()?.id === sender.id
  /** Every page of Raven's own that is told about settings and language changes. */
  const pages = (): WebContents[] => [...uiContents(), ...[workspaceContents()].filter((wc): wc is WebContents => !!wc)]
  const isTrusted = (sender: WebContents): boolean => pages().some((wc) => wc.id === sender.id)
  /** Who is making the call being handled right now (read at the start of a handler). */
  let caller: WebContents | undefined
  const handle = <A extends unknown[], R>(channel: string, fn: (...args: A) => R): void => {
    ipcMain.handle(channel, (event, ...args) => {
      if (!isTrusted(event.sender)) throw new Error('Untrusted sender')
      // Only the top page of the view, never a frame inside it.
      if (event.senderFrame !== event.sender.mainFrame) throw new Error('Untrusted frame')
      if (isAssistant(event.sender) && !ASSISTANT_CHANNELS.has(channel)) throw new Error('Not available to the assistant')
      if (isWorkspace(event.sender) && !WORKSPACE_CHANNELS.has(channel)) throw new Error('Not available to the workspace')
      caller = event.sender
      try {
        return fn(...(args as A))
      } finally {
        caller = undefined
      }
    })
  }

  /** The window the current call came from. Like `caller`, read it before any await. */
  const here = (): RavenWindow => {
    const w = caller && windowFor(caller)
    if (!w) throw new Error('No window for this sender')
    return w
  }

  // ---- tabs
  handle(IPC.tabsNew, (url?: string) => here().tabs.create(url))
  handle(IPC.tabsClose, (id: number) => here().tabs.close(id))
  handle(IPC.tabsActivate, (id: number) => here().tabs.activate(id))
  handle(IPC.tabsMove, (id: number, index: number) => here().tabs.move(id, index))
  handle(IPC.tabsDetach, (id: number, x: number, y: number) => detachTab(here(), Number(id), Number(x), Number(y)))
  handle(IPC.tabsDragOut, (id: number | null) => {
    const { win, tabs } = here()
    const tab = tabs.state().tabs.find((x) => x.id === id)
    if (!tab) return hideDragGhost()
    showDragGhost(tab.title, store.get().accentColor)
    win.once('closed', hideDragGhost)
  })
  handle(IPC.tabsSplitRatio, (ratio: number) => here().tabs.setSplitRatio(Number(ratio)))
  handle(IPC.tabsGroupMove, (id: number, index: number) => here().tabs.moveGroup(Number(id), Number(index)))
  handle(IPC.tabsMenu, (id: number) => showTabMenu(here(), Number(id)))
  handle(IPC.tabsGroupMenu, (id: number) => showGroupMenu(here(), Number(id)))
  handle(IPC.tabsGroupUpdate, (id: number, patch: Partial<TabGroup>) => here().tabs.updateGroup(Number(id), patch))
  handle(IPC.tabsNavigate, (id: number, input: string) => here().tabs.navigate(id, input))
  handle(IPC.tabsBack, (id: number) => here().tabs.get(id)?.webContents.navigationHistory.goBack())
  handle(IPC.tabsForward, (id: number) => here().tabs.get(id)?.webContents.navigationHistory.goForward())
  handle(IPC.tabsReload, (id: number) => here().tabs.get(id)?.webContents.reload())
  handle(IPC.tabsState, () => here().tabs.state())
  handle(IPC.tabsFind, (id: number, text: string, forward: boolean, findNext: boolean) =>
    here().tabs.find(id, text, forward, findNext)
  )
  handle(IPC.tabsStopFind, (id: number) => here().tabs.stopFind(id))
  handle(IPC.tabsZoom, (id: number, direction: 1 | -1 | 0) => here().tabs.zoom(id, direction))

  handle(IPC.workspaceOpen, () => openWorkspace())
  registerNotesIpc(handle, () => BrowserWindow.fromWebContents(caller!)!)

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
  const toBrowsers = (channel: string, value: unknown): void => {
    for (const w of allWindows()) w.win.webContents.send(channel, value)
  }
  downloads().onChange((list) => toBrowsers(IPC.downloadsChanged, list))

  // ---- passwords
  registerPasswordIpc({ handle, chrome: (page) => windowFor(page)?.win.webContents })

  // ---- accounts (signed-in sites)
  handle(IPC.accountsList, () => listAccounts(browsingSession()))
  handle(IPC.accountsSignOut, (site: string) => signOut(browsingSession(), site))

  // ---- extensions
  handle(IPC.extensionsList, () => extensions.list())
  handle(IPC.extensionsInstall, (input: string) => extensions.installFromStore(input))
  handle(IPC.extensionsLoadFolder, async () => {
    const pick = await dialog.showOpenDialog(here().win, {
      title: t('extensions.chooseFolder'),
      properties: ['openDirectory']
    })
    if (pick.canceled || !pick.filePaths[0]) return null
    return extensions.loadFolder(pick.filePaths[0])
  })
  handle(IPC.extensionsSetEnabled, (id: string, enabled: boolean) => extensions.setEnabled(id, enabled))
  handle(IPC.extensionsRemove, (id: string) => extensions.remove(id))

  // ---- favorites
  handle(IPC.favoritesToggle, () => toggleFavorite(here()))
  handle(IPC.favoritesAdd, (fav: Favorite) => {
    const { favorites } = store.get()
    if (!favorites.some((f) => f.url === fav.url)) store.update({ favorites: [...favorites, fav] })
  })
  handle(IPC.favoritesRemove, (url: string) =>
    store.update({ favorites: store.get().favorites.filter((f) => f.url !== url) })
  )

  // ---- start page background picture
  handle(IPC.backgroundPick, () => pickBackground(here().win))
  handle(IPC.backgroundGet, () => backgroundImage())
  handle(IPC.backgroundRemove, () => removeBackground())

  // ---- updates
  handle(IPC.updateInfo, () => updateInfo())
  handle(IPC.updateCheck, () => checkForUpdates())
  handle(IPC.updateInstall, () => installUpdate())
  onUpdateChange((info) => toBrowsers(IPC.updateChanged, info))

  // ---- settings
  handle(IPC.settingsGet, () => store.get())
  handle(IPC.settingsSet, (patch: Partial<Settings>) =>
    // The assistant may only change its own AI settings (picking the provider after saving a key).
    store.update(caller && isAssistant(caller) ? { ai: patch?.ai } : patch)
  )
  // A new language: Raven's UI pages reload to pick up the new texts.
  let language = currentLanguage()
  store.onChange((s) => {
    for (const wc of pages()) wc.send(IPC.settingsChanged, s)
    if (currentLanguage() === language) return
    language = currentLanguage()
    for (const wc of pages()) wc.reload()
  })

  // ---- language (sync, from the UI pages' preloads at start-up)
  ipcMain.on(IPC.i18nGet, (event) => {
    const ok = isTrusted(event.sender) && event.senderFrame === event.sender.mainFrame
    event.returnValue = ok ? uiLanguage() : null
  })

  // ---- assistant overlay + chrome UI
  handle(IPC.assistantMode, (mode: AssistantMode) => here().assistant.setMode(mode))
  handle(IPC.assistantLeave, () => here().assistant.leave())
  handle(IPC.chromePanel, (open: boolean) => here().tabs.setPanelOpen(open))
  handle(IPC.chromeMenu, () => showMainMenu(here()))
  handle(IPC.chromeShieldMenu, (x: number, y: number) => showShieldMenu(here(), Number(x) || 0, Number(y) || 0))
  handle(IPC.chromeHeight, (px: number) => here().tabs.setChromeHeight(px))
  handle(IPC.assistantAskFromUi, (text: string) => here().assistant.ask(text))

  // ---- AI
  const toolsets = new WeakMap<RavenWindow, ReturnType<typeof browserToolset>>()
  const running = new Map<string, AbortController>()
  /** Approval questions waiting for the user's answer, by id. Only Raven's own UI can answer (handle() checks the sender). */
  const pendingConfirms = new Map<string, (allow: boolean) => void>()
  handle(IPC.aiConfirm, (confirmId: string, allow: boolean) => {
    pendingConfirms.get(String(confirmId))?.(allow === true)
  })
  handle(IPC.aiProviders, () => listProviders())
  handle(IPC.aiSetKey, (provider: string, key: string | null) => store.setApiKey(provider, key))
  handle(IPC.aiCancel, (requestId: string) => running.get(requestId)?.abort())
  handle(IPC.aiReset, () => {
    for (const c of running.values()) c.abort()
    resetConversations()
  })

  handle(IPC.aiChat, async (requestId: string, text: string, options: ChatOptions) => {
    const window = here()
    const { tabs } = window
    const tools = toolsets.get(window) ?? browserToolset(tabs)
    toolsets.set(window, tools)
    const sender = window.assistant.view.webContents
    const send = (e: ChatEvent): void => {
      if (!sender.isDestroyed()) sender.send(IPC.aiEvent, e)
    }
    const { ai } = store.get()
    if (!ai.enabled) return send({ requestId, type: 'error', message: t('ai.off') })
    if (running.size) return send({ requestId, type: 'error', message: t('ai.busy') })

    const controller = new AbortController()
    running.set(requestId, controller)
    const page = await pageContext(tabs, options.includePage)
    if (page?.trimmed)
      send({
        requestId,
        type: 'notice',
        text: t('ai.pageTruncated', { count: PAGE_TEXT_LIMIT })
      })

    // Risky browser actions wait here for the user's OK. No answer in 2 minutes, or
    // stopping the chat, counts as "no".
    tools.beginTurn(Boolean(page?.context.text || page?.context.selection))
    tools.confirm = (q) =>
      new Promise<boolean>((resolve) => {
        const confirmId = crypto.randomUUID()
        const finish = (allow: boolean): void => {
          clearTimeout(timer)
          controller.signal.removeEventListener('abort', onAbort)
          pendingConfirms.delete(confirmId)
          resolve(allow)
        }
        const onAbort = (): void => finish(false)
        const timer = setTimeout(() => finish(false), 120_000)
        controller.signal.addEventListener('abort', onAbort)
        pendingConfirms.set(confirmId, finish)
        send({ requestId, type: 'confirm', confirmId, ...q })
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
      tools.confirm = undefined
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
    windowFor(event.sender)?.tabs.recordBannerRejected(event.sender.id, known ? String(platform) : 'other')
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
  // Read in an isolated world (the page's own scripts can't tamper with the
  // reading), and only text a person could see: hidden text is how a page would
  // smuggle instructions to the assistant (see ai/untrusted.ts).
  const read = (code: string): Promise<string> =>
    wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]).then(String, () => '')
  const selection = (await read('String(window.getSelection() ?? "")')).trim()
  let text = includeText
    ? (await read(`(() => { ${VISIBLE_TEXT_JS}\n return visibleText(${PAGE_TEXT_LIMIT + 1}); })()`)).replace(/\n{3,}/g, '\n\n').trim()
    : ''
  const trimmed = text.length > PAGE_TEXT_LIMIT
  if (trimmed) text = text.slice(0, PAGE_TEXT_LIMIT)
  return {
    context: { url: info.url, title: info.title, selection: selection || undefined, text: text || undefined },
    trimmed
  }
}
