// The Notes panel: a list with search, an editor that saves by itself, and [[links]].
import type { NoteSummary } from '@shared/types'
import { t } from '../i18n'
import { $, el, raven } from './dom'

let notes: NoteSummary[] = []
/** The open note: its name, the file's time when read or saved, and whether it has unsaved text. */
let open: { name: string; since: number; dirty: boolean } | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let saving: Promise<void> = Promise.resolve()

const search = $<HTMLInputElement>('notes-search')
const title = $<HTMLInputElement>('note-title')
const text = $<HTMLTextAreaElement>('note-text')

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
    const copy = `${note.name} (${t('notes.copy')} ${Date.now() % 100000})`
    note.name = copy
    note.since = (await raven.notes.write(copy, body, 0)) ?? 0
    if (open === note) title.value = copy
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
  await renderNotes()
}

const chip = (name: string): HTMLButtonElement => {
  const b = el('button', 'note-link', name)
  b.type = 'button'
  b.addEventListener('click', () => void show(name))
  return b
}

/** The open note's links, and the notes that link to it. */
function drawLinks(): void {
  const current = notes.find((n) => n.name === open?.name)
  const back = notes.filter((n) => open && n.name !== open.name && n.links.some((l) => l.toLowerCase() === open!.name.toLowerCase()))
  const row = (label: string, names: string[]): HTMLElement => {
    const div = el('div', 'note-links')
    div.append(el('span', 'muted', label), ...names.map(chip))
    div.hidden = !names.length
    return div
  }
  $('note-linked').replaceChildren(row(t('notes.links'), current?.links ?? []), row(t('notes.backlinks'), back.map((n) => n.name)))
}

export async function renderNotes(): Promise<void> {
  notes = await raven.notes.list(search.value)
  $('notes-folder').textContent = await raven.notes.folder()
  const found = notes.filter((n) => n.found)
  $('notes-list').replaceChildren(
    ...(found.length
      ? found.map((n) => {
          const li = el('li')
          const b = el('button', n.name === open?.name ? 'active' : '', n.name)
          b.type = 'button'
          b.addEventListener('click', () => void show(n.name))
          li.append(b)
          return li
        })
      : [el('li', 'muted', search.value ? t('common.noMatches') : t('notes.empty'))])
  )
  if (open && !notes.some((n) => n.name === open!.name)) open = undefined
  $('note-editor').hidden = !open
  drawLinks()
}

text.addEventListener('input', () => {
  if (!open) return
  open.dirty = true
  clearTimeout(timer)
  timer = setTimeout(() => void save().then(renderNotes), 700)
})
text.addEventListener('blur', () => void save())
window.addEventListener('beforeunload', () => void save())

title.addEventListener('change', async () => {
  if (!open) return
  await save()
  const name = title.value.trim()
  if (name && name !== open.name && (await raven.notes.rename(open.name, name))) {
    // The file name may differ from what was typed (characters that aren't allowed).
    notes = await raven.notes.list('')
    open.name = notes.find((n) => n.name.toLowerCase() === name.toLowerCase())?.name ?? notes[0].name
    open.since = (await raven.notes.read(open.name)).modified
  }
  title.value = open.name
  await renderNotes()
})

search.addEventListener('input', () => void renderNotes())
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
  await renderNotes()
})
$('notes-choose').addEventListener('click', async () => {
  await save()
  await raven.notes.chooseFolder()
  open = undefined
  await renderNotes()
})
