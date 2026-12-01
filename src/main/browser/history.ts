import { app } from 'electron'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { HistoryEntry } from '@shared/types'
import { settingsStore } from '../settings/store'

const MAX_ENTRIES = 1000

/**
 * Visited pages, newest first, kept only on this computer (history.json in
 * the user-data folder). One entry per URL: visiting again moves it to the top.
 */
class History {
  private entries: HistoryEntry[] = []
  private readonly file = join(app.getPath('userData'), 'history.json')
  private saveTimer: ReturnType<typeof setTimeout> | undefined

  constructor() {
    try {
      if (existsSync(this.file)) this.entries = JSON.parse(readFileSync(this.file, 'utf-8'))
    } catch {
      this.entries = []
    }
  }

  visit(url: string, title: string): void {
    if (!settingsStore().get().privacy.history || !/^https?:/i.test(url)) return
    const old = this.entries.find((e) => e.url === url)
    this.entries = this.entries.filter((e) => e.url !== url)
    this.entries.unshift({ url, title: title || url, favicon: old?.favicon, time: Date.now() })
    if (this.entries.length > MAX_ENTRIES) this.entries.length = MAX_ENTRIES
    this.save()
  }

  update(url: string, patch: Partial<Pick<HistoryEntry, 'title' | 'favicon'>>): void {
    const entry = this.entries.find((e) => e.url === url)
    if (!entry) return
    Object.assign(entry, patch)
    this.save()
  }

  list(limit = 50): HistoryEntry[] {
    return this.entries.slice(0, limit)
  }

  remove(url: string): void {
    this.entries = this.entries.filter((e) => e.url !== url)
    this.save()
  }

  clear(): void {
    this.entries = []
    this.save()
  }

  private save(): void {
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      const tmp = `${this.file}.tmp`
      writeFileSync(tmp, JSON.stringify(this.entries))
      renameSync(tmp, this.file)
    }, 1000)
  }
}

let instance: History | undefined
export function history(): History {
  instance ??= new History()
  return instance
}
