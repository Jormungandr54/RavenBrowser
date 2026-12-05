# Contributing to RavenBrowser

Thanks for helping! This page explains how Raven is built, so you can find your way around the code.

## Getting started

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
npm run dev        # run with hot reload (restarts when main-process code changes)
npm run typecheck  # run after every change
npm test           # end-to-end tests (~3 min, uses a throwaway profile)
npm run build      # production build into out/
npm run dist       # installers for your OS into dist/
```

## How Raven works

Raven is an [Electron](https://www.electronjs.org) app: Chromium draws the web pages, and everything around them (tabs, toolbar, settings, privacy features, the assistant) is Raven's own TypeScript. There are three kinds of code:

| Where | Runs in | What it does |
|---|---|---|
| `src/main/` | the main process (Node.js) | windows, tabs, settings, privacy, AI requests |
| `src/preload/` | small scripts injected into pages | the bridge between pages/UI and the main process |
| `src/renderer/` | Raven's own pages (HTML/CSS/TS) | the tab strip, toolbar, start page, settings, assistant chat |

`src/shared/types.ts` holds the types, default settings and IPC channel names used by all three. `src/shared/i18n/` holds every text Raven shows, in every language (see [Languages](#languages)).

```
src/
  main/
    index.ts              start-up
    windows.ts            the windows, moving tabs between them, saving the session
    paths.ts              where files are; serves Raven's UI from raven-ui://
    ipc.ts                messages from Raven's UI to the main process
    assistant.ts          the transparent overlay the assistant lives in
    updater.ts            automatic updates from GitHub Releases
    background.ts         the start page's own background picture
    notes.ts              the workspace's Markdown notes
    workspaceWindow.ts    the workspace window (renderer/workspace/)
    browser/
      tabs.ts             one window's tabs (one WebContentsView each)
      session.ts          the saved tabs of every window
      tabSleep.ts         unloading idle tabs and bringing them back
      commands.ts         keyboard shortcuts and the right-click menu
      downloads.ts        downloads, and the list of file types that ask before opening
      history.ts, accounts.ts
    privacy/
      session.ts          permissions, privacy headers
      blocker.ts          ad and tracker blocking
      https.ts            HTTPS-first and its warning page
      consentLog.ts       sites where a cookie banner was rejected (and its platform), so the shield remembers it
      blockLog.ts         the privacy report: blocked requests per site, grouped by destination domain
      userAgent.ts        a clean user agent (needed for Google sign-in)
    passwords/            saved logins, encrypted with the OS keychain; auth.ts asks for Windows Hello / Touch ID before revealing one
    extensions/           Chrome extensions (install, load, chrome.* APIs); crx.ts checks signatures, permissions.ts words the install prompt
    ai/                   AI providers and the tools the assistant uses in the browser; untrusted.ts handles page text,
                          riskyWords.ts lists the button words that make the assistant ask first
    settings/store.ts     settings file and encrypted API keys
    settings/sanitize.ts  checks every setting value before it is saved or loaded
    i18n.ts               the language in use, t() for main-process texts, and the texts sent to the UI
  preload/
    ui.ts                 `window.raven`, the only API Raven's UI has
    assistant.ts          the small `window.raven` the assistant overlay gets (no browser control)
    page.ts               runs in every website and frame: cookie banners, password helper
    passwords.ts          fill saved logins, offer to save new ones
    consent/              cookie-banner rules and the rejection engine
  renderer/
    chrome/               main.ts (toolbar, bars), startPage.ts, panels.ts, settings.ts, intro.ts, dom.ts (helpers),
                          tour.ts (first-run tour), news.ts ("What's new" bar),
                          layout.ts (the movable start page grid)
    logo.svg              the logo: favicon, new tab icon and the start-up intro
    icons.ts              the UI's icons (a few Lucide icons copied in, ISC license)
    fonts/                title fonts: Space Grotesk (headings) and Source Serif 4 (clock, intro tagline), OFL, declared in theme.css
    assistant/            the assistant (an egg that cracks open, character.ts) and its chat
    i18n.ts               t() and localize() for the UI pages
  shared/i18n/
    en.ts                 every text, in English (the master list)
    index.ts              the language list, how one is picked, plural forms
  shared/whatsNew.ts      what the "What's new" bar says for each version
    locales/              one file per language
build/icon.png, icon.ico  app icons (rendered from logo.svg: 1024 px PNG; ICO with 16–256 px for Windows)
test/app.test.cjs         end-to-end tests
test/languages.test.cjs   checks the UI in Catalan, then switches to Arabic (right to left)
scripts/check-locales.mjs reports untranslated texts and broken {placeholders} in translations
```

### Security model

- **Websites are sandboxed.** Each tab is a `WebContentsView` with `sandbox`, `contextIsolation` and no Node.js (`pageWebPreferences` in `tabs.ts`). The only script Raven adds to pages is `src/preload/page.ts`.
- **Preloads are sandboxed too**, so each one is bundled into a single file (`isolatedEntries` in `electron.vite.config.ts`). Don't import Node modules in them.
- **Raven's UI talks to the main process only through `window.raven`** (`src/preload/ui.ts`). Every channel name is in `IPC` in `src/shared/types.ts`, and the main process checks that the sender is Raven's own UI.
- **The assistant overlay is less trusted than the main UI.** It shows text written by websites, so it has its own preload (`src/preload/assistant.ts`) and `ipc.ts` only lets it call the channels in `ASSISTANT_CHANNELS`, from its top frame, and change only its own AI settings. A new channel it needs must be added there on purpose.
- **Settings are validated** (`settings/sanitize.ts`): unknown keys, wrong types, out-of-range numbers and non-web URLs are dropped when settings are saved or loaded.
- **Extensions are verified and confirmed**: the Web Store package must be signed by the key behind its id (`crx.ts`), is unpacked with size limits, and the user sees what it can do before it is added.
- **Pages can't open things on their own**: popups, new tabs and `mailto:` need a click or key press in the page in the last 5 seconds (`tabs.ts`).
- **Messages from web pages are never trusted.** For example, the password channels take the site from the sending frame (`event.senderFrame`), never from the message, and a password is only sent to a page after the user picks it.
- **Packaged builds are hardened with Electron fuses** (`electron-builder.yml`): no "run as Node", no `NODE_OPTIONS` or `--inspect`, encrypted cookies, a verified app archive. Because `file://` gets no extra privileges, Raven's UI is served from `raven-ui://app/` (`paths.ts`).

### Privacy rules

These are not negotiable:

- No telemetry, analytics or crash reporting to any server.
- API keys and passwords are stored only through Electron's `safeStorage` (the OS keychain), never in plain text.
- The cookie-banner rejecter only ever clicks *reject* or *necessary only*, never *accept*.
- Requests to an AI provider only happen when the user sends a chat message.
- The only background network traffic is downloading the public ad-block filter lists (about once a week), checking GitHub for Raven updates (every 6 hours, can be turned off) and Chrome extensions the user installs.

### Tabs

- The page view sits under the toolbar. The toolbar's height changes when bars appear (favorites, "save password?"), so the UI measures itself and reports it (`IPC.chromeHeight` → `TabManager.setChromeHeight`). Anything drawn over a page needs its own view (like the assistant overlay) or must be a bar inside `#chrome`.
- The new tab page is drawn by the UI (`#newtab`) while the tab's web view is hidden (`Tab.isNewTab`).
- There is no native title bar: the tab strip is the title bar. On Windows and Linux the system draws its window buttons over the strip's right end (`titleBarOverlay` in `src/main/index.ts`, recolored when the theme changes), and `#tabstrip` leaves room for them with the `env(titlebar-area-*)` CSS variables; macOS keeps its traffic lights on the left.
- **Tab ids are Raven's own** (`Tab.id`), not WebContents ids, because a tab's WebContents is replaced when it sleeps. To go from a WebContents to a tab (page preload, blocker, extensions), use `TabManager.idOf(wc)`.
- **Sleeping** (`tabSleep.ts`): every minute, background tabs idle longer than the setting are unloaded. Raven saves their history and scroll position, swaps in a fresh, empty WebContents (so the old renderer process exits) and restores everything when the tab is opened. Electron can only restore history into a WebContents that has never loaded a page, which is why it is replaced. Tabs playing sound or with DevTools open never sleep.
- **Session restore** (`session.json`) creates the tabs that aren't in front already asleep, so only one page loads at start-up.
- The extension library marks every new tab as active and asks Raven to select it; `TabManager.create` ignores that (`ignoringSelect`) so background tabs stay in the background.

### Privacy features

- **Ad and tracker blocking** (`blocker.ts`) uses Ghostery's open-source engine with EasyList, EasyPrivacy and uBlock Origin's lists. Lists are cached in `blocklists.bin` and refreshed when older than a week. Electron allows only one `webRequest` listener per event, so `blocker.ts` owns them for the browsing session: it runs the HTTPS upgrade first, then the blocker.
- **HTTPS-first** (`https.ts`): page loads over `http://` are redirected to `https://` (except IP addresses, local names and non-default ports). If that fails, or the site redirects back to http, the tab shows a warning page; its "Continue anyway" link allows that site over http until Raven restarts.
- **Cookie banners** (`src/preload/consent/`): known consent platforms in `rules.ts`, plus a generic matcher that looks for "reject" buttons in several languages. It runs in iframes too. Once rejected, sites stop showing the banner, so `consentLog.ts` remembers where and when Raven rejected one (hostnames and dates only; follows the history setting and is cleared with it).
- **The shield** in the toolbar counts what was blocked on the page (ads/trackers plus the cookie banner, also one rejected on an earlier visit). Clicking it opens a native menu (`showShieldMenu` in `commands.ts`) with the details, the blocked sites, and per-site switches that edit the allowlists in Settings.
- **The privacy report** (hub → Privacy report) lists, per site, what was blocked and where it was going: `blockLog.ts` groups blocked requests by registrable domain (with `tldts`) and keeps the request type and one example address without its query string. The cookie rejecter reports which consent platform it rejected; the main process only accepts names from `CMP_RULES`, since the message comes from a web page. Both logs follow the history setting and are cleared with it.
- **Google sign-in** needs a clean user agent (no "Electron") and a Firefox one on accounts.google.com (`userAgent.ts`).
- **Passwords** are encrypted with the OS keychain and refused when Linux has none (`basic_text`). Outside KDE, Raven asks Chromium for the Secret Service (`index.ts`), because on desktops it doesn't recognize (Hyprland, Sway…) it would silently fall back to no encryption.

### The assistant

- AI providers implement `AIProvider` (`src/main/ai/provider.ts`) and are listed in `src/main/ai/index.ts`; they then show up in Settings. Today: Claude (`@anthropic-ai/sdk`), DeepSeek and Gemini (plain `fetch` with streaming).
- The assistant acts in the browser with the tools in `src/main/ai/browserTools.ts` (open, read, click, type, scroll; also inside iframes). Every tool validates its input, page text is treated as untrusted, and risky actions need the user's confirmation in the chat.
- **Prompt injection** is the main risk, since any page the assistant reads can try to give it orders. So: it only opens `http(s)` addresses; it never sees password fields; page text is cut down to what a person could see and wrapped by `untrusted.ts` as data; risky clicks, form submits, card or password fields and going to another site after reading a page ask the user first (`gate` in `browserTools.ts`); and a click is refused if the element is covered or changed after the user said yes. When you add a tool that changes something, decide whether it needs the same question.
- Tokens cost money, so: the system prompt never changes between turns (page details go in the user message), past messages stay byte-identical so prompt caching works, and page text is only sent when the user turns on 📄.

### Languages

- **Never write user-facing text in code.** Add it to `src/shared/i18n/en.ts` with a key, then use `t('key')` (main process: `src/main/i18n.ts`; UI pages: `src/renderer/i18n.ts`) or, in HTML, `data-i18n="key"` (text), `data-i18n-placeholder`, `data-i18n-title` (tooltip and accessible name; `data-keys="Ctrl+T"` adds the shortcut).
- Values go in `{braces}`: `t('extension.added', { name })`. A value that is an element (a link, a bold word) uses `tNodes()`, so each language can put it where its grammar needs.
- Numbers that change the noun use plural keys: `'key#one'` and `'key#other'` in English, and `t('key', { count })` picks the right form with `Intl.PluralRules`. Languages add the forms they need (`#few`, `#many`, `#two`...).
- A new English text shows in English in every other language until it is translated. Run `node scripts/check-locales.mjs --missing` to see what each language still lacks.
- The language is the one chosen in Settings, else the first system language Raven has (`resolveLanguage`). Changing it reloads Raven's pages (`ipc.ts`). Arabic, Urdu and Persian set `dir="rtl"`: use logical CSS (`margin-inline-start`, `inset-inline-end`, `text-align: start`) instead of left/right.
- Text sent to the AI (the system prompt, tool results) stays in English; the assistant answers in the user's language.

## Adding things

- **A setting:** add it to `Settings` and `DEFAULT_SETTINGS` in `src/shared/types.ts` (old settings files are merged with the defaults), a field in `src/renderer/chrome/index.html`, and a line in `src/renderer/chrome/settings.ts`. Values are checked in `src/main/settings/sanitize.ts`: a true/false, short text or number setting works as is, but a list, a choice from fixed options, a web address or a number with limits needs an entry in `RULES` there, or its value is dropped (a list with no entry prints a warning).
- **An AI provider:** implement `AIProvider` and add it to the list in `src/main/ai/index.ts`.
- **A language:** copy a file in `src/shared/i18n/locales/`, translate it, add it to `locales/index.ts` and to `LANGUAGES` in `src/shared/i18n/index.ts` (code, its own name, text direction), then run `node scripts/check-locales.mjs`. A regional variant can start from another file (`es-419.ts` spreads `es.ts` and changes only what differs).
- **A cookie-banner rule:** add an entry to `CMP_RULES` in `src/preload/consent/rules.ts` (selectors for the banner and its reject button), or words to `REJECT_WORDS` for the generic matcher. Rules must only ever click reject.
- **A keyboard shortcut:** in `src/main/browser/commands.ts`. Shortcuts are handled in the main process (`before-input-event`) so they work while a web page has focus. Match `input.key` (the character the key types), not `input.code` (its position), so shortcuts follow the user's layout, and avoid AltGr combinations: many layouts need AltGr to type letters, and some keyboards have no AltGr.

## Releasing

Installed copies of Raven update themselves from GitHub Releases (`src/main/updater.ts`, using electron-updater):

1. If the version has something worth telling people, add a few lines for it to `NEWS` in `src/shared/whatsNew.ts` (message keys, translated like any other text). They appear once under the toolbar after the update. Small fixes can skip this.
2. Bump the version: `npm version patch` (or `minor`), which commits and tags, e.g. `v0.1.1`.
3. Push the commit and the tag: `git push && git push --tags`.
4. GitHub Actions builds Windows, Linux and macOS and uploads them to a **draft** release.
5. Check the draft, write the release notes, and press **Publish**. Only then do users get the update.

The updater checks every download against the SHA-512 hash in the release's `latest*.yml`, so a corrupted or swapped file is refused. Anyone who can publish releases on the GitHub repository can ship code to every user: keep two-factor authentication on that account. Builds are not code-signed yet; `SECURITY.md` explains how to turn signing on and how reports of vulnerabilities are handled. Windows and Linux (AppImage, .deb) update automatically; macOS can't until builds are signed, so Mac users download new versions by hand.

## Testing

`npm test` builds Raven and runs `test/app.test.cjs`: it starts the real app with a throwaway profile and checks the assistant's isolation, settings validation, popups that need a click, session restore, tab sleeping, the auto-updater (against a fake local feed), HTTPS-first and ad blocking. Your own Raven profile is never touched. Some checks need an internet connection. It then runs `test/languages.test.cjs`, which checks the UI in Catalan and the switch to Arabic.

Packaged builds (`dist/`) use the real profile (`%APPDATA%\RavenBrowser` on Windows, `~/.config/RavenBrowser` on Linux), because Electron names it after `productName`. To test one safely, build it under another name: `npx electron-builder --dir -c.productName=RavenTest -c.extraMetadata.productName=RavenTest`.

## Style

- Code, comments and commit messages in English.
- Comments explain *why*, not *what*.
- Keep it small: Raven aims to stay light, so prefer a few clear files over many tiny ones, and avoid new dependencies unless they save a lot of work.
- The UI is clean and minimal; no mascots, busy animations or emojis. Icons come from `src/renderer/icons.ts` (Lucide): use `data-icon="name"` in HTML or `icon('name')` in code, and copy any new icon's shapes from lucide.dev.
