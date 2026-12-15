const { app, BrowserWindow, WebContentsView, session, ipcMain, Menu, clipboard, shell, dialog } = require("electron");
const path = require("path");
const { pathToFileURL } = require("url");
const { match, hostOf, siteOf, DOMAINS } = require("./blocklist");

const CHROME_H = 84;      // tab strip + toolbar, in px
const PANEL_W = 360;      // privacy report panel
const PAGES = path.join(__dirname, "pages");
const START_URL = pathToFileURL(path.join(PAGES, "start.html")).href;
const SEARCH = "https://duckduckgo.com/?q=";

let win = null;
let shieldSes = null;
let shieldOn = true;
let panelOpen = false;
let blockedSession = 0;
let nextId = 1;
const tabs = [];          // { id, view, blocked: [], thirdParty: Set, cookiesStripped, httpsUpgraded: Set }
let activeId = null;

const isLocal = (h) => h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h.endsWith(".localhost");
const pageUrl = (name, params) => {
  const u = pathToFileURL(path.join(PAGES, name));
  for (const [k, v] of Object.entries(params || {})) u.searchParams.set(k, v);
  return u.href;
};
const isInternal = (url) => url.startsWith(pathToFileURL(PAGES).href);

/* Same address logic as BrowserModel.url(for:) on iOS: anything that looks like a
   web address is opened over https, everything else is searched. */
function resolve(text) {
  text = text.trim();
  if (!text) return START_URL;
  if (/^localhost(:\d+)?(\/|$)/i.test(text)) return "http://" + text;
  if (!text.includes(" ") && (text.includes(".") || /^[a-z]+:\/\//i.test(text))) {
    let a = text;
    const l = a.toLowerCase();
    if (l.startsWith("http://")) a = "https://" + a.slice(7);
    else if (!/^[a-z]+:\/\//i.test(l)) a = "https://" + a;
    try {
      const u = new URL(a);
      if ((u.protocol === "https:" || (u.protocol === "http:" && isLocal(u.hostname))) && u.hostname) return u.href;
    } catch {}
  }
  return SEARCH + encodeURIComponent(text);
}

/* ---------- Privacy session: in memory only, never written to disk ---------- */
function setupSession() {
  shieldSes = session.fromPartition("shield"); // no "persist:" prefix = wiped on quit

  shieldSes.setPermissionRequestHandler((_wc, permission, cb) =>
    cb(["fullscreen", "clipboard-sanitized-write", "pointerLock"].includes(permission)));
  shieldSes.setPermissionCheckHandler((_wc, permission) =>
    ["fullscreen", "clipboard-sanitized-write"].includes(permission));

  shieldSes.webRequest.onBeforeRequest({ urls: ["<all_urls>"] }, (d, cb) => {
    const url = d.url;
    if (!/^https?:/.test(url)) return cb({});
    const tab = tabByWc(d.webContentsId);
    const h = hostOf(url);

    // HTTPS only: upgrade every plain-http request (local dev servers excepted).
    if (url.startsWith("http://") && !isLocal(h)) {
      if (tab && d.resourceType === "mainFrame") tab.httpsUpgraded.add(h);
      return cb({ redirectURL: "https://" + url.slice(7) });
    }

    const rule = shieldOn && match(url);
    if (rule) {
      blockedSession++;
      if (tab) {
        tab.blocked.push({ url, rule, type: d.resourceType });
        pushState();
      }
      return cb({ cancel: true });
    }
    if (tab && isThirdParty(tab, url)) tab.thirdParty.add(h);
    cb({});
  });

  // Global Privacy Control + strip cookies from third-party requests.
  shieldSes.webRequest.onBeforeSendHeaders({ urls: ["<all_urls>"] }, (d, cb) => {
    const headers = { ...d.requestHeaders, "Sec-GPC": "1", DNT: "1" };
    const tab = tabByWc(d.webContentsId);
    if (shieldOn && tab && d.resourceType !== "mainFrame" && isThirdParty(tab, d.url)) {
      for (const k of Object.keys(headers)) if (k.toLowerCase() === "cookie") delete headers[k];
    }
    cb({ requestHeaders: headers });
  });

  shieldSes.webRequest.onHeadersReceived({ urls: ["<all_urls>"] }, (d, cb) => {
    const tab = tabByWc(d.webContentsId);
    if (!shieldOn || !tab || d.resourceType === "mainFrame" || !isThirdParty(tab, d.url)) return cb({});
    const headers = { ...d.responseHeaders };
    let stripped = false;
    for (const k of Object.keys(headers)) if (k.toLowerCase() === "set-cookie") { delete headers[k]; stripped = true; }
    if (stripped) { tab.cookiesStripped++; pushState(); }
    cb({ responseHeaders: headers });
  });
}

function isThirdParty(tab, url) {
  const top = tab.view.webContents.getURL();
  const th = hostOf(top), h = hostOf(url);
  if (!th || !h || isInternal(top)) return false;
  return siteOf(th) !== siteOf(h);
}

const favCache = new Map();
async function faviconData(src) {
  if (favCache.has(src)) return favCache.get(src);
  try {
    const r = await shieldSes.fetch(src, { credentials: "omit" });
    const type = (r.headers.get("content-type") || "image/x-icon").split(";")[0];
    const buf = Buffer.from(await r.arrayBuffer());
    if (!r.ok || !type.startsWith("image/") || buf.length > 200_000) throw 0;
    const data = `data:${type};base64,${buf.toString("base64")}`;
    favCache.set(src, data);
    return data;
  } catch { return null; }
}

/* ---------- Tabs ---------- */
const tabByWc = (wcId) => tabs.find((t) => !t.view.webContents.isDestroyed() && t.view.webContents.id === wcId);
const tabById = (id) => tabs.find((t) => t.id === id);
const active = () => tabById(activeId);

function newTab(url = START_URL, { background = false } = {}) {
  const view = new WebContentsView({
    webPreferences: {
      session: shieldSes,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  view.setBackgroundColor("#ffffff");
  const tab = { id: nextId++, view, blocked: [], thirdParty: new Set(), cookiesStripped: 0, httpsUpgraded: new Set(), favicon: null, zoom: 0 };
  tabs.push(tab);
  const wc = view.webContents;

  const resetCounts = () => { tab.blocked = []; tab.thirdParty = new Set(); tab.cookiesStripped = 0; };
  wc.on("did-start-navigation", (_e, _url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace) { resetCounts(); tab.favicon = null; }
    pushState();
  });
  for (const ev of ["did-navigate", "did-navigate-in-page", "page-title-updated", "did-start-loading", "did-stop-loading"]) {
    wc.on(ev, pushState);
  }
  // Favicons are fetched through the private session and handed to the UI as data URLs,
  // so the browser chrome itself never talks to the network.
  wc.on("page-favicon-updated", async (_e, icons) => {
    const src = icons.find((u) => u.startsWith("https://") && !match(u));
    tab.favicon = null;
    if (!src) return pushState();
    tab.favicon = await faviconData(src);
    pushState();
  });

  // Start page form: start.html?q=... -> resolve as if typed in the address bar.
  wc.on("will-navigate", (e, url) => {
    if (isInternal(url)) {
      const q = new URL(url).searchParams.get("q");
      if (q !== null && url.startsWith(START_URL)) { e.preventDefault(); wc.loadURL(resolve(q)); }
    }
  });

  wc.on("did-fail-load", (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3 /* aborted */) return;
    const h = hostOf(url);
    let page;
    if (code === -20 /* ERR_BLOCKED_BY_CLIENT */) {
      page = pageUrl("error.html", { kind: "blocked", host: h, rule: match(url) || "" , url });
    } else if (tab.httpsUpgraded.has(h)) {
      page = pageUrl("error.html", { kind: "insecure", host: h, url });
    } else {
      page = pageUrl("error.html", { kind: "failed", host: h, url, desc });
    }
    wc.loadURL(page);
  });

  // Pop-ups: links that ask for a new tab open in one; window.open() pop-ups are blocked.
  wc.setWindowOpenHandler(({ url, disposition }) => {
    if (disposition === "foreground-tab" || disposition === "background-tab") {
      newTab(url, { background: disposition === "background-tab" });
    } else if (shieldOn) {
      toast("Pop-up window blocked");
    } else {
      newTab(url);
    }
    return { action: "deny" };
  });

  wc.on("context-menu", (_e, p) => contextMenu(tab, p));
  wc.on("before-input-event", (e, input) => handleKeys(e, input));

  win.contentView.addChildView(view);
  view.setVisible(false);
  wc.loadURL(url);
  if (!background) activate(tab.id);
  else pushState();
  return tab;
}

function activate(id) {
  const t = tabById(id);
  if (!t) return;
  activeId = id;
  for (const x of tabs) x.view.setVisible(x.id === id);
  layout();
  pushState();
  if (isInternal(t.view.webContents.getURL()) || t.view.webContents.getURL() === "") win.webContents.send("focus-address");
  else t.view.webContents.focus();
}

function closeTab(id) {
  const i = tabs.findIndex((t) => t.id === id);
  if (i < 0) return;
  const [t] = tabs.splice(i, 1);
  win.contentView.removeChildView(t.view);
  t.view.webContents.close();
  if (!tabs.length) { newTab(); return; }
  if (activeId === id) activate(tabs[Math.min(i, tabs.length - 1)].id);
  else pushState();
}

function layout() {
  if (!win) return;
  const [w, h] = win.getContentSize();
  const t = active();
  if (t) t.view.setBounds({ x: 0, y: CHROME_H, width: Math.max(0, w - (panelOpen ? PANEL_W : 0)), height: Math.max(0, h - CHROME_H) });
}

/* ---------- State for the UI ---------- */
let pushQueued = false;
function pushState() {
  if (pushQueued) return;
  pushQueued = true;
  setImmediate(() => {
    pushQueued = false;
    if (!win || win.isDestroyed()) return;
    layout(); // cheap, and catches size changes that fire no resize event (e.g. Linux menu bar)
    win.webContents.send("state", snapshot());
  });
}

function snapshot() {
  const t = active();
  const wc = t && t.view.webContents;
  const url = wc ? wc.getURL() : "";
  const internal = isInternal(url);
  let errorFor = null;
  if (internal) { try { errorFor = new URL(url).searchParams.get("url"); } catch {} }
  return {
    shieldOn,
    panelOpen,
    blockedSession,
    ruleCount: DOMAINS.length,
    activeId,
    tabs: tabs.map((x) => {
      const u = x.view.webContents.getURL();
      return {
        id: x.id,
        title: x.view.webContents.getTitle() || (isInternal(u) ? "New Tab" : u),
        favicon: x.favicon,
        loading: x.view.webContents.isLoading(),
        blocked: x.blocked.length,
      };
    }),
    current: t && {
      url: internal ? (errorFor || "") : url,
      secure: url.startsWith("https://"),
      internal,
      host: hostOf(internal ? errorFor || "" : url),
      canBack: wc.navigationHistory.canGoBack(),
      canFwd: wc.navigationHistory.canGoForward(),
      loading: wc.isLoading(),
      blocked: t.blocked.slice(-200),
      blockedCount: t.blocked.length,
      thirdParty: [...t.thirdParty].sort(),
      cookiesStripped: t.cookiesStripped,
    },
  };
}

function toast(text) { if (win) win.webContents.send("toast", text); }

/* ---------- Actions ---------- */
const actions = {
  navigate: (text) => { const t = active(); if (t) { t.view.webContents.loadURL(resolve(text)); t.view.webContents.focus(); } },
  back: () => active()?.view.webContents.navigationHistory.goBack(),
  forward: () => active()?.view.webContents.navigationHistory.goForward(),
  reload: () => active()?.view.webContents.reload(),
  stop: () => active()?.view.webContents.stop(),
  newTab: () => newTab(),
  closeTab: (id) => closeTab(id ?? activeId),
  activate: (id) => activate(id),
  toggleShield: () => {
    shieldOn = !shieldOn;
    toast(shieldOn ? "Ad blocking on" : "Ad blocking off");
    active()?.view.webContents.reload();
    pushState();
  },
  togglePanel: () => { panelOpen = !panelOpen; layout(); pushState(); },
  burn: async () => {
    const { response } = await dialog.showMessageBox(win, {
      type: "warning", buttons: ["Erase", "Cancel"], defaultId: 0, cancelId: 1,
      message: "Erase everything?", detail: "Closes all tabs and deletes cookies, cache, logins and history.",
    });
    if (response !== 0) return;
    await shieldSes.clearStorageData();
    await shieldSes.clearCache();
    await shieldSes.clearAuthCache();
    await shieldSes.clearHostResolverCache();
    favCache.clear();
    for (const t of [...tabs]) { win.contentView.removeChildView(t.view); t.view.webContents.close(); }
    tabs.length = 0;
    blockedSession = 0;
    newTab();
    toast("All tabs, cookies and site data erased");
  },
  checkAddress: (text) => {
    let v = String(text || "").trim();
    if (!v) return null;
    if (!/^[a-z]+:\/\//i.test(v)) v = "https://" + v;
    return match(v);
  },
  zoom: (dir) => {
    const t = active(); if (!t) return;
    t.zoom = dir === 0 ? 0 : Math.max(-5, Math.min(5, t.zoom + dir));
    t.view.webContents.setZoomLevel(t.zoom);
  },
  cycleTab: (dir) => {
    const i = tabs.findIndex((t) => t.id === activeId);
    if (i >= 0 && tabs.length > 1) activate(tabs[(i + dir + tabs.length) % tabs.length].id);
  },
};

ipcMain.on("action", (_e, name, arg) => actions[name]?.(arg));
ipcMain.handle("check-address", (_e, text) => actions.checkAddress(text));

/* ---------- Keyboard + menus ---------- */
// Page views swallow keys before the app menu sees them on some platforms, so handle the
// common shortcuts here too.
function handleKeys(e, input) {
  if (input.type !== "keyDown") return;
  const mod = process.platform === "darwin" ? input.meta : input.control;
  const k = input.key.toLowerCase();
  let hit = true;
  if (mod && k === "t") actions.newTab();
  else if (mod && k === "w") actions.closeTab();
  else if (mod && k === "l") win.webContents.send("focus-address");
  else if (mod && k === "r") actions.reload();
  else if (mod && k === "[") actions.back();
  else if (mod && k === "]") actions.forward();
  else if (input.control && k === "tab") actions.cycleTab(input.shift ? -1 : 1);
  else if (k === "f5") actions.reload();
  else hit = false;
  if (hit) e.preventDefault();
}

function contextMenu(tab, p) {
  const wc = tab.view.webContents;
  const items = [];
  if (p.linkURL) {
    items.push({ label: "Open Link in New Tab", click: () => newTab(p.linkURL, { background: true }) });
    items.push({ label: "Copy Link", click: () => clipboard.writeText(p.linkURL) });
    items.push({ type: "separator" });
  }
  if (p.selectionText) {
    items.push({ role: "copy" });
    items.push({ label: `Search for “${p.selectionText.slice(0, 30)}${p.selectionText.length > 30 ? "…" : ""}”`, click: () => newTab(resolve(p.selectionText)) });
    items.push({ type: "separator" });
  }
  if (p.isEditable) items.push({ role: "cut" }, { role: "copy" }, { role: "paste" }, { type: "separator" });
  items.push(
    { label: "Back", enabled: wc.navigationHistory.canGoBack(), click: actions.back },
    { label: "Forward", enabled: wc.navigationHistory.canGoForward(), click: actions.forward },
    { label: "Reload", click: actions.reload },
  );
  if (!app.isPackaged) items.push({ type: "separator" }, { label: "Inspect Element", click: () => wc.inspectElement(p.x, p.y) });
  Menu.buildFromTemplate(items).popup({ window: win });
}

function buildMenu() {
  const mac = process.platform === "darwin";
  const template = [
    ...(mac ? [{ role: "appMenu" }] : []),
    {
      label: "File",
      submenu: [
        { label: "New Tab", accelerator: "CmdOrCtrl+T", click: actions.newTab },
        { label: "Open Location…", accelerator: "CmdOrCtrl+L", click: () => win.webContents.send("focus-address") },
        { label: "Close Tab", accelerator: "CmdOrCtrl+W", click: () => actions.closeTab() },
        { type: "separator" },
        { label: "Erase All Browsing Data", accelerator: "CmdOrCtrl+Shift+Backspace", click: actions.burn },
        ...(mac ? [] : [{ type: "separator" }, { role: "quit" }]),
      ],
    },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { label: "Reload", accelerator: "CmdOrCtrl+R", click: actions.reload },
        { label: "Zoom In", accelerator: "CmdOrCtrl+=", click: () => actions.zoom(1) },
        { label: "Zoom Out", accelerator: "CmdOrCtrl+-", click: () => actions.zoom(-1) },
        { label: "Actual Size", accelerator: "CmdOrCtrl+0", click: () => actions.zoom(0) },
        { type: "separator" },
        { label: "Privacy Report", accelerator: "CmdOrCtrl+Shift+P", click: actions.togglePanel },
        { label: "Toggle Ad Blocking", accelerator: "CmdOrCtrl+Shift+B", click: actions.toggleShield },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "History",
      submenu: [
        { label: "Back", accelerator: "CmdOrCtrl+[", click: actions.back },
        { label: "Forward", accelerator: "CmdOrCtrl+]", click: actions.forward },
      ],
    },
    {
      label: "Tabs",
      submenu: [
        { label: "Next Tab", accelerator: "Ctrl+Tab", click: () => actions.cycleTab(1) },
        { label: "Previous Tab", accelerator: "Ctrl+Shift+Tab", click: () => actions.cycleTab(-1) },
      ],
    },
    { role: "windowMenu" },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* ---------- App ---------- */
function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 560,
    minHeight: 400,
    title: "Shield",
    backgroundColor: "#ffffff",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  win.loadFile(path.join(__dirname, "ui", "index.html"));
  win.on("resize", layout);
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.on("before-input-event", (e, input) => handleKeys(e, input));
  win.webContents.on("did-finish-load", () => { if (!tabs.length) newTab(); else pushState(); });
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: "deny" }; });
  win.on("closed", () => { win = null; tabs.length = 0; });
}

app.on("web-contents-created", (_e, wc) => {
  // Never let a page attach a <webview> or navigate the browser UI away.
  wc.on("will-attach-webview", (e) => e.preventDefault());
});

app.whenReady().then(() => {
  setupSession();
  buildMenu();
  createWindow();
  app.on("activate", () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});

app.on("window-all-closed", () => app.quit());

module.exports = { actions, tabs, snapshot, getWin: () => win };
