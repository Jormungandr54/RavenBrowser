// Language test: starts the built Raven in Catalan with a throwaway profile, checks the
// window, Settings, the assistant and the main process speak Catalan, then switches to
// Arabic in Settings and checks the pages reload right to left.
//
//   npx electron-vite build && npx electron test/languages.test.cjs
const { app, webContents } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'raven-lang-'))
app.setPath('userData', profile)
process.on('exit', () => {
  try {
    fs.rmSync(profile, { recursive: true, force: true })
  } catch {
    /* still locked: the OS cleans temp folders */
  }
})

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const page = (part) => webContents.getAllWebContents().find((w) => !w.isDestroyed() && w.getURL().includes(part))
const run = (wc, code) => wc.executeJavaScript(code)
let failed = 0
const check = (name, ok, detail = '') => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  (${detail})`}`)
}

async function waitFor(fn, ms = 15000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const v = await fn().catch(() => undefined)
    if (v) return v
    await wait(200)
  }
  return undefined
}

async function main() {
  const chrome = await waitFor(async () => page('/chrome/index.html'))
  const assistant = await waitFor(async () => page('/assistant/index.html'))
  await waitFor(async () => (await run(chrome, 'document.readyState')) === 'complete' && (await run(chrome, '!!window.raven')))
  await wait(1500)

  const ui = await run(chrome, `({
    lang: document.documentElement.lang,
    dir: document.documentElement.dir,
    address: document.getElementById('address').placeholder,
    settingsTitle: document.querySelector('[data-panel="settings"] h1').textContent,
    newTab: document.getElementById('new-tab').title,
    tabTitle: document.querySelector('#tabs .tab .title')?.textContent,
    languages: document.getElementById('s-language').options.length,
    sleep: [...document.getElementById('s-sleep-after').options].map((o) => o.textContent).join(' | ')
  })`)
  check('window starts in Catalan', ui.lang === 'ca' && ui.dir === 'ltr', `${ui.lang} ${ui.dir}`)
  check('address bar placeholder is Catalan', ui.address === 'Cerca o escriu una adreça', ui.address)
  check('Settings heading is Catalan', ui.settingsTitle === 'Configuració', ui.settingsTitle)
  check('tooltip with shortcut', ui.newTab === 'Pestanya nova (Ctrl+T)', ui.newTab)
  check('new tab title comes from the main process in Catalan', ui.tabTitle === 'Pestanya nova', ui.tabTitle)
  check('Language menu lists auto + 27 languages', ui.languages === 28, String(ui.languages))
  check('plural forms (minuts / hora / hores)', ui.sleep === '5 minuts | 15 minuts | 30 minuts | 1 hora | 2 hores', ui.sleep)

  await waitFor(async () => run(assistant, '!!document.getElementById("input")'))
  const chat = await run(assistant, `({ placeholder: document.getElementById('input').placeholder, empty: document.getElementById('empty-title').textContent })`)
  check('assistant is Catalan', chat.placeholder === 'Pregunta o demana una tasca…' && chat.empty === 'Com et puc ajudar?', JSON.stringify(chat))

  // Switch to Arabic the way the Settings menu does: both pages reload in the new language.
  await run(chrome, `(() => { const s = document.getElementById('s-language'); s.value = 'ar'; s.dispatchEvent(new Event('change')) })()`)
  const rtl = await waitFor(async () => {
    const wc = page('/chrome/index.html')
    if (!wc) return undefined
    const r = await run(wc, `({ lang: document.documentElement.lang, dir: document.documentElement.dir, settingsOpen: !document.getElementById('hub').hidden, title: document.querySelector('[data-panel="settings"] h1')?.textContent })`)
    return r.lang === 'ar' ? r : undefined
  })
  check('switching to Arabic reloads the window right to left', rtl?.dir === 'rtl', JSON.stringify(rtl))
  check('Settings opens again after the switch', rtl?.settingsOpen === true, JSON.stringify(rtl))
  check('Settings heading is Arabic', rtl?.title === 'الإعدادات', rtl?.title)
  const chatAr = await waitFor(async () => {
    const wc = page('/assistant/index.html')
    return wc && (await run(wc, 'document.documentElement.lang')) === 'ar' ? run(wc, 'document.getElementById("input").placeholder') : undefined
  })
  check('assistant reloads in Arabic', chatAr === 'اسأل أي شيء أو اطلب مهمة…', chatAr)

  const saved = JSON.parse(fs.readFileSync(path.join(profile, 'settings.json'), 'utf8'))
  check('the choice is saved', saved.language === 'ar', saved.language)

  console.log(failed ? `\n${failed} FAILED` : '\nAll language checks passed')
  app.exit(failed ? 1 : 0)
}

app.whenReady().then(() => {
  main().catch((err) => {
    console.error(err)
    app.exit(1)
  })
})
setTimeout(() => {
  console.error('Timed out')
  app.exit(1)
}, 90_000)

fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ language: 'ca', intro: false, startup: 'newtab' }))
require(path.join(__dirname, '../out/main/index.js'))
