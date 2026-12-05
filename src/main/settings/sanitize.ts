import { LANGUAGE_CODES } from '@shared/i18n'
import { BACKGROUND_PRESETS, HOME_BLOCKS, SEARCH_ENGINES } from '@shared/types'

/**
 * Settings come from the UI (and from a file on disk that anything running as the
 * user can edit). Before they are merged in, every value is checked against what
 * that setting can legitimately hold: unknown keys (including `__proto__`),
 * wrong types, out-of-range numbers and non-web addresses are dropped, so a
 * bad value can never reach code that trusts it (a homepage of `javascript:`,
 * a favorite that is not a web page, a huge string...).
 */

const BAD = Symbol('invalid')
type Clean = (v: unknown) => unknown

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype

const bool: Clean = (v) => (typeof v === 'boolean' ? v : BAD)
const text =
  (max = 2000): Clean =>
  (v) =>
    typeof v === 'string' && v.length <= max ? v : BAD
const oneOf =
  (...options: string[]): Clean =>
  (v) =>
    typeof v === 'string' && options.includes(v) ? v : BAD
const int =
  (min: number, max: number): Clean =>
  (v) =>
    typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : BAD
const webUrl: Clean = (v) => (typeof v === 'string' && v.length <= 2000 && /^https?:\/\//i.test(v) ? v : BAD)
const optional =
  (c: Clean): Clean =>
  (v) =>
    v === undefined ? undefined : c(v)
/** Keeps the valid items and drops the rest, so one bad entry doesn't discard the whole list. */
const list =
  (item: Clean, max = 5000): Clean =>
  (v) => {
    if (!Array.isArray(v)) return BAD
    return v
      .slice(0, max)
      .map(item)
      .filter((x) => x !== BAD)
  }
const shape =
  (fields: Record<string, Clean>): Clean =>
  (v) => {
    if (!isPlain(v)) return BAD
    const out: Record<string, unknown> = {}
    for (const [k, c] of Object.entries(fields)) {
      const r = c(v[k])
      if (r === BAD) return BAD
      if (r !== undefined) out[k] = r
    }
    return out
  }

const RULES: Record<string, Clean> = {
  language: oneOf('auto', ...LANGUAGE_CODES),
  // A version number like "1.2.0" (or empty before the first run).
  lastSeenVersion: (v) => (typeof v === 'string' && /^(\d{1,5}(\.\d{1,5}){0,3})?$/.test(v) ? v : BAD),
  theme: oneOf('system', 'light', 'dark'),
  'background.kind': oneOf('none', 'preset', 'image'),
  'background.preset': oneOf(...BACKGROUND_PRESETS),
  accentColor: (v) => (typeof v === 'string' && /^[#a-z0-9(),.%\s-]{1,40}$/i.test(v) ? v : BAD),
  'home.blocks': list(shape({ id: oneOf(...HOME_BLOCKS), col: int(0, 2), row: int(0, 20), w: int(1, 3), hidden: bool }), HOME_BLOCKS.length),
  sites: list(shape({ url: webUrl, title: text(300), topics: list(text(60), 12) }), 200),
  homepage: (v) => (v === '' ? '' : webUrl(v)),
  searchEngine: oneOf(...SEARCH_ENGINES.map((e) => e.id)),
  favorites: list(shape({ title: text(300), url: webUrl, icon: optional(text(200_000)) }), 500),
  'cookieRejection.allowlist': list(text(300)),
  'privacy.blockerAllowlist': list(text(300)),
  'passwords.neverSave': list(text(600)),
  'performance.sleepAfterMinutes': int(1, 10_080),
  'workspace.tasks': list(shape({ id: text(100), text: text(2000), done: bool }), 1000),
  'workspace.notes': text(500_000),
  'ai.provider': text(50),
  'ai.model': text(100),
  'ai.customInstructions': text(10_000),
  'ai.replyLength': oneOf('short', 'normal', 'long'),
  'ai.memory': int(0, 1000),
  'assistant.corner': oneOf('bottom-right', 'bottom-left'),
  startup: oneOf('newtab', 'restore')
}

/**
 * What a setting without its own entry in RULES may hold, judged by its default:
 * a boolean, a short text or a plain number. Lists and anything else need an entry.
 */
function defaultRule(model: unknown): Clean | undefined {
  if (typeof model === 'boolean') return bool
  if (typeof model === 'string') return text()
  if (typeof model === 'number') return int(-1_000_000, 1_000_000)
  return undefined
}

/**
 * Returns only the part of `patch` that is valid for `base` (the shape of the
 * defaults). `version` can't be set from outside.
 */
export function sanitizeSettings(base: Record<string, unknown>, patch: unknown, path = ''): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (!isPlain(patch)) return out
  for (const key of Object.keys(base)) {
    if (!path && key === 'version') continue
    if (!Object.prototype.hasOwnProperty.call(patch, key)) continue
    const full = path ? `${path}.${key}` : key
    const value = patch[key]
    const model = base[key]
    if (isPlain(model)) {
      const inner = sanitizeSettings(model, value, full)
      if (Object.keys(inner).length) out[key] = inner
      continue
    }
    const rule = RULES[full] ?? defaultRule(model)
    if (!rule) {
      // A list of something this file knows nothing about: say so, or the setting would never save.
      console.warn(`Setting "${full}" has no rule in sanitize.ts, so it is ignored. Add one to RULES.`)
      continue
    }
    const cleaned = rule(value)
    if (cleaned !== BAD && cleaned !== undefined) out[key] = cleaned
  }
  return out
}
