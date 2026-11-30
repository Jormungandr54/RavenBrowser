import { type BrowserWindow, WebContentsView } from 'electron'
import { IPC } from '@shared/types'
import { loadUiPage, preloadPath } from './paths'
import { settingsStore } from './settings/store'

const COLLAPSED = { width: 120, height: 120 }
const EXPANDED = { width: 380, height: 560 }
const MARGIN = 12

/**
 * The assistant lives in its own transparent view floating over the page in
 * the bottom corner. Today it shows a placeholder character; the 3D model
 * (e.g. three.js) will render inside src/renderer/assistant.
 */
export class AssistantOverlay {
  readonly view: WebContentsView
  private expanded = false

  constructor(private readonly win: BrowserWindow) {
    this.view = new WebContentsView({
      webPreferences: {
        preload: preloadPath('ui'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false
      }
    })
    this.view.setBackgroundColor('#00000000')
    void loadUiPage(this.view.webContents, 'assistant')
    win.on('resize', () => this.layout())
    const unsubscribe = settingsStore().onChange(() => this.raise())
    win.on('closed', unsubscribe)
    this.raise()
  }

  setExpanded(expanded: boolean): void {
    this.expanded = expanded
    this.layout()
  }

  /** Open the chat and send a question (from the right-click menu). */
  ask(text: string, includePage = false): void {
    if (!settingsStore().get().assistant.visible) settingsStore().update({ assistant: { ...settingsStore().get().assistant, visible: true } })
    this.raise()
    this.setExpanded(true)
    this.view.webContents.send(IPC.assistantAsk, { text, includePage })
    this.view.webContents.focus()
  }

  /** Put the overlay above the page views (call after a tab is raised). */
  raise(): void {
    const { visible } = settingsStore().get().assistant
    if (visible) this.win.contentView.addChildView(this.view)
    this.view.setVisible(visible)
    this.layout()
  }

  private layout(): void {
    const [winW, winH] = this.win.getContentSize()
    const size = this.expanded ? EXPANDED : COLLAPSED
    const left = settingsStore().get().assistant.corner === 'bottom-left'
    this.view.setBounds({
      x: left ? MARGIN : winW - size.width - MARGIN,
      y: winH - size.height - MARGIN,
      width: size.width,
      height: size.height
    })
  }
}
