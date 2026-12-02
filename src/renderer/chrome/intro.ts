// The logo animation when Raven opens: the ring draws in, the raven fills it,
// the eye opens, the tagline appears, and everything fades into the browser
// (just a fade with "reduced motion" on). About 1.7 s; the first page keeps
// loading underneath. Click or press a key to skip it.
import logoSvg from '../logo.svg?raw'
import { t } from '../i18n'
import { $, raven } from './dom'

const intro = $('intro')
// Long enough to read the tagline.
const PLAY_MS = 1400
const FADE_MS = 350

// The page view sits on top of this document: keep it hidden until the intro is gone.
void raven.chrome.setPanelOpen(true)

function finish(): void {
  if (!intro.isConnected || intro.classList.contains('done')) return
  intro.classList.add('done')
  setTimeout(() => {
    intro.remove()
    void raven.chrome.setPanelOpen(false)
  }, FADE_MS)
}

/** Called once settings are known. */
// With "reduced motion" on, styles.css turns it into a simple fade of the whole logo.
export function playIntro(enabled: boolean): void {
  if (!enabled) {
    intro.remove()
    void raven.chrome.setPanelOpen(false)
    return
  }
  intro.innerHTML = logoSvg
  intro.append(Object.assign(document.createElement('p'), { className: 'tagline', textContent: t('intro.tagline') }))
  intro.classList.add('play')
  setTimeout(finish, PLAY_MS)
  intro.addEventListener('pointerdown', finish)
  window.addEventListener('keydown', finish, { once: true })
}
