import { app } from 'electron'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { BannerRecord } from '@shared/types'
import { settingsStore } from '../settings/store'

/**
 * Sites where Raven rejected a cookie banner, and when. Once a site has the
 * "reject", it stops showing the banner, so later visits would show nothing;
 * this lets the shield say "rejected on 3 December" instead.
 *
 * Only hostnames and dates, kept on this computer (consent-log.json). It
 * follows the "Remember visited pages" setting and is cleared with history.
 */
const MAX_SITES = 2000

class ConsentLog {
  private sites: Record<string, BannerRecord> = {}
  private readonly file = join(app.getPath('userData'), 'consent-log.json')
  private saveTimer: ReturnType<typeof setTimeout> | undefined

  constructor() {
    try {
      if (existsSync(this.file)) {
        const saved = JSON.parse(readFileSync(this.file, 'utf-8')) as Record<string, BannerRecord | number>
        // Early versions stored only the time.
        for (const [host, v] of Object.entries(saved)) this.sites[host] = typeof v === 'number' ? { time: v, platform: 'other' } : v
      }
    } catch {
      this.sites = {}
    }
  }

  record(host: string, platform: string): void {
    if (!host || !settingsStore().get().privacy.history) return
    delete this.sites[host]
    this.sites[host] = { time: Date.now(), platform }
    const hosts = Object.keys(this.sites)
    for (const old of hosts.slice(0, Math.max(0, hosts.length - MAX_SITES))) delete this.sites[old]
    this.save()
  }

  /** When a banner was last rejected on this site, if ever. */
  rejectedAt(host: string): number | undefined {
    return this.sites[host]?.time
  }

  all(): Record<string, BannerRecord> {
    return { ...this.sites }
  }

  clear(): void {
    this.sites = {}
    this.save()
  }

  private save(): void {
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      const tmp = `${this.file}.tmp`
      writeFileSync(tmp, JSON.stringify(this.sites))
      renameSync(tmp, this.file)
    }, 1000)
  }
}

let instance: ConsentLog | undefined
export function consentLog(): ConsentLog {
  instance ??= new ConsentLog()
  return instance
}
