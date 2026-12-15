import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { DOMAINS, match } from "../lib/blocklist.js";
import { readPage } from "../lib/read.js";
import { normalizeUrl } from "../lib/net.js";

test("block list matches the desktop app's", () => {
  const desktop = createRequire(import.meta.url)("../../desktop/src/blocklist.js");
  assert.deepEqual(DOMAINS, desktop.DOMAINS);
});

test("matches domains and subdomains only", () => {
  assert.equal(match("https://securepubads.g.doubleclick.net/x"), "doubleclick.net");
  assert.equal(match("https://notdoubleclick.net/"), null);
  assert.equal(match("https://example.com/?ref=doubleclick.net"), null);
});

test("only public https addresses are allowed", () => {
  assert.equal(normalizeUrl("example.com").href, "https://example.com/");
  assert.equal(normalizeUrl("http://example.com/a#b").href, "https://example.com/a");
  for (const bad of ["localhost", "file:///etc/passwd", "ftp://example.com", "https://example.com:8080/", "https://user:pw@example.com", "printer.local", "javascript:alert(1)"]) {
    assert.throws(() => normalizeUrl(bad), undefined, bad);
  }
});

test("sanitizer strips scripts, handlers and dangerous URLs", () => {
  const evil = `<html><head><title>T</title><script src="https://www.googletagmanager.com/gtm.js"></script></head><body>
    <p>Hello <a href="javascript:alert(1)">x</a> <a href="/next" onclick="alert(1)">next</a></p>
    <img src="x.png" onerror="alert(1)"><img src="https://ad.doubleclick.net/pixel.gif">
    <iframe src="https://evil.example"></iframe><svg><script>alert(1)</script></svg>
    <div style="background:url(javascript:alert(1))">styled</div><form action="https://evil.example"><input></form>
    <math><mi xlink:href="javascript:alert(1)">m</mi></math><object data="x.swf"></object>
    <a href="https://ads.doubleclick.net/click">ad link</a><img src="t.gif" width="1" height="1">
    <noscript><img src="https://evil.example/ns.gif"></noscript>
  </body></html>`;
  const p = readPage(evil, "https://site.example/page");
  assert.doesNotMatch(p.html, /<script|<iframe|<svg|<math|<object|<form|<input|<noscript|onerror|onclick|style=|javascript:/i);
  assert.match(p.html, /href="\/\?url=https%3A%2F%2Fsite\.example%2Fnext"/);
  assert.match(p.html, /src="\/api\/img\?u=https%3A%2F%2Fsite\.example%2Fx\.png"/);
  assert.doesNotMatch(p.html, /pixel\.gif|t\.gif|evil\.example\/ns/);
  assert.match(p.html, /data-blocked/);
  assert.ok(p.report.blocked.some((b) => b.rule === "googletagmanager.com"));
  assert.equal(p.report.imagesBlocked, 1);
});
