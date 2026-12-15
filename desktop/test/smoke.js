// Headless smoke test: node_modules/.bin/electron test/smoke.js (under xvfb-run on Linux).
// Drives the real app and saves screenshots to test/out/.
const { app } = require("electron");
const fs = require("fs");
const path = require("path");
if (process.env.HTTPS_PROXY) app.commandLine.appendSwitch("proxy-server", process.env.HTTPS_PROXY.replace(/^https?:\/\//, "").replace(/.*@/, ""));
if (process.env.SMOKE_INSECURE) app.commandLine.appendSwitch("ignore-certificate-errors");
const shield = require("../src/main.js");
const out = path.join(__dirname, "out");
fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const idle = async () => { for (let i = 0; i < 60; i++) { await wait(500); const s = shield.snapshot(); if (s.current && !s.current.loading) return s; } return shield.snapshot(); };
const shot = async (name) => {
  const win = shield.getWin();
  const img = await win.webContents.capturePage();
  const t = shield.tabs.find((x) => x.id === shield.snapshot().activeId);
  const page = await t.view.webContents.capturePage();
  fs.writeFileSync(path.join(out, name + "-chrome.png"), img.toPNG());
  fs.writeFileSync(path.join(out, name + "-page.png"), page.toPNG());
};
const fail = [];
const check = (ok, msg) => { console.log((ok ? "PASS " : "FAIL ") + msg); if (!ok) fail.push(msg); };

app.whenReady().then(async () => {
  await wait(1500);
  let s = await idle();
  check(s.tabs.length === 1, "opens with one tab");
  await shot("1-start");

  shield.actions.navigate(process.env.SMOKE_SITE || "www.theverge.com");
  s = await idle();
  check(s.current.url.startsWith("https://"), "site loaded over https: " + s.current.url);
  console.log("  blocked:", s.current.blockedCount, [...new Set(s.current.blocked.map((b) => b.rule))].join(", "));
  console.log("  cookies stripped:", s.current.cookiesStripped, "third-party hosts:", s.current.thirdParty.length);
  shield.actions.togglePanel();
  await wait(800);
  await shot("2-site-report");
  shield.actions.togglePanel();

  shield.actions.navigate("http://example.com");
  s = await idle();
  check(s.current.url === "https://example.com/", "http upgraded to https: " + s.current.url);

  shield.actions.navigate("securepubads.g.doubleclick.net");
  s = await idle();
  check(s.current.internal && /blocked/.test(shield.tabs[0].view.webContents.getURL()), "tracker address shows blocked page");
  await shot("3-blocked");

  shield.actions.navigate("private browsers");
  s = await idle();
  check(s.current.url.startsWith("https://duckduckgo.com/?q=private"), "words are searched");

  check(shield.actions.checkAddress("ads.doubleclick.net") === "doubleclick.net", "address tester blocks doubleclick");
  check(shield.actions.checkAddress("example.com") === null, "address tester allows example.com");

  shield.actions.newTab();
  await wait(800);
  check(shield.snapshot().tabs.length === 2, "new tab opens");
  shield.actions.closeTab();
  await wait(500);
  check(shield.snapshot().tabs.length === 1, "tab closes");

  console.log(fail.length ? `${fail.length} failed` : "all passed");
  app.exit(fail.length ? 1 : 0);
});
