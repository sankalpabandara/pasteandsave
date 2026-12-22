// The way round a block on the server's country (src/lib/region-exit.ts).
//
// Run: node --test test/region-exit.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isAgeWall,
  isCountryBlock,
  isRegionExit,
  nextRegionExit,
  regionExit,
  regionExitAllowed,
  regionKindOf,
  wallsServerCountry,
  ageCheckedCountry,
  youtubeMayAnswerElsewhere,
} from "../src/lib/region-exit.ts";

const LINK = "https://xhamster.com/videos/femaleagent-shy-beauty-takes-the-bait-1509445";

test("a lookup and its download ask for the same circuit", () => {
  const a = regionExit(LINK, "age");
  assert.equal(a, regionExit(LINK, "age"));
  assert.notEqual(a, regionExit("https://www.xvideos.com/video.ollklah9c71/61202970", "age"));
  assert.match(a, /^socks5h:\/\/psage-[0-9a-f]{10}-0:x_session-tor@127\.0\.0\.1:9050$/);
  // stickyProxyUrl leaves a password that already names a session alone.
  assert.match(new URL(a).password, /_session-/);
  assert.equal(isRegionExit(a), true);
  assert.equal(regionKindOf(a), "age");
  assert.equal(regionKindOf(regionExit(LINK, "geo")), "geo");
});

test("a refused circuit gives way to a new one, three at most", () => {
  const first = regionExit(LINK, "age");
  const second = nextRegionExit(first);
  const third = nextRegionExit(second);
  assert.ok(second && third);
  assert.notEqual(second, first);
  assert.match(third, /-2:/);
  assert.equal(nextRegionExit(third), null);
  assert.equal(regionKindOf(third), "age");
});

test("pool exits and other proxies are not taken for it", () => {
  for (const exit of [
    undefined,
    "socks5h://127.0.0.1:40003",
    "socks5h://127.0.0.1:9050",
    "socks5h://psage-0123456789-0:x@127.0.0.1:40001",
    "http://user:pass_session-abc@proxy.example:1000",
  ]) {
    assert.equal(isRegionExit(exit), false, String(exit));
    assert.equal(nextRegionExit(exit), null);
  }
});

test("the sites measured behind the wall go round it first", () => {
  for (const u of [
    LINK,
    "https://xhamster46.desi/videos/x-1",
    "https://www.xvideos.com/video.ollklah9c71/61202970",
    "https://www.xnxx.com/video-abc/x",
    "https://www.pornhub.com/view_video.php?viewkey=699657f1064df",
    "https://pornhub.org/view_video.php?viewkey=1",
    "https://www.eporner.com/video-CVvUyknZlxa/4k-collection/",
  ]) {
    assert.equal(wallsServerCountry(u), true, u);
  }
  for (const u of [
    "https://www.youtube.com/watch?v=jNQXAC9IVRw",
    "https://www.pornhubpremium.com/view_video.php?viewkey=1",
    "https://notxvideos.com.example/x",
    "https://xhamster.com.evil.example/videos/1",
    "not a url",
  ]) {
    assert.equal(wallsServerCountry(u), false, u);
  }
});

test("age walls and country blocks, as yt-dlp reported them", () => {
  assert.equal(isAgeWall("ERROR: [XHamster] 1509445: No video formats found!"), true);
  assert.equal(isAgeWall("ERROR: [PornHub] ph1: Redirection detected; the video may be deleted or require login"), true);
  assert.equal(isAgeWall("ERROR: [Eporner] 95008: Unable to extract hash; please report this issue"), true);
  assert.equal(isAgeWall("ERROR: [PornHub] ph5af5fef7c2aa7: PornHub said: This video has been disabled"), false);
  assert.equal(isCountryBlock("ERROR: [dailymotion] x8: Le propriétaire de cette vidéo ne souhaite pas la diffuser dans votre pays."), true);
  assert.equal(isCountryBlock("ERROR: [TikTok] 7: Your IP address is blocked from accessing this post"), true);
  // YouTube has its own test, below.
  assert.equal(isCountryBlock("ERROR: [youtube] oEob4IK6heA: The uploader has not made this video available in your country"), false);
  assert.equal(isCountryBlock("ERROR: [vimeo] 1: HTTP Error 404: Not Found"), false);
});

test("visitors from countries that ask for the age check are not routed round it", () => {
  for (const c of ["LK", "IN", "ID", "BR", "PT", "ES", "lk"]) {
    assert.equal(regionExitAllowed("age", c), true, c);
    assert.equal(ageCheckedCountry(c), false, c);
  }
  for (const c of ["FR", "GB", "DE", "IT", "IE", "US", "AU", "fr"]) {
    assert.equal(regionExitAllowed("age", c), false, c);
    assert.equal(ageCheckedCountry(c), true, c);
  }
  // Unknown: not for an age wall; a plain country block is anyone's.
  assert.equal(regionExitAllowed("age", null), false);
  assert.equal(ageCheckedCountry(null), false);
  assert.equal(regionExitAllowed("geo", "FR"), true);
  assert.equal(regionExitAllowed("geo", null), true);
});

test("YouTube turning the server away goes round; the video's own answers do not", () => {
  for (const msg of [
    "ERROR: [youtube] dQw4w9WgXcQ: Requested format is not available. Use --list-formats for a list of available formats",
    "WARNING: Only images are available for download. use --list-formats to see them",
    "ERROR: [youtube] jNQXAC9IVRw: Sign in to confirm you’re not a bot. This helps protect our community.",
    "ERROR: [youtube] jNQXAC9IVRw: Sign in to confirm you're not a bot.",
    "ERROR: [youtube] jNQXAC9IVRw: No video formats found!; please report this issue",
    "WARNING: [youtube] dQw4w9WgXcQ: Unable to download API page: HTTP Error 403: Forbidden",
    "ERROR: [youtube] oEob4IK6heA: The uploader has not made this video available in your country",
    "ERROR: [youtube] x: Video unavailable. It was blocked due to the claimed content by TF1",
  ]) {
    assert.equal(youtubeMayAnswerElsewhere(msg), true, msg);
  }
  for (const msg of [
    "ERROR: [youtube] x: Sign in to confirm your age. This video may be inappropriate for some users.",
    "ERROR: [youtube] x: Private video. Sign in if you've been granted access to this video",
    "ERROR: [youtube] x: Video unavailable. This video has been removed by the uploader",
    "ERROR: [youtube] x: Join this channel to get access to members-only content like this video",
    "ERROR: [youtube] x: Premieres in 2 hours",
    "ERROR: [youtube] x: This live event will begin in a few moments.",
    "ERROR: [youtube] x: Video unavailable. This video is no longer available because the YouTube account associated with this video has been terminated.",
    "",
  ]) {
    assert.equal(youtubeMayAnswerElsewhere(msg), false, msg);
  }
});
