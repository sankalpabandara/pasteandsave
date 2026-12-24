// Which yt-dlp failures count as the platform refusing our address.
//
// This decides two expensive things: the message a visitor reads, and whether
// the server throws away its WARP exit address for a new one. "Sign in to
// confirm your age" used to count, because the pattern matched "sign in to
// confirm" on its own, so an age-restricted video read as "this site is
// blocking our server" and cost a perfectly good address.
//
// Tested against the real functions in src/lib/ytdlp.ts, lifted out of the
// source, because that file cannot be loaded on its own here.
//
// Run: node --test test/failure-classes.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const src = fs.readFileSync(path.join(process.cwd(), "src", "lib", "ytdlp.ts"), "utf8");

function lift(name) {
  const start = src.indexOf(`export function ${name}(`);
  assert.notEqual(start, -1, `${name} not found in ytdlp.ts`);
  let depth = 0;
  for (let j = src.indexOf("{", start); j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) {
      // Drop the export and the type annotations so plain JavaScript runs it.
      const body = src
        .slice(start, j + 1)
        .replace(/^export /, "")
        .replace(/\(stderr: string\): boolean/, "(stderr)");
      return new Function(`${body}; return ${name};`)();
    }
  }
  throw new Error(`could not read ${name}`);
}

const isAddressRefused = lift("isAddressRefused");
const isBlockedByPlatform = lift("isBlockedByPlatform");
/** A function's body from the source, run with the named functions in scope. */
function liftWith(name, deps) {
  const start = src.indexOf(`export function ${name}(`);
  assert.notEqual(start, -1, `${name} not found in ytdlp.ts`);
  const open = src.indexOf("{", start);
  let depth = 0;
  for (let j = open; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) {
      return new Function(...Object.keys(deps), `return function ${name}(stderr) ${src.slice(open, j + 1)};`)(
        ...Object.values(deps),
      );
    }
  }
  throw new Error(`could not read ${name}`);
}
const exitUnreachable = liftWith("exitUnreachable", {});
const exitBroke = liftWith("exitBroke", { isAddressRefused, exitUnreachable });

// Copied from the production log, apostrophe and all.
const BOT_CURLY = "ERROR: [youtube] 9x5NAqblesc: Sign in to confirm you’re not a bot. Use --cookies";
const BOT_STRAIGHT = "ERROR: [youtube] 9x5NAqblesc: Sign in to confirm you're not a bot.";
const AGE = "ERROR: [youtube] MM3CdHqeH8g: Sign in to confirm your age. This video may be inappropriate";

test("the bot wall is a refusal, whichever apostrophe YouTube uses", () => {
  assert.equal(isAddressRefused(BOT_CURLY), true);
  assert.equal(isAddressRefused(BOT_STRAIGHT), true);
  assert.equal(isBlockedByPlatform(BOT_CURLY), true);
});

test("an age-restricted video is not our address being refused", () => {
  assert.equal(isAddressRefused(AGE), false);
  assert.equal(isBlockedByPlatform(AGE), false);
});

test("rate limits count as a refusal", () => {
  assert.equal(isAddressRefused("ERROR: unable to download video data: HTTP Error 429: Too Many Requests"), true);
});

test("a bare 403 is a block worth reporting but not a reason to swap the address", () => {
  // Usually an expired or mis-signed media link, not our address.
  const msg = "ERROR: unable to download video data: HTTP Error 403: Forbidden";
  assert.equal(isBlockedByPlatform(msg), true);
  assert.equal(isAddressRefused(msg), false);
});

// userFacingError has a return type with braces in it, so it is lifted from
// the body that follows the signature, with stand ins for the classes it tests.
function liftUserFacingError() {
  const start = src.indexOf("export function userFacingError(");
  assert.notEqual(start, -1);
  const open = src.indexOf("} {", start) + 2;
  let depth = 0;
  for (let j = open; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) {
      return new Function(
        "isBlockedByPlatform",
        `class UnsupportedSiteError extends Error {}
         class ProxyUnreachableError extends Error {}
         class SiteUnavailableHereError extends Error {}
         class PlatformBlockedError extends Error {}
         class LiveNowError extends Error {}
         class VisitorAgeCheckError extends Error {
           constructor(host) { super("age check country: " + host); }
         }
         const AGE_CHECK_COUNTRY_MESSAGE = "This site asks visitors from your country to prove their age first, so we can't get the video for you.";
         function userFacingError(err) ${src.slice(open, j + 1)}
         return { userFacingError, PlatformBlockedError, VisitorAgeCheckError };`,
      )(isBlockedByPlatform);
    }
  }
  throw new Error("could not read userFacingError");
}
const { userFacingError, PlatformBlockedError, VisitorAgeCheckError } = liftUserFacingError();
const failureReason = (() => {
  const start = src.indexOf("export function failureReason(");
  const open = src.indexOf("{", start);
  let depth = 0;
  for (let j = open; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) {
      return new Function(`function failureReason(err) ${src.slice(open, j + 1)}; return failureReason;`)();
    }
  }
  throw new Error("could not read failureReason");
})();

// Copied from the server on 2026-10-19, which is in France.
const PORNHUB_FR = "ERROR: [PornHub] ph5af5fef7c2aa7: Redirection detected; the video may be deleted or require login";
const XVIDEOS_FR =
  "ERROR: [XVideos] ucfifdo284a: No video formats found!; please report this issue on  https://github.com/yt-dlp/yt-dlp/issues?q= , filling out the appropriate issue template.";
const XHAMSTER_FR = "ERROR: [XHamster] xh58v06: No video formats found!; please report this issue on  https://github.com/yt-dlp/yt-dlp/issues";

test("the French age check is named as such, not as a missing sign in or video", () => {
  for (const msg of [PORNHUB_FR, XVIDEOS_FR, XHAMSTER_FR]) {
    const r = userFacingError(new Error(msg));
    assert.equal(r.code, "AGE_CHECK_REGION", msg);
    assert.equal(r.status, 451);
  }
});

test("no formats on any other site is still a photo or text post", () => {
  const r = userFacingError(new Error("ERROR: [twitter] 1790637656616943991: No video could be found in this tweet"));
  assert.equal(r.code, "NO_FORMATS");
  const ig = userFacingError(new Error("ERROR: [Instagram] abc: No video formats found!"));
  assert.equal(ig.code, "NO_FORMATS");
});

test("a Vimeo embed limited to its owner's sites is not called a block of our server", () => {
  const r401 = userFacingError(new Error("ERROR: [vimeo] 33951933: Unable to download webpage: HTTP Error 401: Unauthorized"));
  assert.equal(r401.code, "EMBED_ONLY");
  // A 403 matches the block check, which would invite a retry that cannot work.
  const r403 = userFacingError(
    new PlatformBlockedError('ERROR: [vimeo] 54469442: Got HTTP Error 403 when using impersonate target "chrome-146:macos-26".'),
  );
  assert.equal(r403.code, "EMBED_ONLY");
  // What yt-dlp says when it knows the video is embed only.
  const named = userFacingError(
    new Error("ERROR: [vimeo] 756714419: Cannot download embed-only video without embedding URL. Please call yt-dlp with the URL of the page"),
  );
  assert.equal(named.code, "EMBED_ONLY");
  assert.match(named.error, /page where you watched it/);
  // A 403 anywhere else is still a block.
  assert.equal(userFacingError(new Error("ERROR: unable to download video data: HTTP Error 403: Forbidden")).code, "UPSTREAM_BLOCKED");
});

test("a broken exit is told apart from a video that fails everywhere", () => {
  // Worth the next exit: these are about the exit.
  assert.equal(exitBroke("ERROR: Unable to download webpage: ('Unable to connect to proxy', ConnectionRefusedError(111))"), true);
  assert.equal(exitBroke("yt-dlp timed out"), true);
  assert.equal(exitBroke("ERROR: [youtube] x: Sign in to confirm you're not a bot"), true);
  // Not worth it: every exit would say the same.
  assert.equal(exitBroke("ERROR: [facebook] 1889836315019111: Cannot parse data; please report this issue on"), false);
  assert.equal(exitBroke("ERROR: [facebook] 1: This video is private"), false);
  // Unreachable is the exit's fault for every site; a bot wall is one site's
  // view of it, and only counts against it for that site.
  assert.equal(exitUnreachable("ERROR: ('Unable to connect to proxy', ConnectionRefusedError(111))"), true);
  assert.equal(exitUnreachable("ERROR: [youtube] x: Sign in to confirm you're not a bot"), false);
});

test("a Facebook video only signed in viewers can see says so", () => {
  const r = userFacingError(
    new Error("ERROR: [facebook] 1889836315019111: Cannot parse data; please report this issue on  https://github.com/yt-dlp/yt-dlp/issues?q= ,"),
  );
  assert.equal(r.code, "LOGIN_ONLY");
  assert.equal(r.status, 422);
  assert.doesNotMatch(r.error, /[-‐-―]/);
  // A post with no video in it, which yt-dlp follows on to a 404.
  const post = userFacingError(
    new Error("ERROR: [facebook] pfbid02oLEnD5sp1913zmAaXYttEYLp3hKxChKh6M3jBEcQQJeb5HSSXuuEX2PRhZrobucol: Unable to download webpage: HTTP Error 404: Not Found"),
  );
  assert.equal(post.code, "NO_FORMATS");
  assert.match(post.error, /photo or text post/);
  assert.doesNotMatch(post.error, /[-‐-―]/);
  // Other sites' parse errors are not claimed for Facebook.
  assert.notEqual(userFacingError(new Error("ERROR: [SomeSite] 1: Cannot parse data")).code, "LOGIN_ONLY");
});

// Copied from the server log on 2026-10-20, ids and addresses cut.
const SEEN = {
  liability: "ERROR: [Liability] This website is not supported and will not be supported.\nThere are legal reasons",
  piracy: "ERROR: [Piracy] This website is no longer supported since it has been determined to be primarily used for piracy.",
  drmSite: "ERROR: [DRM] The requested site is known to use DRM protection. It will NOT be supported.",
  suspended: "ERROR: [twitter] 1599108751385972737: Suspended",
  xUnavailable: "ERROR: [twitter] 1599108751385972737: Video #1 is unavailable",
  xNotVideo: "ERROR: [twitter] 1: Media #1 is not a video",
  fb404: "ERROR: [facebook] 1794878554585921: Unable to download webpage: HTTP Error 404: Not Found (caused by <HTTPError 404: Not Found>)",
  igEmpty: "ERROR: [Instagram] C1a: Instagram sent an empty media response. Check if this post is accessible in your browser without being logged-in.",
  ttIp: "ERROR: [TikTok] 7300: Your IP address is blocked from accessing this post",
  ttLogin: "ERROR: [TikTok] 7300: This post may not be comfortable for some audiences. Log in for access. Use --cookies-from-browser",
  dmFrench: "ERROR: [dailymotion] x8: Le propriétaire de cette vidéo ne souhaite pas la diffuser dans votre pays.",
  // 2026-10-25, a Commons file page for a file that does not exist.
  commonsMissing: "ERROR: [wikimedia.org] Does_not_exist.webm: Unable to extract video info; please report this issue on  https://github.com/yt-dlp/yt-dlp/issues",
  notMedia: "not media: document only",
  // 2026-10-25, the two Facebook lookups still logged as UNKNOWN.
  fbRegistered: "ERROR: [facebook] 1396940475856258: This video is only available for registered users. Use --cookies-from-browser or --cookies for the authentication.",
};

test("each failure seen in the log gets its own honest answer", () => {
  const code = (m) => userFacingError(new Error(m)).code;
  assert.equal(code(SEEN.liability), "SITE_NOT_SUPPORTED");
  assert.equal(code(SEEN.piracy), "SITE_NOT_SUPPORTED");
  assert.equal(code(SEEN.drmSite), "DRM_PROTECTED");
  assert.equal(code(SEEN.suspended), "MEDIA_REMOVED");
  assert.equal(code(SEEN.xUnavailable), "NO_FORMATS");
  assert.equal(code(SEEN.xNotVideo), "NO_FORMATS");
  assert.equal(code(SEEN.fb404), "MEDIA_REMOVED");
  assert.equal(code(SEEN.igEmpty), "LOGIN_REQUIRED");
  assert.equal(code(SEEN.ttIp), "GEO_BLOCKED");
  assert.equal(code(SEEN.ttLogin), "LOGIN_REQUIRED");
  assert.equal(code(SEEN.dmFrench), "GEO_BLOCKED");
  // A deleted X post found through the embed data.
  assert.equal(code("ERROR: [twitter] This post has been deleted"), "MEDIA_REMOVED");
  assert.equal(code(SEEN.commonsMissing), "MEDIA_REMOVED");
  assert.equal(code(SEEN.notMedia), "NOT_MEDIA");
  assert.equal(code(SEEN.fbRegistered), "LOGIN_REQUIRED");
  // A pfbid post with no video keeps its own answer.
  assert.equal(
    code("ERROR: [facebook] pfbid02r7N1Gw: Unable to download webpage: HTTP Error 404: Not Found (caused by <HTTPError 404: Not Found>)"),
    "NO_FORMATS",
  );
  // Other sites saying "unable to extract" keep the general answer.
  assert.equal(code("ERROR: [SomeSite] 1: Unable to extract video info"), "NO_FORMATS");
});

test("a Commons file that does not exist is not retried through the proxy pool", () => {
  const worthProxyRetry = lift("worthProxyRetry");
  assert.equal(worthProxyRetry(SEEN.commonsMissing), false);
  assert.equal(worthProxyRetry("ERROR: [SomeSite] 1: Unable to extract video info"), true);
});

test("none of those answers says unknown, and none has a dash", () => {
  for (const m of Object.values(SEEN)) {
    const r = userFacingError(new Error(m));
    assert.notEqual(r.code, "UNKNOWN", m);
    assert.doesNotMatch(r.error, /[-‐-―]/, r.error);
  }
});

test("an extractor that prints null is a failed lookup, not a crash", () => {
  const start = src.indexOf("function parseInfoJson(");
  const open = src.indexOf("{", start);
  let depth = 0, body = "";
  for (let j = open; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) { body = src.slice(open, j + 1); break; }
  }
  const parseInfoJson = new Function(`return function parseInfoJson(stdout) ${body.replace(/let parsed: unknown;/, "let parsed;").replace(/ as YtDlpInfo/g, "")};`)();
  assert.throws(() => parseInfoJson("null"), /emptyout/);
  assert.throws(() => parseInfoJson("[]"), /emptyout/);
  assert.throws(() => parseInfoJson(""), /emptyout/);
  assert.throws(() => parseInfoJson("<html>"), /badjson/);
  assert.equal(parseInfoJson('{"id":"x"}').id, "x");
});

test("a pool exit the impersonating client cannot reach counts as a broken exit", () => {
  const ig = "ERROR: [Instagram] C1a: Unable to download webpage: Failed to perform, curl: (7) Failed to connect to www.instagram.com:443 over proxy 127.0.0.1 after 0 ms";
  assert.equal(exitUnreachable(ig), true);
});

test("copy protection is final, whether found at lookup or by the extractor", () => {
  // DrmProtectedError carries exactly this message.
  assert.equal(userFacingError(new Error("DRM protected")).code, "DRM_PROTECTED");
  assert.equal(userFacingError(new Error("ERROR: [SomeSite] 1: This video is DRM protected")).code, "DRM_PROTECTED");
});

test("Vimeo's FairPlay key tag reads as DRM, plain AES and no key do not", () => {
  const m = src.match(/const DRM_KEY_TAG =\s*(\/.+\/i);/);
  assert.ok(m, "DRM_KEY_TAG not found in ytdlp.ts");
  const re = new Function(`return ${m[1]};`)();
  // From the variant playlists of 76979871 and 22439234, fetched 2026-10-19.
  assert.equal(
    re.test('#EXTM3U\n#EXT-X-VERSION:6\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://abc",KEYFORMAT="com.apple.streamingkeydelivery",KEYFORMATVERSIONS="1"\n'),
    true,
  );
  assert.equal(re.test('#EXT-X-KEY:METHOD=SAMPLE-AES-CTR,KEYFORMAT="urn:uuid:edef8ba9-79d6-4ace-a3c8-27dcd51d21ed"'), true);
  assert.equal(re.test('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="https://example.test/key"\n'), false);
  assert.equal(re.test("#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6.0,\nseg1.mp4\n"), false);
});

test("visible error text has no dashes or hyphens", () => {
  for (const msg of [PORNHUB_FR, "ERROR: [vimeo] 1: HTTP Error 401", "DRM protected"]) {
    assert.doesNotMatch(userFacingError(new Error(msg)).error, /[-\u2010-\u2015]/);
  }
});

test("the logged reason keeps what the site said and drops ids, URLs and paths", () => {
  assert.equal(
    failureReason(new Error("WARNING: x\nERROR: [twitter] 1790637656616943991: No video could be found in this tweet")),
    "[twitter] No video could be found in this tweet",
  );
  assert.equal(failureReason(new Error(XVIDEOS_FR)), "[XVideos] No video formats found!");
  const proxied = failureReason(
    new Error("ERROR: Unable to connect to socks5h://user:secret@1.2.3.4:1080 while writing /tmp/ps-abc/file.part"),
  );
  assert.doesNotMatch(proxied, /secret|1\.2\.3\.4|ps-abc/);
  assert.equal(failureReason(new Error("no error line here")), "");
});

test("a removed video is neither", () => {
  const msg = "ERROR: [youtube] abc: Video unavailable. This video has been removed by the uploader";
  assert.equal(isAddressRefused(msg), false);
  assert.equal(isBlockedByPlatform(msg), false);
});

// Copied from the server log for the week to 2026-12-21, ids cut. Each was
// answered "Couldn't read that link", which invites a retry that never works.
const WEEK = {
  ytGeo: "ERROR: [youtube] abcdefghijk: The uploader has not made this video available in your country\nYou might want to use a VPN or a proxy server (with --proxy) to workaround.",
  ytGone: "ERROR: [youtube] abcdefghijk: This video is unavailable",
  igStory: "ERROR: [instagram:story] 3123: This content is unavailable. Use --cookies-from-browser or --cookies for the authentication. See  <url>  for how to manually pass cookies",
  fbLoggedOut: "ERROR: [facebook] 1234: No video found. Check if this post is accessible in your browser without being logged-in. If it is not, then use --cookies-from-browser or --cookies for the authentication.",
  ttPermission: "ERROR: [TikTok] 7300: You do not have permission to view this post. Log into an account that has access. Use --cookies-from-browser or --cookies for the authentication.",
  ttGone: "ERROR: [TikTok] 7300: Video not available, status code 10231; please report this issue on  <url>",
  pin404: "ERROR: [Pinterest] 1234: Unable to download JSON metadata: HTTP Error 404: Not Found (caused by <HTTPError 404: Not Found>)",
};

test("this week's unread failures get their own answers", () => {
  const code = (m) => userFacingError(new Error(m)).code;
  assert.equal(code(WEEK.ytGeo), "GEO_BLOCKED");
  assert.equal(code(WEEK.ytGone), "MEDIA_REMOVED");
  assert.equal(code(WEEK.igStory), "LOGIN_REQUIRED");
  assert.equal(code(WEEK.fbLoggedOut), "LOGIN_REQUIRED");
  assert.equal(code(WEEK.ttPermission), "LOGIN_REQUIRED");
  assert.equal(code(WEEK.ttGone), "MEDIA_REMOVED");
  assert.equal(code(WEEK.pin404), "MEDIA_REMOVED");
});

// From the server log, 2026-12-18 to 2026-12-24.
test("links that are cut short, not shown yet or for members get their own answers", () => {
  const cut = "ERROR: [youtube:truncated_id] 2MDNq-pl8: Incomplete YouTube ID 2MDNq-pl8. URL https://www.youtube.com/watch?v=2MDNq-pl8 looks truncated.";
  const premiere = "ERROR: [youtube] abcdefghijk: Premieres in 10 hours";
  const soon = "ERROR: [youtube] abcdefghijk: This live event will begin in 3 hours.";
  const music = "ERROR: [youtube] abcdefghijk: This video is only available to Music Premium members";
  const channel = "ERROR: [youtube] abcdefghijk: Join this channel to get access to members-only content like this video, and other exclusive perks.";
  const code = (m) => userFacingError(new Error(m)).code;
  assert.equal(code(cut), "LINK_CUT_SHORT");
  assert.equal(code(premiere), "NOT_STARTED");
  assert.equal(code(soon), "NOT_STARTED");
  assert.equal(code(music), "MEMBERS_ONLY");
  assert.equal(code(channel), "MEMBERS_ONLY");
  assert.equal(code("ERROR: [bbc.co.uk] m0035zjr: bbc.co.uk returned error: geolocation"), "GEO_BLOCKED");
  // No other address would be told anything else, so none is asked.
  const worthProxyRetry = lift("worthProxyRetry");
  for (const m of [cut, premiere, soon, music, channel]) assert.equal(worthProxyRetry(m), false, m);
  assert.equal(worthProxyRetry("ERROR: [youtube] abcdefghijk: HTTP Error 403: Forbidden"), true);
});

test("the cookies hint does not take over answers that already had one", () => {
  const code = (m) => userFacingError(new Error(m)).code;
  // Private and age gated videos carry the same hint.
  assert.equal(code("ERROR: [youtube] abc: Private video. Sign in if you've been granted access to this video. Use --cookies-from-browser or --cookies for the authentication."), "PRIVATE");
  assert.equal(code("ERROR: [youtube] abc: Sign in to confirm your age. This video may be inappropriate for some users. Use --cookies-from-browser or --cookies for the authentication."), "AGE_RESTRICTED");
  // So does the bot wall, which is a block of our server and nothing else.
  assert.equal(code("ERROR: [youtube] abc: Sign in to confirm you’re not a bot. Use --cookies-from-browser or --cookies for the authentication."), "UPSTREAM_BLOCKED");
  // Facebook's own answers stay first.
  assert.equal(code("ERROR: [facebook] 1794878554585921: Unable to download webpage: HTTP Error 404: Not Found"), "MEDIA_REMOVED");
  assert.equal(code("ERROR: [facebook] 1: Cannot parse data"), "LOGIN_ONLY");
});

test("a stream still on air is told so, plainly and without dashes", () => {
  const live = userFacingError(new Error("live now: stream still on air"));
  assert.equal(live.code, "LIVE_NOW");
  assert.equal(live.status, 422);
  assert.doesNotMatch(live.error, /[-‐-―]/);
  for (const lang of ["en", "es", "pt", "id"]) {
    const dict = fs.readFileSync(path.join(process.cwd(), "src", "i18n", `${lang}.ts`), "utf8");
    assert.match(dict, /LIVE_NOW: "/, lang);
  }
});

const emptyWithoutHls = lift("emptyWithoutHls");
const worthProxyRetry = lift("worthProxyRetry");

test("a YouTube lookup that found nothing without HLS asks again with it", () => {
  // Measured 2026-12-21 on a stream that was on air, and the shape the week's
  // 23 failed lookups had.
  assert.equal(emptyWithoutHls("ERROR: [youtube] 4t4AQ15yj1M: No video formats found!; please report this issue"), true);
  assert.equal(emptyWithoutHls("ERROR: [youtube] abc: Requested format is not available. Use --list-formats for a list of available formats"), true);
  assert.equal(emptyWithoutHls(BOT_CURLY), false);
  assert.equal(emptyWithoutHls(WEEK.ytGeo), false);
});

test("a video blocked in this country is not toured through every exit", () => {
  // The exits are all in the same country, so none of them will get it.
  assert.equal(worthProxyRetry(WEEK.ytGeo), false);
  assert.equal(worthProxyRetry(WEEK.ytGone), false);
  assert.equal(worthProxyRetry(BOT_CURLY), true);
});

// classifyFailure has a typed return, so it is lifted from its body like
// userFacingError, with the one function it calls.
const classifyFailure = (() => {
  const start = src.indexOf("export function classifyFailure(");
  assert.notEqual(start, -1);
  const open = src.indexOf("} {", start) + 2;
  const messages = src.slice(src.indexOf("const CATEGORY_MESSAGE"), src.indexOf("};", src.indexOf("const CATEGORY_MESSAGE")) + 2)
    .replace(/: Record<FailureCategory, string>/, "");
  let depth = 0;
  for (let j = open; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) {
      return new Function(
        "isBlockedByPlatform",
        `${messages}
         function classifyFailure(stderr) ${src.slice(open, j + 1).replace(/let category: FailureCategory/, "let category")}
         return classifyFailure;`,
      )(isBlockedByPlatform);
    }
  }
  throw new Error("could not read classifyFailure");
})();

test("audio asked of a silent video says so, and is not sent through the proxy", () => {
  // What yt-dlp printed on the server for a silent clip, 2026-12-21.
  const msg = "ERROR: Postprocessing: WARNING: unable to obtain file audio codec with ffprobe";
  const r = classifyFailure(msg);
  assert.equal(r.category, "NO_AUDIO");
  assert.match(r.message, /no sound/);
  assert.doesNotMatch(r.message, /[-‐-―]/);
  assert.equal(worthProxyRetry(msg), false);
  // Any other ffmpeg failure is still a conversion failure, and is not
  // retried through the proxy either: it would fail the same way.
  const merge = "ERROR: Postprocessing: Conversion failed!";
  assert.equal(classifyFailure(merge).category, "CONVERSION_FAILED");
  assert.equal(worthProxyRetry(merge), false);
  // A plain download error still is.
  assert.equal(worthProxyRetry("ERROR: unable to download video data: HTTP Error 403: Forbidden"), true);
});

test("Eporner's age wall is named for what it is, and not toured through exits", () => {
  const msg = "ERROR: [Eporner] abc123: Unable to extract hash; please report this issue on  <url>";
  assert.equal(userFacingError(new Error(msg)).code, "AGE_CHECK_REGION");
  assert.equal(worthProxyRetry(msg), false);
  // Another site that cannot find its hash is not taken for an age wall.
  assert.notEqual(userFacingError(new Error("ERROR: [SomeSite] 1: Unable to extract hash")).code, "AGE_CHECK_REGION");
});

test("a visitor whose own country asks for the age check is told so", async () => {
  const r = userFacingError(new VisitorAgeCheckError("xhamster.com"));
  assert.equal(r.code, "AGE_CHECK_COUNTRY");
  assert.equal(r.status, 451);
  assert.match(r.error, /your country/);
  assert.doesNotMatch(r.error, /[-‐-―]/);
  // The real message, as region-exit.ts words it, is the one shown.
  const { AGE_CHECK_COUNTRY_MESSAGE } = await import("../src/lib/region-exit.ts");
  assert.ok(src.includes("AGE_CHECK_COUNTRY_MESSAGE"));
  assert.equal(r.error, AGE_CHECK_COUNTRY_MESSAGE);
});

test("the region exit's age wall test matches the age wall answer", async () => {
  const { isAgeWall } = await import("../src/lib/region-exit.ts");
  for (const msg of [
    "ERROR: [XHamster] 1509445: No video formats found!",
    "ERROR: [XVideos] 1: No video formats found!",
    "ERROR: [PornHub] ph1: Redirection detected; the video may be deleted or require login",
    "ERROR: [YouPorn] 1: This video requires login",
    "ERROR: [Eporner] 95008: Unable to extract hash; please report this issue",
    "ERROR: [PornHub] ph5: PornHub said: This video has been disabled",
    "ERROR: [youtube] x: The uploader has not made this video available in your country",
  ]) {
    assert.equal(userFacingError(new Error(msg)).code === "AGE_CHECK_REGION", isAgeWall(msg), msg);
  }
});
