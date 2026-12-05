// A small Markdown preview: headings, lists, checkboxes, quotes, code, bold, italic and
// [[links]]. It builds elements and sets text only, so a note can never inject HTML.

type Open = (name: string) => void

const make = (tag: string, text?: string, cls?: string): HTMLElement => {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  if (cls) node.className = cls
  return node
}

function inline(line: string, open: Open): Node[] {
  return line.split(/(\[\[[^\]\n]+\]\]|\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`)/).map((part) => {
    if (/^\[\[.+\]\]$/.test(part)) {
      const [target, label] = part.slice(2, -2).split('|')
      const b = make('button', label ?? target, 'wiki') as HTMLButtonElement
      b.type = 'button'
      b.addEventListener('click', () => open(target.split('#')[0].trim()))
      return b
    }
    if (/^\*\*.+\*\*$/.test(part)) return make('strong', part.slice(2, -2))
    if (/^\*.+\*$/.test(part)) return make('em', part.slice(1, -1))
    if (/^`.+`$/.test(part)) return make('code', part.slice(1, -1))
    return document.createTextNode(part)
  })
}

export function renderMarkdown(into: HTMLElement, source: string, open: Open): void {
  const out: HTMLElement[] = []
  let list: HTMLElement | undefined
  let code: string[] | undefined
  for (const line of source.split(/\r?\n/)) {
    if (line.startsWith('```')) {
      if (code) {
        out.push(make('pre', code.join('\n')))
        code = undefined
      } else code = []
      continue
    }
    if (code) {
      code.push(line)
      continue
    }
    const item = /^\s*(?:[-*]|\d+\.)\s+(?:\[([ xX])\]\s+)?(.*)$/.exec(line)
    if (item) {
      if (!list) out.push((list = make('ul')))
      const li = make('li')
      if (item[1] !== undefined) {
        const box = make('input') as HTMLInputElement
        box.type = 'checkbox'
        box.checked = item[1] !== ' '
        box.disabled = true
        li.append(box, ' ')
        li.className = 'task'
      }
      li.append(...inline(item[2], open))
      list.append(li)
      continue
    }
    list = undefined
    const heading = /^(#{1,4})\s+(.*)$/.exec(line)
    const quote = /^>\s?(.*)$/.exec(line)
    if (!line.trim()) continue
    const node = make(heading ? `h${heading[1].length}` : quote ? 'blockquote' : /^(-{3,}|\*{3,})$/.test(line) ? 'hr' : 'p')
    if (node.tagName !== 'HR') node.append(...inline(heading?.[2] ?? quote?.[1] ?? line, open))
    out.push(node)
  }
  if (code) out.push(make('pre', code.join('\n')))
  into.replaceChildren(...out)
}
