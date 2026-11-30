import { contextBridge, ipcRenderer } from 'electron'
import {
  type AIProviderInfo,
  type ChatEvent,
  type ChatMessage,
  IPC,
  type Settings,
  type TabsState
} from '@shared/types'

const subscribe = <T>(channel: string, fn: (value: T) => void): (() => void) => {
  const listener = (_e: unknown, value: T): void => fn(value)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

/** The API Raven's own UI pages get as `window.raven`. Websites never see it. */
const api = {
  platform: process.platform,
  tabs: {
    create: (url?: string): Promise<number> => ipcRenderer.invoke(IPC.tabsNew, url),
    close: (id: number): Promise<void> => ipcRenderer.invoke(IPC.tabsClose, id),
    activate: (id: number): Promise<void> => ipcRenderer.invoke(IPC.tabsActivate, id),
    navigate: (id: number, input: string): Promise<void> => ipcRenderer.invoke(IPC.tabsNavigate, id, input),
    back: (id: number): Promise<void> => ipcRenderer.invoke(IPC.tabsBack, id),
    forward: (id: number): Promise<void> => ipcRenderer.invoke(IPC.tabsForward, id),
    reload: (id: number): Promise<void> => ipcRenderer.invoke(IPC.tabsReload, id),
    state: (): Promise<TabsState> => ipcRenderer.invoke(IPC.tabsState),
    onState: (fn: (s: TabsState) => void) => subscribe(IPC.tabsState, fn)
  },
  settings: {
    get: (): Promise<Settings> => ipcRenderer.invoke(IPC.settingsGet),
    update: (patch: Partial<Settings>): Promise<Settings> => ipcRenderer.invoke(IPC.settingsSet, patch),
    onChange: (fn: (s: Settings) => void) => subscribe(IPC.settingsChanged, fn)
  },
  ai: {
    providers: (): Promise<AIProviderInfo[]> => ipcRenderer.invoke(IPC.aiProviders),
    setKey: (provider: string, key: string | null): Promise<void> =>
      ipcRenderer.invoke(IPC.aiSetKey, provider, key),
    chat: (requestId: string, messages: ChatMessage[]): Promise<void> =>
      ipcRenderer.invoke(IPC.aiChat, requestId, messages),
    cancel: (requestId: string): Promise<void> => ipcRenderer.invoke(IPC.aiCancel, requestId),
    onEvent: (fn: (e: ChatEvent) => void) => subscribe(IPC.aiEvent, fn)
  },
  chrome: {
    setPanelOpen: (open: boolean): Promise<void> => ipcRenderer.invoke(IPC.chromePanel, open)
  },
  assistant: {
    setExpanded: (expanded: boolean): Promise<void> => ipcRenderer.invoke(IPC.assistantExpand, expanded)
  }
}

export type RavenApi = typeof api

contextBridge.exposeInMainWorld('raven', api)
