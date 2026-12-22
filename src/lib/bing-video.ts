// Bing video links, turned back into the video's own address.
//
// People find a video in Bing and paste the address Bing shows them, which no
// extractor matches: 22 lookups in the log by 2026-12-22 were told the link is
// from a site we cannot download from. The video itself is almost always on
// YouTube, Dailymotion or another site that works here. Two forms:
//
//   bing.com/ck/a?...&u=a1<base64>     a result click: the target is in the
//                                      link itself, no request needed
//   bing.com/videos/riverview/relatedvideo?q=...&mid=<id>
//   bing.com/videos/search?q=...&view=detail&mid=<id>
//                                      Bing's player. The page fills in the
//                                      video by script: it reads
//                                      /videos/api/custom/details with the id
//                                      and two values from the page itself (IG
//                                      and skey, which belong together and
//                                      change with every load, so both come
//                                      from one fetch of the page). Its answer
//                                      names the video's page as hostPageUrl.
//                                      Measured 2026-12-22: mid 2FADBA00...
//                                      gave a YouTube watch link. Without the
//                                      page's own skey the API answers 404.
//
// Should that change, Bing's results for the same words carry, per video, its
// id and page address (pgurl), and are read as a second try. That alone is not
// enough: by the next day "cat video" no longer listed the video above.
//
// No other module is imported here, so the tests can load this file as it is.

const BING_HOSTS = /^(?:www\.|cn\.|m\.)?bing\.com$/i;

function bingUrl(rawUrl: string): URL | null {
  try {
    const u = new URL(rawUrl);
    return (u.protocol === "https:" || u.protocol === "http:") && BING_HOSTS.test(u.hostname) ? u : null;
  } catch {
    return null;
  }
}

function webAddress(s: string | null | undefined): string | null {
  if (!s) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    // Back to Bing is no answer.
    if (BING_HOSTS.test(u.hostname)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** The address a Bing result click leads to, read from the link itself. */
export function bingClickTarget(rawUrl: string): string | null {
  const u = bingUrl(rawUrl);
  if (!u || u.pathname !== "/ck/a") return null;
  const enc = u.searchParams.get("u");
  if (!enc || !enc.startsWith("a1")) return null;
  try {
    const b64 = enc.slice(2).replace(/-/g, "+").replace(/_/g, "/");
    return webAddress(Buffer.from(b64, "base64").toString("utf8"));
  } catch {
    return null;
  }
}

/** The search words and video id of a Bing video player address. */
export function bingVideoRef(rawUrl: string): { q: string; mid: string } | null {
  const u = bingUrl(rawUrl);
  if (!u || !/^\/videos\/(?:riverview\/relatedvideo|search)\/?$/i.test(u.pathname)) return null;
  const mid = u.searchParams.get("mid");
  if (!mid || !/^[0-9A-F]{16,64}$/i.test(mid)) return null;
  return { q: u.searchParams.get("q") ?? "", mid: mid.toUpperCase() };
}

function decode(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#039;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/**
 * The page address of video `mid` in a Bing results page. Each result keeps
 * its details as JSON in an attribute; the one whose mid matches is read.
 */
export function findBingVideo(html: string, mid: string): string | null {
  const want = mid.toUpperCase();
  for (const m of html.matchAll(/="(\{&quot;[^"]*\})"/g)) {
    const raw = m[1]!;
    if (!raw.toUpperCase().includes(want)) continue;
    let obj: Record<string, unknown>;
    try {
      obj = JSON.parse(decode(raw)) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (typeof obj.mid !== "string" || obj.mid.toUpperCase() !== want) continue;
    const found =
      webAddress(typeof obj.pgurl === "string" ? obj.pgurl : null) ??
      webAddress(typeof obj.murl === "string" ? obj.murl : null);
    if (found) return found;
  }
  return null;
}

/** The two values Bing's player page hands its details request. */
export function bingPageKeys(html: string): { ig: string; skey: string } | null {
  const ig = /\bIG:"([0-9A-F]{32})"/.exec(html)?.[1];
  const skey = /[?&;]skey=([A-Za-z0-9_-]{16,80})/.exec(html)?.[1];
  return ig && skey ? { ig, skey } : null;
}

/** The video's page in Bing's details answer, for video `mid`. */
export function bingDetailsTarget(body: string, mid: string): string | null {
  let data: { videoResult?: Record<string, unknown>; videoByIdResults?: { value?: Record<string, unknown>[] } };
  try {
    data = JSON.parse(body) as typeof data;
  } catch {
    return null;
  }
  const want = mid.toUpperCase();
  const candidates = [data.videoResult, ...(data.videoByIdResults?.value ?? [])];
  for (const v of candidates) {
    if (!v || typeof v !== "object") continue;
    // The answer names its video in its own Bing link; a different video is
    // not this one, whatever else it says.
    const own = typeof v.webSearchUrl === "string" ? /[?&]mid=([0-9A-F]+)/i.exec(v.webSearchUrl)?.[1] : undefined;
    if (own && own.toUpperCase() !== want) continue;
    const found =
      webAddress(typeof v.hostPageUrl === "string" ? v.hostPageUrl : null) ??
      webAddress(typeof v.contentUrl === "string" ? v.contentUrl : null);
    if (found) return found;
  }
  return null;
}

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

// The lookup and then the download each resolve the link, seconds apart.
const remembered = new Map<string, { to: string | null; at: number }>();
const KEEP_MS = 60 * 60 * 1000;
const MISS_KEEP_MS = 5 * 60 * 1000;
const MAX_KEPT = 200;

/**
 * The video's own address for a Bing link, or null when the link is not
 * Bing's or the video could not be found.
 */
export async function resolveBingVideo(rawUrl: string): Promise<string | null> {
  if (!bingUrl(rawUrl)) return null;
  const click = bingClickTarget(rawUrl);
  if (click) return click;
  const ref = bingVideoRef(rawUrl);
  if (!ref) return null;

  const key = ref.mid.toUpperCase();
  const hit = remembered.get(key);
  // A miss is kept for a few minutes only: Bing may simply have been slow.
  if (hit && Date.now() - hit.at < (hit.to ? KEEP_MS : MISS_KEEP_MS)) return hit.to;

  const to = (await viaDetails(ref).catch(() => null)) ?? (await viaResults(ref).catch(() => null));
  remembered.set(key, { to, at: Date.now() });
  while (remembered.size > MAX_KEPT) {
    const oldest = remembered.keys().next().value;
    if (oldest === undefined) break;
    remembered.delete(oldest);
  }
  return to;
}

const formWords = (s: string) => encodeURIComponent(s).replace(/%20/g, "+");

async function viaDetails(ref: { q: string; mid: string }): Promise<string | null> {
  const page = `https://www.bing.com/videos/riverview/relatedvideo?q=${formWords(ref.q)}&mid=${ref.mid}`;
  const res = await fetch(page, { headers: HEADERS, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) return null;
  const keys = bingPageKeys(await res.text());
  if (!keys) return null;
  const api =
    `https://www.bing.com/videos/api/custom/details?vdpp=rvrv&mmcaptn=Bing.Video&skey=${keys.skey}` +
    `&safesearch=Moderate&mkt=en-ww&setlang=en-gb&ig=${keys.ig}&iid=cusvdp&sfx=1` +
    `&q=${formWords(ref.q)}&id=${ref.mid}&modules=videoresult`;
  const answer = await fetch(api, {
    headers: { ...HEADERS, Accept: "application/json", Referer: page },
    signal: AbortSignal.timeout(10_000),
  });
  if (!answer.ok) return null;
  return bingDetailsTarget(await answer.text(), ref.mid);
}

async function viaResults(ref: { q: string; mid: string }): Promise<string | null> {
  if (!ref.q) return null;
  const search = `https://www.bing.com/videos/search?q=${formWords(ref.q)}&setlang=en`;
  const res = await fetch(search, { headers: HEADERS, signal: AbortSignal.timeout(10_000) });
  return res.ok ? findBingVideo(await res.text(), ref.mid) : null;
}
