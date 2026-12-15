// POST /api/check  { url }  ->  is this address on the block list?
import { match, DOMAINS } from "../lib/blocklist.js";
import { json, body, fail } from "../lib/http.js";

export async function POST(request) {
  try {
    const { url } = await body(request);
    let v = String(url || "").trim();
    if (!/^[a-z]+:\/\//i.test(v)) v = "https://" + v;
    return json({ rule: match(v), rules: DOMAINS.length });
  } catch (e) {
    return fail(e);
  }
}
