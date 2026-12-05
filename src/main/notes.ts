// The workspace's notes: plain Markdown files in one folder, so Obsidian or any editor can
// open them too. Only .md files directly inside that folder are read or written, and the
// folder can only be changed with the system's folder dialog.
import { app, type BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { IPC, type NoteSummary } from '@shared/types'

const MAX_BYTES = 2 * 1024 * 1024

const configFile = (): string => join(app.getPath('userData'), 'workspace.json')

function folder(): string {
  try {
    const saved = JSON.parse(readFileSync(configFile(), 'utf-8')).notesFolder
    if (typeof saved === 'string' && existsSync(saved)) return saved
  } catch {
    /* not chosen yet */
  }
  return join(app.getPath('documents'), 'RavenNotes')
}

/** A note's name as a safe file name: no folders, no reserved characters. */
export function cleanName(name: unknown): string {
  return String(name ?? '')
    .replace(/[<>:"/\\|?*\x00-\x1f[\]#^]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, 120)
}

function pathOf(name: unknown): string {
  const clean = cleanName(name)
  if (!clean || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(clean)) throw new Error('Invalid note name')
  return join(folder(), `${clean}.md`)
}

const modified = (path: string): number => (existsSync(path) ? statSync(path).mtimeMs : 0)

/** Every note, newest first; with a query, only those containing it (name or text). */
function list(query: unknown): NoteSummary[] {
  const dir = folder()
  if (!existsSync(dir)) return []
  const q = String(query ?? '').trim().toLowerCase()
  const notes: NoteSummary[] = []
  for (const file of readdirSync(dir)) {
    if (!/\.md$/i.test(file)) continue
    try {
      const path = join(dir, file)
      const info = statSync(path)
      if (!info.isFile() || info.size > MAX_BYTES) continue
      const name = file.slice(0, -3)
      const text = readFileSync(path, 'utf-8')
      const links = [...new Set([...text.matchAll(/\[\[([^\]|#\n]+)/g)].map((m) => cleanName(m[1])).filter(Boolean))]
      const found = !q || name.toLowerCase().includes(q) || text.toLowerCase().includes(q)
      notes.push({ name, links, modified: info.mtimeMs, found })
    } catch {
      /* unreadable: leave it out */
    }
  }
  return notes.sort((a, b) => b.modified - a.modified)
}

function read(name: unknown): { text: string; modified: number } {
  const path = pathOf(name)
  return existsSync(path) ? { text: readFileSync(path, 'utf-8'), modified: modified(path) } : { text: '', modified: 0 }
}

/**
 * Saves a note. `since` is the file's time when it was read: if something else (Obsidian...)
 * changed it meanwhile, nothing is overwritten and null is returned.
 */
function write(name: unknown, text: unknown, since: unknown): number | null {
  const path = pathOf(name)
  const body = String(text ?? '')
  if (Buffer.byteLength(body) > MAX_BYTES) throw new Error('Note too large')
  if (modified(path) !== Number(since)) return null
  mkdirSync(folder(), { recursive: true })
  const tmp = `${path}.tmp`
  writeFileSync(tmp, body)
  renameSync(tmp, path)
  return modified(path)
}

/** Renames a note; false when another note already has that name. */
function rename(from: unknown, to: unknown): boolean {
  const source = pathOf(from)
  const target = pathOf(to)
  if (existsSync(target) && source.toLowerCase() !== target.toLowerCase()) return false
  if (existsSync(source)) renameSync(source, target)
  return true
}

/** Registers the notes calls; `handle` only lets Raven's own UI use them. */
export function registerNotesIpc(
  handle: <A extends unknown[], R>(channel: string, fn: (...args: A) => R) => void,
  window: () => BrowserWindow
): void {
  ipcMain.removeHandler(IPC.notesList)
  handle(IPC.notesList, (query: string) => list(query))
  handle(IPC.notesRead, (name: string) => read(name))
  handle(IPC.notesWrite, (name: string, text: string, since: number) => write(name, text, since))
  handle(IPC.notesRename, (from: string, to: string) => rename(from, to))
  // To the system's trash, so a mistake can be undone.
  handle(IPC.notesDelete, (name: string) => shell.trashItem(pathOf(name)))
  handle(IPC.notesFolder, () => folder())
  handle(IPC.notesChooseFolder, async () => {
    const pick = await dialog.showOpenDialog(window(), { properties: ['openDirectory', 'createDirectory'] })
    if (!pick.canceled && pick.filePaths[0]) writeFileSync(configFile(), JSON.stringify({ notesFolder: pick.filePaths[0] }))
    return folder()
  })
}
