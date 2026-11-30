import type { ChatMessage, Settings } from '@shared/types'
import { applyTheme } from '../applyTheme'
import { createCharacter } from './character'

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T
const { raven } = window

const character = createCharacter($('stage'))
const chat = $('chat')
const list = $<HTMLOListElement>('messages')
const input = $<HTMLTextAreaElement>('input')
const sendBtn = $<HTMLButtonElement>('send')

let history: ChatMessage[] = []
let current: { id: string; el: HTMLLIElement; text: string } | null = null

function addBubble(role: 'user' | 'assistant' | 'error', text: string): HTMLLIElement {
  const li = document.createElement('li')
  li.className = role
  li.textContent = text
  list.append(li)
  list.scrollTop = list.scrollHeight
  return li
}

function setBusy(busy: boolean): void {
  sendBtn.textContent = busy ? 'Stop' : 'Send'
  character.setMood(busy ? 'thinking' : 'idle')
}

$('character').addEventListener('click', () => {
  const open = chat.hidden
  chat.hidden = !open
  void raven.assistant.setExpanded(open)
  if (open) setTimeout(() => input.focus(), 50)
})

$('clear').addEventListener('click', () => {
  if (current) void raven.ai.cancel(current.id)
  history = []
  list.replaceChildren()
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
  history.push({ role: 'user', content: text })
  addBubble('user', text)

  const id = crypto.randomUUID()
  current = { id, el: addBubble('assistant', '…'), text: '' }
  setBusy(true)
  void raven.ai.chat(id, history)
})

input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    $<HTMLFormElement>('composer').requestSubmit()
  }
})

raven.ai.onEvent((event) => {
  if (!current || event.requestId !== current.id) return
  if (event.type === 'delta') {
    current.text += event.text
    current.el.textContent = current.text
    list.scrollTop = list.scrollHeight
    return
  }
  if (event.type === 'error') {
    current.el.remove()
    history.pop() // drop the unanswered question so the user can retry
    addBubble('error', event.message)
  } else if (current.text) {
    history.push({ role: 'assistant', content: current.text })
  } else {
    current.el.remove()
    history.pop()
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
