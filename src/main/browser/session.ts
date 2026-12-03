// "Continue where you left off": the tabs open in each window, in session.json.
import { app } from 'electron'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** One window's open tabs. */
export interface SavedSession {
  urls: string[]
  active: number
}

const sessionFile = (): string => join(app.getPath('userData'), 'session.json')

function clean(data: Partial<SavedSession> | undefined): SavedSession | undefined {
  const urls = Array.isArray(data?.urls) ? data.urls.filter((u) => typeof u === 'string' && /^(https?|file):/i.test(u)) : []
  return urls.length ? { urls, active: Math.min(Math.max(0, Number(data?.active) || 0), urls.length - 1) } : undefined
}

/** The saved windows; empty when there is nothing to reopen. */
export function loadSavedSession(): SavedSession[] {
  try {
    if (!existsSync(sessionFile())) return []
    const data = JSON.parse(readFileSync(sessionFile(), 'utf-8'))
    // Before several windows, the file held one window's tabs.
    const list: Partial<SavedSession>[] = Array.isArray(data.windows) ? data.windows : [data]
    return list.map(clean).filter((w): w is SavedSession => !!w)
  } catch {
    return []
  }
}

export function writeSession(windows: SavedSession[]): void {
  try {
    const tmp = `${sessionFile()}.tmp`
    writeFileSync(tmp, JSON.stringify({ windows: windows.filter((w) => w.urls.length) }))
    renameSync(tmp, sessionFile())
  } catch {
    /* not worth crashing over */
  }
}
