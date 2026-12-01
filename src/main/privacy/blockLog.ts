import { app } from 'electron'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'tldts-experimental'
import type { BlockedDestination, SiteBlockReport } from '@shared/types'
import { settingsStore } from '../settings/store'

/**
 * The privacy report: for each site you visited, which ads and trackers Raven
 * blocked and where they were going (grouped by main domain, e.g. all of
 * Google's ad servers under "doubleclick.net").
 *
 * Kept on this computer (block-log.json), like history: it follows the
 * "Remember visited pages" setting and is cleared with it. Query strings are
 * dropped from the example addresses, since they often carry identifiers.
 */
const MAX_SITES = 300
const MAX_DESTINATIONS = 60

interface StoredSite {
  lastVisit: number
  total: number
  destinations: Record<string, { count: number; hosts: string[]; types: string[]; example: string }>
}

class BlockLog {
  private sites: Record<string, StoredSite> = {}
  private readonly file = join(app.getPath('userData'), 'block-log.json')
  private saveTimer: ReturnType<typeof setTimeout> | undefined

  constructor() {
    try {
      if (existsSync(this.file)) this.sites = JSON.parse(readFileSync(this.file, 'utf-8'))
    } catch {
      this.sites = {}
    }
  }

  record(site: string, url: string, type: string): void {
    if (!site || !settingsStore().get().privacy.history) return
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      return
    }
    const host = parsed.hostname
    const domain = parse(host).domain || host
    const entry = this.sites[site] ?? { lastVisit: 0, total: 0, destinations: {} }
    entry.lastVisit = Date.now()
    entry.total++
    const dest = entry.destinations[domain] ?? { count: 0, hosts: [], types: [], example: '' }
    dest.count++
    if (!dest.hosts.includes(host) && dest.hosts.length < 8) dest.hosts.push(host)
    if (type && !dest.types.includes(type)) dest.types.push(type)
    dest.example ||= `${parsed.origin}${parsed.pathname}`.slice(0, 200)
    entry.destinations[domain] = dest
    if (Object.keys(entry.destinations).length > MAX_DESTINATIONS) {
      const smallest = Object.entries(entry.destinations).sort((a, b) => a[1].count - b[1].count)[0][0]
      delete entry.destinations[smallest]
    }
    // Most recent site last, so the oldest is easy to drop.
    delete this.sites[site]
    this.sites[site] = entry
    const names = Object.keys(this.sites)
    for (const old of names.slice(0, Math.max(0, names.length - MAX_SITES))) delete this.sites[old]
    this.save()
  }

  /** Sites, most recent first; destinations, most blocked first. */
  list(): SiteBlockReport[] {
    return Object.entries(this.sites)
      .map(([site, s]) => ({
        site,
        lastVisit: s.lastVisit,
        total: s.total,
        destinations: Object.entries(s.destinations)
          .map(([domain, d]): BlockedDestination => ({ domain, ...d }))
          .sort((a, b) => b.count - a.count)
      }))
      .sort((a, b) => b.lastVisit - a.lastVisit)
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
    }, 2000)
  }
}

let instance: BlockLog | undefined
export function blockLog(): BlockLog {
  instance ??= new BlockLog()
  return instance
}
