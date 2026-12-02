import { isIP } from 'node:net'
import { languageInfo } from '@shared/i18n'
import { currentLanguage, t } from '../i18n'
import { settingsStore } from '../settings/store'

/**
 * HTTPS-first browsing: page loads over plain http:// are upgraded to https://.
 * If the secure version fails (no HTTPS, bad certificate, or the site
 * redirects back to http), the tab shows a warning and the user decides
 * whether to continue insecurely. That choice lasts until Raven restarts.
 *
 * Only top-level page loads are upgraded; Chromium already upgrades or blocks
 * insecure content inside secure pages.
 */

/** https URL we redirected to -> the http URL the user asked for. */
const upgraded = new Map<string, string>()
/** http URL -> when we last upgraded it, to spot sites that redirect back to http. */
const recentlyUpgraded = new Map<string, number>()
/** http URLs whose upgrade looped (https redirected back to http); cancelled, then warned about. */
const looped = new Set<string>()
/** Hosts the user chose to open over http this session. */
const allowedHosts = new Set<string>()

const LOOP_WINDOW_MS = 10_000
const MAX_TRACKED = 200

/** Names that can't get a public certificate: local machines, intranet, reserved TLDs. */
export function isLocalHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (isIP(host)) return true
  if (!host.includes('.')) return true
  return /\.(localhost|local|lan|internal|intranet|home|home\.arpa|test|invalid|example|onion)$/.test(host)
}

function remember<K, V>(map: Map<K, V>, key: K, value: V): void {
  map.delete(key)
  map.set(key, value)
  if (map.size > MAX_TRACKED) map.delete(map.keys().next().value as K)
}

export type UpgradeDecision = { redirectURL: string } | { cancel: true } | undefined

/** Called for every request; decides whether a page load must go over https. */
export function httpsUpgrade(details: { url: string; resourceType: string }): UpgradeDecision {
  if (details.resourceType !== 'mainFrame' || !settingsStore().get().privacy.httpsOnly) return undefined
  let url: URL
  try {
    url = new URL(details.url)
  } catch {
    return undefined
  }
  // Non-default ports usually serve plain http only (dev servers, routers).
  if (url.protocol !== 'http:' || url.port || isLocalHost(url.hostname) || allowedHosts.has(url.hostname)) return undefined

  const last = recentlyUpgraded.get(details.url)
  if (last !== undefined && Date.now() - last < LOOP_WINDOW_MS) {
    // We upgraded this URL moments ago and the site sent us back to http.
    recentlyUpgraded.delete(details.url)
    looped.add(details.url)
    return { cancel: true }
  }
  url.protocol = 'https:'
  const target = url.toString()
  remember(upgraded, target, details.url)
  remember(recentlyUpgraded, details.url, Date.now())
  return { redirectURL: target }
}

const ERR_ABORTED = -3
const ERR_NAME_NOT_RESOLVED = -105

/**
 * After a page load failed: the http URL to warn about, if the failure came
 * from an upgrade (the https version doesn't work), otherwise undefined.
 */
export function failedUpgrade(failedUrl: string, errorCode: number): string | undefined {
  if (looped.delete(failedUrl)) return failedUrl
  const original = upgraded.get(failedUrl)
  if (!original || errorCode === ERR_ABORTED || errorCode === ERR_NAME_NOT_RESOLVED) return undefined
  upgraded.delete(failedUrl)
  return original
}

/** The user chose "Continue anyway" for this http URL. */
export function allowInsecure(httpUrl: string): void {
  try {
    allowedHosts.add(new URL(httpUrl).hostname)
  } catch {
    /* ignore */
  }
}

const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The warning shown in the tab. The "continue" link is the http URL itself; the tab lets it through. */
export function insecureWarningPage(httpUrl: string): string {
  let host = httpUrl
  try {
    host = new URL(httpUrl).hostname
  } catch {
    /* keep the raw URL */
  }
  const lang = currentLanguage()
  // Texts are escaped; only the host is wrapped in <b> after escaping.
  const text = (key: Parameters<typeof t>[0]): string => escapeHtml(t(key, { host: '\u0000' })).replace('\u0000', `<b>${escapeHtml(host)}</b>`)
  const html = `<!doctype html><html lang="${lang}" dir="${languageInfo(lang).dir}"><meta charset="utf-8"><title>${escapeHtml(t('insecure.tabTitle', { host }))}</title>
<meta name="color-scheme" content="light dark">
<style>
  :root{--bg:#f6f5fa;--fg:#1d1b26;--muted:#5d5a6b;--card:#fff;--line:#e4e1ee;--accent:#7c5cff}
  @media (prefers-color-scheme:dark){:root{--bg:#16151c;--fg:#ecebf2;--muted:#a3a0b3;--card:#201f28;--line:#2f2d3a}}
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--fg);
    font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;padding:24px;box-sizing:border-box}
  main{max-width:520px;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:28px 30px}
  h1{font-size:20px;margin:0 0 10px} p{margin:0 0 14px;color:var(--muted)} b{color:var(--fg);word-break:break-all}
  .row{display:flex;gap:10px;flex-wrap:wrap;margin-top:20px}
  button,a{font:inherit;border-radius:10px;padding:8px 16px;cursor:pointer;text-decoration:none}
  button{background:var(--accent);color:#fff;border:0}
  a{color:var(--muted);border:1px solid var(--line)}
</style>
<main>
  <h1>${text('insecure.heading')}</h1>
  <p>${text('insecure.tried')}</p>
  <p>${text('insecure.risk')}</p>
  <div class="row">
    <button onclick="history.length > 1 ? history.back() : window.close()">${text('insecure.goBack')}</button>
    <a href="${escapeHtml(httpUrl)}">${text('insecure.continue')}</a>
  </div>
</main>`
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`
}
