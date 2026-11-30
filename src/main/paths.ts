import { join } from 'node:path'
import { app, type WebContents } from 'electron'

export const preloadPath = (name: 'ui' | 'page'): string =>
  join(__dirname, '../preload', `${name}.js`)

/** Load one of Raven's own UI pages (dev server in `npm run dev`, files when built). */
export function loadUiPage(wc: WebContents, page: 'chrome' | 'assistant'): Promise<void> {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devUrl) return wc.loadURL(`${devUrl}/${page}/index.html`)
  return wc.loadFile(join(__dirname, `../renderer/${page}/index.html`))
}
