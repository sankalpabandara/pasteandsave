// What the admin panel says needs attention, and when it keeps quiet.
//
// Run: node --test test/admin-alerts.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";

const { alertsFor } = await import("../src/lib/admin-alerts.ts");
const { platformOf } = await import("../src/lib/admin-stats.ts");
const { isOurs } = await import("../src/lib/failure-reasons.ts");
const { remember, forgetAll } = await import("../src/lib/remember.ts");

const NOW = Date.parse("2026-12-24T15:00:00Z");
const MIN = 60_000;
const HOUR = 60 * MIN;
const GB = 1024 ** 3;
const server = {
  jobs: { active: 0, max: 3 },
  lookupsWaiting: 0,
  disk: { free: 100 * GB, total: 150 * GB },
  memory: { free: 5 * GB, total: 8 * GB },
  loadPerCore: 0.1,
  startedAt: NOW - HOUR,
  builtAt: NOW - HOUR,
  commit: "abc",
  ytdlp: "2026.12.12",
  tor: true,
};
const exits = (good, all) => ({
  updatedAt: NOW,
  stale: false,
  members: Array.from({ length: all }, (_, i) => ({ name: `e${i}`, proxy: "", healthy: i < good })),
});
const base = { now: NOW, events: [], isOurs, platformOf, pool: exits(9, 9), server, cap: null, stickerBot: true, seo: { errors: 0, at: NOW } };
const alerts = (over = {}) => alertsFor({ ...base, ...over });
const many = (n, ev) => Array.from({ length: n }, (_, i) => ({ t: NOW - HOUR - i, ...ev })).reverse();

test("a site that is fine raises nothing", () => {
  assert.deepEqual(alerts(), []);
  assert.deepEqual(alerts({ pool: null, stickerBot: null, seo: null }), []);
});

test("most of the exits being refused is said, none working is a problem", () => {
  assert.equal(alerts({ pool: exits(1, 9) })[0].title, "Only 1 of 9 WARP exits is working");
  assert.equal(alerts({ pool: exits(1, 9) })[0].level, "watch");
  assert.equal(alerts({ pool: exits(0, 9) })[0].level, "problem");
  assert.deepEqual(alerts({ pool: exits(5, 9) }), []);
  assert.match(alerts({ pool: { ...exits(9, 9), stale: true } })[0].title, /manager has stopped/);
});

test("a platform failing on our side is named, dead links are not", () => {
  const bad = many(6, { type: "lookup", ok: false, host: "spankbang.com", code: "UPSTREAM_BLOCKED" });
  const [a] = alerts({ events: bad });
  assert.equal(a.title, "SpankBang links are failing");
  assert.match(a.text, /^6 of 6 /);
  assert.deepEqual(alerts({ events: many(30, { type: "lookup", ok: false, host: "vimeo.com", code: "PRIVATE" }) }), []);
  assert.deepEqual(alerts({ events: bad.slice(0, 3) }), [], "three is not a pattern");
  assert.deepEqual(alerts({ events: bad.map((e) => ({ ...e, t: e.t - 12 * HOUR })) }), [], "half a day ago is not now");
});

test("downloads that do not finish are said once there are enough to judge", () => {
  const ok = many(8, { type: "result", ok: true });
  const bad = (n) => many(n, { type: "result", ok: false, code: "TOO_LONG" });
  assert.equal(alerts({ events: [...ok, ...bad(3)] })[0].level, "watch");
  assert.equal(alerts({ events: [...ok, ...bad(8)] })[0].level, "problem");
  assert.deepEqual(alerts({ events: bad(5) }), []);
});

test("counting that stopped is noticed", () => {
  const events = Array.from({ length: 150 }, (_, i) => ({ t: NOW - 30 * HOUR + i, type: "pageview" }));
  assert.match(alerts({ events })[0].title, /No visits counted/);
  assert.deepEqual(alerts({ events: [...events, { t: NOW - HOUR, type: "pageview" }] }), []);
});

test("the machine and the tools", () => {
  const with_ = (s) => alerts({ server: { ...server, ...s } }).map((a) => a.title);
  assert.deepEqual(with_({ disk: { free: 10 * GB, total: 100 * GB } }), ["The server's disk is 90% full"]);
  assert.deepEqual(with_({ tor: false }), ["Tor is not answering"]);
  assert.deepEqual(with_({ tor: null }), []);
  assert.deepEqual(with_({ ytdlp: "2026.09.01" }), ["yt-dlp is 115 days old"]);
  assert.deepEqual(with_({ ytdlp: null }), []);
});

test("problems come before things to watch", () => {
  const levels = alerts({ stickerBot: false, pool: exits(0, 9), seo: { errors: 2, at: NOW } }).map((a) => a.level);
  assert.deepEqual(levels, ["problem", "watch", "watch"]);
});

test("an answer from Google is kept for five minutes, a failure for one", async () => {
  forgetAll();
  let asked = 0;
  const ask = async () => ++asked;
  const at = (min) => NOW + min * MIN;
  await Promise.all([remember("a", ask, () => true, at(0)), remember("a", ask, () => true, at(0))]);
  assert.equal(asked, 1, "two askers share one request");
  assert.deepEqual(await remember("a", ask, () => true, at(4)), { value: 1, at: at(0) });
  assert.equal((await remember("a", ask, () => true, at(6))).value, 2);
  asked = 0;
  await remember("b", ask, () => false, at(0));
  assert.equal((await remember("b", ask, () => false, at(0.5))).value, 1);
  assert.equal((await remember("b", ask, () => false, at(2))).value, 2);
});
