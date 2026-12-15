const $ = (id) => document.getElementById(id);
const S = window.shield;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const mod = S.platform === "darwin" ? "⌘" : "Ctrl+";
if (S.platform === "darwin") document.body.classList.add("mac");
document.querySelectorAll("[title]").forEach((el) => (el.title = el.title.replace("Ctrl+", mod)));

let state = null;
let editing = false;

const LOCK_ON = '<rect x="5" y="11" width="14" height="10" rx="2" fill="currentColor"/><path d="M8 11V8a4 4 0 018 0v3" stroke="currentColor" stroke-width="2" fill="none"/>';
const LOCK_OFF = '<rect x="5" y="11" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 11V8a4 4 0 017.5-2" stroke="currentColor" stroke-width="2" fill="none"/>';
const SEARCH_ICON = '<circle cx="11" cy="11" r="6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M20 20l-4.5-4.5" stroke="currentColor" stroke-width="2"/>';
const WARN = '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 8v5M12 16v.5" stroke="currentColor" stroke-width="2"/>';
const RELOAD = "M20 11a8 8 0 10-2.3 5.7M20 5v6h-6";
const STOP = "M6 6l12 12M18 6L6 18";
const X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';

function render(s) {
  state = s;
  // Tabs
  $("tabs").innerHTML = s.tabs.map((t) => `
    <div class="tab${t.id === s.activeId ? " active" : ""}" role="tab" aria-selected="${t.id === s.activeId}" data-id="${t.id}" title="${esc(t.title)}">
      <span class="fav${t.loading ? " spin" : ""}">${!t.loading && t.favicon && t.favicon.startsWith("data:image/") ? `<img src="${esc(t.favicon)}" alt="">` : ""}</span>
      <span class="t">${esc(t.title)}</span>
      ${s.shieldOn && t.blocked ? `<span class="n" title="${t.blocked} blocked">${t.blocked}</span>` : ""}
      <button class="x" data-close="${t.id}" aria-label="Close tab">${X}</button>
    </div>`).join("");

  const c = s.current || {};
  $("back").disabled = !c.canBack;
  $("fwd").disabled = !c.canFwd;
  $("reloadPath").setAttribute("d", c.loading ? STOP : RELOAD);
  $("reload").setAttribute("aria-label", c.loading ? "Stop" : "Reload");
  if (!editing) $("url").value = c.url || "";
  $("lock").innerHTML = !c.url ? SEARCH_ICON : c.internal ? WARN : c.secure ? LOCK_ON : LOCK_OFF;

  const prog = $("prog");
  if (c.loading) { prog.className = "loading"; }
  else if (prog.className === "loading") { prog.className = "done"; }

  $("shieldBtn").classList.toggle("on", s.shieldOn);
  $("shX").setAttribute("d", s.shieldOn ? "M9 12l2 2 4-4" : "M9 9l6 6M15 9l-6 6");
  $("shieldBtn").title = (s.shieldOn ? "Ad blocking is on" : "Ad blocking is off") + ` (${mod}Shift+B)`;
  $("badge").textContent = s.shieldOn && c.blockedCount ? c.blockedCount : "";

  $("report").classList.toggle("on", s.panelOpen);
  $("panel").hidden = !s.panelOpen;
  if (s.panelOpen) renderPanel(s, c);
}

function renderPanel(s, c) {
  $("pHost").textContent = c.host || "New tab";
  $("sPage").textContent = c.blockedCount || 0;
  $("sSession").textContent = s.blockedSession;
  $("sCookies").textContent = c.cookiesStripped || 0;
  $("ruleCount").textContent = s.ruleCount;
  const b = c.blocked || [];
  $("blockedList").innerHTML = b.length
    ? b.map((x) => `<div class="row col"><code>${esc(x.url.length > 140 ? x.url.slice(0, 140) + "…" : x.url)}</code><span class="small">${esc(x.rule)} rule · ${esc(x.type)}</span></div>`).join("")
    : `<p class="small">${s.shieldOn ? "Nothing blocked yet." : "Ad blocking is off."}</p>`;
  const t = c.thirdParty || [];
  $("thirdList").innerHTML = t.length
    ? t.map((h) => `<div class="row"><code>${esc(h)}</code></div>`).join("")
    : `<p class="small">None.</p>`;
}

/* ---- Events ---- */
$("tabs").addEventListener("click", (e) => {
  const x = e.target.closest("[data-close]");
  if (x) { S.act("closeTab", +x.dataset.close); return; }
  const t = e.target.closest(".tab");
  if (t) S.act("activate", +t.dataset.id);
});
$("tabs").addEventListener("auxclick", (e) => {
  const t = e.target.closest(".tab");
  if (t && e.button === 1) S.act("closeTab", +t.dataset.id);
});
$("newTab").onclick = () => S.act("newTab");
$("back").onclick = () => S.act("back");
$("fwd").onclick = () => S.act("forward");
$("reload").onclick = () => S.act(state?.current?.loading ? "stop" : "reload");
$("shieldBtn").onclick = () => S.act("toggleShield");
$("burn").onclick = () => S.act("burn");
$("report").onclick = $("closePanel").onclick = () => S.act("togglePanel");

const url = $("url");
url.addEventListener("focus", () => { editing = true; url.select(); });
url.addEventListener("blur", () => { editing = false; if (state) url.value = state.current?.url || ""; });
url.addEventListener("keydown", (e) => { if (e.key === "Escape") { url.value = state?.current?.url || ""; url.blur(); } });
$("addr").addEventListener("submit", (e) => {
  e.preventDefault();
  const v = url.value.trim();
  if (!v) return;
  editing = false;
  url.blur();
  S.act("navigate", v);
});

$("tform").addEventListener("submit", async (e) => {
  e.preventDefault();
  const v = $("tin").value.trim();
  if (!v) return;
  const rule = await S.checkAddress(v);
  $("tout").textContent = rule ? `Blocked — matches the ${rule} rule` : "Allowed — not on the block list";
});

let toastT;
S.onToast((t) => {
  const el = $("toast");
  el.textContent = t;
  el.classList.add("show");
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove("show"), 2200);
});
S.onFocusAddress(() => { url.focus(); url.select(); });
S.onState(render);
