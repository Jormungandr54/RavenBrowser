import type { AssistantMode, Settings, TokenUsage } from '@shared/types'
import { applyTheme } from '../applyTheme'
import { createCharacter } from './character'
import { greeting, t } from './i18n'

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T
const { raven } = window

const character = createCharacter($('stage'))
const chat = $('chat')
const bubble = $('bubble')
const list = $<HTMLOListElement>('messages')
const input = $<HTMLTextAreaElement>('input')
const sendBtn = $<HTMLButtonElement>('send')
const pageToggle = $<HTMLButtonElement>('page-toggle')

/** With no API key, the little one waits this long and then leaves. */
const NO_KEY_TIMEOUT = 5 * 60_000
/** It falls asleep after this long without anyone talking to it. */
const SLEEP_AFTER = 3 * 60_000

input.placeholder = t.placeholder
sendBtn.textContent = t.send
$('clear').textContent = t.newChat
pageToggle.title = t.page

let current: { id: string; el: HTMLLIElement; text: string } | null = null
let total = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }

// ---------- overlay size (the view is only as big as what it shows)

let mode: AssistantMode = 'collapsed'
function updateMode(): void {
  const next: AssistantMode = !chat.hidden ? 'expanded' : !bubble.hidden ? 'bubble' : 'collapsed'
  if (next === mode) return
  mode = next
  void raven.assistant.setMode(mode)
}

// ---------- speech bubble

let bubbleTimer: ReturnType<typeof setTimeout> | undefined
function say(text: string, ms = 6000): void {
  if (!chat.hidden) return
  bubble.textContent = text
  bubble.hidden = false
  updateMode()
  clearTimeout(bubbleTimer)
  bubbleTimer = setTimeout(hush, ms)
}
function hush(): void {
  clearTimeout(bubbleTimer)
  bubble.hidden = true
  updateMode()
}

// ---------- sleeping when nobody talks to it

let sleepTimer: ReturnType<typeof setTimeout> | undefined
function poke(): void {
  if (character.mood() === 'sleepy') character.setMood('idle')
  clearTimeout(sleepTimer)
  sleepTimer = setTimeout(() => {
    if (!current && chat.hidden && character.mood() === 'idle') character.setMood('sleepy')
  }, SLEEP_AFTER)
}

// ---------- API key check: wait 5 minutes, then say goodbye

let keyTimer: ReturnType<typeof setTimeout> | undefined
async function hasKey(): Promise<boolean> {
  const s = await raven.settings.get()
  const providers = await raven.ai.providers()
  return !!providers.find((p) => p.id === s.ai.provider)?.hasKey
}
function startKeyWatch(): void {
  clearTimeout(keyTimer)
  keyTimer = setTimeout(async () => {
    if (await hasKey()) return
    setOpen(false)
    character.wave()
    say(t.leaving, 4000)
    setTimeout(() => character.setMood('leaving'), 1500)
    setTimeout(() => {
      hush()
      character.setMood('idle')
      void raven.assistant.leave()
    }, 4000)
  }, NO_KEY_TIMEOUT)
}

async function hello(text: string): Promise<void> {
  character.wave()
  if (await hasKey()) {
    say(text)
  } else {
    say(t.noKey, 12_000)
    startKeyWatch()
  }
}

// ---------- chat

function addLine(role: 'user' | 'assistant' | 'error' | 'notice' | 'action', text: string, before?: Element): HTMLLIElement {
  const li = document.createElement('li')
  li.className = role
  li.textContent = text
  if (before) list.insertBefore(li, before)
  else list.append(li)
  list.scrollTop = list.scrollHeight
  return li
}

const fmt = (n: number): string => n.toLocaleString()

function showUsage(li: HTMLLIElement, u: TokenUsage): void {
  const span = document.createElement('span')
  span.className = 'usage'
  const cached = u.cacheRead ? ` · ${fmt(u.cacheRead)} cached` : ''
  span.textContent = `${fmt(u.input + u.cacheRead + u.cacheWrite)} in${cached} · ${fmt(u.output)} out`
  li.append(span)
  total = {
    input: total.input + u.input,
    output: total.output + u.output,
    cacheRead: total.cacheRead + u.cacheRead,
    cacheWrite: total.cacheWrite + u.cacheWrite
  }
  $('total').textContent = `${fmt(total.input + total.output + total.cacheRead + total.cacheWrite)} ${t.tokens}`
}

function setOpen(open: boolean): void {
  if (open) hush()
  chat.hidden = !open
  updateMode()
  if (open) setTimeout(() => input.focus(), 50)
}

function setIncludePage(on: boolean): void {
  pageToggle.setAttribute('aria-pressed', String(on))
}

function send(text: string): void {
  if (current) return
  poke()
  const includePage = pageToggle.getAttribute('aria-pressed') === 'true'
  addLine('user', includePage ? `📄 ${text}` : text)
  setIncludePage(false) // page text is opt-in per message

  const id = crypto.randomUUID()
  current = { id, el: addLine('assistant', '…'), text: '' }
  sendBtn.textContent = t.stop
  character.setMood('thinking')
  void raven.ai.chat(id, text, { includePage })
}

$('character').addEventListener('click', () => {
  poke()
  setOpen(chat.hidden)
})
$('character').addEventListener('mouseenter', () => {
  poke()
  if (chat.hidden && !current && character.mood() === 'idle') character.wave()
})
$('minimize').addEventListener('click', () => setOpen(false))
pageToggle.addEventListener('click', () => setIncludePage(pageToggle.getAttribute('aria-pressed') !== 'true'))

$('clear').addEventListener('click', () => {
  if (current) void raven.ai.cancel(current.id)
  void raven.ai.reset()
  list.replaceChildren()
  total = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
  $('total').textContent = ''
  character.setMood('idle')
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
  send(text)
})

input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    $<HTMLFormElement>('composer').requestSubmit()
  }
  if (e.key === 'Escape') setOpen(false)
})
// It watches you type.
input.addEventListener('input', () => {
  poke()
  if (!current) character.setMood(input.value ? 'listening' : 'idle')
})
input.addEventListener('blur', () => {
  if (!current && !input.value && character.mood() === 'listening') character.setMood('idle')
})

// "Ask Raven about this" from the right-click menu.
raven.assistant.onAsk(({ text, includePage }) => {
  setOpen(true)
  setIncludePage(includePage)
  send(text)
})

// AltGr+C brought it back.
raven.assistant.onSummoned(() => {
  character.setMood('happy')
  void hello(t.summoned)
  poke()
})

raven.ai.onEvent((event) => {
  if (!current || event.requestId !== current.id) return
  const c = current
  if (event.type === 'notice') {
    addLine('notice', event.text, c.el)
    return
  }
  if (event.type === 'action') {
    // Show browser actions above the reply that's being written.
    if (!c.text.trim()) c.el.textContent = '…'
    addLine('action', event.text === '👀 …' ? `👀 ${t.reading}` : event.text, c.el)
    character.setMood('working')
    return
  }
  if (event.type === 'delta') {
    if (!c.text.trim() && event.text.trim()) character.setMood('talking')
    c.text += event.text
    c.el.textContent = c.text.trim() || '…'
    character.speak()
    list.scrollTop = list.scrollHeight
    return
  }
  if (event.type === 'error') {
    c.el.remove()
    addLine('error', event.message)
    character.setMood('sad')
  } else {
    if (!c.text.trim()) c.el.remove()
    else if (event.usage) showUsage(c.el, event.usage)
    character.setMood(c.text.trim() ? 'happy' : 'idle')
    if (chat.hidden && c.text.trim()) say(t.done, 3000)
  }
  current = null
  sendBtn.textContent = t.send
  poke()
})

function applySettings(s: Settings): void {
  applyTheme(s)
  document.body.classList.toggle('left', s.assistant.corner === 'bottom-left')
  $('model').textContent = s.ai.model
}

raven.settings.onChange(applySettings)
void raven.settings.get().then(applySettings)

// Say hi a moment after the browser opens.
setTimeout(() => void hello(greeting()), 1200)
poke()
