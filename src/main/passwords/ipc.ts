import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { IPC, type PasswordOffer, type PasswordsInfo } from '@shared/types'
import { settingsStore } from '../settings/store'
import { confirmIdentity } from './auth'
import { t } from '../i18n'
import { passwords } from './store'

interface Pending {
  origin: string
  username: string
  password: string
}

/**
 * Password manager wiring.
 *
 * Websites (the page preload) can only: list the usernames saved for their own
 * origin, ask for one login to be filled after the user clicks it, and report
 * a submitted login. The origin always comes from the frame that sent the
 * message, never from the message itself, so a site can't ask for another
 * site's passwords.
 */
export function registerPasswordIpc(opts: {
  /** Registers a handler that only Raven's own UI may call. */
  handle: <A extends unknown[], R>(channel: string, fn: (...args: A) => R) => void
  /** The toolbar UI of the window showing this page, which gets the "Save password?" bar. */
  chrome: (page: WebContents) => WebContents | undefined
}): void {
  const store = passwords()
  const settings = settingsStore()
  let pending: Pending | undefined
  /** The toolbar showing the current offer. */
  let bar: WebContents | undefined

  const offer = (o: PasswordOffer | null): void => {
    const wc = bar
    if (wc && !wc.isDestroyed()) wc.send(IPC.passwordsOffer, o)
  }

  // ---- Raven's UI
  opts.handle(IPC.passwordsList, async (): Promise<PasswordsInfo> => ({ entries: store.list(), secure: await store.isSecure() }))
  // Showing or copying a password needs the person at the keyboard to prove it (Windows Hello,
  // Touch ID, or a confirmation where neither exists). Cancelling returns nothing.
  opts.handle(IPC.passwordsReveal, async (id: string) => {
    const entry = store.get(String(id))
    if (!entry) return undefined
    let where = entry.origin
    try {
      where = new URL(entry.origin).host
    } catch {
      /* show the raw origin */
    }
    const ok = await confirmIdentity(t('auth.reason', { user: entry.username || t('passwords.thisAccount'), site: where }))
    return ok ? store.reveal(entry.id) : undefined
  })
  opts.handle(IPC.passwordsRemove, (id: string) => store.remove(id))
  opts.handle(IPC.passwordsDecide, async (decision: 'save' | 'never' | 'dismiss') => {
    const p = pending
    pending = undefined
    offer(null)
    if (!p) return
    if (decision === 'save') await store.save(p.origin, p.username, p.password)
    if (decision === 'never') {
      const { passwords: cfg } = settings.get()
      if (!cfg.neverSave.includes(p.origin)) settings.update({ passwords: { ...cfg, neverSave: [...cfg.neverSave, p.origin] } })
    }
  })

  // ---- websites (page preload)
  const originOf = (event: IpcMainEvent | IpcMainInvokeEvent): string | undefined => {
    const origin = event.senderFrame?.origin
    return origin && /^https?:\/\//.test(origin) ? origin : undefined
  }

  ipcMain.handle(IPC.pagePasswordsQuery, (event) => {
    const origin = originOf(event)
    const accounts = origin ? store.forOrigin(origin).map((e) => ({ id: e.id, username: e.username })) : []
    return { accounts, labels: { heading: t('passwords.savedInRaven'), noUsername: t('passwords.noUsername') } }
  })

  ipcMain.handle(IPC.pagePasswordsFill, async (event, id: unknown) => {
    const origin = originOf(event)
    const entry = typeof id === 'string' ? store.get(id) : undefined
    if (!origin || !entry || entry.origin !== origin) return null
    const password = await store.reveal(entry.id)
    if (password === undefined) return null
    store.markUsed(entry.id)
    return { username: entry.username, password }
  })

  ipcMain.on(IPC.pagePasswordsSubmitted, (event, login: unknown) => {
    void (async () => {
      const origin = originOf(event)
      if (!origin || typeof login !== 'object' || login === null) return
      const { username, password } = login as Record<string, unknown>
      if (typeof username !== 'string' || typeof password !== 'string') return
      if (!password || password.length > 512 || username.length > 256) return
      const { passwords: cfg } = settings.get()
      if (!cfg.offerToSave || cfg.neverSave.includes(origin) || !(await store.isSecure())) return
      const existing = store.find(origin, username)
      if (existing && (await store.reveal(existing.id)) === password) return
      pending = { origin, username, password }
      offer(null)
      bar = opts.chrome(event.sender)
      offer({ host: new URL(origin).host, username, update: !!existing })
    })()
  })
}
