# RavenBrowser

> Still in construction.

A light desktop browser built to help you get more done on your computer, with **no data collection**. It rejects cookie banners for you automatically, and it has an AI assistant (shown as a character in the corner of the screen) that can explain what you're looking at or do work for you. It's open source, so you can customize whatever you need.

Runs on **Windows** and **Linux**, and on **macOS** (unsigned builds for now).

## Features (current state)

| Feature | Status |
|---|---|
| Tabs, address bar, back/forward/reload, find in page, zoom, reopen closed tab | ✅ |
| Start page / work center: clock, search, favorites, tasks, notes, recent pages, Ask Raven | ✅ |
| Accounts: see which services you're signed in to (Google with email, GitHub with user…) and sign out | ✅ |
| Chrome extensions: install from the Chrome Web Store ("🧩 Add to Raven") or a folder, toolbar buttons and popups | ✅ most extensions |
| Right-click menu, DevTools / Inspect, view page source, print | ✅ |
| Google sign-in (and "Sign in with Google" popups) | ✅ |
| Privacy defaults: permissions denied by default, Global Privacy Control + DNT headers, no telemetry | ✅ |
| Automatic cookie-banner rejection (known consent platforms + multilingual text matching), also inside iframes (e.g. Sourcepoint) | ✅ |
| Downloads: progress in the toolbar, Downloads panel (open, show in folder, pause, resume, cancel) | ✅ |
| Favorites bar under the toolbar (Ctrl+Shift+B) | ✅ |
| Continue where you left off: reopens your tabs on start (or open the start page — your choice) | ✅ |
| Password manager: offers to save logins, fills them when you pick the account, encrypted with your OS keychain, stays on this computer | ✅ |
| AI assistant with switchable providers: Claude (Anthropic), DeepSeek and Google Gemini | ✅ chat with page context |
| Token saving: prompt caching, page text only on request, limited memory, reply length, token counter | ✅ |
| Assistant can act in the browser: open pages, read them, click, type, pick options, press keys, scroll (also inside embedded frames) | ✅ |
| Simple assistant button in the corner (AltGr+C); hides after 5 min with no API key | ✅ |
| Customization: theme, accent color, homepage, search engine, assistant corner, AI model and instructions | ✅ |

## Development

Requirements: [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
npm run dev        # start with hot reload (restarts itself when main/preload code changes)
npm run typecheck  # TypeScript checks
npm run build      # production build into out/
npm run dist       # installers for the current OS into dist/
```

`npm run dist:win`, `dist:linux` and `dist:mac` build for a specific OS. Building for macOS only works on a Mac.

### Keyboard shortcuts

`Ctrl` is `Cmd` on macOS.

| Keys | Action |
|---|---|
| Ctrl+T / Ctrl+W / Ctrl+Shift+T | New tab / close tab / reopen closed tab |
| Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+1…9 | Switch tabs |
| Ctrl+L, Alt+D, F6 | Address bar |
| Ctrl+R, F5 / Ctrl+Shift+R | Reload / reload without cache |
| Alt+← / Alt+→ / Alt+Home | Back / forward / home |
| Ctrl+F, Ctrl+D, Ctrl+P | Find, favorite, print |
| Ctrl+J, Ctrl+Shift+B | Downloads, show/hide the favorites bar |
| Ctrl+= / Ctrl+- / Ctrl+0 | Zoom in / out / reset |
| F12, Ctrl+Shift+I, Ctrl+U | DevTools, view source |
| F11, Ctrl+, | Full screen, settings |
| AltGr+C (Option+C on macOS) | Call or send away Raven |

### AI setup

Open **Settings (⚙) → AI assistant**, choose a provider (Claude, DeepSeek or Gemini) and model, and paste your API key — or just paste the key on its own in Raven's chat. Anthropic keys start with `sk-ant-` (console.anthropic.com), DeepSeek keys with `sk-` (platform.deepseek.com), Gemini keys with `AIza` or `AQ.` (aistudio.google.com). The key is encrypted with your operating system's keychain and is only ever sent to that provider. For development you can instead set `ANTHROPIC_API_KEY`, `DEEPSEEK_API_KEY` or `GEMINI_API_KEY` (see `.env.example`).

## Project layout

```
src/
  main/              Electron main process
    index.ts         app start-up, window
    browser/tabs.ts  tabs (one WebContentsView per tab), session restore
    browser/downloads.ts  downloads list + progress
    passwords/       saved logins (encrypted with the OS keychain) + their IPC
    assistant.ts     the transparent overlay the assistant lives in
    privacy/         session hardening (permissions, GPC/DNT headers)
    ai/              AI providers: provider.ts (interface), claude.ts, deepseek.ts, gemini.ts, index.ts (registry)
    settings/        settings + encrypted API keys
    ipc.ts           messages between the UI and the main process
  preload/
    ui.ts            `window.raven` API for Raven's own UI
    page.ts          runs inside every website and frame: cookie-banner rejection, password helper
    passwords.ts     fill saved logins, offer to save after signing in
    consent/         rejection engine + rules
  renderer/
    chrome/          tab strip, toolbar, settings
    assistant/       assistant character + chat
  shared/types.ts    types, defaults and IPC channel names
```

### Adding an AI provider

Implement `AIProvider` from `src/main/ai/provider.ts` and add it to the list in `src/main/ai/index.ts`. It then shows up in Settings.

### Adding a cookie-banner rule

Add an entry to `CMP_RULES` in `src/preload/consent/rules.ts` (selectors for the banner and its reject button), or add words to `REJECT_WORDS` for the generic matcher. Rules must only ever click **reject**.

## License

[GNU AGPL-3.0](LICENSE)
