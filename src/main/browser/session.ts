// "Continue where you left off": the tabs open in each window, in session.json.
import { GROUP_COLORS } from '@shared/types'
import { app } from 'electron'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** One window's open tabs. */
export interface SavedSession {
  urls: string[]
  active: number
  groups?: { name: string; color: string; collapsed: boolean }[]
  /** For each url, its position in `groups`, or null. */
  tabGroups?: (number | null)[]
}

const sessionFile = (): string => join(app.getPath('userData'), 'session.json')

function clean(data: Partial<SavedSession> | undefined): SavedSession | undefined {
  if (!Array.isArray(data?.urls)) return undefined
  const urls: string[] = []
  const tabGroups: (number | null)[] = []
  data.urls.forEach((url, i) => {
    if (typeof url !== 'string' || !/^(https?|file):/i.test(url)) return
    urls.push(url)
    tabGroups.push(Number.isInteger(data.tabGroups?.[i]) ? data.tabGroups![i] : null)
  })
  if (!urls.length) return undefined
  const groups = (Array.isArray(data.groups) ? data.groups : []).map((g) => ({
    name: String(g?.name ?? '').slice(0, 40),
    color: (GROUP_COLORS as readonly string[]).includes(g?.color) ? g.color : GROUP_COLORS[0],
    collapsed: g?.collapsed === true
  }))
  return { urls, active: Math.min(Math.max(0, Number(data.active) || 0), urls.length - 1), groups, tabGroups }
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
