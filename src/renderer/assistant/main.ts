import { type AssistantMode, assistantShortcut, type ChatEvent, type Settings, type TokenUsage } from '@shared/types'
import type { AssistantApi } from '../../preload/assistant'
import { applyTheme } from '../applyTheme'
import { icon, type IconName } from '../icons'
import { createCharacter, EGG_SVG } from './character'
import { locale } from '../i18n'
import { confirmText, suggestions, t } from './i18n'

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T
// This page gets the small assistant API (src/preload/assistant.ts), not the whole browser one.
const raven = window.raven as unknown as AssistantApi

const mark = createCharacter($('stage'))
// The small eggs in the chat header and empty state (ids made unique so their clip paths don't clash).
document.querySelectorAll<HTMLElement>('.avatar').forEach((el, i) => {
  el.innerHTML = EGG_SVG.replace(/egg-(lid|base|shape)/g, `egg-$1-${i}`)
})
const chat = $('chat')
const bubble = $('bubble')
const list = $<HTMLOListElement>('messages')
const input = $<HTMLTextAreaElement>('input')
const sendBtn = $<HTMLButtonElement>('send')
sendBtn.replaceChildren(icon('send', 16))
const pageToggle = $<HTMLButtonElement>('page-toggle')
pageToggle.replaceChildren(icon('page', 16))

/** With no API key, the button waits this long and then hides. */
const NO_KEY_TIMEOUT = 5 * 60_000
/** API keys Raven can use, pasted on their own into the chat: provider id + its first model. */
const SUPPORTED_KEYS: { re: RegExp; provider: string; model: string }[] = [
  { re: /^sk-ant-[A-Za-z0-9_-]{20,}$/, provider: 'claude', model: 'claude-sonnet-5-5' },
  // DeepSeek keys are "sk-" followed by 32 hex characters.
  { re: /^sk-[0-9a-f]{32}$/, provider: 'deepseek', model: 'deepseek-chat' },
  // Google keys: the classic "AIza…" and the newer "AQ.…" format.
  { re: /^(AIza[\w-]{30,}|AQ\.[\w.-]{30,})$/, provider: 'gemini', model: 'gemini-3.8-flash' }
]
/** Other providers' keys: caught so they're never sent as a chat message. */
const OTHER_KEYS: [RegExp, string][] = [
  [/^(sk-(proj|svcacct|admin)-[\w-]{20,}|sk-[A-Za-z0-9]{40,})$/, 'OpenAI'],
  [/^xai-[\w-]{20,}$/, 'xAI (Grok)']
]

input.placeholder = t.placeholder
$('clear').textContent = t.newChat
pageToggle.title = t.page
$('empty-title').textContent = t.empty
$('empty-hint').textContent = t.emptyHint
$('minimize').setAttribute('aria-label', t.close)
sendBtn.setAttribute('aria-label', t.send)
$('character').setAttribute('aria-label', t.name)
document.title = t.name

/**
 * The reply being written. A reply that uses the browser is split into several bubbles,
 * one per stretch of text, with the actions between them in the order they happened.
 * `last` is the newest bubble that has text (where the token count goes at the end).
 */
let current: { id: string; el: HTMLLIElement; text: string; last: HTMLLIElement | null } | null = null
let total = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }

// ---------- overlay size (the view is only as big as what it shows)

let mode: AssistantMode = 'collapsed'
function updateMode(): void {
  const next: AssistantMode = !chat.hidden ? 'expanded' : !bubble.hidden ? 'bubble' : 'collapsed'
  if (next === mode) return
  mode = next
  void raven.assistant.setMode(mode)
}

// ---------- small note next to the button

let noteTimer: ReturnType<typeof setTimeout> | undefined
function note(text: string, ms = 8000): void {
  if (!chat.hidden) return
  bubble.textContent = text
  bubble.hidden = false
  updateMode()
  clearTimeout(noteTimer)
  noteTimer = setTimeout(hideNote, ms)
}
function hideNote(): void {
  clearTimeout(noteTimer)
  bubble.hidden = true
  updateMode()
}

// ---------- API key check: no key for 5 minutes -> hide

let keyTimer: ReturnType<typeof setTimeout> | undefined
async function hasKey(): Promise<boolean> {
  const s = await raven.settings.get()
  const providers = await raven.ai.providers()
  return !!providers.find((p) => p.id === s.ai.provider)?.hasKey
}
async function checkKey(): Promise<void> {
  clearTimeout(keyTimer)
  if (await hasKey()) return
  note(t.noKey, 10_000)
  keyTimer = setTimeout(async () => {
    if (await hasKey()) return
    setOpen(false)
    note(t.leaving(assistantShortcut(raven.platform)), 3500)
    setTimeout(() => {
      hideNote()
      void raven.assistant.leave()
    }, 3500)
  }, NO_KEY_TIMEOUT)
}

// ---------- chat

function addLine(role: 'user' | 'assistant' | 'error' | 'notice' | 'action' | 'confirm', text: string, before?: Element): HTMLLIElement {
  const li = document.createElement('li')
  li.className = role
  li.textContent = text
  if (before) list.insertBefore(li, before)
  else list.append(li)
  $('empty').hidden = true
  list.scrollTop = list.scrollHeight
  return li
}

const fmt = (n: number): string => n.toLocaleString(locale)

function showUsage(li: HTMLLIElement, u: TokenUsage): void {
  const span = document.createElement('span')
  span.className = 'usage'
  span.textContent = t.usage(u.input + u.cacheRead + u.cacheWrite, u.output, u.cacheRead)
  li.append(span)
  total = {
    input: total.input + u.input,
    output: total.output + u.output,
    cacheRead: total.cacheRead + u.cacheRead,
    cacheWrite: total.cacheWrite + u.cacheWrite
  }
  // Tokens read back from the cache cost ~10% of the price, so they'd make the count look far
  // bigger than what's billed: the header shows the full-price ones, the tooltip the cached ones.
  $('total').textContent = `${fmt(total.input + total.output + total.cacheWrite)} ${t.tokens}`
  $('total').title = total.cacheRead ? t.usage(total.input + total.cacheWrite, total.output, total.cacheRead) : ''
  list.scrollTop = list.scrollHeight
}

function setOpen(open: boolean): void {
  if (open) hideNote()
  mark.setOpen(open)
  chat.hidden = !open
  updateMode()
  if (open) setTimeout(() => input.focus(), 50)
}

function setBusy(busy: boolean): void {
  sendBtn.replaceChildren(icon(busy ? 'stop' : 'send', 16))
  sendBtn.classList.toggle('stop', busy)
  sendBtn.setAttribute('aria-label', busy ? t.stop : t.send)
  mark.setMood(busy ? 'busy' : 'idle')
}

const ACTION_ICONS: Record<string, IconName> = {
  open: 'globe', read: 'read', click: 'click', type: 'keyboard', key: 'keyboard',
  choose: 'choose', scrollUp: 'scrollUp', scrollDown: 'scrollDown', back: 'goBack'
}

function setIncludePage(on: boolean): void {
  pageToggle.setAttribute('aria-pressed', String(on))
}

function autosize(): void {
  input.style.height = 'auto'
  input.style.height = `${Math.min(input.scrollHeight, 140)}px`
}

function send(text: string): void {
  if (current) return
  const includePage = pageToggle.getAttribute('aria-pressed') === 'true'
  const line = addLine('user', text)
  if (includePage) line.prepend(icon('page', 14), ' ')
  setIncludePage(false) // page text is opt-in per message

  const id = crypto.randomUUID()
  current = { id, el: addLine('assistant', '…'), text: '', last: null }
  setBusy(true)
  void raven.ai.chat(id, text, { includePage })
}

$('suggestions').replaceChildren(
  ...suggestions.map((s) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = s.text
    b.addEventListener('click', () => {
      setIncludePage(s.page)
      send(s.text)
    })
    return b
  })
)

$('character').title = `Raven (${assistantShortcut(raven.platform)})`
$('character').addEventListener('click', () => {
  const opening = chat.hidden
  setOpen(opening)
  if (opening) void askForKeyIfMissing()
})

/** Without a key, the chat says you can paste it right there. */
async function askForKeyIfMissing(): Promise<void> {
  if (await hasKey()) return
  if (list.lastElementChild?.textContent !== t.pasteKey) addLine('notice', t.pasteKey)
}
$('minimize').replaceChildren(icon('close', 15))
$('minimize').addEventListener('click', () => setOpen(false))
pageToggle.addEventListener('click', () => setIncludePage(pageToggle.getAttribute('aria-pressed') !== 'true'))

$('clear').addEventListener('click', () => {
  if (current) void raven.ai.cancel(current.id)
  void raven.ai.reset()
  list.replaceChildren()
  $('empty').hidden = false
  total = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
  $('total').textContent = ''
})

$('composer').addEventListener('submit', (e) => {
  e.preventDefault()
  if (current) {
    void raven.ai.cancel(current.id)
    return
  }
  const text = input.value.trim()
  if (!text) return
  input.value = ''
  autosize()
  // A pasted API key is saved, never sent to the AI or shown in the chat.
  const supported = SUPPORTED_KEYS.find((k) => k.re.test(text))
  if (supported) return void saveKey(text, supported)
  const other = OTHER_KEYS.find(([re]) => re.test(text))
  if (other) {
    addLine('user', `${text.slice(0, 6)}…${text.slice(-4)}`)
    addLine('error', t.wrongKey(other[1]))
    return
  }
  send(text)
})

async function saveKey(key: string, kind: (typeof SUPPORTED_KEYS)[number]): Promise<void> {
  addLine('user', `${key.slice(0, 7)}…${key.slice(-4)}`)
  try {
    await raven.ai.setKey(kind.provider, key)
    // Switch to that provider; keep the model if it belongs to it, otherwise use its cheap default.
    const s = await raven.settings.get()
    const models = (await raven.ai.providers()).find((p) => p.id === kind.provider)?.models ?? []
    if (s.ai.provider !== kind.provider || !models.includes(s.ai.model))
      await raven.settings.update({ ai: { ...s.ai, provider: kind.provider, model: models.includes(s.ai.model) ? s.ai.model : kind.model } })
    clearTimeout(keyTimer)
    addLine('notice', t.keySaved)
    mark.setMood('idle')
  } catch (err) {
    addLine('error', `${t.keyFailed} ${err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err)}`)
  }
}

input.addEventListener('input', autosize)
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    $<HTMLFormElement>('composer').requestSubmit()
  }
  if (e.key === 'Escape') setOpen(false)
})

// "Ask Raven" from the right-click menu or the start page.
raven.assistant.onAsk(({ text, includePage }) => {
  setOpen(true)
  setIncludePage(includePage)
  send(text)
})

// Ctrl+Shift+A brought it back: open the chat, ready to type. Without a key, ask for it right there.
raven.assistant.onSummoned(async () => {
  setOpen(true)
  if (await hasKey()) return
  await askForKeyIfMissing()
  void checkKey()
})

raven.ai.onEvent((event) => {
  if (!current || event.requestId !== current.id) return
  const c = current
  if (event.type === 'notice') {
    addLine('notice', event.text, c.el)
    return
  }
  if (event.type === 'confirm') {
    askConfirm(event, c.el)
    return
  }
  if (event.type === 'action') {
    // "kind|detail" from browserTools.describe: the kind becomes an icon.
    const [kind, detail] = event.text.split('|', 2)
    const label = kind === 'read' ? t.reading : (detail ?? event.text)
    // Text already written stays above the action; what comes after goes in a new bubble below it.
    const wrote = !!c.text.trim()
    const line = addLine('action', label, wrote ? undefined : c.el)
    const name = ACTION_ICONS[kind]
    if (name) line.prepend(icon(name, 13), ' ')
    if (wrote) {
      c.el = addLine('assistant', '…')
      c.el.classList.add('cont') // same reply: no second avatar
      c.text = ''
    }
    return
  }
  if (event.type === 'delta') {
    c.text += event.text
    c.el.textContent = c.text.trim() || '…'
    if (c.text.trim()) c.last = c.el
    list.scrollTop = list.scrollHeight
    return
  }
  // The bubble still waiting for text goes; what was already written stays.
  if (!c.text.trim()) c.el.remove()
  if (event.type === 'error') {
    addLine('error', event.message)
    mark.setMood('error')
  } else if (event.usage && c.last) showUsage(c.last, event.usage)
  // A question still open when the request ends can no longer be answered.
  list.querySelectorAll<HTMLButtonElement>('li.confirm button').forEach((b) => (b.disabled = true))
  current = null
  setBusy(false)
  if (event.type === 'error') mark.setMood('error')
})

/**
 * Asks before the assistant does something risky in the browser. The wording
 * is built here; the page's own text (button label, site) is shown as plain
 * text only, never as HTML.
 */
function askConfirm(q: Extract<ChatEvent, { type: 'confirm' }>, before: Element): void {
  setOpen(true) // the question must be seen, even if the chat was closed
  const li = addLine('confirm', confirmText[q.kind](q.detail, q.site), before)
  const row = document.createElement('div')
  row.className = 'confirm-actions'
  const answer = (allow: boolean): void => {
    void raven.ai.confirm(q.confirmId, allow)
    row.replaceChildren(Object.assign(document.createElement('span'), { textContent: allow ? confirmText.allowed : confirmText.denied }))
  }
  const deny = Object.assign(document.createElement('button'), { type: 'button', textContent: confirmText.deny, className: 'deny' })
  const allow = Object.assign(document.createElement('button'), { type: 'button', textContent: confirmText.allow, className: 'allow' })
  deny.addEventListener('click', () => answer(false))
  allow.addEventListener('click', () => answer(true))
  row.append(deny, allow)
  li.append(row)
  deny.focus() // Enter never approves by accident
}

function applySettings(s: Settings): void {
  applyTheme(s)
  document.body.classList.toggle('left', s.assistant.corner === 'bottom-left')
  $('model').textContent = s.ai.model
}

raven.settings.onChange(applySettings)
void raven.settings.get().then(applySettings)
setTimeout(() => void checkKey(), 1500)
