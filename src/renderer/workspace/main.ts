// The workspace window: notes as cards or as a graph, and an editor with a preview.
import type { NoteSummary } from '@shared/types'
import type { WorkspaceApi } from '../../preload/workspace'
import { applyTheme } from '../applyTheme'
import { localize, t } from '../i18n'
import { createGraph } from './graph'
import { hue } from './hue'
import { renderMarkdown } from './markdown'

// This window gets the small notes API (src/preload/workspace.ts), not the browser's.
const raven = window.raven as unknown as WorkspaceApi
const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T

const el = (tag: string, cls = '', text?: string): HTMLElement => {
  const node = document.createElement(tag)
  node.className = cls
  if (text !== undefined) node.textContent = text
  return node
}
const button = (cls: string, text: string, onClick: () => void): HTMLButtonElement => {
  const b = el('button', cls, text) as HTMLButtonElement
  b.type = 'button'
  b.addEventListener('click', onClick)
  return b
}

localize()

type View = 'cards' | 'graph' | 'editor'
let view: View = 'cards'
let preview = false
let notes: NoteSummary[] = []
/** The open note: its name, the file's time when read or saved, and whether it has unsaved text. */
let open: { name: string; since: number; dirty: boolean } | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let saving: Promise<void> = Promise.resolve()

const search = $<HTMLInputElement>('notes-search')
const title = $<HTMLInputElement>('note-title')
const text = $<HTMLTextAreaElement>('note-text')
const graph = createGraph($<HTMLCanvasElement>('graph'), (name) => void show(name))

/** Writes the open note if it changed. Saves run one after another. */
function save(): Promise<void> {
  clearTimeout(timer)
  saving = saving.then(async () => {
    const note = open
    if (!note?.dirty) return
    note.dirty = false
    const body = text.value
    const since = await raven.notes.write(note.name, body, note.since)
    if (since !== null) {
      note.since = since
      return
    }
    // Changed outside Raven: keep both, ours as a copy.
    note.name = `${note.name} (${t('notes.copy')} ${Date.now() % 100000})`
    note.since = (await raven.notes.write(note.name, body, 0)) ?? 0
    if (open === note) title.value = note.name
    $('note-status').textContent = t('notes.conflict')
  })
  return saving
}

async function show(name: string): Promise<void> {
  await save()
  const note = await raven.notes.read(name)
  open = { name, since: note.modified, dirty: false }
  title.value = name
  text.value = note.text
  $('note-status').textContent = ''
  // A new note gets its file right away, so it appears in the list.
  if (!note.modified) {
    open.dirty = true
    await save()
  }
  preview = !!note.text.trim()
  view = 'editor'
  await refresh()
}

async function go(next: View): Promise<void> {
  await save()
  view = next
  if (next !== 'editor') open = undefined
  await refresh()
}

async function drawCards(found: NoteSummary[]): Promise<void> {
  const cards = await Promise.all(
    found.slice(0, 60).map(async (n) => {
      const body = (await raven.notes.read(n.name)).text.slice(0, 600)
      const card = button('card', '', () => void show(n.name))
      card.style.setProperty('--hue', String(hue(n.name)))
      const preview = el('div', 'card-body')
      renderMarkdown(preview, body, () => {})
      // The card itself is the button: no controls inside it.
      for (const link of preview.querySelectorAll('button')) link.replaceWith(el('span', 'wiki', link.textContent ?? ''))
      const foot = el('div', 'card-foot')
      foot.append(el('span', '', new Date(n.modified).toLocaleDateString(raven.i18n.lang)))
      if (n.links.length) foot.append(el('span', 'badge', `[[ ${n.links.length} ]]`))
      card.append(el('h2', '', n.name), preview, foot)
      return card
    })
  )
  $('cards').replaceChildren(...(cards.length ? cards : [el('p', 'empty', search.value ? t('common.noMatches') : t('notes.empty'))]))
}

function drawLinks(): void {
  const current = notes.find((n) => n.name === open?.name)
  const back = notes.filter((n) => open && n.name !== open.name && n.links.some((l) => l.toLowerCase() === open!.name.toLowerCase()))
  const row = (label: string, names: string[]): HTMLElement => {
    const div = el('div', 'links')
    div.append(el('span', 'muted', label), ...names.map((name) => button('wiki', name, () => void show(name))))
    div.hidden = !names.length
    return div
  }
  $('note-linked').replaceChildren(row(t('notes.links'), current?.links ?? []), row(t('notes.backlinks'), back.map((n) => n.name)))
}

function drawMode(): void {
  text.hidden = preview
  $('note-preview').hidden = !preview
  $('note-mode').textContent = t(preview ? 'workspace.edit' : 'workspace.preview')
  if (preview) renderMarkdown($('note-preview'), text.value, (name) => void show(name))
}

async function refresh(): Promise<void> {
  notes = await raven.notes.list(search.value)
  const found = notes.filter((n) => n.found)
  $('notes-folder').textContent = await raven.notes.folder()
  if (view === 'editor' && !notes.some((n) => n.name === open?.name)) view = 'cards'
  $('cards').hidden = view !== 'cards'
  $('graph').hidden = view !== 'graph'
  $('editor').hidden = view !== 'editor'
  $('view-cards').classList.toggle('active', view === 'cards')
  $('view-graph').classList.toggle('active', view === 'graph')
  $('notes-list').replaceChildren(
    ...found.map((n) => {
      const li = el('li')
      const b = button(n.name === open?.name ? 'active' : '', n.name, () => void show(n.name))
      b.style.setProperty('--hue', String(hue(n.name)))
      li.append(b)
      return li
    })
  )
  if (view === 'cards') await drawCards(found)
  if (view === 'graph') graph.show(found)
  if (view === 'editor') {
    drawMode()
    drawLinks()
  }
}

text.addEventListener('input', () => {
  if (!open) return
  open.dirty = true
  clearTimeout(timer)
  timer = setTimeout(
    () =>
      void save().then(async () => {
        notes = await raven.notes.list('')
        drawLinks()
      }),
    700
  )
})
text.addEventListener('blur', () => void save())
window.addEventListener('beforeunload', () => void save())

title.addEventListener('change', async () => {
  if (!open) return
  await save()
  const name = title.value.trim()
  if (name && name !== open.name && (await raven.notes.rename(open.name, name))) {
    // The file name may differ from what was typed (characters that aren't allowed).
    const all = await raven.notes.list('')
    open.name = all.find((n) => n.name.toLowerCase() === name.toLowerCase())?.name ?? all[0].name
    open.since = (await raven.notes.read(open.name)).modified
  }
  title.value = open.name
  await refresh()
})

search.addEventListener('input', () => void (view === 'editor' ? go('cards') : refresh()))
$('view-cards').addEventListener('click', () => void go('cards'))
$('view-graph').addEventListener('click', () => void go('graph'))
$('note-mode').addEventListener('click', async () => {
  await save()
  preview = !preview
  drawMode()
})
$('note-new').addEventListener('click', async () => {
  const all = (await raven.notes.list('')).map((n) => n.name.toLowerCase())
  const base = t('notes.untitled')
  let name = base
  for (let n = 2; all.includes(name.toLowerCase()); n++) name = `${base} ${n}`
  search.value = ''
  await show(name)
  title.select()
})
$('note-delete').addEventListener('click', async () => {
  if (!open || !confirm(t('notes.confirmDelete', { name: open.name }))) return
  clearTimeout(timer)
  await saving
  const name = open.name
  open = undefined
  await raven.notes.remove(name)
  await go('cards')
})
$('notes-choose').addEventListener('click', async () => {
  await save()
  await raven.notes.chooseFolder()
  await go('cards')
})
// Notes edited elsewhere (Obsidian...) show up when you come back.
window.addEventListener('focus', () => void (view === 'editor' ? undefined : refresh()))

raven.settings.onChange(applyTheme)
void raven.settings.get().then((s) => {
  applyTheme(s)
  document.title = t('workspace.title')
  return refresh()
})
