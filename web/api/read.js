// POST /api/read  { url }  ->  clean reader view + privacy report
import { safeFetch, decode, ShieldError } from "../lib/net.js";
import { readPage } from "../lib/read.js";
import { json, body, fail } from "../lib/http.js";

export async function POST(request) {
  try {
    const { url } = await body(request);
    const r = await safeFetch(url, { types: ["text/html", "application/xhtml+xml", "text/plain"] });
    if (!r.res.ok) throw new ShieldError("failed", `${r.url.hostname} answered with an error (${r.res.status}).`, { url: r.url.href });
    const html = decode(r.body, r.res.headers.get("content-type"));
    const page = r.type === "text/plain"
      ? readPage(`<title>${r.url.pathname.split("/").pop()}</title><pre>${html.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c])}</pre>`, r.url.href, { cookiesStopped: r.cookiesStopped })
      : readPage(html, r.url.href, { cookiesStopped: r.cookiesStopped });
    return json(page);
  } catch (e) {
    return fail(e);
  }
}
