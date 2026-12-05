import { contextBridge, ipcRenderer } from 'electron'
import { injectBrowserAction } from 'electron-chrome-extensions/browser-action'
import {
  type AccountsInfo,
  type ExtensionInfo,
  type HistoryEntry,
  type NoteSummary,
  type AIProviderInfo,
  type AssistantMode,
  type ChatEvent,
  type ChatOptions,
  type ChromeCommand,
  type DownloadAction,
  type DownloadInfo,
  type Favorite,
  type FindResult,
  IPC,
  type PasswordOffer,
  type PasswordsInfo,
  type PrivacyReport,
  type Settings,
  type TabGroup,
  type TabsState,
  type UiLanguage,
  type UpdateInfo
} from '@shared/types'

const subscribe = <T>(channel: string, fn: (value: T) => void): (() => void) => {
  const listener = (_e: unknown, value: T): void => fn(value)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

/** The API Raven's own UI pages get as `window.raven`. Websites never see it. */
const api = {
  platform: process.platform,
  /** The UI language and its texts (asked once, synchronously, so pages can draw right away). */
  i18n: ipcRenderer.sendSync(IPC.i18nGet) as UiLanguage,
  tabs: {
    create: (url?: string): Promise<number> => ipcRenderer.invoke(IPC.tabsNew, url),
    close: (id: number): Promise<void> => ipcRenderer.invoke(IPC.tabsClose, id),
    activate: (id: number): Promise<void> => ipcRenderer.invoke(IPC.tabsActivate, id),
    move: (id: number, index: number): Promise<void> => ipcRenderer.invoke(IPC.tabsMove, id, index),
    /** The tab was dragged out of the strip and released at this screen position. */
    detach: (id: number, x: number, y: number): Promise<void> => ipcRenderer.invoke(IPC.tabsDetach, id, x, y),
    dragOut: (id: number | null): Promise<void> => ipcRenderer.invoke(IPC.tabsDragOut, id),
    splitRatio: (ratio: number): Promise<void> => ipcRenderer.invoke(IPC.tabsSplitRatio, ratio),
    moveGroup: (groupId: number, index: number): Promise<void> => ipcRenderer.invoke(IPC.tabsGroupMove, groupId, index),
    menu: (id: number): Promise<void> => ipcRenderer.invoke(IPC.tabsMenu, id),
    groupMenu: (groupId: number): Promise<void> => ipcRenderer.invoke(IPC.tabsGroupMenu, groupId),
    updateGroup: (groupId: number, patch: Partial<TabGroup>): Promise<void> => ipcRenderer.invoke(IPC.tabsGroupUpdate, groupId, patch),
    onRenameGroup: (fn: (groupId: number) => void) => subscribe(IPC.tabsGroupRename, fn),
    navigate: (id: number, input: string): Promise<void> => ipcRenderer.invoke(IPC.tabsNavigate, id, input),
    back: (id: number): Promise<void> => ipcRenderer.invoke(IPC.tabsBack, id),
    forward: (id: number): Promise<void> => ipcRenderer.invoke(IPC.tabsForward, id),
    reload: (id: number): Promise<void> => ipcRenderer.invoke(IPC.tabsReload, id),
    state: (): Promise<TabsState> => ipcRenderer.invoke(IPC.tabsState),
    onState: (fn: (s: TabsState) => void) => subscribe(IPC.tabsState, fn),
    find: (id: number, text: string, forward: boolean, findNext: boolean): Promise<void> =>
      ipcRenderer.invoke(IPC.tabsFind, id, text, forward, findNext),
    stopFind: (id: number): Promise<void> => ipcRenderer.invoke(IPC.tabsStopFind, id),
    zoom: (id: number, direction: 1 | -1 | 0): Promise<void> => ipcRenderer.invoke(IPC.tabsZoom, id, direction),
    onFindResult: (fn: (r: FindResult) => void) => subscribe(IPC.tabsFindResult, fn)
  },
  privacy: {
    report: (): Promise<PrivacyReport> => ipcRenderer.invoke(IPC.privacyReport),
    clear: (): Promise<void> => ipcRenderer.invoke(IPC.privacyReportClear)
  },
  history: {
    list: (limit?: number): Promise<HistoryEntry[]> => ipcRenderer.invoke(IPC.historyList, limit),
    clear: (): Promise<void> => ipcRenderer.invoke(IPC.historyClear),
    remove: (url: string): Promise<void> => ipcRenderer.invoke(IPC.historyRemove, url)
  },
  updates: {
    info: (): Promise<UpdateInfo> => ipcRenderer.invoke(IPC.updateInfo),
    check: (): Promise<void> => ipcRenderer.invoke(IPC.updateCheck),
    install: (): Promise<void> => ipcRenderer.invoke(IPC.updateInstall),
    onChange: (fn: (info: UpdateInfo) => void) => subscribe(IPC.updateChanged, fn)
  },
  downloads: {
    list: (): Promise<DownloadInfo[]> => ipcRenderer.invoke(IPC.downloadsList),
    act: (id: string, action: DownloadAction): Promise<void> => ipcRenderer.invoke(IPC.downloadsAction, id, action),
    onChange: (fn: (list: DownloadInfo[]) => void) => subscribe(IPC.downloadsChanged, fn)
  },
  passwords: {
    list: (): Promise<PasswordsInfo> => ipcRenderer.invoke(IPC.passwordsList),
    reveal: (id: string): Promise<string | undefined> => ipcRenderer.invoke(IPC.passwordsReveal, id),
    remove: (id: string): Promise<void> => ipcRenderer.invoke(IPC.passwordsRemove, id),
    decide: (decision: 'save' | 'never' | 'dismiss'): Promise<void> => ipcRenderer.invoke(IPC.passwordsDecide, decision),
    onOffer: (fn: (offer: PasswordOffer | null) => void) => subscribe(IPC.passwordsOffer, fn)
  },
  accounts: {
    list: (): Promise<AccountsInfo> => ipcRenderer.invoke(IPC.accountsList),
    signOut: (site: string): Promise<void> => ipcRenderer.invoke(IPC.accountsSignOut, site)
  },
  extensions: {
    list: (): Promise<ExtensionInfo[]> => ipcRenderer.invoke(IPC.extensionsList),
    install: (urlOrId: string): Promise<ExtensionInfo> => ipcRenderer.invoke(IPC.extensionsInstall, urlOrId),
    loadFolder: (): Promise<ExtensionInfo | null> => ipcRenderer.invoke(IPC.extensionsLoadFolder),
    setEnabled: (id: string, enabled: boolean): Promise<void> => ipcRenderer.invoke(IPC.extensionsSetEnabled, id, enabled),
    remove: (id: string): Promise<void> => ipcRenderer.invoke(IPC.extensionsRemove, id)
  },
  notes: {
    list: (query: string): Promise<NoteSummary[]> => ipcRenderer.invoke(IPC.notesList, query),
    read: (name: string): Promise<{ text: string; modified: number }> => ipcRenderer.invoke(IPC.notesRead, name),
    write: (name: string, text: string, since: number): Promise<number | null> => ipcRenderer.invoke(IPC.notesWrite, name, text, since),
    rename: (from: string, to: string): Promise<boolean> => ipcRenderer.invoke(IPC.notesRename, from, to),
    remove: (name: string): Promise<void> => ipcRenderer.invoke(IPC.notesDelete, name),
    folder: (): Promise<string> => ipcRenderer.invoke(IPC.notesFolder),
    chooseFolder: (): Promise<string> => ipcRenderer.invoke(IPC.notesChooseFolder)
  },
  background: {
    pick: (): Promise<boolean> => ipcRenderer.invoke(IPC.backgroundPick),
    get: (): Promise<string | null> => ipcRenderer.invoke(IPC.backgroundGet),
    remove: (): Promise<void> => ipcRenderer.invoke(IPC.backgroundRemove)
  },
  favorites: {
    toggleCurrent: (): Promise<void> => ipcRenderer.invoke(IPC.favoritesToggle),
    add: (fav: Favorite): Promise<void> => ipcRenderer.invoke(IPC.favoritesAdd, fav),
    remove: (url: string): Promise<void> => ipcRenderer.invoke(IPC.favoritesRemove, url)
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
    chat: (requestId: string, text: string, options: ChatOptions): Promise<void> =>
      ipcRenderer.invoke(IPC.aiChat, requestId, text, options),
    cancel: (requestId: string): Promise<void> => ipcRenderer.invoke(IPC.aiCancel, requestId),
    reset: (): Promise<void> => ipcRenderer.invoke(IPC.aiReset),
    confirm: (confirmId: string, allow: boolean): Promise<void> => ipcRenderer.invoke(IPC.aiConfirm, confirmId, allow),
    onEvent: (fn: (e: ChatEvent) => void) => subscribe(IPC.aiEvent, fn)
  },
  chrome: {
    setPanelOpen: (open: boolean): Promise<void> => ipcRenderer.invoke(IPC.chromePanel, open),
    openMenu: (): Promise<void> => ipcRenderer.invoke(IPC.chromeMenu),
    openShieldMenu: (x: number, y: number): Promise<void> => ipcRenderer.invoke(IPC.chromeShieldMenu, x, y),
    setHeight: (px: number): Promise<void> => ipcRenderer.invoke(IPC.chromeHeight, px),
    onCommand: (fn: (c: ChromeCommand) => void) => subscribe(IPC.chromeCommand, fn)
  },
  assistant: {
    askFromUi: (text: string): Promise<void> => ipcRenderer.invoke(IPC.assistantAskFromUi, text),
    setMode: (mode: AssistantMode): Promise<void> => ipcRenderer.invoke(IPC.assistantMode, mode),
    leave: (): Promise<void> => ipcRenderer.invoke(IPC.assistantLeave),
    onSummoned: (fn: () => void) => subscribe(IPC.assistantSummoned, fn),
    onAsk: (fn: (q: { text: string; includePage: boolean }) => void) => subscribe(IPC.assistantAsk, fn)
  }
}

export type RavenApi = typeof api

contextBridge.exposeInMainWorld('raven', api)

// Extension buttons (<browser-action-list>) in the toolbar, only on the browser UI page.
if (location.pathname.endsWith('/chrome/index.html')) injectBrowserAction()
