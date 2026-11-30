import type { RavenApi } from './ui'

declare global {
  interface Window {
    raven: RavenApi
  }
}

export {}
