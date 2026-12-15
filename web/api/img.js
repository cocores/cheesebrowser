// GET /api/img?u=<https image url>  ->  the image, fetched by Shield so the site never sees the reader.
import { safeFetch } from "../lib/net.js";

const ALLOWED = ["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif", "image/svg+xml", "image/x-icon", "image/vnd.microsoft.icon", "image/bmp"];

export async function GET(request) {
  const u = new URL(request.url).searchParams.get("u");
  try {
    const r = await safeFetch(u, { accept: "image/avif,image/webp,image/*;q=0.8", types: ALLOWED, maxBytes: 8_000_000, timeoutMs: 10_000 });
    if (!r.res.ok) return new Response(null, { status: 404 });
    return new Response(r.body, {
      headers: {
        "content-type": r.type,
        "cache-control": "public, max-age=86400, s-maxage=604800",
        // An SVG opened directly must not be able to run scripts on Shield's site.
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        "x-content-type-options": "nosniff",
      },
    });
  } catch {
    return new Response(null, { status: 404, headers: { "cache-control": "public, max-age=300" } });
  }
}
