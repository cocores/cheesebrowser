// Fetching other people's pages from a server is risky: these checks keep Shield from being
// pointed at private networks, plain http, huge files, or blocked tracker hosts.
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { match } from "./blocklist.js";

export class ShieldError extends Error {
  constructor(kind, message, extra = {}) {
    super(message);
    this.kind = kind;
    Object.assign(this, extra);
  }
}

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

function privateV4(ip) {
  const [a, b] = ip.split(".").map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) || a >= 224;
}
function privateIp(ip) {
  if (isIP(ip) === 4) return privateV4(ip);
  const v = ip.toLowerCase();
  const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return privateV4(mapped[1]);
  return v === "::" || v === "::1" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe8") ||
    v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb") || v.startsWith("ff") || v.startsWith("64:ff9b");
}

/** Turns typed text or a link into an https URL Shield may fetch, or throws. */
export function normalizeUrl(input) {
  let s = String(input || "").trim();
  if (!s) throw new ShieldError("bad-url", "Enter a web address.");
  if (/^http:\/\//i.test(s)) s = "https://" + s.slice(7);
  else if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = "https://" + s;
  let u;
  try { u = new URL(s); } catch { throw new ShieldError("bad-url", "That isn't a web address."); }
  if (u.protocol !== "https:") throw new ShieldError("bad-url", "Shield only opens web pages (https).");
  if (u.username || u.password) throw new ShieldError("bad-url", "Addresses with passwords in them aren't allowed.");
  if (u.port && u.port !== "443") throw new ShieldError("bad-url", "Shield only opens sites on the standard secure port.");
  const h = u.hostname.toLowerCase();
  if (!h.includes(".") || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".localhost")) {
    throw new ShieldError("bad-url", "Shield only opens public websites.");
  }
  u.hash = "";
  return u;
}

async function assertPublicHost(host) {
  const bare = host.replace(/^\[|\]$/g, "");
  const addrs = isIP(bare) ? [{ address: bare }] : await lookup(bare, { all: true }).catch(() => {
    throw new ShieldError("failed", `${host} couldn't be found.`);
  });
  if (!addrs.length || addrs.some((a) => privateIp(a.address))) {
    throw new ShieldError("bad-url", "Shield only opens public websites.");
  }
}

/**
 * Fetches a public https URL, following up to 5 redirects and re-checking each hop.
 * Never sends cookies; counts the cookies the site tried to set.
 */
export async function safeFetch(input, { accept = "text/html,application/xhtml+xml", maxBytes = 5_000_000, timeoutMs = 12_000, types = [] } = {}) {
  let url = input instanceof URL ? input : normalizeUrl(input);
  let cookiesStopped = 0;
  const signal = AbortSignal.timeout(timeoutMs);

  for (let hop = 0; hop <= 5; hop++) {
    const rule = match(url.href);
    if (rule) throw new ShieldError("blocked", `${url.hostname} is on the block list.`, { rule, url: url.href });
    await assertPublicHost(url.hostname);

    let res;
    try {
      res = await fetch(url, {
        redirect: "manual",
        signal,
        headers: { "user-agent": UA, accept, "accept-language": "en-US,en;q=0.9", "sec-gpc": "1", dnt: "1" },
      });
    } catch (e) {
      if (e?.name === "TimeoutError") throw new ShieldError("failed", `${url.hostname} took too long to answer.`);
      throw new ShieldError("failed", `${url.hostname} didn't answer over a secure connection.`, { url: url.href });
    }
    cookiesStopped += res.headers.getSetCookie?.().length || 0;

    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      await res.body?.cancel();
      let next = new URL(res.headers.get("location"), url);
      if (next.protocol === "http:") next = new URL("https://" + next.href.slice(7)); // HTTPS only
      url = normalizeUrl(next.href);
      continue;
    }

    const type = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (types.length && !types.some((t) => (t.endsWith("/") ? type.startsWith(t) : type === t))) {
      await res.body?.cancel();
      throw new ShieldError("unsupported", "Shield can only show web pages, not this kind of file.", { url: url.href, type });
    }
    const len = Number(res.headers.get("content-length") || 0);
    if (len > maxBytes) { await res.body?.cancel(); throw new ShieldError("too-big", "This page is too large to open."); }

    const chunks = [];
    let total = 0;
    for await (const chunk of res.body || []) {
      total += chunk.length;
      if (total > maxBytes) throw new ShieldError("too-big", "This page is too large to open.");
      chunks.push(chunk);
    }
    return { res, url, type, body: Buffer.concat(chunks), cookiesStopped };
  }
  throw new ShieldError("failed", "Too many redirects.");
}

export function decode(body, contentType) {
  let charset = /charset=([^;]+)/i.exec(contentType || "")?.[1]?.trim().replace(/["']/g, "");
  if (!charset) {
    const head = body.subarray(0, 2048).toString("latin1");
    charset = /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1];
  }
  try { return new TextDecoder(charset || "utf-8").decode(body); } catch { return new TextDecoder().decode(body); }
}
