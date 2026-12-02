import { type BrowserWindow, WebContentsView } from 'electron'
import { type AssistantMode, IPC } from '@shared/types'
import { loadUiPage, preloadPath } from './paths'
import { settingsStore } from './settings/store'

const SIZES: Record<AssistantMode, { width: number; height: number }> = {
  collapsed: { width: 76, height: 76 },
  bubble: { width: 340, height: 110 },
  expanded: { width: 400, height: 620 }
}
const MARGIN = 12

/**
 * The assistant lives in its own transparent view floating over the page in
 * the bottom corner. The view is only as big as what it shows, because even
 * its transparent parts would block clicks on the page underneath.
 */
export class AssistantOverlay {
  readonly view: WebContentsView
  private mode: AssistantMode = 'collapsed'
  /** Hidden for this session only (e.g. it left because no API key was set). */
  private away = false
  /** Called after the assistant hides, to give the keyboard back to the page. */
  onHidden: () => void = () => {}
  /** Height of the browser's toolbar area; the overlay never covers it. */
  chromeHeight: () => number = () => 84

  constructor(private readonly win: BrowserWindow) {
    this.view = new WebContentsView({
      webPreferences: {
        preload: preloadPath('assistant'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: false
      }
    })
    // Like the main window: this page never navigates away or opens windows. Its
    // preload would otherwise be handed to whatever site it ended up on.
    const wc = this.view.webContents
    wc.on('will-navigate', (e) => e.preventDefault())
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    this.view.setBackgroundColor('#00000000')
    void loadUiPage(this.view.webContents, 'assistant')
    win.on('resize', () => this.layout())
    const unsubscribe = settingsStore().onChange(() => this.raise())
    win.on('closed', unsubscribe)
    this.raise()
  }

  private shown(): boolean {
    return settingsStore().get().assistant.visible && !this.away
  }

  setMode(mode: AssistantMode): void {
    this.mode = mode
    this.layout()
  }

  /** The character says goodbye and hides until Ctrl+Shift+A or the next start. */
  leave(): void {
    this.away = true
    this.raise()
    this.onHidden()
  }

  /** Ctrl+Shift+A: call the assistant (chat open, ready to type), or send it away. */
  toggle(): void {
    if (this.shown()) {
      this.away = true
      this.raise()
      this.onHidden()
      return
    }
    this.away = false
    const { assistant } = settingsStore().get()
    if (!assistant.visible) settingsStore().update({ assistant: { ...assistant, visible: true } })
    this.raise()
    this.view.webContents.send(IPC.assistantSummoned)
    this.view.webContents.focus()
  }

  /** Open the chat and send a question (from the right-click menu). */
  ask(text: string, includePage = false): void {
    if (!this.shown()) {
      this.away = false
      const { assistant } = settingsStore().get()
      if (!assistant.visible) settingsStore().update({ assistant: { ...assistant, visible: true } })
    }
    this.raise()
    this.setMode('expanded')
    this.view.webContents.send(IPC.assistantAsk, { text, includePage })
    this.view.webContents.focus()
  }

  /** Put the overlay above the page views (call after a tab is raised). */
  raise(): void {
    const visible = this.shown()
    if (visible) this.win.contentView.addChildView(this.view)
    this.view.setVisible(visible)
    this.layout()
  }

  private layout(): void {
    const [winW, winH] = this.win.getContentSize()
    const size = SIZES[this.mode]
    const width = Math.min(size.width, winW - 2 * MARGIN)
    const height = Math.min(size.height, winH - this.chromeHeight() - 2 * MARGIN)
    const left = settingsStore().get().assistant.corner === 'bottom-left'
    this.view.setBounds({
      x: left ? MARGIN : winW - width - MARGIN,
      y: winH - height - MARGIN,
      width,
      height
    })
  }
}
