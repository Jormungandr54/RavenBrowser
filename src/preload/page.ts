// Preload injected into every website. It runs in an isolated world: it can
// see and click the page's DOM, but the page cannot see or call it.
import { ipcRenderer } from 'electron'
import { IPC } from '@shared/types'
import { startConsentRejecter } from './consent/engine'

const config = ipcRenderer.sendSync(IPC.consentConfig) as { enabled: boolean }

if (config.enabled) {
  startConsentRejecter({
    onRejected: () => ipcRenderer.send(IPC.consentRejected)
  })
}
