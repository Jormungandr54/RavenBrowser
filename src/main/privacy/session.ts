import { session, type Session } from 'electron'
import { downloads } from '../browser/downloads'
import { settingsStore } from '../settings/store'
import { setupBlocker } from './blocker'
import { applyUserAgent, googleSignInHeaders } from './userAgent'

/**
 * Privacy defaults for the browsing session:
 * - every permission request (camera, mic, location, notifications, ...) is
 *   denied unless listed in ALLOWED_PERMISSIONS (a prompt UI comes later)
 * - Global Privacy Control + Do Not Track headers when enabled in Settings
 * - ads and trackers blocked, page loads upgraded to HTTPS (./blocker, ./https)
 * - no extra telemetry: Electron itself sends none, and we add none
 */
const ALLOWED_PERMISSIONS = new Set(['fullscreen', 'clipboard-sanitized-write'])

export const BROWSING_PARTITION = 'persist:browsing'

export function browsingSession(): Session {
  return session.fromPartition(BROWSING_PARTITION)
}

export function hardenSession(ses: Session): void {
  applyUserAgent(ses)

  ses.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(ALLOWED_PERMISSIONS.has(permission))
  })
  ses.setPermissionCheckHandler((_wc, permission) => ALLOWED_PERMISSIONS.has(permission))

  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = details.requestHeaders
    if (settingsStore().get().privacy.sendGPC) {
      headers['Sec-GPC'] = '1'
      headers['DNT'] = '1'
    }
    googleSignInHeaders(details.url, headers)
    callback({ requestHeaders: headers })
  })

  setupBlocker(ses)

  // Downloads show up in the toolbar and the Downloads panel.
  downloads().attach(ses)
}
