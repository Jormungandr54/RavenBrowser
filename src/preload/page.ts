// Preload injected into every website and every frame inside it. It runs in
// an isolated world: it can see and click the page's DOM, but the page cannot
// see or call it.
import { ipcRenderer } from 'electron'
import { IPC } from '@shared/types'
import { startConsentRejecter } from './consent/engine'
import { hidePasskeysOnGoogleSignIn } from './noPasskeys'
import { startPasswordHelper } from './passwords'

const inFrame = window.top !== window

// Empty frames (ads, trackers' about:blank) have nothing to do.
if (/^https?:$/.test(location.protocol)) {
  const config = ipcRenderer.sendSync(IPC.consentConfig) as { enabled: boolean }
  if (config.enabled) {
    startConsentRejecter({
      inFrame,
      onRejected: (platform) => ipcRenderer.send(IPC.consentRejected, platform)
    })
  }
  startPasswordHelper()
  hidePasskeysOnGoogleSignIn()
}
