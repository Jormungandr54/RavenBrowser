import { session, type Session } from 'electron'
import { settingsStore } from '../settings/store'
import { applyUserAgent, googleSignInHeaders } from './userAgent'

/**
 * Privacy defaults for the browsing session:
 * - every permission request (camera, mic, location, notifications, ...) is
 *   denied unless listed in ALLOWED_PERMISSIONS (a prompt UI comes later)
 * - Global Privacy Control + Do Not Track headers when enabled in Settings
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

  // Don't let pages start downloads silently; they still go to the default folder
  // but the user will see them once the downloads UI exists.
  ses.on('will-download', (_e, item) => {
    item.setSaveDialogOptions({ title: 'Save file' })
  })
}
