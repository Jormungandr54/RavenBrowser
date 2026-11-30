import type { WebContents } from 'electron'
import { toUrl, type TabManager } from '../browser/tabs'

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
  /** One short line for the chat, e.g. "Opening wikipedia.org". */
  describe(name: string, input: Record<string, unknown>): string
  run(name: string, input: Record<string, unknown>): Promise<ToolResult>
}

const TEXT_LIMIT = 6000
const ELEMENT_LIMIT = 150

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
      'Read the current page: its text plus a numbered list of interactive elements [ref]. Call this before click/type, and again after the page changes; refs from older reads are invalid.',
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

const WORLD = 1987

/** Numbers every visible interactive element (data-raven-ref) and returns a compact snapshot. */
const SNAPSHOT = `(() => {
  const TEXT_LIMIT = ${TEXT_LIMIT}, ELEMENT_LIMIT = ${ELEMENT_LIMIT};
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
    total++;
    if (n >= ELEMENT_LIMIT) continue;
    const ref = ++n;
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
  let text = (document.body ? document.body.innerText : '').replace(/[ \\t]+/g, ' ').replace(/\\n\\s*\\n+/g, '\\n').trim();
  const cut = text.length > TEXT_LIMIT;
  if (cut) text = text.slice(0, TEXT_LIMIT);
  return { text, cut, lines, more: total - n, scroll: Math.round(scrollY), height: document.documentElement.scrollHeight, viewport: innerHeight };
})()`

const locate = (ref: number, prepare: string): string => `(() => {
  const el = document.querySelector('[data-raven-ref="${ref}"]');
  if (!el) return { error: 'No element [${ref}]. The page may have changed: call read_page again.' };
  el.scrollIntoView({ block: 'center', inline: 'center' });
  ${prepare}
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, label: ((el.innerText || el.value || el.getAttribute('aria-label') || '') + '').trim().slice(0, 40) };
})()`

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

  const summary = (wc: WebContents): string => `Now on "${wc.getTitle()}" (${wc.getURL().slice(0, 200)})`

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

  return {
    definitions: DEFINITIONS,

    describe(name, i) {
      switch (name) {
        case 'open_url':
          return `🔗 ${/^\S+\.\S+$/.test(String(i.url)) ? host(String(i.url)) : `“${String(i.url)}”`}`
        case 'read_page':
          return '👀 …'
        case 'click':
          return `👆 [${i.ref}]`
        case 'type_text':
          return `⌨️ “${String(i.text).slice(0, 40)}”`
        case 'select_option':
          return `☑️ ${String(i.option).slice(0, 40)}`
        case 'press_key':
          return `⌨️ ${String(i.key)}`
        case 'scroll':
          return i.direction === 'up' ? '⬆️' : '⬇️'
        case 'go_back':
          return '⬅️'
        default:
          return name
      }
    },

    async run(name, input) {
      const invalid = validate(name, input)
      if (invalid) return { content: `Invalid input for ${name}: ${invalid}`, isError: true }
      try {
        switch (name) {
          case 'open_url': {
            const current = tabs.activeTabId()
            let id: number
            if (input.new_tab || current === null) id = tabs.create(toUrl(String(input.url)))
            else {
              id = current
              tabs.navigate(id, String(input.url))
            }
            const wc = tabs.get(id)!.webContents
            await sleep(300)
            await waitForLoad(wc, 15_000)
            return { content: summary(wc) }
          }
          case 'read_page': {
            const wc = page()
            const s = await run<{
              text: string
              cut: boolean
              lines: string[]
              more: number
              scroll: number
              height: number
              viewport: number
            }>(wc, SNAPSHOT)
            const parts = [
              `${summary(wc)}. Scrolled ${s.scroll}px of ${s.height}px (screen ${s.viewport}px).`,
              `TEXT${s.cut ? ` (first ${TEXT_LIMIT} chars)` : ''}:\n${s.text || '(none)'}`,
              `ELEMENTS:\n${s.lines.join('\n') || '(none)'}${s.more > 0 ? `\n…and ${s.more} more (scroll and read again)` : ''}`
            ]
            return { content: parts.join('\n\n') }
          }
          case 'click': {
            const wc = page()
            const at = await run<Located>(wc, locate(Number(input.ref), ''))
            if (at.error) return { content: at.error, isError: true }
            await sleep(150)
            clickAt(wc, at.x, at.y)
            await settle(wc)
            return { content: `Clicked [${input.ref}] "${at.label}". ${summary(wc)}` }
          }
          case 'type_text': {
            const wc = page()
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
            const want = JSON.stringify(String(input.option).toLowerCase())
            const result = await run<{ error?: string; chosen?: string }>(
              wc,
              `(() => {
                const el = document.querySelector('[data-raven-ref="${Number(input.ref)}"]');
                if (!el || el.tagName !== 'SELECT') return { error: 'Element [${Number(input.ref)}] is not a <select>. For custom dropdowns, click it and then click the option.' };
                const want = ${want};
                const opt = [...el.options].find((o) => o.text.trim().toLowerCase() === want || o.value.toLowerCase() === want)
                  || [...el.options].find((o) => o.text.toLowerCase().includes(want));
                if (!opt) return { error: 'No option matching ' + want };
                el.value = opt.value;
                el.dispatchEvent(new Event('input', { bubbles: true }));
                el.dispatchEvent(new Event('change', { bubbles: true }));
                return { chosen: opt.text.trim() };
              })()`
            )
            if (result.error) return { content: result.error, isError: true }
            return { content: `Selected "${result.chosen}" in [${input.ref}].` }
          }
          case 'press_key': {
            const wc = page()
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
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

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
