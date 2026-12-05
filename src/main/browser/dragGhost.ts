// The card that follows the cursor while a tab is dragged out of its strip. It's a window of
// its own because Raven's UI can't draw over web pages or outside its window.
import { BrowserWindow, nativeTheme, screen } from 'electron'

const WIDTH = 220
const HEIGHT = 40

let ghost: BrowserWindow | undefined
let timer: ReturnType<typeof setInterval> | undefined

const escapeHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function follow(): void {
  if (!ghost || ghost.isDestroyed()) return
  const { x, y } = screen.getCursorScreenPoint()
  // Below and beside the pointer, so it never sits under it.
  ghost.setBounds({ x: x + 12, y: y + 12, width: WIDTH, height: HEIGHT })
}

export function showDragGhost(title: string, accent: string): void {
  hideDragGhost()
  const dark = nativeTheme.shouldUseDarkColors
  ghost = new BrowserWindow({
    width: WIDTH,
    height: HEIGHT,
    show: false,
    frame: false,
    resizable: false,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: true,
    webPreferences: { sandbox: true, javascript: false }
  })
  ghost.setIgnoreMouseEvents(true)
  const color = /^#[0-9a-f]{3,8}$/i.test(accent) ? accent : '#7c5cff'
  const html = `<!doctype html><meta charset="utf-8"><body style="margin:0;height:100vh;box-sizing:border-box;display:flex;align-items:center;
padding:0 12px;border:2px solid ${color};font:13px system-ui,sans-serif;background:${dark ? '#211f2a' : '#fff'};color:${dark ? '#ecebf3' : '#1c1a24'}">
<span dir="auto" style="overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${escapeHtml(title)}</span>`
  void ghost.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch(() => {})
  follow()
  ghost.showInactive()
  timer = setInterval(follow, 16)
}

export function hideDragGhost(): void {
  clearInterval(timer)
  if (ghost && !ghost.isDestroyed()) ghost.destroy()
  ghost = undefined
}
