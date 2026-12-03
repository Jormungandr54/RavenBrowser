// The start page layout: a 3-column grid where each block can be moved, made wider or hidden.
// "Customize" turns on edit mode; drag a block to a cell, or click the block and then the cell.
// Until something is changed (Settings.home.blocks is empty) the page keeps its normal look.
import type { MessageKey } from '@shared/i18n'
import { HOME_BLOCKS, type HomeBlock, type HomeBlockId } from '@shared/types'
import { t } from '../i18n'
import { $, app, el, raven } from './dom'

const COLUMNS = 3
const DRAG_TYPE = 'text/x-raven-block'

const NAMES: Record<HomeBlockId, MessageKey> = {
  clock: 'start.blockClock',
  search: 'start.blockSearch',
  favorites: 'start.blockFavorites',
  tasks: 'start.tasks',
  notes: 'start.notes',
  recent: 'start.recent',
  ask: 'start.ask'
}

const block = (id: HomeBlockId, col: number, row: number, w: number): HomeBlock => ({ id, col, row, w, hidden: false })
/** The normal look, as grid positions. */
const DEFAULT_LAYOUT: HomeBlock[] = [
  block('clock', 0, 0, 3),
  block('search', 0, 1, 3),
  block('favorites', 0, 2, 3),
  block('tasks', 0, 3, 1),
  block('notes', 1, 3, 1),
  block('recent', 2, 3, 1),
  block('ask', 0, 4, 3)
]

let editing = false
let selected: HomeBlockId | undefined

/** The saved layout, with the default position for any block it doesn't mention. */
function current(): HomeBlock[] {
  const saved = app.settings?.home.blocks ?? []
  return HOME_BLOCKS.map((id) => ({ ...(saved.find((b) => b.id === id) ?? DEFAULT_LAYOUT.find((b) => b.id === id)!) }))
}

const overlaps = (a: HomeBlock, b: HomeBlock): boolean => a.row === b.row && a.col < b.col + b.w && b.col < a.col + a.w

/** Keeps `moved` where it was put, pushes the blocks it covers further down, and closes empty rows. */
function arrange(blocks: HomeBlock[], moved: HomeBlock): HomeBlock[] {
  moved.col = Math.min(moved.col, COLUMNS - moved.w)
  const placed = [moved]
  for (const b of blocks.filter((x) => x !== moved).sort((x, y) => x.row - y.row || x.col - y.col)) {
    while (placed.some((p) => overlaps(p, b))) b.row++
    placed.push(b)
  }
  const rows = [...new Set(blocks.map((b) => b.row))].sort((x, y) => x - y)
  for (const b of blocks) b.row = rows.indexOf(b.row)
  return blocks
}

function save(blocks: HomeBlock[]): void {
  // Applied at once, so the page doesn't wait for the main process to answer.
  if (app.settings) app.settings.home = { blocks }
  applyLayout()
  void raven.settings.update({ home: { blocks } })
}

function change(id: HomeBlockId, edit: (b: HomeBlock) => void): void {
  const blocks = current()
  const b = blocks.find((x) => x.id === id)!
  edit(b)
  selected = undefined
  save(arrange(blocks, b))
}

const moveTo = (id: HomeBlockId, col: number, row: number): void =>
  change(id, (b) => {
    b.col = col
    b.row = row
  })

const droppedBlock = (e: DragEvent): HomeBlockId | undefined => HOME_BLOCKS.find((id) => id === e.dataTransfer?.getData(DRAG_TYPE))

/** Lets a block be dropped (or, once one is selected, clicked) onto this element. */
function target(node: HTMLElement, col: number, row: number): void {
  node.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types.includes(DRAG_TYPE)) e.preventDefault()
  })
  node.addEventListener('drop', (e) => {
    const id = droppedBlock(e)
    if (!id) return
    e.preventDefault()
    moveTo(id, col, row)
  })
}

/** The cover over a block in edit mode: its name, width and show/hide buttons. It blocks the content under it. */
function cover(b: HomeBlock): HTMLElement {
  const node = el('div', `block-cover${selected === b.id ? ' selected' : ''}`)
  node.draggable = true
  node.addEventListener('dragstart', (e) => e.dataTransfer?.setData(DRAG_TYPE, b.id))
  node.addEventListener('click', () => {
    if (selected && selected !== b.id) return moveTo(selected, b.col, b.row)
    selected = selected === b.id ? undefined : b.id
    applyLayout()
  })
  target(node, b.col, b.row)
  const button = (label: string, onClick: () => void): HTMLButtonElement => {
    const btn = el('button', '', label)
    btn.type = 'button'
    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      onClick()
    })
    return btn
  }
  node.append(
    el('strong', '', t(NAMES[b.id])),
    button(t('start.layoutWidth', { n: b.w }), () => change(b.id, (x) => (x.w = (x.w % COLUMNS) + 1))),
    button(t(b.hidden ? 'passwords.show' : 'passwords.hide'), () => change(b.id, (x) => (x.hidden = !x.hidden)))
  )
  return node
}

/** Puts every block where the layout says, and draws the editing controls. */
export function applyLayout(): void {
  const start = document.querySelector<HTMLElement>('#newtab .start')!
  const custom = !!app.settings?.home.blocks.length
  start.classList.toggle('grid', custom || editing)
  start.classList.toggle('editing', editing)
  for (const old of start.querySelectorAll('.block-cover, .block-cell')) old.remove()
  const blocks = current()
  for (const b of blocks) {
    const node = start.querySelector<HTMLElement>(`[data-block="${b.id}"]`)!
    node.style.gridColumn = custom || editing ? `${b.col + 1} / span ${b.w}` : ''
    node.style.gridRow = custom || editing ? String(b.row + 1) : ''
    node.classList.toggle('block-hidden', b.hidden)
    if (editing) node.append(cover(b))
  }
  if (editing) {
    // Empty cells, plus one free row at the bottom, are the places to move a block to.
    const rows = Math.max(...blocks.map((b) => b.row)) + 2
    for (let row = 0; row < rows; row++)
      for (let col = 0; col < COLUMNS; col++) {
        if (blocks.some((b) => b.row === row && col >= b.col && col < b.col + b.w)) continue
        const cell = el('button', 'block-cell')
        cell.type = 'button'
        cell.setAttribute('aria-label', `${row + 1}, ${col + 1}`)
        cell.style.gridColumn = String(col + 1)
        cell.style.gridRow = String(row + 1)
        cell.addEventListener('click', () => selected && moveTo(selected, col, row))
        target(cell, col, row)
        start.append(cell)
      }
  }
  $('layout-edit').hidden = editing
  $('layout-bar').hidden = !editing
}

function setEditing(on: boolean): void {
  editing = on
  selected = undefined
  applyLayout()
}

$('layout-edit').addEventListener('click', () => setEditing(true))
$('layout-done').addEventListener('click', () => setEditing(false))
$('layout-reset').addEventListener('click', () => {
  selected = undefined
  save([])
})
