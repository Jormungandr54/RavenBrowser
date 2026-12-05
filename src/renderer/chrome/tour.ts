// The first-run tour: a few steps that highlight the real buttons and say what they do.
// Shown once on a fresh install (Settings.tutorialDone, set to false only then); finishing
// or skipping it marks it done and removes it. "Show the tour again" in Settings replays it.
import { en, LANGUAGES, languageInfo } from '@shared/i18n'
import ca from '@shared/i18n/locales/ca'
import { lang, systemLang, t } from '../i18n'
import { icon } from '../icons'
import { $, app, el, raven, sessionSet } from './dom'
import { closeHub, openHub, showSettingsGroup } from './panels'

interface Step {
  key: string
  /** Element to highlight; none = a card in the middle (or in the assistant's corner). */
  target?: () => HTMLElement | null
  /** Runs before the step is shown (open Settings, close it...). */
  before?: () => void
  /** For steps about something outside this page: where to put the card. */
  corner?: boolean
}

/** The element, or nothing when it isn't on screen (the card then goes in the middle). */
const visible = (node: HTMLElement | null): HTMLElement | null => (node?.getClientRects().length ? node : null)

const STEPS: Step[] = [
  { key: 'welcome', before: () => closeHub() },
  { key: 'address', target: () => $('address') },
  { key: 'tabs', target: () => $('tabs') },
  { key: 'shield', target: () => $('shield') },
  { key: 'star', target: () => $('star') },
  { key: 'remember', target: () => $('remember') },
  // Only highlighted when the start page is the one showing.
  { key: 'start', before: () => closeHub(), target: () => visible($('layout-edit').parentElement) },
  { key: 'workspace', target: () => visible($('open-notes')) },
  { key: 'settings', target: () => $('settings-btn'), before: () => closeHub() },
  {
    key: 'language',
    before: () => {
      openHub('settings')
      showSettingsGroup('appearance')
    },
    target: () => $('s-language').closest('label')
  },
  { key: 'settingsMenu', before: () => openHub('settings'), target: () => document.querySelector<HTMLElement>('.hub-sub') },
  { key: 'menu', target: () => $('menu'), before: () => closeHub() },
  // The assistant lives in its own overlay view, so the card just sits in its corner.
  { key: 'assistant', corner: true },
  { key: 'done' }
]

let index = 0
let root: HTMLElement | undefined
let spot: HTMLElement
let card: HTMLElement

export function startTour(): void {
  if (root) return
  index = 0
  // The page view sits on top of this document: hide it while the tour is open.
  void raven.chrome.setPanelOpen(true)
  root = el('div', 'tour')
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-modal', 'true')
  spot = el('div', 'tour-spot')
  card = el('div', 'tour-card')
  root.append(spot, card)
  document.body.append(root)
  window.addEventListener('resize', place)
  window.addEventListener('keydown', onKey, true)
  show()
}

/** Ends the tour (finished or skipped): it's marked done and removed, so it won't come back. */
function finish(): void {
  if (!root) return
  root.remove()
  root = undefined
  window.removeEventListener('resize', place)
  window.removeEventListener('keydown', onKey, true)
  closeHub()
  void raven.chrome.setPanelOpen(false)
  if (app.settings && !app.settings.tutorialDone) void raven.settings.update({ tutorialDone: true })
}

function go(delta: number): void {
  const next = index + delta
  if (next < 0) return
  if (next >= STEPS.length) return finish()
  index = next
  show()
}

function onKey(e: KeyboardEvent): void {
  const forward = document.documentElement.dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight'
  const backward = forward === 'ArrowRight' ? 'ArrowLeft' : 'ArrowRight'
  if (e.key === 'Escape') finish()
  else if (e.key === forward || e.key === 'Enter') go(1)
  else if (e.key === backward) go(-1)
  else return
  e.preventDefault()
  e.stopPropagation()
}

function show(): void {
  const step = STEPS[index]
  step.before?.()
  const last = index === STEPS.length - 1
  const button = (cls: string, label: string, onClick: () => void): HTMLButtonElement => {
    const b = el('button', cls, label)
    b.type = 'button'
    b.addEventListener('click', onClick)
    return b
  }
  const nav = el('div', 'tour-nav')
  nav.append(el('span', 'tour-count', t('tour.step', { n: index + 1, total: STEPS.length })))
  if (!last) nav.append(button('link tour-skip', t('tour.skip'), finish))
  if (index > 0) nav.append(button('', t('tour.back'), () => go(-1)))
  const next = button('primary', last ? t('tour.done') : t('tour.next'), () => go(1))
  nav.append(next)
  const title = el('h3', '', t(`tour.${step.key}Title`))
  title.id = 'tour-title'
  root!.setAttribute('aria-labelledby', 'tour-title')
  let body: Node[] = [title, el('p', '', t(`tour.${step.key}Text`))]
  // The first card speaks English and Catalan side by side until a language is chosen,
  // so the language picker under it can be understood either way.
  const bilingual = step.key === 'welcome' && (lang === 'en' || lang === 'ca')
  card.classList.toggle('wide', bilingual)
  if (bilingual) {
    const column = (title: string, text: string, code: string): HTMLElement => {
      const col = el('div', 'tour-col')
      col.lang = code
      col.append(el('h3', '', title), el('p', '', text))
      return col
    }
    const cols = el('div', 'tour-bi')
    cols.append(column(en['tour.welcomeTitle'], en['tour.welcomeText'], 'en'), column(ca['tour.welcomeTitle'] ?? '', ca['tour.welcomeText'] ?? '', 'ca'))
    cols.querySelector('h3')!.id = 'tour-title'
    body = [cols]
  }
  if (step.key === 'welcome') body.push(languagePicker())
  card.replaceChildren(...body, nav)
  // Opening Settings changes the layout: measure once it's drawn.
  requestAnimationFrame(() => {
    place()
    next.focus()
  })
}

/**
 * The first card lets people choose Raven's language before reading anything else,
 * listing each language in its own name. Picking one reloads Raven's pages (ipc.ts);
 * 'raven.tour' makes the tour start again, now in that language.
 */
function languagePicker(): HTMLElement {
  const label = el('label', 'tour-language')
  const select = el('select')
  select.setAttribute('aria-label', t('settings.language'))
  select.append(
    new Option(t('settings.languageAuto', { name: languageInfo(systemLang).name }), 'auto'),
    ...LANGUAGES.map((l) => new Option(l.name, l.code))
  )
  select.value = app.settings?.language ?? 'auto'
  select.addEventListener('change', () => {
    sessionSet('raven.tour', '1')
    void raven.settings.update({ language: select.value })
  })
  label.append(icon('globe', 16), select)
  return label
}

/** Moves the highlight onto the step's element and the card next to it, inside the window. */
function place(): void {
  if (!root) return
  const step = STEPS[index]
  const target = step.target?.()
  const margin = 12
  const vw = window.innerWidth
  const vh = window.innerHeight
  const cw = card.offsetWidth
  const ch = card.offsetHeight
  root.classList.toggle('dim', !target)
  if (!target) {
    spot.hidden = true
    const corner = step.corner && app.settings?.assistant.corner === 'bottom-left' ? 'left' : step.corner ? 'right' : ''
    const left = corner === 'left' ? margin * 2 : corner === 'right' ? vw - cw - margin * 2 : (vw - cw) / 2
    const top = corner ? vh - ch - 110 : (vh - ch) / 2
    Object.assign(card.style, { left: `${left}px`, top: `${Math.max(margin, top)}px` })
    return
  }
  target.scrollIntoView({ block: 'nearest' })
  const r = target.getBoundingClientRect()
  const pad = 6
  spot.hidden = false
  Object.assign(spot.style, {
    left: `${r.left - pad}px`,
    top: `${r.top - pad}px`,
    width: `${r.width + pad * 2}px`,
    height: `${r.height + pad * 2}px`
  })
  // Below the element if it fits, otherwise above; centered on it but kept on screen.
  const below = r.bottom + pad + margin
  const top = below + ch < vh ? below : Math.max(margin, r.top - pad - margin - ch)
  const left = Math.min(Math.max(margin, r.left + r.width / 2 - cw / 2), vw - cw - margin)
  Object.assign(card.style, { left: `${left}px`, top: `${top}px` })
}
