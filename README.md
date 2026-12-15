# Shield

A private browser that blocks ads and trackers, forces HTTPS, and lets you erase all browsing data in one tap. It has an iPhone app, a desktop app, and a web version.

## Contents

- `web/` — Shield on the web, deployable to Vercel (Root Directory `web`): a Vercel function fetches pages and shows them as a clean reader view without ads, trackers or scripts. See `web/README.md`.
- `desktop/` — Shield for desktop (Electron): real tabbed browser with the same ad/tracker blocking, HTTPS-only mode, in-memory private session and erase button. See `desktop/README.md`.
- `prototype/index.html` — interactive web test build of Shield (moved from the "Shield" Claude artifact). Open it in a browser to try the address bar, sample sites with ads, the ad-shield toggle, the privacy report and the block-list tester. Live search/reader mode only works when the page runs inside Claude.

The block list and address logic in the prototype mirror `AdBlocker.swift` and `BrowserModel.url(for:)` from the iOS app.
