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
  // A button covering the page that opens a tab when clicked.
  if (req.url === '/popup')
    return res.end(
      '<title>Popup test</title><button style="position:fixed;left:0;top:0;width:300px;height:300px" onclick="window.open(\'/pop-target\', \'_blank\')">open</button>'
    )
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

  console.log('Assistant isolation')
  for (let i = 0; i < 40 && !page('/assistant/'); i++) await wait(500) // slower on a busy machine
  const assistantView = page('/assistant/')
  check('the assistant page is loaded', !!assistantView)
  if (assistantView) {
    const keys = await assistantView.executeJavaScript('Object.keys(window.raven).sort().join(",")')
    check('assistant only gets the small API', keys === 'ai,assistant,i18n,platform,settings', keys)
    const homepageBefore = (await ui('raven.settings.get()')).homepage
    await assistantView.executeJavaScript(`raven.settings.update({ homepage: 'https://evil.example/', ai: { memory: 12 } })`)
    check('assistant cannot change settings outside its AI ones', (await ui('raven.settings.get()')).homepage === homepageBefore)
    await assistantView.executeJavaScript(`location.href = ${JSON.stringify(`${base}/a`)}`).catch(() => {})
    await wait(1500)
    check('assistant page cannot navigate away', assistantView.getURL().includes('/assistant/'), assistantView.getURL())
  }
  const uiKeys = await ui('Object.keys(window.raven).includes("passwords")')
  check('the browser UI keeps the full API', uiKeys === true)

  console.log('Settings validation')
  const get = () => ui('raven.settings.get()')
  const set = (patchJs) => ui(`raven.settings.update(${patchJs})`)
  const before = await get()
  // settings.json (written before start) held a javascript: homepage and an unknown theme.
  check('invalid values in settings.json are ignored on load', before.homepage === '' && before.theme === 'system', `${before.homepage} / ${before.theme}`)
  await set(`{ homepage: 'javascript:alert(1)', theme: 'neon', accentColor: 'red;}body{display:none', intro: 'yes' }`)
  const bad = await get()
  check(
    'invalid settings are refused',
    bad.homepage === '' && bad.theme === 'system' && bad.accentColor === before.accentColor && bad.intro === before.intro,
    `${bad.homepage} / ${bad.theme} / ${bad.accentColor} / ${bad.intro}`
  )
  await set(`{ performance: { sleepAfterMinutes: -5 }, ai: { memory: 99999 }, evil: 1, version: 99 }`)
  const range = await get()
  check(
    'out-of-range numbers, unknown keys and the version are refused',
    range.performance.sleepAfterMinutes === before.performance.sleepAfterMinutes &&
      range.ai.memory === before.ai.memory &&
      !('evil' in range) &&
      range.version === before.version
  )
  await set(`JSON.parse('{"__proto__":{"polluted":"yes"},"ai":{"__proto__":{"polluted2":"yes"}}}')`)
  check('__proto__ in a patch pollutes nothing', ({}).polluted === undefined && ({}).polluted2 === undefined && !('polluted' in (await get())))
  await set(
    `{ favorites: [{ title: 'Ok', url: 'https://ok.example/' }, { title: 'Bad', url: 'javascript:alert(1)' }, { title: 'Missing' }], theme: 'dark', startup: 'newtab' }`
  )
  const good = await get()
  check(
    'valid values are kept and bad list entries dropped',
    good.theme === 'dark' && good.startup === 'newtab' && good.favorites.length === 1 && good.favorites[0].url === 'https://ok.example/',
    JSON.stringify(good.favorites)
  )
  await set(`{ theme: ${JSON.stringify(before.theme)}, startup: ${JSON.stringify(before.startup)}, favorites: ${JSON.stringify(before.favorites)} }`)

  console.log('Background tabs')
  await ui(`raven.tabs.create(${JSON.stringify(`${base}/c`)})`)
  await ui(`raven.tabs.activate(${longTab})`)
  s = await state()
  check('activating a tab works after opening another', s.activeId === longTab)

  console.log('Tab sleeping')
  // The first tab may still be finishing its load on a busy machine.
  for (let i = 0; i < 30 && !page('/long'); i++) await wait(500)
  if (!page('/long')) {
    console.log('  urls open:', webContents.getAllWebContents().map((w) => w.getURL()).join(' | '))
    console.log('  tabs:', JSON.stringify((await state()).tabs.map((t) => ({ id: t.id, url: t.url, asleep: t.asleep }))))
  }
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
  // Let the restored tab finish waking up before navigating it (slower on a busy machine).
  for (let i = 0; i < 40 && (await state()).tabs.find((t) => t.id === bTab).asleep; i++) await wait(500)
  await wait(3000)
  await ui(`raven.tabs.navigate(${bTab}, ${JSON.stringify(`${base}/cmp`)})`)
  const t0 = Date.now()
  for (let i = 0; i < 80 && !(await state()).tabs.find((t) => t.id === bTab).bannersRejected; i++) await wait(250)
  s = await state()
  check(
    'the banner is rejected on the first visit',
    s.tabs.find((t) => t.id === bTab).bannersRejected === 1,
    `${Date.now() - t0} ms`
  )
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

  console.log('Popups need a user gesture')
  await ui(`raven.tabs.navigate(${bTab}, ${JSON.stringify(`${base}/popup`)})`)
  await ui(`raven.tabs.activate(${bTab})`)
  for (let i = 0; i < 40 && !page('/popup'); i++) await wait(250)
  await wait(1500)
  const popPage = page('/popup')
  const tabCount = async () => (await state()).tabs.length
  const tabsBefore = await tabCount()
  // A page opening a tab on its own (no click or key press) is refused.
  await popPage.executeJavaScript(`window.open('/pop-target', '_blank'); 0`)
  await wait(2500)
  check('a page cannot open a tab by itself', (await tabCount()) === tabsBefore && !page('/pop-target'), `${tabsBefore} -> ${await tabCount()} tabs`)
  // The same call right after a real click goes through.
  popPage.focus()
  popPage.sendInputEvent({ type: 'mouseMove', x: 50, y: 50 })
  popPage.sendInputEvent({ type: 'mouseDown', x: 50, y: 50, button: 'left', clickCount: 1 })
  popPage.sendInputEvent({ type: 'mouseUp', x: 50, y: 50, button: 'left', clickCount: 1 })
  for (let i = 0; i < 20 && !page('/pop-target'); i++) await wait(250)
  check('a click lets the page open a tab', !!page('/pop-target') && (await tabCount()) === tabsBefore + 1, `${tabsBefore} -> ${await tabCount()} tabs`)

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
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ performance: { sleepTabs: true, sleepAfterMinutes: 1 }, homepage: 'javascript:alert(1)', theme: 'neon' }))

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
