// Telling a slow exit from a momentary dip between pieces of a download.
//
// Run: node --test test/download-pace.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { DownloadPace } from "../src/lib/download-pace.ts";

// Readings taken on the server on 2026-12-12: a 1.4 GB 4K file through one
// WARP exit. yt-dlp's own ETA in the last reading was 10:50, from a moment
// at 1.3 MB/s, while the file was on course to finish in about a minute.
const MEASURED = [
  [1.3, 0.0],
  [6.3, 3.5],
  [11.4, 8.6],
  [16.4, 13.4],
  [21.4, 18.7],
  [26.6, 22.8],
  [31.6, 27.7],
  [36.7, 33.2],
  [41.8, 39.6],
];

test("a dip between pieces does not make a healthy download look slow", () => {
  const pace = new DownloadPace();
  let left = null;
  for (const [s, pct] of MEASURED) left = pace.update(pct, s * 1000);
  assert.ok(left !== null && left < 120, `expected about a minute left, got ${left}`);
});

test("nothing is judged in the first 20 seconds", () => {
  const pace = new DownloadPace();
  assert.equal(pace.update(0, 0), null);
  assert.equal(pace.update(0.1, 19_000), null);
});

test("a really slow exit is still caught", () => {
  // 0.1 MB/s on a 50 MB file: 5% after 25 seconds.
  const pace = new DownloadPace();
  pace.update(0, 0);
  const left = pace.update(5, 25_000);
  assert.ok(left > 6 * 60, `expected more than six minutes, got ${left}`);
});

test("a download that has not moved at all is caught", () => {
  const pace = new DownloadPace();
  pace.update(0, 0);
  assert.equal(pace.update(0, 30_000), Infinity);
});

test("the sound after the picture is judged on its own", () => {
  const pace = new DownloadPace();
  pace.update(0, 0);
  pace.update(100, 30_000);
  // The audio file starts: its clock starts again, so a fresh 0% is not slow.
  assert.equal(pace.update(0, 31_000), null);
  assert.equal(pace.update(60, 45_000), null);
});
