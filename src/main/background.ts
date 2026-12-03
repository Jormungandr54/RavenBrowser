// The start page's own background picture. It's stored as a resized JPEG next to the
// settings (never in settings.json), so even a huge photo costs a few hundred KB, and the
// UI only loads it while the start page is showing.
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, type BrowserWindow, dialog, nativeImage } from 'electron'
import { t } from './i18n'
import { settingsStore } from './settings/store'

const MAX_WIDTH = 2560
const MAX_SOURCE_BYTES = 30 * 1024 * 1024
const file = (): string => join(app.getPath('userData'), 'background.jpg')

/** Asks for a picture, stores a resized copy and switches the start page to it. */
export async function pickBackground(win: BrowserWindow): Promise<boolean> {
  const pick = await dialog.showOpenDialog(win, {
    title: t('settings.bgPickTitle'),
    properties: ['openFile'],
    filters: [{ name: t('settings.bgImages'), extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'] }]
  })
  const source = pick.filePaths[0]
  if (pick.canceled || !source || statSync(source).size > MAX_SOURCE_BYTES) return false
  let image = nativeImage.createFromPath(source)
  if (image.isEmpty()) return false
  if (image.getSize().width > MAX_WIDTH) image = image.resize({ width: MAX_WIDTH, quality: 'good' })
  writeFileSync(file(), image.toJPEG(85))
  const s = settingsStore()
  s.update({ background: { ...s.get().background, kind: 'image' } })
  return true
}

/** The stored picture as a data: URL, or null when there is none. */
export function backgroundImage(): string | null {
  if (!existsSync(file())) return null
  return `data:image/jpeg;base64,${readFileSync(file()).toString('base64')}`
}

export function removeBackground(): void {
  rmSync(file(), { force: true })
  const s = settingsStore()
  s.update({ background: { ...s.get().background, kind: 'none' } })
}
