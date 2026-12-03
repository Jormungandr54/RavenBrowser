import { app, safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DEFAULT_SETTINGS, SETTINGS_VERSION, type Settings } from '@shared/types'
import { sanitizeSettings } from './sanitize'

/**
 * Settings live in a JSON file in the user-data folder. Nothing leaves the
 * machine. API keys are stored separately, encrypted with the OS keychain
 * (DPAPI on Windows, Keychain on macOS, libsecret/kwallet on Linux).
 */
class SettingsStore {
  private settings: Settings
  private readonly file = join(app.getPath('userData'), 'settings.json')
  private readonly keysFile = join(app.getPath('userData'), 'keys.json')
  private listeners = new Set<(s: Settings) => void>()

  constructor() {
    this.settings = this.load()
  }

  get(): Settings {
    return structuredClone(this.settings)
  }

  update(patch: Partial<Settings>): Settings {
    this.settings = mergeDeep(this.settings, sanitizeSettings(DEFAULT_SETTINGS as unknown as Record<string, unknown>, patch))
    writeJson(this.file, this.settings)
    for (const fn of this.listeners) fn(this.get())
    return this.get()
  }

  onChange(fn: (s: Settings) => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  getApiKey(provider: string): string | undefined {
    const keys = readJson<Record<string, string>>(this.keysFile) ?? {}
    const stored = keys[provider]
    if (!stored) return undefined
    if (!safeStorage.isEncryptionAvailable()) return undefined
    try {
      return safeStorage.decryptString(Buffer.from(stored, 'base64'))
    } catch {
      return undefined
    }
  }

  setApiKey(provider: string, key: string | null): void {
    const keys = readJson<Record<string, string>>(this.keysFile) ?? {}
    if (!key) {
      delete keys[provider]
    } else {
      if (!safeStorage.isEncryptionAvailable()) {
        throw new Error(
          'No OS keychain available to encrypt the API key. On Linux, install gnome-keyring or kwallet.'
        )
      }
      keys[provider] = safeStorage.encryptString(key).toString('base64')
    }
    writeJson(this.keysFile, keys)
  }

  private load(): Settings {
    const saved = readJson<Partial<Settings>>(this.file)
    // No settings file yet: a fresh install, so the first-run tour is shown.
    if (!saved) return { ...structuredClone(DEFAULT_SETTINGS), tutorialDone: false }
    // The file can be edited by anything running as this user: keep only valid values.
    const clean = sanitizeSettings(DEFAULT_SETTINGS as unknown as Record<string, unknown>, saved)
    const settings = mergeDeep(DEFAULT_SETTINGS, clean) as Settings
    settings.version = typeof saved.version === 'number' ? saved.version : 1
    if ((saved.version ?? 1) < SETTINGS_VERSION) {
      // v2: the old default homepage (DuckDuckGo) was saved by accident; use the start page instead.
      if (settings.homepage === 'https://duckduckgo.com') settings.homepage = ''
      settings.version = SETTINGS_VERSION
      writeJson(this.file, settings)
    }
    return settings
  }
}

function readJson<T>(file: string): T | undefined {
  if (!existsSync(file)) return undefined
  try {
    return JSON.parse(readFileSync(file, 'utf-8')) as T
  } catch {
    return undefined
  }
}

/** Write to a temp file then rename, so a crash never leaves half a file. */
function writeJson(file: string, data: unknown): void {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify(data, null, 2))
  renameSync(tmp, file)
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function mergeDeep<T>(base: T, patch: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(patch)) return (patch ?? base) as T
  const out: Record<string, unknown> = { ...base }
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue
    out[k] = isPlainObject(v) && isPlainObject(out[k]) ? mergeDeep(out[k], v) : v
  }
  return out as T
}

let instance: SettingsStore | undefined
/** Must be called after `app` is ready. */
export function settingsStore(): SettingsStore {
  instance ??= new SettingsStore()
  return instance
}
