/**
 * Turns an extension's manifest into a plain-language list of what it can do,
 * to show before it is added. Extensions are the most powerful thing you can
 * add to a browser, and installing one used to ask nothing.
 */

/** Wording for the permissions that matter. `serious` ones can expose accounts, activity or the computer. */
const KNOWN: Record<string, { text: string; serious: boolean }> = {
  tabs: { text: 'See the address and title of your open tabs', serious: true },
  webNavigation: { text: 'See which pages you visit', serious: true },
  history: { text: 'Read and change your browsing history', serious: true },
  cookies: { text: 'Read and change cookies, including sign-in sessions', serious: true },
  webRequest: { text: 'See the requests your pages make', serious: true },
  webRequestBlocking: { text: 'Block or change requests as they happen', serious: true },
  declarativeNetRequestWithHostAccess: { text: 'Block or redirect requests on the sites it can access', serious: true },
  declarativeNetRequest: { text: 'Block or redirect requests', serious: false },
  downloads: { text: 'Start and manage downloads', serious: true },
  clipboardRead: { text: 'Read what you copy', serious: true },
  clipboardWrite: { text: 'Change what you copy', serious: false },
  nativeMessaging: { text: 'Talk to programs installed on your computer', serious: true },
  management: { text: 'Manage your other extensions', serious: true },
  debugger: { text: 'Take full control of pages with the debugger', serious: true },
  proxy: { text: 'Control how Raven connects to the internet', serious: true },
  desktopCapture: { text: 'Record your screen', serious: true },
  tabCapture: { text: 'Record the content of tabs', serious: true },
  geolocation: { text: 'Know your location', serious: true },
  privacy: { text: 'Change privacy settings', serious: false },
  browsingData: { text: 'Delete your browsing data', serious: false },
  bookmarks: { text: 'Read and change your bookmarks', serious: false },
  topSites: { text: 'See your most visited sites', serious: false },
  contentSettings: { text: 'Change per-site settings such as cookies and permissions', serious: false },
  pageCapture: { text: 'Save pages', serious: false },
  identity: { text: 'Use your accounts to sign in', serious: false },
  notifications: { text: 'Show notifications', serious: false },
  scripting: { text: 'Run code in the pages it has access to', serious: false },
  userScripts: { text: 'Run user-written scripts in the pages it has access to', serious: false },
  activeTab: { text: 'Access the page you are on when you click its button', serious: false }
}

/** Permissions with no real privacy impact: not listed. */
const QUIET = new Set([
  'storage', 'unlimitedStorage', 'alarms', 'idle', 'contextMenus', 'menus', 'sidePanel', 'offscreen', 'fontSettings',
  'power', 'tts', 'ttsEngine', 'i18n', 'declarativeContent', 'favicon', 'search', 'sessions', 'system.display', 'system.cpu', 'system.memory', 'action'
])

const isHostPattern = (p: string): boolean => p === '<all_urls>' || /^(\*|https?|ftp|file|wss?):\/\//.test(p)
const isBroadHost = (p: string): boolean => p === '<all_urls>' || /^(\*|https?):\/\/\*(\/.*)?$/.test(p)

export interface PermissionSummary {
  /** One short sentence per capability, most serious first. */
  lines: string[]
  /** It can read your activity on all sites, or reach accounts or the computer. */
  serious: boolean
}

export function summarizePermissions(manifest: Record<string, unknown>): PermissionSummary {
  const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  const perms = list(manifest.permissions)
  const hosts = new Set<string>([...list(manifest.host_permissions), ...perms.filter(isHostPattern)])
  const scripts = Array.isArray(manifest.content_scripts) ? manifest.content_scripts : []
  for (const s of scripts) for (const m of list((s as Record<string, unknown>)?.matches)) hosts.add(m)

  const serious: string[] = []
  const normal: string[] = []

  if ([...hosts].some(isBroadHost)) serious.push('⚠ Read and change everything you do on every website')
  else if (hosts.size) {
    const names = [...hosts].map((h) => h.replace(/^[^:]+:\/\/(\*\.)?/, '').replace(/\/.*$/, '') || h)
    const shown = [...new Set(names)].slice(0, 6)
    const more = new Set(names).size - shown.length
    normal.push(`Read and change your data on: ${shown.join(', ')}${more > 0 ? ` and ${more} more` : ''}`)
  }

  const unknown: string[] = []
  for (const p of perms) {
    if (isHostPattern(p) || QUIET.has(p)) continue
    const known = KNOWN[p]
    if (!known) unknown.push(p)
    else (known.serious ? serious : normal).push(`${known.serious ? '⚠ ' : ''}${known.text}`)
  }
  if (unknown.length) normal.push(`Other permissions: ${unknown.slice(0, 8).join(', ')}${unknown.length > 8 ? '…' : ''}`)

  return { lines: [...serious, ...normal], serious: serious.length > 0 }
}
