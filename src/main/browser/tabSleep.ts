import type { WebContents } from 'electron'

/**
 * Tab sleeping: a tab you haven't looked at for a while is unloaded to free
 * memory, and comes back where you left it when you open it again.
 *
 * TabManager decides *when* (sleepIdleTabs) and swaps the tab's WebContents
 * for a fresh one, which ends the old renderer process. This file holds
 * *what* is saved and how it is put back:
 * - the back/forward history, including Chromium's page state (form contents),
 * - the scroll position, which Chromium doesn't reliably restore by itself.
 * History can only be restored into a WebContents that has never loaded a
 * page (an Electron rule), which is why the WebContents is replaced.
 */

/** What a sleeping tab looked like, so it can show in the tab strip and come back. */
export interface SleepState {
  url: string
  title: string
  favicon?: string
  /** Back/forward history; absent for restored tabs that were never loaded. */
  entries?: Electron.NavigationEntry[]
  index?: number
  /** Scroll position [x, y] when the tab fell asleep. */
  scroll?: [number, number]
}

/** How often background tabs are checked. */
export const SLEEP_CHECK_MS = 60_000

/** Tabs playing sound, being inspected, or not showing a website are never put to sleep. */
export function canSleep(wc: WebContents): boolean {
  return !wc.isDestroyed() && !wc.isCurrentlyAudible() && !wc.isDevToolsOpened() && /^https?:/i.test(wc.getURL())
}

/** Record everything needed to bring the page back later. */
export async function saveForSleep(wc: WebContents, title: string, favicon?: string): Promise<SleepState> {
  const scroll = await wc
    .executeJavaScript('[window.scrollX, window.scrollY]')
    .then((v: unknown) => (Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) ? (v as [number, number]) : undefined))
    .catch(() => undefined)
  return {
    url: wc.getURL(),
    title,
    favicon,
    entries: wc.navigationHistory.getAllEntries(),
    index: wc.navigationHistory.getActiveIndex(),
    scroll
  }
}

/** Load a sleeping tab into a fresh WebContents: history first, then the scroll position. */
export function restoreFromSleep(wc: WebContents, sleep: SleepState): void {
  const loaded =
    sleep.entries?.length && sleep.index !== undefined
      ? wc.navigationHistory.restore({ entries: sleep.entries, index: sleep.index })
      : wc.loadURL(sleep.url)
  void loaded
    .then(() => {
      const [x, y] = sleep.scroll ?? [0, 0]
      if (!(x || y)) return
      // Only if the user hasn't scrolled since; pages that grow while loading get a second try.
      const js = `(() => { if (window.scrollY < 10) window.scrollTo(${Math.round(x)}, ${Math.round(y)}) })()`
      const scroll = (): void => {
        if (!wc.isDestroyed() && wc.getURL() === sleep.url) void wc.executeJavaScript(js).catch(() => {})
      }
      scroll()
      setTimeout(scroll, 800)
    })
    .catch(() => {
      // Aborted (the user navigated elsewhere) or failed: only retry if nothing else loaded.
      if (!wc.isDestroyed() && !wc.getURL()) void wc.loadURL(sleep.url)
    })
}
