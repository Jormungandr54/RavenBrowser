# What's new in each version

Downloads for every version are on the [Releases page](https://github.com/Jormungandr54/RavenBrowser/releases).

## Next version (in progress)

- **Workspace window.** Your notes as cards or as a graph, with a formatted preview. Markdown files in a folder you choose, with search and [[links]] between them; Obsidian can open the same folder.
- **Remember this site.** Save a site with topics and the start page suggests it when your search matches.
- **Split view.** Right-click a tab and choose **Show beside current tab**; drag the divider to resize.
- **Tab groups.** Right-click a tab to group it; click the group label to collapse it or drag it to move the whole group, right-click it to rename, recolor or close it.
- **Several windows.** Ctrl+N opens one; drag a tab out of the tab bar to give it its own window, or onto another window to move it there. A card follows the cursor while you drag it out.
- Drag tabs along the strip to reorder them.
- Google sign-in asks for your password instead of a passkey or security key.

## 1.2.1 (December 3, 2026)

- Fixed: images can be saved from the right-click menu (**Save image as…**).

## 1.2.0 (December 3, 2026)

The updated and more secure definitive edition.

- **A short tour on first install** shows the address bar, the privacy shield, favorites, Settings, the language menu and the assistant. It disappears once you finish or skip it; replay it from **Settings → Show the tour again**.
- **Start page backgrounds.** Choose one in **Settings → Appearance**: none (the plain look, no extra memory), five built-in color backgrounds, or your own picture (made smaller when you pick it, loaded only while the start page is open).
- **The tabs you used last are underlined**, the most recent one strongest, so you can find where you were.
- **Drag a link or an image onto the tab strip** to open it in a new tab.
- The tour's first card speaks English and Catalan side by side and lets you choose the language before anything else.
- Fixed: the address bar kept the old text after switching tabs, and Settings stayed open when you opened a new tab.
- **Safer assistant:** it now asks before clicking "buy", "send" or "delete" buttons in all of Raven's languages, not only English, Spanish and Catalan.
- Fixed: some assistant and error messages appeared in English in other languages.
- **Arrange the start page.** Press **Customize** to move the clock, search, favorites and cards around a grid, change their width or hide them.
- **Settings has a submenu**, so you can go straight to what you are looking for.
- Fixed: the cookie banner on Google Search is now rejected.
- The start page and **Settings → About** show who made Raven.
- Fixed: after **Restart** installs an update, Raven opens again by itself.
- **What's new after an update.** The first time a new version opens, a short note under the toolbar says what changed. It shows once per version; turn it off in **Settings → Appearance**.

## 1.1.0 (December 3, 2026)

- **Raven speaks your language.** 27 languages: English, Spanish (Spain and Latin America), Catalan, Basque, Aranese, French, Chinese, Hindi, Arabic, Portuguese (Brazil), Bengali, Russian, Japanese, German, Indonesian, Korean, Italian, Turkish, Urdu, Vietnamese, Polish, Dutch, Persian, Ukrainian, Thai and Swahili. Raven uses your computer's language, or you can pick one in **Settings → Appearance → Language**. Arabic, Urdu and Persian are shown right to left.
- **The assistant's replies are in the right order.** When Raven used the browser (reading a page, clicking), the text written before and after each action got mixed into one bubble. Each step now appears in order, and the last line no longer hides at the bottom of a full chat.
- **Fewer tokens.** Old page reads are cleared from the conversation sooner, and new installs use Claude Sonnet 5.5 by default (half the price of Opus, reliable on browsing tasks; change it in Settings). The token counter shows full-price tokens; cheap cached ones are in its tooltip.
- **macOS:** the app is signed (ad hoc), so it opens on Apple Silicon Macs instead of being reported as damaged.
- Fixed: the assistant's suggestion buttons sent their text without the first word.

## 1.0.2 (December 2, 2026)

- Direct download links for Windows, Linux and macOS in the README.
- Shorter README, with help for the "unknown publisher" warnings on each system.

## 1.0.1 (December 2, 2026)

Safer by default:

- Seeing a saved password asks for Windows Hello, Touch ID or your system password, and logins are only filled into fields you can see.
- Before Raven installs an extension, it shows what that extension can do and checks its signature.
- The assistant asks before risky actions (buying, sending, deleting...) and ignores instructions hidden in web pages.
- Websites can only open popups, new tabs or apps like your email app right after you click.
- Settings are checked before they are saved or loaded.
- Safer build and release process.

## 1.0.0 (December 1, 2026)

The first version:

- Tabs, history, downloads, favorites bar, find in page, zoom, and a start page with search, tasks, notes and recent pages.
- Reopens your tabs where you left off; unused tabs sleep to save memory.
- Ad and tracker blocking, automatic cookie-banner rejection, HTTPS-first, and a privacy report.
- Password manager, encrypted with your system's keychain.
- Most Chrome extensions, installed straight from the Chrome Web Store.
- AI assistant (Claude, DeepSeek or Gemini) that can explain pages and act in the browser for you.
- Automatic, verified updates on Windows and Linux.
