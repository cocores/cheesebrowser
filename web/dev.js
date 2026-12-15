// Local stand-in for `vercel dev`: serves public/ and runs api/*.js handlers the same way Vercel does.
// Usage: npm run dev   (then open http://localhost:3000)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname, normalize } from "node:path";

const root = new URL(".", import.meta.url).pathname;
const vercel = JSON.parse(await readFile(join(root, "vercel.json"), "utf8"));
const headers = Object.fromEntries(vercel.headers[0].headers.map((h) => [h.key, h.value]));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
const port = Number(process.env.PORT || 3000);

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  try {
    if (url.pathname.startsWith("/api/")) {
      const name = url.pathname.slice(5).replace(/[^a-z]/g, "");
      const mod = await import(join(root, "api", name + ".js"));
      const handler = mod[req.method];
      if (!handler) { res.writeHead(405).end(); return; }
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const request = new Request(url, { method: req.method, headers: req.headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks) });
      const out = await handler(request);
      res.writeHead(out.status, { ...headers, ...Object.fromEntries(out.headers) });
      res.end(Buffer.from(await out.arrayBuffer()));
      return;
    }
    const file = normalize(join(root, "public", url.pathname === "/" ? "index.html" : url.pathname));
    if (!file.startsWith(join(root, "public"))) throw new Error("bad path");
    const data = await readFile(file);
    res.writeHead(200, { ...headers, "content-type": TYPES[extname(file)] || "application/octet-stream" });
    res.end(data);
  } catch (e) {
    if (e.code !== "ENOENT") console.error(e);
    res.writeHead(404, headers).end("Not found");
  }
}).listen(port, () => console.log(`Shield web on http://localhost:${port}`));
