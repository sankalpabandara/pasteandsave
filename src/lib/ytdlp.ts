import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { spawn } from "node:child_process";
import { lookupLimiter, QUEUE_WAIT_MS } from "./concurrency";
import { clearInfo, putInfo } from "./info-cache";
import { noteProxyRefused, onProxySwapped, rotateProxyNow, rotateScriptPath } from "./proxy-health";
import { markExitBad, markExitBadFor, markExitGood, pickExit, poolActive } from "./proxy-pool";
import {
  AGE_CHECK_COUNTRY_MESSAGE,
  ageCheckedCountry,
  isAgeWall,
  isCountryBlock,
  nextRegionExit,
  regionExit,
  regionExitAllowed,
  regionExitBase,
  regionExitEnabled,
  wallsServerCountry,
  youtubeMayAnswerElsewhere,
  type RegionKind,
} from "./region-exit";

// Cached lookups hold links signed for the proxy's address. Once it has a new
// one they would all be refused, so they go.
onProxySwapped(clearInfo);
import {
  shouldTryDirect,
  recordDirectResult,
  hostNeedsProxy,
  stickyProxyUrl,
  PROXY_STICKY,
  PROXY_HOSTS,
} from "./proxy-routing";

// BIN_DIR is overridable so a production deploy can point at an absolute path
// regardless of the working directory (e.g. Next.js standalone output).
const BIN_DIR = process.env.BIN_DIR || path.join(process.cwd(), "bin");
// Binary name differs by OS: yt-dlp.exe on Windows, yt-dlp on Linux/macOS.
// Keeps the app portable between a Windows dev box and a Linux server.
const EXE = process.platform === "win32" ? ".exe" : "";
export const YTDLP_PATH = path.join(BIN_DIR, `yt-dlp${EXE}`);
export const FFMPEG_DIR = BIN_DIR;

// YouTube's JavaScript challenges need an external runtime to solve. Deno is
// the one yt-dlp enables by default, but it only looks on PATH, and our
// binaries live in BIN_DIR, so the path is passed explicitly.
//
// This buys nothing for android_vr, the client used first: its stream links
// carry no n parameter, so there is no challenge to solve and extraction is
// byte-for-byte identical with and without a runtime. It is here for the
// fallback clients, which do need one, and because yt-dlp has deprecated
// running YouTube without it. The day android_vr stops working is the day the
// fallbacks matter, and discovering the runtime is missing on that day is
// worse than carrying it now.
export const DENO_PATH = path.join(BIN_DIR, `deno${EXE}`);

// Absent on a server that has not re-run setup-bin, so this stays optional:
// yt-dlp warns and carries on rather than failing, which is what it does today.
let denoChecked = false;
let denoAvailable = false;
export function jsRuntimeAvailable(): boolean {
  jsRuntimeArgs();
  return denoAvailable;
}

function jsRuntimeArgs(): string[] {
  if (!denoChecked) {
    denoChecked = true;
    try {
      denoAvailable = fs.existsSync(DENO_PATH);
      if (!denoAvailable) {
        console.warn(
          `[ytdlp] no JS runtime at ${DENO_PATH}; YouTube fallback clients may fail. Run scripts/setup-bin.sh`,
        );
      }
    } catch {
      denoAvailable = false;
    }
  }
  return denoAvailable ? ["--js-runtimes", `deno:${DENO_PATH}`] : [];
}

// Keeps yt-dlp restricted to its ~1750 named site extractors and disables
// the "generic" fallback, which would otherwise scrape the HTML of
// *any* URL we hand it, turning this server into an open SSRF proxy.
// A URL that doesn't match a specific extractor fails cleanly instead.
export const EXTRACTOR_ARGS = ["--ies", "default,-generic"];

// --- YouTube hardening -----------------------------------------------------
// Which player client to ask YouTube for.
//
// This was android_vr, chosen in July because it was the cheapest single client
// through the metered proxy: 159 KB per extraction against roughly 1 MB for
// "tv", with an identical format list. That reasoning was sound and is now
// obsolete, because android_vr stopped working.
//
// Measured on 2026-09-11 from a residential address, so the address was not the
// variable, downloading bestaudio for the same video:
//
//   yt-dlp 2026.07.04 (what was deployed)
//     every client failed. android_vr, default and tv_embedded got a 403 on the
//     media itself; tv, web_safari, mweb and ios could not produce a usable
//     format at all.
//
//   yt-dlp 2026.08.19 with a JS runtime present
//     default       downloaded, 49 formats, up to 2160p
//     tv_embedded   downloaded, 49 formats, up to 2160p
//     android_vr    "Requested format is not available"
//     mweb          "Requested format is not available"
//
// So the client is "default" now: whatever yt-dlp itself picks. It is the set
// the maintainers keep working, which matters more than saving a few hundred
// kilobytes, because a site that cannot download earns nothing at all. If
// YouTube starts refusing this server again and the bytes start mattering,
// YTDLP_YOUTUBE_CLIENTS=tv_embedded is the cheap single-client option and needs
// no deploy.
//
// Two things this now depends on, both of which were missing and caused the
// outage together: a current yt-dlp, and a JavaScript runtime. "default" solves
// a JS challenge, so without deno present in BIN_DIR this fails. Run
// scripts/setup-bin.sh, which installs both.
function ytClients(): string {
  if (process.env.YTDLP_YOUTUBE_CLIENTS) return process.env.YTDLP_YOUTUBE_CLIENTS;
  // No runtime means "default" cannot solve the challenge it will be given, and
  // announcing a client we cannot serve is worse than keeping the old one. This
  // deploy therefore changes nothing until scripts/setup-bin.sh has run.
  return jsRuntimeAvailable() ? "default" : "android_vr";
}
function ytFallbackClients(): string {
  return (
    process.env.YTDLP_YOUTUBE_FALLBACK_CLIENTS ||
    (jsRuntimeAvailable() ? "tv_embedded,tv,web_safari,mweb" : "default,tv,web_safari,ios")
  );
}

// Optional residential/rotating proxy. Routing blocked sites through a
// non-datacenter IP is the durable fix once player-client tricks stop being
// enough. By default the proxy is applied ONLY to the sites that actually
// block datacenter IPs, so you never pay to proxy Facebook, TikTok, Vimeo and
// the 1,200+ others that work fine direct. Set YTDLP_PROXY_HOSTS="all" to
// route every site through the proxy instead.
const YTDLP_PROXY = process.env.YTDLP_PROXY;
// Escape hatch: any extra flags the operator wants (a PO-token provider,
// a cookies file they manage themselves, geo options, etc.), space separated.
const YTDLP_EXTRA_ARGS = (process.env.YTDLP_EXTRA_ARGS || "").trim();

export function isYouTube(rawUrl: string): boolean {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/.test(h);
  } catch {
    return false;
  }
}

// Network-resilience + operator flags shared by every yt-dlp invocation.
// How many fragments to pull at once.
//
// YouTube serves its higher qualities as HLS, and yt-dlp fetches those fragments
// one after another, which leaves most of the connection idle. Measured on the
// server against the same 81 MB 1080p file, media direct from the CDN:
//
//   sequential   67.96 s
//   4 at a time  22.46 s
//   8 at a time  16.39 s
//
// Eight, then. Three jobs run at once at most, so this is at most 24 sockets,
// and a fragment that fails is retried by yt-dlp as it already was. Set
// YTDLP_CONCURRENT_FRAGMENTS=1 to go back to sequential if a host objects.
const CONCURRENT_FRAGMENTS = (() => {
  const n = Number(process.env.YTDLP_CONCURRENT_FRAGMENTS);
  return Number.isInteger(n) && n >= 1 && n <= 32 ? n : 8;
})();

export function networkArgs(): string[] {
  const args: string[] = [
    // Everything yt-dlp does here is decided by this code, not by whatever
    // config file is lying on the server. /etc/yt-dlp.conf was found setting
    // YouTube clients that no longer work, and anything that leaned on it,
    // such as the nightly self-test, was quietly testing those instead.
    "--ignore-config",
    ...jsRuntimeArgs(),
    "--concurrent-fragments",
    String(CONCURRENT_FRAGMENTS),
    "--extractor-retries",
    "3",
    "--retry-sleep",
    "2",
    "--socket-timeout",
    "20",
  ];
  if (YTDLP_EXTRA_ARGS) args.push(...YTDLP_EXTRA_ARGS.split(/\s+/));
  return args;
}

// Adds --proxy only for URLs whose host is in YTDLP_PROXY_HOSTS (or for every
// URL when that list is "all"/"*"). This keeps paid proxy bandwidth spent only
// on the sites that actually block the server, not the many that work direct.
// Residential proxies hand out a different exit IP on every connection unless
// a session is requested. That breaks any extractor that needs more than one
// request: Dailymotion fetches metadata, then the m3u8 playlist, and the
// playlist is refused with a 403 when it arrives from a different address than
// the one that obtained the token. Pinning a single IP for the duration of one
// yt-dlp run is enough, because extraction and download happen in the same run.
//
// The suffix follows Evomi's documented format (password_session-ID, where the
// id is 6-10 alphanumeric characters). Set YTDLP_PROXY_STICKY=0 for a provider
// that does not understand it; failures that look like a rejected login also
// fall back to the plain proxy on their own.
//
// `exit` picks one exit from the WARP pool (see proxy-pool.ts). Without one,
// the single configured proxy is used, exactly as before the pool existed.
export function proxyArgs(rawUrl: string, exit?: string): string[] {
  const proxy = exit || YTDLP_PROXY;
  if (!proxy) return [];
  // One definition of which hosts match, shared with the no-proxy path, so the
  // two can never drift apart and disagree about the same URL.
  return hostNeedsProxy(rawUrl) ? ["--proxy", stickyProxyUrl(proxy, rawUrl)] : [];
}

/** The proxy without a session suffix, for the fallback below. */
export function plainProxyArgs(exit?: string): string[] {
  const proxy = exit || YTDLP_PROXY;
  return proxy ? ["--proxy", proxy] : [];
}

/** A rejected proxy login, as opposed to the platform refusing us. */
export function looksLikeProxyAuthFailure(stderr: string): boolean {
  return /HTTP Error 407|proxy authentication|407 Proxy|tunnel connection failed|could not connect to proxy|proxy.*(auth|denied|rejected)/i.test(
    stderr || "",
  );
}

// True when a download for this URL would actually go through the (metered)
// proxy, used to decide whether it counts against the daily proxy budget.
export function usesProxy(rawUrl: string): boolean {
  return proxyArgs(rawUrl).length > 0;
}

/**
 * Which sites are routed through the proxy, for the health endpoint. Reports
 * only whether a proxy is set and the hostnames it applies to, never the
 * proxy URL, which carries credentials. Wrong routing here is invisible from
 * the outside otherwise, and is exactly what made Instagram fail.
 */
export function proxyStatus(): { configured: boolean; hosts: string[] } {
  return { configured: Boolean(YTDLP_PROXY), hosts: [...PROXY_HOSTS] };
}

/**
 * Whether the configured proxy is actually answering.
 *
 * With the relay on a home machine, "configured" and "reachable" are different
 * questions: the address never changes but the machine can be asleep, off, or
 * between tunnels. Without asking, a YouTube link on a sleeping relay spent
 * about 22 seconds failing, because yt-dlp tried the site, tried the proxy,
 * waited out both, and only then gave up, holding a lookup slot the whole time.
 *
 * A TCP connect with a one second deadline answers it. The result is held
 * briefly, so a burst of requests costs one probe rather than one each, and
 * held for less time on success than on failure: a relay that has just come
 * back should be noticed quickly, while one that is down is worth not retrying
 * on every request.
 */
// One remembered answer per proxy, since the pool has several.
const proxyProbes = new Map<string, { ok: boolean; at: number }>();
// A swap brings WARP back up, and a remembered "not listening" from seconds
// before would turn the retry away.
onProxySwapped(() => {
  proxyProbes.clear();
});
export async function proxyReachable(exit?: string): Promise<boolean> {
  const proxy = exit || YTDLP_PROXY;
  if (!proxy) return false;
  const now = Date.now();
  const proxyProbe = proxyProbes.get(proxy);
  if (proxyProbe && now - proxyProbe.at < (proxyProbe.ok ? 15_000 : 5_000)) {
    return proxyProbe.ok;
  }
  let host = "";
  let port = 0;
  try {
    const u = new URL(proxy);
    host = u.hostname;
    port = Number(u.port) || (u.protocol === "https:" ? 443 : 80);
  } catch {
    return false;
  }
  const ok = await new Promise<boolean>((resolve) => {
    const sock = net.connect({ host, port });
    const done = (v: boolean) => {
      sock.destroy();
      resolve(v);
    };
    sock.setTimeout(1000, () => done(false));
    sock.once("connect", () => done(true));
    sock.once("error", () => done(false));
  });
  proxyProbes.set(proxy, { ok, at: now });
  return ok;
}

/** The proxy is configured but nothing is listening: the relay is down. */
export class ProxyUnreachableError extends Error {}

/** True when a proxy exists to fall back to. */
export function proxyAvailable(): boolean {
  return Boolean(YTDLP_PROXY);
}

/** Proxy flags regardless of the host list, for the automatic retry below. */
export function forceProxyArgs(rawUrl?: string, exit?: string): string[] {
  // Seeded like proxyArgs. This is the retry for a site that is not on the
  // host list, so the download side will compute no proxy at all for it; the
  // links this fetches still have to come from an address the download can
  // present them from, or be refused for the same reason.
  const proxy = exit || YTDLP_PROXY;
  return proxy ? ["--proxy", stickyProxyUrl(proxy, rawUrl)] : [];
}

/**
 * Whether a failure looks like the platform refusing this server's address,
 * rather than the video genuinely being gone.
 *
 * Maintaining a hand-written list of which sites block datacenter IPs does
 * not work: the list is always out of date, and every site that starts
 * blocking becomes a silent outage until somebody notices and edits it.
 * Instead a failure that looks like a block is retried once through the
 * residential proxy, so a newly blocking site fixes itself.
 *
 * Deliberately excludes "removed" and "unavailable", which mean the video is
 * really gone, retrying those would spend metered proxy traffic for nothing.
 */
export function looksLikeIpBlock(stderr: string): boolean {
  const s = stderr || "";
  if (
    /video unavailable|been removed|has been deleted|no longer available|account.*(terminated|closed|suspended)/i.test(s)
  ) {
    return false;
  }
  return /HTTP Error 40[139]|HTTP Error 429|rate.?limit|too many requests|confirm you['’]?re not a bot|not a bot|login required|requires? (?:a )?login|log ?in to|you must be logged in|blocked|forbidden|empty media response|unable to extract|failed to extract|requested content is not available|restricted video/i.test(
    s,
  );
}

/**
 * Whether a failed direct attempt is worth one retry through the proxy.
 *
 * Matching only failures that *look* like a block turned out to be too narrow.
 * Platforms refuse a datacenter address in their own ways, and some say
 * nothing recognisable at all: SoundCloud fails here while working perfectly
 * from a home connection, and its error matches none of the block patterns,
 * so no retry ever fired and the site simply looked broken.
 *
 * The question is inverted instead. Retry unless the failure says the video
 * is genuinely gone or the link is not something we handle, because those are
 * the only cases where a second attempt cannot possibly help and would spend
 * metered traffic for nothing.
 */
export function worthProxyRetry(stderr: string): boolean {
  const s = stderr || "";
  // Also final: a file that downloaded and then failed in ffmpeg here fails
  // the same way whichever address fetched it, and a retry downloads it all
  // again first. And Eporner's age wall, which every exit meets (see
  // userFacingError).
  if (/ERROR: Postprocessing:|unable to obtain file audio codec|\[Eporner\][^\n]*unable to extract hash/i.test(s)) {
    return false;
  }
  return !/\[youtube:truncated_id\]|\[youtube[^\]]*\][^\n]*(?:Premieres in|live event will begin|Music Premium members|members.only)|video unavailable|video is unavailable|not made this video available in your country|been removed|has been deleted|no longer available|not available anymore|account.*(terminated|closed|suspended)|removed by the (?:uploader|user)|no suitable extractor|unsupported url|is private|private video|this content isn'?t available|\[wikimedia\.org\][^\n]*unable to extract video info/i.test(
    s,
  );
}

/**
 * Identifies the extractor setup a routing verdict was learned under.
 *
 * Cheap on purpose: the player client and whether a JS runtime exists are the
 * two things that decide whether extraction can work at all, and both are known
 * without spawning anything.
 */
export function extractorFingerprint(): string {
  return `${ytClients()}|${jsRuntimeAvailable() ? "jsi" : "nojsi"}`;
}

/** For the health endpoint: which clients this box will actually ask for. */
export function ytClientsInUse(): { primary: string; fallback: string } {
  return { primary: ytClients(), fallback: ytFallbackClients() };
}

/**
 * Do not enumerate YouTube's HLS formats.
 *
 * Listing them is not free. yt-dlp pulls fragments from googlevideo while it
 * works out what each HLS variant contains, and on a proxied lookup every one
 * of those bytes crosses the relay. Measured on the server, same video, same
 * client, the only difference being this flag:
 *
 *   enumerating HLS   44.09 MB per lookup
 *   skipping HLS       0.20 MB per lookup
 *
 * Two hundred times cheaper for a request that is supposed to read a web page.
 * That single line is what emptied a 500 MB daily allowance in a handful of
 * lookups and had visitors told the site had hit its limit.
 *
 * Nothing is lost. What remains is the DASH and progressive set, which is
 * complete up to 2160p, and unlike HLS every one of those can be fetched from
 * the CDN by the server itself, so the media never crosses the relay either.
 *
 * The exception is a live stream, which YouTube serves as HLS and nothing else.
 * Those would return no formats at all, so the fallback path below deliberately
 * does not skip: a live stream costs a slow retry rather than being impossible.
 */
function youtubeClientArgs(clients: string, skipHls: boolean): string[] {
  const parts = [`player_client=${clients}`];
  if (skipHls) parts.push("skip=hls");
  return ["--extractor-args", `youtube:${parts.join(";")}`];
}

// YouTube videos whose only formats are HLS: a stream that ended and is still
// being processed, which YouTube serves as HLS until the normal files are
// ready. skip=hls leaves those with nothing, and yt-dlp then says "Requested
// format is not available" or "No video formats found". Measured on the server
// 2026-12-21, a live stream had no formats with HLS skipped and 6 with it kept;
// 23 YouTube lookups in the week before were told there was no video at the
// link. Kept for an hour, far longer than a lookup's links last.
const HLS_ONLY_TTL_MS = 60 * 60 * 1000;
// One map for the whole process, even when the route files that use it are
// built as separate bundles.
const hlsHolder = globalThis as unknown as { __hlsOnlyVideos?: Map<string, number> };
const hlsOnlyVideos: Map<string, number> = (hlsHolder.__hlsOnlyVideos ??= new Map());

export function markHlsOnly(url: string): void {
  const now = Date.now();
  for (const [u, at] of hlsOnlyVideos) if (now - at > HLS_ONLY_TTL_MS) hlsOnlyVideos.delete(u);
  hlsOnlyVideos.set(url, now);
}

export function isHlsOnly(url: string): boolean {
  const at = hlsOnlyVideos.get(url);
  return at !== undefined && Date.now() - at <= HLS_ONLY_TTL_MS;
}

/** A YouTube lookup that found nothing because HLS was skipped. */
export function emptyWithoutHls(stderr: string): boolean {
  return /requested format is not available|no video formats found/i.test(stderr);
}

// Builds the YouTube-specific extractor args to bolt onto any call. Empty for
// non-YouTube URLs, which keep working exactly as before.
export function siteArgs(url: string, fallback = false): string[] {
  if (!isYouTube(url)) return [];
  // The fallback keeps HLS, so a live stream still has something to offer.
  // So does any video a lookup already found has nothing but HLS, or a
  // download that reads the page again meets the same empty list.
  return fallback || isHlsOnly(url)
    ? youtubeClientArgs(ytFallbackClients(), false)
    : youtubeClientArgs(ytClients(), true);
}

// Stderr signatures that mean "the platform is refusing our server", as
// opposed to a genuinely private or missing video. Used to give a clearer
// message and to decide whether a fallback retry is worth attempting.
/**
 * Whether the platform refused *this address*, specifically enough to remember.
 *
 * Deliberately stricter than isBlockedByPlatform. That one decides whether a
 * retry through the proxy is worth attempting, where being generous is cheap:
 * guess wrong and one retry is wasted. This one decides whether to write a
 * verdict that routes every request for the site through the metered proxy for
 * the next twelve hours, where guessing wrong is expensive.
 *
 * A bare 403 is the difference. It is the normal answer to a signed media link
 * that has expired, or that was signed for a different address than the one
 * presenting it, and neither says anything about our address being refused.
 * Counting those as a block meant an expired link could put the site on the
 * paid proxy for half a day, and the bill would look like YouTube tightening up.
 *
 * The bot wall, a rate-limit, and a failure to get any player response at all
 * are about the requester. Those still count.
 */
//
// The bot wall is matched by its own words. "Sign in to confirm" on its own
// also covers "Sign in to confirm your age", which is one video being
// age-restricted, not our address being refused. Matching it told visitors the
// site was blocking our server, and through WARP it threw away a perfectly good
// exit address and marked its whole block as refused. YouTube writes the
// apostrophe either way, so both are accepted.
export function isAddressRefused(stderr: string): boolean {
  return /confirm you['’]?re not a bot|not a bot|HTTP Error 429|too many requests|failed to extract any player response|unable to download api page/i.test(
    stderr,
  );
}

/**
 * Whether a run through a pool exit failed because of the exit rather than the
 * video: the exit refused, stalled or could not be reached. Those are worth the
 * next exit. Anything else would fail the same way through every exit.
 */
export function exitBroke(stderr: string): boolean {
  return isAddressRefused(stderr) || exitUnreachable(stderr);
}

/**
 * The exit itself could not be reached or went quiet, as opposed to a site
 * turning it away. That is the exit's fault for every site, so it is taken
 * out of use for all of them; a site's refusal only counts for that site.
 */
export function exitUnreachable(stderr: string): boolean {
  return /timed out|timeout|proxy|socks|tunnel|connection (?:refused|reset|aborted)|unable to connect|network is unreachable/i.test(
    stderr,
  );
}

export function isBlockedByPlatform(stderr: string): boolean {
  return /confirm you['’]?re not a bot|not a bot|HTTP Error 429|HTTP Error 403|too many requests|failed to extract any player response|unable to download api page/i.test(
    stderr,
  );
}

// Categories used to turn a raw extractor failure into something safe to show.
// Downloads report progress over SSE, so whatever lands here reaches the
// visitor's browser, raw stderr must never be forwarded, because yt-dlp
// embeds the full proxy URL (credentials included) in connection errors and
// temp-directory paths in write errors.
export type FailureCategory =
  | "DRM_PROTECTED"
  | "PROXY_UNAVAILABLE"
  | "UPSTREAM_BLOCKED"
  | "MEDIA_UNAVAILABLE"
  | "PRIVATE_OR_LOGIN_REQUIRED"
  | "FORMAT_UNAVAILABLE"
  | "NO_AUDIO"
  | "CONVERSION_FAILED"
  | "NETWORK_FAILED"
  | "INTERNAL_ERROR";

const CATEGORY_MESSAGE: Record<FailureCategory, string> = {
  DRM_PROTECTED: "This video is copy protected, so it can't be downloaded.",
  PROXY_UNAVAILABLE:
    "Our connection to this site is temporarily unavailable. Please try again in a moment.",
  UPSTREAM_BLOCKED:
    "This site is turning our server away right now. Give it a minute and try again.",
  MEDIA_UNAVAILABLE: "This video was removed or is no longer available.",
  PRIVATE_OR_LOGIN_REQUIRED:
    "This one is private or needs a sign in, so it can't be downloaded.",
  FORMAT_UNAVAILABLE:
    "That quality isn't available for this video. Try a different one.",
  NO_AUDIO: "This video has no sound, so there is no audio to save. You can still save the video.",
  CONVERSION_FAILED: "The file couldn't be prepared. Please try another quality.",
  NETWORK_FAILED:
    "The download was interrupted before it finished. Please try again.",
  INTERNAL_ERROR: "Something went wrong on our side. Please try again.",
};

/**
 * Classifies extractor stderr. The returned message is safe to send to the
 * browser; the category is what belongs in server logs.
 */
export function classifyFailure(stderr: string): {
  category: FailureCategory;
  message: string;
} {
  const s = stderr || "";
  let category: FailureCategory = "INTERNAL_ERROR";

  // First, because it is final: no retry, proxy or other quality gets past
  // it, and nothing here tries to. Vimeo's player serves some videos with
  // Apple FairPlay, which yt-dlp only discovers once the download starts.
  if (/DRM protected/i.test(s)) {
    category = "DRM_PROTECTED";
  } else if (/proxy|ProxyError|Tunnel connection failed|EAI_AGAIN|ECONNREFUSED/i.test(s)) {
    category = "PROXY_UNAVAILABLE";
  } else if (isBlockedByPlatform(s)) {
    category = "UPSTREAM_BLOCKED";
  } else if (
    /is private|private video|login required|requires? (?:a )?login|log ?in to|age.?restrict|confirm your age/i.test(s)
  ) {
    category = "PRIVATE_OR_LOGIN_REQUIRED";
  } else if (
    /video unavailable|been removed|no longer available|has been deleted|this content isn'?t available|account.*(terminated|closed|suspended)/i.test(s)
  ) {
    category = "MEDIA_UNAVAILABLE";
  } else if (/requested format is not available|no such format|format is not available/i.test(s)) {
    category = "FORMAT_UNAVAILABLE";
  } else if (/unable to obtain file audio codec/i.test(s)) {
    // Audio asked of a video with no sound: yt-dlp's audio step finds no
    // audio stream to take. Reproduced on the server 2026-12-21 with a silent
    // clip; it was the cause of the week's Facebook and Instagram
    // "couldn't be prepared" failures.
    category = "NO_AUDIO";
  } else if (/ffmpeg|postprocess|merger|conversion/i.test(s)) {
    category = "CONVERSION_FAILED";
  } else if (
    /timed out|timeout|connection reset|incomplete read|unable to download|HTTP Error 5\d\d/i.test(s)
  ) {
    category = "NETWORK_FAILED";
  }

  return { category, message: CATEGORY_MESSAGE[category] };
}

// The SSRF guard lives in ip-guard.ts, where it has its own tests. Re-exported
// so everything that already asks this module for it keeps working.
export { isSafeUrl } from "./ip-guard";

export type YtDlpFormat = {
  format_id: string;
  ext: string;
  url?: string;
  resolution?: string;
  height?: number;
  width?: number;
  vcodec?: string;
  acodec?: string;
  filesize?: number | null;
  filesize_approx?: number | null;
  format_note?: string;
  tbr?: number;
  /**
   * How the stream is delivered: "https" and "http" can be fetched from the CDN
   * directly, while "m3u8_native", "dash" and friends are manifests of further
   * requests. The difference decides whether a download can bypass the proxy.
   */
  protocol?: string;
};

export type YtDlpInfo = {
  id: string;
  title?: string;
  thumbnail?: string;
  duration?: number;
  uploader?: string;
  extractor?: string;
  extractor_key?: string;
  formats?: YtDlpFormat[];
  /** True while a stream is on air. */
  is_live?: boolean | null;
};

// format_id as reported by yt-dlp is restricted to this charset. Reject
// anything else before it reaches the -f flag.
const FORMAT_ID_RE = /^[A-Za-z0-9_+.\-]{1,64}$/;

export function isValidFormatId(id: string): boolean {
  return FORMAT_ID_RE.test(id);
}

export class UnsupportedSiteError extends Error {}

function runYtDlp(args: string[], timeoutMs = 30_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(YTDLP_PATH, args, { windowsHide: true });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("yt-dlp timed out"));
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        if (/No suitable extractor/i.test(stderr)) {
          reject(new UnsupportedSiteError(stderr));
          return;
        }
        reject(new Error(stderr || `yt-dlp exited with code ${code}`));
        return;
      }
      resolve(stdout);
    });
  });
}

export class PlatformBlockedError extends Error {}

/**
 * This site refuses our address and there is no other address configured.
 *
 * Distinct from PlatformBlockedError, which means we tried and were turned
 * away. This one means there is nothing left to try, so it is worth failing
 * immediately rather than spending a concurrency slot proving it again.
 */
export class SiteUnavailableHereError extends Error {}

/**
 * Parses extractor output, failing with something recognisable.
 *
 * A bare JSON.parse throws "Unexpected token ..." naming the offending
 * character, which matches none of the failure patterns and so reports as a
 * generic unknown error. Tagging it distinguishes "the site refused us" from
 * "yt-dlp exited cleanly but did not give us JSON", which are unrelated
 * problems that were previously indistinguishable from outside the server.
 */
function parseInfoJson(stdout: string): YtDlpInfo {
  const text = (stdout || "").trim();
  if (!text) {
    throw new Error("emptyout: no output from extractor");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`badjson: extractor returned ${text.length} bytes that are not JSON`);
  }
  // yt-dlp can print a bare `null` and exit cleanly. Passed on, that crashed
  // the lookup route on `info.extractor_key` ("Cannot read properties of
  // null", 3 times in the log) instead of reporting a failed lookup.
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("emptyout: extractor returned no video information");
  }
  return parsed as YtDlpInfo;
}

// Turns a raw yt-dlp failure into an honest, specific message, so a deleted
// video, a photo-only post, a login wall and a real outage don't all show the
// same scary text. Returns the HTTP status to use alongside it.
export function userFacingError(err: unknown): {
  error: string;
  status: number;
  code: string;
} {
  if (err instanceof UnsupportedSiteError) {
    return {
      error: "That link isn't from a site we can download from.",
      status: 400,
      code: "UNSUPPORTED_SITE",
    };
  }
  const msg = err instanceof Error ? err.message : String(err);

  // Deliberately not the "try again in a bit" wording used for a temporary
  // block. Retrying will not help: there is no address here this site accepts,
  // and telling someone to wait for a state that will not change is worse than
  // telling them plainly to use a different link.
  // Our relay is down, not the platform. Saying "this site is blocking our
  // server, it usually clears up soon" was wrong in both halves: nothing is
  // blocking anything, and whether it clears up depends on a machine coming
  // back rather than on waiting.
  if (err instanceof ProxyUnreachableError) {
    const site = msg.replace(/^www[.]/, "");
    return {
      error: site
        ? `${site} downloads are briefly unavailable. Everything else on the site still works.`
        : "These downloads are briefly unavailable. Everything else on the site still works.",
      status: 503,
      code: "RELAY_DOWN",
    };
  }
  if (err instanceof SiteUnavailableHereError) {
    const site = msg.replace(/^www\./, "");
    return {
      error: site
        ? `We can't fetch from ${site} here. Everything else on the site still works.`
        : "We can't fetch from that site here. Everything else still works.",
      status: 503,
      code: "SITE_UNAVAILABLE_HERE",
    };
  }
  if (err instanceof VisitorAgeCheckError || /^age check country: /i.test(msg)) {
    return { error: AGE_CHECK_COUNTRY_MESSAGE, status: 451, code: "AGE_CHECK_COUNTRY" };
  }
  // The server is in France, and these sites hold videos back from French
  // visitors until they prove their age. Measured from the server on
  // 2026-10-19: XVideos and xHamster's newest videos had no player direct or
  // through any WARP exit (xHamster's page says userCountry France,
  // isAgeVerificationRequired true; the exits are in Strasbourg). Pornhub is
  // patchier: of two current videos, each worked from one address and not the
  // others, which the pool fallback now uses. (A first reading that Pornhub
  // refused every video came from a test video that had been deleted.) This
  // is reached only once every address has said no. It was reported as a sign
  // in being needed or as "no video at that link", which sent visitors looking
  // for a fault in their link. If the server moves country, revisit this.
  // Since 2026-12-22 the lookup first goes round the wall through Tor (see
  // region-exit.ts), so this is reached when that failed too, or when the
  // visitor's own country asks for the check.
  // Eporner shows the server a page titled "Age verification" with no
  // player, direct and through every exit (all in France, checked
  // 2026-12-21), and yt-dlp then says it cannot find the video's hash: 13
  // lookups in the week were told "Couldn't read that link" for it.
  if (
    /\[(?:PornHub|YouPorn|RedTube|Tube8|XVideos|XNXX|XHamster)[^\]]*\][^\n]*(?:no video formats|redirection detected|requires? login|only works when logged)|\[Eporner\][^\n]*unable to extract hash/i.test(
      msg,
    )
  ) {
    return {
      error:
        "This site asks visitors from our server's country to prove their age first, so it won't give us the video. Other sites still work.",
      status: 451,
      code: "AGE_CHECK_REGION",
    };
  }
  // Sites yt-dlp refuses by design, naming the reason in brackets: [DRM] for
  // sites built on copy protection, [Piracy] and [Liability] for sites its
  // makers will not support. suno.com and udio.com are on the liability list,
  // so no suno.com link can work here. 22 such lookups in the recent log were
  // told "Couldn't read that link", which invites a retry that never works.
  if (/\[DRM\][^\n]*DRM protection/i.test(msg)) {
    return {
      error: "This site protects its videos with DRM, so they can't be downloaded.",
      status: 422,
      code: "DRM_PROTECTED",
    };
  }
  if (/\[(?:Liability|Piracy)\][^\n]*(?:will not be supported|no longer supported)/i.test(msg)) {
    return {
      error: "Downloads from this site aren't supported.",
      status: 400,
      code: "SITE_NOT_SUPPORTED",
    };
  }
  // X: an account that was suspended, and a post with no video yt-dlp can
  // reach (a photo post with no photos left, a video marked sensitive, which
  // needs a login, or one removed). Photo posts themselves are listed from X's
  // embed data before this is reached.
  if (/\[twitter[^\]]*\][^\n]*\bSuspended\b/.test(msg)) {
    return {
      error: "The account that posted this was suspended, so its videos can't be reached.",
      status: 422,
      code: "MEDIA_REMOVED",
    };
  }
  if (/\[twitter[^\]]*\][^\n]*(?:Video #\d+ is unavailable|No video could be found|is not a video)/i.test(msg)) {
    return {
      error:
        "There's no video in this X post that we can reach. It may be a photo or text post, marked sensitive, which needs a login, or removed.",
      status: 422,
      code: "NO_FORMATS",
    };
  }
  // A Facebook video address that answers 404 is gone or was cut short when
  // copied. (pfbid post addresses have their own message below.)
  if (/\[facebook[^\]]*\]\s*\d+:[^\n]*HTTP Error 404/i.test(msg)) {
    return {
      error: "This Facebook video was removed, or the link was cut short when it was copied.",
      status: 422,
      code: "MEDIA_REMOVED",
    };
  }
  // Instagram sends an empty answer for posts only signed in viewers can see.
  if (/\[Instagram[^\]]*\][^\n]*empty media response/i.test(msg)) {
    return {
      error: "This Instagram post can only be seen when signed in, or it's private, so it can't be downloaded.",
      status: 422,
      code: "LOGIN_REQUIRED",
    };
  }
  // TikTok withholds some posts from some countries, saying so in these words.
  if (/\[TikTok[^\]]*\][^\n]*IP address is blocked from accessing this post/i.test(msg)) {
    return {
      error: "TikTok doesn't show this post in our server's region, so we can't reach it.",
      status: 451,
      code: "GEO_BLOCKED",
    };
  }
  // Commons answers for a file that was deleted, renamed or misspelled with no
  // file details at all, which yt-dlp reports as "Unable to extract video
  // info". 4 lookups in the five days after the Commons link fix, each one
  // after a 16 second tour of the proxy pool (now skipped, see worthProxyRetry).
  if (/\[wikimedia\.org\][^\n]*Unable to extract video info/i.test(msg)) {
    return {
      error:
        "This file isn't on Wikimedia Commons. It may have been deleted or renamed, or the link was cut short when it was copied.",
      status: 422,
      code: "MEDIA_REMOVED",
    };
  }
  if (err instanceof LiveNowError || /^live now: /i.test(msg)) {
    return {
      error: "This live stream is still on air. Once it ends and YouTube keeps the recording, paste the link again.",
      status: 422,
      code: "LIVE_NOW",
    };
  }
  // Three answers about the link itself, all told "Couldn't read that link"
  // until 2026-12-25 and counted as failures of ours.
  if (/\[youtube:truncated_id\]/i.test(msg)) {
    return {
      error: "This YouTube link was cut short when it was copied. Copy the whole link and paste it again.",
      status: 422,
      code: "LINK_CUT_SHORT",
    };
  }
  if (/\[youtube[^\]]*\][^\n]*(?:Premieres in|live event will begin)/i.test(msg)) {
    return {
      error: "This video hasn't started yet. Paste the link again once it has been shown.",
      status: 422,
      code: "NOT_STARTED",
    };
  }
  if (/\[youtube[^\]]*\][^\n]*(?:Music Premium members|members.only)/i.test(msg)) {
    return {
      error: "Only paying members of YouTube or of this channel can watch this video, so it can't be downloaded here.",
      status: 422,
      code: "MEMBERS_ONLY",
    };
  }
  // A document, such as a PDF on Commons (NotMediaError, from the lookup).
  if (/^not media: /i.test(msg)) {
    return {
      error: "This link is a document, not a video, audio or photo, so there's nothing here to save.",
      status: 422,
      code: "NOT_MEDIA",
    };
  }
  // Facebook leaves the video out of the page for anyone not signed in when
  // the post is limited to friends, groups or adults, and yt-dlp then says
  // "Cannot parse data". It is reached only after the pool has been tried, and
  // measured on 2026-10-19 the links that still failed here had no video in
  // their page from a home connection either. yt-dlp's maintainers answer the
  // same reports with "you need cookies", which this site does not use.
  if (/\[facebook[^\]]*\][^\n]*Cannot parse data/i.test(msg)) {
    return {
      error:
        "This Facebook video can only be watched when signed in, or it was taken down, so it can't be downloaded here.",
      status: 422,
      code: "LOGIN_ONLY",
    };
  }
  // A Facebook post (a pfbid address, which /share/p/ links lead to) with no
  // video in its page sends yt-dlp on to video.php?v=<post id>, which answers
  // 404. Measured 2026-10-19 from a home connection too: the posts that failed
  // this way were a photo post and posts that show nothing when signed out.
  if (/\[facebook[^\]]*\]\s*pfbid[^\n]*HTTP Error 404/i.test(msg)) {
    return {
      error:
        "There's no video in this Facebook post that we can reach. It may be a photo or text post, or only signed in viewers can see it.",
      status: 422,
      code: "NO_FORMATS",
    };
  }
  // Copy protection, found at lookup (DrmProtectedError) or reported by the
  // extractor itself. Final, and nothing here tries to get around it.
  if (/DRM protected/i.test(msg)) {
    return {
      error: "This video is copy protected, so it can't be downloaded.",
      status: 422,
      code: "DRM_PROTECTED",
    };
  }
  // Vimeo links are read through the embed player (see share-links.ts), and
  // an owner can limit their embed to their own websites. Everyone else gets a
  // 401, a 403 or "embed-only video", which the block check below would call a
  // temporary block of our server and invite a retry that can never work.
  // Pasting the page the video plays on does work: page-embeds.ts finds the
  // player there and sends the page along, which is what the limit asks for.
  if (/\[vimeo[^\]]*\][^\n]*(?:HTTP Error 40[13]|embed.only video)/i.test(msg)) {
    return {
      error:
        "The owner of this Vimeo video only lets it play on their own website. Paste the address of the page where you watched it instead.",
      status: 422,
      code: "EMBED_ONLY",
    };
  }
  // Ahead of the block check: an age gate is about the video, and retrying
  // will never get past it, so it must not read as a temporary block.
  if (/confirm your age|age.?restrict|inappropriate for some users/i.test(msg)) {
    return {
      error: "This video is age restricted and needs a sign in, so it can't be fetched.",
      status: 422,
      code: "AGE_RESTRICTED",
    };
  }
  if (err instanceof PlatformBlockedError || isBlockedByPlatform(msg)) {
    return {
      error:
        "This site is blocking our server right now. It usually clears up soon, try again in a bit, or try a link from another site.",
      status: 503,
      code: "UPSTREAM_BLOCKED",
    };
  }
  if (/timed out|timeout/i.test(msg)) {
    return {
      error: "That took too long and timed out. Please try again.",
      status: 504,
      code: "EXTRACTOR_TIMEOUT",
    };
  }
  // A platform that now requires an account, as opposed to one video being
  // private. Vimeo answers "The web client only works when logged-in" for every
  // video, which fell through to the generic "couldn't read that link" and read
  // like a fault on our side. It is not: nothing here will make it work, and
  // saying so is more useful than inviting a retry.
  if (
    /only works when logged.?in|requires? (?:a )?login|you must be logged in|log ?in to (?:view|watch|continue)|log ?in for access|only available for registered users/i.test(
      msg,
    )
  ) {
    return {
      error: "This needs a sign in to watch, so it can't be downloaded here.",
      status: 422,
      code: "LOGIN_REQUIRED",
    };
  }
  if (/is private|private video|this (?:video|post|reel) is private/i.test(msg)) {
    return {
      error: "This one is private, so it can't be downloaded.",
      status: 422,
      code: "PRIVATE",
    };
  }
  if (/age.?restrict|confirm your age|inappropriate for some users/i.test(msg)) {
    return {
      error: "This video is age restricted and needs a sign in, so it can't be fetched.",
      status: 422,
      code: "AGE_RESTRICTED",
    };
  }
  // Login walls in yt-dlp's own words, after the private and age checks, which
  // carry the same cookies hint and have answers of their own: Instagram
  // stories, TikTok posts limited to followers, Facebook posts hidden from
  // anyone signed out. 7 lookups in the week to 2026-12-21 were told
  // "Couldn't read that link" for these. The bot wall says it too, and is
  // answered further up.
  if (
    /log into an account|accessible in your browser without being logged.?in|use --cookies-from-browser or --cookies for the authentication/i.test(
      msg,
    )
  ) {
    return {
      error: "This needs a sign in to watch, so it can't be downloaded here.",
      status: 422,
      code: "LOGIN_REQUIRED",
    };
  }
  if (
    /video unavailable|video is unavailable|been removed|no longer available|account.*(terminated|closed|suspended)|removed by the (?:uploader|user)|has been deleted|not available anymore|this content isn'?t available|\[TikTok[^\]]*\][^\n]*video not available, status code/i.test(
      msg,
    )
  ) {
    return {
      error: "This video was removed or is no longer available.",
      status: 422,
      code: "MEDIA_REMOVED",
    };
  }
  // A page that is not there: a pin, a video or a post that was deleted, or a
  // link cut short. Facebook's own 404s are answered above.
  if (/unable to download (?:json metadata|webpage|api page)[^\n]*HTTP Error 404/i.test(msg)) {
    return {
      error: "Nothing was found at that link. It may have been removed, or the link was cut short when it was copied.",
      status: 422,
      code: "MEDIA_REMOVED",
    };
  }
  if (
    // Dailymotion answers in the server's language: "Le propriétaire de cette
    // vidéo ne souhaite pas la diffuser dans votre pays".
    /not available in your (?:country|region|location)|not made this video available in your country|geo.?restrict|returned error: geolocation|blocked it in your country|not available from your location|dans votre pays/i.test(
      msg,
    )
  ) {
    return {
      error: "This video is blocked in our server's region, so we can't reach it.",
      status: 451,
      code: "GEO_BLOCKED",
    };
  }
  if (
    /no video formats?|no video could be found|there is no video|unable to extract.*(?:video|media)|no media found|requested format is not available/i.test(
      msg,
    )
  ) {
    return {
      error: "No video found at that link. It may be a photo, a story, or a post with only text.",
      status: 422,
      code: "NO_FORMATS",
    };
  }
  if (/login required|requires? (?:a )?login|log ?in to|you must be logged in|please log in/i.test(msg)) {
    return {
      error: "This post needs a login to view, so it can't be downloaded.",
      status: 422,
      code: "LOGIN_REQUIRED",
    };
  }
  return {
    error:
      "Couldn't read that link. It may be private, region-locked, or the site changed something on their end.",
    status: 502,
    code: "UNKNOWN",
  };
}

/**
 * A short, safe fingerprint of a failure for the error response.
 *
 * Without this, every unrecognised failure looks identical from outside the
 * server and the only way to tell them apart is to read the logs on the box.
 * Contains no stderr, no paths and no credentials, just which yt-dlp error
 * shapes were present, so a failure can be diagnosed remotely.
 */
export function failureFingerprint(err: unknown): string {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  const marks: string[] = [];
  const add = (label: string, re: RegExp) => {
    if (re.test(msg)) marks.push(label);
  };
  add("http403", /http error 403|forbidden/);
  add("http401", /http error 401/);
  add("http404", /http error 404|not found/);
  add("http429", /http error 429|too many requests/);
  add("http5xx", /http error 5\d\d/);
  add("geo", /country|region|geo/);
  add("login", /login|sign in|authenticat/);
  add("m3u8", /m3u8|hls|fragment/);
  add("noformats", /no video formats|no formats found/);
  add("unsupported", /unsupported url|no suitable extractor/);
  add("dns", /getaddrinfo|name or service not known|dns/);
  add("conn", /connection (?:reset|refused|aborted)|econnreset|timed out/);
  add("proxy", /proxy|tunnel/);
  add("empty", /empty media response|returned empty/);
  add("badjson", /unexpected token|unexpected end of json|is not valid json|badjson/);
  add("emptyout", /emptyout|no output from extractor/);
  add("extractfail", /unable to extract|failed to extract|unable to download/);
  add("exitcode", /exited with code/);
  return marks.length ? marks.join("+") : "none";
}

/**
 * The extractor's own one-line reason, for the server log only.
 *
 * The fingerprint says which shapes were present; this says what the site
 * answered, which is what tells a photo post from a broken extractor. Without
 * it, 23 failed x.com lookups in three days could not be told apart from the
 * log. The video id, every URL and every file path are taken out: a URL can
 * carry the proxy's credentials, and which video a visitor wanted is not
 * something the log needs to keep.
 */
export function failureReason(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const line = msg.split("\n").find((l) => /^ERROR:/.test(l.trim())) ?? "";
  return line
    .trim()
    .replace(/^ERROR:\s*/, "")
    .replace(/^\[([^\]]+)\]\s*[^\s:]+:\s*/, "[$1] ")
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, "<url>")
    .replace(/(?:\/[\w.-]+){2,}/g, "<path>")
    .replace(/;\s*please report this issue.*$/i, "")
    .slice(0, 140);
}

/** Thrown at lookup for a video whose streams are encrypted. */
export class DrmProtectedError extends Error {
  constructor() {
    super("DRM protected");
  }
}

/**
 * Thrown at lookup for a stream that is still on air. Downloading one has no
 * end: yt-dlp keeps recording until it is stopped, which here is the job's ten
 * minute deadline, so the visitor would wait ten minutes for "That took too
 * long". Once the stream ends YouTube keeps the recording, and that works.
 */
/**
 * An age wall met by a visitor whose own country asks for the check, so the
 * route around the server's country was not offered (see region-exit.ts).
 */
export class VisitorAgeCheckError extends Error {
  constructor(host: string) {
    super(`age check country: ${host}`);
  }
}

export class LiveNowError extends Error {
  constructor() {
    super("live now: stream still on air");
  }
}

/** Thrown at lookup when every format is a document, such as a PDF. */
export class NotMediaError extends Error {
  constructor() {
    super("not media: document only");
  }
}

// A key tag naming a DRM system. Plain AES-128 is not one: that is ordinary
// HLS encryption with the key served alongside, which yt-dlp handles itself.
const DRM_KEY_TAG =
  /#EXT-X-(?:SESSION-)?KEY:[^\n]*(?:METHOD=SAMPLE-AES|KEYFORMAT="(?:com\.apple\.streamingkeydelivery|urn:uuid:))/i;

/**
 * Whether a Vimeo video's streams are DRM protected, asked before the visitor
 * is shown a list of qualities that can never be saved.
 *
 * Vimeo's player serves some videos with Apple FairPlay (measured 2026-10-19:
 * 76979871 encrypted, 22439234 clear), and yt-dlp lists them as ordinary
 * formats, finding out only once the download starts. One variant playlist
 * answers for the whole video. Only Vimeo's own CDN is asked, so nothing from
 * the extractor's output can point this request somewhere else, and any
 * failure to ask counts as "not protected", which is what happened before.
 */
export async function vimeoStreamsAreDrm(info: YtDlpInfo): Promise<boolean> {
  if (!/^vimeo/i.test(info.extractor_key || info.extractor || "")) return false;
  const probe = (info.formats ?? []).find((f) => {
    if (!f.url || !/^m3u8/i.test(f.protocol || "")) return false;
    try {
      const u = new URL(f.url);
      return u.protocol === "https:" && /(?:^|\.)vimeocdn\.com$/i.test(u.hostname);
    } catch {
      return false;
    }
  });
  if (!probe?.url) return false;
  try {
    const res = await fetch(probe.url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) {
      await res.arrayBuffer().catch(() => undefined);
      return false;
    }
    return DRM_KEY_TAG.test((await res.text()).slice(0, 65536));
  } catch {
    return false;
  }
}

/**
 * Whether a lookup through one pool exit failed because of that exit: refused,
 * not answering, or stalled. Those are worth another exit. A removed or
 * private video is not, and fails the same everywhere.
 *
 * "Failed to connect to www.instagram.com:443 over proxy" is the exit not
 * answering too, from the impersonating client's own wording. It was missing
 * here, so 6 Instagram lookups in the recent log stopped at that exit instead
 * of moving on to the next.
 */
function exitFailed(url: string, err: unknown): boolean {
  if (err instanceof ProxyUnreachableError) return true;
  if (err instanceof PlatformBlockedError && refusedThroughProxy(url, err.message)) return true;
  return err instanceof Error && (/timed out|timeout/i.test(err.message) || exitUnreachable(err.message));
}

// A lookup through the pool gives up starting new attempts after this long.
// Each attempt may take 35 seconds, so the last one still ends inside the
// browser's two minute wait.
const POOL_START_BY_MS = 70_000;

/**
 * Reads a link, with a way round a block on the server's country.
 *
 * visitorCountry is the two letter code of whoever asked, for the age rule in
 * region-exit.ts. Left out, an age wall is not routed round.
 */
// While Tor is what answers for YouTube, lookups go there first: asking the
// refused addresses first cost each visitor about a minute (see
// youtubeMayAnswerElsewhere in region-exit.ts). Fifteen minutes after the last
// time the pool failed and Tor answered, the pool is asked first again.
let youtubeViaRegionUntil = 0;
const YOUTUBE_REGION_WINDOW_MS = 15 * 60_000;

function youtubeTurnedUsAway(err: unknown): boolean {
  if (err instanceof PlatformBlockedError || err instanceof SiteUnavailableHereError) return true;
  return youtubeMayAnswerElsewhere(err instanceof Error ? err.message : "");
}

export async function fetchInfo(url: string, opts: { visitorCountry?: string | null } = {}): Promise<YtDlpInfo> {
  const country = opts.visitorCountry ?? null;
  const youtube = regionExitEnabled() && isYouTube(url);
  const started = Date.now();
  // Three circuits: one in a few meets YouTube's bot check, and each costs
  // seconds where the refused addresses cost a minute. When none answers, the
  // pool is asked as before and the same circuits are not asked again.
  let triedRegion = false;
  if (youtube && Date.now() < youtubeViaRegionUntil) {
    triedRegion = true;
    const got = await viaRegionExit(url, "geo", 3);
    if (got) return got;
    youtubeViaRegionUntil = 0;
  }
  const ageOk = regionExitAllowed("age", country);
  // Sites that wall the server's country for every video go round it first:
  // asking at home first only costs the visitor the refusal's time.
  const walled = regionExitEnabled() && wallsServerCountry(url);
  if (walled && ageOk) {
    const got = await viaRegionExit(url, "age", 2);
    if (got) return got;
  }
  try {
    return await fetchInfoRouted(url);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (err instanceof UnsupportedSiteError) throw err;
    // YouTube refusing every address of ours: Tor, twice if the browser's two
    // minutes still allow it.
    if (youtube && !triedRegion && youtubeTurnedUsAway(err)) {
      const got = await viaRegionExit(url, "geo", Date.now() - started < 60_000 ? 3 : 1);
      if (got) {
        youtubeViaRegionUntil = Date.now() + YOUTUBE_REGION_WINDOW_MS;
        return got;
      }
    }
    // Any other site that turned the server's country away: once round it,
    // twice for an age wall, whose circuits differ more often.
    if (regionExitEnabled() && !walled && !isYouTube(url)) {
      const kind: RegionKind | null = isAgeWall(msg) ? "age" : isCountryBlock(msg) ? "geo" : null;
      if (kind && regionExitAllowed(kind, country)) {
        const got = await viaRegionExit(url, kind, kind === "age" ? 2 : 1);
        if (got) return got;
      }
    }
    if (isAgeWall(msg) && ageCheckedCountry(country)) throw new VisitorAgeCheckError(safeHostname(url));
    throw err;
  }
}

/**
 * A lookup through the region exit, on up to `rounds` circuits. Null when the
 * exit is down or every circuit was turned away, so the caller goes on as it
 * would have without it. A final answer (removed, private, unsupported) is
 * thrown: it is the truth about the video, whichever country asked.
 */
async function viaRegionExit(url: string, kind: RegionKind, rounds: number): Promise<YtDlpInfo | null> {
  const host = safeHostname(url);
  if (!(await proxyReachable(regionExitBase()))) {
    console.warn(`[info] ${host}: the region exit is not answering`);
    return null;
  }
  const youtube = isYouTube(url);
  let botChecked = false;
  let exit: string | null = regionExit(url, kind);
  // YouTube's last try: its embedded player. Measured 2026-12-22, every
  // client but this one met the bot check on every Tor circuit for some
  // videos, while this one answered on each circuit tried, for each video.
  // It offers only the 360p file with sound (format 18), which downloads
  // through the circuit at about 0.4 MB/s, and an MP3 is made from it.
  // Better than nothing at all, which is what the other clients gave.
  const embedded = youtube ? ["--extractor-args", "youtube:player_client=web_embedded"] : null;
  // The circuits run out at three, which is no reason to skip the last try:
  // it goes out on the first circuit again.
  for (let round = 0; round <= rounds && (exit || round === rounds); round++) {
    const lastTry = round === rounds;
    // The extra round is only YouTube's embedded player, after a bot check.
    if (lastTry && !(embedded && botChecked)) break;
    const clientArgs = lastTry && embedded ? embedded : siteArgs(url);
    if (lastTry) exit = regionExit(url, kind);
    const release = await lookupLimiter.acquire(QUEUE_WAIT_MS);
    try {
      const stdout = await runYtDlp(
        [
          "--dump-single-json",
          "--no-playlist",
          "--no-warnings",
          ...EXTRACTOR_ARGS,
          ...networkArgs(),
          ...clientArgs,
          "--proxy",
          exit!,
          "--",
          url,
        ],
        45_000,
      );
      putInfo(url, stdout, exit!);
      console.log(`[info] ${host} answered through the region exit (${kind}${lastTry ? ", embedded player" : ""})`);
      return parseInfoJson(stdout);
    } catch (err) {
      if (err instanceof UnsupportedSiteError) throw err;
      const why = err instanceof Error ? err.message : String(err);
      if (youtube && /confirm you(?:'|’)?re not a bot/i.test(why)) botChecked = true;
      if (lastTry) break;
      // Turned away, out of time or a broken circuit: the next circuit leaves
      // from another address. Anything else is the video's own answer.
      const tryAgain =
        isAgeWall(why) ||
        isCountryBlock(why) ||
        (isYouTube(url) && youtubeMayAnswerElsewhere(why)) ||
        exitUnreachable(why) ||
        /timed out|timeout|unable to download (?:webpage|json)|HTTP Error (?:403|429|474|5\d\d)|connection (?:reset|refused|aborted)|SOCKS/i.test(why);
      console.warn(`[info] ${host}: region exit round ${round + 1} failed (${failureFingerprint(err)})`);
      if (!tryAgain) throw err;
      exit = nextRegionExit(exit ?? undefined);
    } finally {
      release();
    }
  }
  return null;
}

async function fetchInfoRouted(url: string): Promise<YtDlpInfo> {
  // Through the WARP pool when it has healthy exits. A refused or stalled exit
  // is dropped and the next one tried straight away, so the visitor is never
  // the one who finds out an address went bad, and never waits for a swap:
  // the manager replaces bad exits in the background.
  if (hostNeedsProxy(url) && poolActive()) {
    const tried: string[] = [];
    const host = safeHostname(url);
    const started = Date.now();
    let lastErr: unknown = null;
    // Four exits with a larger pool, but a new attempt is only started while
    // one more at the full per-exit budget still fits inside the browser's
    // two minutes.
    for (let attempt = 0; attempt < 4 && Date.now() - started < POOL_START_BY_MS; attempt++) {
      const exit = pickExit(tried, undefined, host);
      if (!exit) break;
      tried.push(exit);
      try {
        return await fetchInfoOnce(url, exit);
      } catch (err) {
        lastErr = err;
        if (!exitFailed(url, err)) throw err;
        // An exit that is unreachable, slow, or refused by YouTube (the site
        // the manager tests with) is out for everyone and retested. Refused
        // by another listed site, it is only out for that site.
        const unreachable =
          err instanceof ProxyUnreachableError || (err instanceof Error && /timed out|timeout/i.test(err.message));
        if (unreachable || isYouTube(url)) markExitBad(exit);
        else markExitBadFor(host, exit);
        console.log(`[info] ${host}: a pool exit failed (${failureFingerprint(err)}), trying another`);
      }
    }
    if (lastErr) throw lastErr;
  }

  try {
    return await fetchInfoOnce(url);
  } catch (err) {
    // The proxy's own address was refused. Rather than tell the visitor to
    // come back later, get the proxy a fresh address while they wait and ask
    // once more. Done outside the lookup slot, so a swap does not hold one of
    // the four slots other visitors need.
    const refused = err instanceof PlatformBlockedError && refusedThroughProxy(url, err.message);
    // WARP not answering at all. A fresh registration brings it back too, so
    // the visitor gets the same treatment rather than "briefly unavailable".
    const warpDown = err instanceof ProxyUnreachableError && rotateScriptPath() !== null;
    if ((refused || warpDown) && (await rotateProxyNow())) {
      console.log(
        `[info] ${safeHostname(url)}: ${refused ? "proxy address refused" : "proxy was down"}, it has a new one, asking again`,
      );
      return await fetchInfoOnce(url);
    }
    throw err;
  }
}

/**
 * A YouTube lookup asked once more with HLS kept, through the same route, after
 * the first ask found nothing without it (see markHlsOnly). A stream on air is
 * reported as such rather than offered: it has no end to download.
 */
async function askWithHls(
  base: string[],
  url: string,
  route: string[],
  timeout: number,
  exit?: string,
): Promise<YtDlpInfo> {
  let stdout: string;
  try {
    stdout = await runYtDlp([...base, ...siteArgs(url, true), ...route, "--", url], timeout);
  } catch (err) {
    // Refused on the second ask: the exit's fault, so fetchInfo moves on.
    if (exit && route.length > 0 && err instanceof Error && isAddressRefused(err.message)) {
      throw new PlatformBlockedError(err.message);
    }
    throw err;
  }
  const info = parseInfoJson(stdout);
  if (info.is_live) throw new LiveNowError();
  markHlsOnly(url);
  const via = route.length > 0 ? exit : undefined;
  putInfo(url, stdout, via);
  if (via) markExitGood(via);
  return info;
}

async function fetchInfoOnce(url: string, exit?: string): Promise<YtDlpInfo> {
  // Hold a concurrency slot for the whole lookup so a burst of requests can't
  // spawn unlimited yt-dlp processes.
  const release = await lookupLimiter.acquire(QUEUE_WAIT_MS);
  try {
    const base = [
      "--dump-single-json",
      "--no-playlist",
      "--no-warnings",
      ...EXTRACTOR_ARGS,
      ...networkArgs(),
    ];
    const yt = isYouTube(url);
    // YouTube gets a longer budget: multiple player clients plus retries take
    // more wall time than a single clean fetch. Through a pool exit it gets
    // less, because a stalled exit is better left for the next one: three
    // tries still fit inside the browser's two minutes.
    const timeout = yt ? (exit ? 35_000 : 60_000) : 30_000;

    // Try without the proxy first, when this site has not recently proved it
    // needs one. The host list was written when datacenter addresses were
    // being refused and has not been re-checked since; blocks lift, and the
    // only way to know today's answer is to ask. A success here means the
    // request cost no metered data at all.
    const host = safeHostname(url);
    const needsProxy = hostNeedsProxy(url);
    const haveProxy = proxyAvailable();

    // Nothing left to try. This site is on the list of ones that refuse a
    // datacenter address, it has recently proved it still does, and there is
    // no other address configured. Answering now costs nothing and keeps the
    // lookup slot free for the many sites that do work.
    const fp = extractorFingerprint();
    if (needsProxy && !haveProxy && !shouldTryDirect(host, fp)) {
      throw new SiteUnavailableHereError(host);
    }

    // Nothing will come of this: the site needs an address we reach through the
    // proxy, and the proxy is not answering. Better to say so now than after
    // two timeouts.
    if (needsProxy && haveProxy && !shouldTryDirect(host, fp) && !(await proxyReachable(exit))) {
      throw new ProxyUnreachableError(host);
    }

    if (needsProxy && shouldTryDirect(host, fp)) {
      try {
        // A shorter leash than the proxied attempt gets. A refusal normally
        // comes back in seconds, so this only bites when the site is silent
        // rather than saying no, and in that case waiting the full budget
        // before falling back would just make a blocked lookup feel broken.
        const stdout = await runYtDlp(
          [...base, ...siteArgs(url), "--", url],
          Math.min(timeout, 25_000),
        );
        recordDirectResult(host, true, fp);
        console.log(`[info] ${host} answered without the proxy`);
        putInfo(url, stdout);
        return parseInfoJson(stdout);
      } catch (directErr) {
        // Only a refusal of this address teaches us anything. A deleted video
        // or an unsupported link says nothing about routing, so it is left to
        // the normal path below rather than blamed on the connection.
        if (directErr instanceof UnsupportedSiteError) throw directErr;
        if (yt && directErr instanceof Error && emptyWithoutHls(directErr.message) && !isHlsOnly(url)) {
          try {
            const info = await askWithHls(base, url, [], Math.min(timeout, 25_000));
            recordDirectResult(host, true, fp);
            return info;
          } catch (hlsErr) {
            // A stream on air is the answer whichever way it is asked. Anything
            // else goes the normal way: through the proxy when there is one.
            if (hlsErr instanceof LiveNowError || !haveProxy) throw hlsErr;
          }
        }
        const blocked = directErr instanceof Error && isAddressRefused(directErr.message);
        if (blocked) {
          recordDirectResult(host, false, fp);
          console.log(
            haveProxy
              ? `[info] ${host} refused this address, using the proxy`
              : `[info] ${host} refused this address and no proxy is configured`,
          );
        }
        // With no proxy there is no second address to try, and the path below
        // would run the identical command again. Stop here instead.
        if (!haveProxy) {
          throw blocked ? new SiteUnavailableHereError(host) : directErr;
        }
      }
    }

    try {
      const stdout = await runYtDlp(
        [...base, ...siteArgs(url), ...proxyArgs(url, exit), "--", url],
        timeout,
      );
      putInfo(url, stdout, exit);
      if (exit && yt) markExitGood(exit);
      return parseInfoJson(stdout);
    } catch (err) {
      // Nothing without HLS: a stream on air, or one that just ended and is
      // still being processed. Asked once more with HLS kept (see markHlsOnly).
      if (yt && err instanceof Error && emptyWithoutHls(err.message) && !isHlsOnly(url)) {
        return await askWithHls(base, url, proxyArgs(url, exit), timeout, exit);
      }
      // Through a pool exit, a refusal goes straight back to fetchInfo, which
      // tries another exit: other player clients on a refused address only
      // spend the visitor's time.
      if (exit && err instanceof Error && isAddressRefused(err.message)) {
        throw new PlatformBlockedError(err.message);
      }
      // For YouTube, one bot-block deserves a second try with a different
      // client mix before we give up.
      if (yt && err instanceof Error && !(err instanceof UnsupportedSiteError) && isBlockedByPlatform(err.message)) {
        try {
          const stdout = await runYtDlp(
            [...base, ...siteArgs(url, true), ...proxyArgs(url, exit), "--", url],
            timeout,
          );
          putInfo(url, stdout, exit);
      return parseInfoJson(stdout);
        } catch (retryErr) {
          if (retryErr instanceof Error && isBlockedByPlatform(retryErr.message)) {
            noteIfProxyRefused(url, retryErr.message);
            throw new PlatformBlockedError(retryErr.message);
          }
          throw retryErr;
        }
      }
      // A rejected proxy login means the session suffix was not understood,
      // not that the site refused us. Retry once on the plain proxy so an
      // unsupported provider degrades instead of breaking every proxied site.
      if (
        PROXY_STICKY &&
        err instanceof Error &&
        proxyArgs(url, exit).length > 0 &&
        looksLikeProxyAuthFailure(err.message)
      ) {
        try {
          const stdout = await runYtDlp(
            [...base, ...siteArgs(url), ...plainProxyArgs(exit), "--", url],
            timeout,
          );
          console.warn(
            "[info] proxy rejected the sticky session; falling back to a plain proxy connection. Set YTDLP_PROXY_STICKY=0 if this persists.",
          );
          putInfo(url, stdout, exit);
      return parseInfoJson(stdout);
        } catch {
          // Keep the original error, which describes the real problem.
        }
      }

      // Last resort for any site: if this request did not already go through
      // the proxy and the failure looks like the platform refusing our
      // address, try once more from another address. This is what lets a
      // site that newly starts blocking datacenters keep working without
      // anyone editing the host list first.
      //
      // With the WARP pool that means the pool, not only the host's own exit.
      // Facebook holds some reels back from this server's address and hands
      // them to WARP: measured 2026-10-19, reel 1147657863865665 had no video
      // in its page direct and worked through all five exits, twice. Leaning on
      // the host exit alone failed whenever the pool manager was replacing it
      // after a YouTube flag. Some sites answer differently per address and
      // per request as well: two current Pornhub videos, same minute, one gave
      // formats direct and none through two exits, the other none direct and
      // formats through one exit. So up to four exits are tried, chosen to
      // avoid ones this site turned away lately and IPv6 blocks already tried,
      // an unreachable one is marked for the manager, and only a final answer
      // (removed, private, unsupported) stops early. The exit that worked is kept with the
      // lookup, so the download reads from it too.
      if (
        err instanceof Error &&
        !(err instanceof UnsupportedSiteError) &&
        proxyArgs(url, exit).length === 0 &&
        proxyAvailable() &&
        worthProxyRetry(err.message)
      ) {
        // Picked one at a time rather than all up front, so each pick knows
        // what the attempts before it learned.
        const pooled = poolActive();
        const tried: string[] = [];
        for (let attempt = 0; attempt < (pooled ? 4 : 1); attempt++) {
          const via = pooled ? pickExit(tried, undefined, host) : exit;
          if (pooled && !via) break;
          if (via) tried.push(via);
          try {
            const stdout = await runYtDlp(
              [...base, ...siteArgs(url), ...forceProxyArgs(url, via), "--", url],
              timeout,
            );
            console.warn(`[info] ${host} failed direct and succeeded through ${via ? "a pool exit" : "the proxy"}`);
            putInfo(url, stdout, via);
            return parseInfoJson(stdout);
          } catch (retryErr) {
            const why = retryErr instanceof Error ? retryErr.message : String(retryErr);
            if (!via) break;
            // Unreachable is the exit's fault for every site; turned away is
            // this site's view of it alone.
            if (exitUnreachable(why)) markExitBad(via);
            else markExitBadFor(host, via);
            // The next exit may well get a different answer, unless this one
            // was final. Either way the original error is what gets reported,
            // as it describes the real problem better than a failed retry.
            if (exitBroke(why) || worthProxyRetry(why)) continue;
            break;
          }
        }
      }
      if (err instanceof Error && isBlockedByPlatform(err.message)) {
        noteIfProxyRefused(url, err.message);
        throw new PlatformBlockedError(err.message);
      }
      throw err;
    }
  } finally {
    release();
  }
}

/**
 * Whether a failure came through the proxy and was aimed at the address itself.
 *
 * Both conditions matter. A refusal of this server's own address is old news
 * and a new proxy address would not change it. A bare 403 is usually an
 * expired or mis-signed media link, and swapping the exit address over one
 * would only cut off downloads in progress.
 */
export function refusedThroughProxy(url: string, message: string): boolean {
  return proxyArgs(url).length > 0 && isAddressRefused(message);
}

/** Leaves a note for ops/warp-rotate.sh, the backstop on cron. */
export function noteIfProxyRefused(url: string, message: string): void {
  if (refusedThroughProxy(url, message)) noteProxyRefused(safeHostname(url));
}

// Hostname only: full URLs can carry tokens, and logs are not the place.
function safeHostname(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return "unknown";
  }
}

// Cap on how many videos a single playlist request will list/handle. Keeps
// one person pasting a giant channel from overloading the server.
export const MAX_PLAYLIST_ITEMS = 25;

export type PlaylistEntry = {
  title: string;
  url: string;
  duration: number | null;
};

export type PlaylistInfo = {
  title: string;
  entries: PlaylistEntry[];
  truncated: boolean;
};

type RawFlatEntry = {
  title?: string;
  url?: string;
  webpage_url?: string;
  id?: string;
  duration?: number;
};

// Lists the videos in a playlist without extracting each one fully. This uses
// --flat-playlist, which reads the playlist page and is far more reliable than
// full extraction (it keeps working even when a site blocks video downloads).
// Returns null when the URL isn't actually a playlist.
export async function fetchPlaylist(url: string): Promise<PlaylistInfo | null> {
  const release = await lookupLimiter.acquire(QUEUE_WAIT_MS);
  try {
    const stdout = await runYtDlp([
      "--flat-playlist",
      "--dump-single-json",
      "--no-warnings",
      ...EXTRACTOR_ARGS,
      ...networkArgs(),
      ...siteArgs(url),
      ...proxyArgs(url),
      "--playlist-end",
      String(MAX_PLAYLIST_ITEMS + 1),
      "--",
      url,
    ]);
    const data = JSON.parse(stdout) as {
      _type?: string;
      title?: string;
      entries?: RawFlatEntry[];
    };
    if (data._type !== "playlist" || !Array.isArray(data.entries)) return null;

    const all = data.entries.filter(Boolean);
    const truncated = all.length > MAX_PLAYLIST_ITEMS;
    const entries: PlaylistEntry[] = all
      .slice(0, MAX_PLAYLIST_ITEMS)
      .map((e) => ({
        title: e.title || e.id || "Untitled",
        url: e.url || e.webpage_url || "",
        duration: typeof e.duration === "number" ? e.duration : null,
      }))
      .filter((e) => e.url);

    return { title: data.title || "Playlist", entries, truncated };
  } finally {
    release();
  }
}
