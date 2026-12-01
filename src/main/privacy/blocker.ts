import { app, webContents, type Session } from 'electron'
import { ElectronBlocker } from '@ghostery/adblocker-electron'
import { readFile, rename, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { settingsStore } from '../settings/store'
import { httpsUpgrade } from './https'

/**
 * Ad and tracker blocking with Ghostery's open-source engine (EasyList,
 * EasyPrivacy, uBlock Origin's lists). Blocking happens entirely on this
 * computer. The only network traffic is downloading the public filter lists
 * (from GitHub, about once a week); nothing about the user is sent.
 *
 * Electron allows one listener per webRequest event, so this module owns
 * onBeforeRequest/onHeadersReceived for the browsing session and runs the
 * HTTPS upgrade first, then the blocker.
 */

const cacheFile = (): string => join(app.getPath('userData'), 'blocklists.bin')
const REFRESH_AFTER_MS = 7 * 24 * 60 * 60 * 1000

let blocker: ElectronBlocker | undefined
let ses: Session | undefined

/** Told about every blocked request: the tab (WebContents) it came from, the blocked URL and its resource type. */
let onBlocked: (webContentsId: number, url: string, type: string) => void = () => {}

export function setBlockedListener(fn: (webContentsId: number, url: string, type: string) => void): void {
  onBlocked = fn
}

function enabled(): boolean {
  return settingsStore().get().privacy.blockTrackers
}

/** True when the page this request belongs to is on the user's "don't block" list. */
function allowlisted(webContentsId: number | undefined): boolean {
  const list = settingsStore().get().privacy.blockerAllowlist
  if (!list.length || webContentsId === undefined) return false
  const wc = webContents.fromId(webContentsId)
  if (!wc || wc.isDestroyed()) return false
  try {
    const host = new URL(wc.getURL()).hostname
    return list.some((h) => host === h || host.endsWith(`.${h}`))
  } catch {
    return false
  }
}

function installHandlers(s: Session): void {
  s.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    const upgrade = httpsUpgrade(details)
    if (upgrade) return callback(upgrade)
    if (!blocker || !enabled() || allowlisted(details.webContentsId)) return callback({})
    blocker.onBeforeRequest(details, (response) => {
      if ((response.cancel || response.redirectURL) && details.webContentsId !== undefined) onBlocked(details.webContentsId, details.url, details.resourceType)
      callback(response)
    })
  })
  s.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (details, callback) => {
    if (!blocker || !enabled() || allowlisted(details.webContentsId)) return callback({})
    blocker.onHeadersReceived(details, callback)
  })
}

/** Turn the engine (cosmetic filters + its IPC) on or off to match Settings. */
function sync(): void {
  if (!ses || !blocker) return
  const on = enabled()
  if (on && !blocker.isBlockingEnabled(ses)) blocker.enableBlockingInSession(ses)
  else if (!on && blocker.isBlockingEnabled(ses)) blocker.disableBlockingInSession(ses)
  // Enabling/disabling replaces the session's webRequest listeners: put ours back.
  installHandlers(ses)
}

function use(next: ElectronBlocker): void {
  if (blocker && ses && blocker.isBlockingEnabled(ses)) blocker.disableBlockingInSession(ses)
  quietScriptlets(next)
  blocker = next
  sync()
}

/**
 * The engine injects small clean-up scripts into pages and doesn't handle the
 * error when a page closes or navigates mid-injection, which floods the log
 * with unhandled rejections. Hand it a sender whose executeJavaScript catches.
 */
function quietScriptlets(engine: ElectronBlocker): void {
  const original = engine.onInjectCosmeticFilters
  engine.onInjectCosmeticFilters = (event, ...rest) => {
    const sender = event.sender
    const quiet = new Proxy(sender, {
      get: (target, prop) => {
        if (prop === 'executeJavaScript')
          return (code: string, userGesture?: boolean) => target.executeJavaScript(code, userGesture).catch(() => undefined)
        const value = Reflect.get(target, prop)
        // Native methods must run on the real WebContents, not the proxy.
        return typeof value === 'function' ? value.bind(target) : value
      }
    })
    return original(new Proxy(event, { get: (t, p) => (p === 'sender' ? quiet : Reflect.get(t, p)) }), ...rest)
  }
}

async function download(): Promise<ElectronBlocker> {
  const fresh = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch)
  const tmp = `${cacheFile()}.tmp`
  await writeFile(tmp, fresh.serialize())
  await rename(tmp, cacheFile())
  return fresh
}

async function loadCached(): Promise<{ engine: ElectronBlocker; age: number } | undefined> {
  try {
    const [buffer, info] = await Promise.all([readFile(cacheFile()), stat(cacheFile())])
    return { engine: ElectronBlocker.deserialize(new Uint8Array(buffer)), age: Date.now() - info.mtimeMs }
  } catch {
    // Missing, or written by another version of the engine.
    return undefined
  }
}

/**
 * Start blocking in the browsing session. Never delays start-up: the HTTPS
 * upgrade is active at once, cached lists load in a few ms, and a download
 * (first run, or lists older than a week) happens in the background.
 */
export function setupBlocker(session: Session): void {
  ses = session
  installHandlers(session)
  settingsStore().onChange(() => sync())

  void (async () => {
    const cached = await loadCached()
    if (cached) use(cached.engine)
    if (cached && cached.age < REFRESH_AFTER_MS) return
    try {
      use(await download())
    } catch (err) {
      console.warn('[blocker] could not download filter lists:', err instanceof Error ? err.message : err)
    }
  })()
}
