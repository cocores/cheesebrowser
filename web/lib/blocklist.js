// Same block list as the iOS app (AdBlocker.swift) and desktop/src/blocklist.js.
// test/blocklist.test.js fails if this copy drifts from the desktop one.
export const DOMAINS = [
  "doubleclick.net", "googlesyndication.com", "googleadservices.com", "google-analytics.com",
  "googletagmanager.com", "googletagservices.com", "adservice.google.com", "2mdn.net", "adnxs.com",
  "adsrvr.org", "amazon-adsystem.com", "criteo.com", "criteo.net", "pubmatic.com", "rubiconproject.com",
  "openx.net", "casalemedia.com", "indexww.com", "adform.net", "bidswitch.net", "smartadserver.com",
  "yieldmo.com", "sharethrough.com", "teads.tv", "33across.com", "triplelift.com", "3lift.com",
  "contextweb.com", "lijit.com", "sovrn.com", "gumgum.com", "spotxchange.com", "springserve.com",
  "media.net", "advertising.com", "ads.yahoo.com", "adroll.com", "zedo.com", "serving-sys.com",
  "taboola.com", "outbrain.com", "revcontent.com", "mgid.com", "moatads.com", "adsafeprotected.com",
  "doubleverify.com", "scorecardresearch.com", "quantserve.com", "chartbeat.com", "hotjar.com",
  "bounceexchange.com", "connect.facebook.net", "ads-twitter.com", "analytics.twitter.com",
  "adcolony.com", "applovin.com", "unityads.unity3d.com", "inmobi.com", "popads.net", "popcash.net",
  "propellerads.com", "exoclick.com", "trafficjunky.net",
];

export function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase(); } catch { return ""; }
}

/** The matching rule (domain) if the URL's host is on the block list, else null. */
export function match(url) {
  const h = hostOf(url);
  if (!h) return null;
  return DOMAINS.find((d) => h === d || h.endsWith("." + d)) || null;
}

const TWO_PART_TLDS = new Set(["co.uk", "org.uk", "ac.uk", "gov.uk", "com.au", "net.au", "org.au",
  "co.jp", "co.nz", "co.in", "com.br", "com.mx", "co.za", "com.cn", "com.tr", "co.kr"]);
/** Rough registrable domain, enough to tell first-party from third-party. */
export function siteOf(host) {
  const parts = host.split(".").filter(Boolean);
  if (parts.length <= 2 || /^[\d.]+$/.test(host)) return host;
  const lastTwo = parts.slice(-2).join(".");
  return TWO_PART_TLDS.has(lastTwo) ? parts.slice(-3).join(".") : lastTwo;
}
