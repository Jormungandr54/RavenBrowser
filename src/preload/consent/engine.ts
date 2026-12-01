import { BANNER_WORDS, CMP_RULES, REJECT_WORDS } from './rules'

interface Options {
  /** Running inside an iframe (some consent platforms draw their banner in one). */
  inFrame: boolean
  /** Called once with the consent platform's name (from CMP_RULES), or 'other' for the generic matcher. */
  onRejected: (platform: string) => void
}

/** Stop watching the page after this long; banners appear early. */
const WATCH_MS = 15_000

/**
 * Watches the page for a cookie banner and clicks its reject button.
 * It never clicks "accept": if no reject option is found it does nothing.
 */
export function startConsentRejecter({ inFrame, onRejected }: Options): void {
  let done = false
  let scheduled = false

  const attempt = (): void => {
    scheduled = false
    if (done || !document.body) return
    const platform = tryKnownPlatforms() ?? (tryGeneric(inFrame) ? 'other' : null)
    if (platform) {
      done = true
      observer.disconnect()
      onRejected(platform)
    }
  }

  const schedule = (): void => {
    if (scheduled || done) return
    scheduled = true
    // Batch DOM mutations; banners usually render in several steps.
    setTimeout(attempt, 250)
  }

  const observer = new MutationObserver(schedule)
  const start = (): void => {
    observer.observe(document.documentElement, { childList: true, subtree: true })
    schedule()
    setTimeout(() => observer.disconnect(), WATCH_MS)
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true })
  else start()
}

/** The name of the platform whose banner was rejected, or null. */
function tryKnownPlatforms(): string | null {
  for (const rule of CMP_RULES) {
    if (!rule.steps.length || !document.querySelector(rule.detect)) continue
    for (const selector of rule.steps) {
      const el = document.querySelector<HTMLElement>(selector)
      if (!el || !isVisible(el)) return null
      el.click()
    }
    return rule.name
  }
  return null
}

/** For banners not from a known platform: find a visible dialog about cookies with a reject button. */
function tryGeneric(inFrame: boolean): boolean {
  const candidates: HTMLElement[] = [...document.querySelectorAll<HTMLElement>(
    [
      '[role="dialog"]',
      '[role="alertdialog"]',
      '[aria-modal="true"]',
      '[id*="cookie" i]',
      '[class*="cookie" i]',
      '[id*="consent" i]',
      '[class*="consent" i]',
      '[id*="gdpr" i]',
      '[class*="gdpr" i]'
    ].join(',')
  )]
  // A banner drawn in its own iframe: the whole frame is the dialog. Only small
  // frames qualify, so an embedded article or app is never treated as a banner.
  if (inFrame && document.body && (document.body.innerText || '').length < 3000) candidates.push(document.body)
  for (const container of candidates) {
    if (!isVisible(container)) continue
    const text = (container.innerText || '').toLowerCase()
    if (text.length > 6000 || !BANNER_WORDS.some((w) => text.includes(w))) continue
    const button = findRejectButton(container)
    if (button) {
      button.click()
      return true
    }
  }
  return false
}

function findRejectButton(root: HTMLElement): HTMLElement | undefined {
  const buttons = root.querySelectorAll<HTMLElement>('button, [role="button"], a, input[type="button"], input[type="submit"]')
  let best: { el: HTMLElement; score: number } | undefined
  for (const el of buttons) {
    if (!isVisible(el)) continue
    const label = normalize(el instanceof HTMLInputElement ? el.value : el.innerText || el.getAttribute('aria-label') || '')
    if (!label || label.length > 60) continue
    // Prefer exact matches and the longer phrases ("reject all" beats "reject").
    for (const word of REJECT_WORDS) {
      const score = label === word ? 1000 + word.length : label.includes(word) ? word.length : 0
      if (score && (!best || score > best.score)) best = { el, score }
    }
  }
  return best?.el
}

function normalize(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ').trim()
}

function isVisible(el: HTMLElement): boolean {
  if (!el.isConnected) return false
  const style = getComputedStyle(el)
  if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false
  const rect = el.getBoundingClientRect()
  return rect.width > 0 && rect.height > 0
}
