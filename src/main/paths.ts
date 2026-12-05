import { join, normalize, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, net, protocol, type WebContents } from 'electron'

export const preloadPath = (name: 'ui' | 'assistant' | 'page' | 'workspace'): string =>
  join(__dirname, '../preload', `${name}.js`)

/**
 * Raven's own pages are served from raven-ui://app/ instead of file://. The
 * packaged app turns off file://'s extra privileges (an Electron fuse), which
 * also stops file:// from reading inside app.asar; a private scheme serving
 * only the built UI folder is the recommended replacement and keeps file://
 * pages from reaching Raven's files.
 */
const UI_SCHEME = 'raven-ui'
const rendererDir = (): string => join(__dirname, '../renderer')

/**
 * Must run before the app is ready. Electron keeps only one list of privileged
 * schemes, so this also re-declares `crx` (registered by electron-chrome-extensions,
 * which is imported before this runs).
 */
export function registerUiScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: UI_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
    { scheme: 'crx', privileges: { bypassCSP: true } }
  ])
}

/** Serve files from the built renderer folder only. Call once the app is ready. */
export function handleUiScheme(): void {
  protocol.handle(UI_SCHEME, (request) => {
    const root = rendererDir()
    const path = normalize(join(root, decodeURIComponent(new URL(request.url).pathname)))
    if (!path.startsWith(root + sep)) return new Response('Not found', { status: 404 })
    return net.fetch(pathToFileURL(path).toString())
  })
}

/** Load one of Raven's own UI pages (dev server in `npm run dev`, raven-ui:// when built). */
export function loadUiPage(wc: WebContents, page: 'chrome' | 'assistant' | 'workspace', query = ''): Promise<void> {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devUrl) return wc.loadURL(`${devUrl}/${page}/index.html${query}`)
  return wc.loadURL(`${UI_SCHEME}://app/${page}/index.html${query}`)
}
