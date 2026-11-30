import { app, type Session, type WebContents } from 'electron'

/**
 * Electron's default user agent contains "Electron/x.y" and the app name.
 * Many sites treat that as a non-browser, and Google refuses to sign in
 * ("This browser or app may not be secure"). We present a plain Chrome UA
 * everywhere, and a Firefox UA on Google's sign-in pages, which is the
 * widely used workaround for embedded Chromium browsers.
 */
export function cleanUserAgent(): string {
  return app.userAgentFallback.replace(/\s(Electron|raven-browser|RavenBrowser)\/\S+/gi, '')
}

const FIREFOX_VERSION = '150.0'

function firefoxUserAgent(): string {
  const platform =
    process.platform === 'win32'
      ? 'Windows NT 10.0; Win64; x64'
      : process.platform === 'darwin'
        ? 'Macintosh; Intel Mac OS X 10.15'
        : 'X11; Linux x86_64'
  return `Mozilla/5.0 (${platform}; rv:${FIREFOX_VERSION}) Gecko/20100101 Firefox/${FIREFOX_VERSION}`
}

const isGoogleSignIn = (url: string): boolean => {
  try {
    return new URL(url).hostname === 'accounts.google.com'
  } catch {
    return false
  }
}

/** Set the app-wide UA. Call once, before any window is created. */
export function applyUserAgent(ses: Session): void {
  const ua = cleanUserAgent()
  app.userAgentFallback = ua
  ses.setUserAgent(ua)
}

/** Request headers on Google sign-in must match the Firefox UA (no Chromium client hints). */
export function googleSignInHeaders(url: string, headers: Record<string, string>): void {
  if (!isGoogleSignIn(url)) return
  headers['User-Agent'] = firefoxUserAgent()
  for (const name of Object.keys(headers)) {
    if (/^sec-ch-ua/i.test(name)) delete headers[name]
  }
}

/** Also switch navigator.userAgent while a tab or popup is on Google sign-in. */
export function applyGoogleSignInFix(wc: WebContents): void {
  wc.on('did-start-navigation', (details) => {
    if (!details.isMainFrame) return
    wc.setUserAgent(isGoogleSignIn(details.url) ? firefoxUserAgent() : cleanUserAgent())
  })
}
