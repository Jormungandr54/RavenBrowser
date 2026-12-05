// What changed in each version, shown once in a bar under the toolbar after an update
// (src/renderer/chrome/news.ts). Only versions worth telling people about need an entry:
// a release that only fixes small things can be left out, and then nothing is shown.
// Each text is a message key in @shared/i18n (translate it like any other text).
import type { MessageKey } from './i18n'

export interface NewsItem {
  key: MessageKey
  /** A "Show me" button: 'tour' replays the first-run tour. */
  action?: 'tour'
}

export const NEWS: Record<string, NewsItem[]> = {
  '1.3.0': [
    { key: 'news.tabs', action: 'tour' },
    { key: 'news.workspace' },
    { key: 'news.sites' },
    { key: 'news.password' },
    { key: 'news.thisBar' }
  ],
  '1.2.0': [{ key: 'news.tour', action: 'tour' }, { key: 'news.startPage' }, { key: 'news.safer' }, { key: 'news.updateRestart' }, { key: 'news.thisBar' }]
}

/** True when version `a` is newer than `b` ("1.10.0" > "1.9.2"). */
export function isNewer(a: string, b: string): boolean {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return d > 0
  }
  return false
}
