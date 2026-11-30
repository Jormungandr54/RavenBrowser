import type { Settings, TokenUsage } from '@shared/types'
import { applyTheme } from '../applyTheme'
import { createCharacter } from './character'

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T
const { raven } = window

const character = createCharacter($('stage'))
const chat = $('chat')
const list = $<HTMLOListElement>('messages')
const input = $<HTMLTextAreaElement>('input')
const sendBtn = $<HTMLButtonElement>('send')
const pageToggle = $<HTMLButtonElement>('page-toggle')

let current: { id: string; el: HTMLLIElement; text: string } | null = null
let total = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }

function addBubble(role: 'user' | 'assistant' | 'error' | 'notice', text: string): HTMLLIElement {
  const li = document.createElement('li')
  li.className = role
  li.textContent = text
  list.append(li)
  list.scrollTop = list.scrollHeight
  return li
}

const fmt = (n: number): string => n.toLocaleString()

/** Input tokens priced like full ones: cache reads cost ~10%, cache writes ~125%. */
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
  const all = total.input + total.output + total.cacheRead + total.cacheWrite
  $('total').textContent = `${fmt(all)} tokens`
}

function setBusy(busy: boolean): void {
  sendBtn.textContent = busy ? 'Stop' : 'Send'
}

function setOpen(open: boolean): void {
  chat.hidden = !open
  void raven.assistant.setExpanded(open)
  if (open) setTimeout(() => input.focus(), 50)
}

function setIncludePage(on: boolean): void {
  pageToggle.setAttribute('aria-pressed', String(on))
}

function send(text: string): void {
  if (current) return
  const includePage = pageToggle.getAttribute('aria-pressed') === 'true'
  addBubble('user', includePage ? `📄 ${text}` : text)
  setIncludePage(false) // page text is opt-in per message

  const id = crypto.randomUUID()
  current = { id, el: addBubble('assistant', '…'), text: '' }
  setBusy(true)
  character.setMood('thinking')
  void raven.ai.chat(id, text, { includePage })
}

$('character').addEventListener('click', () => setOpen(chat.hidden))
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
})
// The character watches you type.
input.addEventListener('input', () => {
  if (!current) character.setMood(input.value ? 'listening' : 'idle')
})
input.addEventListener('blur', () => {
  if (!current && !input.value) character.setMood('idle')
})

// "Ask Raven about this" from the right-click menu.
raven.assistant.onAsk(({ text, includePage }) => {
  if (chat.hidden) setOpen(true)
  setIncludePage(includePage)
  send(text)
})

raven.ai.onEvent((event) => {
  if (!current || event.requestId !== current.id) return
  if (event.type === 'notice') {
    list.insertBefore(Object.assign(document.createElement('li'), { className: 'notice', textContent: event.text }), current.el)
    return
  }
  if (event.type === 'delta') {
    if (!current.text) character.setMood('talking')
    current.text += event.text
    current.el.textContent = current.text
    character.speak()
    list.scrollTop = list.scrollHeight
    return
  }
  if (event.type === 'error') {
    current.el.remove()
    addBubble('error', event.message)
    character.setMood('sad')
  } else {
    if (!current.text) current.el.remove()
    else if (event.usage) showUsage(current.el, event.usage)
    character.setMood(current.text ? 'happy' : 'idle')
  }
  current = null
  setBusy(false)
})

function applySettings(s: Settings): void {
  applyTheme(s)
  document.body.classList.toggle('left', s.assistant.corner === 'bottom-left')
  $('model').textContent = s.ai.model
}

raven.settings.onChange(applySettings)
void raven.settings.get().then(applySettings)
