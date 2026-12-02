import { app, BrowserWindow, dialog, type DownloadItem, type Session, shell } from 'electron'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import type { DownloadAction, DownloadInfo } from '@shared/types'
import { settingsStore } from '../settings/store'

const MAX_KEPT = 100

/**
 * File types that run code, or can ask to, when opened: programs, installers,
 * scripts, shortcuts, disk images, packages and Office files with macros.
 * Raven asks before opening one from the Downloads panel.
 */
const RISKY_EXTENSIONS = new Set([
  // Windows programs, installers and libraries
  'exe', 'msi', 'msp', 'com', 'scr', 'pif', 'dll', 'cpl', 'sys', 'appx', 'msix', 'appinstaller', 'application', 'gadget',
  // scripts and automation
  'bat', 'cmd', 'ps1', 'psm1', 'psd1', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'wsh', 'hta', 'reg', 'msc', 'scf', 'sct',
  'sh', 'bash', 'zsh', 'command', 'py', 'pyw', 'pl', 'rb', 'jar', 'jnlp',
  // shortcuts and links that start programs
  'lnk', 'url', 'inf', 'ink', 'library-ms', 'search-ms', 'website',
  // disk images and packages
  'iso', 'img', 'vhd', 'vhdx', 'dmg', 'pkg', 'mpkg', 'app', 'deb', 'rpm', 'appimage', 'run', 'apk',
  // help files and Office documents with macros
  'chm', 'hlp', 'docm', 'dotm', 'xlsm', 'xltm', 'xlam', 'pptm', 'potm', 'ppam', 'sldm', 'xll', 'wll'
])

/** True when the file name ends in a type that can run code. Only the last extension counts ("a.pdf.exe" is an .exe). */
function isRiskyFile(filename: string): boolean {
  // Windows ignores trailing dots and spaces ("setup.exe. " is still setup.exe).
  const name = (filename.split(/[\\/]/).pop() ?? '').replace(/[. ]+$/, '').toLowerCase()
  const dot = name.lastIndexOf('.')
  return dot >= 0 && RISKY_EXTENSIONS.has(name.slice(dot + 1))
}

/** The site a download came from, for the warning (blob:, data: and odd URLs have none). */
function sourceHost(url: string): string {
  try {
    return new URL(url).hostname || 'the web'
  } catch {
    return 'the web'
  }
}

/**
 * Downloads: where files go, their progress, and the list shown in Raven's
 * Downloads panel. The list is kept only on this computer (downloads.json).
 */
class Downloads {
  private list: DownloadInfo[] = []
  private items = new Map<string, DownloadItem>()
  private readonly file = join(app.getPath('userData'), 'downloads.json')
  private listeners = new Set<(list: DownloadInfo[]) => void>()
  private notifyTimer: ReturnType<typeof setTimeout> | undefined

  constructor() {
    try {
      if (existsSync(this.file)) {
        const saved = JSON.parse(readFileSync(this.file, 'utf-8')) as DownloadInfo[]
        // A download that was running when Raven closed can't be resumed.
        this.list = saved.map((d) => (d.state === 'progressing' || d.state === 'paused' ? { ...d, state: 'interrupted' } : d))
      }
    } catch {
      this.list = []
    }
  }

  attach(ses: Session): void {
    ses.on('will-download', (_e, item) => this.track(item))
  }

  all(): DownloadInfo[] {
    return this.list.map((d) => ({ ...d, risky: isRiskyFile(d.path || d.filename) }))
  }

  /** Opens a finished download with the system's default app, asking first if it can run code. */
  private async openFile(info: DownloadInfo): Promise<void> {
    if (isRiskyFile(info.path || info.filename)) {
      const options = {
        type: 'warning' as const,
        title: 'Open this file?',
        message: `“${info.filename}” can run programs on your computer.`,
        detail:
          `It came from ${sourceHost(info.url)}. Only open it if you trust that site and expected this file. ` +
          'Opening it could install software or give someone control of this computer.',
        buttons: ['Cancel', 'Open anyway'],
        defaultId: 0,
        cancelId: 0,
        noLink: true
      }
      const win = BrowserWindow.getFocusedWindow()
      const { response } = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options)
      if (response !== 1) return
    }
    await shell.openPath(info.path)
  }

  onChange(fn: (list: DownloadInfo[]) => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  act(id: string, action: DownloadAction): void {
    if (action === 'clear') {
      this.list = this.list.filter((d) => d.state === 'progressing' || d.state === 'paused')
      return this.changed(true)
    }
    const info = this.list.find((d) => d.id === id)
    if (!info) return
    const item = this.items.get(id)
    switch (action) {
      case 'open':
        if (info.state === 'completed') void this.openFile(info)
        break
      case 'show':
        if (existsSync(info.path)) shell.showItemInFolder(info.path)
        else void shell.openPath(app.getPath('downloads'))
        break
      case 'pause':
        item?.pause()
        break
      case 'resume':
        if (item?.canResume()) item.resume()
        break
      case 'cancel':
        item?.cancel()
        break
      case 'remove':
        if (info.state === 'progressing' || info.state === 'paused') item?.cancel()
        this.list = this.list.filter((d) => d.id !== id)
        this.changed(true)
        break
    }
  }

  private track(item: DownloadItem): void {
    const id = crypto.randomUUID()
    if (settingsStore().get().downloads.askWhereToSave) {
      item.setSaveDialogOptions({ title: 'Save file', defaultPath: join(app.getPath('downloads'), item.getFilename()) })
    } else {
      const busy = new Set(this.list.filter((d) => this.items.has(d.id)).map((d) => d.path))
      item.setSavePath(uniquePath(app.getPath('downloads'), item.getFilename(), busy))
    }
    const info: DownloadInfo = {
      id,
      filename: item.getFilename(),
      url: item.getURL(),
      path: item.getSavePath(),
      state: 'progressing',
      received: 0,
      total: item.getTotalBytes(),
      started: Date.now()
    }
    this.items.set(id, item)
    this.list.unshift(info)
    if (this.list.length > MAX_KEPT) this.list.length = MAX_KEPT

    const sync = (): void => {
      // The save dialog fills the path in later.
      info.path = item.getSavePath() || info.path
      if (info.path) info.filename = basename(info.path)
      info.received = item.getReceivedBytes()
      info.total = item.getTotalBytes()
    }
    item.on('updated', (_e, state) => {
      sync()
      info.state = state === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'progressing'
      this.changed()
    })
    item.once('done', (_e, state) => {
      sync()
      info.state = state === 'completed' ? 'completed' : state === 'cancelled' ? 'cancelled' : 'interrupted'
      this.items.delete(id)
      this.changed(true)
    })
    this.changed(true)
  }

  /** Progress updates come many times a second: tell the UI at most every 300 ms. */
  private changed(now = false): void {
    const flush = (): void => {
      this.notifyTimer = undefined
      for (const fn of this.listeners) fn(this.all())
      this.save()
    }
    if (now) {
      clearTimeout(this.notifyTimer)
      flush()
    } else this.notifyTimer ??= setTimeout(flush, 300)
  }

  private save(): void {
    try {
      const tmp = `${this.file}.tmp`
      writeFileSync(tmp, JSON.stringify(this.list))
      renameSync(tmp, this.file)
    } catch {
      /* not worth crashing over */
    }
  }
}

/** "report.pdf" -> "report (1).pdf" when the name is taken. */
function uniquePath(dir: string, filename: string, busy: Set<string>): string {
  const safe = basename(filename).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || 'download'
  const ext = extname(safe)
  const stem = safe.slice(0, safe.length - ext.length)
  let candidate = join(dir, safe)
  for (let n = 1; existsSync(candidate) || busy.has(candidate); n++) candidate = join(dir, `${stem} (${n})${ext}`)
  return candidate
}

let instance: Downloads | undefined
/** Must be called after `app` is ready. */
export function downloads(): Downloads {
  instance ??= new Downloads()
  return instance
}
