// Types and IPC channel names shared by the main process, preloads and UI.

export type ThemeMode = 'system' | 'light' | 'dark'

export interface SearchEngine {
  id: string
  name: string
  /** URL with `%s` where the query goes. */
  url: string
}

export const SEARCH_ENGINES: SearchEngine[] = [
  { id: 'duckduckgo', name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s' },
  { id: 'startpage', name: 'Startpage', url: 'https://www.startpage.com/do/search?q=%s' },
  { id: 'brave', name: 'Brave Search', url: 'https://search.brave.com/search?q=%s' },
  { id: 'google', name: 'Google', url: 'https://www.google.com/search?q=%s' }
]

export interface AISettings {
  enabled: boolean
  /** Provider id from the AI registry, e.g. "claude". */
  provider: string
  /** Model id for the chosen provider. */
  model: string
  /** Extra instructions appended to the assistant's system prompt. */
  customInstructions: string
}

export interface Settings {
  theme: ThemeMode
  /** Accent color used across the UI (CSS color). */
  accentColor: string
  homepage: string
  searchEngine: string
  cookieRejection: {
    enabled: boolean
    /** Hostnames where banners are left alone. */
    allowlist: string[]
  }
  privacy: {
    /** Send the Global Privacy Control and Do Not Track headers. */
    sendGPC: boolean
  }
  ai: AISettings
  assistant: {
    /** Show the assistant character in the bottom corner. */
    visible: boolean
    corner: 'bottom-right' | 'bottom-left'
  }
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  accentColor: '#7c5cff',
  homepage: 'https://duckduckgo.com',
  searchEngine: 'duckduckgo',
  cookieRejection: { enabled: true, allowlist: [] },
  privacy: { sendGPC: true },
  ai: {
    enabled: true,
    provider: 'claude',
    model: 'claude-opus-5-5',
    customInstructions: ''
  },
  assistant: { visible: true, corner: 'bottom-right' }
}

export interface TabInfo {
  id: number
  title: string
  url: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  favicon?: string
  bannersRejected: number
}

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface AIProviderInfo {
  id: string
  name: string
  models: string[]
  hasKey: boolean
}

export type ChatEvent =
  | { requestId: string; type: 'delta'; text: string }
  | { requestId: string; type: 'done' }
  | { requestId: string; type: 'error'; message: string }

/** Every IPC channel in one place so main, preloads and UI agree. */
export const IPC = {
  // tabs
  tabsNew: 'tabs:new',
  tabsClose: 'tabs:close',
  tabsActivate: 'tabs:activate',
  tabsNavigate: 'tabs:navigate',
  tabsBack: 'tabs:back',
  tabsForward: 'tabs:forward',
  tabsReload: 'tabs:reload',
  tabsState: 'tabs:state',
  // settings
  settingsGet: 'settings:get',
  settingsSet: 'settings:set',
  settingsChanged: 'settings:changed',
  // ai
  aiProviders: 'ai:providers',
  aiSetKey: 'ai:set-key',
  aiChat: 'ai:chat',
  aiCancel: 'ai:cancel',
  aiEvent: 'ai:event',
  // assistant overlay
  assistantExpand: 'assistant:expand',
  // chrome UI covers the page (settings panel open)
  chromePanel: 'chrome:panel',
  // cookie rejection (page preload -> main)
  consentConfig: 'consent:config',
  consentRejected: 'consent:rejected'
} as const

export interface TabsState {
  tabs: TabInfo[]
  activeId: number | null
}

/** Height in px of the tab strip + toolbar drawn by the chrome UI. */
export const CHROME_HEIGHT = 84
