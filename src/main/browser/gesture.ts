import type { WebContents } from 'electron'

/**
 * A page may only open popups, new tabs or other programs (mailto:, tel:) right
 * after the person clicked or pressed a key in it, the way browsers treat
 * "user activation". Without it a page could open windows or launch the mail app
 * on its own, with no one asking.
 */
const ACTIVATION_MS = 5000
const lastInput = new WeakMap<WebContents, number>()

export function trackUserInput(wc: WebContents): void {
  if (lastInput.has(wc)) return
  lastInput.set(wc, 0)
  wc.on('input-event', (_e, input) => {
    if (input.type === 'mouseDown' || input.type === 'rawKeyDown' || input.type === 'keyDown' || input.type === 'touchStart')
      lastInput.set(wc, Date.now())
  })
}

/** Whether the person has clicked or pressed a key in this page in the last few seconds. */
export function hasRecentInput(wc: WebContents): boolean {
  return Date.now() - (lastInput.get(wc) ?? 0) <= ACTIVATION_MS
}
