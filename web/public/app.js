const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const view = $("view"), urlIn = $("url");

const LOCK = '<rect x="5" y="11" width="14" height="10" rx="2" fill="currentColor"/><path d="M8 11V8a4 4 0 018 0v3" stroke="currentColor" stroke-width="2" fill="none"/>';
const SEARCH = '<circle cx="11" cy="11" r="6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M20 20l-4.5-4.5" stroke="currentColor" stroke-width="2"/>';
const WARN = '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 8v5M12 16v.5" stroke="currentColor" stroke-width="2"/>';
const SHIELD_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M12 8v5M12 16v.5"/></svg>';

/* ---------- State ----------
   Addresses are kept in history.state, never in the page URL, so the browser's own
   history only ever shows Shield's home page, not what you read. */
let idx = 0, maxIdx = 0, current = null, report = null, panelOpen = false, loadToken = 0;
let gen = sessionStorage.getItem("shield-gen") || String(Date.now());
sessionStorage.setItem("shield-gen", gen);
const cache = new Map();

/* Same address logic as the iOS app (BrowserModel.url(for:)) */
function resolve(text) {
  text = text.trim();
  if (!text) return null;
  if (!text.includes(" ") && text.includes(".")) {
    let a = text;
    if (/^http:\/\//i.test(a)) a = "https://" + a.slice(7);
    else if (!/^https:\/\//i.test(a)) a = "https://" + a;
    try { const u = new URL(a); if (u.hostname.includes(".")) return { url: u.href }; } catch {}
  }
  return { q: text };
}

function go(nav) {
  if (!nav) return show(null);
  idx++; maxIdx = idx;
  history.pushState({ i: idx, gen, nav }, "", "/");
  show(nav);
}

window.addEventListener("popstate", (e) => {
  const s = e.state;
  if (!s || s.gen !== gen) { idx = 0; maxIdx = 0; return show(null); } // from before an erase
  idx = s.i;
  show(s.nav);
});

/* ---------- API ---------- */
async function api(path, data) {
  const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
  let j = null;
  try { j = await r.json(); } catch {}
  if (!r.ok || !j) throw (j && j.error) || { kind: "failed", message: "Shield's server didn't answer. Try again." };
  return j;
}

/* ---------- Rendering ---------- */
async function show(nav, { fresh = false } = {}) {
  current = nav;
  report = null;
  const token = ++loadToken;
  ui();
  if (!nav) { view.innerHTML = startPage(); urlIn.value = ""; ui(); $("startIn")?.focus(); return; }

  urlIn.value = nav.url || nav.q;
  const key = nav.url ? "u:" + nav.url : "q:" + nav.q;
  if (!fresh && cache.has(key)) { render(nav, cache.get(key)); return; }

  progress(true);
  try {
    const data = nav.url ? await api("/api/read", { url: nav.url }) : await api("/api/search", { q: nav.q });
    if (token !== loadToken) return;
    cache.set(key, data);
    if (cache.size > 30) cache.delete(cache.keys().next().value);
    render(nav, data);
  } catch (err) {
    if (token !== loadToken) return;
    view.innerHTML = errorPage(nav, err);
    ui();
  } finally {
    if (token === loadToken) progress(false);
  }
}

function render(nav, data) {
  if (nav.q) {
    view.innerHTML = searchPage(data);
  } else {
    report = data.report;
    if (data.url !== nav.url) { nav.url = data.url; history.replaceState({ i: idx, gen, nav }, "", "/"); }
    urlIn.value = data.url;
    view.innerHTML = readerPage(data);
    document.title = data.title ? `${data.title} · Shield` : "Shield";
  }
  view.scrollTop = 0;
  view.focus({ preventScroll: true });
  ui();
}

function startPage() {
  document.title = "Shield";
  return `<div class="start"><main>
  <svg class="logo" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/></svg>
  <h1>Shield</h1><p>Private. Encrypted. No ads.</p>
  <form id="startForm"><input id="startIn" type="text" enterkeyhint="search" spellcheck="false" autocapitalize="off" placeholder="Search or enter a website" aria-label="Search or enter a website" autocomplete="off"></form>
  <ul><li>Ads, trackers and scripts removed</li><li>Sites never see your IP or cookies</li><li>HTTPS only</li><li>Nothing stored</li></ul>
  </main></div>`;
}

function searchPage(d) {
  document.title = `${d.q} · Shield`;
  return `<div class="results"><p class="small">Results for “${esc(d.q)}”${d.adsRemoved ? ` · ${d.adsRemoved} ads removed` : ""}</p>
  ${d.results.length ? d.results.map((r) => `<div class="res"><div class="u">${esc(r.url.replace(/^https:\/\//, ""))}</div>
    <a href="/?url=${encodeURIComponent(r.url)}" rel="noreferrer">${esc(r.title)}</a><p>${esc(r.snippet)}</p></div>`).join("")
    : `<p>No results.</p>`}</div>`;
}

function readerPage(d) {
  const host = new URL(d.url).hostname.replace(/^www\./, "");
  const date = d.published && !isNaN(Date.parse(d.published)) ? new Date(d.published).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : "";
  // d.html was sanitized on the server (allowlist of tags, no scripts or event handlers),
  // and the page's Content-Security-Policy blocks scripts and outside images regardless.
  return `<article class="reader">
    <div class="meta">${esc(d.siteName || host)}</div>
    ${d.title && !(d.mode === "page" && d.html.includes("<h1")) ? `<h1 class="title">${esc(d.title)}</h1>` : ""}
    ${d.byline || date ? `<p class="by">${esc([d.byline, date].filter(Boolean).join(" · "))}</p>` : ""}
    <div class="body">${d.html}</div>
    <p class="orig">${d.mode === "article" ? "Reader view" : "Simplified page"} of <a href="${esc(d.url)}" target="_blank" rel="noopener noreferrer">${esc(d.url)}</a>. Open the original only if you need its full layout; it will load with its ads and trackers.</p>
  </article>`;
}

function errorPage(nav, e) {
  const t = { blocked: "This address is blocked", unsupported: "Shield can't show this file", "bad-url": "Can't open this address", "too-big": "This page is too large" }[e.kind] || "Can't open this page";
  let p = esc(e.message || "Something went wrong.");
  if (e.kind === "blocked") p = `Shield blocks ${esc(new URL(e.url || nav.url).hostname)} because it matches the <b>${esc(e.rule)}</b> rule.`;
  const orig = e.kind === "unsupported" && /^https:\/\//.test(e.url || "") ? `<a class="btn alt" href="${esc(e.url)}" target="_blank" rel="noopener noreferrer">Open the file directly</a>` : "";
  const retry = e.kind === "blocked" || e.kind === "bad-url" ? "" : `<button class="btn" id="retry">Try again</button>`;
  return `<div class="msg">${SHIELD_SVG}<h1>${t}</h1><p>${p}</p><div class="row">${retry}${orig}</div></div>`;
}

function ui() {
  $("back").disabled = idx <= 0;
  $("fwd").disabled = idx >= maxIdx;
  const n = report ? report.blocked.length + report.imagesBlocked : 0;
  $("badge").textContent = n || "";
  $("report").title = n ? `${n} ads and trackers blocked` : "Privacy report";
  $("lock").innerHTML = !current || current.q ? SEARCH : view.querySelector(".msg") ? WARN : LOCK;
  $("report").classList.toggle("on", panelOpen);
  $("panel").hidden = !panelOpen;
  if (panelOpen) renderPanel();
}

function renderPanel() {
  const r = report;
  $("pHost").textContent = current?.url ? new URL(current.url).hostname : current?.q ? "Search results" : "No page open";
  $("sPage").textContent = r ? r.blocked.length + r.imagesBlocked : 0;
  $("sScripts").textContent = r ? r.scriptsRemoved : 0;
  $("sCookies").textContent = r ? r.cookiesStopped : 0;
  $("blockedList").innerHTML = r && r.blocked.length
    ? r.blocked.map((x) => `<div class="li"><code>${esc(x.url.length > 140 ? x.url.slice(0, 140) + "…" : x.url)}</code><span class="small">${esc(x.rule)} rule · ${esc(x.type)}</span></div>`).join("")
    : `<p class="small">Nothing on the block list.</p>`;
  $("thirdList").innerHTML = r && r.thirdParty.length
    ? r.thirdParty.map((h) => `<div class="li"><code>${esc(h)}</code></div>`).join("") + `<p class="small">Shield didn't contact these either: it only loads the page text and its images.</p>`
    : `<p class="small">None.</p>`;
}

function progress(on) {
  const p = $("prog");
  if (on) { p.className = ""; void p.offsetWidth; p.className = "loading"; }
  else p.className = "done";
}

let toastT;
function toast(t) {
  const e = $("toast");
  e.textContent = t; e.classList.add("show");
  clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove("show"), 2200);
}

/* ---------- Events ---------- */
$("addr").addEventListener("submit", (e) => { e.preventDefault(); const n = resolve(urlIn.value); if (n) { urlIn.blur(); go(n); } });
urlIn.addEventListener("focus", () => urlIn.select());
urlIn.addEventListener("keydown", (e) => { if (e.key === "Escape") { urlIn.value = current?.url || current?.q || ""; urlIn.blur(); } });
$("back").onclick = () => history.back();
$("fwd").onclick = () => history.forward();
$("reload").onclick = () => show(current, { fresh: true });
$("report").onclick = $("closePanel").onclick = () => { panelOpen = !panelOpen; ui(); };
$("burn").onclick = () => {
  if (!confirm("Erase everything?\n\nClears every page Shield has kept in memory and cuts off back/forward history.")) return;
  cache.clear();
  gen = String(Date.now());
  sessionStorage.setItem("shield-gen", gen);
  idx = maxIdx = 0;
  history.replaceState({ i: 0, gen, nav: null }, "", "/");
  panelOpen = false;
  show(null);
  toast("Browsing data erased");
};

view.addEventListener("submit", (e) => {
  if (e.target.id !== "startForm") return;
  e.preventDefault();
  go(resolve($("startIn").value));
});
view.addEventListener("click", (e) => {
  if (e.target.id === "retry") return show(current, { fresh: true });
  const a = e.target.closest("a[href]");
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const href = a.getAttribute("href");
  if (!href.startsWith("/?url=")) return;
  e.preventDefault();
  if (a.hasAttribute("data-blocked")) return toast("That link goes to a tracker, so it's blocked");
  go({ url: new URLSearchParams(href.slice(1)).get("url") });
});

$("tform").addEventListener("submit", async (e) => {
  e.preventDefault();
  const v = $("tin").value.trim();
  if (!v) return;
  try {
    const { rule } = await api("/api/check", { url: v });
    $("tout").textContent = rule ? `Blocked — matches the ${rule} rule` : "Allowed — not on the block list";
  } catch { $("tout").textContent = "Couldn't check right now."; }
});

document.addEventListener("keydown", (e) => {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === "l") { e.preventDefault(); urlIn.focus(); }
  else if (e.altKey && e.key === "ArrowLeft") history.back();
  else if (e.altKey && e.key === "ArrowRight") history.forward();
});

/* ---------- Start ----------
   A shared link like /?url=… or /?q=… opens that page, then the address is scrubbed from the URL. */
{
  const p = new URLSearchParams(location.search);
  const nav = p.get("url") ? { url: p.get("url") } : p.get("q") ? { q: p.get("q") } : null;
  const s = history.state;
  if (!nav && s && s.gen === gen) { idx = s.i; maxIdx = s.i; show(s.nav); }
  else { history.replaceState({ i: 0, gen, nav }, "", "/"); show(nav); }
}
