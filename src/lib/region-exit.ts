// A way out of the server's own country, for sites that hold videos back from
// it.
//
// The server and every WARP exit are placed in France (Cloudflare's trace says
// loc=FR for both), and some sites answer France differently from the rest of
// the world. Measured on 2026-12-22:
//
//   xHamster, XVideos, Eporner  an age check page with no player, direct and
//                               through every exit; through Tor, the video
//   Pornhub                     patchy through the exits; through Tor, the
//                               video
//   YouTube                     refuses Tor outright ("Sign in to confirm
//                               you're not a bot"), so it is never sent here
//
// The exit is the Tor client on the server (ops/tor/torrc), whose exits are
// held to countries without such a wall. Only the page is read through it
// where the site allows: XVideos, xHamster and Eporner then hand the file to
// the server directly at 5 to 9 MB/s, against about 1 MB/s through Tor.
// Pornhub ties its file links to the reading address (HTTP 474 from anywhere
// else), so its files come through Tor, at about 0.5 MB/s.
//
// Each lookup gets its own circuit, named by the link (IsolateSOCKSAuth in the
// torrc), and the download asks for the same name, so it leaves from the
// address that read the page. A circuit is kept for 30 minutes
// (MaxCircuitDirtiness), longer than a lookup is remembered.
//
// No other module is imported here, so the tests can load this file as it is.

import { createHash } from "node:crypto";

const RAW = (process.env.REGION_EXIT_PROXY ?? "socks5h://127.0.0.1:9050").trim();

/** Off when REGION_EXIT_PROXY is "off" or empty. */
export function regionExitEnabled(): boolean {
  return RAW !== "" && RAW.toLowerCase() !== "off";
}

/** The proxy without any circuit name, for the reachability probe. */
export function regionExitBase(): string {
  return RAW;
}

/**
 * Why a link goes out this way. "age": an adult site that asks the server's
 * country for proof of age. "geo": any other block on the server's country.
 */
export type RegionKind = "age" | "geo";

// Three circuits at most for one link: one, and two more after a refusal or a
// crawl.
const MAX_ROUNDS = 3;
const NAME = /^ps(age|geo)-([0-9a-f]{10})-(\d)$/;

function build(kind: RegionKind, tag: string, round: number): string {
  const u = new URL(RAW);
  u.username = `ps${kind}-${tag}-${round}`;
  // stickyProxyUrl leaves a password that already names a session alone, so
  // the download asks for exactly the circuit the lookup used.
  u.password = "x_session-tor";
  return u.toString();
}

/** The circuit a lookup of this link uses, and its download after it. */
export function regionExit(url: string, kind: RegionKind, round = 0): string {
  const tag = createHash("sha256").update(url).digest("hex").slice(0, 10);
  return build(kind, tag, round);
}

function parse(exit: string | undefined): { kind: RegionKind; tag: string; round: number } | null {
  if (!exit || !regionExitEnabled()) return null;
  try {
    const u = new URL(exit);
    const base = new URL(RAW);
    if (u.protocol !== base.protocol || u.hostname !== base.hostname || u.port !== base.port) return null;
    const m = NAME.exec(decodeURIComponent(u.username));
    return m ? { kind: m[1] as RegionKind, tag: m[2]!, round: Number(m[3]) } : null;
  } catch {
    return null;
  }
}

export function isRegionExit(exit: string | undefined): boolean {
  return parse(exit) !== null;
}

export function regionKindOf(exit: string | undefined): RegionKind | null {
  return parse(exit)?.kind ?? null;
}

/** A fresh circuit for the same link, or null once three have been used. */
export function nextRegionExit(exit: string | undefined): string | null {
  const p = parse(exit);
  if (!p || p.round + 1 >= MAX_ROUNDS) return null;
  return build(p.kind, p.tag, p.round + 1);
}

// Sites that wall the server's country for every video, measured above, so
// their lookups go out this way first instead of failing at home first.
// xnxx is XVideos' sister site, behind the same wall. Others behind such a
// wall (YouPorn, RedTube, Tube8) are reached by the fallback in fetchInfo,
// after their usual route fails.
const WALLED_HOSTS =
  /(?:^|\.)(?:xhamster\d*\.(?:com|desi|one)|xvideos\d*\.(?:com|es)|xnxx\d*\.(?:com|tv)|pornhub\.(?:com|org|net)|eporner\.com)$/i;

export function wallsServerCountry(rawUrl: string): boolean {
  try {
    return WALLED_HOSTS.test(new URL(rawUrl).hostname);
  } catch {
    return false;
  }
}

/**
 * An age wall, as yt-dlp reports it. Kept the same as the AGE_CHECK_REGION
 * test in userFacingError (ytdlp.ts); test/region-exit.test.mjs holds the two
 * to the same samples.
 */
export function isAgeWall(message: string): boolean {
  return /\[(?:PornHub|YouPorn|RedTube|Tube8|XVideos|XNXX|XHamster)[^\]]*\][^\n]*(?:no video formats|redirection detected|requires? login|only works when logged)|\[Eporner\][^\n]*unable to extract hash/i.test(
    message || "",
  );
}

/**
 * Any other site holding a video back from the server's country. YouTube is
 * left out here: it has its own test below, as more than its country blocks
 * send it round.
 */
export function isCountryBlock(message: string): boolean {
  const s = message || "";
  if (/\[youtube[^\]]*\]/i.test(s)) return false;
  return /not (?:made this video )?available in your (?:country|region)|geo.?restrict|ne souhaite pas la diffuser dans votre pays|IP address is blocked from accessing this post/i.test(
    s,
  );
}

/**
 * YouTube turning the server away, as opposed to answering about the video.
 * From 02:00 UTC on 2026-12-22 its player API answered HTTP 403 to the server
 * and to every WARP exit, so lookups found "only images", while the same
 * lookup through three Tor circuits (exits outside France) listed every format
 * up to 1080p, and downloads ran at 0.7 to 1 MB/s. Its French country blocks
 * (21 lookups since 2026-12-20) are the same story.
 *
 * A private, removed, members only or age restricted video is the video's own
 * answer, and Tor would only say it again more slowly.
 */
export function youtubeMayAnswerElsewhere(message: string): boolean {
  const s = message || "";
  if (/confirm your age|age.restricted|private video|video is private|members.only|join this channel|been removed|removed by the uploader|account .*terminated|premieres? in|live event will begin/i.test(s)) {
    return false;
  }
  return /confirm you(?:'|’)?re not a bot|requested format is not available|only images are available|no video formats found|HTTP Error 403|unable to download api page|not made this video available in your country|blocked it in your country|claimed content|page needs to be reloaded/i.test(
    s,
  );
}

/**
 * Countries whose law has these sites check a visitor's age themselves. A
 * visitor from one of them is not offered the route around the server's
 * country: it would get them past a check their own country asks for. They
 * get what they would get from the site directly. The United States is in
 * whole because its laws are by state and the country database cannot tell
 * states apart.
 */
export const AGE_CHECK_COUNTRIES: ReadonlySet<string> = new Set(["FR", "GB", "DE", "IT", "IE", "US", "AU"]);

/**
 * Whether this visitor may be given the region exit for this kind of block.
 * An unknown country is not, for an age wall.
 */
export function regionExitAllowed(kind: RegionKind, visitorCountry: string | null | undefined): boolean {
  if (kind === "geo") return true;
  if (!visitorCountry) return false;
  return !AGE_CHECK_COUNTRIES.has(visitorCountry.toUpperCase());
}

/** The visitor's country asks for the age check: say so, not "our server's". */
export function ageCheckedCountry(visitorCountry: string | null | undefined): boolean {
  return Boolean(visitorCountry) && AGE_CHECK_COUNTRIES.has(visitorCountry!.toUpperCase());
}

/** What a visitor from such a country is told. */
export const AGE_CHECK_COUNTRY_MESSAGE =
  "This site asks visitors from your country to prove their age first, so we can't get the video for you.";
