import { ipcRenderer } from 'electron'
import { IPC } from '@shared/types'

/**
 * Password helper inside websites (runs in the preload's isolated world).
 *
 * - When you focus a login field and Raven has logins saved for this site, a
 *   small list of the saved usernames appears; clicking one fills the form.
 *   Passwords are only fetched from the main process after that click, and
 *   main only hands out logins saved for the origin of this exact frame.
 * - When a login form is submitted, the username and password are sent to the
 *   main process, which asks you (in Raven's toolbar) whether to save them.
 *   Nothing is stored without your OK.
 */

interface Account {
  id: string
  username: string
}

const USER_TYPES = new Set(['text', 'email', 'tel', ''])

export function startPasswordHelper(): void {
  if (!/^https?:$/.test(location.protocol)) return

  let accounts: Account[] | undefined
  let querying: Promise<Account[]> | undefined
  /** The picker's texts, in Raven's language (sent with the accounts). */
  let labels = { heading: 'Saved in Raven', noUsername: '(no username)' }
  /** Username typed in an earlier step of a two-step login (same page). */
  let lastUsername = ''
  let lastSent = ''
  /** Set while Raven fills a form, so moving focus between fields doesn't reopen the list. */
  let filling = false

  const loadAccounts = (): Promise<Account[]> => {
    if (accounts) return Promise.resolve(accounts)
    querying ??= (ipcRenderer.invoke(IPC.pagePasswordsQuery) as Promise<{ accounts: Account[]; labels: typeof labels }>)
      .catch(() => undefined)
      .then((reply) => {
        if (reply?.labels) labels = reply.labels
        return (accounts = Array.isArray(reply?.accounts) ? reply.accounts : [])
      })
    return querying
  }

  // ---------- finding login fields

  const scopeOf = (el: Element): ParentNode => el.closest('form') ?? document

  const passwordFields = (scope: ParentNode): HTMLInputElement[] =>
    [...scope.querySelectorAll<HTMLInputElement>('input[type="password"]')].filter(isVisible)

  const isUsernameField = (el: HTMLInputElement): boolean =>
    USER_TYPES.has(el.type) && (/username|email/.test(el.autocomplete) || passwordFields(scopeOf(el)).length > 0)

  /** The visible text/email field just before the password field (or one marked autocomplete=username). */
  const usernameFieldFor = (password: HTMLInputElement): HTMLInputElement | undefined => {
    const inputs = [...scopeOf(password).querySelectorAll<HTMLInputElement>('input')].filter(
      (i) => USER_TYPES.has(i.type) && isVisible(i)
    )
    const marked = inputs.find((i) => /username|email/.test(i.autocomplete))
    if (marked) return marked
    const before = inputs.filter((i) => i.compareDocumentPosition(password) & Node.DOCUMENT_POSITION_FOLLOWING)
    return before[before.length - 1]
  }

  // ---------- saving after a login

  const report = (scope: ParentNode): void => {
    const fields = passwordFields(scope).filter((f) => f.value)
    if (!fields.length) return
    // Sign-up / change-password forms: the new password is the one to keep.
    const password = fields.find((f) => f.autocomplete === 'new-password') ?? fields[fields.length - 1]
    const username = usernameFieldFor(password)?.value.trim() || lastUsername
    const key = `${username}\n${password.value}`
    if (key === lastSent) return
    lastSent = key
    ipcRenderer.send(IPC.pagePasswordsSubmitted, { username, password: password.value })
  }

  document.addEventListener('submit', (e) => e.target instanceof HTMLFormElement && report(e.target), true)
  // Many sites sign in with JavaScript and never submit a form.
  document.addEventListener(
    'click',
    (e) => {
      if (!e.isTrusted) return
      // Submit-type buttons only: "show password" eye buttons are type="button".
      const button = (e.target as Element | null)?.closest?.(
        'button:not([type="button"]):not([type="reset"]), input[type="submit"], [role="button"]'
      )
      if (button && passwordFields(scopeOf(button)).some((f) => f.value)) report(scopeOf(button))
    },
    true
  )
  document.addEventListener(
    'keydown',
    (e) => {
      const t = e.target
      if (!e.isTrusted || !(t instanceof HTMLInputElement)) return
      if (e.key === 'Enter' && t.type === 'password') report(scopeOf(t))
      // Two-step logins (email first, password on the next screen).
      if (e.key === 'Enter' && isUsernameField(t)) lastUsername = t.value.trim()
    },
    true
  )
  document.addEventListener(
    'change',
    (e) => {
      const t = e.target
      if (t instanceof HTMLInputElement && USER_TYPES.has(t.type) && /username|email/.test(t.autocomplete || t.type))
        lastUsername = t.value.trim()
    },
    true
  )

  // ---------- picker for saved logins

  let picker: { host: HTMLElement; root: ShadowRoot; field?: HTMLInputElement } | undefined

  const hidePicker = (): void => {
    picker?.host.remove()
    if (picker) picker.field = undefined
  }

  const fill = async (account: Account, field: HTMLInputElement): Promise<void> => {
    hidePicker()
    const password = field.type === 'password' ? field : passwordFields(scopeOf(field))[0]
    const user = field.type === 'password' ? (password ? usernameFieldFor(password) : undefined) : field
    // Never hand a password to a field a person couldn't see (transparent, tiny, off-screen,
    // hidden by a parent): that is how a page would collect it without the user noticing.
    // Checked before asking for the password, so it never even leaves the main process.
    if ([password, user].some((f) => f && !reallyVisible(f))) return
    const login = (await ipcRenderer.invoke(IPC.pagePasswordsFill, account.id).catch(() => null)) as
      | { username: string; password: string }
      | null
    if (!login) return
    filling = true
    try {
      if (user && login.username) setValue(user, login.username)
      if (password) setValue(password, login.password)
    } finally {
      filling = false
    }
    lastUsername = login.username
    lastSent = `${login.username}\n${login.password}`
  }

  const showPicker = (field: HTMLInputElement, list: Account[]): void => {
    if (!picker) {
      const host = document.createElement('raven-passwords')
      // A closed shadow root: the page can't read or restyle the list.
      const root = host.attachShadow({ mode: 'closed' })
      picker = { host, root }
    }
    const { host, root } = picker
    picker.field = field
    const r = field.getBoundingClientRect()
    host.style.cssText = `all:initial;position:fixed;z-index:2147483647;left:${Math.round(r.left)}px;top:${Math.round(r.bottom + 4)}px;`
    // A constructed stylesheet, not a <style> tag: the site's CSP can't block it.
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(`
      .box{min-width:${Math.max(200, Math.round(r.width))}px;max-width:360px;padding:4px;border-radius:10px;background:#fff;color:#1b1a22;
        box-shadow:0 6px 24px rgba(0,0,0,.18);border:1px solid rgba(0,0,0,.08);font:13px system-ui,sans-serif}
      @media (prefers-color-scheme:dark){.box{background:#24232c;color:#eceaf3;border-color:rgba(255,255,255,.1)}}
      .head{padding:6px 10px 4px;font-size:11px;opacity:.6}
      button{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:8px;width:100%;padding:8px 10px;border-radius:7px;cursor:pointer}
      button:hover,button:focus{background:rgba(124,92,255,.14)}
      .u{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}`)
    root.adoptedStyleSheets = [sheet]
    const box = document.createElement('div')
    box.className = 'box'
    const head = document.createElement('div')
    head.className = 'head'
    head.textContent = labels.heading
    box.append(head)
    for (const account of list) {
      const b = document.createElement('button')
      const u = document.createElement('span')
      u.className = 'u'
      u.textContent = account.username || labels.noUsername
      b.append('🔑', u)
      // mousedown keeps focus in the field; only real clicks count.
      b.addEventListener('mousedown', (e) => {
        e.preventDefault()
        if (e.isTrusted && e.button === 0) void fill(account, field)
      })
      box.append(b)
    }
    root.replaceChildren(box)
    if (!host.isConnected) document.documentElement.append(host)
  }

  document.addEventListener(
    'focusin',
    (e) => {
      const t = e.target
      if (!(t instanceof HTMLInputElement) || !e.isTrusted || filling) return
      if (t.type !== 'password' && !isUsernameField(t)) return hidePicker()
      void loadAccounts().then((list) => {
        if (list.length && document.activeElement === t) showPicker(t, list)
      })
    },
    true
  )
  document.addEventListener('focusout', () => setTimeout(() => !isFocusedField() && hidePicker(), 150), true)
  document.addEventListener('keydown', (e) => e.key === 'Escape' && hidePicker(), true)
  window.addEventListener('scroll', hidePicker, { capture: true, passive: true })
  window.addEventListener('resize', hidePicker)

  const isFocusedField = (): boolean => !!picker?.field && document.activeElement === picker.field
}

/** Fill a field so the page's own scripts (React, Vue…) notice the change. */
function setValue(el: HTMLInputElement, value: string): void {
  el.focus()
  el.select()
  // insertText goes through the browser's editing pipeline and fires real input events.
  if (!document.execCommand('insertText', false, value) || el.value !== value) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

/**
 * Stricter than isVisible, used before filling a password: also rejects zero
 * opacity (on the field or any parent), fields smaller than a few pixels, and
 * fields pushed off the top or left of the page.
 */
function reallyVisible(el: HTMLElement): boolean {
  if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false
  const r = el.getBoundingClientRect()
  return r.width >= 8 && r.height >= 8 && r.right + scrollX > 0 && r.bottom + scrollY > 0
}

function isVisible(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect()
  if (r.width < 1 || r.height < 1) return false
  const s = getComputedStyle(el)
  return s.visibility !== 'hidden' && s.display !== 'none'
}
