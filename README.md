# RavenBrowser

**Your very own browser.**

> Still in construction.

A light desktop browser built to help you get more done on your computer, with **no data collection**. It rejects cookie banners for you automatically, and it has an AI assistant (shown as a character in the corner of the screen) that can explain what you're looking at or do work for you. It's open source, so you can customize whatever you need.

Runs on **Windows** and **Linux**, and on **macOS** (unsigned builds for now).

## Download

Get the latest version from the **[Releases page](https://github.com/Jormungandr54/RavenBrowser/releases/latest)**:

| System | File to download |
|---|---|
| Windows | `RavenBrowser.Setup.<version>.exe` |
| Linux | `RavenBrowser-<version>.AppImage` (any distribution) or `raven-browser_<version>_amd64.deb` (Debian, Ubuntu) |
| macOS | `RavenBrowser-<version>-arm64.dmg` (Apple Silicon only, no Intel build yet) |

> **Important: these builds are not code-signed yet.** Until they are:
>
> - **Windows** shows "Windows protected your PC" / "unknown publisher". Choose **More info → Run anyway**. Computers with strict app policies (such as Smart App Control) can block the installer completely.
> - **macOS** refuses to open the app at first. Right-click the app and choose **Open**. Raven can't update itself on macOS; download new versions by hand.
> - On **Windows and Linux**, Raven updates itself from GitHub Releases and checks each download against a SHA-512 hash. Without a signature, that protects against corrupted files, not against a compromised publishing account (see [SECURITY.md](SECURITY.md)).
>
> Only download Raven from this repository's Releases page.

## Features (current state)

| Feature | Status |
|---|---|
| Tabs, address bar, back/forward/reload, find in page, zoom, reopen closed tab | ✅ |
| History page (Ctrl+H): grouped by day, searchable, remove single pages or clear all | ✅ |
| Start page / work center: clock, search, favorites, tasks, notes, recent pages, Ask Raven | ✅ |
| Accounts: see which services you're signed in to (Google with email, GitHub with user…) and sign out | ✅ |
| Chrome extensions: install from the Chrome Web Store ("🧩 Add to Raven") or a folder, toolbar buttons and popups | ✅ most extensions |
| Right-click menu, DevTools / Inspect, view page source, print | ✅ |
| Google sign-in (and "Sign in with Google" popups) | ✅ |
| Privacy defaults: permissions denied by default, Global Privacy Control + DNT headers, no telemetry | ✅ |
| Ad and tracker blocking (EasyList, EasyPrivacy, uBlock Origin lists via Ghostery's engine, all on this computer), with a per-site allowlist | ✅ |
| HTTPS-first: sites load securely, with a warning before falling back to an insecure connection | ✅ |
| Tab sleeping: tabs you haven't used for 15 min are unloaded and come back where you left them; restored sessions only load the tab you're looking at | ✅ |
| Automatic updates from GitHub Releases on Windows and Linux, verified before installing | ✅ |
| Hardened app binary (Electron fuses: no Node mode, no inspector, encrypted cookies, verified app archive) | ✅ |
| Privacy shield in the toolbar: what was blocked on the page (also a cookie banner rejected on an earlier visit), the blocked sites, and per-site switches | ✅ |
| Privacy report: every site's blocked trackers and where they were going (grouped by domain), and which cookie banners were rejected | ✅ |
| Automatic cookie-banner rejection (known consent platforms + multilingual text matching), also inside iframes (e.g. Sourcepoint) | ✅ |
| Downloads: progress in the toolbar, Downloads panel (open, show in folder, pause, resume, cancel) | ✅ |
| Favorites bar under the toolbar (Ctrl+Shift+B) | ✅ |
| Continue where you left off: reopens your tabs on start (or open the start page — your choice) | ✅ |
| Password manager: offers to save logins, fills them when you pick the account, encrypted with your OS keychain, stays on this computer | ✅ |
| AI assistant with switchable providers: Claude (Anthropic), DeepSeek and Google Gemini | ✅ chat with page context |
| Token saving: prompt caching, page text only on request, limited memory, reply length, token counter | ✅ |
| Assistant can act in the browser: open pages, read them, click, type, pick options, press keys, scroll (also inside embedded frames) | ✅ |
| The assistant is a little egg in the corner that cracks open when you chat (Ctrl+Shift+A); hides after 5 min with no API key | ✅ |
| Your logo everywhere (app icon, tabs) and a short logo intro at start-up (a gentle fade with reduced motion) | ✅ |
| Customization: theme, accent color, homepage, search engine, assistant corner, AI model and instructions | ✅ |

## Keyboard shortcuts

`Ctrl` is `Cmd` on macOS.

| Keys | Action |
|---|---|
| Ctrl+T / Ctrl+W / Ctrl+Shift+T | New tab / close tab / reopen closed tab |
| Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+1…9 | Switch tabs |
| Ctrl+L, Alt+D, F6 | Address bar |
| Ctrl+R, F5 / Ctrl+Shift+R | Reload / reload without cache |
| Alt+← / Alt+→ / Alt+Home | Back / forward / home |
| Ctrl+F, Ctrl+D, Ctrl+P | Find, favorite, print |
| Ctrl+H (Cmd+Y on macOS), Ctrl+J | History, downloads (press again to close) |
| Ctrl+Shift+B | Show/hide the favorites bar |
| Ctrl+= / Ctrl+- / Ctrl+0 | Zoom in / out / reset |
| F12, Ctrl+Shift+I, Ctrl+U | DevTools, view source |
| F11, Ctrl+, | Full screen, settings (press again to close) |
| Ctrl+Shift+A | Call or send away Raven |

## AI setup

Open **Settings (⚙) → AI assistant**, choose a provider (Claude, DeepSeek or Gemini) and model, and paste your API key — or just paste the key on its own in Raven's chat. Anthropic keys start with `sk-ant-` (console.anthropic.com), DeepSeek keys with `sk-` (platform.deepseek.com), Gemini keys with `AIza` or `AQ.` (aistudio.google.com). The key is encrypted with your operating system's keychain and is only ever sent to that provider. For development you can instead set `ANTHROPIC_API_KEY`, `DEEPSEEK_API_KEY` or `GEMINI_API_KEY` (see `.env.example`).

## Building from source

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
npm run dev     # run with hot reload
npm run dist    # installers for your OS into dist/ (dist:win, dist:linux, dist:mac for a specific one)
```

Want to change something? [CONTRIBUTING.md](CONTRIBUTING.md) explains how Raven is built and how to test it.

## License

[GNU AGPL-3.0](LICENSE)
