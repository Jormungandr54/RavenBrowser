import { ipcMain, type WebContents } from 'electron'
import Anthropic from '@anthropic-ai/sdk'
import { type ChatEvent, type ChatMessage, IPC, type Settings } from '@shared/types'
import { chat, listProviders } from './ai'
import type { AssistantOverlay } from './assistant'
import type { TabManager } from './browser/tabs'
import { settingsStore } from './settings/store'

/**
 * Wires IPC between Raven's own UI (chrome + assistant) and the main process.
 * Only Raven's UI views are trusted; websites can only reach the two
 * consent:* channels.
 */
export function registerIpc(opts: {
  tabs: TabManager
  assistant: AssistantOverlay
  trusted: () => WebContents[]
  onDispose?: (fn: () => void) => void
}): void {
  const { tabs, assistant } = opts
  const store = settingsStore()

  const isTrusted = (sender: WebContents): boolean => opts.trusted().some((wc) => wc.id === sender.id)
  // Re-registering (macOS re-creates the window on dock click) replaces old handlers.
  for (const channel of Object.values(IPC)) {
    ipcMain.removeHandler(channel)
    ipcMain.removeAllListeners(channel)
  }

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

  // ---- settings
  handle(IPC.settingsGet, () => store.get())
  handle(IPC.settingsSet, (patch: Partial<Settings>) => store.update(patch))
  const unsubscribe = store.onChange((s) => {
    for (const wc of opts.trusted()) wc.send(IPC.settingsChanged, s)
  })
  opts.onDispose?.(unsubscribe)

  // ---- assistant overlay
  handle(IPC.assistantExpand, (expanded: boolean) => assistant.setExpanded(expanded))
  handle(IPC.chromePanel, (open: boolean) => tabs.setPanelOpen(open))

  // ---- AI
  const running = new Map<string, AbortController>()
  handle(IPC.aiProviders, () => listProviders())
  handle(IPC.aiSetKey, (provider: string, key: string | null) => store.setApiKey(provider, key))
  handle(IPC.aiCancel, (requestId: string) => running.get(requestId)?.abort())

  ipcMain.handle(IPC.aiChat, async (event, requestId: string, messages: ChatMessage[]) => {
    if (!isTrusted(event.sender)) throw new Error('Untrusted sender')
    const sender = event.sender
    const send = (e: ChatEvent): void => {
      if (!sender.isDestroyed()) sender.send(IPC.aiEvent, e)
    }
    const { ai } = store.get()
    if (!ai.enabled) return send({ requestId, type: 'error', message: 'The assistant is turned off in Settings.' })

    const controller = new AbortController()
    running.set(requestId, controller)
    const page = tabs.active()?.webContents
    const selection = page
      ? await page.executeJavaScript('String(window.getSelection() ?? "")', false).catch(() => '')
      : ''
    try {
      await chat(ai.provider, {
        model: ai.model,
        messages,
        customInstructions: ai.customInstructions,
        page: page ? { url: page.getURL(), title: page.getTitle(), selection: selection || undefined } : undefined,
        signal: controller.signal,
        onDelta: (text) => send({ requestId, type: 'delta', text })
      })
      send({ requestId, type: 'done' })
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
  ipcMain.on(IPC.consentRejected, (event) => tabs.recordBannerRejected(event.sender.id))
}
