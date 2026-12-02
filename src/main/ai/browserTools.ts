import type { WebContents, WebFrameMain } from 'electron'
import { getDomain } from 'tldts-experimental'
import type { ConfirmQuery } from '@shared/types'
import { toUrl, type TabManager } from '../browser/tabs'
import { oneLine, VISIBLE_TEXT_JS, WORLD, wrapUntrusted } from './untrusted'

/**
 * Tools the assistant can use to act in the browser: open pages, read them,
 * click, type, choose options, press keys, scroll. They always act on the
 * active tab, visibly, so the user sees everything the assistant does.
 *
 * Kept small on purpose: every tool definition is sent with each request
 * (cached after the first one), and page snapshots are capped.
 */

export interface ToolDef {
  name: string
  description: string
  input_schema: {
    type: 'object'
    properties: Record<string, unknown>
    required?: string[]
    additionalProperties?: boolean
  }
}

export interface ToolResult {
  content: string
  isError?: boolean
}

export interface Toolset {
  definitions: ToolDef[]
  /** One short line for the chat, as "kind|detail" (e.g. "open|wikipedia.org"); the chat shows the kind as an icon. */
  describe(name: string, input: Record<string, unknown>): string
  run(name: string, input: Record<string, unknown>): Promise<ToolResult>
  /**
   * Asks the user to approve a risky action (resolves true if they allow it).
   * Set for the duration of a chat request; with none set, risky actions are refused.
   */
  confirm?: (q: ConfirmQuery) => Promise<boolean>
  /**
   * Called when the user sends a message. `tainted` = page text the assistant
   * could be steered by was already sent with it (a read_page makes it true too).
   */
  beginTurn(tainted: boolean): void
}

const TEXT_LIMIT = 6000
const ELEMENT_LIMIT = 150
/** Embedded frames (forms, consent dialogs, widgets) read per read_page, and their text cap. */
const FRAME_LIMIT = 6
const FRAME_TEXT_LIMIT = 1500

const obj = (properties: Record<string, unknown>, required: string[] = []): ToolDef['input_schema'] => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false
})

const DEFINITIONS: ToolDef[] = [
  {
    name: 'open_url',
    description: 'Open a web address (or search words) in the browser and wait for it to load.',
    input_schema: obj(
      {
        url: { type: 'string', description: 'URL, domain, or search words' },
        new_tab: { type: 'boolean', description: 'Open in a new tab instead of the current one' }
      },
      ['url']
    )
  },
  {
    name: 'read_page',
    description:
      'Read the current page: its text plus a numbered list of interactive elements [ref], including those inside embedded frames. Call this before click/type, and again after the page changes; refs from older reads are invalid.',
    input_schema: obj({})
  },
  {
    name: 'click',
    description: 'Click an element by its ref from the latest read_page (buttons, links, checkboxes, radio options, tabs).',
    input_schema: obj({ ref: { type: 'integer' } }, ['ref'])
  },
  {
    name: 'type_text',
    description: 'Replace the content of a text field by ref with the given text. Set submit to press Enter afterwards.',
    input_schema: obj(
      { ref: { type: 'integer' }, text: { type: 'string' }, submit: { type: 'boolean' } },
      ['ref', 'text']
    )
  },
  {
    name: 'select_option',
    description: 'Choose an option in a <select> dropdown by ref, matching the option text or value.',
    input_schema: obj({ ref: { type: 'integer' }, option: { type: 'string' } }, ['ref', 'option'])
  },
  {
    name: 'press_key',
    description: 'Press a key in the page (Enter, Tab, Escape, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Backspace, PageDown, PageUp).',
    input_schema: obj(
      {
        key: {
          type: 'string',
          enum: ['Enter', 'Tab', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace', 'PageDown', 'PageUp']
        }
      },
      ['key']
    )
  },
  {
    name: 'scroll',
    description: 'Scroll the page up or down by about one screen.',
    input_schema: obj({ direction: { type: 'string', enum: ['up', 'down'] } }, ['direction'])
  },
  {
    name: 'go_back',
    description: 'Go back to the previous page.',
    input_schema: obj({})
  }
]

// ---------- input validation (inputs stream unvalidated, see claude.ts)

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)
const isStr = (v: unknown): v is string => typeof v === 'string'
const isOptBool = (v: unknown): boolean => v === undefined || typeof v === 'boolean'

function validate(name: string, i: Record<string, unknown>): string | null {
  switch (name) {
    case 'open_url':
      return isStr(i.url) && i.url.trim() && isOptBool(i.new_tab) ? null : 'needs url (string)'
    case 'read_page':
    case 'go_back':
      return null
    case 'click':
      return isInt(i.ref) ? null : 'needs ref (integer)'
    case 'type_text':
      return isInt(i.ref) && isStr(i.text) && isOptBool(i.submit) ? null : 'needs ref (integer) and text (string)'
    case 'select_option':
      return isInt(i.ref) && isStr(i.option) ? null : 'needs ref (integer) and option (string)'
    case 'press_key':
      return isStr(i.key) ? null : 'needs key (string)'
    case 'scroll':
      return i.direction === 'up' || i.direction === 'down' ? null : 'direction must be up or down'
    default:
      return `unknown tool ${name}`
  }
}

// ---------- scripts run inside the page, in an isolated world the page can't touch

/**
 * Numbers every visible interactive element (data-raven-ref) and returns a
 * compact snapshot. Refs start after `start`, so frames continue the numbering.
 */
const snapshot = (start: number, textLimit: number, elementLimit: number): string => `(() => {
  ${VISIBLE_TEXT_JS}
  const START = ${start}, TEXT_LIMIT = ${textLimit}, ELEMENT_LIMIT = ${elementLimit};
  for (const el of document.querySelectorAll('[data-raven-ref]')) el.removeAttribute('data-raven-ref');
  const clean = (s, n = 80) => (s || '').replace(/\\s+/g, ' ').trim().slice(0, n);
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0;
  };
  const label = (el) =>
    clean(el.getAttribute('aria-label')) ||
    clean(el.labels && el.labels[0] && el.labels[0].innerText) ||
    clean(el.getAttribute('placeholder')) ||
    clean(el.innerText) ||
    clean(el.getAttribute('title')) ||
    clean(el.getAttribute('alt')) ||
    clean(el.getAttribute('name'));
  const SELECTOR = 'a[href],button,input:not([type=hidden]),textarea,select,summary,[contenteditable=""],[contenteditable=true],' +
    '[role=button],[role=link],[role=checkbox],[role=radio],[role=tab],[role=menuitem],[role=option],[role=switch],[role=combobox],[role=textbox]';
  const lines = [];
  let n = 0, total = 0;
  for (const el of document.querySelectorAll(SELECTOR)) {
    if (!visible(el)) continue;
    // Password fields are never given a ref: the assistant can't type into or click them.
    if (el.tagName === 'INPUT' && (el.getAttribute('type') || '').toLowerCase() === 'password') {
      lines.push('(password field "' + label(el) + '": not available to you, ask the user to fill it in)');
      continue;
    }
    total++;
    if (n >= ELEMENT_LIMIT) continue;
    const ref = START + ++n;
    el.setAttribute('data-raven-ref', String(ref));
    const tag = el.tagName.toLowerCase();
    const role = el.getAttribute('role');
    let line;
    if (tag === 'input') {
      const type = (el.getAttribute('type') || 'text').toLowerCase();
      if (type === 'checkbox' || type === 'radio') line = type + ' "' + label(el) + '"' + (el.checked ? ' (checked)' : '') + (el.name ? ' group=' + el.name : '');
      else if (type === 'submit' || type === 'button') line = 'button "' + clean(el.value) + '"';
      else line = 'input type=' + type + ' "' + label(el) + '"' + (el.value && type !== 'password' ? ' value="' + clean(el.value, 60) + '"' : '');
    } else if (tag === 'textarea') line = 'textarea "' + label(el) + '"' + (el.value ? ' value="' + clean(el.value, 60) + '"' : '');
    else if (tag === 'select') {
      const opts = [...el.options].slice(0, 12).map((o) => clean(o.text, 30));
      line = 'select "' + label(el) + '" selected="' + clean(el.selectedOptions[0] && el.selectedOptions[0].text, 30) + '" options=[' + opts.join(' | ') + (el.options.length > 12 ? ' | …' : '') + ']';
    } else if (tag === 'a') line = 'link "' + label(el) + '"';
    else if (el.isContentEditable) line = 'editable "' + label(el) + '"';
    else line = (role || tag) + ' "' + label(el) + '"' + (el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-selected') === 'true' ? ' (selected)' : '');
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') line += ' (disabled)';
    lines.push('[' + ref + '] ' + line);
  }
  let text = visibleText(TEXT_LIMIT + 1).replace(/[ \\t]+/g, ' ').replace(/\\n\\s*\\n+/g, '\\n').trim();
  const cut = text.length > TEXT_LIMIT;
  if (cut) text = text.slice(0, TEXT_LIMIT);
  return { text, cut, lines, count: n, more: total - n, scroll: Math.round(scrollY), height: document.documentElement.scrollHeight, viewport: innerHeight };
})()`

interface Snapshot {
  text: string
  cut: boolean
  lines: string[]
  count: number
  more: number
  scroll: number
  height: number
  viewport: number
}

const findRef = (ref: number): string => `const el = document.querySelector('[data-raven-ref="${ref}"]');
  if (!el) return { error: 'No element [${ref}]. The page may have changed: call read_page again.' };`

const selectOption = (ref: number, option: string): string => `(() => {
  const el = document.querySelector('[data-raven-ref="${ref}"]');
  if (!el || el.tagName !== 'SELECT') return { error: 'Element [${ref}] is not a <select>. For custom dropdowns, click it and then click the option.' };
  const want = ${JSON.stringify(option.toLowerCase())};
  const opt = [...el.options].find((o) => o.text.trim().toLowerCase() === want || o.value.toLowerCase() === want)
    || [...el.options].find((o) => o.text.toLowerCase().includes(want));
  if (!opt) return { error: 'No option matching ' + JSON.stringify(want) };
  el.value = opt.value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return { chosen: opt.text.trim() };
})()`

/**
 * Inside an iframe, mouse and keyboard input can't be aimed from outside (the
 * frame's position on screen isn't known), so these act on the element itself.
 */
const frameClick = (ref: number): string => `(() => {
  ${findRef(ref)}
  el.scrollIntoView({ block: 'center', inline: 'center' });
  if (typeof el.focus === 'function') el.focus();
  const opts = { bubbles: true, cancelable: true, composed: true, view: window, button: 0 };
  el.dispatchEvent(new PointerEvent('pointerdown', opts));
  el.dispatchEvent(new MouseEvent('mousedown', opts));
  el.dispatchEvent(new PointerEvent('pointerup', opts));
  el.dispatchEvent(new MouseEvent('mouseup', opts));
  el.click();
  return { label: ((el.innerText || el.value || el.getAttribute('aria-label') || '') + '').trim().slice(0, 40) };
})()`

const frameType = (ref: number, text: string, submit: boolean): string => `(() => {
  ${findRef(ref)}
  const text = ${JSON.stringify(text)};
  el.scrollIntoView({ block: 'center' });
  el.focus();
  if (el.isContentEditable) document.execCommand('selectAll');
  else if (typeof el.select === 'function') el.select();
  const ok = text ? document.execCommand('insertText', false, text) : document.execCommand('delete');
  if (!el.isContentEditable && (!ok || el.value !== text)) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, text);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  el.dispatchEvent(new Event('change', { bubbles: true }));
  if (${submit}) {
    const key = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
    const go = el.dispatchEvent(new KeyboardEvent('keydown', key));
    el.dispatchEvent(new KeyboardEvent('keyup', key));
    if (go && el.form) el.form.requestSubmit();
  }
  return {};
})()`

const locate = (ref: number, prepare: string, mustBeOnTop = false): string => `(() => {
  const el = document.querySelector('[data-raven-ref="${ref}"]');
  if (!el) return { error: 'No element [${ref}]. The page may have changed: call read_page again.' };
  el.scrollIntoView({ block: 'center', inline: 'center' });
  ${prepare}
  const r = el.getBoundingClientRect();
  if (${mustBeOnTop}) {
    // A real click lands on whatever is on top at that point. If that is not this
    // element (an overlay, a swapped-in decoy), clicking would press something
    // the user was never asked about.
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!hit || !(hit === el || el.contains(hit)))
      return { error: 'Element [${ref}] is covered by something else or off screen, so it was not clicked. Scroll or read_page again.' };
  }
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, label: ((el.innerText || el.value || el.getAttribute('aria-label') || '') + '').trim().slice(0, 40) };
})()`

/**
 * Words on a button or link that suggest it can't be undone (buying, sending,
 * posting, deleting...). Page text is untrusted, so this is only a hint that
 * adds a question for the user; it never lets anything through on its own.
 */
const RISKY_WORDS =
  /\b(buy|purchase|pay|checkout|place order|order now|confirm|send|post|publish|delete|remove|submit|transfer|subscribe|sign up|donate|book|reserve|comprar|pagar|pago|pedido|confirmar|enviar|publicar|eliminar|borrar|suscribir|donar|reservar|transferir|finalitzar|esborrar|pagament)\b/i

/**
 * Looks at the element behind a ref, before acting on it, and says whether the
 * user must approve the action. mode: 'click', 'type' (typing only) or 'submit'
 * (typing then Enter). Search boxes (role=search / type=search) are not risky.
 */
const inspect = (ref: number, mode: 'click' | 'type' | 'submit'): string => `(() => {
  ${findRef(ref)}
  const type = (el.getAttribute('type') || '').toLowerCase();
  const text = ((el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('title') || '') + '').replace(/\\s+/g, ' ').trim().slice(0, 60);
  const form = el.form || (el.closest && el.closest('form'));
  const search = !!form && (form.getAttribute('role') === 'search' || !!form.querySelector('input[type=search]') || !!form.closest('[role=search]'));
  const field = el.tagName === 'TEXTAREA' || el.isContentEditable || (el.tagName === 'INPUT' && !/^(submit|button|image|checkbox|radio|reset)$/.test(type));
  const sensitive = field && /^(cc-|one-time-code|current-password|new-password)/.test(el.getAttribute('autocomplete') || '');
  const isSubmit = (el.tagName === 'BUTTON' && (type === '' || type === 'submit') && !!form) || (el.tagName === 'INPUT' && (type === 'submit' || type === 'image'));
  let kind = '';
  if (${JSON.stringify(mode)} !== 'click' && sensitive) kind = 'sensitive';
  else if (${JSON.stringify(mode)} === 'submit' && field) { if (form && !search) kind = 'submit'; }
  else if (${JSON.stringify(mode)} === 'click' && !field) {
    if (isSubmit && !search) kind = 'submit';
    else if (new RegExp(${JSON.stringify(RISKY_WORDS.source)}, 'i').test(text)) kind = 'click';
  }
  return { kind, text, site: location.hostname };
})()`

/** Same check for "press Enter": looks at whichever element has the focus. */
const inspectFocused = `(() => {
  const el = document.activeElement;
  if (!el || el === document.body) return { kind: '', text: '', site: location.hostname };
  const form = el.form || (el.closest && el.closest('form'));
  const search = !!form && (form.getAttribute('role') === 'search' || !!form.querySelector('input[type=search]') || !!form.closest('[role=search]'));
  const text = ((el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('title') || '') + '').replace(/\\s+/g, ' ').trim().slice(0, 60);
  return { kind: form && !search ? 'submit' : '', text, site: location.hostname };
})()`

interface Inspected {
  kind: '' | ConfirmQuery['kind']
  text: string
  site: string
  error?: string
}

interface Located {
  x: number
  y: number
  label: string
  error?: string
}

export function browserToolset(tabs: TabManager): Toolset {
  const page = (): WebContents => {
    const wc = tabs.active()?.webContents
    if (!wc || tabs.activeInfo()?.isNewTab) throw new Error('No web page is open. Use open_url first.')
    return wc
  }
  const run = <T>(wc: WebContents, code: string): Promise<T> =>
    wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]) as Promise<T>

  /** Refs from the latest read_page that live inside an iframe. */
  const frameRefs = new Map<number, WebFrameMain>()

  const frameFor = (ref: number): WebFrameMain | undefined => {
    const frame = frameRefs.get(ref)
    if (frame?.isDestroyed() || frame?.detached) throw new Error('That frame is gone. Call read_page again.')
    return frame
  }

  // Frames are reached through the page's main world (Electron can't target an
  // isolated world in a subframe). Their content is untrusted like any page text.
  const runInFrame = <T>(frame: WebFrameMain, code: string): Promise<T> =>
    withTimeout(frame.executeJavaScript(code, true) as Promise<T>, 3000)

  /** Snapshot of the visible frames inside the page, numbered after the page's own refs. */
  const readFrames = async (wc: WebContents, firstRef: number): Promise<string[]> => {
    const parts: string[] = []
    let next = firstRef
    for (const frame of wc.mainFrame.framesInSubtree) {
      if (parts.length >= FRAME_LIMIT || next >= ELEMENT_LIMIT) break
      if (!frame.parent || frame.isDestroyed() || frame.detached || !/^https?:/i.test(frame.url)) continue
      let f: Snapshot
      try {
        f = await runInFrame<Snapshot>(frame, snapshot(next, FRAME_TEXT_LIMIT, ELEMENT_LIMIT - next))
      } catch {
        continue
      }
      // Hidden frames (trackers, ad slots) have no visible text or elements.
      if (!f || (!f.count && !f.text)) continue
      for (let ref = next + 1; ref <= next + f.count; ref++) frameRefs.set(ref, frame)
      next += f.count
      parts.push(
        `FRAME ${host(frame.url)}${f.cut ? ` (text cut at ${FRAME_TEXT_LIMIT} chars)` : ''}:\n${f.text || '(no text)'}\n` +
          `ELEMENTS:\n${f.lines.join('\n') || '(none)'}`
      )
    }
    return parts
  }

  // The title and address come from the website: keep them on one line and unable to close a fence.
  const summary = (wc: WebContents): string => `Now on "${oneLine(wc.getTitle(), 120)}" (${oneLine(wc.getURL())})`

  const settle = async (wc: WebContents): Promise<void> => {
    await sleep(400)
    if (wc.isLoading()) await waitForLoad(wc, 10_000)
    await sleep(200)
  }

  const clickAt = (wc: WebContents, x: number, y: number): void => {
    const z = wc.getZoomFactor()
    const pos = { x: Math.round(x * z), y: Math.round(y * z) }
    wc.sendInputEvent({ type: 'mouseMove', ...pos })
    wc.sendInputEvent({ type: 'mouseDown', ...pos, button: 'left', clickCount: 1 })
    wc.sendInputEvent({ type: 'mouseUp', ...pos, button: 'left', clickCount: 1 })
  }

  const pressKey = (wc: WebContents, key: string): void => {
    wc.sendInputEvent({ type: 'keyDown', keyCode: key })
    if (key === 'Enter') wc.sendInputEvent({ type: 'char', keyCode: '\r' })
    wc.sendInputEvent({ type: 'keyUp', keyCode: key })
  }

  const host = (url: string): string => {
    try {
      return new URL(toUrl(url)).hostname.replace(/^www\./, '') || url
    } catch {
      return url
    }
  }

  /** Whether the assistant has read page content this turn, which could carry hidden instructions. */
  let tainted = false

  const siteOf = (url: string): string => {
    try {
      const hostname = new URL(url).hostname
      return getDomain(hostname) ?? hostname
    } catch {
      return ''
    }
  }

  /** Asks the user; returns an error result for the assistant when they say no, or null when allowed. */
  const approve = async (q: ConfirmQuery): Promise<ToolResult | null> => {
    const allowed = toolset.confirm ? await toolset.confirm(q) : false
    return allowed
      ? null
      : {
          content:
            'The user did not approve this action. Do not try it again or look for a way around it: tell the user what you wanted to do and ask how to proceed.',
          isError: true
        }
  }

  /** Checks the element behind `ref` and asks the user first if the action looks risky. */
  const gate = async (wc: WebContents, ref: number, mode: 'click' | 'type' | 'submit'): Promise<ToolResult | null> =>
    (await gateSeen(wc, ref, mode)).denied

  /** Like gate, but also returns what was inspected so the caller can check it didn't change. */
  const gateSeen = async (
    wc: WebContents,
    ref: number,
    mode: 'click' | 'type' | 'submit'
  ): Promise<{ denied: ToolResult | null; seen?: Inspected }> => {
    const frame = frameFor(ref)
    const code = inspect(ref, mode)
    const r = frame ? await runInFrame<Inspected>(frame, code) : await run<Inspected>(wc, code)
    if (r.error) return { denied: { content: r.error, isError: true } }
    if (!r.kind) return { denied: null, seen: r }
    const denied = await approve({ kind: r.kind, detail: String(r.text).slice(0, 60), site: String(r.site).slice(0, 100) })
    return { denied, seen: r }
  }

  const toolset: Toolset = {
    definitions: DEFINITIONS,

    beginTurn(isTainted) {
      tainted = isTainted
    },

    describe(name, i) {
      switch (name) {
        case 'open_url':
          return `open|${/^\S+\.\S+$/.test(String(i.url)) ? host(String(i.url)) : `“${String(i.url)}”`}`
        case 'read_page':
          return 'read|'
        case 'click':
          return `click|[${i.ref}]`
        case 'type_text':
          return `type|“${String(i.text).slice(0, 40)}”`
        case 'select_option':
          return `choose|${String(i.option).slice(0, 40)}`
        case 'press_key':
          return `key|${String(i.key)}`
        case 'scroll':
          return i.direction === 'up' ? 'scrollUp|' : 'scrollDown|'
        case 'go_back':
          return 'back|'
        default:
          return `|${name}`
      }
    },

    async run(name, input) {
      const invalid = validate(name, input)
      if (invalid) return { content: `Invalid input for ${name}: ${invalid}`, isError: true }
      try {
        switch (name) {
          case 'open_url': {
            // The assistant may only open web pages: toUrl() also passes file:, data: and
            // about: through, which a prompt-injected page could abuse to read local files.
            const target = toUrl(String(input.url))
            if (!/^https?:\/\//i.test(target))
              return { content: 'Only http(s) web addresses (or search words) can be opened.', isError: true }
            // After reading a page, going to a different site needs the user's OK: a page
            // could otherwise steer the assistant to another site where the user is signed in.
            const here = tabs.activeInfo()
            if (tainted && here && !here.isNewTab && /^https?:/i.test(here.url) && siteOf(here.url) !== siteOf(target)) {
              const denied = await approve({ kind: 'navigate', detail: host(target), site: host(here.url) })
              if (denied) return denied
            }
            const current = tabs.activeTabId()
            let id: number
            if (input.new_tab || current === null) id = tabs.create(target)
            else {
              id = current
              tabs.navigate(id, target)
            }
            const wc = tabs.get(id)!.webContents
            await sleep(300)
            await waitForLoad(wc, 15_000)
            return { content: summary(wc) }
          }
          case 'read_page': {
            const wc = page()
            tainted = true
            frameRefs.clear()
            const s = await run<Snapshot>(wc, snapshot(0, TEXT_LIMIT, ELEMENT_LIMIT))
            const parts = [
              `${summary(wc)}. Scrolled ${s.scroll}px of ${s.height}px (screen ${s.viewport}px).`,
              `TEXT${s.cut ? ` (first ${TEXT_LIMIT} chars)` : ''}:\n${s.text || '(none)'}`,
              `ELEMENTS:\n${s.lines.join('\n') || '(none)'}${s.more > 0 ? `\n…and ${s.more} more (scroll and read again)` : ''}`
            ]
            parts.push(...(await readFrames(wc, s.count)))
            return { content: wrapUntrusted(parts.join('\n\n')) }
          }
          case 'click': {
            const wc = page()
            const { denied: declinedClick, seen } = await gateSeen(wc, Number(input.ref), 'click')
            if (declinedClick) return declinedClick
            const frame = frameFor(Number(input.ref))
            if (frame) {
              const r = await runInFrame<{ label?: string; error?: string }>(frame, frameClick(Number(input.ref)))
              if (r.error) return { content: r.error, isError: true }
              await settle(wc)
              return { content: `Clicked [${input.ref}] "${oneLine(String(r.label ?? ''), 40)}" (in a frame). ${summary(wc)}` }
            }
            const at = await run<Located>(wc, locate(Number(input.ref), '', true))
            if (at.error) return { content: at.error, isError: true }
            await sleep(150)
            // The page may have changed the element while the user was being asked: look again
            // and refuse if it is no longer what was shown and approved.
            const now = await run<Inspected>(wc, inspect(Number(input.ref), 'click'))
            if (now.error || now.kind !== seen?.kind || now.text !== seen?.text)
              return { content: 'The element changed before it was clicked, so nothing was done. Call read_page again.', isError: true }
            clickAt(wc, at.x, at.y)
            await settle(wc)
            return { content: `Clicked [${input.ref}] "${oneLine(String(at.label ?? ''), 40)}". ${summary(wc)}` }
          }
          case 'type_text': {
            const wc = page()
            const declinedType = await gate(wc, Number(input.ref), input.submit ? 'submit' : 'type')
            if (declinedType) return declinedType
            const frame = frameFor(Number(input.ref))
            if (frame) {
              const r = await runInFrame<{ error?: string }>(frame, frameType(Number(input.ref), String(input.text), !!input.submit))
              if (r.error) return { content: r.error, isError: true }
              if (input.submit) await settle(wc)
              return { content: `Typed into [${input.ref}] (in a frame).${input.submit ? ` Pressed Enter. ${summary(wc)}` : ''}` }
            }
            const at = await run<Located>(
              wc,
              locate(
                Number(input.ref),
                `el.focus();
                 if (typeof el.select === 'function') el.select();
                 else if (el.isContentEditable) { const r = document.createRange(); r.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }`
              )
            )
            if (at.error) return { content: at.error, isError: true }
            const text = String(input.text)
            // insertText goes through the real input pipeline, so frameworks (React, Vue…) see it.
            if (text) wc.insertText(text)
            else pressKey(wc, 'Backspace')
            if (input.submit) {
              await sleep(100)
              pressKey(wc, 'Enter')
              await settle(wc)
            }
            return { content: `Typed into [${input.ref}].${input.submit ? ` Pressed Enter. ${summary(wc)}` : ''}` }
          }
          case 'select_option': {
            const wc = page()
            const code = selectOption(Number(input.ref), String(input.option))
            const frame = frameFor(Number(input.ref))
            const result = frame
              ? await runInFrame<{ error?: string; chosen?: string }>(frame, code)
              : await run<{ error?: string; chosen?: string }>(wc, code)
            if (result.error) return { content: result.error, isError: true }
            return { content: `Selected "${oneLine(String(result.chosen ?? ''), 60)}" in [${input.ref}].` }
          }
          case 'press_key': {
            const wc = page()
            if (input.key === 'Enter') {
              const r = await run<Inspected>(wc, inspectFocused)
              if (r.kind) {
                const declinedKey = await approve({ kind: r.kind, detail: String(r.text).slice(0, 60), site: String(r.site).slice(0, 100) })
                if (declinedKey) return declinedKey
              }
            }
            pressKey(wc, String(input.key))
            await settle(wc)
            return { content: `Pressed ${input.key}. ${summary(wc)}` }
          }
          case 'scroll': {
            const wc = page()
            const y = await run<number>(
              wc,
              `(window.scrollBy(0, ${input.direction === 'up' ? -1 : 1} * innerHeight * 0.85), Math.round(scrollY))`
            )
            return { content: `Scrolled ${input.direction}; now at ${y}px. Call read_page to see it.` }
          }
          case 'go_back': {
            const wc = page()
            if (!wc.navigationHistory.canGoBack()) return { content: 'There is no previous page.', isError: true }
            wc.navigationHistory.goBack()
            await settle(wc)
            return { content: summary(wc) }
          }
        }
        return { content: `Unknown tool ${name}`, isError: true }
      } catch (err) {
        return { content: err instanceof Error ? err.message : String(err), isError: true }
      }
    }
  }
  return toolset
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([promise, sleep(ms).then(() => Promise.reject(new Error('The frame did not answer.')))])
}

function waitForLoad(wc: WebContents, timeout: number): Promise<void> {
  if (!wc.isLoading()) return Promise.resolve()
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer)
      wc.removeListener('did-stop-loading', done)
      resolve()
    }
    const timer = setTimeout(done, timeout)
    wc.once('did-stop-loading', done)
  })
}
