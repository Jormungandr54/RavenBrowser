// "What's new": after an update, a bar under the toolbar lists what changed (@shared/whatsNew),
// once per version. Fresh installs get the first-run tour instead, and it can be turned off
// in Settings. It sits inside #chrome, so it pushes the page down instead of covering it.
import { isNewer, NEWS } from '@shared/whatsNew'
import { t } from '../i18n'
import { $, app, el, raven } from './dom'
import { startTour } from './tour'

const CHANGELOG = 'https://github.com/Jormungandr54/RavenBrowser/blob/main/CHANGELOG.md'

/** Called at start-up with the running version. */
export function checkNews(version: string): void {
  const s = app.settings
  if (!s || s.lastSeenVersion === version) return
  const seen = s.lastSeenVersion
  // From now on this version counts as seen, whether or not there is anything to show.
  void raven.settings.update({ lastSeenVersion: version })
  const items = NEWS[version]
  // A fresh install has the tour; going back to an older version shows nothing.
  if (!s.tutorialDone || !s.whatsNew || !items?.length || (seen && !isNewer(version, seen))) return

  $('news-title').textContent = t('news.title', { version })
  $('news-list').replaceChildren(
    ...items.map((item) => {
      const li = el('li', '', t(item.key))
      if (item.action === 'tour') {
        const show = el('button', 'link', t('news.showMe'))
        show.type = 'button'
        show.addEventListener('click', () => startTour())
        li.append(' ', show)
      }
      return li
    })
  )
  $('newsbar').hidden = false
}

$('news-close').addEventListener('click', () => ($('newsbar').hidden = true))
$('news-changelog').addEventListener('click', () => void raven.tabs.create(CHANGELOG))
