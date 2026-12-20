// Telling a slow exit from a momentary dip between pieces of a download.
//
// Run: node --test test/download-pace.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DownloadPace,
  JOB_HARD_CAP_MS,
  cannotFinish,
  extraTimeMs,
  isCrawling,
  parseProgress,
} from "../src/lib/download-pace.ts";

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

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;

test("progress lines give the percent and, when printed, the size", () => {
  assert.deepEqual(parseProgress("[download]  12.3% of ~ 1.50GiB at 5.00MiB/s ETA 03:12 (frag 5/100)"), {
    percent: 12.3,
    totalBytes: 1.5 * GIB,
  });
  assert.deepEqual(parseProgress("[download]  45.0% of  120.50MiB at  10.00MiB/s ETA 00:05"), {
    percent: 45,
    totalBytes: 120.5 * MIB,
  });
  assert.deepEqual(parseProgress("[download]   0.0% of Unknown size"), { percent: 0, totalBytes: null });
  assert.deepEqual(parseProgress("[download] 100% of   16.87KiB in 00:00:00"), { percent: 100, totalBytes: 16.87 * 1024 });
  assert.equal(parseProgress("[download] Destination: /tmp/x/file.mp4"), null);
  assert.equal(parseProgress("[Merger] Merging formats into file.mp4"), null);
});

test("a long video on a healthy exit is not taken for a crawling one", () => {
  // 3 GB at a steady 5 MB/s: ten minutes to go, which alone used to read as
  // crawling and started the file again from nothing on the next exit.
  const pace = new DownloadPace();
  const total = 3 * GIB;
  pace.update(0, 0, total);
  const at = 60_000;
  const pct = ((5 * MIB * 60) / total) * 100;
  const left = pace.update(pct, at, total);
  assert.ok(left > 6 * 60, `expected more than six minutes left, got ${left}`);
  const rate = pace.bytesPerSecond(at);
  assert.ok(Math.abs(rate - 5 * MIB) < 0.01 * MIB, `expected about 5 MB/s, got ${rate}`);
  assert.equal(isCrawling(left, rate), false);
});

test("a slow exit is still caught, with or without a size", () => {
  // 0.3 MB/s on 300 MB.
  const pace = new DownloadPace();
  const total = 300 * MIB;
  pace.update(0, 0, total);
  const left = pace.update(((0.3 * MIB * 30) / total) * 100, 30_000, total);
  assert.equal(isCrawling(left, pace.bytesPerSecond(30_000)), true);
  // No size printed: judged on time left alone, as before.
  assert.equal(isCrawling(7 * 60, null), true);
  assert.equal(isCrawling(5 * 60, null), false);
  assert.equal(isCrawling(null, null), false);
});

test("a download that goes quiet looks slower the longer it stays quiet", () => {
  const pace = new DownloadPace();
  pace.update(0, 0);
  pace.update(50, 30_000);
  const soon = pace.secondsLeft(30_000);
  const later = pace.secondsLeft(300_000);
  assert.ok(later > soon * 5, `expected the estimate to grow, got ${soon} then ${later}`);
});

test("at the deadline a download making progress gets the time it needs", () => {
  const startedAt = 0;
  const now = 10 * 60_000;
  // Four minutes to go: given about six, well inside half an hour.
  const more = extraTimeMs({ now, startedAt, converting: false, secondsLeft: 240 });
  assert.equal(more, 240 * 1000 * 1.25 + 60_000);
  // Twenty five minutes to go would end past the cap: stopped.
  assert.equal(extraTimeMs({ now, startedAt, converting: false, secondsLeft: 25 * 60 }), null);
  // Nothing moving, or not yet downloading: stopped.
  assert.equal(extraTimeMs({ now, startedAt, converting: false, secondsLeft: Infinity }), null);
  assert.equal(extraTimeMs({ now, startedAt, converting: false, secondsLeft: null }), null);
  // ffmpeg's last step gets a few minutes at a time.
  assert.equal(extraTimeMs({ now, startedAt, converting: true, secondsLeft: null }), 5 * 60_000);
  // Never past the cap, whatever the reason.
  assert.equal(extraTimeMs({ now: JOB_HARD_CAP_MS - 60_000, startedAt, converting: true, secondsLeft: null }), 60_000);
  assert.equal(extraTimeMs({ now: JOB_HARD_CAP_MS, startedAt, converting: true, secondsLeft: null }), null);
});

test("a hopeless download is stopped a minute in, not at ten minutes", () => {
  const startedAt = 0;
  // A 2 hour film at 0.4 MB/s: hours to go.
  assert.equal(cannotFinish({ now: 70_000, startedAt, runStartedAt: 0, secondsLeft: 4 * 3600 }), true);
  // Not judged in the run's first minute.
  assert.equal(cannotFinish({ now: 50_000, startedAt, runStartedAt: 0, secondsLeft: 4 * 3600 }), false);
  // Twenty minutes to go fits under the cap: left alone.
  assert.equal(cannotFinish({ now: 70_000, startedAt, runStartedAt: 0, secondsLeft: 20 * 60 }), false);
  assert.equal(cannotFinish({ now: 70_000, startedAt, runStartedAt: 0, secondsLeft: null }), false);
});
