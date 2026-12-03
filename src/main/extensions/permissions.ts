/**
 * Turns an extension's manifest into a plain-language list of what it can do,
 * to show before it is added. Extensions are the most powerful thing you can
 * add to a browser, and installing one used to ask nothing.
 */
import { t } from '../i18n'

/** The permissions worth listing (worded in perm.* texts). `true` = serious: it can expose accounts, activity or the computer. */
const KNOWN: Record<string, boolean> = {
  tabs: true,
  webNavigation: true,
  history: true,
  cookies: true,
  webRequest: true,
  webRequestBlocking: true,
  declarativeNetRequestWithHostAccess: true,
  declarativeNetRequest: false,
  downloads: true,
  clipboardRead: true,
  clipboardWrite: false,
  nativeMessaging: true,
  management: true,
  debugger: true,
  proxy: true,
  desktopCapture: true,
  tabCapture: true,
  geolocation: true,
  privacy: false,
  browsingData: false,
  bookmarks: false,
  topSites: false,
  contentSettings: false,
  pageCapture: false,
  identity: false,
  notifications: false,
  scripting: false,
  userScripts: false,
  activeTab: false,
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

  if ([...hosts].some(isBroadHost)) serious.push(t('perm.allSites'))
  else if (hosts.size) {
    const names = [...hosts].map((h) => h.replace(/^[^:]+:\/\/(\*\.)?/, '').replace(/\/.*$/, '') || h)
    const shown = [...new Set(names)].slice(0, 6)
    const more = new Set(names).size - shown.length
    normal.push(t('perm.someSites', { sites: more > 0 ? t('perm.andMore', { sites: shown.join(', '), count: more }) : shown.join(', ') }))
  }

  const unknown: string[] = []
  for (const p of perms) {
    if (isHostPattern(p) || QUIET.has(p)) continue
    const known = Object.hasOwn(KNOWN, p) ? KNOWN[p] : undefined
    if (known === undefined) unknown.push(p)
    else (known ? serious : normal).push(t(`perm.${p}`))
  }
  if (unknown.length) normal.push(t('perm.other', { list: unknown.slice(0, 8).join(', ') + (unknown.length > 8 ? '…' : '') }))

  return { lines: [...serious, ...normal], serious: serious.length > 0 }
}
