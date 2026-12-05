// Remembered sites: you save a site with a few topics, and the start page suggests it when
// a search matches one of them. Everything stays in the settings file on this computer.
import type { RememberedSite } from '@shared/types'
import { t } from '../i18n'
import { icon } from '../icons'
import { $, activeTab, app, el, hostname, openUrl, raven } from './dom'

const saved = (): RememberedSite[] => app.settings?.sites ?? []
const store = (sites: RememberedSite[]): void => void raven.settings.update({ sites })

/** Lowercase without accents, split into words. */
const words = (s: string): string[] =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 2)

/** Sites with a topic that shares a word start with the query ("screw" matches "screws"). */
function matching(query: string): RememberedSite[] {
  const asked = words(query)
  return saved()
    .filter((site) => site.topics.flatMap(words).some((topic) => asked.some((w) => topic.startsWith(w) || w.startsWith(topic))))
    .slice(0, 4)
}

// ---------- the box that asks for topics (toolbar button)

const box = $<HTMLFormElement>('site-box')
const topics = $<HTMLInputElement>('site-topics')

$('remember').addEventListener('click', () => {
  const tab = activeTab()
  if (!tab || !/^https?:/i.test(tab.url)) return
  box.hidden = !box.hidden
  if (box.hidden) return
  topics.value = saved().find((s) => hostname(s.url) === hostname(tab.url))?.topics.join(', ') ?? ''
  topics.focus()
})
box.addEventListener('submit', (e) => {
  e.preventDefault()
  const tab = activeTab()
  box.hidden = true
  if (!tab || !/^https?:/i.test(tab.url)) return
  const list = topics.value.split(',').map((s) => s.trim().slice(0, 60)).filter(Boolean).slice(0, 12)
  const others = saved().filter((s) => hostname(s.url) !== hostname(tab.url))
  // No topics = forget the site. The address kept is the site's front page.
  store(list.length ? [...others, { url: new URL(tab.url).origin + '/', title: hostname(tab.url), topics: list }] : others)
})
box.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') box.hidden = true
})

// ---------- suggestions under the start page's search box

$<HTMLInputElement>('newtab-input').addEventListener('input', (e) => {
  const found = matching((e.target as HTMLInputElement).value)
  $('site-suggestions').replaceChildren(
    ...found.map((site) => {
      const b = el('button', 'note-link', site.title)
      b.type = 'button'
      b.title = site.topics.join(', ')
      b.addEventListener('click', (event) => openUrl(site.url, event))
      return b
    })
  )
})

// ---------- the list in Settings

export function renderSites(): void {
  $('site-list').replaceChildren(
    ...(saved().length
      ? saved().map((site) => {
          const li = el('li')
          const text = el('div', 'grow')
          text.append(el('div', 'title', site.title), el('div', 'sub', site.topics.join(', ')))
          const remove = el('button', 'icon')
          remove.type = 'button'
          remove.title = t('common.remove')
          remove.append(icon('close', 14))
          remove.addEventListener('click', () => store(saved().filter((s) => s.url !== site.url)))
          li.append(text, remove)
          return li
        })
      : [el('li', 'muted', t('sites.none'))])
  )
}
