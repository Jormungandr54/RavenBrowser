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
  /** Language code from @shared/i18n LANGUAGES, or "auto" to follow the system. */
  language: string
  theme: ThemeMode
  /** Accent color used across the UI (CSS color). */
  accentColor: string
  /** Play the logo animation when Raven starts. */
  intro: boolean
  /** The first-run tour was finished or skipped. False only on a fresh install (see settings/store.ts). */
  tutorialDone: boolean
  /** Show "What's new" under the toolbar the first time a new version runs. */
  whatsNew: boolean
  /** The version that last ran, so "What's new" is shown once per version. */
  lastSeenVersion: string
  /** The start page's background: none (plain, no extra memory), a built-in one, or your own picture. */
  background: {
    kind: 'none' | 'preset' | 'image'
    /** One of BACKGROUND_PRESETS. */
    preset: string
  }
  /** Where the start page's blocks go; empty = the normal look. */
  home: { blocks: HomeBlock[] }
  /** Sites saved with topics, suggested when a search matches (renderer/chrome/sites.ts). */
  sites: RememberedSite[]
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
    /** Block ads and trackers (filter lists, refreshed weekly). */
    blockTrackers: boolean
    /** Hostnames where ads and trackers are not blocked. */
    blockerAllowlist: string[]
    /** Load sites over HTTPS, and warn before falling back to an insecure connection. */
    httpsOnly: boolean
  }
  performance: {
    /** Unload tabs you haven't looked at for a while; they reload when you come back. */
    sleepTabs: boolean
    sleepAfterMinutes: number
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
  /** What to open when Raven starts: the start page, or the tabs from last time. */
  startup: 'newtab' | 'restore'
  /** Show favorites in a bar under the toolbar. */
  bookmarksBar: boolean
  downloads: {
    /** Ask where to save each file; otherwise save to the Downloads folder. */
    askWhereToSave: boolean
  }
  updates: {
    /** Check GitHub for new versions and install them when Raven restarts. */
    auto: boolean
  }
  passwords: {
    /** Offer to save passwords after signing in. */
    offerToSave: boolean
    /** Origins where Raven never offers to save. */
    neverSave: string[]
  }
}

export const SETTINGS_VERSION = 2

export const DEFAULT_SETTINGS: Settings = {
  version: SETTINGS_VERSION,
  language: 'auto',
  theme: 'system',
  accentColor: '#7c5cff',
  intro: true,
  // True so people updating from an older version don't get the tour; a fresh install sets it to false.
  tutorialDone: true,
  whatsNew: true,
  lastSeenVersion: '',
  background: { kind: 'none', preset: 'aurora' },
  home: { blocks: [] },
  sites: [],
  homepage: '',
  searchEngine: 'duckduckgo',
  favorites: [
    { title: 'Wikipedia', url: 'https://www.wikipedia.org/' },
    { title: 'YouTube', url: 'https://www.youtube.com/' },
    { title: 'GitHub', url: 'https://github.com/' },
    { title: 'DuckDuckGo', url: 'https://duckduckgo.com/' }
  ],
  cookieRejection: { enabled: true, allowlist: [] },
  privacy: { sendGPC: true, history: true, blockTrackers: true, blockerAllowlist: [], httpsOnly: true },
  performance: { sleepTabs: true, sleepAfterMinutes: 15 },
  workspace: { tasks: [], notes: '' },
  ai: {
    enabled: true,
    provider: 'claude',
    // Half Opus's price and reliable on multi-step browsing; Opus and Haiku are in Settings.
    model: 'claude-sonnet-5-5',
    customInstructions: '',
    replyLength: 'normal',
    memory: 12
  },
  assistant: { visible: true, corner: 'bottom-right' },
  startup: 'restore',
  bookmarksBar: false,
  // Ask by default: a site can't drop files into Downloads without you seeing it.
  downloads: { askWhereToSave: true },
  updates: { auto: true },
  passwords: { offerToSave: true, neverSave: [] }
}

/** The parts of the start page that can be moved (src/renderer/chrome/layout.ts). */
export const HOME_BLOCKS = ['clock', 'search', 'favorites', 'tasks', 'notes', 'recent', 'ask'] as const
export type HomeBlockId = (typeof HOME_BLOCKS)[number]
/** A block's place in the start page grid: column 0-2, row from 0, width 1-3 columns. */
export interface HomeBlock {
  id: HomeBlockId
  col: number
  row: number
  w: number
  hidden: boolean
}

export interface RememberedSite {
  url: string
  title: string
  topics: string[]
}

/** A Markdown note in the notes folder. `found` = it matches the current search. */
export interface NoteSummary {
  name: string
  /** Names in its [[links]]. */
  links: string[]
  modified: number
  found: boolean
}

/** Built-in start page backgrounds (CSS gradients in src/renderer/chrome/styles.css, so they cost no memory). */
export const BACKGROUND_PRESETS = ['aurora', 'sunset', 'ocean', 'forest', 'night'] as const

/** Tabs kept together in the strip, with a name and a color; it can be collapsed. */
export interface TabGroup {
  id: number
  name: string
  /** One of GROUP_COLORS. */
  color: string
  collapsed: boolean
}

export const GROUP_COLORS = ['#7c5cff', '#2f9e44', '#e8590c', '#1c7ed6', '#d6336c', '#f08c00'] as const

export interface TabInfo {
  id: number
  /** The TabGroup it belongs to. */
  group?: number
  title: string
  url: string
  /** Showing Raven's new tab page instead of a website. */
  isNewTab: boolean
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  favicon?: string
  bannersRejected: number
  /** Ads and trackers blocked on the current page. */
  trackersBlocked: number
  /** When Raven rejected this site's cookie banner on an earlier visit (the site now remembers it). */
  bannerRejectedAt?: number
  /** Unloaded to save memory; it reloads when activated. */
  asleep: boolean
  /** When you last switched away from this tab (ms since epoch), for the "recently used" underline. */
  leftAt?: number
  /** Showing Raven's "no secure connection" warning instead of the site. */
  insecureWarning: boolean
  /** Zoom as a percentage (100 = normal). */
  zoom: number
}

export interface TabsState {
  tabs: TabInfo[]
  groups: TabGroup[]
  /** Two tabs shown side by side (when either is in front), and the left one's share of the width. */
  split?: { left: number; right: number; ratio: number }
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

/**
 * A browser action the assistant wants to take that the user must approve first.
 * kind: 'click' (a risky-looking button or link), 'submit' (sending a form),
 * 'sensitive' (typing into a card / one-time-code field), 'navigate' (opening
 * another site after reading a page). detail is page-controlled text: show it
 * as plain text only.
 */
export interface ConfirmQuery {
  kind: 'click' | 'submit' | 'sensitive' | 'navigate'
  detail: string
  site: string
}

export type ChatEvent =
  | { requestId: string; type: 'delta'; text: string }
  | ({ requestId: string; type: 'confirm'; confirmId: string } & ConfirmQuery)
  /** The assistant is doing something in the browser (opening a page, clicking…). */
  | { requestId: string; type: 'action'; text: string }
  | { requestId: string; type: 'notice'; text: string }
  | { requestId: string; type: 'done'; usage?: TokenUsage }
  | { requestId: string; type: 'error'; message: string }

/** Where the automatic updater is (see src/main/updater.ts). */
export type UpdateStatus =
  /** reason is a message key from @shared/i18n; the UI translates it. */
  | { state: 'unsupported'; reason: string }
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'none' }
  | { state: 'downloading'; version: string; percent: number }
  | { state: 'ready'; version: string }
  | { state: 'error'; message: string }

export interface UpdateInfo {
  /** The running version. */
  version: string
  status: UpdateStatus
}

export interface FindResult {
  active: number
  matches: number
}

/** Commands the main process asks the chrome UI to perform (from shortcuts/menus). */
export type ChromeCommand = 'focus-address' | 'find' | 'settings' | 'history' | 'privacy' | 'accounts' | 'extensions' | 'downloads' | 'passwords'

export type DownloadState = 'progressing' | 'paused' | 'completed' | 'cancelled' | 'interrupted'

export interface DownloadInfo {
  id: string
  filename: string
  url: string
  /** Where the file is (or will be) saved. */
  path: string
  state: DownloadState
  received: number
  /** 0 when the size is unknown. */
  total: number
  /** ms since epoch. */
  started: number
  /** The file type can run code (program, script, installer...): opening it asks first. Filled in when listed. */
  risky?: boolean
}

/** A saved login. The password itself is only sent to Raven's UI when you ask to see it. */
export interface SavedPassword {
  id: string
  origin: string
  username: string
  created: number
  lastUsed?: number
}

export interface PasswordsInfo {
  entries: SavedPassword[]
  /** False when the OS has no real keychain (Linux without gnome-keyring/kwallet): saving is off. */
  secure: boolean
}

/** A login the user just submitted, waiting for "Save password?". */
export interface PasswordOffer {
  host: string
  username: string
  /** True when a saved password for this login exists and would be replaced. */
  update: boolean
}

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

/** A cookie banner Raven rejected on a site. */
export interface BannerRecord {
  time: number
  /** Consent platform (e.g. "OneTrust"), or "other" when found by the generic matcher. */
  platform: string
}

/** Blocked requests to one destination, grouped by its main domain (e.g. "doubleclick.net"). */
export interface BlockedDestination {
  domain: string
  count: number
  /** Hostnames seen under that domain (e.g. "ad.doubleclick.net"). */
  hosts: string[]
  /** What the page tried to load: script, image, xhr, subFrame, ping… */
  types: string[]
  /** One blocked address, without its query string. */
  example: string
}

/** What Raven blocked on one site (the address bar's host), most recent visit first. */
export interface SiteBlockReport {
  site: string
  lastVisit: number
  total: number
  destinations: BlockedDestination[]
}

export interface PrivacyReport {
  sites: SiteBlockReport[]
  banners: Record<string, BannerRecord>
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
  tabsMove: 'tabs:move',
  tabsDetach: 'tabs:detach',
  /** chrome -> main: a tab is being dragged outside its strip (its id), or no longer (null). */
  tabsDragOut: 'tabs:drag-out',
  tabsSplitRatio: 'tabs:split-ratio',
  tabsGroupMove: 'tabs:group-move',
  tabsMenu: 'tabs:menu',
  tabsGroupMenu: 'tabs:group-menu',
  tabsGroupUpdate: 'tabs:group-update',
  /** main -> chrome: let the user type this group's name. */
  tabsGroupRename: 'tabs:group-rename',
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
  historyRemove: 'history:remove',
  // privacy report
  privacyReport: 'privacy:report',
  privacyReportClear: 'privacy:report-clear',
  // accounts (signed-in sites)
  accountsList: 'accounts:list',
  accountsSignOut: 'accounts:sign-out',
  // extensions
  extensionsList: 'extensions:list',
  extensionsInstall: 'extensions:install',
  extensionsLoadFolder: 'extensions:load-folder',
  extensionsSetEnabled: 'extensions:set-enabled',
  extensionsRemove: 'extensions:remove',
  // downloads
  downloadsList: 'downloads:list',
  downloadsChanged: 'downloads:changed',
  downloadsAction: 'downloads:action',
  // passwords (Raven's UI)
  passwordsList: 'passwords:list',
  passwordsReveal: 'passwords:reveal',
  passwordsRemove: 'passwords:remove',
  passwordsOffer: 'passwords:offer',
  passwordsDecide: 'passwords:decide',
  // passwords (page preload -> main; the origin always comes from the sending frame)
  pagePasswordsQuery: 'page-passwords:query',
  pagePasswordsFill: 'page-passwords:fill',
  pagePasswordsSubmitted: 'page-passwords:submitted',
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
  /** assistant UI -> main: the user's answer to a 'confirm' chat event. */
  aiConfirm: 'ai:confirm',
  // assistant overlay
  /** assistant -> main: resize the overlay for the character's current mode. */
  assistantMode: 'assistant:mode',
  /** assistant -> main: hide the character for this session (no API key). */
  assistantLeave: 'assistant:leave',
  /** main -> assistant: the character was summoned (Ctrl+Shift+A) or shown again. */
  assistantSummoned: 'assistant:summoned',
  /** main -> assistant: open the chat with this text ready to send. */
  assistantAsk: 'assistant:ask',
  // updates
  updateInfo: 'update:info',
  updateChanged: 'update:changed',
  updateCheck: 'update:check',
  updateInstall: 'update:install',
  // chrome UI
  chromePanel: 'chrome:panel',
  chromeCommand: 'chrome:command',
  /** chrome -> main: show the ⋮ menu. */
  chromeMenu: 'chrome:menu',
  /** chrome -> main: show the shield's privacy menu under the button (x, y in window pixels). */
  chromeShieldMenu: 'chrome:shield-menu',
  /** chrome -> main: the tab strip + toolbar (+ bars) is now this many px tall. */
  chromeHeight: 'chrome:height',
  /** chrome -> main: open the assistant with a question (from the start page). */
  assistantAskFromUi: 'assistant:ask-from-ui',
  /** Raven's UI pages -> main (sync, once at start-up): the UI language and its texts. */
  i18nGet: 'i18n:get',
  // start page background picture
  backgroundPick: 'background:pick',
  backgroundGet: 'background:get',
  backgroundRemove: 'background:remove',
  // the workspace window, and its notes
  workspaceOpen: 'workspace:open',
  notesList: 'notes:list',
  notesRead: 'notes:read',
  notesWrite: 'notes:write',
  notesRename: 'notes:rename',
  notesDelete: 'notes:delete',
  notesFolder: 'notes:folder',
  notesChooseFolder: 'notes:choose-folder',
  // cookie rejection (page preload -> main)
  consentConfig: 'consent:config',
  consentRejected: 'consent:rejected'
} as const

/** The assistant's shortcut as shown to the user; src/main/browser/commands.ts handles it. */
export const assistantShortcut = (platform: string): string => (platform === 'darwin' ? '⌘⇧A' : 'Ctrl+Shift+A')

/** collapsed = just the character, bubble = character + speech bubble, expanded = chat open. */
export type AssistantMode = 'collapsed' | 'bubble' | 'expanded'

/**
 * Height in px of the tab strip + toolbar drawn by the chrome UI. Bars under
 * the toolbar (bookmarks, "save password?") make it taller: the chrome UI
 * measures itself and reports the real height (IPC.chromeHeight).
 */
export const CHROME_HEIGHT = 84

/** Width in px of the divider between the two pages of a split view. */
export const SPLIT_GAP = 8

export type DownloadAction = 'open' | 'show' | 'pause' | 'resume' | 'cancel' | 'remove' | 'clear'

/** What Raven's UI pages get at start-up to show texts in the user's language. */
export interface UiLanguage {
  /** The language in use (a code from @shared/i18n LANGUAGES). */
  lang: string
  dir: 'ltr' | 'rtl'
  /** The language "auto" picks on this computer, for the Settings menu. */
  systemLang: string
  /** Every text, in that language, with English filling the gaps. */
  messages: Record<string, string>
}
