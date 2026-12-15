# Shield for desktop

A private desktop browser (Mac, Windows, Linux) built with Electron. Same idea as the iPhone app and `../prototype`.

## Run it

```sh
cd desktop
npm install
npm start
```

Build installers (`.dmg`, `.exe`, `.AppImage`) with `npm run dist`. They land in `desktop/dist/`.

## What it does

- **Blocks ads and trackers**: the same 63-domain list as `AdBlocker.swift` (`src/blocklist.js`). Any request to those domains, or their subdomains, is cancelled.
- **HTTPS only**: every `http://` request is upgraded. If a site has no secure version, Shield shows an error page and doesn't load it. `localhost` is the only exception.
- **Nothing saved to disk**: browsing runs in an in-memory session. Quitting erases everything.
- **Erase button (flame)**: closes every tab and clears cookies, cache, logins and history right away.
- **Third-party cookies stripped**: other sites embedded in a page can't set or read cookies.
- **Pop-ups blocked**: `window.open` pop-ups are stopped. Links meant to open a new tab still do.
- **Privacy report**: side panel with the blocked requests, other sites the page contacted, and an address checker.
- **Other protections**: sends Global Privacy Control and Do Not Track. Camera, microphone, location and notification requests are denied.
- **Browsing**: tabs, back and forward, zoom, and a right-click menu.

Searches go to DuckDuckGo.

## Shortcuts

| | Mac | Windows / Linux |
|---|---|---|
| New tab / close tab | ⌘T / ⌘W | Ctrl+T / Ctrl+W |
| Address bar | ⌘L | Ctrl+L |
| Back / forward | ⌘[ / ⌘] | Ctrl+[ / Ctrl+] |
| Next / previous tab | Ctrl+Tab / Ctrl+Shift+Tab | same |
| Privacy report | ⌘⇧P | Ctrl+Shift+P |
| Toggle ad blocking | ⌘⇧B | Ctrl+Shift+B |
| Erase everything | ⌘⇧⌫ | Ctrl+Shift+Backspace |

## Test

`npm run smoke` drives the real app and checks loading, blocking, the HTTPS upgrade, search and tabs. Screenshots go to `test/out/`. On Linux without a display, wrap it in `xvfb-run -a`.
