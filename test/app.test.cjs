// End-to-end tests: starts the built Raven with a throwaway profile and checks
// session restore, tab sleeping, cookie-banner memory, the auto-updater, HTTPS-first and ad blocking.
//
//   npm test            (builds first; takes about 3 minutes because tabs sleep after 1 minute)
//
// Your real Raven profile is never touched. The HTTPS and blocking checks need
// an internet connection; the rest use a small local web server.
const { app, BrowserWindow, webContents } = require('electron')
const fs = require('node:fs')
const crypto = require('node:crypto')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'raven-test-'))
app.setPath('userData', profile)
// Delete the throwaway profile when the test ends.
process.on('exit', () => {
  try {
    fs.rmSync(profile, { recursive: true, force: true })
  } catch {
    /* a file still locked by Chromium; the OS cleans temp folders */
  }
})

// A fake update feed: it announces version 999.0.0 but serves a file that
// doesn't match the announced SHA-512, which the updater must refuse.
const realFile = Buffer.from('the real installer')
const feed = [
  'version: 999.0.0',
  'files:',
  '  - url: RavenBrowser-999.0.0.bin',
  `    sha512: ${crypto.createHash('sha512').update(realFile).digest('base64')}`,
  `    size: ${realFile.length}`,
  'path: RavenBrowser-999.0.0.bin',
  "releaseDate: '2026-01-01T00:00:00.000Z'"
].join('\n')

// Local pages: a long one (to test scroll restore) and a short one; plus the update feed.
const server = http.createServer((req, res) => {
  if (/^\/updates\/latest(-linux|-mac)?\.yml/.test(req.url)) return res.end(feed)
  if (req.url === '/updates/RavenBrowser-999.0.0.bin') return res.end(Buffer.from('the fake installer'))
  if (req.url.startsWith('/updates/')) {
    res.statusCode = 404
    return res.end()
  }
  res.setHeader('content-type', 'text/html')
  // A OneTrust-style banner; after "Reject all" the site remembers the choice and shows no banner.
  if (req.url === '/cmp') {
    const rejected = /consent=rejected/.test(req.headers.cookie ?? '')
    return res.end(
      '<title>Banner site</title><p>Content</p>' +
        (rejected
          ? ''
          : '<div id="onetrust-banner-sdk" style="position:fixed;bottom:0;left:0;right:0;padding:20px;background:#eee">We use cookies' +
            '<button id="onetrust-accept-btn-handler">Accept all</button>' +
            '<button id="onetrust-reject-all-handler" onclick="reject()">Reject all</button></div>' +
            '<script>function reject() { document.cookie = "consent=rejected; path=/; max-age=3600"; document.getElementById("onetrust-banner-sdk").remove() }</script>')
    )
  }
  if (req.url === '/long') res.end('<title>Long page</title><div style="height:5000px">long</div>')
  else res.end(`<title>Page ${req.url}</title><p>${req.url}</p>`)
})

let failures = 0
function check(name, ok, detail = '') {
  if (!ok) failures++
  console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? `  (${detail})` : ''}`)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
/** The web view currently showing a URL containing `part`. */
const page = (part) => webContents.getAllWebContents().find((w) => !w.isDestroyed() && w.getURL().includes(part))

async function run() {
  const base = `http://127.0.0.1:${server.address().port}`
  // Raven opens its window once extensions have loaded.
  for (let i = 0; i < 30 && !BrowserWindow.getAllWindows().length; i++) await wait(500)
  const win = BrowserWindow.getAllWindows()[0]
  const ui = (code) => win.webContents.executeJavaScript(code)
  const state = () => ui('raven.tabs.state()')
  await wait(4000)

  console.log('Session restore')
  let s = await state()
  check('three tabs restored', s.tabs.length === 3)
  check('only the active tab loads; the others wait asleep', !s.tabs[0].asleep && s.tabs[1].asleep && s.tabs[2].asleep)
  const [longTab, aTab, bTab] = s.tabs.map((t) => t.id)

  console.log('Background tabs')
  await ui(`raven.tabs.create(${JSON.stringify(`${base}/c`)})`)
  await ui(`raven.tabs.activate(${longTab})`)
  s = await state()
  check('activating a tab works after opening another', s.activeId === longTab)

  console.log('Tab sleeping')
  await page('/long').executeJavaScript('window.scrollTo(0, 1200)')
  await wait(1000)
  await ui(`raven.tabs.activate(${aTab})`)
  console.log('  … waiting for the long page to fall asleep (up to 2.5 minutes)')
  for (let i = 0; i < 160 && !(await state()).tabs[0].asleep; i++) await wait(1000)
  s = await state()
  check('idle tab fell asleep', s.tabs[0].asleep)
  check('sleeping tab keeps its title', s.tabs[0].title === 'Long page', s.tabs[0].title)
  check('its page is really closed', !page('/long'))
  await ui(`raven.tabs.activate(${longTab})`)
  await wait(3000)
  const woken = page('/long')
  check('woken tab is back at its page', !!woken)
  const scrollY = woken ? await woken.executeJavaScript('window.scrollY') : 0
  check('scroll position restored', scrollY > 1000, `scrollY=${scrollY}`)
  check('no blank page left in its history', woken && !woken.navigationHistory.canGoBack())

  console.log('Cookie banners')
  await ui(`raven.tabs.activate(${bTab})`)
  await wait(1500) // let the restored tab finish waking up before navigating it
  await ui(`raven.tabs.navigate(${bTab}, ${JSON.stringify(`${base}/cmp`)})`)
  for (let i = 0; i < 20 && !(await state()).tabs.find((t) => t.id === bTab).bannersRejected; i++) await wait(250)
  s = await state()
  check('the banner is rejected on the first visit', s.tabs.find((t) => t.id === bTab).bannersRejected === 1)
  await ui(`raven.tabs.navigate(${bTab}, ${JSON.stringify(`${base}/a`)})`)
  await wait(1000)
  await ui(`raven.tabs.navigate(${bTab}, ${JSON.stringify(`${base}/cmp`)})`)
  await wait(2000)
  const again = (await state()).tabs.find((t) => t.id === bTab)
  check(
    'a later visit remembers it was rejected',
    again.bannersRejected === 0 && typeof again.bannerRejectedAt === 'number',
    `rejected now: ${again.bannersRejected}, earlier: ${again.bannerRejectedAt ? 'yes' : 'no'}`
  )

  console.log('Auto-update')
  // Record every state the UI is told about.
  await ui('window.updateStates = []; raven.updates.onChange((info) => window.updateStates.push(info.status.state)); 0')
  await ui('raven.updates.check()')
  let seen = []
  for (let i = 0; i < 20 && !seen.includes('error') && !seen.includes('ready'); i++) {
    await wait(500)
    seen = await ui('window.updateStates')
  }
  const info = await ui('raven.updates.info()')
  check('a newer version is found and downloaded', seen.includes('downloading'), seen.join(' → '))
  check('a download that fails its checksum is refused', info.status.state === 'error' && /sha512/i.test(info.status.message) && !seen.includes('ready'), info.status.message?.split('\n')[0])

  console.log('HTTPS-first (needs internet)')
  await ui(`raven.tabs.navigate(${bTab}, 'http://example.com/')`)
  await ui(`raven.tabs.activate(${bTab})`)
  await wait(5000)
  s = await state()
  const b = s.tabs.find((t) => t.id === bTab)
  check('http://example.com is opened over https', b.url.startsWith('https://example.com'), b.url)
  await ui(`raven.tabs.navigate(${bTab}, 'http://http.badssl.com/')`)
  await wait(8000)
  s = await state()
  check('a site without HTTPS shows the warning', s.tabs.find((t) => t.id === bTab).insecureWarning)
  await page('data:text/html')?.executeJavaScript("document.querySelector('a').click()")
  await wait(5000)
  check('"Continue anyway" opens the http site', !!page('http://http.badssl.com'))

  console.log('Ad and tracker blocking (needs internet)')
  for (let i = 0; i < 30 && !fs.existsSync(path.join(profile, 'blocklists.bin')); i++) await wait(1000)
  check('filter lists downloaded and cached', fs.existsSync(path.join(profile, 'blocklists.bin')))
  await ui(`raven.tabs.navigate(${bTab}, 'https://www.theverge.com/')`)
  await wait(12000)
  s = await state()
  const blocked = s.tabs.find((t) => t.id === bTab).trackersBlocked
  check('trackers blocked on a news site', blocked > 0, `${blocked} blocked`)
}

server.listen(0, '127.0.0.1', () => {
  const base = `http://127.0.0.1:${server.address().port}`
  fs.writeFileSync(
    path.join(profile, 'session.json'),
    JSON.stringify({ urls: [`${base}/long`, `${base}/a`, `${base}/b`], active: 0 })
  )
  process.env.RAVEN_UPDATE_FEED = `${base}/updates/`
  // electron-updater reads this file when testing an unpackaged app (it lives next to this script).
  const devConfig = path.join(__dirname, 'dev-app-update.yml')
  fs.writeFileSync(devConfig, ['provider: generic', `url: ${base}/updates/`, 'updaterCacheDirName: raven-browser-test-updater'].join('\n'))
  process.on('exit', () => fs.rmSync(devConfig, { force: true }))
  // Shortest sleep time, so the test doesn't take 15 minutes.
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ performance: { sleepTabs: true, sleepAfterMinutes: 1 } }))

  require(path.join(__dirname, '../out/main/index.js'))
  app
    .whenReady()
    .then(run)
    .catch((err) => {
      failures++
      console.error(err)
    })
    .finally(() => {
      console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed')
      app.exit(failures ? 1 : 0)
    })
})
