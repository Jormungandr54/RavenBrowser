import { app, safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { SavedPassword } from '@shared/types'
import { t } from '../i18n'

interface StoredPassword extends SavedPassword {
  /** The password encrypted with the OS keychain (safeStorage), base64. */
  secret: string
}

/**
 * Saved logins, in passwords.json in the user-data folder. Each password is
 * encrypted with the OS keychain (DPAPI, Keychain, libsecret/kwallet) and
 * only decrypted to fill a form on the same origin or when the user asks to
 * see it in Raven's Passwords panel. Nothing is synced anywhere.
 */
class PasswordStore {
  private entries: StoredPassword[] = []
  private readonly file = join(app.getPath('userData'), 'passwords.json')

  constructor() {
    try {
      if (existsSync(this.file)) this.entries = JSON.parse(readFileSync(this.file, 'utf-8')) as StoredPassword[]
    } catch {
      this.entries = []
    }
  }

  /**
   * Whether passwords can be stored safely. On Linux without a keychain,
   * Chromium falls back to a fixed built-in key ("basic_text"), which is no
   * real protection, so Raven refuses to save there.
   */
  async isSecure(): Promise<boolean> {
    if (!(await safeStorage.isAsyncEncryptionAvailable())) return false
    if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') return false
    return true
  }

  list(): SavedPassword[] {
    return this.entries
      .map(({ secret: _secret, ...rest }) => rest)
      .sort((a, b) => a.origin.localeCompare(b.origin) || a.username.localeCompare(b.username))
  }

  forOrigin(origin: string): SavedPassword[] {
    return this.list().filter((e) => e.origin === origin)
  }

  find(origin: string, username: string): SavedPassword | undefined {
    return this.forOrigin(origin).find((e) => e.username === username)
  }

  get(id: string): SavedPassword | undefined {
    return this.list().find((e) => e.id === id)
  }

  async reveal(id: string): Promise<string | undefined> {
    const entry = this.entries.find((e) => e.id === id)
    if (!entry) return undefined
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(Buffer.from(entry.secret, 'base64'))
    if (shouldReEncrypt) {
      entry.secret = (await safeStorage.encryptStringAsync(result)).toString('base64')
      this.write()
    }
    return result
  }

  /** Save a login, replacing the password of the same origin + username. */
  async save(origin: string, username: string, password: string): Promise<void> {
    if (!(await this.isSecure())) throw new Error(t('error.noKeychainPassword'))
    const secret = (await safeStorage.encryptStringAsync(password)).toString('base64')
    const existing = this.entries.find((e) => e.origin === origin && e.username === username)
    if (existing) existing.secret = secret
    else this.entries.push({ id: crypto.randomUUID(), origin, username, secret, created: Date.now() })
    this.write()
  }

  markUsed(id: string): void {
    const entry = this.entries.find((e) => e.id === id)
    if (!entry) return
    entry.lastUsed = Date.now()
    this.write()
  }

  remove(id: string): void {
    this.entries = this.entries.filter((e) => e.id !== id)
    this.write()
  }

  private write(): void {
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(this.entries, null, 2), { mode: 0o600 })
    renameSync(tmp, this.file)
  }
}

let instance: PasswordStore | undefined
/** Must be called after `app` is ready. */
export function passwords(): PasswordStore {
  instance ??= new PasswordStore()
  return instance
}
