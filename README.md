# RavenBrowser

> Still in construction.

A light desktop browser built to help you get more done on your computer, with **no data collection**. It rejects cookie banners for you automatically, and it has an AI assistant (shown as a character in the corner of the screen) that can explain what you're looking at or do work for you. It's open source, so you can customize whatever you need.

Runs on **Windows** and **Linux**, and on **macOS** (unsigned builds for now).

## Features (current state)

| Feature | Status |
|---|---|
| Tabs, address bar, back/forward/reload | ✅ basic |
| Privacy defaults: permissions denied by default, Global Privacy Control + DNT headers, no telemetry | ✅ |
| Automatic cookie-banner rejection (known consent platforms + multilingual text matching) | ✅ first version |
| AI assistant with switchable providers (Claude built in) | ✅ chat with page context |
| Assistant character in the bottom corner | 🟡 placeholder; 3D model planned |
| Customization: theme, accent color, homepage, search engine, assistant corner, AI model and instructions | ✅ |

## Development

Requirements: [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
npm run dev        # start with hot reload
npm run typecheck  # TypeScript checks
npm run build      # production build into out/
npm run dist       # installers for the current OS into dist/
```

`npm run dist:win`, `dist:linux` and `dist:mac` build for a specific OS. Building for macOS only works on a Mac.

### AI setup

Open **Settings (⚙) → AI assistant**, choose a provider and model, and paste your API key. The key is encrypted with your operating system's keychain and is only ever sent to that provider. For development you can instead set `ANTHROPIC_API_KEY` (see `.env.example`).

## Project layout

```
src/
  main/              Electron main process
    index.ts         app start-up, window
    browser/tabs.ts  tabs (one WebContentsView per tab)
    assistant.ts     the transparent overlay the assistant lives in
    privacy/         session hardening (permissions, GPC/DNT headers)
    ai/              AI providers: provider.ts (interface), claude.ts, index.ts (registry)
    settings/        settings + encrypted API keys
    ipc.ts           messages between the UI and the main process
  preload/
    ui.ts            `window.raven` API for Raven's own UI
    page.ts          runs inside every website: cookie-banner rejection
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
