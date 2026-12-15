// POST /api/search  { q }  ->  web results (DuckDuckGo), with ads removed
import { parseHTML } from "linkedom";
import { safeFetch, decode, ShieldError } from "../lib/net.js";
import { match } from "../lib/blocklist.js";
import { json, body, fail } from "../lib/http.js";

export async function POST(request) {
  try {
    const { q } = await body(request);
    const query = String(q || "").trim().slice(0, 500);
    if (!query) throw new ShieldError("bad-url", "Type something to search for.");
    const r = await safeFetch("https://html.duckduckgo.com/html/?q=" + encodeURIComponent(query), { types: ["text/html"] });
    const { document } = parseHTML(decode(r.body, r.res.headers.get("content-type")));
    const results = [];
    let adsRemoved = 0;
    for (const el of document.querySelectorAll(".result")) {
      if (el.classList.contains("result--ad") || el.querySelector(".badge--ad")) { adsRemoved++; continue; }
      const a = el.querySelector("a.result__a");
      if (!a) continue;
      let href = a.getAttribute("href") || "";
      try {
        const u = new URL(href, "https://duckduckgo.com");
        href = u.searchParams.get("uddg") || u.href; // unwrap DuckDuckGo's redirect link
      } catch { continue; }
      if (!/^https?:\/\//.test(href) || match(href) || /duckduckgo\.com\/y\.js/.test(href)) { adsRemoved++; continue; }
      results.push({
        url: href.replace(/^http:/, "https:"),
        title: a.textContent.trim(),
        snippet: el.querySelector(".result__snippet")?.textContent.trim() || "",
      });
      if (results.length >= 20) break;
    }
    if (!results.length && /anomaly|captcha/i.test(document.body?.textContent || "")) {
      throw new ShieldError("failed", "Search is busy right now. Try again in a moment.");
    }
    return json({ q: query, results, adsRemoved });
  } catch (e) {
    return fail(e);
  }
}
