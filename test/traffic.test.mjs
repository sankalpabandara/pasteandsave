// What a download really moved, read from yt-dlp's own lines, and by which way.
//
// Run: node --test test/traffic.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";

const { ByteMeter, routeOf } = await import("../src/lib/traffic.ts");

const MIB = 1024 * 1024;
const feed = (lines) => {
  const m = new ByteMeter();
  for (const l of lines) m.line(l);
  return m.bytes;
};

test("picture and sound are added together", () => {
  const bytes = feed([
    "[youtube] Extracting URL",
    "[download] Destination: /tmp/x/file.f136.mp4",
    "[download]   0.0% of   30.00MiB at    1.00MiB/s ETA 00:30",
    "[download]  50.0% of   30.00MiB at    1.00MiB/s ETA 00:15",
    "[download] 100% of   30.00MiB in 00:00:03 at 10.00MiB/s",
    "[download] Destination: /tmp/x/file.f140.m4a",
    "[download]   1.0% of    4.00MiB at    1.00MiB/s ETA 00:04",
    "[download] 100% of    4.00MiB in 00:00:01 at 4.00MiB/s",
    "[Merger] Merging formats into file.mp4",
  ]);
  assert.equal(bytes, 34 * MIB);
});

test("a download stopped half way counts for what arrived", () => {
  assert.equal(
    feed(["[download] Destination: a.mp4", "[download]  25.0% of  400.00MiB at 2.00MiB/s ETA 02:30"]),
    100 * MIB,
  );
});

test("an estimated size is replaced by the real one at the end", () => {
  assert.equal(
    feed([
      "[download] Destination: a.mp4",
      "[download]  10.0% of ~  90.00MiB at 2.00MiB/s ETA 02:30 (frag 1/10)",
      "[download]  60.0% of ~  70.00MiB at 2.00MiB/s ETA 02:30 (frag 6/10)",
      "[download] 100% of   64.00MiB in 00:00:30 at 2.13MiB/s",
    ]),
    64 * MIB,
  );
});

test("a file of unknown size is counted from what has arrived", () => {
  assert.equal(feed(["[download] Destination: a.mp4", "[download]    8.00MiB at    1.00MiB/s (00:00:08)"]), 8 * MIB);
});

test("a second file is noticed even when its name line was missed", () => {
  assert.equal(
    feed([
      "[download] 100% of   10.00MiB in 00:00:03",
      "[download]   0.0% of    5.00MiB at 1.00MiB/s",
      "[download] 100% of    5.00MiB in 00:00:03",
    ]),
    15 * MIB,
  );
});

test("other lines, and lines cut in half, never add anything wrong", () => {
  assert.equal(feed(["", "ERROR: nope", "[download] ", "[download] 100% of", "[ExtractAudio] Destination: a.mp3"]), 0);
});

test("the route comes from the proxy the run was given", () => {
  assert.equal(routeOf([]), "direct");
  assert.equal(routeOf(["--retries", "3"]), "direct");
  assert.equal(routeOf(["--proxy", ""]), "direct");
  assert.equal(routeOf(["--proxy", "socks5h://127.0.0.1:40000"]), "warp");
  assert.equal(routeOf(["--proxy", "socks5h://127.0.0.1:40008"]), "warp");
  assert.equal(routeOf(["--proxy", "socks5h://psage-0123456789-0:x_session-tor@127.0.0.1:9050"]), "tor");
  assert.equal(routeOf(["--proxy", "http://user:pass@residential.example:8000"]), "proxy");
  assert.equal(routeOf(["--proxy", "http://127.0.0.1:8081"]), "proxy", "the home relay is not WARP");
});
