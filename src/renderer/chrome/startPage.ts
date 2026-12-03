// The start page shown in new tabs: clock, search, favorites, tasks, notes, recent pages, Ask Raven.
import { SEARCH_ENGINES, type Task } from '@shared/types'
import { locale as lang, t } from '../i18n'
import { icon } from '../icons'
import { $, app, el, hostname, openUrl, raven } from './dom'
import { applyLayout } from './layout'
import { openHub } from './panels'

function tick(): void {
  const now = new Date()
  $('clock').textContent = now.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })
  $('date').textContent = now.toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'long' })
}
tick()
setInterval(tick, 10_000)

/**
 * The start page background. Nothing is loaded for "none"; the picture is fetched only while
 * the start page is showing and dropped when it's hidden, so it doesn't sit in memory.
 */
let bgKey = ''
export async function applyBackground(): Promise<void> {
  const page = $('newtab')
  const bg = app.settings?.background
  const key = page.hidden || !bg ? 'none' : bg.kind === 'preset' ? `preset:${bg.preset}` : bg.kind
  if (key === bgKey) return
  bgKey = key
  page.classList.remove('has-bg')
  page.removeAttribute('data-bg')
  page.style.removeProperty('--bg-image')
  if (key === 'none') return
  if (key === 'image') {
    const url = await raven.background.get()
    if (!url || bgKey !== 'image') return
    page.style.setProperty('--bg-image', `url("${url}")`)
  } else page.dataset.bg = key.slice(7)
  page.classList.add('has-bg')
}

window.addEventListener('raven:background', () => {
  bgKey = ''
  void applyBackground()
})

export function renderStart(): void {
  void applyBackground()
  const engine = SEARCH_ENGINES.find((e) => e.id === app.settings?.searchEngine) ?? SEARCH_ENGINES[0]
  $<HTMLInputElement>('newtab-input').placeholder = t('start.searchWith', { engine: engine.name })
  renderFavorites()
  renderTasks()
  if (document.activeElement !== $('notes')) $<HTMLTextAreaElement>('notes').value = app.settings?.workspace.notes ?? ''
  void renderRecent()
  applyLayout()
}

$('newtab-search').addEventListener('submit', (e) => {
  e.preventDefault()
  const input = $<HTMLInputElement>('newtab-input')
  if (app.state.activeId !== null && input.value.trim()) void raven.tabs.navigate(app.state.activeId, input.value)
  input.value = ''
})

// ---------- favorites

function renderFavorites(): void {
  const tiles = (app.settings?.favorites ?? []).map((fav) => {
    const a = el('a', 'fav')
    a.href = fav.url
    a.title = fav.url
    a.addEventListener('click', (e) => {
      e.preventDefault()
      openUrl(fav.url, e)
    })
    a.addEventListener('auxclick', (e) => {
      if (e.button === 1) void raven.tabs.create(fav.url)
    })
    const tile = el('span', 'tile')
    const letter = (fav.title || hostname(fav.url)).trim().charAt(0).toUpperCase()
    if (fav.icon) {
      const img = el('img')
      img.src = fav.icon
      img.alt = ''
      img.addEventListener('error', () => tile.replaceChildren(letter))
      tile.append(img)
    } else tile.textContent = letter
    const remove = el('button', 'remove')
    remove.append(icon('close', 11))
    remove.title = t('common.remove')
    remove.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      void raven.favorites.remove(fav.url)
    })
    a.append(tile, el('span', 'name', fav.title || hostname(fav.url)), remove)
    return a
  })
  const add = el('button', 'fav')
  add.append(el('span', 'tile', '+'), el('span', 'name', t('start.addSite')))
  add.addEventListener('click', () => {
    $('fav-form').hidden = false
    $('fav-title').focus()
  })
  $('favorites').replaceChildren(...tiles, add)
}

$('fav-form').addEventListener('submit', (e) => {
  e.preventDefault()
  const title = $<HTMLInputElement>('fav-title')
  const url = $<HTMLInputElement>('fav-url')
  let href = url.value.trim()
  if (!/^https?:\/\//i.test(href)) href = `https://${href}`
  void raven.favorites.add({ title: title.value.trim(), url: href })
  title.value = ''
  url.value = ''
  $('fav-form').hidden = true
})
$('fav-cancel').addEventListener('click', () => {
  $('fav-form').hidden = true
})

// ---------- tasks

const saveTasks = (tasks: Task[]): void => {
  if (app.settings) void raven.settings.update({ workspace: { ...app.settings.workspace, tasks } })
}

function renderTasks(): void {
  const tasks = app.settings?.workspace.tasks ?? []
  const open = tasks.filter((t) => !t.done).length
  $('task-count').textContent = tasks.length ? `${open}/${tasks.length}` : ''
  $('tasks').replaceChildren(
    ...tasks.map((task) => {
      const li = el('li', task.done ? 'done' : '')
      const box = el('input')
      box.type = 'checkbox'
      box.checked = task.done
      box.addEventListener('change', () => saveTasks(tasks.map((t) => (t.id === task.id ? { ...t, done: box.checked } : t))))
      const del = el('button')
      del.append(icon('close', 13))
      del.title = t('common.delete')
      del.addEventListener('click', () => saveTasks(tasks.filter((t) => t.id !== task.id)))
      li.append(box, el('span', '', task.text), del)
      return li
    })
  )
}

$('task-form').addEventListener('submit', (e) => {
  e.preventDefault()
  const input = $<HTMLInputElement>('task-input')
  const text = input.value.trim()
  if (!text || !app.settings) return
  saveTasks([...app.settings.workspace.tasks, { id: crypto.randomUUID(), text, done: false }])
  input.value = ''
})

// ---------- notes (saved a moment after you stop typing)

let notesTimer: ReturnType<typeof setTimeout> | undefined
$('notes').addEventListener('input', () => {
  clearTimeout(notesTimer)
  notesTimer = setTimeout(() => {
    const s = app.settings
    if (s) void raven.settings.update({ workspace: { ...s.workspace, notes: $<HTMLTextAreaElement>('notes').value } })
  }, 600)
})

// ---------- recent pages

function ago(time: number): string {
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto', style: 'short' })
  const s = (time - Date.now()) / 1000
  if (s > -60) return rtf.format(Math.round(s), 'second')
  if (s > -3600) return rtf.format(Math.round(s / 60), 'minute')
  if (s > -86400) return rtf.format(Math.round(s / 3600), 'hour')
  return rtf.format(Math.round(s / 86400), 'day')
}

async function renderRecent(): Promise<void> {
  const entries = await raven.history.list(12)
  if (!app.settings?.privacy.history) {
    $('recent').replaceChildren(el('li', 'muted', t('start.historyOff')))
    return
  }
  if (!entries.length) {
    $('recent').replaceChildren(el('li', 'muted', t('history.empty')))
    return
  }
  $('recent').replaceChildren(
    ...entries.map((h) => {
      const li = el('li')
      const a = el('a')
      a.href = h.url
      a.title = h.url
      a.addEventListener('click', (e) => {
        e.preventDefault()
        openUrl(h.url, e)
      })
      let icon: HTMLElement = el('span', 'dot')
      if (h.favicon) {
        const img = el('img')
        img.src = h.favicon
        img.alt = ''
        img.addEventListener('error', () => img.replaceWith(el('span', 'dot')))
        icon = img
      }
      a.append(icon, el('span', 't', h.title || hostname(h.url)), el('span', 'when', ago(h.time)))
      li.append(a)
      return li
    })
  )
}

$('open-history').addEventListener('click', () => openHub('history'))
$('clear-history').addEventListener('click', async () => {
  await raven.history.clear()
  void renderRecent()
})

// ---------- Ask Raven

$('ask-form').addEventListener('submit', (e) => {
  e.preventDefault()
  const input = $<HTMLInputElement>('ask-input')
  const text = input.value.trim()
  if (!text) return
  void raven.assistant.askFromUi(text)
  input.value = ''
})
