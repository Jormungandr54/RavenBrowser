# RavenBrowser

**Your very own browser.**

Raven is made to fight back against the mega-corporations that run the web: a browser that works for you, not for advertisers. It rejects cookie banners for you, blocks ads and trackers, and has an AI assistant (a little egg in the corner of the screen) that can explain what you're looking at or do work for you. It's open source, so you can customize whatever you need.

> **We don't collect your data. None.**
> Raven has no accounts, no telemetry and no servers of ours that your browsing goes through. Your history, passwords and settings stay on your computer. Because we have nothing about you, there is nothing we could share, sell or hand over to anyone who asks, and what you do with Raven stays yours (and your responsibility).

> [!WARNING]
> **Raven is still in an early stage.** Don't use it yet for very important things such as your bank accounts; keep a well-known browser for those for now. And remember: the best protection for your computer will always be you. Keep your system updated and think before you click or download.

**Found a problem?** Please [open an issue](https://github.com/Jormungandr54/RavenBrowser/issues) and tell us what happened. We'll work on it as soon as possible. For security problems, use private reporting instead (see [SECURITY.md](SECURITY.md)). What changed in each version is in [CHANGELOG.md](CHANGELOG.md).

## Download

| System | Installer |
|---|---|
| **Windows** 10/11 (64-bit) | [RavenBrowser-Setup-x64.exe](https://github.com/Jormungandr54/RavenBrowser/releases/latest/download/RavenBrowser-Setup-x64.exe) |
| **Linux** (any distribution) | [RavenBrowser-linux-x86_64.AppImage](https://github.com/Jormungandr54/RavenBrowser/releases/latest/download/RavenBrowser-linux-x86_64.AppImage) |
| **Linux** (Debian, Ubuntu) | [RavenBrowser-linux-amd64.deb](https://github.com/Jormungandr54/RavenBrowser/releases/latest/download/RavenBrowser-linux-amd64.deb) |
| **macOS** (Apple Silicon) | [RavenBrowser-mac-arm64.dmg](https://github.com/Jormungandr54/RavenBrowser/releases/latest/download/RavenBrowser-mac-arm64.dmg) |

Older versions and release notes are on the [Releases page](https://github.com/Jormungandr54/RavenBrowser/releases). Only download Raven from there.

> **The builds are not code-signed yet**, so your system will warn you the first time:
>
> - **Windows**: "Windows protected your PC". Click **More info → Run anyway**.
> - **macOS**: open **System Settings → Privacy & Security** and click **Open Anyway**. If macOS says the app "is damaged", run `xattr -dr com.apple.quarantine /Applications/RavenBrowser.app` in Terminal.
> - **Linux AppImage**: make the file executable (`chmod +x RavenBrowser-linux-x86_64.AppImage`) and run it.
>
> Raven updates itself on Windows and Linux and checks every update against its SHA-512 checksum. On macOS, download new versions by hand. See [SECURITY.md](SECURITY.md).

## Features

**Browsing.** Tabs, history (Ctrl+H), downloads panel, favorites bar, find in page, zoom, a start page with search, tasks, notes and recent pages. It reopens your tabs where you left off, and unused tabs sleep after 15 minutes to save memory.

**Privacy.** No telemetry. Ads and trackers are blocked on your computer (EasyList, EasyPrivacy and uBlock Origin lists). Cookie banners are rejected automatically, also inside frames. HTTPS-first, website permissions denied by default, and Global Privacy Control headers. The shield in the toolbar shows what was blocked on each page, and the privacy report shows it for every site.

**AI assistant.** Choose Claude, DeepSeek or Gemini. Raven can explain the page or act in the browser for you: open pages, click, type, fill forms and scroll. It saves tokens by sending page text only when needed.

**Extensions and accounts.** Install most Chrome extensions straight from the Chrome Web Store. Google sign-in works, and you can see which services you're signed in to.

**Passwords.** Raven offers to save logins, encrypts them with your system's keychain, and keeps them on your computer.

**Make it yours.** Start page layout and background, theme, accent color, homepage, search engine, the assistant's corner, AI model and instructions.

**Your language.** 27 languages, from Catalan, Basque and Aranese to Chinese, Hindi and Arabic. Raven follows your computer's language, or pick one in Settings.

<details>
<summary><b>Keyboard shortcuts</b></summary>

`Ctrl` is `Cmd` on macOS.

| Keys | Action |
|---|---|
| Ctrl+T / Ctrl+W / Ctrl+Shift+T | New tab / close tab / reopen closed tab |
| Ctrl+N | New window (or drag a tab out of the tab bar) |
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

</details>

## AI setup

Open **Settings → AI assistant**, choose a provider and model, and paste your API key (or just paste the key in Raven's chat). Keys come from [console.anthropic.com](https://console.anthropic.com) (Claude), [platform.deepseek.com](https://platform.deepseek.com) (DeepSeek) or [aistudio.google.com](https://aistudio.google.com) (Gemini). The key is encrypted with your system's keychain and is only sent to that provider.

## Building from source

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
npm run dev     # run with hot reload
npm run dist    # installers for your OS into dist/ (dist:win, dist:linux, dist:mac for a specific one)
```

Want to change something? [CONTRIBUTING.md](CONTRIBUTING.md) explains how Raven is built and how to test it.

## Credits

Made by Majesty.

## License

[GNU AGPL-3.0](LICENSE)
