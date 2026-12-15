// Turns a fetched page into Shield's clean reader view plus a privacy report.
import { parseHTML } from "linkedom";
import { Readability } from "@mozilla/readability";
import { DOMAINS, match, hostOf, siteOf } from "./blocklist.js";

const KEEP = new Set(("a abbr article aside b bdi bdo blockquote br caption cite code col colgroup dd del details dfn div dl dt em " +
  "figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i img ins kbd li main mark ol p pre q s samp section small span " +
  "strong sub summary sup table tbody td tfoot th thead time tr u ul var wbr").split(" "));
const DROP = new Set(("script style noscript iframe frame frameset object embed applet form input button select textarea " +
  "option svg math canvas video audio source track template link meta base head title nav dialog portal").split(" "));
const ATTRS = { a: ["href", "title"], img: ["src", "alt", "title", "width", "height"], td: ["colspan", "rowspan"],
  th: ["colspan", "rowspan", "scope"], col: ["span"], colgroup: ["span"], ol: ["start", "reversed"], time: ["datetime"],
  abbr: ["title"], blockquote: [], q: [], details: ["open"] };

const abs = (href, base) => { try { return new URL(href, base); } catch { return null; } };

/** Builds the report from the original page, before anything is removed. */
function scan(document, pageUrl) {
  const blocked = [], third = new Set(), seen = new Set();
  const site = siteOf(hostOf(pageUrl));
  const add = (url, type) => {
    const u = abs(url, pageUrl);
    if (!u || !/^https?:$/.test(u.protocol)) return;
    const rule = match(u.href);
    if (rule) {
      const key = type + u.href;
      if (!seen.has(key)) { seen.add(key); blocked.push({ url: u.href, rule, type }); }
    } else if (siteOf(u.hostname) !== site) third.add(u.hostname);
  };
  for (const el of document.querySelectorAll("script[src]")) add(el.getAttribute("src"), "script");
  for (const el of document.querySelectorAll("iframe[src], frame[src]")) add(el.getAttribute("src"), "frame");
  for (const el of document.querySelectorAll("img[src]")) add(el.getAttribute("src"), "image");
  for (const el of document.querySelectorAll("link[href]")) add(el.getAttribute("href"), (el.getAttribute("rel") || "link").toLowerCase());
  for (const el of document.querySelectorAll("video[src], audio[src], source[src], embed[src], object[data]")) add(el.getAttribute("src") || el.getAttribute("data"), "media");
  // Trackers are often loaded by inline scripts (tag managers, pixels): look for their domains.
  for (const el of document.querySelectorAll("script:not([src])")) {
    const text = el.textContent || "";
    for (const d of DOMAINS) {
      if (text.includes(d) && !seen.has("inline" + d)) { seen.add("inline" + d); blocked.push({ url: `${d} (inline script)`, rule: d, type: "inline script" }); }
    }
  }
  return { blocked, thirdParty: [...third].sort(), scriptsRemoved: document.querySelectorAll("script").length };
}

function bestImageSrc(img) {
  const cands = [img.getAttribute("src"), img.getAttribute("data-src"), img.getAttribute("data-lazy-src"), img.getAttribute("data-original")];
  const srcset = img.getAttribute("srcset") || img.getAttribute("data-srcset");
  if (srcset) {
    // Pick the largest candidate up to ~1600w.
    const parts = srcset.split(",").map((p) => p.trim().split(/\s+/)).filter((p) => p[0]);
    parts.sort((a, b) => (parseInt(b[1]) || 0) - (parseInt(a[1]) || 0));
    cands.unshift((parts.find((p) => (parseInt(p[1]) || 0) <= 1600) || parts[parts.length - 1] || [])[0]);
  }
  return cands.find((s) => s && !s.startsWith("data:")) || null;
}

/** Allowlist sanitizer: only harmless tags and attributes survive; links and images are rewritten. */
function sanitize(root, base, stats) {
  const walk = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 8) { child.remove(); continue; } // comments
      if (child.nodeType !== 1) continue;
      const tag = child.tagName.toLowerCase();
      if (DROP.has(tag)) { child.remove(); continue; }
      if (tag === "picture") { // keep only the <img>
        const img = child.querySelector("img");
        if (img) child.replaceWith(img); else child.remove();
        if (img) walkOne(img);
        continue;
      }
      if (!KEEP.has(tag)) { // unknown element: keep its children, drop the wrapper
        walk(child);
        child.replaceWith(...child.childNodes);
        continue;
      }
      walkOne(child);
    }
  };
  const walkOne = (el) => {
    const tag = el.tagName.toLowerCase();
    let src = null;
    if (tag === "img") src = bestImageSrc(el);
    const allowed = ATTRS[tag] || [];
    for (const { name } of [...el.attributes]) if (!allowed.includes(name)) el.removeAttribute(name);

    if (tag === "a") {
      const href = el.getAttribute("href");
      const u = href && !href.startsWith("#") ? abs(href, base) : null;
      if (u && /^https?:$/.test(u.protocol)) {
        u.protocol = "https:";
        el.setAttribute("href", "/?url=" + encodeURIComponent(u.href));
        el.setAttribute("rel", "noreferrer");
        if (match(u.href)) { el.setAttribute("data-blocked", ""); el.setAttribute("title", "Blocked tracker link"); }
      } else el.removeAttribute("href");
    }
    if (tag === "img") {
      const u = src && abs(src, base);
      const w = el.getAttribute("width"), h = el.getAttribute("height");
      if (!u || !/^https?:$/.test(u.protocol) || (w === "1" && h === "1")) { el.remove(); return; }
      if (match(u.href)) { stats.imagesBlocked++; el.remove(); return; }
      u.protocol = "https:";
      el.setAttribute("src", "/api/img?u=" + encodeURIComponent(u.href));
      el.setAttribute("loading", "lazy");
      el.setAttribute("referrerpolicy", "no-referrer");
      for (const a of ["width", "height"]) if (el.getAttribute(a) && !/^\d+$/.test(el.getAttribute(a))) el.removeAttribute(a);
    }
    walk(el);
  };
  walk(root);
  // Drop empty wrappers left behind by removed ads.
  for (const el of [...root.querySelectorAll("div, span, section, aside, figure, p, li")].reverse()) {
    if (!el.textContent.trim() && !el.querySelector("img, br, hr")) el.remove();
  }
}

export function readPage(html, pageUrl, { cookiesStopped = 0 } = {}) {
  const { document } = parseHTML(html);
  const baseHref = document.querySelector("base[href]")?.getAttribute("href");
  const base = (baseHref && abs(baseHref, pageUrl)?.href) || pageUrl;
  const report = { ...scan(document, pageUrl), cookiesStopped, imagesBlocked: 0 };
  const pageTitle = (document.querySelector("title")?.textContent || "").trim();
  const siteName = document.querySelector('meta[property="og:site_name"]')?.getAttribute("content") || hostOf(pageUrl).replace(/^www\./, "");

  let article = null;
  try { article = new Readability(document.cloneNode(true), { charThreshold: 300 }).parse(); } catch { article = null; }

  let contentHtml, mode;
  if (article && article.textContent && article.textContent.trim().length >= 300) {
    contentHtml = article.content;
    mode = "article";
  } else {
    contentHtml = document.body ? document.body.innerHTML : html;
    mode = "page";
  }
  const { document: out } = parseHTML(`<!doctype html><html><body><div id="r">${contentHtml}</div></body></html>`);
  const root = out.getElementById("r");
  sanitize(root, base, report);

  return {
    url: pageUrl,
    title: (article?.title || pageTitle || hostOf(pageUrl)).trim(),
    byline: article?.byline?.trim() || null,
    siteName: (article?.siteName || siteName || "").trim(),
    published: article?.publishedTime || null,
    mode,
    html: root.innerHTML,
    report,
  };
}
