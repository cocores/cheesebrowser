import { ShieldError } from "./net.js";

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });

/** Reads a small JSON body from a POST. Addresses go in the body, not the query string, so they stay out of request logs. */
export async function body(request) {
  if (request.method !== "POST") throw new ShieldError("method", "Use POST.");
  const text = await request.text();
  if (text.length > 8_000) throw new ShieldError("bad-url", "Request too large.");
  try { return JSON.parse(text || "{}"); } catch { throw new ShieldError("bad-url", "Bad request."); }
}

export function fail(e) {
  if (e instanceof ShieldError) {
    const status = { method: 405, "bad-url": 400, blocked: 403, unsupported: 415, "too-big": 413 }[e.kind] || 502;
    return json({ error: { kind: e.kind, message: e.message, rule: e.rule, url: e.url } }, status);
  }
  console.error(e);
  return json({ error: { kind: "failed", message: "Something went wrong opening this page." } }, 500);
}
