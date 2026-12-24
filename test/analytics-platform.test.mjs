// The admin panel's numbers: the event log, and what is counted from it.
//
// The log resolves its folder from the working directory at import time, so
// the test moves into a scratch directory first and imports after.
//
// Run: node --test test/analytics-platform.test.mjs

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pas-analytics-"));
const cwd = process.cwd();
process.chdir(scratch);
const { logEvent, readEvents, trimEvents, getBacklinks } = await import("../src/lib/analytics.ts");
process.chdir(cwd);
const { summarise, platformOf, sourceOf, connectionBytesSince } = await import("../src/lib/admin-stats.ts");
const { periodOf } = await import("../src/lib/day-range.ts");
const { isOurs, reasonOf, KNOWN_CODES } = await import("../src/lib/failure-reasons.ts");

const FILE = path.join(scratch, "data", "events.jsonl");
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const MB = 1024 * 1024;
const NOW = Date.parse("2026-12-24T15:00:00Z");
const count = (events, days = 7, now = NOW, tz = "UTC") => summarise(events, periodOf(days, tz, now), { isOurs });

beforeEach(() => fs.rmSync(path.dirname(FILE), { recursive: true, force: true }));
const put = (events) => {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, events.map((e) => JSON.stringify(e) + "\n").join(""));
};

test("a started download and a finished one are different numbers", () => {
  // The panel called every start a download, so failures counted as success.
  const s = count([
    { t: NOW - 5 * MIN, type: "download", mode: "video", site: "Youtube" },
    { t: NOW - 4 * MIN, type: "download", mode: "audio", site: "Youtube" },
    { t: NOW - 3 * MIN, type: "download", mode: "video", site: "TikTok" },
    { t: NOW - 4 * MIN, type: "result", ok: true, site: "Youtube", mode: "video", route: "warp", moved: { warp: 30 * MB }, ms: 9000, tries: 1 },
    { t: NOW - 3 * MIN, type: "result", ok: false, site: "Youtube", mode: "audio", route: "tor", moved: { warp: MB, tor: 2 * MB }, ms: 60000, tries: 3, code: "UPSTREAM_BLOCKED" },
  ]);
  assert.equal(s.now.started, 3);
  assert.equal(s.now.finished, 1);
  assert.equal(s.now.failed, 1);
  assert.equal(s.now.bytes, 33 * MB, "a failed attempt's data was still moved");
  assert.equal(s.audio, 1);
  assert.equal(s.video, 2);
  assert.equal(s.retried, 1, "three starts of one file is one download, retried");
  const yt = s.platforms.find((p) => p.name === "YouTube");
  assert.deepEqual([yt.started, yt.finished, yt.failed, yt.bytes], [2, 1, 1, 33 * MB]);
  const warp = s.routes.find((r) => r.route === "warp");
  assert.deepEqual([warp.downloads, warp.finished, warp.bytes], [1, 1, 31 * MB]);
  assert.equal(s.routes.find((r) => r.route === "tor").bytes, 2 * MB);
  assert.equal(s.downloadReasons[0].code, "UPSTREAM_BLOCKED");
});

test("downloads from before results were kept are not held against them", () => {
  const s = count([
    { t: NOW - 3 * DAY, type: "download", mode: "video", site: "Youtube" },
    { t: NOW - 10 * MIN, type: "result", ok: true, site: "Youtube", mode: "video", route: "warp", moved: { warp: MB }, ms: 1, tries: 1 },
    { t: NOW - 5 * MIN, type: "download", mode: "video", site: "Youtube" },
  ]);
  assert.equal(s.now.started, 2);
  assert.equal(s.resultsFrom, NOW - 10 * MIN);
  assert.equal(s.startedSinceResults, 1);
});

test("one row per platform, whatever it was called when it was written", () => {
  for (const name of ["Youtube", "youtube", "youtu.be", "m.youtube.com", "www.youtube.com", "YoutubeTab"]) {
    assert.equal(platformOf(name), "YouTube", name);
  }
  assert.equal(platformOf("Twitter"), "X (Twitter)");
  assert.equal(platformOf("x.com"), "X (Twitter)");
  assert.equal(platformOf("vm.tiktok.com"), "TikTok");
  assert.equal(platformOf("notyoutube.com"), "notyoutube.com", "a name that only ends the same is another site");
  assert.equal(platformOf("netflix.com"), "netflix.com");
  assert.equal(platformOf("Vbox7"), "Vbox7");
  const s = count([
    { t: NOW - MIN, type: "lookup", ok: true, site: "Youtube" },
    { t: NOW - MIN, type: "lookup", ok: false, host: "youtu.be", code: "UPSTREAM_BLOCKED" },
    { t: NOW - MIN, type: "lookup", ok: false, host: "m.youtube.com", code: "MEDIA_REMOVED" },
  ]);
  assert.equal(s.platforms.length, 1);
  assert.deepEqual([s.platforms[0].lookups, s.platforms[0].lookupsOk, s.platforms[0].ours], [3, 1, 1]);
});

test("failures keep their reason, and ours come before a longer list of dead links", () => {
  const fail = (host, code, n) => Array.from({ length: n }, () => ({ t: NOW - HOUR, type: "lookup", ok: false, host, code }));
  const s = count([...fail("shop.example", "UNSUPPORTED_SITE", 9), ...fail("spankbang.com", "UPSTREAM_BLOCKED", 4), ...fail("vimeo.com", "LOGIN_REQUIRED", 2)]);
  assert.equal(s.failingSites[0].name, "SpankBang");
  assert.equal(s.failingSites[0].ours, 4);
  assert.equal(s.lookupReasons[0].code, "UNSUPPORTED_SITE");
  assert.deepEqual(s.lookupReasons[0].sites, [{ name: "shop.example", count: 9 }]);
  assert.deepEqual(s.wanted.map((w) => [w.host, w.count]), [["shop.example", 9]]);
});

test("a period counts only its own events, and the one before it separately", () => {
  const view = (t) => ({ t, type: "pageview", path: "/" });
  const events = [
    view(NOW - 14 * DAY - HOUR), // before the earlier week began
    view(NOW - 8 * DAY), // the week before
    view(NOW - 7 * DAY + 2 * HOUR), // the week before by date, but later in the day than now: in neither
    view(NOW - 6 * DAY),
    view(NOW - 25 * HOUR),
    view(NOW - HOUR),
  ];
  const week = count(events, 7);
  assert.equal(week.now.pageviews, 3);
  assert.equal(week.before.pageviews, 1);
  assert.equal(week.buckets.reduce((n, b) => n + b.pageviews, 0), 3, "the bars add up to the total");
  const today = count(events, 1);
  assert.equal(today.now.pageviews, 1);
  assert.equal(today.before.pageviews, 1, "yesterday up to this time");
  assert.equal(today.dataFrom, events[0].t);
});

test("today is the reader's day", () => {
  // 20:00 UTC on the 23rd is the 24th in Colombo.
  const events = [{ t: Date.parse("2026-12-23T20:00:00Z"), type: "pageview", path: "/" }];
  assert.equal(count(events, 1, NOW, "Asia/Colombo").now.pageviews, 1);
  assert.equal(count(events, 1, NOW, "UTC").now.pageviews, 0);
});

test("visits are sorted by where they came from", () => {
  assert.equal(sourceOf("www.bing.com"), "Search engines");
  assert.equal(sourceOf("in.search.yahoo.com"), "Search engines");
  assert.equal(sourceOf("com.google.android.googlequicksearchbox"), "Search engines");
  assert.equal(sourceOf("chatgpt.com"), "AI assistants");
  assert.equal(sourceOf("gemini.google.com"), "AI assistants", "not lumped in with Google search");
  assert.equal(sourceOf("lm.facebook.com"), "Social and chat");
  assert.equal(sourceOf("l.threads.com"), "Social and chat");
  assert.equal(sourceOf("some-blog.example"), "Other sites");
});

test("the Trustpilot prompt is tallied by what visitors did with it", () => {
  const r = (action) => ({ t: NOW - MIN, type: "review", action });
  assert.deepEqual(count([r("shown"), r("shown"), r("opened"), r("closed"), r("bogus")]).review, { shown: 2, opened: 1, closed: 1 });
});

test("the daily ceiling counts the connection it names, and nothing else", () => {
  const since = NOW - 5 * HOUR;
  const res = (t, moved) => ({ t, type: "result", ok: true, moved });
  const events = [res(since - MIN, { warp: 100 }), res(since + 1, { warp: 5, tor: 50, direct: 500 }), res(NOW, { proxy: 7 })];
  assert.equal(connectionBytesSince(events, since), 12);
});

test("every failure code the site writes has words for it", () => {
  const codes = new Set();
  for (const dir of ["src/lib", "src/app/api"]) {
    for (const f of fs.readdirSync(dir, { recursive: true })) {
      if (!/\.ts$/.test(f) || /failure-reasons|embed-match|platform-health/.test(f)) continue;
      const src = fs.readFileSync(path.join(dir, f), "utf8");
      for (const m of src.matchAll(/(?:\bcode: |failCode = |category = )"([A-Z_]{4,})"/g)) codes.add(m[1]);
    }
  }
  assert.ok(codes.size > 25, `only found ${codes.size}`);
  // Answers to a request, never written to the log.
  for (const c of ["DUB_EXPIRED", "SUNO_AUDIO_LOCKED"]) codes.delete(c);
  assert.deepEqual([...codes].filter((c) => !KNOWN_CODES.includes(c)), []);
  assert.equal(isOurs("SOMETHING_NEW"), true, "an unknown code is worth a look");
  assert.equal(reasonOf("SOMETHING_NEW").label, "something new");
  assert.equal(isOurs("PRIVATE"), false);
});

test("events are read back, new ones without reading the old again", async () => {
  await logEvent({ type: "pageview", path: "/a" });
  assert.equal((await readEvents()).length, 1);
  await Promise.all(Array.from({ length: 40 }, (_, i) => logEvent({ type: "pageview", path: `/${i}` })));
  const all = await readEvents();
  assert.equal(all.length, 41, "events logged together are all kept");
  all.length = 0;
  assert.equal((await readEvents()).length, 41, "a caller cannot empty it for the next one");
  assert.equal((await readEvents(5)).length, 5);
  assert.equal((await readEvents(5)).at(-1).path, "/39");
});

test("a line still being written is read once it is whole, and a broken one is skipped", async () => {
  put([{ t: 1, type: "pageview" }]);
  fs.appendFileSync(FILE, '{"t":2,"type":"page');
  assert.equal((await readEvents()).length, 1);
  fs.appendFileSync(FILE, 'view"}\nnot json\n{"t":3,"type":"pageview"}\n');
  assert.deepEqual((await readEvents()).map((e) => e.t), [1, 2, 3]);
});

test("a file put back from a copy is read from the start", async () => {
  // Written over in place, so it is the same file on the disk, only longer.
  put([{ t: 1, type: "pageview", path: "/a" }]);
  assert.equal((await readEvents()).length, 1);
  fs.writeFileSync(FILE, [5, 6, 7].map((t) => JSON.stringify({ t, type: "pageview", path: "/b" }) + "\n").join(""));
  assert.deepEqual((await readEvents()).map((e) => e.t), [5, 6, 7]);
  fs.appendFileSync(FILE, '{"t":8,"type":"pageview"}\n');
  assert.deepEqual((await readEvents()).map((e) => e.t), [5, 6, 7, 8]);
  fs.writeFileSync(FILE, "");
  assert.deepEqual(await readEvents(), []);
});

test("trimming goes by age, keeps the rest, and the next read notices", async () => {
  const now = Date.now();
  put([
    { t: now - 200 * DAY, type: "pageview", path: "/old" },
    { t: now - 185 * DAY, type: "pageview", path: "/edge" },
    { t: now - DAY, type: "pageview", path: "/new" },
  ]);
  assert.equal((await readEvents()).length, 3);
  const trim = trimEvents(now);
  const during = logEvent({ type: "pageview", path: "/during" });
  await Promise.all([trim, during]);
  assert.deepEqual((await readEvents()).map((e) => e.path), ["/edge", "/new", "/during"], "an event during the trim is not lost");
  assert.equal(fs.existsSync(`${FILE}.next`), false);
});

test("a log that has only just passed its age is left alone", async () => {
  const now = Date.now();
  put([{ t: now - 193 * DAY, type: "pageview" }, { t: now, type: "pageview" }]);
  await trimEvents(now);
  assert.equal((await readEvents()).length, 2);
});

test("backlinks are the sites that sent somebody, without the search engines", async () => {
  put([
    { t: 1, type: "pageview", ref: "blog.example" },
    { t: 5, type: "pageview", ref: "blog.example" },
    { t: 6, type: "pageview", ref: "www.google.com" },
  ]);
  assert.deepEqual(await getBacklinks(), [{ domain: "blog.example", hits: 2, firstSeen: 1, lastSeen: 5 }]);
});

test("the spreadsheet has a line for each day that has begun, with the data by route", async () => {
  const { daysCsv } = await import("../src/lib/admin-stats.ts");
  const { isoDay } = await import("../src/lib/day-range.ts");
  const s = count([
    { t: NOW - MIN, type: "pageview", path: "/=1+1" },
    { t: NOW - MIN, type: "result", ok: true, site: "=cmd", mode: "video", route: "tor", moved: { warp: MB, tor: 2.5 * MB }, ms: 1, tries: 2 },
  ]);
  const lines = daysCsv(s, (ms) => isoDay(ms, "UTC"), NOW).trimEnd().split("\r\n");
  assert.equal(lines.length, 8, "a heading and seven days");
  assert.equal(lines.at(-1), "2026-12-24,1,0,0,0,1,0,0.0,1.0,2.5,0.0");
  assert.ok(lines.every((l) => l.split(",").length === lines[0].split(",").length));
  assert.doesNotMatch(lines.slice(1).join("\n"), /=/, "nothing a visitor typed gets into the file");
  const hours = daysCsv(count([], 1), (ms) => String(ms), NOW).trimEnd().split("\r\n");
  assert.equal(hours.length, 1 + 16, "hours still to come are left out");
});

test("a wrong link on a supported site is told from a site that is not supported", async () => {
  const { isNamedPlatform } = await import("../src/lib/admin-stats.ts");
  assert.equal(isNamedPlatform("www.instagram.com"), true);
  assert.equal(isNamedPlatform("bing.com"), true);
  assert.equal(isNamedPlatform("www.netflix.com"), false);
});

test("a small share is not written as none, nor a large one as all", async () => {
  const { pct, size, duration } = await import("../src/app/admin/format.ts");
  assert.deepEqual([pct(7, 3450), pct(0, 3450), pct(3449, 3450), pct(1, 2), pct(0, 0)], ["under 1%", "0%", "over 99%", "50%", "none yet"]);
  assert.deepEqual([size(0), size(2000), size(3.4 * MB), size(1200 * MB)], ["0 MB", "2 KB", "3.4 MB", "1.2 GB"]);
  assert.deepEqual([duration(200), duration(65_000), duration(720_000)], ["1 s", "1 min 5 s", "12 min"]);
});
