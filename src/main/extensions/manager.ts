import { app, BrowserWindow, dialog, net, type Session } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ExtensionInfo } from '@shared/types'
import { verifyCrx } from './crx'
import { summarizePermissions } from './permissions'
import { extractZip } from './zip'

/** Biggest extension package accepted from the store. */
const MAX_CRX_BYTES = 100 * 1024 * 1024

/**
 * Chrome extensions, using Electron's built-in extension support.
 *
 * - From the Chrome Web Store: the package (.crx) is downloaded from Google's
 *   update server (as Chrome does), unpacked into userData/extensions/<id>
 *   and loaded.
 * - From a folder: an unpacked extension (developer mode style) is loaded in place.
 *
 * The Chrome APIs Electron lacks (tabs, windows, toolbar buttons…) come from
 * electron-chrome-extensions, set up in ./chromeApi.ts.
 */
interface Entry {
  /** Chrome Web Store id, or a generated id for folders. */
  key: string
  path: string
  source: 'store' | 'folder'
  enabled: boolean
}

const STORE_ID = /\b([a-p]{32})\b/

export class ExtensionManager {
  private entries: Entry[] = []
  private errors = new Map<string, string>()
  /** Entry key -> Electron extension id of the loaded copy. */
  private loaded = new Map<string, string>()
  private readonly dir = join(app.getPath('userData'), 'extensions')
  private readonly file = join(app.getPath('userData'), 'extensions.json')

  constructor(private readonly ses: Session) {
    try {
      if (existsSync(this.file)) this.entries = JSON.parse(readFileSync(this.file, 'utf-8'))
    } catch {
      this.entries = []
    }
  }

  async loadAll(): Promise<void> {
    for (const e of this.entries) if (e.enabled) await this.load(e)
  }

  /** Install from a Chrome Web Store link or extension id. */
  async installFromStore(input: string): Promise<ExtensionInfo> {
    const id = input.match(STORE_ID)?.[1]
    if (!id) throw new Error('Paste a Chrome Web Store link (chromewebstore.google.com/detail/…) or a 32-letter extension id.')
    const url =
      'https://clients2.google.com/service/update2/crx?response=redirect&acceptformat=crx2,crx3' +
      `&prodversion=${process.versions.chrome}&x=${encodeURIComponent(`id=${id}&uc`)}`
    const res = await net.fetch(url)
    if (!res.ok) throw new Error(`Couldn't download the extension (${res.status}).`)
    if (Number(res.headers.get('content-length') ?? 0) > MAX_CRX_BYTES) throw new Error('The extension package is too large.')
    const crx = Buffer.from(await res.arrayBuffer())
    if (crx.length < 100) throw new Error('The Chrome Web Store returned no package for this extension.')
    if (crx.length > MAX_CRX_BYTES) throw new Error('The extension package is too large.')
    // Must be signed by the key behind this id; unsigned or swapped packages are refused.
    const zip = verifyCrx(crx, id)

    const target = join(this.dir, id)
    const tmp = `${target}.tmp`
    try {
      rmSync(tmp, { recursive: true, force: true })
      mkdirSync(tmp, { recursive: true })
      extractZip(zip, tmp)
      // Chrome refuses unpacked extensions with reserved names like _metadata.
      rmSync(join(tmp, '_metadata'), { recursive: true, force: true })
      if (!existsSync(join(tmp, 'manifest.json'))) throw new Error('The package has no manifest.json.')
      if (!(await this.approve(tmp))) throw new Error('Installation cancelled.')
    } catch (err) {
      rmSync(tmp, { recursive: true, force: true })
      throw err
    }

    await this.unload(id)
    rmSync(target, { recursive: true, force: true })
    renameSync(tmp, target)

    const entry: Entry = { key: id, path: target, source: 'store', enabled: true }
    this.entries = [...this.entries.filter((e) => e.key !== id), entry]
    this.save()
    await this.load(entry)
    return this.info(entry)
  }

  async loadFolder(path: string): Promise<ExtensionInfo> {
    if (!existsSync(join(path, 'manifest.json'))) throw new Error('That folder has no manifest.json.')
    if (!(await this.approve(path))) throw new Error('Cancelled.')
    const existing = this.entries.find((e) => e.path === path)
    const entry: Entry = existing ?? { key: `folder-${Date.now()}`, path, source: 'folder', enabled: true }
    entry.enabled = true
    if (!existing) this.entries.push(entry)
    this.save()
    await this.unload(entry.key)
    await this.load(entry)
    return this.info(entry)
  }

  /** Shows what the extension can do and asks before it is added. Cancel is the default answer. */
  private async approve(path: string): Promise<boolean> {
    let manifest: Record<string, unknown>
    try {
      manifest = JSON.parse(readFileSync(join(path, 'manifest.json'), 'utf-8'))
    } catch {
      throw new Error('The extension’s manifest.json could not be read.')
    }
    const clean = (s: string): string => s.replace(/\s+/g, ' ').trim().slice(0, 80)
    const name = clean(localized(path, manifest, String(manifest.name ?? 'Unknown extension')))
    const version = clean(String(manifest.version ?? ''))
    const { lines, serious } = summarizePermissions(manifest)
    const options = {
      type: serious ? ('warning' as const) : ('question' as const),
      title: 'Add extension?',
      message: `Add “${name}”${version ? ` (version ${version})` : ''} to Raven?`,
      detail:
        (lines.length ? `It will be able to:\n${lines.map((l) => `• ${l}`).join('\n')}` : 'It asks for no special permissions.') +
        '\n\nExtensions can see and change what you do on the sites they have access to. Only add ones you trust.',
      buttons: ['Cancel', 'Add extension'],
      defaultId: 0,
      cancelId: 0,
      noLink: true
    }
    const win = BrowserWindow.getFocusedWindow()
    const { response } = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options)
    return response === 1
  }

  async setEnabled(key: string, enabled: boolean): Promise<void> {
    const entry = this.entries.find((e) => e.key === key)
    if (!entry) return
    entry.enabled = enabled
    this.save()
    if (enabled) await this.load(entry)
    else await this.unload(key)
  }

  async remove(key: string): Promise<void> {
    const entry = this.entries.find((e) => e.key === key)
    if (!entry) return
    await this.unload(key)
    this.entries = this.entries.filter((e) => e.key !== key)
    this.save()
    if (entry.source === 'store') rmSync(entry.path, { recursive: true, force: true })
  }

  list(): ExtensionInfo[] {
    return this.entries.map((e) => this.info(e))
  }

  private async load(entry: Entry): Promise<void> {
    try {
      const ext = await this.ses.extensions.loadExtension(entry.path, { allowFileAccess: false })
      this.loaded.set(entry.key, ext.id)
      this.errors.delete(entry.key)
    } catch (err) {
      this.errors.set(entry.key, err instanceof Error ? err.message : String(err))
    }
  }

  private async unload(key: string): Promise<void> {
    const id = this.loaded.get(key)
    if (id) {
      try {
        this.ses.extensions.removeExtension(id)
      } catch {
        /* already gone */
      }
    }
    this.loaded.delete(key)
  }

  private info(entry: Entry): ExtensionInfo {
    let manifest: Record<string, unknown> = {}
    try {
      manifest = JSON.parse(readFileSync(join(entry.path, 'manifest.json'), 'utf-8'))
    } catch {
      /* folder removed? */
    }
    return {
      id: entry.key,
      name: localized(entry.path, manifest, String(manifest.name ?? 'Unknown extension')),
      version: String(manifest.version ?? ''),
      description: localized(entry.path, manifest, String(manifest.description ?? '')),
      enabled: entry.enabled,
      source: entry.source,
      icon: icon(entry.path, manifest),
      error: entry.enabled && !this.loaded.has(entry.key) ? (this.errors.get(entry.key) ?? 'Not loaded') : undefined
    }
  }

  private save(): void {
    mkdirSync(app.getPath('userData'), { recursive: true })
    writeFileSync(this.file, JSON.stringify(this.entries, null, 2))
  }
}

/** Resolve "__MSG_name__" strings from _locales (user language, then default). */
function localized(path: string, manifest: Record<string, unknown>, value: string): string {
  const key = value.match(/^__MSG_(.+)__$/)?.[1]
  if (!key) return value
  const langs = [app.getLocale().replace('-', '_'), app.getLocale().split('-')[0], String(manifest.default_locale ?? 'en')]
  for (const lang of langs) {
    try {
      const messages = JSON.parse(readFileSync(join(path, '_locales', lang, 'messages.json'), 'utf-8'))
      const hit = Object.entries(messages).find(([k]) => k.toLowerCase() === key.toLowerCase())
      if (hit) return String((hit[1] as { message?: string }).message ?? value)
    } catch {
      /* try next */
    }
  }
  return value
}

function icon(path: string, manifest: Record<string, unknown>): string | undefined {
  const icons = (manifest.icons ?? {}) as Record<string, string>
  const best = Object.entries(icons).sort((a, b) => Number(b[0]) - Number(a[0]))[0]?.[1]
  if (!best) return undefined
  try {
    const data = readFileSync(join(path, best))
    const type = best.endsWith('.svg') ? 'image/svg+xml' : best.endsWith('.jpg') || best.endsWith('.jpeg') ? 'image/jpeg' : 'image/png'
    return `data:${type};base64,${data.toString('base64')}`
  } catch {
    return undefined
  }
}
