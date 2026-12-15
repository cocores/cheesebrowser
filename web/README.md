# Shield on the web (Vercel)

Shield as a website: a private, ad-free reader browser. You type an address. A Vercel function fetches the page, removes ads, trackers, scripts, pop-ups and tracking pixels, and shows a clean reader view. Images come through Shield too, so the site never sees your IP address, cookies or browser.

## Deploy to Vercel

1. In Vercel, choose **Add New → Project** and import this GitHub repo.
2. Leave **Framework Preset** on **Other**. **Root Directory** can be left blank (the repo root's `vercel.json` and `api/` point to `web/`) or set to `web`; both work. No environment variables are needed.
3. Deploy.

Or use the CLI from this folder: `npx vercel` (preview) or `npx vercel --prod`.

## Run locally

```sh
cd web
npm install
npm run dev     # http://localhost:3000 (a small stand-in for `vercel dev`)
npm test        # block list, address checks, and the HTML sanitizer
```

## How it works

| Path | What it does |
|---|---|
| `public/` | The browser UI: address bar, back and forward, reader view, search results, privacy report, erase button |
| `api/read.js` | `POST {url}`: fetches the page and returns a clean reader view and a privacy report |
| `api/search.js` | `POST {q}`: DuckDuckGo results with ads removed |
| `api/img.js` | `GET ?u=`: image proxy, so sites never see the reader |
| `api/check.js` | `POST {url}`: is this address on the block list? |
| `lib/blocklist.js` | The same 63 rules as the iPhone and desktop apps (a test fails if they drift) |
| `lib/net.js` | Safe fetching: HTTPS only, public hosts only (no private or internal IPs, each redirect re-checked), size and time limits, no cookies sent |
| `lib/read.js` | Builds the report from the original page, extracts the article with Mozilla Readability, then sanitizes it with an allowlist |

Privacy and safety details:
- Addresses are sent to the API in POST bodies, not URLs, so they stay out of request logs. In the browser, the address is kept out of the URL bar, so your browser's history only shows Shield's home page.
- The page's Content-Security-Policy allows only Shield's own scripts and images. Even if the sanitizer missed something, page code couldn't run and outside images couldn't load.
- Nothing is stored on the server. The erase button clears Shield's in-memory pages and cuts off back/forward history.

## Limits

- It's a reader, not a full browser: logins, forms, video and interactive sites don't work. The footer links to the original page.
- Some sites refuse requests from cloud servers. Shield shows an error page for those.
- Image addresses appear in Vercel's request logs, because `/api/img` takes the image URL in its query string. Page addresses don't.
- Anyone with the link can use the deployment to fetch pages. Before sharing it widely, add a Vercel Firewall rate-limit rule on `/api/*`.
