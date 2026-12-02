import { contextBridge, ipcRenderer } from 'electron'
import {
  type AIProviderInfo,
  type AssistantMode,
  type ChatEvent,
  type ChatOptions,
  IPC,
  type Settings,
  type UiLanguage
} from '@shared/types'

/**
 * Preload for the assistant overlay only. It exposes just what the chat needs,
 * not the whole browser API of ui.ts (passwords, extensions, downloads, tabs...),
 * so a flaw in the chat page can't reach those. The main process enforces the
 * same list (ASSISTANT_CHANNELS in ipc.ts), so this is not the only barrier.
 */

const subscribe = <T>(channel: string, fn: (value: T) => void): (() => void) => {
  const listener = (_e: unknown, value: T): void => fn(value)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api = {
  platform: process.platform,
  /** The UI language and its texts (asked once, synchronously, so pages can draw right away). */
  i18n: ipcRenderer.sendSync(IPC.i18nGet) as UiLanguage,
  settings: {
    get: (): Promise<Settings> => ipcRenderer.invoke(IPC.settingsGet),
    update: (patch: Partial<Settings>): Promise<Settings> => ipcRenderer.invoke(IPC.settingsSet, patch),
    onChange: (fn: (s: Settings) => void) => subscribe(IPC.settingsChanged, fn)
  },
  ai: {
    providers: (): Promise<AIProviderInfo[]> => ipcRenderer.invoke(IPC.aiProviders),
    setKey: (provider: string, key: string | null): Promise<void> => ipcRenderer.invoke(IPC.aiSetKey, provider, key),
    chat: (requestId: string, text: string, options: ChatOptions): Promise<void> =>
      ipcRenderer.invoke(IPC.aiChat, requestId, text, options),
    cancel: (requestId: string): Promise<void> => ipcRenderer.invoke(IPC.aiCancel, requestId),
    reset: (): Promise<void> => ipcRenderer.invoke(IPC.aiReset),
    confirm: (confirmId: string, allow: boolean): Promise<void> => ipcRenderer.invoke(IPC.aiConfirm, confirmId, allow),
    onEvent: (fn: (e: ChatEvent) => void) => subscribe(IPC.aiEvent, fn)
  },
  assistant: {
    setMode: (mode: AssistantMode): Promise<void> => ipcRenderer.invoke(IPC.assistantMode, mode),
    leave: (): Promise<void> => ipcRenderer.invoke(IPC.assistantLeave),
    onSummoned: (fn: () => void) => subscribe(IPC.assistantSummoned, fn),
    onAsk: (fn: (q: { text: string; includePage: boolean }) => void) => subscribe(IPC.assistantAsk, fn)
  }
}

export type AssistantApi = typeof api

contextBridge.exposeInMainWorld('raven', api)
