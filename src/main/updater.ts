import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
// `autoUpdater` is a lazy getter: the platform's updater is only created when it's first used.
import { type AppUpdater, autoUpdater } from 'electron-updater'
import type { UpdateInfo, UpdateStatus } from '@shared/types'
import { settingsStore } from './settings/store'

/**
 * Automatic updates from GitHub Releases (electron-updater), so security
 * fixes in Chromium reach users quickly.
 *
 * - Installed builds check at start-up and every 6 hours, download in the
 *   background, and install when Raven quits (or at once with "Restart").
 * - Every download is checked against the SHA-512 hash in the release's
 *   latest*.yml, fetched over HTTPS from GitHub; a mismatch is rejected.
 * - The check only asks GitHub for the latest release: nothing about the user
 *   is sent. It can be turned off in Settings.
 * - Windows (installer) and Linux (AppImage, .deb) only: macOS refuses
 *   updates to unsigned apps.
 */

const FIRST_CHECK_MS = 30_000
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000

let status: UpdateStatus = { state: 'idle' }
let updater: AppUpdater | undefined
const listeners = new Set<(info: UpdateInfo) => void>()

export const updateInfo = (): UpdateInfo => ({ version: app.getVersion(), status })

export function onUpdateChange(fn: (info: UpdateInfo) => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function set(next: UpdateStatus): void {
  status = next
  for (const fn of listeners) fn(updateInfo())
}

/** Why this copy of Raven can't update itself, if it can't (a message key the UI translates). */
function unsupportedReason(): string | undefined {
  // Tests point an unpackaged build at a local server (see test/app.test.cjs).
  if (!app.isPackaged) return process.env.RAVEN_UPDATE_FEED ? undefined : 'update.devBuild'
  if (process.platform === 'darwin') return 'update.mac'
  if (process.platform === 'linux' && !process.env.APPIMAGE && !existsSync(join(process.resourcesPath, 'package-type')))
    return 'update.linuxPackage'
  return undefined
}

/** Ask for the latest release now (also used by "Check now" in Settings). */
export async function checkForUpdates(): Promise<void> {
  if (!updater || status.state === 'checking' || status.state === 'downloading' || status.state === 'ready') return
  set({ state: 'checking' })
  try {
    const result = await updater.checkForUpdates()
    // Download failures also arrive as an 'error' event; don't let the promise go unhandled.
    result?.downloadPromise?.catch(() => {})
  } catch (err) {
    set({ state: 'error', message: err instanceof Error ? err.message : String(err) })
  }
}

/**
 * "Restart to update": installs silently and opens Raven again when it's done.
 * Unsigned installers are slow (antivirus scans every file, often minutes) and show
 * nothing, so people reopened Raven mid-install, which locks the files and makes the
 * update fail. Reopening Raven ourselves avoids that.
 */
export function installUpdate(): void {
  if (status.state === 'ready') updater?.quitAndInstall(true, true)
}

export function setupUpdater(): void {
  const reason = unsupportedReason()
  if (reason) return set({ state: 'unsupported', reason })

  updater = autoUpdater
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.allowPrerelease = false
  autoUpdater.logger = null
  const feed = process.env.RAVEN_UPDATE_FEED
  if (feed && !app.isPackaged) {
    autoUpdater.forceDevUpdateConfig = true
    autoUpdater.setFeedURL({ provider: 'generic', url: feed })
  }

  autoUpdater.on('update-not-available', () => set({ state: 'none' }))
  autoUpdater.on('update-available', (info) => set({ state: 'downloading', version: info.version, percent: 0 }))
  autoUpdater.on('download-progress', (p) => {
    if (status.state === 'downloading') set({ ...status, percent: Math.round(p.percent) })
  })
  autoUpdater.on('update-downloaded', (info) => set({ state: 'ready', version: info.version }))
  autoUpdater.on('error', (err) => set({ state: 'error', message: err.message }))

  const auto = (): void => {
    if (settingsStore().get().updates.auto) void checkForUpdates()
  }
  setTimeout(auto, FIRST_CHECK_MS)
  setInterval(auto, CHECK_EVERY_MS)
}
