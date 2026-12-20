// Telling a silent video from one whose sound the site never described.
//
// Run: node --test test/format-sound.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { soundKnownMissing, soundLayoutKnown } from "../src/lib/format-sound.ts";

// Format lists read on the server on 2026-12-21, ids shortened.
const FB_WITH_SOUND = [
  { format_id: "1406a", vcodec: "none", acodec: "mp4a.40.29" },
  { format_id: "sd", vcodec: null, acodec: null },
  { format_id: "hd", vcodec: null, acodec: null },
  { format_id: "1740v", vcodec: "vp09.00.21.08.01.02.02.02.00", acodec: "none" },
  { format_id: "1741v", vcodec: "vp09.00.40.08.01.02.02.02.00", acodec: "none" },
];
const FB_PLAIN_ONLY = [
  { format_id: "sd", vcodec: null, acodec: null },
  { format_id: "hd", vcodec: null, acodec: null },
];
const IG_SILENT = [
  { format_id: "0", vcodec: null, acodec: "none" },
  { format_id: "1", vcodec: null, acodec: "none" },
  { format_id: "dash-747v", vcodec: "avc1.64001F", acodec: "none" },
];

test("a Facebook video with a sound stream has sound", () => {
  assert.equal(soundKnownMissing(FB_WITH_SOUND), false);
});

test("the same layout without the sound stream is silent", () => {
  const silent = FB_WITH_SOUND.filter((f) => f.acodec !== "mp4a.40.29");
  assert.equal(soundKnownMissing(silent), true);
});

test("plain sd and hd files alone say nothing either way, so audio stays on offer", () => {
  assert.equal(soundKnownMissing(FB_PLAIN_ONLY), false);
});

test("an Instagram post with no audio anywhere is silent", () => {
  assert.equal(soundKnownMissing(IG_SILENT), true);
});

test("only Meta's layouts are judged this way", () => {
  assert.equal(soundLayoutKnown("Facebook"), true);
  assert.equal(soundLayoutKnown("FacebookReel"), true);
  assert.equal(soundLayoutKnown("Instagram"), true);
  assert.equal(soundLayoutKnown("Youtube"), false);
  assert.equal(soundLayoutKnown("Twitter"), false);
  assert.equal(soundLayoutKnown(undefined), false);
});
