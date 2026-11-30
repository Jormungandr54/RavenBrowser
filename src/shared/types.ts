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

/** A site pinned on the new tab page. */
export interface Favorite {
  title: string
  url: string
  /** Favicon URL captured when the site was added. */
  icon?: string
}

export type ReplyLength = 'short' | 'normal' | 'long'

export interface AISettings {
  enabled: boolean
  /** Provider id from the AI registry, e.g. "claude". */
  provider: string
  /** Model id for the chosen provider. */
  model: string
  /** Extra instructions appended to the assistant's system prompt. */
  customInstructions: string
  /** Caps how long replies can be (fewer output tokens). */
  replyLength: ReplyLength
  /**
   * How many past messages the assistant remembers (0 = all). Older ones are
   * dropped in chunks so the cached part of the conversation stays reusable.
   */
  memory: number
}

export interface Task {
  id: string
  text: string
  done: boolean
}

export interface Settings {
  /** Settings format version, for one-time migrations. */
  version: number
  theme: ThemeMode
  /** Accent color used across the UI (CSS color). */
  accentColor: string
  /** Page for new windows and the Home shortcut. Empty = the new tab page. */
  homepage: string
  searchEngine: string
  favorites: Favorite[]
  cookieRejection: {
    enabled: boolean
    /** Hostnames where banners are left alone. */
    allowlist: string[]
  }
  privacy: {
    /** Send the Global Privacy Control and Do Not Track headers. */
    sendGPC: boolean
    /** Remember visited pages (shown under "Recent" on the start page). Stored only on this computer. */
    history: boolean
  }
  /** The start page's work area. */
  workspace: {
    tasks: Task[]
    notes: string
  }
  ai: AISettings
  assistant: {
    /** Show the assistant character in the bottom corner. */
    visible: boolean
    corner: 'bottom-right' | 'bottom-left'
  }
}

export const SETTINGS_VERSION = 2

export const DEFAULT_SETTINGS: Settings = {
  version: SETTINGS_VERSION,
  theme: 'system',
  accentColor: '#7c5cff',
  homepage: '',
  searchEngine: 'duckduckgo',
  favorites: [
    { title: 'Wikipedia', url: 'https://www.wikipedia.org/' },
    { title: 'YouTube', url: 'https://www.youtube.com/' },
    { title: 'GitHub', url: 'https://github.com/' },
    { title: 'DuckDuckGo', url: 'https://duckduckgo.com/' }
  ],
  cookieRejection: { enabled: true, allowlist: [] },
  privacy: { sendGPC: true, history: true },
  workspace: { tasks: [], notes: '' },
  ai: {
    enabled: true,
    provider: 'claude',
    model: 'claude-opus-5-5',
    customInstructions: '',
    replyLength: 'normal',
    memory: 12
  },
  assistant: { visible: true, corner: 'bottom-right' }
}

export interface TabInfo {
  id: number
  title: string
  url: string
  /** Showing Raven's new tab page instead of a website. */
  isNewTab: boolean
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  favicon?: string
  bannersRejected: number
  /** Zoom as a percentage (100 = normal). */
  zoom: number
}

export interface TabsState {
  tabs: TabInfo[]
  activeId: number | null
}

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface ChatOptions {
  /** Send the visible text of the current page along with the question. */
  includePage: boolean
}

export interface TokenUsage {
  input: number
  output: number
  /** Input tokens read from cache (billed at ~10%). */
  cacheRead: number
  /** Input tokens written to cache. */
  cacheWrite: number
}

export interface AIProviderInfo {
  id: string
  name: string
  models: string[]
  hasKey: boolean
}

export type ChatEvent =
  | { requestId: string; type: 'delta'; text: string }
  /** The assistant is doing something in the browser (opening a page, clicking…). */
  | { requestId: string; type: 'action'; text: string }
  | { requestId: string; type: 'notice'; text: string }
  | { requestId: string; type: 'done'; usage?: TokenUsage }
  | { requestId: string; type: 'error'; message: string }

export interface FindResult {
  active: number
  matches: number
}

/** Commands the main process asks the chrome UI to perform (from shortcuts/menus). */
export type ChromeCommand = 'focus-address' | 'find' | 'settings' | 'accounts' | 'extensions'

export interface HistoryEntry {
  url: string
  title: string
  favicon?: string
  /** ms since epoch of the last visit. */
  time: number
}

/** A service the user is signed in to, detected from its login cookies. */
export interface SignedInAccount {
  service: string
  /** Main domain, e.g. "google.com". */
  domain: string
  url: string
  /** Account name or email when it can be read locally. */
  user?: string
}

export interface SiteData {
  domain: string
  cookies: number
}

export interface AccountsInfo {
  signedIn: SignedInAccount[]
  /** Other sites storing cookies. */
  others: SiteData[]
}

export interface ExtensionInfo {
  id: string
  name: string
  version: string
  description: string
  enabled: boolean
  source: 'store' | 'folder'
  /** data: URL of the extension's icon. */
  icon?: string
  /** Set when the extension couldn't load. */
  error?: string
}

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
  tabsZoom: 'tabs:zoom',
  tabsFind: 'tabs:find',
  tabsStopFind: 'tabs:stop-find',
  tabsFindResult: 'tabs:find-result',
  // history
  historyList: 'history:list',
  historyClear: 'history:clear',
  // accounts (signed-in sites)
  accountsList: 'accounts:list',
  accountsSignOut: 'accounts:sign-out',
  // extensions
  extensionsList: 'extensions:list',
  extensionsInstall: 'extensions:install',
  extensionsLoadFolder: 'extensions:load-folder',
  extensionsSetEnabled: 'extensions:set-enabled',
  extensionsRemove: 'extensions:remove',
  // favorites
  favoritesToggle: 'favorites:toggle',
  favoritesAdd: 'favorites:add',
  favoritesRemove: 'favorites:remove',
  // settings
  settingsGet: 'settings:get',
  settingsSet: 'settings:set',
  settingsChanged: 'settings:changed',
  // ai
  aiProviders: 'ai:providers',
  aiSetKey: 'ai:set-key',
  aiChat: 'ai:chat',
  aiCancel: 'ai:cancel',
  aiReset: 'ai:reset',
  aiEvent: 'ai:event',
  // assistant overlay
  /** assistant -> main: resize the overlay for the character's current mode. */
  assistantMode: 'assistant:mode',
  /** assistant -> main: hide the character for this session (no API key). */
  assistantLeave: 'assistant:leave',
  /** main -> assistant: the character was summoned (AltGr+C) or shown again. */
  assistantSummoned: 'assistant:summoned',
  /** main -> assistant: open the chat with this text ready to send. */
  assistantAsk: 'assistant:ask',
  // chrome UI
  chromePanel: 'chrome:panel',
  chromeCommand: 'chrome:command',
  /** chrome -> main: show the ⋮ menu. */
  chromeMenu: 'chrome:menu',
  /** chrome -> main: open the assistant with a question (from the start page). */
  assistantAskFromUi: 'assistant:ask-from-ui',
  // cookie rejection (page preload -> main)
  consentConfig: 'consent:config',
  consentRejected: 'consent:rejected'
} as const

/** collapsed = just the character, bubble = character + speech bubble, expanded = chat open. */
export type AssistantMode = 'collapsed' | 'bubble' | 'expanded'

/** Height in px of the tab strip + toolbar drawn by the chrome UI. */
export const CHROME_HEIGHT = 84
